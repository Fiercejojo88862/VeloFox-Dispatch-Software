'use strict';

/**
 * PostgreSQL repository: every query and row mapping the app needs.
 * The API keeps returning the same camelCase shapes the frontend already uses.
 */

const crypto = require('node:crypto');
const db = require('./db');

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const BOOKING_COLUMNS = `
  id, pickup_location, dropoff_location, pickup_datetime, vehicle_type,
  passenger_count, status, driver_id, assigned_vehicle, luggage_notes,
  beverage_request, special_requests, cancellation_reason, preferred_driver_id,
  verification_status, verified_by, verified_at, verification_note, risk_flags,
  client_email, client_name, client_phone, billing_mode, base_rate_cents, charter_hours,
  gratuity_cents, deposit_cents, fare_cents, total_cents, created_at, updated_at,
  trip_type, airline, flight_number, terminal, service_level, fbo, tail_number,
  luggage_count, return_datetime, stops, idempotency_key, tracking_token,
  tracking_expires_at, confirmation_code
`;

const ACCOUNT_SELECT = `
  SELECT a.id, a.role, a.display_name, a.email, a.password_salt, a.password_hash,
         a.created_at, a.disabled_at, d.reset_token, d.reset_token_expires, d.is_admin
  FROM accounts a
  LEFT JOIN dispatchers d ON d.account_id = a.id
`;

function iso(value) {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  return new Date(value).toISOString();
}

function parseRiskFlags(value) {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string' || !value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function rowToUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    role: row.role,
    name: row.display_name,
    email: row.email,
    passwordSalt: row.password_salt,
    passwordHash: row.password_hash,
    resetToken: row.reset_token || null,
    resetTokenExpires: row.reset_token_expires ? new Date(row.reset_token_expires).getTime() : null,
    isAdmin: Boolean(row.is_admin),
    disabledAt: iso(row.disabled_at),
    createdAt: iso(row.created_at),
  };
}

function rowToBooking(row) {
  if (!row) return null;
  return {
    id: row.id,
    pickupLocation: row.pickup_location,
    dropoffLocation: row.dropoff_location,
    pickupDateTime: iso(row.pickup_datetime),
    vehicleType: row.vehicle_type,
    passengerCount: row.passenger_count,
    status: row.status,
    driverId: row.driver_id,
    assignedVehicle: row.assigned_vehicle,
    luggageNotes: row.luggage_notes,
    beverageRequest: row.beverage_request,
    specialRequests: row.special_requests,
    cancellationReason: row.cancellation_reason,
    preferredDriverId: row.preferred_driver_id,
    verificationStatus: row.verification_status,
    verifiedBy: row.verified_by,
    verifiedAt: iso(row.verified_at),
    verificationNote: row.verification_note,
    riskFlags: parseRiskFlags(row.risk_flags),
    clientEmail: row.client_email,
    clientName: row.client_name,
    clientPhone: row.client_phone,
    pricing: {
      mode: row.billing_mode,
      baseRateCents: row.base_rate_cents,
      hours: row.charter_hours == null ? null : Number(row.charter_hours),
      gratuityCents: row.gratuity_cents,
      depositCents: row.deposit_cents,
      fareCents: row.fare_cents,
      totalCents: row.total_cents,
    },
    tripType: row.trip_type || 'point_to_point',
    airline: row.airline || null,
    flightNumber: row.flight_number || null,
    terminal: row.terminal || null,
    serviceLevel: row.service_level || null,
    fbo: row.fbo || null,
    tailNumber: row.tail_number || null,
    luggageCount: row.luggage_count == null ? 0 : Number(row.luggage_count),
    returnDateTime: iso(row.return_datetime),
    stops: Array.isArray(row.stops) ? row.stops : [],
    idempotencyKey: row.idempotency_key || null,
    trackingToken: row.tracking_token || null,
    trackingExpiresAt: iso(row.tracking_expires_at),
    confirmationCode: row.confirmation_code || null,
    driverLocation: null,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function rowToReview(row) {
  if (!row) return null;
  return {
    bookingId: row.booking_id,
    clientEmail: row.client_email,
    driverId: row.driver_id,
    rating: row.rating,
    feedback: row.feedback,
    updatedAt: iso(row.updated_at),
  };
}

/* -------------------------------- drivers -------------------------------- */

const DRIVER_COLUMNS = `
  id, display_name, phone, email, status, created_at, updated_at, deleted_at,
  access_code_salt, access_code_hash, access_code_attempts, access_code_attempt_at,
  access_code_updated_at, last_login_at
`;

function rowToDriver(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.display_name,
    phone: row.phone || '',
    email: row.email ? row.email.trim() : '',
    status: row.status,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    deletedAt: iso(row.deleted_at),
    hasAccessCode: Boolean(row.access_code_salt && row.access_code_hash),
    accessCodeUpdatedAt: iso(row.access_code_updated_at),
    lastLoginAt: iso(row.last_login_at),
  };
}

async function listDrivers() {
  const result = await db.query(`SELECT ${DRIVER_COLUMNS} FROM drivers ORDER BY id`);
  return result.rows.map(rowToDriver);
}

async function getDriverRecord(driverId) {
  const result = await db.query(`SELECT ${DRIVER_COLUMNS} FROM drivers WHERE id = $1`, [driverId]);
  return rowToDriver(result.rows[0]);
}

/* ------------------------- chauffeur access codes ------------------------- */

async function getDriverAuthRecord(driverId) {
  const result = await db.query(
    `SELECT ${DRIVER_COLUMNS}
       FROM drivers
      WHERE id = $1 AND deleted_at IS NULL`,
    [driverId]
  );
  const driver = rowToDriver(result.rows[0]);
  if (!driver) return null;
  return {
    ...driver,
    accessCodeSalt: result.rows[0].access_code_salt || null,
    accessCodeHash: result.rows[0].access_code_hash || null,
  };
}

async function setDriverAccessCode(driverId, salt, hash) {
  const result = await db.query(
    `UPDATE drivers
        SET access_code_salt = $2,
            access_code_hash = $3,
            access_code_attempts = 0,
            access_code_attempt_at = NULL,
            access_code_updated_at = now(),
            updated_at = now()
      WHERE id = $1
      RETURNING ${DRIVER_COLUMNS}`,
    [driverId, salt, hash]
  );
  return rowToDriver(result.rows[0]);
}

async function clearDriverAccessCode(driverId) {
  const result = await db.query(
    `UPDATE drivers
        SET access_code_salt = NULL,
            access_code_hash = NULL,
            access_code_attempts = 0,
            access_code_attempt_at = NULL,
            access_code_updated_at = NULL,
            updated_at = now()
      WHERE id = $1
      RETURNING ${DRIVER_COLUMNS}`,
    [driverId]
  );
  return rowToDriver(result.rows[0]);
}

async function recordDriverAuthFailure(driverId) {
  await db.query(
    `UPDATE drivers
        SET access_code_attempts = access_code_attempts + 1,
            access_code_attempt_at = now()
      WHERE id = $1`,
    [driverId]
  );
}

async function resetDriverAuthFailures(driverId) {
  await db.query(
    `UPDATE drivers
        SET access_code_attempts = 0, access_code_attempt_at = NULL
      WHERE id = $1`,
    [driverId]
  );
}

async function recordDriverLogin(driverId) {
  await db.query('UPDATE drivers SET last_login_at = now() WHERE id = $1', [driverId]);
}

async function createDriverSession(tokenHash, driverId, expiresAt) {
  await db.query('DELETE FROM driver_sessions WHERE expires_at <= now()');
  await db.query(
    'INSERT INTO driver_sessions (token_hash, driver_id, expires_at) VALUES ($1, $2, $3)',
    [tokenHash, driverId, expiresAt]
  );
}

async function findDriverSession(tokenHash) {
  const result = await db.query(
    `SELECT d.*
       FROM drivers d
       JOIN driver_sessions s ON s.driver_id = d.id
      WHERE s.token_hash = $1 AND s.expires_at > now() AND d.deleted_at IS NULL`,
    [tokenHash]
  );
  return rowToDriver(result.rows[0]);
}

async function deleteDriverSession(tokenHash) {
  await db.query('DELETE FROM driver_sessions WHERE token_hash = $1', [tokenHash]);
}

async function deleteDriverSessionsFor(driverId) {
  await db.query('DELETE FROM driver_sessions WHERE driver_id = $1', [driverId]);
}

async function createDriver({ id, name, phone, email, status }) {
  const result = await db.query(
    `INSERT INTO drivers (id, display_name, phone, email, status)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING ${DRIVER_COLUMNS}`,
    [id, name, phone || null, email || null, status]
  );
  return rowToDriver(result.rows[0]);
}

async function updateDriver(currentId, { id, name, phone, email, status }) {
  const result = await db.query(
    `UPDATE drivers
        SET id = $1, display_name = $2, phone = $3, email = $4, status = $5, deleted_at = NULL, updated_at = now()
      WHERE id = $6
      RETURNING ${DRIVER_COLUMNS}`,
    [id, name, phone || null, email || null, status, currentId]
  );
  return rowToDriver(result.rows[0]);
}

async function updateDriverProfile(driverId, { name, phone }) {
  const result = await db.query(
    `UPDATE drivers
        SET display_name = $1, phone = $2, updated_at = now()
      WHERE id = $3 AND deleted_at IS NULL
      RETURNING ${DRIVER_COLUMNS}`,
    [name, phone || null, driverId]
  );
  return rowToDriver(result.rows[0]);
}

async function softDeleteDriver(driverId) {
  const result = await db.query(
    `UPDATE drivers
        SET deleted_at = now(), updated_at = now()
      WHERE id = $1 AND deleted_at IS NULL
      RETURNING ${DRIVER_COLUMNS}`,
    [driverId]
  );
  return rowToDriver(result.rows[0]);
}

async function reactivateDriver(driverId, { name, phone }) {
  const result = await db.query(
    `UPDATE drivers
        SET display_name = $1, phone = $2, status = 'available', deleted_at = NULL, updated_at = now()
      WHERE id = $3
      RETURNING ${DRIVER_COLUMNS}`,
    [name, phone || null, driverId]
  );
  return rowToDriver(result.rows[0]);
}

/* --------------------------- driver submissions --------------------------- */

function rowToSubmission(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    driverId: row.driver_id,
    name: row.name,
    phone: row.phone || '',
    action: row.action,
    source: row.source,
    submittedAt: iso(row.submitted_at),
  };
}

async function recordDriverSubmission({ driverId, name, phone, action, source = 'driver_portal' }) {
  const result = await db.query(
    `INSERT INTO driver_submissions (driver_id, name, phone, action, source)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, driver_id, name, phone, action, source, submitted_at`,
    [driverId, name, phone || null, action, source]
  );
  return rowToSubmission(result.rows[0]);
}

async function listDriverSubmissions() {
  const result = await db.query(`
    SELECT id, driver_id, name, phone, action, source, submitted_at
      FROM driver_submissions
     ORDER BY submitted_at DESC, id DESC
  `);
  return result.rows.map(rowToSubmission);
}

/* ------------------------------- accounts ------------------------------- */

async function createAccount({ role, name, email, passwordSalt, passwordHash }) {
  return db.withTransaction(async (client) => {
    const inserted = await client.query(
      `INSERT INTO accounts (role, display_name, email, password_salt, password_hash)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id`,
      [role, name, email, passwordSalt, passwordHash]
    );
    const accountId = inserted.rows[0].id;

    if (role === 'dispatcher') {
      await client.query('INSERT INTO dispatchers (account_id) VALUES ($1)', [accountId]);
    }

    const user = await client.query(`${ACCOUNT_SELECT} WHERE a.id = $1`, [accountId]);
    return rowToUser(user.rows[0]);
  });
}

async function findUser(role, email) {
  const result = await db.query(`${ACCOUNT_SELECT} WHERE a.role = $1 AND a.email = $2`, [role, email]);
  return rowToUser(result.rows[0]);
}

async function updatePassword(accountId, passwordSalt, passwordHash) {
  await db.query(
    'UPDATE accounts SET password_salt = $2, password_hash = $3, updated_at = now() WHERE id = $1',
    [accountId, passwordSalt, passwordHash]
  );
}

async function setResetToken(accountId, tokenHash, expiresAt) {
  await db.query(
    'UPDATE dispatchers SET reset_token = $2, reset_token_expires = $3 WHERE account_id = $1',
    [accountId, tokenHash, expiresAt]
  );
}

async function clearResetToken(accountId) {
  await db.query(
    'UPDATE dispatchers SET reset_token = NULL, reset_token_expires = NULL WHERE account_id = $1',
    [accountId]
  );
}

async function findDispatcherByResetToken(tokenHash) {
  const result = await db.query(
    `${ACCOUNT_SELECT} WHERE d.reset_token = $1 AND a.role = 'dispatcher'`,
    [tokenHash]
  );
  return rowToUser(result.rows[0]);
}

/* --------------------------- account administration --------------------------- */

const ADMIN_ACCOUNT_COLUMNS = `
  a.id, a.role, a.display_name, a.email, a.created_at, a.disabled_at, d.is_admin,
  (SELECT count(*)::int FROM sessions s WHERE s.account_id = a.id AND s.expires_at > now()) AS active_sessions
`;

function rowToAdminAccount(row) {
  if (!row) return null;
  return {
    id: row.id,
    role: row.role,
    name: row.display_name,
    email: row.email,
    isAdmin: Boolean(row.is_admin),
    disabled: Boolean(row.disabled_at),
    disabledAt: iso(row.disabled_at),
    activeSessions: Number(row.active_sessions || 0),
    createdAt: iso(row.created_at),
  };
}

async function listAccounts() {
  const result = await db.query(
    `SELECT ${ADMIN_ACCOUNT_COLUMNS}
     FROM accounts a
     LEFT JOIN dispatchers d ON d.account_id = a.id
     ORDER BY a.role ASC, a.created_at ASC`
  );
  return result.rows.map(rowToAdminAccount);
}

async function findAccountById(accountId) {
  if (!UUID_PATTERN.test(String(accountId || ''))) return null;
  const result = await db.query(
    `SELECT ${ADMIN_ACCOUNT_COLUMNS}
     FROM accounts a
     LEFT JOIN dispatchers d ON d.account_id = a.id
     WHERE a.id = $1`,
    [accountId]
  );
  return rowToAdminAccount(result.rows[0]);
}

async function setAccountDisabled(accountId, disabled) {
  await db.query(
    `UPDATE accounts
        SET disabled_at = CASE WHEN $2 THEN now() ELSE NULL END, updated_at = now()
      WHERE id = $1`,
    [accountId, Boolean(disabled)]
  );
}

async function setDispatcherAdmin(accountId, isAdmin) {
  await db.query(
    `INSERT INTO dispatchers (account_id, is_admin) VALUES ($1, $2)
     ON CONFLICT (account_id) DO UPDATE SET is_admin = EXCLUDED.is_admin`,
    [accountId, Boolean(isAdmin)]
  );
}

async function countActiveAdmins() {
  const result = await db.query(
    `SELECT count(*)::int AS n
       FROM dispatchers d
       JOIN accounts a ON a.id = d.account_id
      WHERE d.is_admin AND a.disabled_at IS NULL`
  );
  return result.rows[0].n;
}

async function renameAccount(accountId, name) {
  await db.query('UPDATE accounts SET display_name = $2, updated_at = now() WHERE id = $1', [accountId, name]);
}

async function updateEmail(accountId, email) {
  await db.query('UPDATE accounts SET email = $2, updated_at = now() WHERE id = $1', [accountId, email]);
}

/* ------------------------------- app settings ------------------------------- */

async function getSetting(key) {
  const result = await db.query('SELECT value FROM app_settings WHERE key = $1', [key]);
  return result.rows[0] ? result.rows[0].value : null;
}

async function setSetting(key, value) {
  await db.query(
    `INSERT INTO app_settings (key, value, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [key, value]
  );
}

/* --------------------------------- audit log -------------------------------- */

async function recordAudit({ actorId = null, actorEmail = null, action, target = null, detail = null }) {
  await db.query(
    `INSERT INTO audit_log (actor_account_id, actor_email, action, target, detail)
     VALUES ($1, $2, $3, $4, $5)`,
    [actorId, actorEmail, action, target, detail ? JSON.stringify(detail) : null]
  );
}

async function listAudit(limit = 50) {
  const result = await db.query(
    `SELECT id, actor_email, action, target, detail, created_at
       FROM audit_log ORDER BY created_at DESC LIMIT $1`,
    [limit]
  );
  return result.rows.map((row) => ({
    id: Number(row.id),
    actorEmail: row.actor_email,
    action: row.action,
    target: row.target,
    detail: row.detail,
    createdAt: iso(row.created_at),
  }));
}

/* ------------------------------ sign-in codes ------------------------------ */

async function replaceLoginCode({ role, email, codeHash, codeSalt, expiresAt }) {
  return db.withTransaction(async (client) => {
    await client.query(
      `DELETE FROM login_codes
        WHERE expires_at <= now()
           OR (consumed_at IS NOT NULL AND consumed_at < now() - interval '1 day')`
    );
    await client.query('DELETE FROM login_codes WHERE role = $1 AND email = $2', [role, email]);
    const inserted = await client.query(
      `INSERT INTO login_codes (role, email, code_hash, code_salt, expires_at)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id`,
      [role, email, codeHash, codeSalt, expiresAt]
    );
    return inserted.rows[0].id;
  });
}

async function findActiveLoginCode(role, email) {
  const result = await db.query(
    `SELECT id, code_hash, code_salt, attempts, expires_at
       FROM login_codes
      WHERE role = $1 AND email = $2 AND consumed_at IS NULL AND expires_at > now()
      ORDER BY created_at DESC
      LIMIT 1`,
    [role, email]
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    id: row.id,
    codeHash: row.code_hash,
    codeSalt: row.code_salt,
    attempts: row.attempts,
    expiresAt: new Date(row.expires_at).getTime(),
  };
}

async function incrementLoginCodeAttempts(codeId) {
  await db.query('UPDATE login_codes SET attempts = attempts + 1 WHERE id = $1', [codeId]);
}

async function consumeLoginCode(codeId) {
  await db.query('UPDATE login_codes SET consumed_at = now() WHERE id = $1', [codeId]);
}

async function deleteLoginCodesFor(role, email) {
  await db.query('DELETE FROM login_codes WHERE role = $1 AND email = $2', [role, email]);
}

/* -------------------------------- sessions (admin) ------------------------------- */

async function listActiveSessions() {
  const result = await db.query(
    `SELECT s.token_hash, s.account_id, s.created_at, s.expires_at,
            a.email, a.role, a.display_name
       FROM sessions s
       JOIN accounts a ON a.id = s.account_id
      WHERE s.expires_at > now()
      ORDER BY s.created_at DESC`
  );
  return result.rows.map((row) => ({
    id: row.token_hash,
    accountId: row.account_id,
    email: row.email,
    role: row.role,
    name: row.display_name,
    createdAt: iso(row.created_at),
    expiresAt: iso(row.expires_at),
  }));
}

/* ------------------------------- sessions ------------------------------- */

async function createSession(tokenHash, accountId, expiresAt) {
  // Opportunistic cleanup keeps the table small without a cron job.
  await db.query('DELETE FROM sessions WHERE expires_at <= now()');
  await db.query(
    'INSERT INTO sessions (token_hash, account_id, expires_at) VALUES ($1, $2, $3)',
    [tokenHash, accountId, expiresAt]
  );
}

async function findSessionUser(tokenHash) {
  const result = await db.query(
    `${ACCOUNT_SELECT}
     JOIN sessions s ON s.account_id = a.id
     WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [tokenHash]
  );
  return rowToUser(result.rows[0]);
}

async function deleteSession(tokenHash) {
  await db.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
}

async function deleteSessionsForAccount(accountId) {
  await db.query('DELETE FROM sessions WHERE account_id = $1', [accountId]);
}

/* ------------------------------- bookings ------------------------------- */

async function listBookings() {
  const result = await db.query(`SELECT ${BOOKING_COLUMNS} FROM bookings ORDER BY created_at ASC`);
  return result.rows.map(rowToBooking);
}

async function listBookingsSince(sinceIso) {
  const result = sinceIso
    ? await db.query(
      `SELECT ${BOOKING_COLUMNS} FROM bookings WHERE pickup_datetime >= $1 ORDER BY created_at ASC`,
      [sinceIso]
    )
    : await db.query(`SELECT ${BOOKING_COLUMNS} FROM bookings ORDER BY created_at ASC`);
  return result.rows.map(rowToBooking);
}

async function getBooking(id) {
  if (!UUID_PATTERN.test(String(id || ''))) return null;
  const result = await db.query(`SELECT ${BOOKING_COLUMNS} FROM bookings WHERE id = $1`, [id]);
  return rowToBooking(result.rows[0]);
}

async function findBookingByIdempotencyKey(key) {
  if (!key) return null;
  const result = await db.query(`SELECT ${BOOKING_COLUMNS} FROM bookings WHERE idempotency_key = $1`, [String(key)]);
  return rowToBooking(result.rows[0]);
}

async function findBookingByTrackingToken(token) {
  if (!token) return null;
  const result = await db.query(
    `SELECT ${BOOKING_COLUMNS} FROM bookings
     WHERE tracking_token = $1 AND (tracking_expires_at IS NULL OR tracking_expires_at > now())`,
    [String(token)]
  );
  return rowToBooking(result.rows[0]);
}

async function findBookingByConfirmationCode(code) {
  if (!code) return null;
  const result = await db.query(`SELECT ${BOOKING_COLUMNS} FROM bookings WHERE confirmation_code = $1`, [String(code).toUpperCase()]);
  return rowToBooking(result.rows[0]);
}

async function insertLead(lead) {
  const result = await db.query(
    `INSERT INTO sales_leads (name, email, company, fleet_size, plan, message)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, created_at`,
    [lead.name, lead.email, lead.company || null, lead.fleetSize || null, lead.plan || null, lead.message || null]
  );
  return { id: result.rows[0].id, createdAt: iso(result.rows[0].created_at) };
}

async function createBooking(booking) {
  const result = await db.query(
    `INSERT INTO bookings (
       pickup_location, dropoff_location, pickup_datetime, vehicle_type,
       passenger_count, status, driver_id, assigned_vehicle, luggage_notes,
       beverage_request, special_requests, preferred_driver_id,
       client_email, client_name, client_phone, billing_mode, base_rate_cents, charter_hours,
       gratuity_cents, deposit_cents, fare_cents, total_cents, cancellation_reason,
       verification_status, verified_by, verified_at, verification_note, risk_flags,
       trip_type, airline, flight_number, terminal, service_level, fbo, tail_number,
       luggage_count, return_datetime, stops, idempotency_key, tracking_token, tracking_expires_at,
       confirmation_code
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,
       $29,$30,$31,$32,$33,$34,$35,$36,$37,$38,$39,$40,$41,$42)
     RETURNING ${BOOKING_COLUMNS}`,
    [
      booking.pickupLocation,
      booking.dropoffLocation,
      booking.pickupDateTime,
      booking.vehicleType,
      booking.passengerCount,
      booking.status || 'pending',
      booking.driverId || null,
      booking.assignedVehicle || null,
      booking.luggageNotes || null,
      booking.beverageRequest || null,
      booking.specialRequests || null,
      booking.preferredDriverId || null,
      booking.clientEmail || null,
      booking.clientName || null,
      booking.clientPhone || null,
      booking.pricing.mode,
      booking.pricing.baseRateCents,
      booking.pricing.hours,
      booking.pricing.gratuityCents,
      booking.pricing.depositCents,
      booking.pricing.fareCents,
      booking.pricing.totalCents,
      booking.cancellationReason || null,
      booking.verificationStatus || 'unreviewed',
      booking.verifiedBy || null,
      booking.verifiedAt || null,
      booking.verificationNote || null,
      JSON.stringify(Array.isArray(booking.riskFlags) ? booking.riskFlags : []),
      booking.tripType || 'point_to_point',
      booking.airline || null,
      booking.flightNumber || null,
      booking.terminal || null,
      booking.serviceLevel || null,
      booking.fbo || null,
      booking.tailNumber || null,
      booking.luggageCount || 0,
      booking.returnDateTime || null,
      JSON.stringify(Array.isArray(booking.stops) ? booking.stops : []),
      booking.idempotencyKey || null,
      booking.trackingToken || null,
      booking.trackingExpiresAt || null,
      booking.confirmationCode || null,
    ]
  );
  return rowToBooking(result.rows[0]);
}

async function insertDemoBookings(rows) {
  return db.withTransaction(async (client) => {
    const inserted = [];
    for (const booking of rows) {
      const result = await client.query(
        `INSERT INTO bookings (
           pickup_location, dropoff_location, pickup_datetime, vehicle_type,
           passenger_count, status, driver_id, assigned_vehicle, luggage_notes,
           beverage_request, special_requests, preferred_driver_id,
           client_email, client_name, client_phone, billing_mode, base_rate_cents, charter_hours,
           gratuity_cents, deposit_cents, fare_cents, total_cents, created_at, cancellation_reason
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24)
         RETURNING ${BOOKING_COLUMNS}`,
        [
          booking.pickupLocation,
          booking.dropoffLocation,
          booking.pickupDateTime,
          booking.vehicleType,
          booking.passengerCount,
          booking.status,
          booking.driverId,
          booking.assignedVehicle,
          booking.luggageNotes,
          booking.beverageRequest || null,
          booking.specialRequests || null,
          booking.preferredDriverId || null,
          booking.clientEmail,
          booking.clientName,
          booking.clientPhone || null,
          booking.pricing.mode,
          booking.pricing.baseRateCents,
          booking.pricing.hours,
          booking.pricing.gratuityCents,
          booking.pricing.depositCents,
          booking.pricing.fareCents,
          booking.pricing.totalCents,
          booking.createdAt,
          booking.cancellationReason || null,
        ]
      );
      inserted.push(rowToBooking(result.rows[0]));
    }
    return inserted;
  });
}

async function updateBooking(id, changes) {
  if (!UUID_PATTERN.test(String(id || ''))) return null;

  const assignments = [];
  const values = [];
  const push = (column, value) => {
    values.push(value);
    assignments.push(`${column} = $${values.length}`);
  };

  if (Object.hasOwn(changes, 'status')) push('status', changes.status);
  if (Object.hasOwn(changes, 'driverId')) push('driver_id', changes.driverId);
  if (Object.hasOwn(changes, 'assignedVehicle')) push('assigned_vehicle', changes.assignedVehicle);
  if (Object.hasOwn(changes, 'luggageNotes')) push('luggage_notes', changes.luggageNotes);
  if (Object.hasOwn(changes, 'cancellationReason')) push('cancellation_reason', changes.cancellationReason);
  if (Object.hasOwn(changes, 'verificationStatus')) push('verification_status', changes.verificationStatus);
  if (Object.hasOwn(changes, 'verifiedBy')) push('verified_by', changes.verifiedBy);
  if (Object.hasOwn(changes, 'verifiedAt')) push('verified_at', changes.verifiedAt);
  if (Object.hasOwn(changes, 'verificationNote')) push('verification_note', changes.verificationNote);
  if (Object.hasOwn(changes, 'riskFlags')) {
    push('risk_flags', JSON.stringify(Array.isArray(changes.riskFlags) ? changes.riskFlags : []));
  }
  for (const field of [
    ['tripType', 'trip_type'],
    ['airline', 'airline'],
    ['flightNumber', 'flight_number'],
    ['terminal', 'terminal'],
    ['serviceLevel', 'service_level'],
    ['fbo', 'fbo'],
    ['tailNumber', 'tail_number'],
    ['luggageCount', 'luggage_count'],
    ['returnDateTime', 'return_datetime'],
    ['trackingToken', 'tracking_token'],
    ['trackingExpiresAt', 'tracking_expires_at'],
  ]) {
    if (Object.hasOwn(changes, field[0])) push(field[1], changes[field[0]]);
  }
  if (Object.hasOwn(changes, 'stops')) {
    push('stops', JSON.stringify(Array.isArray(changes.stops) ? changes.stops : []));
  }

  if (Object.hasOwn(changes, 'pricing')) {
    const quote = changes.pricing;
    push('billing_mode', quote.mode);
    push('base_rate_cents', quote.baseRateCents);
    push('charter_hours', quote.hours);
    push('gratuity_cents', quote.gratuityCents);
    push('deposit_cents', quote.depositCents);
    push('fare_cents', quote.fareCents);
    push('total_cents', quote.totalCents);
  }

  if (assignments.length === 0) return getBooking(id);

  values.push(id);
  const result = await db.query(
    `UPDATE bookings SET ${assignments.join(', ')}, updated_at = now()
     WHERE id = $${values.length}
     RETURNING ${BOOKING_COLUMNS}`,
    values
  );
  return rowToBooking(result.rows[0]);
}

async function listClientTrips(clientEmail) {
  const result = await db.query(
    `SELECT ${BOOKING_COLUMNS} FROM bookings
     WHERE client_email = $1 ORDER BY pickup_datetime DESC`,
    [clientEmail]
  );
  return result.rows.map(rowToBooking);
}

async function getDriverEmail(driverId) {
  const result = await db.query('SELECT email FROM drivers WHERE id = $1', [driverId]);
  const email = result.rows[0] && result.rows[0].email;
  return typeof email === 'string' && email.trim() ? email.trim() : null;
}

async function setDriverEmail(driverId, email) {
  const value = email ? String(email).trim().toLowerCase() : null;
  if (value !== null && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    return { error: 'Enter a valid email address, or leave it blank.' };
  }
  await db.query('UPDATE drivers SET email = $2, updated_at = now() WHERE id = $1', [driverId, value]);
  return { updated: true, email: value };
}

async function listManifest(driverId) {
  const result = await db.query(
    `SELECT ${BOOKING_COLUMNS} FROM bookings
     WHERE driver_id = $1 AND status NOT IN ('dropped_off', 'completed', 'cancelled')
     ORDER BY pickup_datetime ASC`,
    [driverId]
  );
  return result.rows.map(rowToBooking);
}

async function countDriverCompletions(driverId) {
  const result = await db.query(
    `SELECT COUNT(*)::int AS total
     FROM bookings
     WHERE driver_id = $1 AND status = 'completed'
       AND updated_at >= date_trunc('day', now())`,
    [driverId]
  );
  return result.rows[0].total;
}

async function listActiveTrips() {
  const result = await db.query(
    `SELECT ${BOOKING_COLUMNS} FROM bookings
     WHERE driver_id IS NOT NULL AND status NOT IN ('dropped_off', 'completed', 'cancelled')
     ORDER BY pickup_datetime ASC`
  );
  return result.rows.map(rowToBooking);
}

/* ------------------------------ telemetry ------------------------------ */

async function recordTelemetry({ driverId, bookingId, latitude, longitude, accuracy, heading, speed, recordedAt }) {
  const result = await db.query(
    `INSERT INTO driver_telemetry
       (driver_id, booking_id, latitude, longitude, accuracy, heading, speed, recorded_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     RETURNING id`,
    [driverId, bookingId, latitude, longitude, accuracy, heading, speed, recordedAt]
  );
  return result.rows[0].id;
}

async function latestTelemetryByDriver() {
  const result = await db.query(
    `SELECT DISTINCT ON (driver_id)
       driver_id, booking_id, latitude, longitude, accuracy, heading, speed, recorded_at
     FROM driver_telemetry
     ORDER BY driver_id, recorded_at DESC, id DESC`
  );

  const map = new Map();
  result.rows.forEach((row) => {
    map.set(row.driver_id, {
      driverId: row.driver_id,
      bookingId: row.booking_id,
      latitude: Number(row.latitude),
      longitude: Number(row.longitude),
      accuracy: row.accuracy == null ? null : Number(row.accuracy),
      heading: row.heading == null ? null : Number(row.heading),
      speed: row.speed == null ? null : Number(row.speed),
      recordedAt: iso(row.recorded_at),
    });
  });
  return map;
}

async function countTelemetry() {
  const result = await db.query('SELECT count(*)::int AS total FROM driver_telemetry');
  return result.rows[0].total;
}

/* --------------------------- dispatch pings --------------------------- */

async function recordDispatchPings(driverIds) {
  if (!Array.isArray(driverIds) || driverIds.length === 0) return 0;
  const result = await db.query(
    'INSERT INTO dispatch_pings (driver_id) SELECT unnest($1::varchar[]) RETURNING id',
    [driverIds]
  );
  return result.rowCount;
}

async function latestDispatchPing(driverId) {
  const result = await db.query(
    `SELECT created_at FROM dispatch_pings
      WHERE driver_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1`,
    [driverId]
  );
  return result.rows[0]?.created_at ? iso(result.rows[0].created_at) : null;
}

/* --------------------------- reviews / feedback --------------------------- */

async function upsertReview({ bookingId, clientEmail, driverId, rating, feedback }) {
  const result = await db.query(
    `INSERT INTO trip_reviews (booking_id, client_email, driver_id, rating, feedback)
     VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (booking_id) DO UPDATE
       SET rating = EXCLUDED.rating,
           feedback = EXCLUDED.feedback,
           driver_id = EXCLUDED.driver_id,
           updated_at = now()
     RETURNING booking_id, client_email, driver_id, rating, feedback, updated_at`,
    [bookingId, clientEmail, driverId, rating, feedback]
  );
  return rowToReview(result.rows[0]);
}

async function listReviewsForClient(clientEmail) {
  const result = await db.query(
    'SELECT booking_id, client_email, driver_id, rating, feedback, updated_at FROM trip_reviews WHERE client_email = $1',
    [clientEmail]
  );
  const map = new Map();
  result.rows.forEach((row) => map.set(row.booking_id, rowToReview(row)));
  return map;
}

async function insertFeedback({ clientEmail, category, message }) {
  const result = await db.query(
    `INSERT INTO app_feedback (client_email, category, message)
     VALUES ($1,$2,$3) RETURNING id, created_at`,
    [clientEmail, category, message]
  );
  return { id: result.rows[0].id, createdAt: iso(result.rows[0].created_at) };
}

module.exports = {
  UUID_PATTERN,
  rowToUser,
  rowToBooking,
  listDrivers,
  getDriverRecord,
  getDriverAuthRecord,
  setDriverAccessCode,
  clearDriverAccessCode,
  recordDriverAuthFailure,
  resetDriverAuthFailures,
  recordDriverLogin,
  createDriverSession,
  findDriverSession,
  deleteDriverSession,
  deleteDriverSessionsFor,
  createDriver,
  updateDriver,
  updateDriverProfile,
  softDeleteDriver,
  reactivateDriver,
  recordDriverSubmission,
  listDriverSubmissions,
  createAccount,
  findUser,
  updatePassword,
  setResetToken,
  clearResetToken,
  findDispatcherByResetToken,
  listAccounts,
  findAccountById,
  setAccountDisabled,
  setDispatcherAdmin,
  countActiveAdmins,
  renameAccount,
  updateEmail,
  getSetting,
  setSetting,
  recordAudit,
  listAudit,
  replaceLoginCode,
  findActiveLoginCode,
  incrementLoginCodeAttempts,
  consumeLoginCode,
  deleteLoginCodesFor,
  listActiveSessions,
  createSession,
  findSessionUser,
  deleteSession,
  deleteSessionsForAccount,
  listBookings,
  listBookingsSince,
  getBooking,
  createBooking,
  insertDemoBookings,
  findBookingByIdempotencyKey,
  findBookingByTrackingToken,
  findBookingByConfirmationCode,
  insertLead,
  updateBooking,
  listClientTrips,
  getDriverEmail,
  setDriverEmail,
  listManifest,
  listActiveTrips,
  recordTelemetry,
  latestTelemetryByDriver,
  countTelemetry,
  countDriverCompletions,
  recordDispatchPings,
  latestDispatchPing,
  upsertReview,
  listReviewsForClient,
  insertFeedback,
  hashToken: (token) => crypto.createHash('sha256').update(token).digest('hex'),
};
