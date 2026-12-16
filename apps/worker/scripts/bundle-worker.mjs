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

  const rootConfig = {
    settings: {
      accountId: '445c5957b251ca87e13dd54bad52ff8f',
    },
    buildContext: {
      isPreview: false,
    },
  };

  const workerConfig = {
    name: 'notebook',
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
      DB: {
        type: 'd1',
        name: 'notebook-db',
        id: 'f390adeb-3b8f-4112-877d-67e4de6914f7',
      },
      ASSETS: {
        type: 'assets',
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
  process.stdout.write(`Prepared Cloudflare Build Output v1 -> ${outputV1}\n`);
}
