# India Visit — Client-SDK Firebase Architecture Report

**Project:** `gen-lang-client-0966069065`  
**Named Firestore Database:** `ai-studio-indiavisit-d9fe454f-afba-4be9-ac29-3ab75ee8ae42`  
**Active Mode in AI Studio Preview:** `client_sdk_only` (`ENABLE_ADMIN_FIRESTORE=false` by default)  
**Shared Sandbox Principal:** `ais-sandbox@ais-asia-east1-0be9cf370f6848c.iam.gserviceaccount.com` (**no IAM granted; zero keys created**)

## 1. Architectural Shift

Because the AI Studio preview runtime executes under a shared sandbox service account without IAM access to `gen-lang-client-0966069065` (confirmed via live read-only probe: gRPC `7 PERMISSION_DENIED`), India Visit now separates responsibilities cleanly:

- **Client-Side Firebase SDK (`src/lib/firebase.ts`, `src/lib/firestoreClient.ts`, `src/context/AuthContext.tsx`)** handles user authentication (Google `signInWithPopup`) and all user-scoped Firestore reads/writes directly against the named database, strictly enforced by **`firestore.rules`**.
- **Node.js Backend (`server.ts`, `server/app.ts`)** keeps **stateless Firebase ID token verification** (`verifyIdToken()`) active (requires no IAM), proxies **Gemini AI Concierge** (`/api/v1/concierge/*`) with server-only `GEMINI_API_KEY`, exposes `/api/v1/health/*` and `/api/v1/openapi.json`, and keeps **server-side Admin SDK Firestore disabled by default** (`UnconfiguredDataStore` → clear `503 SERVICE_UNAVAILABLE`).
- **No rules bypassed, no public Firestore, no IAM changes, no service-account keys, no billing enabled, and no deployment triggered in this review.**

## 2. Client SDK vs. Future Trusted Backend Matrix

| Operation | Active Path Today | Security Enforcement |
| --- | --- | --- |
| Google Sign-In & ID tokens | Client SDK (`AuthContext`) | Firebase Auth (`signInWithPopup`) |
| Token verification (`/api/v1/auth/session`) | Backend (`verifyIdToken()`) | Stateless JWT verification (no IAM needed) |
| AI Concierge (`/api/v1/concierge/*`) | Backend Gemini Proxy | Verified Firebase ID token + rate limiter + server-only `GEMINI_API_KEY` |
| Public published destinations | Client SDK (`listPublishedDestinations`) | `firestore.rules`: `status == 'published'` only |
| Own traveller profile (PII) | Client SDK (`getOwnTravellerProfile`, `upsertOwnTravellerProfile`) | `firestore.rules`: owner-only + `isVerified()` + `request.time` consent |
| Own trips | Client SDK (`listOwnTrips`, `createOwnTrip`, `updateOwnTrip`) | `firestore.rules`: owner-only + immutable `ownerId`/`createdAt` + terminal lock |
| Own itineraries | Client SDK (`listOwnItineraries`, `createOwnItinerary`) | `firestore.rules`: `isValidItinerary` + parent trip ownership + `days[0] is map` |
| Booking requests (create & cancel own) | Client SDK (`listOwnBookings`, `createOwnBookingRequest`, `cancelOwnBookingRequest`) | `firestore.rules`: `isValidBookingCreate` + `status == 'requested'` + trip owner check + published experience `providerId` match + cancelled-only owner updates |
| Partner orgs (`providers`) | Restricted | `firestore.rules`: org members or support/admin only; `contactEmail` never public |
| Privileged / Admin operations | **Disabled (`503`)** until dedicated trusted backend | Requires `ENABLE_ADMIN_FIRESTORE=true` on a dedicated trusted Cloud Run backend |

## 3. Firestore Security Rules Review (`firestore.rules` & `firebase/firestore.rules`)

All rules enforce global default-deny (`match /{document=**} { allow read, write: if false; }`), `isValidId()`, `isVerified()` on writes, `request.time` timestamps, and strict `hasAll`/`hasOnly` / `affectedKeys().hasOnly(...)` guards:

- **`travellerProfiles/{uid}`:** Strict PII isolation (owner or `support_agent`/`admin`/`super_admin` read; verified owner write with immutable `consentAcceptedAt`).
- **`trips/{tripId}`:** Owner-scoped `get`/`list`, create strictly as `draft`, terminal-state lock preventing edits to `completed`/`cancelled` trips.
- **`itineraries/{itineraryId}`:** Added `isValidItinerary(data)` enforcing strict keys, string lengths, bounded `days` list (`1–30`), `days[0] is map`, and immutable `ownerId`/`tripId`/`createdAt` on update.
- **`bookings/{bookingId}`:** Hardened client-SDK creation (`isValidBookingCreate`, `travellerId == request.auth.uid`, `status == 'requested'`, parent trip ownership, published experience `providerId` match), owner cancellation-only updates, org-scoped partner state updates (`reviewing`/`confirmed`/`declined`), terminal-state locks, and `allow delete: if false`.
- **`providers/{providerId}`:** Private org document (`get` restricted to org member or support/admin; `list` admin only; `create` strictly `pending`; `update` admin only; `delete: if false`).
- **`destinations/{destinationId}`:** Public reads **only** when `status == 'published'`; drafts/writes restricted to `content_editor`/`admin`/`super_admin`.
- **`users/{uid}`:** Self-create strictly as `role == 'traveller'`, `status == 'active'`; self-update strictly `displayName`/`preferredLanguage`/`updatedAt`.
- **Locked system collections:** `auditLogs` (append-only, client writes denied), `idempotencyKeys` (fully locked), `organisationMembers` (client writes denied), `notifications` (client create/delete denied).

> **Note:** Updated `firestore.rules` was kept local and **not deployed** per instruction. Run live Firebase Local Emulator tests and deploy rules explicitly when ready.

## 4. Remaining Privileged Operations Requiring a Dedicated Trusted Production Backend

1. Role assignment & revocation (`PATCH /api/v1/admin/users/:userId/role`) and custom claims sync.
2. Account suspension/reactivation (`PATCH /api/v1/admin/users/:userId/status`) and token revocation (`verifyIdToken(token, true)`).
3. Provider verification/approval (`PATCH /api/v1/admin/providers/:id/status`) and editorial catalog moderation.
4. Partner organisation membership invites (`POST /api/v1/partners/organisations/:orgId/members`).
5. Server-side transactional booking `Idempotency-Key` deduplication and payment settlement.
6. Append-only server-written `auditLogs` and system-generated `notifications`.
7. Admin overview metrics and cross-user support operations with audited PII access.

## 5. Modified & Added Files

- `server/config/env.ts` — Added `ENABLE_ADMIN_FIRESTORE` (default `false`).
- `server.ts` — Gated `createAdminFirestore()` strictly behind `ENABLE_ADMIN_FIRESTORE=true`.
- `server/app.ts` — Added `firestoreMode` and `adminFirestoreEnabled` to `/api/v1/health/ready`.
- `server/repositories/store.ts` — Clarified fail-closed `503` message for `client_sdk_only` mode.
- `.env.example` — Added `ENABLE_ADMIN_FIRESTORE="false"`.
- `firestore.rules` & `firebase/firestore.rules` — Hardened `isValidItinerary`, `isValidBookingCreate`, and guarded client-SDK booking/itinerary rules (not deployed).
- `src/lib/firestoreClient.ts` — Added typed client-SDK Firestore service (auth-gated, bounded queries, Zod validated, `serverTimestamp()`, `handleFirestoreError`).
- `tests/security/rules.static.test.ts` — Updated assertions for hardened itinerary/booking rules and root-to-`firebase/` sync.
- `tests/security/clientSdkArchitecture.test.ts` — Added policy enforcement + backend `client_sdk_only` isolation tests.
- `ARCHITECTURE_CLIENT_SDK.md` — This report.
