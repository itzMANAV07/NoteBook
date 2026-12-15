import { err, ok, type Result } from './result.js';

export const MAX_PATH_DEPTH = 10;
export const MAX_PATH_LENGTH = 255;

export const RESERVED_PREFIXES = [
  'api',
  'ws',
  'raw',
  'export',
  'assets',
  'robots.txt',
  'favicon.ico',
] as const;

const RESERVED_PREFIX_SET: ReadonlySet<string> = new Set(RESERVED_PREFIXES);
const SEGMENT_PATTERN = /^[a-z0-9_-]+$/;

export type PathErrorCode =
  | 'EMPTY_PATH'
  | 'INVALID_ENCODING'
  | 'PATH_TOO_LONG'
  | 'MAX_DEPTH_EXCEEDED'
  | 'RESERVED_PREFIX'
  | 'INVALID_CHARACTERS';

export interface PathNormalizationError {
  readonly code: PathErrorCode;
  readonly message: string;
}

export interface BreadcrumbItem {
  readonly label: string;
  readonly path: string;
}

export interface NormalizedPadPath {
  readonly path: string;
  readonly parentPath: string;
  readonly slug: string;
  readonly depth: number;
  readonly segments: readonly string[];
  readonly breadcrumbs: readonly BreadcrumbItem[];
}

export type RouteTarget =
  | { readonly kind: 'root'; readonly needsCanonicalRedirect: boolean }
  | {
      readonly kind: 'pad';
      readonly pad: NormalizedPadPath;
      readonly needsCanonicalRedirect: boolean;
    }
  | { readonly kind: 'invalid'; readonly error: PathNormalizationError };

function buildBreadcrumbs(segments: readonly string[]): readonly BreadcrumbItem[] {
  const breadcrumbs: BreadcrumbItem[] = [];
  let running = '';
  for (const segment of segments) {
    running = running === '' ? segment : `${running}/${segment}`;
    breadcrumbs.push({ label: segment, path: running });
  }
  return breadcrumbs;
}

function stripAndCollapseSlashes(input: string): string {
  return input.replace(/\/+/g, '/').replace(/^\/+|\/+$/g, '');
}

/**
 * Normalizes and validates a raw pad path according to ADR-004 invariants:
 * lowercase, strip/collapse slashes, `[a-z0-9\-_/]`, max depth 10, max length 255,
 * and rejection of reserved top-level prefixes.
 */
export function normalizePath(rawInput: string): Result<NormalizedPadPath, PathNormalizationError> {
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawInput);
  } catch {
    return err({
      code: 'INVALID_ENCODING',
      message: 'Path contains malformed percent-encoding.',
    });
  }

  const collapsed = stripAndCollapseSlashes(decoded).toLowerCase();
  if (collapsed === '') {
    return err({
      code: 'EMPTY_PATH',
      message: 'Pad path cannot be empty.',
    });
  }

  if (collapsed.length > MAX_PATH_LENGTH) {
    return err({
      code: 'PATH_TOO_LONG',
      message: `Pad path exceeds maximum length of ${String(MAX_PATH_LENGTH)} characters.`,
    });
  }

  const segments = collapsed.split('/');
  const firstSegment = segments.at(0);
  if (firstSegment !== undefined && RESERVED_PREFIX_SET.has(firstSegment)) {
    return err({
      code: 'RESERVED_PREFIX',
      message: `Path prefix "${firstSegment}" is reserved and cannot be used as a pad.`,
    });
  }

  if (segments.length > MAX_PATH_DEPTH) {
    return err({
      code: 'MAX_DEPTH_EXCEEDED',
      message: `Pad path exceeds maximum folder depth of ${String(MAX_PATH_DEPTH)} segments.`,
    });
  }

  for (const segment of segments) {
    if (!SEGMENT_PATTERN.test(segment)) {
      return err({
        code: 'INVALID_CHARACTERS',
        message: 'Pad path segments may only contain a-z, 0-9, hyphens (-), and underscores (_).',
      });
    }
  }

  const slug = segments.at(-1);
  if (slug === undefined) {
    return err({
      code: 'EMPTY_PATH',
      message: 'Pad path cannot be empty.',
    });
  }

  const parentPath = segments.length > 1 ? segments.slice(0, -1).join('/') : '';

  return ok({
    path: collapsed,
    parentPath,
    slug,
    depth: segments.length,
    segments,
    breadcrumbs: buildBreadcrumbs(segments),
  });
}

/**
 * Classifies a browser URL pathname into root landing, canonical pad route, or invalid path error.
 */
export function classifyRoute(pathname: string): RouteTarget {
  const result = normalizePath(pathname);
  if (!result.ok) {
    if (result.error.code === 'EMPTY_PATH') {
      return {
        kind: 'root',
        needsCanonicalRedirect: pathname !== '/',
      };
    }
    return {
      kind: 'invalid',
      error: result.error,
    };
  }

  const canonicalPathname = `/${result.value.path}`;
  return {
    kind: 'pad',
    pad: result.value,
    needsCanonicalRedirect: pathname !== canonicalPathname,
  };
}
