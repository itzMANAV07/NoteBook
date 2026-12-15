import type {
  AbuseReportReceipt,
  AbuseReportRepository,
  CreateAbuseReportRecord,
} from '@notebook/shared';
import type { DbPool } from './pool.js';

export class PostgresAbuseReportRepository implements AbuseReportRepository {
  private readonly pool: DbPool;

  constructor(pool: DbPool) {
    this.pool = pool;
  }

  async createReport(record: CreateAbuseReportRecord): Promise<AbuseReportReceipt> {
    const result = await this.pool.query<{ id: string; created_at: Date | string }>(
      `INSERT INTO abuse_reports (pad_path, reason, details, reporter_hash)
       VALUES ($1, $2, $3, $4)
       RETURNING id::text AS id, created_at`,
      [record.padPath, record.reason, record.details, record.reporterHash],
    );

    const row = result.rows.at(0);
    if (row === undefined) {
      throw new Error('Failed to persist abuse report.');
    }

    const createdAt =
      row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at;

    return { id: row.id, createdAt };
  }
}
