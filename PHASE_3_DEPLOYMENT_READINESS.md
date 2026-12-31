# India Visit — Phase 3 Deployment Readiness Checklist

**Prepared:** 2026-12-31  
**Target Firestore Database ID:** `ai-studio-indiavisit-d9fe454f-afba-4be9-ac29-3ab75ee8ae42`  
**Current Status:** **NO DEPLOYMENTS PERFORMED** (Zero rules, indexes, IAM, billing, Firebase config, or Cloud Run deployments have been executed)

---

## 1. Clear Environment Status Matrix

| Stage | Status | Details |
| --- | --- | --- |
| 1. Implemented in code | **Complete** | Phases 3.1–3.7 plus all Phase 3.8 security and performance fixes are written in the codebase. |
| 2. Verified locally | **Complete** | 20/20 security test files (191/191 tests), `tsc --noEmit`, `compile_applet`, `npm run build`, `bun audit` (0 issues), and byte-identical mirror checks all passed. |
| 3. Verified in emulator | **Not Run (Blocked by environment)** | `JAVA_MISSING` — JDK 17/21 is not installed in this container, so live Firestore/Storage Emulator rule tests could not be executed. |
| 4. Configured in development | **Partial** | Development preview runs without `CMS_SCHEDULER_SECRET` set; external scheduler trigger fails closed with `503` (manual admin actions remain available). |
| 5. Deployed to production | **None** | No production deployments, rule pushes, index deploys, IAM changes, or billing changes have been run. |

---

## 2. Pre-Deployment Gates (Required Before Production Release)

1. **Run live emulator rule tests (JDK 17/21 required)**
   - Start Firestore/Storage Emulators in CI or a workstation with JDK 17/21 and execute rule enforcement tests covering all 31 collections, especially `informationArticles`, `officialSources`, `informationReviews`, `informationVersions`, `informationAuditLogs`, `informationMaintenanceTasks`, and `informationLinkChecks`.
2. **Review and deploy Firestore rules & composite indexes**
   - Deploy `firestore.rules` and `firestore.indexes.json` (both currently verified byte-identical to `firebase/` copies) to the target database after explicit owner sign-off.
3. **Configure server environment secrets**
   - Ensure all runtime secrets are provided via server environment variables / Secret Manager (never committed or exposed as `VITE_*`):
     - If automated background reminders and link checks are desired, set `CMS_SCHEDULER_SECRET` (random 32+ character string) and configure an external Cloud Scheduler / cron job to POST to the internal trigger endpoint with header `x-scheduler-secret`.
     - If left unset, the endpoint safely fails closed with `503` and maintenance runs remain manual-only.
4. **Verify admin account MFA & initial role assignments**
   - Confirm privileged `admin` and `super_admin` accounts have verified email addresses and MFA enabled.
   - Verify no test or unintended accounts hold CMS write/approval roles.
5. **Confirm App Check & egress controls**
   - Enable Firebase App Check enforcement (`APP_CHECK_ENFORCED=true`) in production if desired and verify outbound egress rules block access to private IP ranges and cloud metadata services as defense-in-depth alongside application-level SSRF checks.
6. **Review frontend bundle advisories**
   - Main landing entry is **503.82 kB (145.14 kB gzip)**; `vendor-firebase` is **620.69 kB** and `vendor-three` is **1,105.20 kB**. Confirm acceptable load performance on target mobile networks before launch.

---

## 3. Rollback Plan
- Retain previous deployed revisions of Cloud Run / hosting, `firestore.rules`, and `firestore.indexes.json` before promoting Phase 3.
- Do **not** delete historical `informationVersions`, `informationReviews`, or `informationAuditLogs` collections during rollback.
- Disabling automated maintenance only requires pausing the external scheduler job or unsetting `CMS_SCHEDULER_SECRET`.

---

## 4. Final Recommendation
- **Development / Internal QA:** **GO**
- **Unattended Production Deployment:** **Conditional NO-GO** until Gates 1–4 above are executed and signed off.
