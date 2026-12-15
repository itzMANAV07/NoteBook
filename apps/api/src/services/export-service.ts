import { posix } from 'node:path';
import { ZipArchive } from 'archiver';
import {
  err,
  getUtf8ByteLength,
  normalizePath,
  ok,
  type PadReader,
  type Result,
} from '@notebook/shared';
import type { PadServiceError } from './pad-service.js';

export const DEFAULT_MAX_EXPORT_ENTRIES = 10_000;
export const DEFAULT_MAX_EXPORT_BYTES = 52_428_800;

const SAFE_SLUG_RE = /^[a-z0-9\-_]+$/;
const SAFE_ZIP_ENTRY_RE = /^[a-z0-9\-_/]+\.txt$/;

export class ZipEntryUnsafeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ZipEntryUnsafeError';
  }
}

export interface ExportLimits {
  readonly maxEntries?: number;
  readonly maxTotalBytes?: number;
}

export interface RawPadPayload {
  readonly filename: string;
  readonly body: string;
}

export interface SafeArchiveEntry {
  readonly name: string;
  readonly body: string;
}

export interface PreparedZipExport {
  readonly filename: string;
  readonly entries: readonly SafeArchiveEntry[];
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

  const candidate = `${relative}.txt`;
  const segments = relative.split('/');
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    throw new ZipEntryUnsafeError(`Unsafe path segments in archive entry: ${entryPath}`);
  }

  if (
    candidate.startsWith('/') ||
    candidate.startsWith('..') ||
    posix.normalize(candidate) !== candidate ||
    !SAFE_ZIP_ENTRY_RE.test(candidate)
  ) {
    throw new ZipEntryUnsafeError(`Normalized archive entry failed safety allowlist: ${candidate}`);
  }

  return candidate;
}

function stripRequiredExtension(
  rawWildcard: string,
  expectedExtension: '.txt' | '.zip',
): Result<string, PadServiceError> {
  if (!rawWildcard.endsWith(expectedExtension)) {
    return err({
      statusCode: 400,
      code: 'INVALID_EXPORT_EXTENSION',
      message: `Export path must end with ${expectedExtension}.`,
    });
  }
  return ok(rawWildcard.slice(0, -expectedExtension.length));
}

export class ExportService {
  private readonly reader: PadReader;
  private readonly maxEntries: number;
  private readonly maxTotalBytes: number;

  constructor(reader: PadReader, limits: ExportLimits = {}) {
    this.reader = reader;
    this.maxEntries = limits.maxEntries ?? DEFAULT_MAX_EXPORT_ENTRIES;
    this.maxTotalBytes = limits.maxTotalBytes ?? DEFAULT_MAX_EXPORT_BYTES;
  }

  async getRawPad(rawWildcard: string): Promise<Result<RawPadPayload, PadServiceError>> {
    const stripped = stripRequiredExtension(rawWildcard, '.txt');
    if (!stripped.ok) {
      return stripped;
    }

    const normalized = normalizePath(stripped.value);
    if (!normalized.ok) {
      return err({
        statusCode: 400,
        code: normalized.error.code,
        message: normalized.error.message,
      });
    }

    const readResult = await this.reader.getPad(normalized.value.path);
    const body = readResult.changed ? readResult.body : '';
    const filename = toSafeDownloadFilename(getLeafSlug(normalized.value.path), 'txt');
    return ok({ filename, body });
  }

  async prepareZipExport(rawWildcard: string): Promise<Result<PreparedZipExport, PadServiceError>> {
    const stripped = stripRequiredExtension(rawWildcard, '.zip');
    if (!stripped.ok) {
      return stripped;
    }

    const normalized = normalizePath(stripped.value);
    if (!normalized.ok) {
      return err({
        statusCode: 400,
        code: normalized.error.code,
        message: normalized.error.message,
      });
    }

    const rows = await this.reader.listSubtree(normalized.value.path);
    if (rows.length > this.maxEntries) {
      return err({
        statusCode: 413,
        code: 'EXPORT_LIMIT_EXCEEDED',
        message: `Export exceeds maximum of ${String(this.maxEntries)} pads.`,
      });
    }

    let totalBytes = 0;
    const entries: SafeArchiveEntry[] = [];
    for (const row of rows) {
      totalBytes += getUtf8ByteLength(row.body);
      if (totalBytes > this.maxTotalBytes) {
        return err({
          statusCode: 413,
          code: 'EXPORT_LIMIT_EXCEEDED',
          message: `Export exceeds maximum uncompressed size of ${String(this.maxTotalBytes)} bytes.`,
        });
      }
      entries.push({
        name: toSafeZipEntryName(row.path, normalized.value.path),
        body: row.body,
      });
    }

    const filename = toSafeDownloadFilename(getLeafSlug(normalized.value.path), 'zip');
    return ok({ filename, entries });
  }

  buildZipStream(entries: readonly SafeArchiveEntry[]): ZipArchive {
    const archive = new ZipArchive({ zlib: { level: 6 } });

    archive.on('warning', (warning) => {
      if (warning.code !== 'ENOENT') {
        archive.destroy(warning);
      }
    });

    for (const entry of entries) {
      archive.append(entry.body, { name: entry.name });
    }

    void archive.finalize().catch((error: unknown) => {
      archive.destroy(error instanceof Error ? error : new Error('Archive finalization failed.'));
    });

    return archive;
  }
}
