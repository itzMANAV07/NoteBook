import { describe, expect, it } from 'vitest';
import {
  MAX_PATH_DEPTH,
  MAX_PATH_LENGTH,
  RESERVED_PREFIXES,
  classifyRoute,
  normalizePath,
} from '../index.js';

describe('normalizePath', () => {
  it('lowercases, strips leading/trailing slashes, and collapses repeated slashes', () => {
    const result = normalizePath('///My_Team//Backend-Notes///Todo//');
    expect(result.ok).toBe(true);
    if (!result.ok) {
      throw new Error('Expected valid normalization result');
    }
    expect(result.value.path).toBe('my_team/backend-notes/todo');
    expect(result.value.parentPath).toBe('my_team/backend-notes');
    expect(result.value.slug).toBe('todo');
    expect(result.value.depth).toBe(3);
    expect(result.value.segments).toEqual(['my_team', 'backend-notes', 'todo']);
    expect(result.value.breadcrumbs).toEqual([
      { label: 'my_team', path: 'my_team' },
      { label: 'backend-notes', path: 'my_team/backend-notes' },
      { label: 'todo', path: 'my_team/backend-notes/todo' },
    ]);
  });

  it('handles single-segment top-level pads with empty parentPath', () => {
    const result = normalizePath('/Alpha_01-pad');
    expect(result.ok).toBe(true);
    if (!result.ok) {
      throw new Error('Expected valid normalization result');
    }
    expect(result.value.path).toBe('alpha_01-pad');
    expect(result.value.parentPath).toBe('');
    expect(result.value.slug).toBe('alpha_01-pad');
    expect(result.value.depth).toBe(1);
    expect(result.value.breadcrumbs).toEqual([{ label: 'alpha_01-pad', path: 'alpha_01-pad' }]);
  });

  it('rejects empty or slash-only inputs with EMPTY_PATH', () => {
    for (const input of ['', '/', '///']) {
      const result = normalizePath(input);
      expect(result.ok).toBe(false);
      if (result.ok) {
        throw new Error(`Expected failure for ${input}`);
      }
      expect(result.error.code).toBe('EMPTY_PATH');
    }
  });

  it('rejects malformed percent-encoding with INVALID_ENCODING', () => {
    const result = normalizePath('/bad%ZZpath');
    expect(result.ok).toBe(false);
    if (result.ok) {
      throw new Error('Expected failure for malformed percent encoding');
    }
    expect(result.error.code).toBe('INVALID_ENCODING');
  });

  it('rejects illegal characters, dots, backslashes, spaces, and encoded traversal', () => {
    const badInputs = [
      '/..',
      '/.',
      '/a/../b',
      '/a/./b',
      '/%2e%2e/etc/passwd',
      '/hello world',
      '/hello%20world',
      '/a\\b',
      '/pad?foo=bar',
      '/pad#hash',
      '/café',
      '/null\0byte',
      '/dot.name',
    ];

    for (const input of badInputs) {
      const result = normalizePath(input);
      expect(result.ok).toBe(false);
      if (result.ok) {
        throw new Error(`Expected INVALID_CHARACTERS for ${input}`);
      }
      expect(result.error.code).toBe('INVALID_CHARACTERS');
    }
  });

  it('enforces max depth of 10 segments', () => {
    const tenSegments = Array.from({ length: MAX_PATH_DEPTH }, (_, i) => `s${String(i + 1)}`).join(
      '/',
    );
    const okResult = normalizePath(tenSegments);
    expect(okResult.ok).toBe(true);

    const elevenSegments = `${tenSegments}/extra`;
    const errResult = normalizePath(elevenSegments);
    expect(errResult.ok).toBe(false);
    if (errResult.ok) {
      throw new Error('Expected MAX_DEPTH_EXCEEDED');
    }
    expect(errResult.error.code).toBe('MAX_DEPTH_EXCEEDED');
  });

  it('enforces max normalized length of 255 characters', () => {
    const exactMax = 'a'.repeat(MAX_PATH_LENGTH);
    const okResult = normalizePath(`/${exactMax}/`);
    expect(okResult.ok).toBe(true);

    const tooLong = 'a'.repeat(MAX_PATH_LENGTH + 1);
    const errResult = normalizePath(tooLong);
    expect(errResult.ok).toBe(false);
    if (errResult.ok) {
      throw new Error('Expected PATH_TOO_LONG');
    }
    expect(errResult.error.code).toBe('PATH_TOO_LONG');
  });

  it('rejects reserved top-level prefixes regardless of case or subpaths', () => {
    for (const prefix of RESERVED_PREFIXES) {
      for (const candidate of [`/${prefix}`, `/${prefix.toUpperCase()}`, `/${prefix}/nested`]) {
        const result = normalizePath(candidate);
        expect(result.ok).toBe(false);
        if (result.ok) {
          throw new Error(`Expected RESERVED_PREFIX for ${candidate}`);
        }
        expect(result.error.code).toBe('RESERVED_PREFIX');
      }
    }
  });

  it('allows non-reserved lookalikes and reserved words in nested positions', () => {
    for (const valid of ['/apis', '/api-docs', '/raw_notes', '/team/api', '/notes/export']) {
      const result = normalizePath(valid);
      expect(result.ok).toBe(true);
    }
  });
});

describe('classifyRoute', () => {
  it('classifies / as root without redirect and /// as root needing redirect', () => {
    expect(classifyRoute('/')).toEqual({ kind: 'root', needsCanonicalRedirect: false });
    expect(classifyRoute('')).toEqual({ kind: 'root', needsCanonicalRedirect: true });
    expect(classifyRoute('///')).toEqual({ kind: 'root', needsCanonicalRedirect: true });
  });

  it('flags needsCanonicalRedirect when pathname differs from canonical /path', () => {
    const nonCanonical = classifyRoute('/MyPad//Sub/');
    expect(nonCanonical.kind).toBe('pad');
    if (nonCanonical.kind !== 'pad') {
      throw new Error('Expected pad route');
    }
    expect(nonCanonical.pad.path).toBe('mypad/sub');
    expect(nonCanonical.needsCanonicalRedirect).toBe(true);

    const canonical = classifyRoute('/mypad/sub');
    expect(canonical.kind).toBe('pad');
    if (canonical.kind !== 'pad') {
      throw new Error('Expected pad route');
    }
    expect(canonical.needsCanonicalRedirect).toBe(false);
  });

  it('classifies invalid or reserved routes as invalid', () => {
    const reserved = classifyRoute('/api/pads');
    expect(reserved.kind).toBe('invalid');
    if (reserved.kind !== 'invalid') {
      throw new Error('Expected invalid route');
    }
    expect(reserved.error.code).toBe('RESERVED_PREFIX');
  });
});
