import { resolve } from 'node:path';
import process from 'node:process';
import { z } from 'zod';
import {
  GateDeeplinkSchema,
  GateModeSchema,
  type GateDeeplink,
  type GateMode,
} from '@notebook/shared';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: z.string().min(1, { error: 'DATABASE_URL is required.' }),
  REDIS_URL: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value === undefined || value === '' ? undefined : value)),
  COALESCE_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
  COALESCE_FLUSH_MS: z.coerce.number().int().min(1000).max(30_000).default(4000),
  METRICS_TOKEN: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value === undefined || value === '' ? undefined : value)),
  TRUST_PROXY: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  PAD_TTL_DAYS: z.coerce.number().int().min(0).max(3650).default(90),
  ABUSE_IP_SALT: z
    .string()
    .optional()
    .transform((value) => (value === undefined || value === '' ? undefined : value)),
  ABUSE_CONTACT_EMAIL: z.string().trim().min(1).default('abuse@example.invalid'),
  GATE_MODE: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value === undefined || value === '' ? 'first-visit' : value))
    .pipe(GateModeSchema),
  GATE_DEEPLINK: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value === undefined || value === '' ? 'ask' : value))
    .pipe(GateDeeplinkSchema),
  GATE_RELOCK_MINUTES: z.coerce.number().int().min(0).max(1440).default(0),
  WEB_DIST_DIR: z.string().optional(),
});

export interface ApiConfig {
  readonly nodeEnv: 'development' | 'test' | 'production';
  readonly host: string;
  readonly port: number;
  readonly logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
  readonly databaseUrl: string;
  readonly redisUrl: string | undefined;
  readonly coalesceEnabled: boolean;
  readonly coalesceFlushMs: number;
  readonly metricsToken: string | undefined;
  readonly trustProxy: boolean;
  readonly padTtlDays: number;
  readonly abuseIpSalt: string | undefined;
  readonly abuseContactEmail: string;
  readonly gateMode: GateMode;
  readonly gateDeeplink: GateDeeplink;
  readonly gateRelockMinutes: number;
  readonly webDistDir: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ApiConfig {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const details = parsed.error.issues.map((issue) => issue.message).join('; ');
    throw new Error(`Invalid API environment configuration: ${details}`);
  }

  return {
    nodeEnv: parsed.data.NODE_ENV,
    host: parsed.data.HOST,
    port: parsed.data.PORT,
    logLevel: parsed.data.LOG_LEVEL,
    databaseUrl: parsed.data.DATABASE_URL,
    redisUrl: parsed.data.REDIS_URL,
    coalesceEnabled: parsed.data.COALESCE_ENABLED,
    coalesceFlushMs: parsed.data.COALESCE_FLUSH_MS,
    metricsToken: parsed.data.METRICS_TOKEN,
    trustProxy: parsed.data.TRUST_PROXY,
    padTtlDays: parsed.data.PAD_TTL_DAYS,
    abuseIpSalt: parsed.data.ABUSE_IP_SALT,
    abuseContactEmail: parsed.data.ABUSE_CONTACT_EMAIL,
    gateMode: parsed.data.GATE_MODE,
    gateDeeplink: parsed.data.GATE_DEEPLINK,
    gateRelockMinutes: parsed.data.GATE_RELOCK_MINUTES,
    webDistDir: parsed.data.WEB_DIST_DIR ?? resolve(import.meta.dirname, '../../web/dist'),
  };
}
