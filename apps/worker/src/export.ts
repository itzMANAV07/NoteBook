import { strToU8, zipSync } from 'fflate';
import {
  err,
  getUtf8ByteLength,
  normalizePath,
  ok,
  type PadReader,
  type Result,
} from '@notebook/shared';

export const MAX_EXPORT_ENTRIES = 10_000;
export const MAX_EXPORT_BYTES = 52_428_800;

const SAFE_SLUG_RE = /^[a-z0-9\-_]+$/;
const SAFE_ZIP_ENTRY_RE = /^[a-z0-9\-_/]+\.txt$/;

export interface WorkerHttpError {
  readonly statusCode: 400 | 404 | 413 | 429;
  readonly code: string;
  readonly message: string;
}

export class ZipEntryUnsafeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ZipEntryUnsafeError';
  }
}

export function getLeafSlug(normalizedPath: string): string {
  const lastSlash = normalizedPath.lastIndexOf('/');
  return lastSlash === -1 ? normalizedPath : normalizedPath.slice(lastSlash + 1);
}

export function toSafeDownloadFilename(leafSlug: string, extension: 'txt' | 'zip'): string {
  if (!SAFE_SLUG_RE.test(leafSlug)) {
    throw new ZipEntryUnsafeError(`Unsafe export download filename slug: ${leafSlug}`);
  }
  return `${leafSlug}.${extension}`;
}

export function toSafeZipEntryName(entryPath: string, rootPath: string): string {
  if (
    entryPath.includes('\0') ||
    entryPath.includes('\\') ||
    entryPath.includes(':') ||
    entryPath.startsWith('/')
  ) {
    throw new ZipEntryUnsafeError(`Forbidden characters in archive entry path: ${entryPath}`);
  }

  if (entryPath !== rootPath && !entryPath.startsWith(`${rootPath}/`)) {
    throw new ZipEntryUnsafeError(`Archive entry "${entryPath}" escapes root "${rootPath}".`);
  }

  const lastSlash = rootPath.lastIndexOf('/');
  const ancestorPrefix = lastSlash === -1 ? '' : rootPath.slice(0, lastSlash + 1);
  const relative =
    ancestorPrefix !== '' && entryPath.startsWith(ancestorPrefix)
      ? entryPath.slice(ancestorPrefix.length)
      : entryPath;

  const segments = relative.split('/');
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    throw new ZipEntryUnsafeError(`Unsafe path segments in archive entry: ${entryPath}`);
  }

  const candidate = `${relative}.txt`;
  if (!SAFE_ZIP_ENTRY_RE.test(candidate)) {
    throw new ZipEntryUnsafeError(`Normalized archive entry failed safety allowlist: ${candidate}`);
  }

  return candidate;
}

export async function exportRawPad(
  reader: PadReader,
  rawWildcard: string,
): Promise<Result<{ readonly filename: string; readonly body: string }, WorkerHttpError>> {
  if (!rawWildcard.endsWith('.txt')) {
    return err({
      statusCode: 404,
      code: 'NOT_FOUND',
      message: 'Raw pad export URL must end with .txt.',
    });
  }

  const normalized = normalizePath(rawWildcard.slice(0, -4));
  if (!normalized.ok) {
    return err({
      statusCode: 400,
      code: normalized.error.code,
      message: normalized.error.message,
    });
  }

  const pad = await reader.getPad(normalized.value.path);
  const body = pad.changed ? pad.body : '';
  const filename = toSafeDownloadFilename(getLeafSlug(normalized.value.path), 'txt');
  return ok({ filename, body });
}

export async function exportZipArchive(
  reader: PadReader,
  rawWildcard: string,
): Promise<Result<{ readonly filename: string; readonly archive: Uint8Array }, WorkerHttpError>> {
  if (!rawWildcard.endsWith('.zip')) {
    return err({
      statusCode: 404,
      code: 'NOT_FOUND',
      message: 'ZIP export URL must end with .zip.',
    });
  }

  const normalized = normalizePath(rawWildcard.slice(0, -4));
  if (!normalized.ok) {
    return err({
      statusCode: 400,
      code: normalized.error.code,
      message: normalized.error.message,
    });
  }

  const rootPath = normalized.value.path;
  const subtree = await reader.listSubtree(rootPath);
  if (subtree.length > MAX_EXPORT_ENTRIES) {
    return err({
      statusCode: 413,
      code: 'EXPORT_LIMIT_EXCEEDED',
      message: `Subtree exceeds maximum of ${String(MAX_EXPORT_ENTRIES)} entries.`,
    });
  }

  const entryMap = new Map<string, Uint8Array>();
  let totalBytes = 0;

  for (const item of subtree) {
    totalBytes += getUtf8ByteLength(item.body);
    if (totalBytes > MAX_EXPORT_BYTES) {
      return err({
        statusCode: 413,
        code: 'EXPORT_LIMIT_EXCEEDED',
        message: `Subtree exceeds maximum size of ${String(MAX_EXPORT_BYTES)} bytes.`,
      });
    }

    const entryName = toSafeZipEntryName(item.path, rootPath);
    entryMap.set(entryName, strToU8(item.body));
  }

  const files = Object.fromEntries(entryMap);
  const archive = zipSync(files, { level: 6 });
  const filename = toSafeDownloadFilename(getLeafSlug(rootPath), 'zip');
  return ok({ filename, archive });
}
