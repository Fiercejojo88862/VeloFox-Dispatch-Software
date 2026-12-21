# VeloFox Dispatch: Testing documentation

How the suite runs: `npm install`, then `npm test` (node's built-in test runner, `node --test`).
Executed December 21, 2026 on the repository at `main` with Node v22.14.0.

Result: **59 tests, 59 passed, 0 failed** (about 2 seconds).

Test files under `test/`: `about-page.test.js`, `accessibility-options.test.js`, `demo-booking.test.js`, `proposal-features.test.js`, `ride-verification.test.js`, `text-filter.test.js`.

## Automated test cases (executed)

| ID | Item under test | Steps | Expected | Actual |
|----|-----------------|-------|----------|--------|
| VT-01 | Demo booking page | Load `public/demo.html` and inspect the lead form and its script | Page exists with the lead form posting to `/api/leads` | Pass (test: demo booking page exists with the lead form and posts to /api/leads) |
| VT-02 | Pricing to booking funnel | Open each pricing tier on the home and pricing pages | Every tier links to its own demo booking page | Pass (test: every pricing tier on the home and pricing pages links to its own demo booking) |
| VT-03 | Demo page tier selection | Open `/demo.html?plan=pro` and change the dropdown | Page shows the selected tier and keeps `?plan=` in sync with the dropdown | Pass (test: demo page shows the selected tier and keeps ?plan= in sync with the dropdown) |
| VT-04 | Lead capture wiring | Inspect `schema.sql`, `lib/repository.js` and `server.js` | Lead capture is wired through schema, repository and server | Pass (test: lead capture is wired in the schema, repository, and server) |
| VT-05 | Lead validation, happy path | Submit a complete demo booking through `validateLead` | Valid booking is accepted | Pass (test: validateLead accepts a complete demo booking and rejects bad input) |
| VT-06 | Lead validation, bad input | Submit bad input to `validateLead` | Invalid input is rejected with reasons | Pass (test: validateLead accepts a complete demo booking and rejects bad input) |
| VT-07 | Client and chauffeur validation | Submit malformed client and chauffeur records | Bad data is rejected | Pass (test: booking validation rejects bad client and chauffeur data) |
| VT-08 | Real names | Filter names with accents, hyphens and particles | Real names pass the input filter | Pass (test: real names with accents, hyphens and particles pass) |
| VT-09 | Joke names | Filter obvious joke and keyboard-walk names | Joke names are rejected | Pass (test: obvious joke and keyboard-walk names are rejected) |
| VT-10 | Names with payloads | Filter names containing links, phones or invisible characters | Suspicious names are handled | Pass (test: names containing links, phones or invisible characters are handled) |
| VT-11 | Free-text fields | Filter free text with normal notes vs abuse and payloads | Normal notes allowed, abuse blocked | Pass (test: free text allows normal notes but blocks abuse and payloads) |
| VT-12 | Location fields | Filter pickup and drop-off values | Addresses accepted, joke values rejected | Pass (test: locations accept addresses but reject joke values) |
| VT-13 | Body sanitizer | Submit text with invisible characters and credentials | Invisible characters stripped, credentials left alone | Pass (test: body sanitizer strips invisible characters but leaves credentials alone) |
| VT-14 | Chauffeur access codes (User accounts) | Inspect stored chauffeur credentials | Access codes are stored only as salted scrypt hashes | Pass (test: chauffeur access codes are salted scrypt hashes) |
| VT-15 | Dispatcher review endpoint (route security) | Call the pending-ride review endpoint without dispatcher rights | Request is gated behind a dispatcher-only endpoint | Pass (test: server gates pending rides behind a dispatcher-only review endpoint) |
| VT-16 | Review queue actions | Open the dispatcher dashboard review queue | Queue shows Accept and Reject actions | Pass (test: dashboard exposes a review queue with Accept and Reject actions) |
| VT-17 | Database persistence (Database) | Persist verification decisions and a fake-ride cancellation reason | Values persist in the database | Pass (test: database persists verification decisions and a fake-ride cancellation reason) |
| VT-18 | Theme controller on every page | Load each public and app page | Every page loads the persistent theme controller | Pass (test: every page loads the persistent theme controller) |
| VT-19 | Live telemetry map | Open the dispatcher dashboard | Dashboard uses the Leaflet live telemetry map | Pass (test: dispatcher dashboard uses Leaflet live telemetry map) |
| VT-20 | Accessibility controls | Open the accessibility menu | Menu exposes contrast, reading and speech controls, translated in every language | Pass (tests: accessibility menu exposes contrast, reading and speech controls; accessibility labels are translated in every language) |

## Manual test cases against the live deployment (executed)

| ID | Item under test | Steps | Expected | Actual |
|----|-----------------|-------|----------|--------|
| LT-01 | Demo request end to end, run 1 | Submit the live demo-request form with valid data | HTTP 201, lead saved, notification email | 201, lead in `sales_leads`, no email arrived |
| LT-02 | Demo request end to end, run 2 | Same as LT-01 | Same as LT-01 | Same result: 201, lead saved, no email |
| LT-03 | Demo request end to end, run 3 | Same as LT-01 | Same as LT-01 | Same result: 201, lead saved, no email |
| LT-04 | Demo request end to end, run 4 | Same as LT-01 | Same as LT-01 | Same result: 201, lead saved, no email |
| LT-05 | Gmail delivery test (after fix) | Submit with the mail path fixed and credentials configured | HTTP 201 and a notification email in the team inbox | 201, and the notification email arrived about two hours later |
| LT-06 | Home page at phone size | Open the live home page at 390x844 | Layout holds at phone width, nav and hero usable | Matches the phone screenshot in the report |
| LT-07 | Pricing page at phone size | Open the live pricing page at 390x844 | Tiers stack cleanly and stay readable | Matches the phone screenshot in the report |

## Notes

- LT-01 through LT-04 are the four no-email runs that drove the mail-path fix described in the individual report; LT-05 is the run that proved the fix end to end.
- The full suite is re-runnable from a clean clone: `npm install && npm test`.
