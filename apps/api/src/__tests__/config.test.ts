import { describe, expect, it } from 'vitest';
import { loadConfig } from '../config.js';

describe('loadConfig', () => {
  it('parses valid defaults and explicit overrides', () => {
    const config = loadConfig({
      DATABASE_URL: 'postgresql://user:pass@127.0.0.1:5432/notebook_dev',
    });
    expect(config.nodeEnv).toBe('development');
    expect(config.host).toBe('127.0.0.1');
    expect(config.port).toBe(3000);
    expect(config.logLevel).toBe('info');
    expect(config.databaseUrl).toBe('postgresql://user:pass@127.0.0.1:5432/notebook_dev');
    expect(config.webDistDir).toContain('dist');
    expect(config.gateMode).toBe('first-visit');
    expect(config.gateDeeplink).toBe('ask');
    expect(config.gateRelockMinutes).toBe(0);

    const custom = loadConfig({
      NODE_ENV: 'production',
      HOST: '0.0.0.0',
      PORT: '8080',
      LOG_LEVEL: 'warn',
      DATABASE_URL: 'postgresql://user:pass@db:5432/notebook',
      REDIS_URL: 'redis://redis:6379',
      COALESCE_ENABLED: 'true',
      COALESCE_FLUSH_MS: '4500',
      METRICS_TOKEN: 'metrics-secret',
      TRUST_PROXY: 'true',
      PAD_TTL_DAYS: '30',
      ABUSE_CONTACT_EMAIL: 'security@notebook.example',
      ABUSE_IP_SALT: 'custom-salt',
      GATE_MODE: 'strict',
      GATE_DEEPLINK: 'pass',
      GATE_RELOCK_MINUTES: '15',
      WEB_DIST_DIR: '/app/web/dist',
    });
    expect(custom).toEqual({
      nodeEnv: 'production',
      host: '0.0.0.0',
      port: 8080,
      logLevel: 'warn',
      databaseUrl: 'postgresql://user:pass@db:5432/notebook',
      redisUrl: 'redis://redis:6379',
      coalesceEnabled: true,
      coalesceFlushMs: 4500,
      metricsToken: 'metrics-secret',
      trustProxy: true,
      padTtlDays: 30,
      abuseContactEmail: 'security@notebook.example',
      abuseIpSalt: 'custom-salt',
      gateMode: 'strict',
      gateDeeplink: 'pass',
      gateRelockMinutes: 15,
      webDistDir: '/app/web/dist',
    });
  });

  it('throws clear error when DATABASE_URL is missing or PORT/GATE_* are invalid', () => {
    expect(() => loadConfig({})).toThrow(/Invalid API environment configuration/i);
    expect(() => loadConfig({ DATABASE_URL: 'pg://ok', PORT: '99999' })).toThrow(
      /Invalid API environment configuration/i,
    );
    expect(() => loadConfig({ DATABASE_URL: 'pg://ok', GATE_MODE: 'bogus' })).toThrow(
      /Invalid API environment configuration/i,
    );
  });
});
