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

test('every pricing tier on the home and pricing pages links to its own demo booking', () => {
  for (const page of ['public/index.html', 'public/pricing.html']) {
    const html = read(page);
    for (const plan of ['dispatcher', 'pro', 'enterprise']) {
      assert.match(html, new RegExp(`href="/demo\\.html\\?plan=${plan}">Book a demo</a>`), `${page} tier ${plan} should link to /demo.html?plan=${plan}`);
    }
    // No pricing-tier CTA may point at the passenger booking portal or login.
    assert.doesNotMatch(html, /pricing-card__cta" href="\/(booking|login)\.html"/, `${page} tier CTA still points away from the demo booking page`);
  }
});

test('demo page shows the selected tier and keeps ?plan= in sync with the dropdown', () => {
  const demo = read('public/demo.html');

  assert.match(demo, /id="tier-summary"/);
  for (const tier of [
    ['dispatcher', 'Pay per completed ride', 'Live dispatch board'],
    ['pro', 'Free trial for a month, and pay as you go', 'Unlimited bookings'],
    ['enterprise', 'Custom, with fleet integrations & SLAs', 'Dedicated account manager'],
  ]) {
    assert.match(demo, new RegExp(`${tier[0]}: \\{`), `TIERS missing ${tier[0]}`);
    assert.ok(demo.includes(tier[1]), `demo page missing tier price: ${tier[1]}`);
    assert.ok(demo.includes(tier[2]), `demo page missing tier feature: ${tier[2]}`);
  }
  assert.match(demo, /planSelect\.addEventListener\('change', syncTier\)/);
  assert.match(demo, /url\.searchParams\.set\('plan', planSelect\.value\)/);
  assert.match(demo, /<a href="\/pricing\.html">Compare all tiers/);
  // Dropdown labels match the pricing-card price lines.
  assert.match(demo, /<option value="pro">Pro — free trial month, pay as you go<\/option>/);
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
