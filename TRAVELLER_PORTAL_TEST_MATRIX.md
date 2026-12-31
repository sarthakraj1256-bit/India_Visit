# India Visit — Traveller Portal Test Matrix

**Date:** 2026-12-30  
**Important:** Skipped tests are explicitly recorded as **SKIPPED** — never counted as passed.

---

## 1. Execution Summary

| Suite | Command / Runner | Passed | Failed | Skipped | Status |
| --- | --- | ---: | ---: | ---: | --- |
| Traveller Portal Adversarial Audit | `vitest` (`tests/security/travellerPortal.audit.test.ts`) | 8 | 0 | 0 | PASS |
| Backend Security & API Integration | `vitest` (`tests/security/api.security.test.ts`) | 34 | 0 | 0 | PASS |
| Client SDK Architecture | `vitest` (`tests/security/clientSdkArchitecture.test.ts`) | 7 | 0 | 0 | PASS |
| Firestore Probe Safety | `vitest` (`tests/security/firestoreProbe.test.ts`) | 7 | 0 | 0 | PASS |
| Rules Schema & State-Machine Parity | `vitest` (`tests/security/rules.remediation.test.ts`) | 6 | 0 | 0 | PASS |
| Static Rules Audit | `vitest` (`tests/security/rules.static.test.ts`) | 16 | 0 | 0 | PASS |
| Firebase Foundation | `vitest` (`tests/security/firebaseFoundation.test.ts`) | 4 | 0 | 0 | PASS |
| Live Firestore Emulator Rules | `tests/emulator/firestore.rules.emulator.test.ts` | 0 | 0 | 14 | SKIPPED (`JAVA_MISSING`) |
| Live Storage Emulator Rules | `tests/emulator/storage.rules.emulator.test.ts` | 0 | 0 | 11 | SKIPPED (`JAVA_MISSING`) |
| **Total Vitest** | `npx vitest run` | **82** | **0** | **25** | **PARTIAL (NO-GO)** |
| TypeScript Check | `tsc --noEmit` (`lint_applet`) | — | 0 | — | PASS |
| Production Build | `compile_applet` | — | 0 | — | PASS |
| Dependency Security Audit | `bun audit` (517 packages) | — | 0 | — | PASS |
| Rules Mirror Parity | `diff -u` (3 pairs) | 3/3 | 0 | 0 | PASS |

---

## 2. Domain Coverage Matrix

| Domain | Scenario | Automated Test / Evidence | Result |
| --- | --- | --- | --- |
| Auth & Authz | Unauthenticated access denied (401) | `api.security.test.ts` | PASS |
| Auth & Authz | Malformed / short / forged bearer token denied (401) | `api.security.test.ts` | PASS |
| Auth & Authz | Suspended account denied (`403 ACCOUNT_SUSPENDED`) | `api.security.test.ts` | PASS |
| Auth & Authz | Deactivated account & custom claim denied (`403 ACCOUNT_DEACTIVATED`) | `api.security.test.ts` | PASS |
| Auth & Authz | Unverified email blocked on trip create, deactivate, `PATCH /users/me` | `api.security.test.ts`, `travellerPortal.audit.test.ts` | PASS |
| Auth & Authz | Privileged MFA enforcement (`403 MFA_REQUIRED`) | `api.security.test.ts` | PASS |
| Auth & Authz | App Check enforcement when enabled | `api.security.test.ts` | PASS |
| Auth & Authz | Self-role escalation blocked by strict schema | `api.security.test.ts` | PASS |
| Auth & Authz | Direct Firestore bypass rules (live emulator) | `firestore.rules.emulator.test.ts` | SKIPPED (`JAVA_MISSING`) |
| Profile Security | Cross-user & partner profile read denied; support requires active grant | `api.security.test.ts` | PASS |
| Profile Security | Passport issuing country alpha-2 only (rejects passport numbers) | `api.security.test.ts` | PASS |
| Profile Security | Impossible calendar dates rejected (`2026-02-31`, `2027-02-29`, `2026-13-01`) | `travellerPortal.audit.test.ts` | PASS |
| Profile Security | Sensitive fields redacted from logs & stripped from audit metadata | `travellerPortal.audit.test.ts` | PASS |
| Profile Security | Client Firestore error handler strips PII from logs/throws | Static inspection (`src/lib/firebase.ts`) | PASS (static) |
| Trips & Itineraries | Owner-scoped `GET /api/v1/itineraries` | `api.security.test.ts` | PASS |
| Trips & Itineraries | Completed/cancelled trip edit lock (including admin) | `api.security.test.ts` | PASS |
| Trips & Itineraries | Itinerary creation blocked on completed/cancelled parent trip | `travellerPortal.audit.test.ts` | PASS |
| Trips & Itineraries | Duplicate `dayNumber` & duplicate `item.id` rejected | `travellerPortal.audit.test.ts` | PASS |
| Bookings | Mandatory `Idempotency-Key` & replay without duplicate record | `api.security.test.ts` | PASS |
| Bookings | Reused `Idempotency-Key` with mismatched payload (`409`) | `travellerPortal.audit.test.ts` | PASS |
| Bookings | Expired `Idempotency-Key` allows fresh request | `travellerPortal.audit.test.ts` | PASS |
| Bookings | Cross-trip booking denied (`403`) | `api.security.test.ts` | PASS |
| Bookings | Booking creation blocked on completed/cancelled parent trip | `travellerPortal.audit.test.ts` | PASS |
| Bookings | Per-role transition matrix & terminal state lock | `api.security.test.ts` | PASS |
| Support | Agent assignment hijacking denied (`403`) | `api.security.test.ts` | PASS |
| Support | Closed ticket reply denied for all roles (`409`) | `travellerPortal.audit.test.ts` | PASS |
| Support | Resolved ticket reply denied for non-staff owners (`409`) | `travellerPortal.audit.test.ts` | PASS |
| Support | 50-message cap returns `409` preserving message 0 | `travellerPortal.audit.test.ts` | PASS |
| Storage | MIME↔extension mismatch, SVG/HTML, traversal, oversize blocked (API) | `api.security.test.ts` | PASS |
| Storage | `sanitizedPath` matches `storage.rules` & media restricted to editorial/admin | `travellerPortal.audit.test.ts` | PASS |
| Storage | Live Storage Emulator rules (11 tests) | `storage.rules.emulator.test.ts` | SKIPPED (`JAVA_MISSING`) |
| API Hardening | Rate limiting (429), CORS allowlist, OpenAPI 3.1, malformed JSON, oversized body | `api.security.test.ts` | PASS |
| API Hardening | NoSQL operator keys, `__proto__`, script payloads rejected | `api.security.test.ts` | PASS |
| Android / UI | Responsive viewport & keyboard overlap on real device | Not executed in container | NOT RUN |

---

## 3. Environment Blockers Preventing `PASS`

- `command -v java` → `JAVA_MISSING`. Running `npm run test:emulator` and `npm run test:emulator:storage` requires JDK 17 or 21 on `PATH`.
- **Verdict:** **NO-GO** until the 25 skipped live emulator tests execute and pass in CI or local JDK 17/21 environment.
