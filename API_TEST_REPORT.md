# India Visit — API & Security Test Report

**Date:** 2026-12-30  
**Test Runner:** Vitest v5.1.2 + Supertest v7.3.2  
**Suites Executed:**
- `tests/security/api.security.test.ts` (**28 passed, 0 failed**)
- `tests/security/clientSdkArchitecture.test.ts` (**7 passed, 0 failed**)
- `tests/security/firestoreProbe.test.ts` (**7 passed, 0 failed**)
- `tests/security/rules.remediation.test.ts` (**6 passed, 0 failed**)
- `tests/security/rules.static.test.ts` (**13 passed, 0 failed**)
- `tests/emulator/firestore.rules.emulator.test.ts` (**10 skipped — Java unavailable; NOT executed live**)  
**Total:** **61 passed, 0 failed, 10 skipped** (duration: 5.38s)  
**Dependency Audit:** `bun audit` — **0 vulnerabilities found** (517 packages checked)  
**Build & Type-Check:** `compile_applet` (Vite + esbuild) and `tsc --noEmit` — **Passed** (0 errors)

## 1. Coverage Matrix

| Requested Category | Executed Tests | Result | Notes |
| --- | --- | --- | --- |
| Authentication | Missing header (`401 UNAUTHENTICATED`), malformed scheme (`401`), invalid/expired token (`401`), valid session (`200`), suspended account (`403 ACCOUNT_SUSPENDED`), unverified email mutation (`403`), privileged MFA (`403 MFA_REQUIRED` → `200`), App Check (`401 APP_CHECK_REQUIRED` → `200`) | PASS (8/8) | Uses mock `TokenVerifier` implementing the production interface |
| Authorization / RBAC & Ticket-Scoped PII | Default deny on privileged routes; self-role escalation blocked; `admin` blocked from assigning `admin` (audited); `partner_owner` cross-org isolation & `partner_staff` invite cap; `travellerProfiles` denies `support_agent` without grant (`403`, audited) and permits only with active unexpired `supportPiiGrants` tied to open assigned ticket (`200`, audited); unpublished drafts hidden & provider `contactEmail` stripped; audit log `PUT`/`PATCH`/`DELETE` denied (`403`) | PASS (7/7) | Authoritative role/org loaded server-side |
| Invalid Input, Injection & Date Guards | Inverted dates on `POST /trips` and `PATCH /trips/:id`, invalid path IDs, NoSQL operator keys (`$gt`), `__proto__` pollution, `<script>` XSS rejection, malformed JSON (`400`), oversized payload (`413`) | PASS (4/4+) | Global `rejectInjectionPayload` + strict Zod schemas |
| File Upload Security | Blocks `.svg`, `.html`, `../` traversal, oversized avatar (`>2 MB`), MIME mismatch; accepts safe `.jpg` avatar and `.pdf` document | PASS (1/1) | `POST /api/v1/admin/uploads/validate` |
| Idempotency & State Machines | Missing `Idempotency-Key` (`400`), duplicate booking replay (`201` + `Idempotency-Replayed: true`), cross-trip booking (`403`), terminal booking reopen (`409`), completed trip edit blocked even for admins (`409`), unauthorized org booking transition returns `403` without leaking state, partner skipping booking state (`403`), admin skipping booking state (`409`), valid `requested → reviewing → confirmed → completed`, cross-agent ticket hijacking (`403`), closed ticket reopen (`409`) | PASS (3/3) | Backend routers aligned with `firestore.rules` |
| Rate Limits | Booking limiter (`429 RATE_LIMITED`) and AI concierge limiter (`429 RATE_LIMITED`) | PASS (1/1) | Tested with tight deterministic window overrides |
| API Contract, CORS, Fail-Closed & Logging | Strict CORS allowlist; `/api/v1/openapi.json` returns OpenAPI 3.1.0 with ≥15 tags; `UnconfiguredDataStore` fails closed `503` without stack trace; `NODE_ENV=production` rejects `ALLOWED_ORIGINS=*`; logger redacts secrets & PII | PASS (5/5) | Full API integration via Supertest |
| Client-SDK Architecture & Admin Probe | `client_sdk_only` health check, gated Admin SDK initialization, `firestoreProbe` error classification | PASS (14/14) | Covers `clientSdkArchitecture.test.ts` + `firestoreProbe.test.ts` |
| Firestore Rules & Schema Parity (Static) | Byte-for-byte mirror (`firestore.rules` == `firebase/firestore.rules`), default-deny, locked collections, `hasTicketScopedPiiAccess`, `isValidEmergencyContact`, `isValidProviderCreate`, `isValidExperience`, `isValidBookingTransition`, `isValidTripTransition`, `isValidTicketTransition`, Storage MIME/size/SVG/HTML checks, `.env.example` hygiene | PASS (19/19) | **Static/schema only** — does not replace live emulator |
| Firestore Rules (Live Emulator) | 10 `@firebase/rules-unit-testing` suites covering all 7 remediations & default-deny | **SKIPPED (0/10 executed)** | `npm run test:emulator` exited with `Could not spawn java -version` |

## 2. Environment Checks Performed

- `firebase` CLI: present (`/usr/local/bin/firebase`)
- `java` (required for Firebase Local Emulator Suite): **missing** (`JAVA=MISSING`)
- `firebase-applet-config.json`: present (`gen-lang-client-0966069065` / `ai-studio-indiavisit-d9fe454f-afba-4be9-ac29-3ab75ee8ae42`)
- `diff -u firestore.rules firebase/firestore.rules`: **IDENTICAL** (559 lines each)
- `bun audit`: **0 vulnerabilities** across 517 packages

## 3. Honest Gaps & Remaining Verification

- **Live Firestore Emulator Suite Not Executed:** `npm run test:emulator` failed because Java is not installed in this container. Run it in a local or CI environment with JDK 11+ before deploying `firestore.rules`.
- **Live Cloud Run / Admin SDK IAM Not Enabled in Preview:** `ENABLE_ADMIN_FIRESTORE` remains `false` in the AI Studio preview sandbox; Admin SDK Firestore tests run against `InMemoryTestDataStore`.
- **Distributed Rate Limiting:** Switch `express-rate-limit` to Redis/Memorystore before multi-instance Cloud Run autoscaling.
- **This report does not claim the backend is production-ready solely because offline tests pass.** Complete live emulator rules testing, dedicated production Cloud Run IAM deployment, and load/penetration testing before public launch.
