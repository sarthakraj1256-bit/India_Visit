# India Visit — Security Validation Report

**Date:** 2026-12-31  
**Target:** Local development workspace (`https://ais-dev-2527guuvkk7zibacrfoc5r-916133358412.asia-east1.run.app`)  
**Firestore Database ID (Target):** `ai-studio-indiavisit-d9fe454f-afba-4be9-ac29-3ab75ee8ae42`  
**Security Gate Verdict:** **`CONDITIONAL PASS`**  
**Production Deployments Executed:** **None**

> A successful production build verifies compilation correctness only — not security. The verdict below is based exclusively on static code inspection, dependency auditing, and controlled negative security tests actually executed in this environment, with skipped controls listed explicitly.

---

## 1. Security Gate Decision

| Criterion | Status | Evidence |
| --- | --- | --- |
| Unresolved Critical vulnerabilities | **None (0)** | Static scan, `bun audit`, and 191 negative/unit tests |
| Unresolved High vulnerabilities | **None (0)** | Static scan, `bun audit`, and 191 negative/unit tests |
| Controlled backend API & RBAC negative tests | **Executed & Passed** | 20 / 20 test files (191 / 191 tests) via `npm run test:security` |
| Static analysis of rules, queries, secrets, XSS, env vars | **Executed & Passed** | Verified directly in source; 3 prior defects fixed in Phase 3.8 |
| Dependency vulnerability scan (`bun audit`) | **Executed & Passed** | 0 vulnerabilities across 542 packages (`bun.lock`) |
| **Live Firestore Emulator rules tests (`npm run test:emulator`)** | **NOT RUN (Blocked)** | `JAVA_MISSING` — JDK 17/21 not installed (`firebase` CLI 15.39.0 is installed) |
| **Live Storage Emulator rules tests (`npm run test:emulator:storage`)** | **NOT RUN (Blocked)** | `JAVA_MISSING` — JDK 17/21 not installed |
| **Live external scheduler cron trigger** | **NOT RUN (Unconfigured)** | `CMS_SCHEDULER_SECRET` is unset in preview; endpoint fails closed with `503` |
| **Production CSP live browser check** | **NOT RUN (Pre-deploy check)** | `server/app.ts:69-81` sets strict `connectSrc: ["'self'"]` and `imgSrc: ["'self'", 'data:', 'blob:']` in production — verify against Firebase Auth/Firestore/Storage and HTTPS image domains before launch |

**Verdict:** **`CONDITIONAL PASS`** — All executable controls passed with zero unresolved Critical/High findings, but live Firebase Emulator tests could not execute due to missing Java (JDK 17/21) and are explicitly **not** treated as passing.

---

## 2. Static Security Analysis Findings (Evidence-Based)

### 2.1 Authentication & Authorisation (`server/app.ts`, `server/middleware/auth.ts`, `server/middleware/rbac.ts`)
- **Verified in code & tests:**
  - All protected API modules sit behind `appCheck` and `requireAuth` (`server/app.ts:166-215`).
  - `requireAuth` verifies ID tokens and rejects `status === 'deactivated'` or `verified.disabled === true` (`server/middleware/auth.ts:66`).
  - `POST /api/v1/admin/information-centre/scheduler/trigger` is intentionally mounted before `requireAuth` (`server/app.ts:196-204`), protected by `appCheck`, `limiters.admin`, fail-closed `503` when `CMS_SCHEDULER_SECRET` is unset or `< 16` chars, and constant-time SHA-256 digest comparison (`server/modules/infoCms/maintenanceRouter.ts:905-916`).
  - `requirePermission(...)` enforces least-privilege RBAC across all 9 roles.

### 2.2 API Security Headers, CORS, CSRF & Input Defense (`server/app.ts`, `server/middleware/idempotency.ts`, `server/middleware/rateLimit.ts`)
- **Verified in code & tests:**
  - `x-powered-by` disabled (`server/app.ts:59`); `helmet` enabled (`server/app.ts:65-83`).
  - Strict CORS allowlist (`server/app.ts:86-110`); never wildcard `*`; `credentials: false`.
  - **CSRF assessment:** API uses stateless `Authorization: Bearer <token>` headers with `credentials: false` (no session cookies set via `res.cookie` or `document.cookie` anywhere in `server/` or `src/`), so ambient-cookie CSRF does not apply to the REST API.
  - Injection defense middleware (`rejectInjectionPayload`) mounted globally (`server/app.ts:113`) rejecting NoSQL operator keys and `__proto__` pollution.
  - JSON body size capped (`REQUEST_LIMITS.JSON_BODY_MAX`).
  - Idempotency enforcement (`server/middleware/idempotency.ts:35-90`) requires `Idempotency-Key` (8–128 chars) on booking creation and rejects payload reuse mismatches.
  - Rate limiters (`server/middleware/rateLimit.ts`) cover `general`, `bookings`, `concierge`, and `admin` tiers returning `429`.

### 2.3 Exposed Secrets & Environment Variables
- **Verified by grep across `src/`, `server/`, `shared/`, `.env.example`:**
  - Zero hardcoded Google API keys (`AIza...`), PEM private keys, `sk-...` keys, or GitHub tokens (`ghp_...`).
  - `CMS_SCHEDULER_SECRET` appears **only** in server files (`server/config/env.ts`, `server/app.ts`, `server/modules/infoCms/maintenanceRouter.ts`) and empty placeholder `.env.example:23`.
  - Only `VITE_GOOGLE_MAPS_API_KEY` is referenced via `VITE_*` (`.env.example:20`, `TripPlanner.tsx`, `SharedItineraryView.tsx`). Client-side Maps keys should have HTTP referrer restrictions applied in Google Cloud Console before production.

### 2.4 Unsafe Database Queries
- **Verified across all `getDocs(` calls in `src/`:**
  - Every `getDocs()` call in `src/lib/portalApi.ts` (fixed in Phase 3.8 to `limit(50)`), `src/lib/firestoreClient.ts` (`limit(bounded)`), `src/lib/tripPlannerApi.ts` (`limit(50)`), `src/lib/infoCmsApi.ts` (`limit(8|10|25|50|pageLimit)`), and `src/lib/infoCmsPublicApi.ts` (`fbLimit(safeLimit|1)`) is explicitly bounded.

### 2.5 XSS & Code Injection Sinks
- **Verified by grep across `src/`, `server/`, `shared/`:**
  - **Zero** occurrences of `dangerouslySetInnerHTML=`, `innerHTML=`, `outerHTML=`, `document.write(`, `eval(`, or `new Function(`.
  - Rich-text CMS HTML is sanitized and tested against `<script>`, `<iframe>`, SVG, inline event handlers, and non-HTTPS links (`infoCmsPhase32.test.ts:135`).
  - CSV exports escape formula-leading characters (`infoCmsPhase35.test.ts:633`, `infoCmsPhase36.test.ts:579`).

### 2.6 Dependency Vulnerability Analysis (`bun audit`)
- Lockfile present: `bun.lock` (145,364 bytes). No `package-lock.json`, `yarn.lock`, or `pnpm-lock.yaml` exists.
- Command executed: `bun audit` (v1.4.5, checked **542 packages** in 198 ms).
- Result: **Critical: 0 | High: 0 | Medium: 0 | Low: 0 | Affected dependencies: None.**
- No blind package upgrades performed.

### 2.7 Verified Facts vs. Assumptions & Untested Controls

| Category | Verified by Execution | Untested / Requires Follow-Up |
| --- | --- | --- |
| Backend auth, RBAC, self-approval, draft privacy, immutability, SSRF, idempotency, rate limits, XSS sanitization, log redaction | **Yes** — 191/191 tests against Express handlers & in-memory data store | End-to-end live network requests against real Firebase Auth & Firestore Admin SDK |
| Firestore & Storage rules structure | **Yes** — static rule assertions (`rules.static.test.ts` 16/16) & mirror byte-identity check | **Live rule evaluation in Firebase Emulator** (`JAVA_MISSING`) |
| Production CSP directives (`server/app.ts:69-81`) | Inspected in source | Live browser verification against production Firebase Auth/Firestore/Storage and HTTPS media hosts |
| Scheduler endpoint auth & fail-closed behavior | **Yes** — `503` unconfigured, `401` invalid/short/long/empty, `200` valid | Live external Cloud Scheduler / cron invocation |
| Outbound SSRF protection | **Yes** — metadata, private IPv4/IPv6, IPv4-mapped, NAT64, non-443, creds, downgrades | Network-level egress firewall blocking private/metadata ranges to close the standard `fetch` DNS-rebinding window |
