import { describe, expect, it, vi } from 'vitest';
import type { PadReader, PadSubtreeEntry } from '@notebook/shared';
import { strFromU8, unzipSync } from 'fflate';
import {
  ExportService,
  ZipEntryUnsafeError,
  toSafeDownloadFilename,
  toSafeZipEntryName,
} from '../services/export-service.js';

function createReaderMock(overrides?: Partial<PadReader>): PadReader {
  return {
    getPad: vi.fn<PadReader['getPad']>(() =>
      Promise.resolve({ changed: true, body: '', version: 0, lastUpdate: 0 }),
    ),
    listSubpages: vi.fn<PadReader['listSubpages']>(() => Promise.resolve([])),
    listSubtree: vi.fn<PadReader['listSubtree']>(() => Promise.resolve([])),
    ...overrides,
  };
}

async function readStreamToBuffer(stream: NodeJS.ReadableStream): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

describe('Zip entry and filename sanitization', () => {
  it('roots subtree entry names at the requested leaf slug and appends .txt without collisions', () => {
    expect(toSafeZipEntryName('project', 'project')).toBe('project.txt');
    expect(toSafeZipEntryName('project/todo', 'project')).toBe('project/todo.txt');
    expect(toSafeZipEntryName('team_1/backend', 'team_1/backend')).toBe('backend.txt');
    expect(toSafeZipEntryName('team_1/backend/api_v2', 'team_1/backend')).toBe(
      'backend/api_v2.txt',
    );
  });

  it('rejects Zip-Slip traversal payloads and unsafe entry/filename characters', () => {
    const adversarialPairs: readonly [string, string][] = [
      ['../etc/passwd', 'project'],
      ['project/../../secret', 'project'],
      ['project\\evil', 'project'],
      ['/abs/path', 'project'],
      ['C:\\windows\\win.ini', 'project'],
      ['project/file\0name', 'project'],
      ['project/sub..dot', 'project'],
      ['other/pad', 'project'],
      ['project_other/pad', 'project'],
      ['project/%2e%2e/secret', 'project'],
    ];

    for (const [entryPath, rootPath] of adversarialPairs) {
      expect(() => toSafeZipEntryName(entryPath, rootPath)).toThrow(ZipEntryUnsafeError);
    }

    expect(toSafeDownloadFilename('sprint_1-notes', 'zip')).toBe('sprint_1-notes.zip');
    expect(toSafeDownloadFilename('sprint_1-notes', 'txt')).toBe('sprint_1-notes.txt');
    for (const badSlug of ['../evil', 'a/b', 'bad.name', 'bad\0', 'C:']) {
      expect(() => toSafeDownloadFilename(badSlug, 'zip')).toThrow(ZipEntryUnsafeError);
    }
  });
});

describe('ExportService', () => {
  it('enforces .txt suffix on raw pad reads and returns empty string for unprovisioned pads', async () => {
    const reader = createReaderMock({
      getPad: vi.fn<PadReader['getPad']>(() =>
        Promise.resolve({ changed: true, body: 'Raw UTF-8 text: ✓', version: 2, lastUpdate: 100 }),
      ),
    });
    const service = new ExportService(reader);

    const badExt = await service.getRawPad('team/doc.html');
    expect(badExt.ok).toBe(false);
    if (!badExt.ok) {
      expect(badExt.error.statusCode).toBe(400);
      expect(badExt.error.code).toBe('INVALID_EXPORT_EXTENSION');
    }

    const emptyPath = await service.getRawPad('.txt');
    expect(emptyPath.ok).toBe(false);

    const reservedPath = await service.getRawPad('api/secret.txt');
    expect(reservedPath.ok).toBe(false);

    const okRes = await service.getRawPad('/Team_1//Docs/.txt');
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.value).toEqual({
        filename: 'docs.txt',
        body: 'Raw UTF-8 text: ✓',
      });
    }
  });

  it('prepares and streams valid non-colliding ZIP archives and enforces entry/byte limits', async () => {
    const subtree: readonly PadSubtreeEntry[] = [
      { path: 'team_1/backend', body: 'Root backend notes' },
      { path: 'team_1/backend/api', body: 'API routes spec' },
    ];
    const reader = createReaderMock({
      listSubtree: vi.fn<PadReader['listSubtree']>(() => Promise.resolve(subtree)),
    });
    const service = new ExportService(reader);

    const badZipExt = await service.prepareZipExport('team_1/backend.tar');
    expect(badZipExt.ok).toBe(false);

    const prepared = await service.prepareZipExport('/Team_1//Backend/.zip');
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) {
      throw new Error('Expected prepared ZIP export');
    }
    expect(prepared.value.filename).toBe('backend.zip');

    const stream = service.buildZipStream(prepared.value.entries);
    const buf = await readStreamToBuffer(stream);
    const extracted = unzipSync(new Uint8Array(buf));
    expect(Object.keys(extracted).sort()).toEqual(['backend.txt', 'backend/api.txt']);
    expect(strFromU8(extracted['backend.txt'] ?? new Uint8Array())).toBe('Root backend notes');
    expect(strFromU8(extracted['backend/api.txt'] ?? new Uint8Array())).toBe('API routes spec');

    // Empty subtree streams valid empty ZIP archive
    const emptyReader = createReaderMock({
      listSubtree: vi.fn<PadReader['listSubtree']>(() => Promise.resolve([])),
    });
    const emptyPrepared = await new ExportService(emptyReader).prepareZipExport('empty_pad.zip');
    expect(emptyPrepared.ok).toBe(true);
    if (emptyPrepared.ok) {
      const emptyBuf = await readStreamToBuffer(
        service.buildZipStream(emptyPrepared.value.entries),
      );
      expect(Object.keys(unzipSync(new Uint8Array(emptyBuf)))).toEqual([]);
    }

    // Entry count and total uncompressed size limits return 413
    const limitedByCount = new ExportService(reader, { maxEntries: 1 });
    const countExceeded = await limitedByCount.prepareZipExport('team_1/backend.zip');
    expect(countExceeded.ok).toBe(false);
    if (!countExceeded.ok) {
      expect(countExceeded.error.statusCode).toBe(413);
      expect(countExceeded.error.code).toBe('EXPORT_LIMIT_EXCEEDED');
    }

    const limitedByBytes = new ExportService(reader, { maxTotalBytes: 10 });
    const bytesExceeded = await limitedByBytes.prepareZipExport('team_1/backend.zip');
    expect(bytesExceeded.ok).toBe(false);
    if (!bytesExceeded.ok) {
      expect(bytesExceeded.error.statusCode).toBe(413);
      expect(bytesExceeded.error.code).toBe('EXPORT_LIMIT_EXCEEDED');
    }
  });
});
