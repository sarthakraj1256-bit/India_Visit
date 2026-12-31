# India Visit — Traveller Portal Remediation Log

**Date:** 2026-12-30  
**Constraint Compliance:** No redesign, no new features, no weakened Firestore/Storage rules, no production deployments, no service-account keys, no billing changes.

---

## Remediations Applied

| ID | File(s) Modified | Change Summary | Mirror / Impact |
| --- | --- | --- | --- |
| R-01 | `src/lib/firebase.ts` | Sanitized `handleFirestoreError` so `userId`, `email`, `providerData` emails, document `path`, and raw error messages are no longer logged to console or thrown to UI. | Client-only; preserves error throwing contract |
| R-02 | `server/modules/admin/router.ts` | Aligned `POST /api/v1/admin/uploads/validate` `sanitizedPath` to `users/{uid}/avatar/{fileName}`, `users/{uid}/documents/{fileName}`, and editor/admin-only `public/destinations/{fileName}`. | Matches `storage.rules` |
| R-03 | `shared/schemas/index.ts` | Added UTC round-trip `isRealCalendarDate` refinement to `isoDateSchema` and `validateItineraryDaysUniqueness` `.superRefine` to `createItinerarySchema` and `updateItinerarySchema`. | Shared validation across API & client |
| R-04 | `server/modules/users/router.ts` | Added `requireVerifiedEmail()` middleware to `PATCH /api/v1/users/me`. | Aligns API with `firestore.rules` |
| R-05 | `server/modules/itineraries/router.ts` | Rejected `POST /api/v1/itineraries` when parent trip is `completed` or `cancelled`; replaced `...req.body` spread on `PATCH` with explicit field picking. | Aligns API with `firestore.rules` |
| R-06 | `server/modules/bookings/router.ts` | Rejected `POST /api/v1/bookings` when parent trip is `completed` or `cancelled`. | Enforces trip terminal state lock |
| R-07 | `firestore.rules`, `firebase/firestore.rules` | Added parent-trip terminal state check (`!(status in ['completed', 'cancelled'])`) to `bookingRequests` `allow create`. | Mirror verified identical (`MIRRORS_OK`) |
| R-08 | `server/modules/support/router.ts` | Blocked replies on `closed` tickets for all roles, blocked replies on `resolved` tickets for non-staff owners, returned `409 TICKET_MESSAGE_LIMIT_REACHED` at 50 messages instead of truncating `messages[0]`, and replaced `...req.body` spread on `PATCH` with explicit field picking. | Aligns API with `firestore.rules` |
| R-09 | `server/middleware/idempotency.ts`, `shared/types/api.ts` | Added optional `payloadHash` (SHA-256 of canonical body) and `expiresAt` check on idempotency replay; added `IDEMPOTENCY_KEY_REUSED` and `TICKET_MESSAGE_LIMIT_REACHED` to `ApiErrorCode`. | Prevents silent replay mismatch and honors TTL |
| R-10 | `server/modules/trips/router.ts` | Replaced `...req.body` spread on `PATCH` with explicit field picking. | Defense-in-depth |
| R-11 | `server/config/logger.ts`, `server/modules/audit/service.ts` | Expanded `REDACTED_KEYS` and `FORBIDDEN_META_KEYS` to cover `dietarynotes`, `accessibilitynotes`, `passportcountrycode`, `nationalitycode`, `contactemail`, `emergency`, and `deactivationreason`. | Prevents PII leakage in logs/audit |
| R-12 | `src/lib/portalApi.ts` | Wrapped `replyPortalTicket` Firestore client update in `runTransaction` with `resolved`/`closed` status guard and 50-message cap check. | Prevents lost concurrent replies and stale writes |
| R-13 | `src/components/portal/TripsAndItinerariesSection.tsx` | Moved `setCreateOpen(true)` and `onConsumeOpenCreate?.()` from render body into `useEffect`. | Eliminates React render side effect |
| R-14 | `src/components/portal/TravellerPortal.tsx` | Added `aria-current="page"` on active desktop sidebar, mobile quick tabs, and mobile bottom bar buttons. | Improves screen-reader semantics |
| R-15 | `tests/security/travellerPortal.audit.test.ts` | Added 8 targeted adversarial regression tests covering R-02 through R-09 and R-11. | Verified passing (`8/8`) |

---

## Verification After Remediation

- `diff -u` mirror checks (`firestore.rules`, `storage.rules`, `firebase-blueprint.json`): **`MIRRORS_OK`**
- `npx vitest run`: **`82 passed, 25 skipped (107)`** (`7 passed, 2 skipped` files; live emulator files skipped because `JAVA_MISSING`)
- `compile_applet` (`vite build`): **Build succeeded**
- `lint_applet` (`tsc --noEmit`): **Linting completed successfully**
- `bun audit`: **0 vulnerabilities found (517 packages)**

---

## Remaining Work Before Release (`NO-GO`)

1. Install/use JDK 17 or 21 in local or CI environment and run `npm run test:emulator` (14 tests) and `npm run test:emulator:storage` (11 tests).
2. Replace `store.list(col, 200)` in-memory filtering with field-scoped Firestore queries before high-volume production launch.
3. Run manual E2E QA on physical Android viewports (`360×800`, `390×844`, `412×915`) covering Google sign-in, email verification, password reset, and soft-keyboard modal scroll behavior.
