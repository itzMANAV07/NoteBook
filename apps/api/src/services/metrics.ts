export class MetricsRegistry {
  private readonly httpRequests = new Map<string, number>();
  private readonly rateLimitBlocks = new Map<string, number>();
  private padSaves = 0;
  private padConflicts = 0;
  private abuseReports = 0;
  private coalescedBuffered = 0;
  private coalescedFlushes = 0;
  private coalescedFlushErrors = 0;
  private errors = 0;

  recordHttpRequest(method: string, statusCode: number): void {
    const statusClass = `${String(Math.floor(statusCode / 100))}xx`;
    const key = `${method}:${statusClass}`;
    this.httpRequests.set(key, (this.httpRequests.get(key) ?? 0) + 1);
  }

  recordPadSave(): void {
    this.padSaves += 1;
  }

  recordPadConflict(): void {
    this.padConflicts += 1;
  }

  recordRateLimitBlock(bucket: string): void {
    this.rateLimitBlocks.set(bucket, (this.rateLimitBlocks.get(bucket) ?? 0) + 1);
  }

  recordAbuseReport(): void {
    this.abuseReports += 1;
  }

  recordCoalescedBuffered(): void {
    this.coalescedBuffered += 1;
  }

  recordCoalescedFlush(count: number): void {
    this.coalescedFlushes += count;
  }

  recordCoalescedFlushError(): void {
    this.coalescedFlushErrors += 1;
  }

  recordError(): void {
    this.errors += 1;
  }

  renderPrometheus(): string {
    const lines: string[] = [
      '# HELP notebook_http_requests_total Total HTTP requests processed by method and status class.',
      '# TYPE notebook_http_requests_total counter',
    ];

    for (const [key, value] of Array.from(this.httpRequests.entries()).sort()) {
      const [method, statusClass] = key.split(':');
      lines.push(
        `notebook_http_requests_total{method="${method ?? 'UNKNOWN'}",status_class="${statusClass ?? '0xx'}"} ${String(value)}`,
      );
    }

    lines.push(
      '# HELP notebook_pad_saves_total Successful pad saves.',
      '# TYPE notebook_pad_saves_total counter',
      `notebook_pad_saves_total ${String(this.padSaves)}`,
      '# HELP notebook_pad_conflicts_total Optimistic concurrency 409 conflicts.',
      '# TYPE notebook_pad_conflicts_total counter',
      `notebook_pad_conflicts_total ${String(this.padConflicts)}`,
      '# HELP notebook_rate_limit_blocks_total Requests blocked by 429 rate limiting.',
      '# TYPE notebook_rate_limit_blocks_total counter',
    );

    for (const [bucket, value] of Array.from(this.rateLimitBlocks.entries()).sort()) {
      lines.push(`notebook_rate_limit_blocks_total{bucket="${bucket}"} ${String(value)}`);
    }

    lines.push(
      '# HELP notebook_abuse_reports_total Received abuse reports.',
      '# TYPE notebook_abuse_reports_total counter',
      `notebook_abuse_reports_total ${String(this.abuseReports)}`,
      '# HELP notebook_coalesced_buffered_total Pad writes buffered in Redis.',
      '# TYPE notebook_coalesced_buffered_total counter',
      `notebook_coalesced_buffered_total ${String(this.coalescedBuffered)}`,
      '# HELP notebook_coalesced_flushes_total Coalesced pad writes flushed to PostgreSQL.',
      '# TYPE notebook_coalesced_flushes_total counter',
      `notebook_coalesced_flushes_total ${String(this.coalescedFlushes)}`,
      '# HELP notebook_coalesced_flush_errors_total Background coalescer flush failures.',
      '# TYPE notebook_coalesced_flush_errors_total counter',
      `notebook_coalesced_flush_errors_total ${String(this.coalescedFlushErrors)}`,
      '# HELP notebook_errors_total Unhandled 500 server errors.',
      '# TYPE notebook_errors_total counter',
      `notebook_errors_total ${String(this.errors)}`,
    );

    return `${lines.join('\n')}\n`;
  }
}
