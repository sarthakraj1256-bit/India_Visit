# India Visit — Firebase Foundation

This document describes the configured Firebase Authentication, Cloud Firestore, Firebase Storage, Security Rules, Admin SDK gating, development-only seed fixtures, and test coverage for **India Visit**.

- **Project ID:** `gen-lang-client-0966069065`
- **Named Firestore Database:** `ai-studio-indiavisit-d9fe454f-afba-4be9-ac29-3ab75ee8ae42`
- **Rules & Blueprint Mirrors (kept byte-for-byte identical):**
  - `firestore.rules` ↔ `firebase/firestore.rules`
  - `storage.rules` ↔ `firebase/storage.rules`
  - `firebase-blueprint.json` ↔ `firebase/firebase-blueprint.json`

> **Deployment safety:** No rules have been deployed, no IAM roles have been modified, no service-account keys have been created, and billing has not been enabled.

---

## 1. Firebase Authentication Setup

Client configuration lives in `src/lib/firebase.ts` (reading the existing `firebase-applet-config.json` and binding Firestore explicitly to the named database) and `src/context/AuthContext.tsx` (using `browserLocalPersistence`).

### Implemented Auth Features (`src/context/AuthContext.tsx`, `src/components/auth/AuthModal.tsx`)
- **Email & password registration** with `updateProfile` and immediate `sendEmailVerification`.
- **Email verification** status display, resend verification email, and profile refresh.
- **Email & password login** and **logout** with `browserLocalPersistence` session handling.
- **Password reset** with enumeration-safe messaging (`sendPasswordResetEmail`).
- **Google sign-in** (popup flow) that ensures a default `traveller` account document in `users/{uid}`.
- **Account deactivation workflow:** `AuthContext.deactivateAccount()` calls trusted backend `POST /api/v1/auth/deactivate` with a fresh ID token. On a trusted backend (`ENABLE_ADMIN_FIRESTORE=true` with ADC), `createFirebaseAccountLifecycle()` sets custom claims (`accountStatus: 'deactivated'`, `disabled: true`), disables the Firebase Auth user, revokes refresh tokens, updates `users/{uid}.status = 'deactivated'`, and writes an immutable audit entry. In the preview runtime (no Admin Auth privileges), the endpoint fails closed with HTTP `503` instead of simulating deactivation client-side.

### Required Manual Step in Firebase Console
Automated Firebase provisioning enables **Google Sign-In** only. To activate email/password registration, login, verification, and reset:
1. Open the [Firebase Console](https://console.firebase.google.com/) and select project **`gen-lang-client-0966069065`**.
2. Go to **Build → Authentication → Sign-in method**.
3. Select **Email/Password**, toggle **Enable** (leave Email link optional), and click **Save**.
4. Confirm **Google** is enabled and your preview/production hostnames appear under **Settings → Authorized domains**.
5. Optionally review **Templates** for Email address verification and Password reset branding.

---

## 2. Database Schema & Relationship Model (20 Collections)

All documents are kept small, flat, and structured. Relationships use document IDs rather than embedding trip histories or booking arrays inside `users/{uid}`.

| # | Collection | Key Relationships | Purpose |
|---|---|---|---|
| 1 | `users/{uid}` | — | Compact account metadata, status (`active`, `deactivated`, `suspended`), deactivation timestamp/reason |
| 2 | `userRoles/{uid}` | `uid` → `users`, `organisationId` → `organisations` | Separated authoritative RBAC assignment (`currentRole()` checks this first) |
| 3 | `travellerProfiles/{uid}` | `uid` → `users` | Isolated PII (nationality, E.164 phone, strict nested `emergencyContact`, dietary/accessibility notes) |
| 4 | `consentRecords/{recordId}` | `ownerId` → `users` | Immutable append-only privacy, terms, marketing, PII, and deactivation consent ledger |
| 5 | `organisations/{orgId}` | `ownerUid` → `users` | Partner organisation profile and lifecycle (`pending`, `active`, `suspended`) |
| 6 | `organisationMembers/{membershipId}` | `organisationId` → `organisations`, `userId` → `users` | Server-managed membership link for partner owners and staff |
| 7 | `destinations/{destinationId}` | — | Public editorial destination catalog |
| 8 | `experiences/{experienceId}` | `providerId` → `providers`, `destinationId` → `destinations` | Curated experiences with draft → review → published lifecycle |
| 9 | `providers/{providerId}` | `ownerUid` → `users` | Partner provider submission and private contact details |
| 10 | `providerVerifications/{verificationId}` | `providerId` → `providers`, `reviewerUid` → `users` | Immutable admin verification decision log |
| 11 | `trips/{tripId}` | `ownerId` → `users` | Owner-scoped trip metadata with validated ISO date ordering & state machine |
| 12 | `itineraries/{itineraryId}` | `tripId` → `trips`, `ownerId` → `users` | Day-by-day plan linked by reference; locked when parent trip is `completed`/`cancelled` |
| 13 | `bookingRequests/{bookingId}` | `travellerId` → `users`, `tripId` → `trips`, `experienceId` → `experiences`, `providerId` → `providers` | Primary normalized booking request with strict role & status matrix |
| 14 | `bookingEvents/{eventId}` | `bookingId` → `bookingRequests`, `travellerId`, `providerId` | Immutable server-written booking lifecycle event log |
| 15 | `visaContent/{docId}` | — | Public visa guidance requiring `https://` `officialSourceUrl` |
| 16 | `customsContent/{docId}` | — | Public customs guidance requiring `https://` `officialSourceUrl` |
| 17 | `supportTickets/{ticketId}` | `ownerId` → `users`, `assignedAgentUid` → `users` | Support tickets with message-only owner updates & controlled agent transitions |
| 18 | `notifications/{notificationId}` | `recipientUid` → `users` | Server-created recipient-scoped notifications (owner can toggle `read` only) |
| 19 | `auditLogs/{logId}` | `actorUid` → `users` | Immutable server-written audit trail |
| 20 | `integrationConfigs/{configId}` | `updatedBy` → `users` | Strictly non-secret integration toggles (`hasOnly` blocks keys/tokens/secrets) |

**Preserved compatibility collections:**
- `bookings/{bookingId}` — identical strict guards to `bookingRequests`.
- `supportPiiGrants/{grantId}` — server-managed, ticket-scoped, time-limited grants allowing assigned `support_agent` reads on `travellerProfiles/{uid}` only while the referenced ticket is open/in-progress/waiting.
- `idempotencyKeys/{keyHash}` — strictly locked (`read, write: if false`).

---

## 3. Access Control Matrix (Firestore Rules)

Global fallback: `match /{document=**} { allow read, write: if false; }`.

| Collection | Allowed Read | Allowed Write | Key Denials |
|---|---|---|---|
| `users` | `get`: self or admin; `list`: admin | `create`: verified self as `traveller`/`active`; `update`: self profile fields, self `active -> deactivated`, admin (non-admin targets), `super_admin` | Self role escalation, self-suspend, self-reactivation, `delete` |
| `userRoles` | `get`: self or admin; `list`: admin | `create`/`update`: verified `super_admin` only | `admin`/traveller writes, `delete` |
| `travellerProfiles` | `get`: self, admin, or valid ticket-scoped `supportPiiGrants`; `list`: admin | `create`/`update`: verified self with strict `emergencyContact` schema; `delete`: self or `super_admin` | Blanket support reads/list, cross-user reads, extra fields |
| `consentRecords` | Owner or admin | `create`: verified owner with `request.time` | `update`, `delete` (immutable ledger) |
| `organisations` | `get`: owner, org member, support/admin; `list`: admin | `create`: verified owner with `status == 'pending'`; `update`: admin (`status`/`updatedAt` only) | Client self-activation, `delete` |
| `organisationMembers` | `get`: org member or admin; `list`: admin | Server Admin SDK only | All client writes |
| `destinations` | Public if `published`; editor/admin for drafts | `create`/`update`: verified editor/admin; `delete`: `super_admin` | Unverified or traveller writes, draft reads by public |
| `experiences` | Public if `published`; org member/editor/admin for drafts | `create`: verified org member/editor/admin as `draft` with valid refs; `update`: partner only in `draft`/`pending_review`, editor/admin to publish | Partner self-publish, editing published docs by partner, cross-org writes |
| `providers` | `get`: org member or support/admin; `list`: admin | `create`: verified owner as `pending`; `update`: verified admin (`verificationStatus`/`verificationReason` only) | Self-verification, owner impersonation, extra keys, `delete` |
| `providerVerifications` | `get`: org member or admin; `list`: admin | `create`: verified admin referencing existing provider | Partner writes, `update`, `delete` |
| `trips` | Owner or support/admin | `create`: verified owner as `draft`, `endDate >= startDate`; `update`: owner/admin with valid state transition; `delete`: owner (`draft`) or admin | Inverted dates, reopening `completed`/`cancelled` even by admin |
| `itineraries` | Owner or support/admin | `create`/`update`: verified owner when parent trip exists & is NOT `completed`/`cancelled`; `delete`: admin | Editing/creating itineraries under terminal trips |
| `bookingRequests` & `bookings` | Traveller, org member, support/admin | `create`: verified traveller for own trip & published experience matching `providerId`; `update`: strict role + state transition matrix | Skipping states, reopening terminal bookings even by admin, `delete` |
| `bookingEvents` | Traveller, org member, support/admin | Server Admin SDK only | All client writes |
| `visaContent` & `customsContent` | Public if `published`; editor/admin for drafts | `create`/`update`: verified editor/admin with `https://` `officialSourceUrl`; `delete`: `super_admin` | `http://` source URLs, public draft reads |
| `supportTickets` | Owner or support/admin | `create`: verified owner (`open`, `assignedAgentUid: null`); `update`: owner appends message only; assigned agent/admin transitions status | Hijacking assigned tickets, reopening `closed`, `delete` |
| `notifications` | Recipient only | `update`: recipient toggles `read` only | Cross-user access, `create`, `delete` |
| `auditLogs` | Admin only | Server Admin SDK only | Client writes, non-admin reads |
| `integrationConfigs` | Admin only | `create`/`update`: verified `super_admin`, strict non-secret schema | Non-`super_admin` writes, secret/key fields, `delete` |

---

## 4. Firebase Storage Security (`storage.rules` + `src/lib/storageClient.ts`)

Global fallback: `match /{allPaths=**} { allow read, write: if false; }`.

| Path | Read | Write / Delete | Controls |
|---|---|---|---|
| `/users/{uid}/avatar/{fileName}` | Active owner only | Active verified owner only | Coupled `.jpg`/`.jpeg`→`image/jpeg`, `.png`→`image/png`, `.webp`→`image/webp`; max **2 MiB** |
| `/users/{uid}/documents/{fileName}` | Active owner only | Active verified owner only | Coupled `.pdf`→`application/pdf`, `.jpg`/`.jpeg`→`image/jpeg`, `.png`→`image/png`, `.webp`→`image/webp`; max **10 MiB** |
| `/organisations/{orgId}/verification/{fileName}` | Denied | Denied | Strictly server/signed-URL managed (KYB files never exposed to client SDK) |
| `/public/destinations/{destinationId}/{fileName}` | Public read-only | Denied | Managed by trusted backend/editor upload pipeline |

`isActiveAccount()` blocks tokens carrying `accountStatus in ['deactivated', 'suspended']` or `disabled == true`. `src/lib/storageClient.ts` and `shared/schemas/index.ts` share the canonical `EXTENSION_TO_MIME` mapping from `shared/constants/index.ts`.

**Known Storage Rules limitations:**
- Custom-claim checks cannot immediately revoke already-minted ID tokens (up to 1 hour) or long-lived `getDownloadURL()` bearer tokens; instant revocation for sensitive documents requires Auth disablement + `revokeRefreshTokens()` (implemented in `POST /api/v1/auth/deactivate`) plus short-lived signed URLs served by a trusted backend.
- Rules and client checks inspect metadata only (not magic bytes / malware scanning / image re-encoding).

---

## 5. Server-Side Firebase Admin Integration

- In the AI Studio preview runtime, `ENABLE_ADMIN_FIRESTORE` defaults to `false` because the shared sandbox identity does not hold Firestore IAM roles on the named database.
- Stateless Firebase ID-token verification (`verifyIdToken`) remains active on `/api/v1/*`.
- Privileged backend database operations fail closed with HTTP `503` via `UnconfiguredDataStore`.
- On a dedicated trusted backend (e.g., Cloud Run with a least-privilege service account and Secret Manager), set `ENABLE_ADMIN_FIRESTORE=true` alongside `FIREBASE_PROJECT_ID` and `FIREBASE_DATABASE_ID`.

---

## 6. Development-Only Test Users & Demo Data

Synthetic fixtures live in `src/lib/devSeed.ts` and the emulator CLI runner in `scripts/seedDevData.ts`:
- Every demo record carries a `[DEMO]` marker and `@indiavisit-demo.local` email (no real PII or secrets).
- `canRunDevSeed()` unconditionally returns `false` in production and requires explicit `ALLOW_DEV_SEED=true`.
- `scripts/seedDevData.ts` additionally requires `FIRESTORE_EMULATOR_HOST` so it cannot accidentally write to a remote database.
- Demo data is **never** loaded automatically on app startup.

Run locally against the Firestore Emulator (requires JDK 11+):
```bash
ALLOW_DEV_SEED=true FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npx tsx scripts/seedDevData.ts
```

---

## 7. Verification & Emulator Testing

Automated suites:
- `tests/security/rules.static.test.ts` — mirror parity (all 3 pairs), all 20 collections, default-deny, immutable ledgers, deactivation, itinerary parent lock, Storage hardening, and `.env.example` safety.
- `tests/security/firebaseFoundation.test.ts` — 20-collection blueprint coverage, `storageClient.ts` upload guards, and `devSeed.ts` production gates & compact user shape.
- `tests/emulator/firestore.rules.emulator.test.ts` — live `@firebase/rules-unit-testing` Firestore suite (`npm run test:emulator`).
- `tests/emulator/storage.rules.emulator.test.ts` — live `@firebase/rules-unit-testing` Storage suite (`npm run test:emulator:storage`), including Phase 2 coupled extension/MIME positive & negative tests and deactivated/suspended/disabled account tests.

> **Live Emulator Limitation:** This container does not have Java (`JDK 11+`) installed, so `npm run test:emulator` and `npm run test:emulator:storage` cannot execute live emulators here and both emulator suites are skipped during `npx vitest run`. Run both commands in a JDK 17/21 environment before deploying rules to Firebase.
