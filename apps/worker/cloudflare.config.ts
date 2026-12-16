import { bindings, defineConfig } from 'cf/config';

export default defineConfig({
  accountId: '445c5957b251ca87e13dd54bad52ff8f',
  worker: {
    name: 'notebook',
    compatibilityDate: '2026-12-15',
    compatibilityFlags: ['nodejs_compat'],
    entrypoint: './src/index.ts',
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
      DB: bindings.d1({
        name: 'notebook-db',
        id: 'f390adeb-3b8f-4112-877d-67e4de6914f7',
      }),
      ASSETS: bindings.assets(),
    },
  },
});
