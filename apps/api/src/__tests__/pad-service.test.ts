import { describe, expect, it, vi } from 'vitest';
import type { PadReadResult, PadRepository, PadSaveResult } from '@notebook/shared';
import { PadService } from '../services/pad-service.js';

function createMockRepo(overrides?: Partial<PadRepository>): {
  readonly repo: PadRepository;
  readonly getPadSpy: ReturnType<typeof vi.fn<PadRepository['getPad']>>;
  readonly savePadSpy: ReturnType<typeof vi.fn<PadRepository['savePad']>>;
} {
  const getPadSpy = vi.fn<PadRepository['getPad']>(() =>
    Promise.resolve({ changed: true, body: '', version: 0, lastUpdate: 0 } satisfies PadReadResult),
  );
  const savePadSpy = vi.fn<PadRepository['savePad']>(() =>
    Promise.resolve({
      status: 'saved',
      deleted: false,
      version: 1,
      lastUpdate: 1700000000000,
    } satisfies PadSaveResult),
  );

  const repo: PadRepository = {
    getPad: getPadSpy,
    savePad: savePadSpy,
    listSubpages: vi.fn<PadRepository['listSubpages']>(() => Promise.resolve([])),
    listSubtree: vi.fn<PadRepository['listSubtree']>(() => Promise.resolve([])),
    ...overrides,
  };

  return { repo, getPadSpy, savePadSpy };
}

describe('PadService', () => {
  it('normalizes path before reading from repository', async () => {
    const { repo, getPadSpy } = createMockRepo();
    const service = new PadService(repo);

    const result = await service.getPad('///Team//Docs/', 1700000000000);
    expect(result.ok).toBe(true);
    expect(getPadSpy).toHaveBeenCalledWith('team/docs', 1700000000000);
  });

  it('rejects invalid and reserved paths without calling repository', async () => {
    const { repo, getPadSpy, savePadSpy } = createMockRepo();
    const service = new PadService(repo);

    const readErr = await service.getPad('/api/internal');
    expect(readErr.ok).toBe(false);
    if (!readErr.ok) {
      expect(readErr.error.code).toBe('RESERVED_PREFIX');
      expect(readErr.error.statusCode).toBe(400);
    }
    expect(getPadSpy).not.toHaveBeenCalled();

    const saveErr = await service.savePad('/../etc/passwd', 'x', 0);
    expect(saveErr.ok).toBe(false);
    if (!saveErr.ok) {
      expect(saveErr.error.code).toBe('INVALID_CHARACTERS');
      expect(saveErr.error.statusCode).toBe(400);
    }
    expect(savePadSpy).not.toHaveBeenCalled();
  });

  it('passes normalized path and parentPath to savePad and surfaces conflicts', async () => {
    const conflict: PadSaveResult = {
      status: 'conflict',
      currentBody: 'server',
      currentVersion: 3,
      lastUpdate: 1700000005000,
    };
    const customSave = vi.fn<PadRepository['savePad']>(() => Promise.resolve(conflict));
    const { repo } = createMockRepo({ savePad: customSave });
    const service = new PadService(repo);

    const result = await service.savePad('/Project//Sub_1/', 'mine', 2);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toEqual(conflict);
    }
    expect(customSave).toHaveBeenCalledWith('project/sub_1', 'project', 'mine', 2);
  });

  it('rejects oversized body directly in PadService with 413 PAYLOAD_TOO_LARGE', async () => {
    const { repo, savePadSpy } = createMockRepo();
    const service = new PadService(repo);

    const huge = await service.savePad('project/sub', 'a'.repeat(524_289), 0);
    expect(huge.ok).toBe(false);
    if (!huge.ok) {
      expect(huge.error.statusCode).toBe(413);
      expect(huge.error.code).toBe('PAYLOAD_TOO_LARGE');
    }
    expect(savePadSpy).not.toHaveBeenCalled();
  });

  it('normalizes parent path when listing direct subpages and blocks empty/reserved roots', async () => {
    const listSubpagesSpy = vi.fn<PadRepository['listSubpages']>(() =>
      Promise.resolve(['team_1/alpha', 'team_1/beta']),
    );
    const { repo } = createMockRepo({ listSubpages: listSubpagesSpy });
    const service = new PadService(repo);

    const rootErr = await service.listSubpages('');
    expect(rootErr.ok).toBe(false);
    if (!rootErr.ok) {
      expect(rootErr.error.statusCode).toBe(400);
    }

    const reservedErr = await service.listSubpages('raw/something');
    expect(reservedErr.ok).toBe(false);
    expect(listSubpagesSpy).not.toHaveBeenCalled();

    const okRes = await service.listSubpages('/Team_1//');
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.value).toEqual({ subpages: ['team_1/alpha', 'team_1/beta'] });
    }
    expect(listSubpagesSpy).toHaveBeenCalledWith('team_1');
  });
});
