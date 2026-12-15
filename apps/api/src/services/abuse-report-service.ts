import { createHash, randomBytes } from 'node:crypto';
import {
  CreateAbuseReportSchema,
  err,
  ok,
  type AbuseReportRepository,
  type AbuseReportResponse,
  type Result,
} from '@notebook/shared';
import type { PadServiceError } from './pad-service.js';

export class AbuseReportService {
  private readonly repo: AbuseReportRepository;
  private readonly salt: string;

  constructor(repo: AbuseReportRepository, salt: string = randomBytes(32).toString('hex')) {
    this.repo = repo;
    this.salt = salt;
  }

  async submitReport(
    rawInput: unknown,
    clientIp: string,
  ): Promise<Result<AbuseReportResponse, PadServiceError>> {
    const parsed = CreateAbuseReportSchema.safeParse(rawInput);
    if (!parsed.success) {
      return err({
        statusCode: 400,
        code: 'BAD_REQUEST',
        message: parsed.error.issues.map((issue) => issue.message).join('; '),
      });
    }

    const reporterHash = createHash('sha256')
      .update(this.salt)
      .update(':')
      .update(clientIp.trim() !== '' ? clientIp.trim() : 'unknown')
      .digest('hex');

    const receipt = await this.repo.createReport({
      padPath: parsed.data.padPath,
      reason: parsed.data.reason,
      details: parsed.data.details,
      reporterHash,
    });

    return ok({
      id: receipt.id,
      status: 'received',
      createdAt: receipt.createdAt,
    });
  }
}
