'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..');

test('sitemap entries point to existing pages', () => {
  const sitemap = fs.readFileSync(path.join(ROOT, 'public', 'sitemap.xml'), 'utf8');
  const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
  assert.ok(locs.length > 0);
  for (const loc of locs) {
    const url = new URL(loc);
    const page = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\//, '');
    assert.ok(
      fs.existsSync(path.join(ROOT, 'public', page)),
      `sitemap entry ${loc} has no matching file public/${page}`,
    );
  }
});

test('homepage is honest and search-ready', () => {
  const html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
  assert.doesNotMatch(html, /Luxury Chauffeur Service|Luxury chauffeur service/);
  assert.match(html, /<meta name="robots" content="index, follow">/);
  assert.match(html, /application\/ld\+json/);
  assert.match(html, /SoftwareApplication/);
  assert.match(html, /Dispatch software for NY &amp; NJ chauffeur fleets/);
});

test('dispatch reminders and stale GPS are wired', () => {
  const server = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  assert.match(server, /app\.get\('\/api\/dispatch\/reminders'/);
  assert.match(server, /app\.post\('\/api\/dispatch\/reminders\/notify'/);
  assert.match(server, /DISPATCH_REMINDER_MS = 2 \* 60 \* 60 \* 1000/);
  assert.match(server, /GPS_STALE_MS = 60_000/);
  assert.match(server, /gpsStale\(fix\)/);
  assert.match(server, /gpsStale:\s*gpsStale/);
});

test('legal page has contact and DMCA routes without invented details', () => {
  const legal = fs.readFileSync(path.join(ROOT, 'public', 'legal.html'), 'utf8');
  assert.match(legal, /id="privacy"/);
  assert.match(legal, /id="cancellation"/);
  assert.match(legal, /DMCA \/ copyright notice/);
  assert.match(legal, /\/contact\.html/);
  assert.doesNotMatch(legal, /123 Main Street|555-\d{4}/);
});
