import type {
  AbuseReportReceipt,
  AbuseReportRepository,
  Clock,
  CreateAbuseReportRecord,
} from '@notebook/shared';
import type { D1DatabaseLike } from './d1-types.js';

const encoder = new TextEncoder();

export async function hashReporterIp(ip: string, salt: string): Promise<string> {
  const bytes = encoder.encode(`${salt}:${ip}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export class D1AbuseReportRepository implements AbuseReportRepository {
  private readonly db: D1DatabaseLike;
  private readonly clock: Clock;

  constructor(db: D1DatabaseLike, clock: Clock) {
    this.db = db;
    this.clock = clock;
  }

  async createReport(record: CreateAbuseReportRecord): Promise<AbuseReportReceipt> {
    const nowMs = this.clock.nowMs();
    const inserted = await this.db
      .prepare(
        `INSERT INTO abuse_reports (pad_path, reason, details, reporter_hash, status, created_at_ms)
         VALUES (?, ?, ?, ?, 'open', ?)
         RETURNING id, created_at_ms`,
      )
      .bind(record.padPath, record.reason, record.details, record.reporterHash, nowMs)
      .first<{ readonly id: number; readonly created_at_ms: number }>();

    if (inserted === null) {
      throw new Error('Failed to persist abuse report record in D1.');
    }

    return {
      id: String(inserted.id),
      createdAt: new Date(inserted.created_at_ms).toISOString(),
    };
  }
}
