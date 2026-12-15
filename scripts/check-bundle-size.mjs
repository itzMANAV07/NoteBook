import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { gzipSync } from 'node:zlib';

const MAX_INITIAL_GZIP_BYTES = 120 * 1024;
const assetsDir = join(import.meta.dirname, '..', 'apps', 'web', 'dist', 'assets');

const jsFiles = readdirSync(assetsDir).filter((file) => file.endsWith('.js'));
if (jsFiles.length === 0) {
  throw new Error(`No built JS bundles found in ${assetsDir}`);
}

let totalGzipBytes = 0;
for (const file of jsFiles) {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- reading locally built Vite dist filenames from fixed assetsDir
  const raw = readFileSync(join(assetsDir, file));
  const gzipped = gzipSync(raw);
  totalGzipBytes += gzipped.byteLength;
  process.stdout.write(
    `${file}: ${String(raw.byteLength)} B raw, ${String(gzipped.byteLength)} B gzip\n`,
  );
}

process.stdout.write(
  `Total JS gzipped: ${String(totalGzipBytes)} B (limit: ${String(MAX_INITIAL_GZIP_BYTES)} B)\n`,
);

if (totalGzipBytes > MAX_INITIAL_GZIP_BYTES) {
  throw new Error(
    `G5 bundle budget exceeded: ${String(totalGzipBytes)} > ${String(MAX_INITIAL_GZIP_BYTES)} bytes`,
  );
}
