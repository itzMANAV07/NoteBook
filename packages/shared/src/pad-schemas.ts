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

export type GetPadQuery = z.infer<typeof GetPadQuerySchema>;
export type SavePadBody = z.infer<typeof SavePadBodySchema>;
