import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RUNTIME_GATE_CONFIG,
  GateDeeplinkSchema,
  GateModeSchema,
  RuntimeGateConfigSchema,
  parseRuntimeGateConfig,
} from '../gate-schemas.js';

describe('RuntimeGateConfigSchema and parseRuntimeGateConfig', () => {
  it('validates gate modes, deeplink behaviors, and relock minutes with safe defaults', () => {
    expect(DEFAULT_RUNTIME_GATE_CONFIG).toEqual({
      gateMode: 'first-visit',
      gateDeeplink: 'ask',
      gateRelockMinutes: 0,
    });

    for (const mode of ['first-visit', 'strict', 'root-only', 'off'] as const) {
      expect(GateModeSchema.parse(mode)).toBe(mode);
    }
    for (const deeplink of ['ask', 'pass'] as const) {
      expect(GateDeeplinkSchema.parse(deeplink)).toBe(deeplink);
    }

    expect(parseRuntimeGateConfig({})).toEqual(DEFAULT_RUNTIME_GATE_CONFIG);
    expect(
      parseRuntimeGateConfig({
        GATE_MODE: '',
        GATE_DEEPLINK: '  ',
        GATE_RELOCK_MINUTES: '',
      }),
    ).toEqual(DEFAULT_RUNTIME_GATE_CONFIG);

    expect(
      parseRuntimeGateConfig({
        GATE_MODE: 'strict',
        GATE_DEEPLINK: 'pass',
        GATE_RELOCK_MINUTES: '15',
      }),
    ).toEqual({
      gateMode: 'strict',
      gateDeeplink: 'pass',
      gateRelockMinutes: 15,
    });
  });

  it('rejects invalid gate settings strictly', () => {
    expect(() =>
      RuntimeGateConfigSchema.parse({
        gateMode: 'unknown',
        gateDeeplink: 'ask',
        gateRelockMinutes: 0,
      }),
    ).toThrow();
    expect(() => parseRuntimeGateConfig({ GATE_MODE: 'invalid' })).toThrow(
      /Invalid gate configuration/i,
    );
    expect(() => parseRuntimeGateConfig({ GATE_DEEPLINK: 'skip' })).toThrow(
      /Invalid gate configuration/i,
    );
    expect(() => parseRuntimeGateConfig({ GATE_RELOCK_MINUTES: '-5' })).toThrow(
      /Invalid gate configuration/i,
    );
    expect(() => parseRuntimeGateConfig({ GATE_RELOCK_MINUTES: '1.5' })).toThrow(
      /Invalid gate configuration/i,
    );
  });
});
