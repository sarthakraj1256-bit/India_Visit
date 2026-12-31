# India Visit — Firebase Rules Verification Report

**Date:** 2026-12-31  
**Files Inspected:** `firestore.rules` (1,276 lines), `storage.rules` (78 lines), `firebase.json` (21 lines), `firestore.indexes.json`, `firebase-blueprint.json` (31 collections)  
**Mirror Parity:** Root and `firebase/` copies confirmed **byte-identical** (`MIRRORS_IDENTICAL`)

---

## 1. Execution Status — IMPORTANT

| Verification Type | Status | Reason / Output |
| --- | --- | --- |
| Static policy verification (`tests/security/rules.static.test.ts`) | **Executed & Passed (16/16)** | Verified collection rules, default-deny catch-all, RBAC helpers, immutability, MIME/extension coupling |
| Schema & state-machine parity (`tests/security/rules.remediation.test.ts`) | **Executed & Passed (6/6)** | Verified client/server schema and booking transition parity |
| **Live Firestore Emulator (`npm run test:emulator`)** | **NOT RUN (Blocked)** | `JAVA_MISSING` — Firebase CLI `15.39.0` is installed, but JDK 17/21 is not installed in this container |
| **Live Storage Emulator (`npm run test:emulator:storage`)** | **NOT RUN (Blocked)** | `JAVA_MISSING` — JDK 17/21 is not installed in this container |

> **Honest Gate Rule:** Static rule tests are **not** substitutes for executing the real Firebase Emulator rules engine. Do not mark live emulator verification as passed until run with JDK 17/21.

---

## 2. Static Rule Verification Matrix

| Required Security Control | Firestore / Storage Rule Location | Verified Statically | Live Emulator Verified |
| --- | --- | --- | --- |
| Global default-deny catch-all | `storage.rules:7-9` (`allow read, write: if false`); `firestore.rules` explicit matches only (zero open wildcards) | **Yes** (`rules.static.test.ts`) | **NOT RUN** (`JAVA_MISSING`) |
| Public users read published articles only | `firestore.rules:1099+` (`informationArticles` public read gated to approved/published) | **Yes** (`infoCmsPhase31–37` + `rules.static.test.ts`) | **NOT RUN** (`JAVA_MISSING`) |
| Editors cannot approve or publish | `firestore.rules:1118` (`update` transition/role guards; `delete` `isSuperAdmin()` only) | **Yes** (`infoCmsPhase31/32/34`) | **NOT RUN** (`JAVA_MISSING`) |
| Reviewers cannot manage admin permissions | `firestore.rules:514-540` (`users` / `userRoles` separated precedence) | **Yes** (`rules.static.test.ts`) | **NOT RUN** (`JAVA_MISSING`) |
| Users cannot access another user's private data | `firestore.rules:514, 565, 620, 645, 753, 846, 889`; `storage.rules:45-64` (`request.auth.uid == uid`) | **Yes** (`rules.static.test.ts`) | **NOT RUN** (`JAVA_MISSING`) |
| Historical versions cannot be modified | `firestore.rules:1236-1239` (`informationVersions`: `allow create, update, delete: if false`) | **Yes** (`rules.static.test.ts`) | **NOT RUN** (`JAVA_MISSING`) |
| Audit logs cannot be read/modified by ordinary roles | `firestore.rules:1241-1244` (`informationAuditLogs`: read `isCmsAuditReader()`, `create, update, delete: if false`) | **Yes** (`rules.static.test.ts`) | **NOT RUN** (`JAVA_MISSING`) |
| Review records immutable | `firestore.rules:1229-1234` (`informationReviews`: `allow update, delete: if false`) | **Yes** (`rules.static.test.ts`) | **NOT RUN** (`JAVA_MISSING`) |
| Maintenance tasks & link checks server-only | `firestore.rules:1265-1273` (`allow create, update, delete: if false`; read `isCmsViewer()`) | **Yes** (`rules.static.test.ts`) | **NOT RUN** (`JAVA_MISSING`) |
| Active-account & email verification on Storage uploads | `storage.rules:19-64` (`isActiveVerified()`, coupled ext/MIME, 2 MiB avatar / 10 MiB docs, blocks SVG/HTML, KYB `if false`) | **Yes** (`rules.static.test.ts`) | **NOT RUN** (`JAVA_MISSING`) |

---

## 3. Commands to Complete Live Emulator Verification (In a JDK 17/21 Environment)

```bash
java -version # Ensure JDK 17 or 21 is available
npm run test:emulator
npm run test:emulator:storage
```

Both scripts are already defined in `package.json` targeting `firebase.json` emulator ports (`firestore`: `127.0.0.1:8080`, `storage`: `127.0.0.1:9199`).
