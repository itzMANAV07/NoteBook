import { describe, expect, it } from 'vitest';
import {
  AbuseReportResponseSchema,
  ApiErrorResponseSchema,
  CreateAbuseReportSchema,
  GetPadQuerySchema,
  HealthResponseSchema,
  MAX_BODY_BYTES,
  NormalizedPathSchema,
  PadReadResultSchema,
  PadSaveResultSchema,
  SavePadBodySchema,
  SubpagesResultSchema,
} from '../index.js';

describe('NormalizedPathSchema', () => {
  it('accepts canonical normalized pad paths', () => {
    expect(NormalizedPathSchema.safeParse('project/todo_1-a').success).toBe(true);
  });

  it('rejects non-canonical, empty, or reserved paths', () => {
    expect(NormalizedPathSchema.safeParse('').success).toBe(false);
    expect(NormalizedPathSchema.safeParse('/project').success).toBe(false);
    expect(NormalizedPathSchema.safeParse('Project').success).toBe(false);
    expect(NormalizedPathSchema.safeParse('project/').success).toBe(false);
    expect(NormalizedPathSchema.safeParse('api/test').success).toBe(false);
    expect(NormalizedPathSchema.safeParse('a//b').success).toBe(false);
  });
});

describe('GetPadQuerySchema', () => {
  it('accepts optional non-negative integer lastUpdate and rejects unknown keys', () => {
    expect(GetPadQuerySchema.safeParse({}).success).toBe(true);
    const parsed = GetPadQuerySchema.safeParse({ lastUpdate: '1700000000000' });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.lastUpdate).toBe(1700000000000);
    }
    expect(GetPadQuerySchema.safeParse({ lastUpdate: '-1' }).success).toBe(false);
    expect(GetPadQuerySchema.safeParse({ extra: 'nope' }).success).toBe(false);
  });
});

describe('SavePadBodySchema', () => {
  it('accepts empty and valid UTF-8 payloads within MAX_BODY_BYTES', () => {
    expect(SavePadBodySchema.safeParse({ body: '', baseVersion: 0 }).success).toBe(true);
    expect(SavePadBodySchema.safeParse({ body: 'hello', baseVersion: 3 }).success).toBe(true);
  });

  it('enforces 512 KB UTF-8 byte limit and strict object keys', () => {
    const exactBytes = 'a'.repeat(MAX_BODY_BYTES);
    expect(SavePadBodySchema.safeParse({ body: exactBytes, baseVersion: 1 }).success).toBe(true);

    const tooManyBytes = 'a'.repeat(MAX_BODY_BYTES + 1);
    expect(SavePadBodySchema.safeParse({ body: tooManyBytes, baseVersion: 1 }).success).toBe(false);

    // 4-byte UTF-8 characters exceed 512 KB byte limit even with fewer than 524288 JS chars
    const multiByteOverflow = '😀'.repeat(Math.floor(MAX_BODY_BYTES / 4) + 1);
    expect(SavePadBodySchema.safeParse({ body: multiByteOverflow, baseVersion: 1 }).success).toBe(
      false,
    );

    expect(SavePadBodySchema.safeParse({ body: 'ok', baseVersion: -1 }).success).toBe(false);
    expect(SavePadBodySchema.safeParse({ body: 'ok', baseVersion: 0, unknown: true }).success).toBe(
      false,
    );
  });
});

describe('API response schemas', () => {
  it('validates PadReadResult, PadSaveResult, ApiErrorResponse, and HealthResponse', () => {
    expect(
      PadReadResultSchema.safeParse({ changed: false, version: 2, lastUpdate: 1700000000000 })
        .success,
    ).toBe(true);
    expect(
      PadReadResultSchema.safeParse({
        changed: true,
        body: 'hi',
        version: 2,
        lastUpdate: 1700000000000,
      }).success,
    ).toBe(true);
    expect(
      PadSaveResultSchema.safeParse({
        status: 'saved',
        deleted: false,
        version: 1,
        lastUpdate: 1700000000000,
      }).success,
    ).toBe(true);
    expect(
      PadSaveResultSchema.safeParse({
        status: 'conflict',
        currentBody: 'server text',
        currentVersion: 4,
        lastUpdate: 1700000000000,
      }).success,
    ).toBe(true);
    expect(
      ApiErrorResponseSchema.safeParse({
        error: { code: 'RESERVED_PREFIX', message: 'Reserved' },
      }).success,
    ).toBe(true);
    expect(HealthResponseSchema.safeParse({ ok: true }).success).toBe(true);
    expect(SubpagesResultSchema.safeParse({ subpages: ['project/a', 'project/b_1'] }).success).toBe(
      true,
    );
    expect(SubpagesResultSchema.safeParse({ subpages: [] }).success).toBe(true);
    expect(SubpagesResultSchema.safeParse({ subpages: ['api/bad'] }).success).toBe(false);
    expect(SubpagesResultSchema.safeParse({ subpages: [], extra: 1 }).success).toBe(false);

    expect(
      CreateAbuseReportSchema.safeParse({
        padPath: 'team/leak_pad',
        reason: 'harassment_doxxing',
        details: '  Contains doxxed phone number  ',
      }),
    ).toMatchObject({
      success: true,
      data: {
        padPath: 'team/leak_pad',
        reason: 'harassment_doxxing',
        details: 'Contains doxxed phone number',
      },
    });
    expect(
      CreateAbuseReportSchema.safeParse({ padPath: 'api/reserved', reason: 'spam' }).success,
    ).toBe(false);
    expect(
      CreateAbuseReportSchema.safeParse({
        padPath: 'team/pad',
        reason: 'invalid_reason',
      }).success,
    ).toBe(false);
    expect(
      CreateAbuseReportSchema.safeParse({
        padPath: 'team/pad',
        reason: 'spam',
        details: 'x'.repeat(1001),
      }).success,
    ).toBe(false);
    expect(
      AbuseReportResponseSchema.safeParse({
        id: '42',
        status: 'received',
        createdAt: '2026-12-15T20:00:00.000Z',
      }).success,
    ).toBe(true);
  });
});
