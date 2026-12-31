# India Visit — Backend Scalability Remediation Report

**Date:** 2026-12-30  
**Related Audit:** `BACKEND_SCALABILITY_AUDIT.md`  
**Verdict:** **CONDITIONAL PASS**

---

## 1. Summary of Changes

All **18** collection-wide `store.list(..., 200)` calls in `server/` were replaced with indexed, field-scoped `store.query()` calls (keyset cursor pagination) or Firestore `.count()` aggregations.

### Core Infrastructure
| File | Change |
|---|---|
| `server/utils/sanitize.ts` | Added `CursorScalar`, `KeysetCursorPayload` (`{ v, id, f, d }`), `encodeKeysetCursor()`, and strict `decodeKeysetCursor(cursor, expectedSortField, expectedSortOrder)`. Rejects malformed, oversized, legacy offset, and cross-sort/direction replay tokens with `400 VALIDATION_ERROR`. Deprecated legacy offset helpers. |
| `server/repositories/store.ts` | Added `DataStore.query<K>(collection, options)` returning `StorePage<T>` using strict limit clamping `[1, 50]`, `limit + 1` over-fetch by 1, `FieldPath.documentId()` tie-breaker matching sort direction, and opaque keyset cursors (`startAfter`). Added `DataStore.count<K>(collection, filters?)` using Firestore `.count().get()`. Updated `FirestoreDataStore`, `UnconfiguredDataStore` (fails closed `503`), and `InMemoryTestDataStore` (tracks `readMetrics`: `queryCalls`, `countCalls`, `listCalls`, `docsReturned`). Fixed TS narrowing cast on cloned docs. Marked `list()` `@deprecated`. |

### Domain Modules Remediated (12 Modules / 14 Endpoints)
| File | Endpoints | Remediation |
|---|---|---|
| `server/modules/admin/router.ts` | `GET /api/v1/admin/overview` | Replaced 5× `store.list(..., 200)` with 5× `store.count(...)` aggregation queries (0 document body reads). |
| `server/modules/audit/service.ts` & `router.ts` | `GET /api/v1/audit/logs` | Added `listPaged(filters, pagination)` using `store.query('auditLogs', ...)` forwarding `sortOrder`; deprecated `list()`. |
| `server/modules/trips/router.ts` | `GET /api/v1/trips` | Uses `store.query('trips', ...)` scoped to `ownerId == auth.uid` for non-staff roles. |
| `server/modules/itineraries/router.ts` | `GET /api/v1/itineraries` | Uses `store.query('itineraries', ...)` scoped to `ownerId == auth.uid` (non-staff) + optional `tripId`. |
| `server/modules/bookings/router.ts` | `GET /api/v1/bookings` | Uses `store.query('bookings', ...)` with strict role/tenant scoping: partners without `organisationId` fail closed `403`, partners passing foreign `?providerId=` fail closed `403`, travellers pinned to `travellerId == auth.uid`. |
| `server/modules/notifications/router.ts` | `GET /api/v1/notifications` | Uses `store.query('notifications', ...)` strictly pinned to `recipientUid == auth.uid` for all roles (including admins). |
| `server/modules/support/router.ts` | `GET /api/v1/support/tickets` | Uses `store.query('supportTickets', ...)` scoped to `ownerId == auth.uid` for non-staff roles. |
| `server/modules/users/router.ts` | `GET /api/v1/users` | Uses `store.query('users', ...)` with keyset cursor pagination. |
| `server/modules/providers/router.ts` | `GET /api/v1/providers` | Uses `store.query('providers', ...)` pinned to `verificationStatus == 'approved'`; strips `contactEmail`. |
| `server/modules/partners/router.ts` | `GET /api/v1/partners/organisations/:orgId/members` | Validates `paginationQuerySchema`; uses `store.query('organisationMembers', ...)` scoped to `organisationId` & `status == 'active'`; returns standard pagination `meta`. |
| `server/modules/destinations/router.ts` | `GET /api/v1/destinations`, `GET /:slug`, `POST /` | Pinned list to `status == 'published'` with optional `category`/`state` equality filters; `:slug` lookup and `POST /` uniqueness check use `limit: 1`. |
| `server/modules/experiences/router.ts` | `GET /api/v1/experiences` | Pinned to `status == 'published'` with optional `destinationId`, `providerId`, and `category` filters. |

### Indexes & Configuration
| File | Change |
|---|---|
| `firestore.indexes.json` | Created with **58** composite indexes across **11** collections (no duplicate definitions). |
| `firebase/firestore.indexes.json` | Byte-for-byte mirror of root `firestore.indexes.json`. |
| `firebase.json` | Added `"indexes": "firestore.indexes.json"` under `"firestore"`. |

### Type & Test Alignment
| File | Change |
|---|---|
| `tests/security/backendScalability.test.ts` | Added 9 tests covering static zero-`store.list(` enforcement, `admin/overview` exact counts >200 with 0 doc reads, `trips` pagination past doc #200, identical-timestamp tie-breaking on `notifications`, invalid limits/cursors/cross-sort replay `400`, cross-user & cross-tenant isolation including partner `403`, catalog status pinning + `limit: 1` slug lookup, empty results envelope, and `firestore.indexes.json` mirror + `firebase.json` wiring. Fixed `createLogger('error', true)` signature. |
| `tests/security/firebaseFoundation.test.ts` & `rules.static.test.ts` | Updated blueprint count assertion from `20` to `22` to reflect the 20 core required collections plus `TripPlan` and `SharedItinerary` added earlier. |
| `tsconfig.json` | Added `"google.maps"` to `compilerOptions.types` so installed `@types/google.maps` declarations resolve cleanly under `tsc --noEmit`. |
| `src/lib/tripPlannerApi.ts` | Made `id` optional via `Omit<TripPlanRecord, 'id' | ...> & { id?: string }` so `TripPlanner.tsx` typechecks cleanly. |

---

## 2. Keyset Cursor Specification

```json
{
  "v": ["2026-01-01T00:00:00.000Z"],
  "id": "trp_0123456789abcdef",
  "f": "createdAt",
  "d": "desc"
}
```
- Encoded as opaque `base64url` string.
- `v`: Ordered scalar sort field values (`string | number | boolean | null`).
- `id`: Document ID (`__name__`) tie-breaker matching sort direction `d`, guaranteeing deterministic pagination when timestamps collide.
- `f` / `d`: Bound sort field and sort direction; replaying a cursor with a different `sortBy` or `sortOrder` returns `400 VALIDATION_ERROR`.
- Legacy offset cursors and oversized/malformed tokens are rejected with `400 VALIDATION_ERROR`.

---

## 3. Backward Compatibility Notes

- **Response envelope unchanged:** `{ data: [...], meta: { requestId, timestamp, limit, nextCursor, hasMore } }`.
- **Pagination defaults unchanged:** `limit` defaults to `20`, clamped to `[1, 50]`.
- **`GET /api/v1/partners/organisations/:orgId/members`:** Upgraded to return standard pagination `meta` (`limit`, `nextCursor`, `hasMore`) while preserving `data` array shape.
- **Behavioral tightening (intentional):**
  - Malformed or offset-based cursors now return `400` instead of silently restarting at page 1.
  - `GET /api/v1/destinations?state=...` now requires exact casing in Firestore until `stateLower` is added and backfilled.
  - Partners without `organisationId` or querying another org's `providerId` on `GET /api/v1/bookings` now receive `403`.

---

## 4. Verification Results

| Command / Check | Outcome |
|---|---|
| `npm run test:security` | **PASS** — 8/8 files, 91/91 tests passed |
| `npx vitest run` | **8 passed, 2 skipped (10 files) · 91 passed, 25 skipped (116 total)** *(emulator tests skipped: `JAVA_MISSING`)* |
| `npm run lint` (`tsc --noEmit`) | **PASS** — 0 errors |
| `npm run build` (`vite build && esbuild`) | **PASS** — production build succeeded |
| `bun audit` | **PASS** — 0 vulnerabilities (542 packages checked) |
| Mirror integrity (`diff -u`) | **PASS** — all 4 pairs byte-for-byte identical |
| `grep -rnIE '\.list\(' server/` | **PASS** — 0 occurrences |

---

## 5. Pre-Production Checklist (User-Owned GCP Project)

1. Install JDK 17/21 and run `npm run test:emulator` (14 Firestore tests) and `npm run test:emulator:storage` (11 Storage tests).
2. Deploy indexes (`firebase deploy --only firestore:indexes`) in your target GCP project and wait for all **58** composite indexes to report `READY`.
3. Add explicit `.limit(...)` bounds to the 6 client-side `getDocs()` calls in `src/lib/portalApi.ts` (lines 285–291) and `src/lib/tripPlannerApi.ts` (line 125).
4. Backfill `stateLower` on `destinations` if case-insensitive `?state=` filtering is required.
5. Add extra composite indexes before exposing unindexed filter + sort permutations (e.g., `bookings` by `providerId + status + preferredDate DESC`).
