import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';
import { build } from 'esbuild';

const workerRoot = resolve(import.meta.dirname, '..');
const entryPoint = resolve(workerRoot, 'src/index.ts');
const outfile = resolve(workerRoot, 'dist/worker.js');
const webDistDir = resolve(workerRoot, '../web/dist');

await build({
  entryPoints: [entryPoint],
  outfile,
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  mainFields: ['browser', 'module', 'main'],
  conditions: ['workerd', 'worker', 'browser', 'module', 'import'],
  minify: true,
  sourcemap: false,
  logLevel: 'silent',
});

process.stdout.write(`Bundled Cloudflare Worker -> ${outfile}\n`);

if (existsSync(webDistDir)) {
  const outputV1 = resolve(workerRoot, '.cloudflare/output/v1');
  const defaultWorkerDir = resolve(outputV1, 'workers/default');
  const bundleDir = resolve(defaultWorkerDir, 'bundle');
  const assetsDir = resolve(defaultWorkerDir, 'assets');

  rmSync(resolve(workerRoot, '.cloudflare/output'), { recursive: true, force: true });
  mkdirSync(bundleDir, { recursive: true });
  mkdirSync(assetsDir, { recursive: true });

  cpSync(outfile, resolve(bundleDir, 'worker.js'));
  cpSync(webDistDir, assetsDir, { recursive: true });

  const isStaging = process.env['CF_DEPLOY_TARGET'] === 'staging';
  const defaultGateMode = isStaging ? 'first-visit' : 'off';
  const gateMode = process.env['GATE_MODE'] ?? defaultGateMode;
  const gateDeeplink = process.env['GATE_DEEPLINK'] ?? 'ask';
  const gateRelockMinutes = process.env['GATE_RELOCK_MINUTES'] ?? '0';

  const stagingD1Id =
    process.env['CLOUDFLARE_STAGING_D1_ID'] !== undefined &&
    process.env['CLOUDFLARE_STAGING_D1_ID'] !== ''
      ? process.env['CLOUDFLARE_STAGING_D1_ID']
      : 'a3746892-84af-40e6-a4ae-5c81be15cd0d';

  const dbBinding = isStaging
    ? {
        type: 'd1',
        name: 'notebook-db-staging',
        id: stagingD1Id,
      }
    : {
        type: 'd1',
        name: 'notebook-db',
        id: 'f390adeb-3b8f-4112-877d-67e4de6914f7',
      };

  const rootConfig = {
    settings: {
      accountId: '445c5957b251ca87e13dd54bad52ff8f',
    },
    buildContext: {
      isPreview: false,
    },
  };

  const workerConfig = {
    name: isStaging ? 'notebook-staging' : 'notebook',
    compatibilityDate: '2026-12-15',
    compatibilityFlags: ['nodejs_compat'],
    workersDev: true,
    assets: {
      htmlHandling: 'auto-trailing-slash',
      notFoundHandling: 'single-page-application',
      runWorkerFirst: true,
    },
    observability: {
      enabled: true,
      logs: {
        enabled: true,
        invocationLogs: true,
      },
      traces: {
        enabled: true,
      },
    },
    env: {
      DB: dbBinding,
      ASSETS: {
        type: 'assets',
      },
      GATE_MODE: {
        type: 'text',
        value: gateMode,
      },
      GATE_DEEPLINK: {
        type: 'text',
        value: gateDeeplink,
      },
      GATE_RELOCK_MINUTES: {
        type: 'text',
        value: gateRelockMinutes,
      },
    },
    manifest: {
      type: 'complete',
      mainModule: 'worker.js',
      modules: {
        'worker.js': { type: 'esm' },
      },
    },
  };

  writeFileSync(resolve(outputV1, 'config.json'), JSON.stringify(rootConfig, null, 2));
  writeFileSync(
    resolve(defaultWorkerDir, 'worker.config.json'),
    JSON.stringify(workerConfig, null, 2),
  );
  process.stdout.write(
    `Prepared Cloudflare Build Output v1 (${workerConfig.name}, GATE_MODE=${gateMode}) -> ${outputV1}\n`,
  );
}
