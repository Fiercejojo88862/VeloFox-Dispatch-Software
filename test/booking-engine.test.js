'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { validateBooking } = require('../server').testables;
const pricing = require('../lib/pricing');

const ROOT = path.join(__dirname, '..');
const read = (...parts) => fs.readFileSync(path.join(ROOT, ...parts), 'utf8');

function baseBooking(overrides = {}) {
  return {
    clientName: 'Joseph Shaker',
    clientEmail: 'joseph@example.com',
    pickupLocation: 'Newark Penn Station',
    dropoffLocation: 'Newark Liberty International Airport',
    pickupDateTime: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    vehicleType: 'suv',
    passengerCount: 2,
    ...overrides,
  };
}

test('booking validation accepts airport and private-aviation detail fields', () => {
  const result = validateBooking(baseBooking({
    tripType: 'point_to_point',
    airline: 'United',
    flightNumber: 'UA 1240',
    terminal: 'B',
    serviceLevel: 'meet_greet',
    fbo: 'Signature TEB',
    tailNumber: 'N512FX',
    luggageCount: 4,
  }));

  assert.deepEqual(result.errors, []);
  assert.equal(result.value.serviceLevel, 'meet_greet');
  assert.equal(result.value.fbo, 'Signature TEB');
  assert.equal(result.value.luggageCount, 4);
});

test('luggage above the vehicle class capacity is rejected', () => {
  const result = validateBooking(baseBooking({ vehicleType: 'sedan', luggageCount: 5 }));
  assert.match(result.errors.join(' '), /fits up to 3 large suitcases/);
});

test('round trips need a return time after pickup', () => {
  const pickup = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  const missing = validateBooking(baseBooking({ tripType: 'round_trip', pickupDateTime: pickup }));
  assert.match(missing.errors.join(' '), /returnDateTime/);

  const backwards = validateBooking(baseBooking({
    tripType: 'round_trip',
    pickupDateTime: pickup,
    returnDateTime: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
  }));
  assert.match(backwards.errors.join(' '), /after the pickup time/);
});

test('hourly charters are billed from the hour count', () => {
  const result = validateBooking(baseBooking({ tripType: 'hourly', charterHours: 4 }));
  assert.deepEqual(result.errors, []);
  assert.equal(result.value.pricing.mode, 'hourly');
  assert.equal(result.value.pricing.hours, 4);
  assert.equal(
    result.value.pricing.totalCents,
    result.value.pricing.gratuityCents
      + result.value.pricing.fareCents,
  );
});

test('multi-stop trips require at least one stop and cap at six', () => {
  const none = validateBooking(baseBooking({ tripType: 'multi_stop' }));
  assert.match(none.errors.join(' '), /at least one intermediate stop/);

  const many = validateBooking(baseBooking({
    tripType: 'multi_stop',
    stops: Array.from({ length: 7 }, (_, index) => `${index + 1} Main St`),
  }));
  assert.match(many.errors.join(' '), /at most 6 intermediate stops/);
});

test('schema, repository, and routes persist confirmation and tracking data', () => {
  const schema = read('schema.sql');
  assert.match(schema, /confirmation_code varchar\(12\)/);
  assert.match(schema, /tracking_token text/);
  assert.match(schema, /bookings_idempotency_key_idx/);
  assert.match(schema, /CREATE TABLE IF NOT EXISTS sales_leads/);

  const repo = read('lib', 'repository.js');
  assert.match(repo, /findBookingByIdempotencyKey/);
  assert.match(repo, /findBookingByTrackingToken/);
  assert.match(repo, /function insertLead/);

  const server = read('server.js');
  assert.match(server, /Idempotency-Key/);
  assert.match(server, /app\.get\('\/api\/track\/:token'/);
  assert.match(server, /app\.post\('\/api\/leads'/);
});

test('the tracking payload never exposes internal booking fields', () => {
  const server = read('server.js');
  const route = server.slice(
    server.indexOf("app.get('/api/track/:token'"),
    server.indexOf("app.post('/api/leads'"),
  );
  assert.match(route, /confirmationCode/);
  assert.match(route, /chauffeur/);
  assert.doesNotMatch(route, /clientEmail|clientPhone|pricing|riskFlags|idempotencyKey/);
});

test('guests can recover a tracking link with code and booking email', () => {
  const server = read('server.js');
  const route = server.slice(
    server.indexOf("app.post('/api/track/lookup'"),
    server.indexOf("app.get('/api/track/:token'"),
  );
  assert.match(route, /findBookingByConfirmationCode/);
  assert.match(route, /normalizeEmail\(booking\.clientEmail\) !== email/);
  assert.match(route, /No ride matches that code and email/);

  const page = read('public', 'track.html');
  assert.match(page, /id="lookup-form"/);
  assert.match(page, /\/api\/track\/lookup/);
});

test('public lead capture validates and stores the enquiry', () => {
  const server = read('server.js');
  const route = server.slice(server.indexOf("app.post('/api/leads'"));
  assert.match(route, /Name is required/);
  assert.match(route, /A valid email address is required/);
  assert.match(route, /repo\.insertLead/);
  assert.match(route, /sendLeadEmail/);
});

function loadStrings() {
  const source = read('public', 'js', 'i18n.js');
  const context = { window: {} };
  vm.runInNewContext(source, context);
  return context.window.VeloFoxStrings;
}

test('homepage i18n keys all resolve in the canonical English dictionary', () => {
  const html = read('public', 'index.html');
  const strings = loadStrings().en;
  const keys = new Set();
  for (const match of html.matchAll(/data-i18n(?:-html|-placeholder|-aria-label|-alt)?="([^"]+)"/g)) {
    keys.add(match[1]);
  }
  const missing = [...keys].filter((key) => !(key in strings));
  assert.deepEqual(missing, []);
});

test('stale carrier and payment claims are gone from public copy', () => {
  const files = ['public/index.html', 'public/pricing.html', 'public/js/i18n.js', 'public/about.html'];
  const stale = [
    /port of New York and New Jersey/i,
    /card vaulting/i,
    /automated payments/i,
    /median booking time/i,
  ];
  for (const file of files) {
    const text = read(...file.split('/'));
    for (const pattern of stale) {
      assert.doesNotMatch(text, pattern, `${file} still contains ${pattern}`);
    }
  }
});

test('every page links the shared footer destinations', () => {
  for (const page of ['public/index.html', 'public/pricing.html']) {
    const html = read(...page.split('/'));
    for (const href of ['/contact.html', '/legal.html#terms', '/legal.html#privacy']) {
      assert.match(html, new RegExp(href.replace(/[.#]/g, '\\$&')), `${page} is missing ${href}`);
    }
  }
  assert.ok(fs.existsSync(path.join(ROOT, 'public', 'contact.html')));
  assert.ok(fs.existsSync(path.join(ROOT, 'public', 'legal.html')));
  assert.ok(fs.existsSync(path.join(ROOT, 'public', 'track.html')));
});

test('reservation intake is disabled without personal, trip, payment, or sample data', () => {
  const html = read('public', 'booking.html');
  assert.match(html, /id="booking-form"/);
  assert.match(html, /Reservation intake disabled/);
  assert.match(html, /No personal, trip, contact, location, flight, vehicle, or payment information is requested/);
  assert.match(html, /No reservation records are created/);
  assert.match(html, /no new sample data has been added/);
  assert.doesNotMatch(html, /<form id="booking-form"/);
  assert.doesNotMatch(html, /name="(?:clientName|clientEmail|clientPhone|pickupLocation|dropoffLocation|flightNumber|cardNumber|payment)"/);
  assert.doesNotMatch(html, /Live demo — every portal runs on synthetic data/);
});

test('booking validation retains its server-side contract', () => {
  assert.equal(
    validateBooking(baseBooking()).value.pricing.baseRateCents,
    pricing.VEHICLE_BASE_RATES_CENTS.suv,
  );
});

test('clients can cancel their own open trip and see a receipt', () => {
  const server = read('server.js');
  const route = server.slice(
    server.indexOf("app.post('/api/client/trips/:id/cancel'"),
    server.indexOf("app.post('/api/client/trips/:id/review'"),
  );
  assert.match(route, /requireApiRole\('client'\)/);
  assert.match(route, /booking\.clientEmail !== req\.authUser\.email/);
  assert.match(route, /'client_cancelled'/);

  const client = read('public', 'client.html');
  assert.match(client, /\/cancel`/);
  assert.match(client, /receiptBlock/);
  assert.match(client, /trip\.trackingToken/);
});

test('chauffeur portal queues status updates while offline', () => {
  const driver = read('public', 'driver.html');
  assert.match(driver, /OFFLINE_QUEUE_KEY/);
  assert.match(driver, /flushOfflineQueue/);
  assert.match(driver, /addEventListener\('online'/);
  assert.match(driver, /Stale ·/);
});
