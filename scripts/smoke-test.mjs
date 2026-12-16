/* global fetch */
import process from 'node:process';

function resolveBaseUrl() {
  const idx = process.argv.indexOf('--base-url');
  if (idx !== -1) {
    const cliVal = process.argv.at(idx + 1);
    if (cliVal !== undefined && cliVal.length > 0) {
      return cliVal.replace(/\/+$/, '');
    }
  }
  const envUrl = process.env.BASE_URL;
  if (envUrl !== undefined && envUrl.length > 0) {
    return envUrl.replace(/\/+$/, '');
  }
  return 'http://127.0.0.1:3000';
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(`Smoke assertion failed: ${message}`);
  }
}

function resolveExpectedGateMode() {
  if (process.argv.includes('--expect-gate')) {
    return 'gated';
  }
  if (process.argv.includes('--expect-open')) {
    return 'open';
  }
  return 'any';
}

function assertSecurityHeaders(headers, context) {
  assert(
    headers.get('x-content-type-options') === 'nosniff',
    `${context}: expected X-Content-Type-Options=nosniff`,
  );
  assert(
    (headers.get('x-robots-tag') ?? '').includes('noindex'),
    `${context}: expected X-Robots-Tag to include noindex`,
  );
  assert(
    headers.get('referrer-policy') === 'no-referrer',
    `${context}: expected Referrer-Policy=no-referrer`,
  );
  const csp = headers.get('content-security-policy') ?? '';
  assert(csp.includes("default-src 'self'"), `${context}: missing default-src CSP`);
  assert(!csp.includes('unsafe-inline'), `${context}: unexpected unsafe-inline in CSP`);
}

async function run() {
  const baseUrl = resolveBaseUrl();
  const smokePath = `smoke-check-${String(Date.now())}-${Math.random().toString(36).slice(2, 8)}`;
  const sampleBody = 'smoke test line 1\n<script>alert(1)</script>\n';

  const healthRes = await fetch(`${baseUrl}/api/health`);
  assert(healthRes.status === 200, `GET /api/health returned ${String(healthRes.status)}`);
  const healthJson = await healthRes.json();
  assert(
    typeof healthJson === 'object' &&
      healthJson !== null &&
      'ok' in healthJson &&
      healthJson.ok === true,
    'GET /api/health body expected { ok: true }',
  );

  const robotsRes = await fetch(`${baseUrl}/robots.txt`);
  assert(robotsRes.status === 200, `GET /robots.txt returned ${String(robotsRes.status)}`);
  const robotsText = await robotsRes.text();
  assert(robotsText.includes('Disallow: /'), 'GET /robots.txt missing Disallow: /');

  const expectGate = resolveExpectedGateMode();

  const spaRes = await fetch(`${baseUrl}/`);
  assert(spaRes.status === 200, `GET / returned ${String(spaRes.status)}`);
  const spaType = spaRes.headers.get('content-type') ?? '';
  assert(spaType.includes('text/html'), `GET / expected text/html, got ${spaType}`);
  const spaCache = spaRes.headers.get('cache-control') ?? '';
  assert(
    spaCache.includes('no-cache'),
    `GET / expected Cache-Control to include no-cache, got "${spaCache}"`,
  );
  assertSecurityHeaders(spaRes.headers, 'GET /');
  const spaHtml = await spaRes.text();
  assert(spaHtml.includes('noindex, nofollow'), 'GET / HTML missing meta robots noindex, nofollow');
  if (expectGate === 'gated') {
    assert(
      spaHtml.includes('<title>404 Not Found</title>'),
      'GET / HTML expected <title>404 Not Found</title> while gated',
    );
  }

  const configRes = await fetch(`${baseUrl}/api/config`);
  assert(configRes.status === 200, `GET /api/config returned ${String(configRes.status)}`);
  const configCache = configRes.headers.get('cache-control') ?? '';
  assert(
    configCache.includes('no-store'),
    `GET /api/config expected Cache-Control: no-store, got "${configCache}"`,
  );
  assertSecurityHeaders(configRes.headers, 'GET /api/config');
  const configJson = await configRes.json();
  assert(
    typeof configJson === 'object' &&
      configJson !== null &&
      'gateMode' in configJson &&
      'gateDeeplink' in configJson &&
      'gateRelockMinutes' in configJson,
    'GET /api/config returned unexpected schema',
  );
  if (expectGate === 'gated') {
    assert(
      configJson.gateMode !== 'off',
      `GET /api/config expected active gate mode, got ${String(configJson.gateMode)}`,
    );
  } else if (expectGate === 'open') {
    assert(
      configJson.gateMode === 'off',
      `GET /api/config expected GATE_MODE=off, got ${String(configJson.gateMode)}`,
    );
  }

  const saveRes = await fetch(`${baseUrl}/api/pads/${smokePath}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ body: sampleBody, baseVersion: 0 }),
  });
  assert(saveRes.status === 200, `POST /api/pads/${smokePath} returned ${String(saveRes.status)}`);
  const saveJson = await saveRes.json();
  assert(
    typeof saveJson === 'object' &&
      saveJson !== null &&
      'status' in saveJson &&
      saveJson.status === 'saved' &&
      'version' in saveJson &&
      saveJson.version === 1,
    'POST save expected { status: "saved", version: 1 }',
  );

  const readRes = await fetch(`${baseUrl}/api/pads/${smokePath}`);
  assert(readRes.status === 200, `GET /api/pads/${smokePath} returned ${String(readRes.status)}`);
  assertSecurityHeaders(readRes.headers, 'GET /api/pads/*');
  const readJson = await readRes.json();
  assert(
    typeof readJson === 'object' &&
      readJson !== null &&
      'body' in readJson &&
      readJson.body === sampleBody &&
      'version' in readJson &&
      readJson.version === 1,
    'GET pad did not match saved body and version',
  );

  const rawRes = await fetch(`${baseUrl}/raw/${smokePath}.txt`);
  assert(rawRes.status === 200, `GET /raw/${smokePath}.txt returned ${String(rawRes.status)}`);
  assert(
    (rawRes.headers.get('content-type') ?? '').startsWith('text/plain'),
    'GET /raw expected text/plain content-type',
  );
  assert(
    rawRes.headers.get('x-content-type-options') === 'nosniff',
    'GET /raw expected X-Content-Type-Options=nosniff',
  );
  assert(
    (rawRes.headers.get('content-security-policy') ?? '').includes('sandbox'),
    'GET /raw expected sandbox directive in CSP',
  );
  const rawBody = await rawRes.text();
  assert(rawBody === sampleBody, 'GET /raw body did not match saved text');

  const zipRes = await fetch(`${baseUrl}/export/${smokePath}.zip`);
  assert(zipRes.status === 200, `GET /export/${smokePath}.zip returned ${String(zipRes.status)}`);
  assert(
    (zipRes.headers.get('content-type') ?? '').includes('application/zip'),
    'GET /export expected application/zip content-type',
  );
  assert(
    zipRes.headers.get('x-content-type-options') === 'nosniff',
    'GET /export expected X-Content-Type-Options=nosniff',
  );
  const zipBytes = new Uint8Array(await zipRes.arrayBuffer());
  assert(
    zipBytes.byteLength > 22 &&
      zipBytes.at(0) === 0x50 &&
      zipBytes.at(1) === 0x4b &&
      zipBytes.at(2) === 0x03 &&
      zipBytes.at(3) === 0x04,
    'GET /export did not return valid ZIP magic bytes (PK\\x03\\x04)',
  );

  const deleteRes = await fetch(`${baseUrl}/api/pads/${smokePath}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ body: '', baseVersion: 1 }),
  });
  assert(deleteRes.status === 200, `DELETE smoke pad returned ${String(deleteRes.status)}`);
  const deleteJson = await deleteRes.json();
  assert(
    typeof deleteJson === 'object' &&
      deleteJson !== null &&
      'deleted' in deleteJson &&
      deleteJson.deleted === true &&
      'version' in deleteJson &&
      deleteJson.version === 0,
    'Cleanup delete expected { deleted: true, version: 0 }',
  );

  process.stdout.write(`Smoke test passed against ${baseUrl} (${smokePath})\n`);
}

void run().catch((error) => {
  const message = error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.stderr.write(`${message}\n`);
  process.exit(1);
});
