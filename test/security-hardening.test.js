'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { validateBooking } = require('../server').testables;
const pricing = require('../lib/pricing');

const ROOT = path.join(__dirname, '..');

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

test('public booking validation ignores a client-supplied fare', () => {
  const result = validateBooking(baseBooking({
    pricing: {
      mode: 'point_to_point',
      baseRateCents: 1,
      gratuityCents: 0,
      depositCents: 0,
    },
  }));

  assert.deepEqual(result.errors, []);
  assert.equal(result.value.pricing.baseRateCents, pricing.VEHICLE_BASE_RATES_CENTS.suv);
  assert.notEqual(result.value.pricing.totalCents, 1);
});

test('trusted callers may still supply pricing explicitly', () => {
  const result = validateBooking(baseBooking({
    pricing: {
      mode: 'hourly',
      baseRateCents: 20000,
      hours: 3,
      gratuityCents: 0,
      depositCents: 0,
    },
  }), { allowPricing: true });

  assert.deepEqual(result.errors, []);
  assert.equal(result.value.pricing.mode, 'hourly');
  assert.equal(result.value.pricing.fareCents, 60000);
});

test('the driver lookup endpoint requires a dispatcher session', () => {
  const server = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  const route = server.match(/app\.get\('\/api\/drivers\/:driverId',([^\n]*)/);
  assert.ok(route, 'driver lookup route is missing');
  assert.match(route[1], /requireApiRole\('dispatcher'\)/);
});

test('the driver lookup response omits access-code and phone metadata', () => {
  const server = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  assert.match(server, /res\.json\(\{ id: driver\.id, name: driver\.name, status: driver\.status \}\)/);
});

test('driver self-service profile mutations require an owner or dispatcher session', () => {
  const server = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  assert.match(server, /async function driverProfileAccess\(req, driverId\)/);
  for (const method of ['patch', 'delete']) {
    const route = server.match(new RegExp(`app\\.${method}\\('/api\\/driver\\/profile\\/:id',\\s*async \\(req, res\\) => \\{([\\s\\S]*?)\\n\\}\\);`));
    assert.ok(route, `driver profile ${method.toUpperCase()} route is missing`);
    assert.match(route[1], /await driverProfileAccess\(req, driverId\)/, `${method.toUpperCase()} must authorize the profile owner`);
  }
});

test('a content security policy is set on every response', () => {
  const server = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  assert.match(server, /Content-Security-Policy/);
  assert.match(server, /object-src 'none'/);
  assert.match(server, /frame-ancestors 'none'/);
});

test('public bookings are rate limited', () => {
  const server = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  assert.match(server, /consumeBookingQuota/);
  assert.match(server, /429\)\.json\(\{ error: 'Too many booking requests/);
});
