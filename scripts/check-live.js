#!/usr/bin/env node
'use strict';

/**
 * Post-deploy smoke test.
 *
 * The production alias has drifted from `main` before, so this checks that the
 * live deployment is actually built from the commit we just shipped and that
 * the security-critical endpoints still behave.
 *
 *   npm run check:live                 # against the production alias
 *   BASE_URL=http://localhost:3000 npm run check:live
 *   npm run check:live -- --expect-head
 */

const { execFileSync } = require('node:child_process');

const BASE_URL = (process.env.BASE_URL || 'https://velo-fox-dispatch-software.vercel.app').replace(/\/$/, '');
const expectHead = process.argv.includes('--expect-head');

function localHead() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return null;
  }
}

async function get(path, options = {}) {
  const response = await fetch(`${BASE_URL}${path}`, { redirect: 'manual', ...options });
  const body = await response.text();
  return { response, body };
}

async function main() {
  const failures = [];
  const notes = [];

  const version = await get('/api/version');
  let liveVersion = null;
  try {
    liveVersion = JSON.parse(version.body).version;
  } catch {
    failures.push('/api/version did not return JSON.');
  }

  if (liveVersion === 'dev') {
    notes.push('/api/version reports "dev" — the deployment is not exposing VERCEL_GIT_COMMIT_SHA.');
  }

  const head = localHead();
  if (expectHead && head && liveVersion && liveVersion !== head) {
    failures.push(`Live commit ${liveVersion.slice(0, 7)} does not match local HEAD ${head.slice(0, 7)}.`);
  } else if (head && liveVersion && liveVersion !== head) {
    notes.push(`Live commit ${liveVersion.slice(0, 7)} is behind local HEAD ${head.slice(0, 7)}.`);
  }

  const home = await get('/');
  if (home.response.status !== 200) failures.push(`/ returned ${home.response.status}.`);
  if (!/VeloFox Dispatch/.test(home.body)) failures.push('/ is missing the VeloFox brand.');
  if (!/id="hero-heading"/.test(home.body)) failures.push('/ is missing the hero heading.');

  const health = await get('/api/health');
  if (!/"database":"connected"/.test(health.body)) {
    failures.push(`/api/health is not reporting a connected database: ${health.body.slice(0, 120)}`);
  }

  const driver = await get('/api/drivers/VF-1001');
  if (![401, 403].includes(driver.response.status)) {
    failures.push(`/api/drivers/VF-1001 returned ${driver.response.status} without a session — expected 401/403.`);
  }

  // Mutations must refuse anonymous callers before touching a record. Use an
  // impossible ID so an older deployment cannot modify real driver data.
  for (const method of ['PATCH', 'DELETE']) {
    const guarded = await get('/api/driver/profile/VF-AUDIT-NOT-A-REAL-ID', {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: method === 'PATCH' ? '{}' : undefined,
    });
    if (![401, 403].includes(guarded.response.status)) {
      failures.push(`${method} /api/driver/profile/:id returned ${guarded.response.status} without a session — expected 401/403.`);
    }
  }

  const client = await get('/client.html');
  if (![301, 302, 303, 307, 308].includes(client.response.status)) {
    failures.push(`/client.html returned ${client.response.status} without a session — expected a redirect to sign-in.`);
  }

  for (const note of notes) console.log(`note: ${note}`);

  if (failures.length > 0) {
    console.error(`Live check failed against ${BASE_URL}:`);
    for (const failure of failures) console.error(`  - ${failure}`);
    process.exit(1);
  }

  console.log(`Live check passed against ${BASE_URL} (commit ${liveVersion ? liveVersion.slice(0, 7) : 'unknown'}).`);
}

main().catch((error) => {
  console.error(`Live check could not run: ${error.message}`);
  process.exit(1);
});
