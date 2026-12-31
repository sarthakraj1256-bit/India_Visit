# India Visit — Backend Scalability & Production-Readiness Audit

**Audit Date:** 2026-12-30  
**Scope:** Express API (`server/`), `DataStore` repository layer, Firestore composite indexes (`firestore.indexes.json` and `firebase/firestore.indexes.json`), cursor pagination contract, multi-tenant authorization boundaries, and client-side Firestore query bounding (`src/lib/`).  
**Environment Constraints:** No deployments, no production Firebase modifications, no billing changes, and no IAM changes were performed.

---

## Executive Verdict: **CONDITIONAL PASS**

All **18** legacy collection-wide `store.list(..., 200)` call sites across **12 backend modules / 14 HTTP endpoints** have been eliminated and replaced with **field-scoped, indexed `store.query()` calls (keyset cursor pagination, `limit + 1` over-fetch by 1, hard cap `50`)** or **server-side `store.count()` aggregations**. All **91** offline security/scalability/static tests pass, `tsc --noEmit` exits cleanly (`0` errors), the production build succeeds, `bun audit` reports `0` vulnerabilities across `542` packages, and all `4` mirrored config/rule/index pairs are byte-for-byte identical.

The verdict is **CONDITIONAL PASS** (not unconditional `PASS`) because:
1. **Live Firestore & Storage Emulator tests remain skipped (`25` tests)** in this container due to missing Java (`JAVA_MISSING`).
2. **Composite index deployment & live query plan validation** against real Firestore Enterprise/Standard must be executed in a user-owned GCP project (`firebase deploy --only firestore:indexes`) before production traffic.
3. **Optional non-default filter + sort permutations** (e.g., `bookings` combining `providerId + status + preferredDate DESC`, or `destinations` with `category + createdAt DESC`) are not all pre-indexed to avoid index write amplification; enabling them in production UI requires adding matching indexes first.
4. **Client-side Firestore queries** in `src/lib/portalApi.ts` (5 queries) and `src/lib/tripPlannerApi.ts` (1 query) are strictly owner-scoped but do not yet include explicit `.limit(...)` bounds.
5. **Exact-match `state` filtering** on `GET /api/v1/destinations?state=...` is now case-sensitive in Firestore (previously `.toLowerCase()` in memory). A `stateLower` field backfill is recommended for case-insensitive UX.

---

## 1. Complete Inventory of Eliminated `store.list()` Call Sites

Prior to remediation, `server/` contained **18** `store.list()` calls that fetched up to `200` arbitrary documents per request before filtering, authorizing, sorting, or counting in Node.js memory.

**Verification after remediation:** `grep -rnIE '\.list\(' server/` returns **0 matches**.

| # | Original Call Site | Affected Endpoint | Previous Behavior | Replacement Pattern | Max Docs Read / Request |
|---|---|---|---|---|---|
| 1 | `server/modules/admin/router.ts:62` | `GET /api/v1/admin/overview` | `store.list('users', 200)` then `.length` | `store.count('users')` | **0 doc bodies** (index aggregation) |
| 2 | `server/modules/admin/router.ts:63` | `GET /api/v1/admin/overview` | `store.list('trips', 200)` then `.length` | `store.count('trips')` | **0 doc bodies** (index aggregation) |
| 3 | `server/modules/admin/router.ts:64` | `GET /api/v1/admin/overview` | `store.list('bookings', 200)` then filter `requested` | `store.count('bookings', [status == 'requested'])` | **0 doc bodies** (index aggregation) |
| 4 | `server/modules/admin/router.ts:65` | `GET /api/v1/admin/overview` | `store.list('supportTickets', 200)` then filter `open` | `store.count('supportTickets', [status == 'open'])` | **0 doc bodies** (index aggregation) |
| 5 | `server/modules/admin/router.ts:66` | `GET /api/v1/admin/overview` | `store.list('providers', 200)` then filter `pending` | `store.count('providers', [verificationStatus == 'pending'])` | **0 doc bodies** (index aggregation) |
| 6 | `server/modules/audit/service.ts:62` | `GET /api/v1/audit/logs` | `store.list('auditLogs', 200)` + in-memory filter | `store.query('auditLogs', ...)` scoped by `actorUid`, `resourceType`, `outcome` | `limit + 1` (default `21`, max `51`) |
| 7 | `server/modules/trips/router.ts:27` | `GET /api/v1/trips` | `store.list('trips', 200)` + owner filter | `store.query('trips', ...)` pinned `ownerId == auth.uid` (non-staff) | `limit + 1` (default `21`, max `51`) |
| 8 | `server/modules/itineraries/router.ts:33` | `GET /api/v1/itineraries` | `store.list('itineraries', 200)` + owner/trip filter | `store.query('itineraries', ...)` pinned `ownerId == auth.uid` (non-staff) + optional `tripId` | `limit + 1` (default `21`, max `51`) |
| 9 | `server/modules/bookings/router.ts:41` | `GET /api/v1/bookings` | `store.list('bookings', 200)` + in-memory tenant filter | `store.query('bookings', ...)` with strict role/tenant scoping & fail-closed `403` | `limit + 1` (default `21`, max `51`) |
| 10 | `server/modules/notifications/router.ts:21` | `GET /api/v1/notifications` | `store.list('notifications', 200)` + recipient filter | `store.query('notifications', ...)` pinned `recipientUid == auth.uid` for **all** roles | `limit + 1` (default `21`, max `51`) |
| 11 | `server/modules/support/router.ts:25` | `GET /api/v1/support/tickets` | `store.list('supportTickets', 200)` + owner filter | `store.query('supportTickets', ...)` pinned `ownerId == auth.uid` (non-staff) | `limit + 1` (default `21`, max `51`) |
| 12 | `server/modules/users/router.ts:63` | `GET /api/v1/users` | `store.list('users', 200)` + slice | `store.query('users', ...)` ordered by `createdAt` + `__name__` | `limit + 1` (default `21`, max `51`) |
| 13 | `server/modules/providers/router.ts:24` | `GET /api/v1/providers` | `store.list('providers', 200)` + approved filter | `store.query('providers', ...)` pinned `verificationStatus == 'approved'` (`contactEmail` stripped) | `limit + 1` (default `21`, max `51`) |
| 14 | `server/modules/partners/router.ts:21` | `GET /api/v1/partners/organisations/:orgId/members` | `store.list('organisationMembers', 200)` + org/status filter | `store.query('organisationMembers', ...)` pinned `organisationId == orgId` & `status == 'active'` | `limit + 1` (default `21`, max `51`) |
| 15 | `server/modules/destinations/router.ts:34` | `GET /api/v1/destinations` | `store.list('destinations', 200)` + published/cat/state filter | `store.query('destinations', ...)` pinned `status == 'published'` + optional `category`/`state` | `limit + 1` (default `21`, max `51`) |
| 16 | `server/modules/destinations/router.ts:60` | `GET /api/v1/destinations/:slug` | `store.list('destinations', 200)` + `.find()` | `store.query('destinations', [slug, status == 'published'], limit: 1)` | **1 doc** |
| 17 | `server/modules/destinations/router.ts:78` | `POST /api/v1/destinations` | `store.list('destinations', 200)` + `.some()` uniqueness check | `store.query('destinations', [slug], limit: 1)` | **1 doc** |
| 18 | `server/modules/experiences/router.ts:39` | `GET /api/v1/experiences` | `store.list('experiences', 200)` + published/filter | `store.query('experiences', ...)` pinned `status == 'published'` + optional `destinationId`/`providerId`/`category` | `limit + 1` (default `21`, max `51`) |

*Note:* `DataStore.list()` remains marked `@deprecated` on the interface strictly for legacy test-harness inspection inside `tests/security/api.security.test.ts` and `tests/security/travellerPortal.audit.test.ts`. No production runtime route invokes it.

---

## 2. Read-Cost & Scalability Analysis

| Operation | Before (200-doc scan) | After (Indexed Keyset / Count) | Cost Reduction at 10k Docs | Correctness Impact |
|---|---|---|---|---|
| `GET /api/v1/admin/overview` | `1,000` doc reads (`5 × 200`) | `5` `.count()` index aggregations | **~99.5% read reduction** (billed 1 read per 1,000 index entries) | Fixed silent truncation bug above 200 records |
| `GET /api/v1/destinations/:slug` | `200` doc reads | `1` doc read | **99.5% read reduction** | Eliminated false `404` when catalog exceeds 200 destinations |
| `POST /api/v1/destinations` slug check | `200` doc reads | `1` doc read | **99.5% read reduction** | Eliminated silent duplicate slugs past doc #200 |
| Standard list endpoints (`limit=20`) | `200` doc reads | `21` doc reads max (`limit + 1`) | **89.5% read reduction** per page | Eliminated missing user records past doc #200 |
| Empty result sets | `200` doc reads | `0` doc reads | **100% read reduction** | Returns `{ data: [], meta: { limit, nextCursor: null, hasMore: false } }` |

---

## 3. Security & Authorization Findings Discovered During Audit

1. **Partner tenant fail-closed gap on `GET /api/v1/bookings` (Fixed):**
   - Previously, in-memory filtering allowed partner accounts without an `organisationId` or partners supplying another organisation's `?providerId=` to fall through instead of failing closed.
   - **Fix:** Partner accounts with missing `organisationId` now return `403 FORBIDDEN`. Partner requests specifying a mismatched `providerId` now return `403 FORBIDDEN`. Travellers are unconditionally pinned to `travellerId == auth.uid`.
2. **Malformed cursor silent fallback (Fixed):**
   - Previously, `decodeCursor()` swallowed invalid base64/JSON tokens and silently reset to offset `0`.
   - **Fix:** `decodeKeysetCursor()` strictly validates token size, JSON schema, scalar types, `sortField`, and `sortOrder`, rejecting malformed, legacy offset, or cross-sort replay cursors with `400 VALIDATION_ERROR`.
3. **Public catalog status tampering (Verified & Pinned):**
   - `GET /api/v1/destinations`, `GET /api/v1/destinations/:slug`, `GET /api/v1/experiences`, and `GET /api/v1/providers` unconditionally pin `status == 'published'` or `verificationStatus == 'approved'` regardless of query parameters.
4. **Notification isolation across all roles (Verified & Pinned):**
   - `GET /api/v1/notifications` pins `recipientUid == auth.uid` even for `admin` and `super_admin`.

---

## 4. Firestore Composite Index Coverage (`firestore.indexes.json`)

**Total Composite Indexes:** `58` across `11` collections (mirrored byte-for-byte at `firebase/firestore.indexes.json` and wired in `firebase.json`).

| Collection | Index Count | Indexed Query Shapes |
|---|---|---|
| `trips` | 2 | `(ownerId, createdAt DESC/ASC)` |
| `tripPlans` | 1 | `(ownerId, updatedAt DESC)` |
| `itineraries` | 6 | `(ownerId, createdAt DESC/ASC)`, `(ownerId, tripId, createdAt DESC/ASC)`, `(tripId, createdAt DESC/ASC)` |
| `bookings` | 17 | Scoped by `travellerId`, `providerId`, `status`, `tripId` with `createdAt`/`preferredDate` |
| `notifications` | 2 | `(recipientUid, createdAt DESC/ASC)` |
| `supportTickets` | 2 | `(ownerId, createdAt DESC/ASC)` |
| `providers` | 2 | `(verificationStatus, createdAt DESC/ASC)` |
| `organisationMembers` | 2 | `(organisationId, status, createdAt DESC/ASC)` |
| `destinations` | 8 | `(status, name ASC/DESC)`, `(status, createdAt DESC/ASC)`, `(status, category/state/slug, name)` |
| `experiences` | 8 | `(status, createdAt DESC/ASC)`, `(status, title)`, `(status, priceHintUsd)`, `(status, destinationId/providerId/category, createdAt DESC)` |
| `auditLogs` | 8 | Combinations of `actorUid`, `resourceType`, `outcome` with `createdAt DESC/ASC` |

---

## 5. Remaining Gaps & Pre-Production Notes

1. **Client SDK Query Limits (Low/Medium):**
   - `src/lib/portalApi.ts` lines `285–291` issue `5` owner-scoped `getDocs(...)` calls (`trips`, `itineraries`, `bookingRequests`, `supportTickets`, `notifications`) without `.limit(...)`.
   - `src/lib/tripPlannerApi.ts` line `125` issues an owner-scoped `getDocs(...)` query on `tripPlans` without `.limit(...)`.
   - By contrast, `src/lib/firestoreClient.ts` already enforces bounded `.limit(bounded)`. Adding `.limit(50)` or pagination to those `6` client queries is recommended before scale launch.
2. **Case-Sensitive `state` Filter (Low):**
   - `GET /api/v1/destinations?state=Rajasthan` matches exact case in Firestore. To restore case-insensitive search without scanning, add a normalized `stateLower` field on write and backfill existing docs.
3. **Unindexed Optional Filter + Sort Combinations (Low/Medium):**
   - High-cardinality optional combinations not listed in Section 4 (e.g., `bookings` with `providerId + status + preferredDate DESC` or `experiences` with `destinationId + priceHintUsd`) will raise `FAILED_PRECONDITION` in live Firestore until added to `firestore.indexes.json` and deployed.
4. **Live Emulator Execution Blocked in Container (Blocker for unconditional PASS):**
   - `tests/emulator/` Firestore (`14` tests) and Storage (`11` tests) suites cannot run without JDK 17/21 installed.
5. **Note on Unwired Frontend Trip Planner Modules:**
   - Earlier created Trip Planner UI components (`src/components/planner/*`, `src/hooks/useGooglePlaces.ts`, `src/lib/tripPlannerApi.ts`) compile cleanly with `tsc --noEmit` and `vite build`, but remain unwired from `App.tsx`, `Navbar.tsx`, and `TravellerPortal.tsx`. They were intentionally left untouched during this backend scalability audit.

---

## 6. Verification Evidence

| Check | Result |
|---|---|
| `grep -rnIE '\.list\(' server/` | **0 matches** |
| `npm run test:security` | **8/8 files, 91/91 tests passed** |
| `npx vitest run` | **8 passed, 2 skipped (10 files) · 91 passed, 25 skipped (116 total)** |
| `tsc --noEmit` (`lint_applet`) | **Passed (0 errors)** |
| `compile_applet` (`vite build` + `esbuild`) | **Build succeeded** |
| `bun audit` | **0 vulnerabilities (542 packages checked)** |
| Mirror parity (`diff -u`) | **4/4 identical** (`firestore.rules`, `storage.rules`, `firebase-blueprint.json`, `firestore.indexes.json`) |
