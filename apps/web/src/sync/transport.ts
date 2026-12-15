import {
  AbuseReportResponseSchema,
  ApiErrorResponseSchema,
  PadReadResultSchema,
  PadSaveResultSchema,
  SubpagesResultSchema,
  type AbuseReportResponse,
  type CreateAbuseReportInput,
  type PadReadResult,
} from '@notebook/shared';

export type SubpageLoader = (path: string, signal?: AbortSignal) => Promise<readonly string[]>;
export type AbuseReportSubmitter = (input: CreateAbuseReportInput) => Promise<AbuseReportResponse>;

export async function postAbuseReport(input: CreateAbuseReportInput): Promise<AbuseReportResponse> {
  const response = await fetch('/api/abuse-reports', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
    },
    body: JSON.stringify(input),
  });
  const json: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const errParsed = ApiErrorResponseSchema.safeParse(json);
    throw new Error(errParsed.success ? errParsed.data.error.message : 'Failed to submit report.');
  }
  const parsed = AbuseReportResponseSchema.safeParse(json);
  if (!parsed.success) {
    throw new Error('Unexpected response from abuse report endpoint.');
  }
  return parsed.data;
}

export async function fetchSubpages(
  path: string,
  signal?: AbortSignal,
): Promise<readonly string[]> {
  const init: RequestInit =
    signal !== undefined
      ? { method: 'GET', headers: { accept: 'application/json' }, signal }
      : { method: 'GET', headers: { accept: 'application/json' } };
  const response = await fetch(`/api/subpages/${path}`, init);
  if (!response.ok) {
    throw new Error('Failed to load subpages.');
  }
  const json: unknown = await response.json().catch(() => null);
  const parsed = SubpagesResultSchema.safeParse(json);
  if (!parsed.success) {
    throw new Error('Unexpected response from subpages endpoint.');
  }
  return parsed.data.subpages;
}

export class TransportTransientError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TransportTransientError';
  }
}

export type TransportSaveOutcome =
  | {
      readonly kind: 'saved';
      readonly deleted: boolean;
      readonly version: number;
      readonly lastUpdate: number;
    }
  | {
      readonly kind: 'conflict';
      readonly currentBody: string;
      readonly currentVersion: number;
      readonly lastUpdate: number;
    }
  | {
      readonly kind: 'client_error';
      readonly statusCode: number;
      readonly message: string;
    };

export interface PadSyncTransport {
  getPad(path: string, lastUpdate?: number): Promise<PadReadResult>;
  savePad(
    path: string,
    body: string,
    baseVersion: number,
    options?: { readonly keepalive?: boolean },
  ): Promise<TransportSaveOutcome>;
}

export class FetchPadSyncTransport implements PadSyncTransport {
  async getPad(path: string, lastUpdate?: number): Promise<PadReadResult> {
    const query = lastUpdate !== undefined ? `?lastUpdate=${String(lastUpdate)}` : '';
    let response: Response;
    try {
      response = await fetch(`/api/pads/${path}${query}`, {
        method: 'GET',
        headers: { accept: 'application/json' },
      });
    } catch {
      throw new TransportTransientError('Network error while checking for updates.');
    }

    if (response.status >= 500) {
      throw new TransportTransientError(`Server returned ${String(response.status)}.`);
    }

    const json: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const errParsed = ApiErrorResponseSchema.safeParse(json);
      throw new Error(errParsed.success ? errParsed.data.error.message : 'Failed to load pad.');
    }

    const parsed = PadReadResultSchema.safeParse(json);
    if (!parsed.success) {
      throw new Error('Unexpected response shape from pad read endpoint.');
    }
    return parsed.data;
  }

  async savePad(
    path: string,
    body: string,
    baseVersion: number,
    options?: { readonly keepalive?: boolean },
  ): Promise<TransportSaveOutcome> {
    let response: Response;
    try {
      response = await fetch(`/api/pads/${path}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify({ body, baseVersion }),
        keepalive: options?.keepalive ?? false,
      });
    } catch {
      throw new TransportTransientError('Network offline — unable to reach server.');
    }

    if (response.status >= 500) {
      throw new TransportTransientError(`Server error (${String(response.status)}) — retrying.`);
    }

    const json: unknown = await response.json().catch(() => null);

    if (response.status === 409) {
      const parsed = PadSaveResultSchema.safeParse(json);
      if (parsed.success && parsed.data.status === 'conflict') {
        return {
          kind: 'conflict',
          currentBody: parsed.data.currentBody,
          currentVersion: parsed.data.currentVersion,
          lastUpdate: parsed.data.lastUpdate,
        };
      }
      throw new Error('Unexpected 409 conflict payload.');
    }

    if (!response.ok) {
      const errParsed = ApiErrorResponseSchema.safeParse(json);
      return {
        kind: 'client_error',
        statusCode: response.status,
        message: errParsed.success
          ? errParsed.data.error.message
          : `Save rejected (${String(response.status)}).`,
      };
    }

    const parsed = PadSaveResultSchema.safeParse(json);
    if (!parsed.success || parsed.data.status !== 'saved') {
      throw new Error('Unexpected save response payload.');
    }

    return {
      kind: 'saved',
      deleted: parsed.data.deleted,
      version: parsed.data.version,
      lastUpdate: parsed.data.lastUpdate,
    };
  }
}
