'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const { testables } = require('../server.js');

test('demo booking page exists with the lead form and posts to /api/leads', () => {
  const demo = read('public/demo.html');

  assert.match(demo, /<title>VeloFox Dispatch — Book a demo<\/title>/);
  assert.match(demo, /id="lead-form"/);
  for (const field of ['name', 'email', 'company', 'fleetSize', 'plan', 'preferredDate', 'preferredTime', 'message']) {
    assert.match(demo, new RegExp(`id="${field}"`), `demo.html missing #${field}`);
  }
  assert.match(demo, /fetch\('\/api\/leads'/);
  assert.match(demo, /preferredAt/);
  assert.match(demo, /source: 'demo'/);

  for (const page of ['public/index.html', 'public/pricing.html', 'public/contact.html']) {
    assert.match(read(page), /href="\/demo\.html/, `${page} should link to the demo booking page`);
  }
  assert.match(read('public/pricing.html'), /href="\/demo\.html\?plan=dispatcher"/);
  assert.match(read('public/pricing.html'), /href="\/demo\.html\?plan=pro"/);
  assert.match(read('public/pricing.html'), /href="\/demo\.html\?plan=enterprise"/);
  assert.match(read('public/sitemap.xml'), /\/demo\.html/);
});

test('lead capture is wired in the schema, repository, and server', () => {
  assert.match(read('schema.sql'), /CREATE TABLE IF NOT EXISTS sales_leads/);
  assert.match(read('schema.sql'), /preferred_at timestamptz/);
  assert.match(read('lib/repository.js'), /async function insertLead/);
  assert.match(read('lib/db.js'), /schema-v10-demo-booking-leads/);
  assert.match(read('server.js'), /app\.post\('\/api\/leads'/);
});

test('validateLead accepts a complete demo booking and rejects bad input', () => {
  const future = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const ok = testables.validateLead({
    name: 'Jamie Rivera',
    email: 'Jamie@Example.com',
    company: 'Rivera Limo',
    fleetSize: 12,
    plan: 'pro',
    preferredAt: future,
    source: 'demo',
    message: 'We dispatch from EWR today.',
  });
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.value.email, 'jamie@example.com');
  assert.equal(ok.value.preferredAt, future);
  assert.equal(ok.value.source, 'demo');

  const bad = testables.validateLead({
    name: '',
    email: 'not-an-email',
    fleetSize: 0,
    plan: 'nope',
    preferredAt: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
    source: 'elsewhere',
  });
  assert.equal(bad.value, null);
  assert(bad.errors.length >= 5, `expected several errors, got: ${bad.errors.join('; ')}`);
});
