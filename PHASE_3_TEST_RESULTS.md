# India Visit — Phase 3 Test Results

**Run Date:** 2026-12-31  
**Test Runner:** Vitest v5.1.2 (`npm run test:security`)  
**Type Checker:** TypeScript (`tsc --noEmit`)  
**Bundler:** Vite v8.4.6 + esbuild (`npm run build`)

---

## 1. Automated Security & Regression Suite (`npm run test:security`)

**Overall Result:** **20 / 20 test files passed — 191 / 191 tests passed** (Duration: 27.52s)

| Test File | Tests | Result | Duration |
| --- | ---: | --- | ---: |
| `tests/security/api.security.test.ts` | 34 | Passed | 673 ms |
| `tests/security/infoCmsPhase34.test.ts` | 20 | Passed | 564 ms |
| `tests/security/rules.static.test.ts` | 16 | Passed | 35 ms |
| `tests/security/infoCmsPhase35.test.ts` | 12 | Passed | 454 ms |
| `tests/security/infoCmsPhase36.test.ts` | 12 | Passed | 295 ms |
| `tests/security/infoCmsPhase33.test.ts` | 10 | Passed | 790 ms |
| `tests/security/backendScalability.test.ts` | 9 | Passed | 336 ms |
| `tests/security/infoCmsPhase32.test.ts` | 8 | Passed | 289 ms |
| `tests/security/travellerPortal.audit.test.ts` | 8 | Passed | 236 ms |
| `tests/security/infoCmsPhase31.test.ts` | 7 | Passed | 251 ms |
| `tests/security/infoCmsPhase37.test.ts` | 7 | Passed | 183 ms |
| `tests/security/clientSdkArchitecture.test.ts` | 7 | Passed | 130 ms |
| `tests/security/firestoreProbe.test.ts` | 7 | Passed | 45 ms |
| `tests/security/preparationPhase1.test.ts` | 6 | Passed | 19 ms |
| `tests/security/rules.remediation.test.ts` | 6 | Passed | 26 ms |
| `tests/security/infoCmsPhase38.test.ts` *(new)* | 5 | Passed | 322 ms |
| `tests/security/preparationPhase2.test.ts` | 5 | Passed | 41 ms |
| `tests/security/navigation.test.ts` | 5 | Passed | 23 ms |
| `tests/security/firebaseFoundation.test.ts` | 4 | Passed | 25 ms |
| `tests/security/infoCenter.test.ts` | 3 | Passed | 12 ms |
| **Total** | **191** | **All Passed** | **27.52 s** |

### New Phase 3.8 Test Coverage (`tests/security/infoCmsPhase38.test.ts`)
1. Blocks missing, expired/invalid, disabled Auth, deactivated user, and traveller tokens on CMS admin endpoints.
2. Enforces least-privilege RBAC across `read_only_admin`, `content_editor`, and `content_reviewer` — including full 9-item payload reaching the self-approval guard (`403`, *"Authors cannot approve their own content."*).
3. Verifies scheduler trigger fails closed (`503`) when unconfigured or under 16 chars, rejects empty/wrong/prefix/extended secrets (`401`) without echoing secrets, and accepts valid secret (`200`).
4. Verifies SSRF protections block `169.254.169.254`, `127.0.0.1`, `100.64.0.1`, `::ffff:127.0.0.1`, `::ffff:169.254.169.254`, `64:ff9b::127.0.0.1`, `fc00::1`, `fe80::1`, HTTP schemes, embedded credentials, non-443 ports, `metadata.google.internal`, and HTTPS→HTTP redirect downgrades.
5. Verifies Phase 3.8 static hardening assertions in `src/lib/portalApi.ts`, `src/App.tsx`, `server/modules/infoCms/maintenanceRouter.ts`, and `vite.config.ts`.

---

## 2. Build, Lint & Supply-Chain Checks

| Check | Result | Details |
| --- | --- | --- |
| `compile_applet` | Passed | Built cleanly |
| `lint_applet` (`tsc --noEmit`) | Passed | 0 errors |
| `npm run build` | Passed | Client built in 2.68 s; `dist/server.js` 418.0 kB |
| `bun audit` | Passed | 0 vulnerabilities across 542 packages |
| Rule / Index / Blueprint mirror check | Passed | `MIRRORS_IDENTICAL` (31 collections) |

---

## 3. Production Bundle Breakdown (Post-Phase 3.8)

| Asset | Minified Size | Gzip Size | Change vs Pre-3.8 |
| --- | ---: | ---: | --- |
| `dist/index.html` | 2.91 kB | 0.99 kB | +0.33 kB |
| `dist/assets/index-*.css` | 83.38 kB | 13.77 kB | +0.12 kB |
| `dist/assets/index-*.js` *(main entry)* | **503.82 kB** | **145.14 kB** | **-2,191.61 kB (-81.3%)** |
| `dist/assets/InfoCmsDashboard-*.js` *(lazy)* | 432.30 kB | 75.86 kB | Split out of public landing |
| `dist/assets/TravellerInfoCenter-*.js` *(lazy)* | 166.98 kB | 29.54 kB | Split out of public landing |
| `dist/assets/TravellerPortal-*.js` *(lazy)* | 144.63 kB | 25.69 kB | Split out of public landing |
| `dist/assets/TripPlanner-*.js` *(lazy)* | 65.05 kB | 13.67 kB | Split out of public landing |
| `dist/assets/TripPlannerMap-*.js` *(lazy)* | 70.61 kB | 21.91 kB | Split out of public landing |
| `dist/assets/SharedItineraryView-*.js` *(lazy)* | 13.62 kB | 3.18 kB | Split out of public landing |
| `dist/assets/vendor-pdf-*.js` | 399.76 kB | 129.81 kB | Isolated vendor chunk |
| `dist/assets/vendor-motion-*.js` | 293.07 kB | 106.07 kB | Unchanged |
| `dist/assets/vendor-firebase-*.js` | 620.69 kB | 187.20 kB | Isolated vendor chunk |
| `dist/assets/vendor-three-*.js` | 1,105.20 kB | 298.48 kB | Unchanged |
| `dist/server.js` | 418.0 kB | — | +0.1 kB |

Note: Vite still reports a chunk-size advisory for chunks above 500 kB (`vendor-three`, `vendor-firebase`, and `index` at 503.82 kB). `chunkSizeWarningLimit` was intentionally **not** increased.

---

## 4. Tests Skipped (Environment Limitations)

| Suite | Status | Reason |
| --- | --- | --- |
| Live Firestore & Storage Emulator Rules Suite | **Skipped (Not Run)** | `JAVA_MISSING` — JDK 17/21 is not installed in this container |
| Automated Headless Browser Screenshot Audit | **Skipped (Not Run)** | No headless browser capture tool available in this container |
| Live External Scheduler Cron End-to-End Test | **Skipped (Not Run)** | `CMS_SCHEDULER_SECRET` is not configured in preview environment; endpoint fails closed with `503` (verified by unit/integration tests) |
