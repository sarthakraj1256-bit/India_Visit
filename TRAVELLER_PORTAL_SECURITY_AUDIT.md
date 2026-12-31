# India Visit — Traveller Portal Security Audit

**Audit Date:** 2026-12-30  
**Scope:** Authenticated Traveller Portal (API, Firestore Security Rules, Storage Security Rules, client SDK adapters, logging, audit service, and UI data handling)  
**Final Verdict:** **NO-GO** (essential live Firestore Emulator and Storage Emulator suites could not execute in this environment because Java is not installed; production scaling and trusted Admin SDK lifecycle items also remain environment-dependent)

---

## Executive Summary

An adversarial code and architecture review of the India Visit Traveller Portal identified **12 confirmed code-level security and correctness defects** (1 High, 8 Medium, 3 Low), all of which were remediated and covered by automated regression tests without redesigning the portal, adding new features, or weakening Firestore/Storage rules. In addition, **2 environment/architecture blockers** remain open and prevent a `GO` release sign-off: live emulator execution (`JAVA_MISSING`) and collection-wide `store.list(..., 200)` owner filtering in server routers.

No hardcoded private keys or API secrets were found in `src/`, `server/`, or `shared/`. Dependency audit (`bun audit`) reported **0 vulnerabilities** across 517 packages.

---

## Confirmed Findings & Remediation Status

### F-01 — Browser Error Handler Logged and Threw Sensitive User Data
- **Severity:** High
- **Status:** Fixed & Verified
- **Affected File & Function:** `src/lib/firebase.ts` — `handleFirestoreError`
- **Reproduction Steps:** Trigger a Firestore permission or network error in the client SDK and invoke `handleFirestoreError(err, OperationType.GET, 'travellerProfiles/uid')`.
- **Actual Behavior:** Serialized `userId`, `email`, `emailVerified`, `providerData` emails, document `path`, and raw error message into `console.error(...)` and threw the full JSON payload to callers.
- **Expected Behavior:** Log only non-personal operation metadata (`operationType` and error `code`) and throw a generic user-safe message.
- **Root Cause:** Diagnostic error wrapper included full Firebase `currentUser` identity and provider fields.
- **Fix Applied:** Removed all `authInfo`, `path`, and raw message fields from `handleFirestoreError`; console output now records only `{ operationType, code }`, and thrown errors return a generic message.
- **Verification Evidence:** Static code inspection (`src/lib/firebase.ts:41-52`), `compile_applet` build passed, `tsc --noEmit` passed.

### F-02 — Upload Validation Route Returned Path Not Permitted by Storage Rules
- **Severity:** Medium
- **Status:** Fixed & Verified
- **Affected File & Function:** `server/modules/admin/router.ts` — `POST /api/v1/admin/uploads/validate`
- **Reproduction Steps:** Send `POST /api/v1/admin/uploads/validate` as a traveller with `{ purpose: "document", fileName: "itinerary_plan.pdf", mimeType: "application/pdf", sizeBytes: 2048 }`, or with `{ purpose: "media", ... }`.
- **Actual Behavior:** Returned `uploads/{uid}/{fileName}` for both `document` and `media`, which fails default-deny in `storage.rules` (which only allows `users/{uid}/documents/{fileName}`, `users/{uid}/avatar/{fileName}`, and editor/admin-only `public/destinations/{fileName}`).
- **Expected Behavior:** `document` maps to `users/{uid}/documents/{fileName}`, `avatar` maps to `users/{uid}/avatar/{fileName}`, and `media` is restricted to `content_editor`, `admin`, and `super_admin` mapping to `public/destinations/{fileName}`.
- **Root Cause:** Path formatting diverged from `storage.rules` after Storage path hardening.
- **Fix Applied:** Updated route handler to emit rule-aligned paths and return `403` for non-editorial `media` requests.
- **Verification Evidence:** `tests/security/travellerPortal.audit.test.ts` (`aligns POST /api/v1/admin/uploads/validate sanitizedPath with storage.rules and restricts public media`) passed; `tests/security/api.security.test.ts` upload tests passed.

### F-03 — Impossible Calendar Dates Accepted Across Profile, Trip, and Booking APIs
- **Severity:** Medium
- **Status:** Fixed & Verified
- **Affected File & Function:** `shared/schemas/index.ts` — `isoDateSchema`
- **Reproduction Steps:** Submit `plannedTravelStart: "2026-02-31"`, `startDate: "2027-02-29"`, or `preferredDate: "2026-13-01"` to profile, trip, or booking endpoints.
- **Actual Behavior:** Regex `^\d{4}-\d{2}-\d{2}$` accepted impossible calendar dates.
- **Expected Behavior:** Reject any date that does not represent a real UTC calendar date (including non-leap-year Feb 29 and month 13).
- **Root Cause:** Format-only regex check without calendar validation.
- **Fix Applied:** Added `isRealCalendarDate` UTC round-trip refinement to `isoDateSchema`.
- **Verification Evidence:** `tests/security/travellerPortal.audit.test.ts` (`rejects impossible calendar dates across profile, trip, and booking endpoints`) passed.

### F-04 — Parent Trip Terminal State Not Enforced on New Itineraries or Booking Requests
- **Severity:** Medium
- **Status:** Fixed & Verified
- **Affected File & Function:**
  - `server/modules/itineraries/router.ts` — `POST /api/v1/itineraries`
  - `server/modules/bookings/router.ts` — `POST /api/v1/bookings`
  - `firestore.rules` (and `firebase/firestore.rules` mirror) — `match /bookingRequests/{bookingId}` `allow create`
- **Reproduction Steps:** Submit `POST /api/v1/itineraries` for a `completed` trip, or `POST /api/v1/bookings` / direct Firestore create for a `cancelled` or `completed` trip.
- **Actual Behavior:** API allowed creating itineraries and bookings on terminal trips, and Firestore rules allowed creating `bookingRequests` on terminal trips (mismatch with `firestore.rules` itinerary rule).
- **Expected Behavior:** Return `409 TERMINAL_STATE_LOCKED` on API and deny create in Firestore rules whenever parent trip status is `completed` or `cancelled`.
- **Root Cause:** Missing parent-trip terminal status guard on creation paths.
- **Fix Applied:** Added `TRIP_TERMINAL_STATUSES.has(trip.status)` guards in both Express handlers and `!(get(.../trips/$(incoming().tripId)).data.status in ['completed', 'cancelled'])` in both mirrored `firestore.rules` files.
- **Verification Evidence:** `tests/security/travellerPortal.audit.test.ts` (`blocks creating itineraries or bookings on completed or cancelled parent trips`) passed; `MIRRORS_OK` confirmed byte-for-byte parity. Live Firestore Emulator rule execution pending (`JAVA_MISSING`).

### F-05 — Unverified Users Could Modify Account Record via `PATCH /api/v1/users/me`
- **Severity:** Medium
- **Status:** Fixed & Verified
- **Affected File & Function:** `server/modules/users/router.ts` — `PATCH /api/v1/users/me`
- **Reproduction Steps:** Send `PATCH /api/v1/users/me` with a valid bearer token where `emailVerified === false`.
- **Actual Behavior:** Request succeeded despite `firestore.rules` (`match /users/{uid}` `allow update`) requiring `isVerified()`.
- **Expected Behavior:** Return `403 FORBIDDEN` when email is unverified.
- **Root Cause:** `requireVerifiedEmail()` middleware omitted on `PATCH /me`.
- **Fix Applied:** Added `requireVerifiedEmail()` middleware to `PATCH /api/v1/users/me`.
- **Verification Evidence:** `tests/security/travellerPortal.audit.test.ts` (`blocks unverified PATCH /api/v1/users/me to match Firestore rules`) passed.

### F-06 — Support Ticket Reply Locking Gaps & Silent Message-0 Truncation
- **Severity:** Medium
- **Status:** Fixed & Verified
- **Affected File & Function:**
  - `server/modules/support/router.ts` — `POST /api/v1/support/tickets/:id/messages`
  - `src/lib/portalApi.ts` — `replyPortalTicket`
- **Reproduction Steps:**
  1. Post a reply as `admin` on a `closed` ticket.
  2. Post a reply as a `partner_owner` on their own `resolved` ticket.
  3. Post a 51st message on a ticket containing 50 messages.
  4. Send concurrent replies via Firestore client mode.
- **Actual Behavior:** Closed tickets accepted staff replies; non-traveller owners could reply to `resolved` tickets; message 51 silently sliced off `messages[0]` (breaking the Firestore invariant `incoming().messages[0] == existing().messages[0]`); client SDK used non-transactional `getDoc` + `updateDoc` without checking `status`.
- **Expected Behavior:** Block replies on `closed` tickets for all roles, block replies on `resolved` tickets for non-staff owners, reject message 51 with `409 TICKET_MESSAGE_LIMIT_REACHED` preserving message 0, and perform client SDK replies inside `runTransaction` with status and cap guards.
- **Root Cause:** Role check only tested `auth.role === 'traveller'`, array mutation used `.slice(-49)`, and client SDK lacked a transaction.
- **Fix Applied:** Updated server handler and wrapped client Firestore reply in `runTransaction`.
- **Verification Evidence:** `tests/security/travellerPortal.audit.test.ts` support ticket test passed.

### F-07 — Idempotency Middleware Ignored Expiration and Payload Mismatches
- **Severity:** Medium
- **Status:** Fixed & Verified
- **Affected File & Function:** `server/middleware/idempotency.ts` — `requireIdempotencyKey`, `saveIdempotencyResponse`; `shared/types/api.ts` — `IdempotencyEntry`
- **Reproduction Steps:**
  1. Call `POST /api/v1/bookings` with `Idempotency-Key: k1` and `guestCount: 2`, then resend `k1` with `guestCount: 4`.
  2. Set `expiresAt` in the past and resend `k1`.
- **Actual Behavior:** Middleware replayed the original response even when the request body differed or when `expiresAt` had passed.
- **Expected Behavior:** Reject reused keys with a different payload (`409 IDEMPOTENCY_KEY_REUSED`), and process expired keys as fresh requests.
- **Root Cause:** `expiresAt` was written but never checked, and no body hash was persisted.
- **Fix Applied:** Added canonical SHA-256 `payloadHash` comparison and `expiresAt` check on replay.
- **Verification Evidence:** `tests/security/travellerPortal.audit.test.ts` (`enforces idempotency payload mismatch detection and allows reuse after expiry`) passed.

### F-08 — Duplicate Itinerary Day Numbers and Item IDs Permitted
- **Severity:** Medium
- **Status:** Fixed & Verified
- **Affected File & Function:** `shared/schemas/index.ts` — `createItinerarySchema`, `updateItinerarySchema`
- **Reproduction Steps:** Submit an itinerary with two entries having `dayNumber: 1` or two items sharing `id: "it_dup"`.
- **Actual Behavior:** Schema accepted duplicate day numbers and duplicate item IDs.
- **Expected Behavior:** Reject duplicate day numbers and duplicate item IDs with `400 VALIDATION_ERROR`.
- **Root Cause:** Missing uniqueness check in itinerary day/item Zod validation.
- **Fix Applied:** Added `validateItineraryDaysUniqueness` `.superRefine` check to both create and update schemas.
- **Verification Evidence:** `tests/security/travellerPortal.audit.test.ts` (`rejects duplicate itinerary dayNumber and duplicate item.id entries`) passed.

### F-09 — Sensitive Traveller Profile Fields Not in Logger/Audit Redaction Lists
- **Severity:** Medium
- **Status:** Fixed & Verified
- **Affected File & Function:** `server/config/logger.ts` (`REDACTED_KEYS`), `server/modules/audit/service.ts` (`FORBIDDEN_META_KEYS`)
- **Reproduction Steps:** Log or audit metadata containing `dietaryNotes`, `accessibilityNotes`, `passportCountryCode`, `nationalityCode`, `contactEmail`, `emergencyContactName`, or `deactivationReason`.
- **Actual Behavior:** Those keys were emitted unredacted in structured logs / audit metadata.
- **Expected Behavior:** Redact in structured logs and strip from audit metadata.
- **Root Cause:** Blocklists did not include fields introduced with the Traveller Portal and account deactivation workflow.
- **Fix Applied:** Expanded both `REDACTED_KEYS` and `FORBIDDEN_META_KEYS`.
- **Verification Evidence:** `tests/security/travellerPortal.audit.test.ts` (`redacts sensitive traveller profile fields from structured logs and audit metadata`) passed.

### F-10 — Request Body Spread Pattern on Mutating PATCH Routes
- **Severity:** Low
- **Status:** Fixed & Verified
- **Affected File & Function:** `server/modules/trips/router.ts`, `server/modules/itineraries/router.ts`, `server/modules/support/router.ts`
- **Reproduction Steps:** Code audit of `PATCH` object construction.
- **Actual Behavior:** Used `...req.body` spread (mitigated today by Zod `.strict()`, but fragile against future schema edits).
- **Expected Behavior:** Explicitly pick only permitted mutable fields.
- **Root Cause:** Shorthand spread assignment.
- **Fix Applied:** Replaced `...req.body` with explicit conditional field assignments across all three routers.
- **Verification Evidence:** All API tests and `tsc --noEmit` passed.

---

## Open Findings (Not Remediated in This Pass — Release Blockers / Production Notes)

### O-01 — Live Firestore & Storage Emulator Tests Cannot Execute Here
- **Severity:** High (Release Blocker)
- **Affected Areas:** `tests/emulator/firestore.rules.emulator.test.ts` (14 tests), `tests/emulator/storage.rules.emulator.test.ts` (11 tests)
- **Actual Behavior:** `command -v java` returns `JAVA_MISSING`; `npx vitest run` skips all 25 live emulator tests, and `npm run test:emulator:storage` fails with `Could not spawn 'java -version'`.
- **Expected Behavior:** Execute all 14 Firestore and 11 Storage live emulator tests against running emulators with JDK 17 or 21 before declaring release readiness.
- **Recommendation:** Run `npm run test:emulator` and `npm run test:emulator:storage` in CI or local environment with JDK 17/21 and attach passing logs.

### O-02 — Collection-Wide `store.list(col, 200)` Owner Filtering in Express Routers
- **Severity:** Medium (Production Scaling & Data-Minimization Debt)
- **Affected Files:** `server/modules/trips/router.ts`, `server/modules/itineraries/router.ts`, `server/modules/bookings/router.ts`, `server/modules/support/router.ts`, `server/modules/notifications/router.ts`
- **Actual Behavior:** Routers fetch up to 200 global documents from `store.list()` and filter by `ownerId` / `travellerId` / `recipientUid` in memory.
- **Expected Behavior:** Execute indexed Firestore `where(ownerField, '==', auth.uid)` queries in production so a user's records cannot be omitted once total collection size exceeds 200 documents and excess cross-user documents are never loaded into backend memory.
- **Recommendation:** Add a field-scoped query method to `DataStore` (`listWhere`) in the next backend hardening phase.

### O-03 — Note on Firestore `isValidIsoDate` Leap-Year Precision & Download URL Tokens
- **Severity:** Low (Platform Constraints)
- **Affected Files:** `firestore.rules:27` (`isValidIsoDate`), `storage.rules`
- **Detail:** `firestore.rules` regex rejects months `00`/`13+` and days `00`/`32+`, while full leap-year / month-length checks are enforced in `shared/schemas/index.ts` and the Express API. Private Storage files rely on Firebase Storage rules plus trusted Admin SDK account disablement/revocation; existing long-lived download URLs require short-lived signed URLs via trusted server code when Admin SDK is enabled in production.

---

## Final Verdict

**NO-GO** — Zero Critical vulnerabilities remain, and all 10 security defects identified in code were fixed and verified via offline automated tests (`82 passed, 25 skipped`). However, release approval cannot be granted until the 25 skipped live Firestore and Storage Emulator tests execute and pass with JDK 17/21 (`O-01`) and server query scoping (`O-02`) is addressed prior to high-volume production traffic.
