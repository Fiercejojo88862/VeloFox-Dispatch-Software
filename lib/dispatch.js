'use strict';

/**
 * Pure scheduling helpers used by the dispatch desk. Keeping these separate
 * from Express makes the conflict rules easy to test and reuse.
 */

const DEFAULT_SERVICE_MINUTES = 90;
const TURNAROUND_MINUTES = 30;
const DEADHEAD_MINUTES = 20;
const DEADHEAD_AIRPORT_MINUTES = 35;
const ACTIVE_STATUSES = new Set(['pending', 'confirmed', 'assigned', 'en_route', 'arrived', 'passenger_aboard']);
const AIRPORT_PATTERN = /\b(EWR|JFK|LGA|TEB)\b|airport|terminal|FBO|Signature|Meridian|Atlantic|Jet Aviation/i;

function serviceMinutes(booking) {
  const minutes = Number(booking?.pricing?.serviceMinutes);
  if (Number.isFinite(minutes) && minutes > 0) return minutes;
  return DEFAULT_SERVICE_MINUTES;
}

function serviceWindow(booking) {
  const start = Date.parse(booking?.pickupDateTime);
  if (!Number.isFinite(start)) return null;
  const duration = serviceMinutes(booking) * 60_000;
  return { start, end: start + duration + TURNAROUND_MINUTES * 60_000 };
}

function windowsOverlap(a, b) {
  return a.start < b.end && b.start < a.end;
}

function normalizePlace(value) {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Time a chauffeur needs between dropping one client and collecting the next.
 * Without a routing provider this is a conservative estimate: nothing when the
 * two addresses match, longer when either end is an airport or FBO.
 */
function deadheadMinutes(earlier, later) {
  const from = normalizePlace(earlier?.dropoffLocation);
  const to = normalizePlace(later?.pickupLocation);
  if (from && to && from === to) return 5;
  if (AIRPORT_PATTERN.test(`${from} ${to}`)) return DEADHEAD_AIRPORT_MINUTES;
  return DEADHEAD_MINUTES;
}

/**
 * True when two open rides cannot be served by the same chauffeur or vehicle,
 * accounting for service time, turnaround, and the deadhead run between them.
 * Each argument is `{ booking, window }`.
 */
function assignmentsCollide(a, b) {
  if (!a || !b) return false;
  const [earlier, later] = a.window.start <= b.window.start ? [a, b] : [b, a];
  const required = (serviceMinutes(earlier.booking)
    + TURNAROUND_MINUTES
    + deadheadMinutes(earlier.booking, later.booking)) * 60_000;
  return later.window.start - earlier.window.start < required;
}

function minutesUntilPickup(booking, now = Date.now()) {
  const start = Date.parse(booking?.pickupDateTime);
  if (!Number.isFinite(start)) return null;
  return Math.round((start - now) / 60_000);
}

/**
 * Find open rides that would clash with the proposed driver/vehicle assignment.
 * `changes` may contain `driverId`, `assignedVehicle` and `excludeId`.
 */
function findConflicts(bookings, candidate, changes = {}) {
  const candidateWindow = serviceWindow(candidate);
  if (!candidateWindow) return [];

  const driverId = changes.driverId !== undefined ? changes.driverId : candidate.driverId;
  const vehicle = changes.assignedVehicle !== undefined ? changes.assignedVehicle : candidate.assignedVehicle;
  const excludeId = changes.excludeId || candidate.id;

  return bookings.filter((booking) => {
    if (!booking || booking.id === excludeId || !ACTIVE_STATUSES.has(booking.status)) return false;
    const sameDriver = driverId && booking.driverId === driverId;
    const sameVehicle = vehicle && booking.assignedVehicle === vehicle;
    if (!sameDriver && !sameVehicle) return false;
    const window = serviceWindow(booking);
    if (!window) return false;
    return assignmentsCollide(
      { booking, window: candidateWindow },
      { booking, window },
    );
  });
}

module.exports = {
  DEFAULT_SERVICE_MINUTES,
  TURNAROUND_MINUTES,
  DEADHEAD_MINUTES,
  DEADHEAD_AIRPORT_MINUTES,
  serviceMinutes,
  serviceWindow,
  windowsOverlap,
  deadheadMinutes,
  assignmentsCollide,
  minutesUntilPickup,
  findConflicts,
};
