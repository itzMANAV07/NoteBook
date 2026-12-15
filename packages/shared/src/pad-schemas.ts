import { z } from 'zod';
import { MAX_PATH_LENGTH, normalizePath } from './path-normalizer.js';

export const MAX_BODY_BYTES = 524_288;

const textEncoder = new TextEncoder();

export function getUtf8ByteLength(text: string): number {
  return textEncoder.encode(text).byteLength;
}

export const NormalizedPathSchema = z
  .string({ error: 'Path must be a string.' })
  .min(1, { error: 'Pad path cannot be empty.' })
  .max(MAX_PATH_LENGTH, {
    error: `Pad path exceeds ${String(MAX_PATH_LENGTH)} characters.`,
  })
  .refine(
    (value) => {
      const normalized = normalizePath(value);
      return normalized.ok && normalized.value.path === value;
    },
    { error: 'Path must already be normalized and non-reserved.' },
  );

export const GetPadQuerySchema = z.strictObject({
  lastUpdate: z.coerce
    .number({ error: 'lastUpdate must be a number.' })
    .int({ error: 'lastUpdate must be an integer.' })
    .nonnegative({ error: 'lastUpdate must be non-negative.' })
    .optional(),
});

export const SavePadBodySchema = z.strictObject({
  body: z
    .string({ error: 'Body must be a string.' })
    .refine((value) => getUtf8ByteLength(value) <= MAX_BODY_BYTES, {
      error: `Body exceeds ${String(MAX_BODY_BYTES)} bytes.`,
    }),
  baseVersion: z
    .number({ error: 'baseVersion must be a number.' })
    .int({ error: 'baseVersion must be an integer.' })
    .nonnegative({ error: 'baseVersion must be non-negative.' }),
});

export const PadReadResultSchema = z.discriminatedUnion('changed', [
  z.strictObject({
    changed: z.literal(false),
    version: z.number().int().nonnegative(),
    lastUpdate: z.number().int().nonnegative(),
  }),
  z.strictObject({
    changed: z.literal(true),
    body: z.string(),
    version: z.number().int().nonnegative(),
    lastUpdate: z.number().int().nonnegative(),
  }),
]);

export const PadSaveResultSchema = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.literal('saved'),
    deleted: z.boolean(),
    version: z.number().int().nonnegative(),
    lastUpdate: z.number().int().nonnegative(),
  }),
  z.strictObject({
    status: z.literal('conflict'),
    currentBody: z.string(),
    currentVersion: z.number().int().nonnegative(),
    lastUpdate: z.number().int().nonnegative(),
  }),
]);

export const ApiErrorResponseSchema = z.strictObject({
  error: z.strictObject({
    code: z.string().min(1),
    message: z.string().min(1),
  }),
});

export const HealthResponseSchema = z.strictObject({
  ok: z.literal(true),
});

export const SubpagesResultSchema = z.strictObject({
  subpages: z.array(NormalizedPathSchema),
});

export const AbuseReportReasonSchema = z.enum([
  'illegal_content',
  'malware_phishing',
  'harassment_doxxing',
  'copyright',
  'spam',
  'other',
]);

export const CreateAbuseReportSchema = z.strictObject({
  padPath: NormalizedPathSchema,
  reason: AbuseReportReasonSchema,
  details: z
    .string({ error: 'Details must be a string.' })
    .trim()
    .max(1000, { error: 'Details must not exceed 1000 characters.' })
    .default(''),
});

export const AbuseReportResponseSchema = z.strictObject({
  id: z.string().min(1),
  status: z.literal('received'),
  createdAt: z.string().min(1),
});

export type GetPadQuery = z.infer<typeof GetPadQuerySchema>;
export type SavePadBody = z.infer<typeof SavePadBodySchema>;
export type ApiErrorResponse = z.infer<typeof ApiErrorResponseSchema>;
export type HealthResponse = z.infer<typeof HealthResponseSchema>;
export type SubpagesResult = z.infer<typeof SubpagesResultSchema>;
export type AbuseReportReason = z.infer<typeof AbuseReportReasonSchema>;
export type CreateAbuseReportInput = z.infer<typeof CreateAbuseReportSchema>;
export type AbuseReportResponse = z.infer<typeof AbuseReportResponseSchema>;
