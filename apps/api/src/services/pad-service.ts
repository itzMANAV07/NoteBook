import {
  MAX_BODY_BYTES,
  err,
  getUtf8ByteLength,
  normalizePath,
  ok,
  type PadReadResult,
  type PadRepository,
  type PadSaveResult,
  type Result,
  type SubpagesResult,
} from '@notebook/shared';

export interface PadServiceError {
  readonly statusCode: 400 | 413;
  readonly code: string;
  readonly message: string;
}

export class PadService {
  private readonly repo: PadRepository;

  constructor(repo: PadRepository) {
    this.repo = repo;
  }

  async getPad(
    rawPath: string,
    lastUpdate?: number,
  ): Promise<Result<PadReadResult, PadServiceError>> {
    const normalized = normalizePath(rawPath);
    if (!normalized.ok) {
      return err({
        statusCode: 400,
        code: normalized.error.code,
        message: normalized.error.message,
      });
    }

    const result = await this.repo.getPad(normalized.value.path, lastUpdate);
    return ok(result);
  }

  async listSubpages(rawParentPath: string): Promise<Result<SubpagesResult, PadServiceError>> {
    const normalized = normalizePath(rawParentPath);
    if (!normalized.ok) {
      return err({
        statusCode: 400,
        code: normalized.error.code,
        message: normalized.error.message,
      });
    }

    const subpages = await this.repo.listSubpages(normalized.value.path);
    return ok({ subpages: [...subpages] });
  }

  async savePad(
    rawPath: string,
    body: string,
    baseVersion: number,
  ): Promise<Result<PadSaveResult, PadServiceError>> {
    const normalized = normalizePath(rawPath);
    if (!normalized.ok) {
      return err({
        statusCode: 400,
        code: normalized.error.code,
        message: normalized.error.message,
      });
    }

    if (getUtf8ByteLength(body) > MAX_BODY_BYTES) {
      return err({
        statusCode: 413,
        code: 'PAYLOAD_TOO_LARGE',
        message: `Body exceeds maximum size of ${String(MAX_BODY_BYTES)} bytes.`,
      });
    }

    const result = await this.repo.savePad(
      normalized.value.path,
      normalized.value.parentPath,
      body,
      baseVersion,
    );
    return ok(result);
  }
}
