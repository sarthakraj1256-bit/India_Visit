# India Visit — Production Security Readiness Checklist

**Date:** 2026-12-31  
**Gate Status:** **`CONDITIONAL PASS`** (Local/Dev Ready — Pending Live Emulator & Production Config Verification)  
**Target Firestore Database ID:** `ai-studio-indiavisit-d9fe454f-afba-4be9-ac29-3ab75ee8ae42`  
**Production Changes Made:** **None**

---

## 1. Readiness Breakdown

| Layer | Current Status | Notes |
| --- | --- | --- |
| Application Code & Static Security | **Verified** | Zero Critical/High issues; 0 DOM XSS sinks; 0 hardcoded secrets; all `src/` `getDocs()` bounded; strict CORS & Helmet; SHA-256 constant-time scheduler compare |
| Automated Backend & Regression Tests | **Verified Locally** | 20/20 test files, 191/191 tests passing (`npm run test:security`) |
| Dependency Supply Chain | **Verified Locally** | `bun audit` v1.4.5: 0 vulnerabilities across 542 packages |
| Production Build & Code Splitting | **Verified Locally** | `npm run build` clean; main public bundle `503.82 kB` (`145.14 kB` gzip); admin CMS isolated (`432.30 kB`) |
| Live Firebase Emulator Rules Tests | **Outstanding (Blocked)** | `JAVA_MISSING` — run `npm run test:emulator` and `npm run test:emulator:storage` in a JDK 17/21 environment |
| Production Deployment & Configuration | **Not Deployed** | Zero rules, indexes, IAM, billing, or Cloud Run deployments performed |

---

## 2. Exact Outstanding Checks Required Before Production Launch

1. **Execute Live Firestore & Storage Emulator Tests**
   - Install JDK 17/21 and run `npm run test:emulator` and `npm run test:emulator:storage` with zero failures.
2. **Test Production Content Security Policy (`server/app.ts:69-81`)**
   - Verify in a staging build with `NODE_ENV=production` whether `connectSrc` and `imgSrc` need explicit production allowlist entries for Firebase Auth/Firestore/Storage and approved HTTPS image hosts — without adding unsafe wildcards.
3. **Restrict Client-Side Maps Key**
   - Confirm `VITE_GOOGLE_MAPS_API_KEY` has strict HTTP referrer and API restrictions enabled in Google Cloud Console.
4. **Deploy Approved Firestore/Storage Rules & Indexes**
   - Push reviewed `firestore.rules`, `storage.rules`, and `firestore.indexes.json` only after explicit owner approval.
5. **Confirm Production Auth & App Check Hardening**
   - Verify `APP_CHECK_ENFORCED=true`, `REQUIRE_PRIVILEGED_MFA=true`, strict `ALLOWED_ORIGINS` (no `*`), and verified MFA on all `admin` and `super_admin` accounts.
6. **Configure Optional Automated Maintenance Scheduler**
   - Only if unattended reminders/link monitoring are needed: store a random 32+ char `CMS_SCHEDULER_SECRET` in Secret Manager and attach Cloud Scheduler / cron. Otherwise keep unset (endpoint safely fails closed with `503`).
7. **Network Egress Defense-in-Depth**
   - Restrict outbound Cloud Run / VPC egress to prevent access to private IP ranges and cloud metadata endpoints (`169.254.169.254`) alongside the existing application SSRF guard.

---

## 3. Approval & Change Control
No production infrastructure, Firestore rules, Storage rules, IAM roles, billing settings, or environment secrets have been modified. All items above require explicit owner execution or approval before moving to production.
