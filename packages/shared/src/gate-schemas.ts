import { z } from 'zod';

export const GateModeSchema = z.enum(['first-visit', 'strict', 'root-only', 'off']);

export const GateDeeplinkSchema = z.enum(['ask', 'pass']);

export const RuntimeGateConfigSchema = z.strictObject({
  gateMode: GateModeSchema,
  gateDeeplink: GateDeeplinkSchema,
  gateRelockMinutes: z.number().int().min(0).max(1440),
});

export type GateMode = z.infer<typeof GateModeSchema>;
export type GateDeeplink = z.infer<typeof GateDeeplinkSchema>;
export type RuntimeGateConfig = z.infer<typeof RuntimeGateConfigSchema>;

export const DEFAULT_RUNTIME_GATE_CONFIG: RuntimeGateConfig = {
  gateMode: 'first-visit',
  gateDeeplink: 'ask',
  gateRelockMinutes: 0,
};

const RawGateEnvSchema = z.object({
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
  GATE_RELOCK_MINUTES: z
    .union([z.string(), z.number()])
    .optional()
    .transform((value) => {
      if (value === undefined) {
        return 0;
      }
      if (typeof value === 'string' && value.trim() === '') {
        return 0;
      }
      return Number(value);
    })
    .pipe(z.number().int().min(0).max(1440)),
});

export interface RawGateEnv {
  readonly GATE_MODE?: string | undefined;
  readonly GATE_DEEPLINK?: string | undefined;
  readonly GATE_RELOCK_MINUTES?: string | number | undefined;
}

export function parseRuntimeGateConfig(env: RawGateEnv): RuntimeGateConfig {
  const parsed = RawGateEnvSchema.safeParse(env);
  if (!parsed.success) {
    const details = parsed.error.issues.map((issue) => issue.message).join('; ');
    throw new Error(`Invalid gate configuration: ${details}`);
  }

  return {
    gateMode: parsed.data.GATE_MODE,
    gateDeeplink: parsed.data.GATE_DEEPLINK,
    gateRelockMinutes: parsed.data.GATE_RELOCK_MINUTES,
  };
}
