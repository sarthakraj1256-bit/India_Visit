# India Visit — Phase 3 Defect Remediation Log

**Audit Cycle:** Phase 3.8 (plus carryover summary of verified fixes from Phases 3.6–3.7)

---

## Phase 3.8 Remediations Applied

### DEF-38-01 — Unbounded Client Firestore Queries in Traveller Portal (Medium)
- **Location:** `src/lib/portalApi.ts` (lines 285–293)
- **Risk:** In client-SDK mode, five owner-scoped `getDocs()` calls (`trips`, `itineraries`, `bookingRequests`, `supportTickets`, `notifications`) did not apply a document `limit(...)`, risking oversized read charges and slow loads as accounts accumulate history.
- **Fix:** Imported `limit` from `firebase/firestore` and added `limit(50)` to all five queries, matching the API mode (`?limit=50`).
- **Verification:** Static assertion added in `tests/security/infoCmsPhase38.test.ts`; full suite (191/191) and `tsc --noEmit` passed.

### DEF-38-02 — Oversized Eager Public Landing Bundle (Medium — Performance)
- **Location:** `src/App.tsx`, `vite.config.ts`
- **Risk:** `TravellerPortal`, `TripPlanner`, `SharedItineraryView`, `TravellerInfoCenter`, and the entire `InfoCmsDashboard` admin CMS were eagerly imported into the main landing bundle, producing a **2,695.43 kB (701.85 kB gzip)** initial script download for every public visitor.
- **Fix:** Converted all five route-level views in `src/App.tsx` to `React.lazy()` wrapped in accessible `<Suspense fallback={<RouteLoadingFallback />}>` boundaries (`role="status"`, `aria-live="polite"`), and added `vendor-firebase` and `vendor-pdf` manual chunks in `vite.config.ts`. `chunkSizeWarningLimit` was left untouched so remaining advisories stay visible.
- **Verification:** Production build main bundle dropped from **2,695.43 kB (701.85 kB gzip)** to **503.82 kB (145.14 kB gzip)** — an **81.3% reduction**. Admin CMS code (`432.30 kB`) is now downloaded only when navigating to the CMS view.

### DEF-38-03 — Scheduler Secret Length Branch Before Constant-Time Compare (Low — Defense-in-Depth)
- **Location:** `server/modules/infoCms/maintenanceRouter.ts` (`createSchedulerTriggerHandler`, lines 911–916)
- **Risk:** Checking `a.length !== b.length` prior to `crypto.timingSafeEqual(a, b)` introduces a minor length-oracle branch.
- **Fix:** Hashed both the configured secret and provided header value with SHA-256 to fixed 32-byte digests before calling `crypto.timingSafeEqual(configuredDigest, providedDigest)`.
- **Verification:** Tested with empty, wrong, prefix (`length - 1`), extended (`length + 6`), and valid secrets in `tests/security/infoCmsPhase38.test.ts`; all invalid inputs return `401` with zero secret leakage.

---

## Verified Carryover Fixes (Phases 3.6–3.7)
- **Phase 3.6:** Resolved duplicate `NotificationRecord` identifier in `router.ts`, aligned imports and rate-limit error class in `maintenanceRouter.ts`, updated `fetchCmsApiWithMeta` usage in `infoCmsApi.ts`, and aligned `AuditService`/`createAuthMiddleware` test wiring in `infoCmsPhase36.test.ts`.
- **Phase 3.7:** Aligned `lastCheckOutcome` literals (`connection_failed`), exact `CmsCategorySlug` values, and `profile.purposeOfVisit` filtering across `router.ts` and `infoCmsPublicApi.ts`; refined static assertions in `infoCmsPhase37.test.ts` for independent non-government SEO markup and safe rendering.

---

## Open / Deferred Items (Not Defects in Code)
- **Live Firebase Emulator run:** Deferred until run in an environment with JDK 17/21 installed (`JAVA_MISSING` here).
- **External scheduler activation:** Optional operational step — requires setting `CMS_SCHEDULER_SECRET` and configuring Cloud Scheduler/cron.
- **DNS rebinding egress hardening:** Residual infrastructure defense-in-depth note documented in `PHASE_3_SECURITY_AUDIT.md`.
