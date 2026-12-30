# India Visit — Security Architecture

This document describes the implemented backend security architecture for **India Visit** (`/server/`, `/shared/`, `/firebase/`). Security controls are verified through automated tests documented in `API_TEST_REPORT.md`; authentication alone is never treated as proof of authorization or overall safety.

## 1. Defense-in-Depth Layers

| Layer | Control | Implementation |
| --- | --- | --- |
| Edge / Transport | Security headers (`helmet`, iframe-safe preview mode, CSP in production), proxy trust (`trust proxy = 1`), `x-powered-by` disabled | `server/app.ts` |
| CORS | Strict explicit origin allowlist (`APP_URL` + `ALLOWED_ORIGINS`); `ALLOWED_ORIGINS=*` throws at startup in `staging` and `production` | `server/config/env.ts`, `server/app.ts` |
| Request Bounds & Sanitization | `512kb` JSON body limit, global recursive rejection of `$`-prefixed NoSQL operator keys, `__proto__`, `constructor`, `prototype`, malformed JSON → `400`, oversized → `413` | `server/app.ts`, `server/middleware/validate.ts`, `server/utils/sanitize.ts` |
| Rate Limiting | Dedicated sliding-window limiters: general (`120/min`), bookings (`15/min`), AI concierge (`12/min`), admin/audit (`60/min`) returning standard `429 RATE_LIMITED` envelope | `server/middleware/rateLimit.ts` |
| App Check (Optional Enforcement) | Verifies `X-Firebase-AppCheck` header via Firebase Admin SDK when `APP_CHECK_ENFORCED=true` (returns `401 APP_CHECK_REQUIRED`) | `server/middleware/auth.ts`, `server/config/firebase.ts` |
| Authentication | Verifies Firebase ID token (`Authorization: Bearer <jwt>`) on every protected route; never trusts client-supplied `uid`, `role`, or `organisationId` | `server/middleware/auth.ts`, `server/config/firebase.ts` |
| Session & MFA Enforcement | Suspended accounts blocked (`403 ACCOUNT_SUSPENDED`); privileged roles (`admin`, `super_admin`) require `firebase.sign_in_second_factor` claim (`403 MFA_REQUIRED`) when `REQUIRE_PRIVILEGED_MFA=true` | `server/middleware/auth.ts`, `shared/rbac/roles.ts` |
| Authorization (RBAC + Ownership) | 7-role deny-by-default permission matrix, resource ownership checks, organisation membership scoping, and verified email checks on protected mutations | `shared/rbac/roles.ts`, `server/middleware/rbac.ts` |
| Input Validation | Strict Zod schemas (`.strict()` rejecting unknown/injected fields like `role`), date-range refinements, ISO-3166/E.164/BCP-47 regexes, XSS markup rejection (`<script>`, `<iframe>`, `<svg>`, inline `on*=`, `javascript:`), safe file upload metadata checks | `shared/schemas/index.ts` |
| Idempotency & State Locking | Mandatory `Idempotency-Key` header (8–128 chars) hashed with actor UID and scope on `POST /api/v1/bookings`; replays original `201` with `Idempotency-Replayed: true`; global and per-role state machines (`BOOKING_TRANSITIONS`, `TRIP_TRANSITIONS`, `TICKET_TRANSITIONS`) lock terminal states (`409 TERMINAL_STATE_LOCKED`) for **all** roles including admins | `server/middleware/idempotency.ts`, `server/modules/bookings/router.ts`, `server/modules/trips/router.ts`, `server/modules/support/router.ts` |
| Safe Persistence | Explicit database ID support and ADC-only initialization in `FirestoreDataStore`; `UnconfiguredDataStore` fails closed with `503 SERVICE_UNAVAILABLE` if Firestore is not configured (`InMemoryTestDataStore` is test-only) | `server/repositories/store.ts`, `server/config/firebase.ts` |
| Audit Trail | Append-only `auditLogs` recording sensitive admin, role, provider, booking, and PII-access events with actor UID, role, action, outcome, resource, and request ID (never passwords/tokens/unnecessary PII); `PUT`/`PATCH`/`DELETE` return `403` | `server/modules/audit/service.ts`, `server/modules/audit/router.ts` |
| Error Handling & Logging | Centralized error handler returns canonical envelope without stack traces or raw DB errors; Cloud Logging-formatted JSON logger deeply redacts `authorization`, `cookie`, tokens, API keys, `email`, `phone`, `passportNumber`, and `emergencyContact` | `server/middleware/errorHandler.ts`, `server/config/logger.ts` |

## 2. Seven-Role RBAC Matrix

Default policy is **deny-by-default**. Authoritative `role`, `status`, and `organisationId` are loaded from the server-side `users` record, never from request payloads.

| Role | Scope & Key Permissions | MFA Enforced |
| --- | --- | --- |
| `traveller` | Own profile, own trips/itineraries, own bookings (create/read/cancel), own support tickets, own notifications, AI concierge, upload validation, public catalog read | No |
| `partner_staff` | Own profile, org-scoped booking status management (`bookings:manage_org`), own support/notifications, upload validation | No |
| `partner_owner` | Same as `partner_staff`, plus org-scoped experience drafts (`experiences:manage_org`), org management, and inviting `partner_staff` **only** inside their own organisation | No |
| `support_agent` | Read trips/itineraries, read traveller PII **only** with an active unexpired ticket-scoped `supportPiiGrants/{targetUid}_{agentUid}` record tied to an open assigned ticket (**audited**), manage own/unassigned support tickets (no cross-agent hijacking or reopening closed tickets), booking transitions via state machine, send notifications, AI concierge | No |
| `content_editor` | Manage destinations, publish/suspend experiences, AI concierge | No |
| `admin` | Read users, suspend/reactivate non-privileged users, assign non-privileged roles (**cannot grant/modify `admin` or `super_admin`**; denials audited), approve providers, read audit logs, overview metrics | **Yes** |
| `super_admin` | All `admin` capabilities plus assigning/modifying `admin` and `super_admin` accounts | **Yes** |

## 3. Privilege Escalation & PII Controls

1. **No self-assigned roles:** `POST /api/v1/auth/register-profile` and `PATCH /api/v1/users/me` use `.strict()` Zod schemas that omit `role`, `status`, and `organisationId`; injection attempts return `400 VALIDATION_ERROR`.
2. **Partner invitation boundary:** `POST /api/v1/partners/organisations/:orgId/members` restricts `partner_owner` to inviting `partner_staff` within their own `organisationId` and blocks modifying `admin`/`super_admin` accounts.
3. **PII isolation:** Sensitive traveller details live in `travellerProfiles/{uid}` (never merged into public records). Cross-user reads are denied to other travellers and partners; `support_agent` reads require an active, unexpired `supportPiiGrants/{targetUid}_{agentUid}` document tied to an open/in-progress/waiting_user ticket assigned to that agent (no profile enumeration). Both denied (`traveller_profile.pii_access_denied`) and permitted (`traveller_profile.pii_accessed`) privileged reads emit `auditLogs` entries.
4. **Public catalog minimization:** `GET /api/v1/destinations` and `GET /api/v1/experiences` return `published` records only. `GET /api/v1/providers` returns `approved` records only and strips `contactEmail`.

## 4. Secrets, AI Proxy & Environment Boundaries

- **Server-side secrets only:** `GEMINI_API_KEY` stays strictly on the server via `server/config/gemini.ts` (`@google/genai` Interactions API with `store: false`, model `gemini-helium`, fail-closed `503` when missing). No secrets are exposed via `VITE_*` variables or client code.
- **No static key files:** `server/config/firebase.ts` initializes Firebase Admin via Application Default Credentials (ADC) with `FIREBASE_PROJECT_ID` — no service account JSON keys are committed.
- **Environment template:** `.env.example` contains placeholders only.

## 5. File Upload Security

`POST /api/v1/admin/uploads/validate` (accessible to any authenticated user with `uploads:validate`) and `firebase/storage.rules` enforce:
- Explicit extension and MIME allowlists: `image/jpeg`, `image/png`, `image/webp` for avatars/media; plus `application/pdf` for traveller documents.
- Explicit block on `.svg`, `.html`, `.js`, executables, and path traversal (`..`, `/`, `\`).
- Strict size limits: **2 MB** avatars, **5 MB** media images (API schema) / **10 MB** private documents.

## 6. Current Limitations & Pre-Production Requirements

- **Preview runtime Firestore mode (`client_sdk_only`):** `firebase-applet-config.json` is provisioned for project `gen-lang-client-0966069065` and named database `ai-studio-indiavisit-d9fe454f-afba-4be9-ac29-3ab75ee8ae42`. Because the shared AI Studio preview sandbox service account does not hold cross-project Firestore IAM permissions, `ENABLE_ADMIN_FIRESTORE` defaults to `false`: stateless Firebase ID-token verification stays active, user-scoped operations use the Firebase Client SDK under strict `firestore.rules`, and server-side Admin SDK routes fail closed (`503 SERVICE_UNAVAILABLE`). Deploy to a trusted Cloud Run environment with scoped IAM roles to enable `ENABLE_ADMIN_FIRESTORE=true`.
- **Token revocation checks:** `verifyIdToken(token)` currently performs stateless verification without `checkRevoked: true` to avoid extra IAM/Auth RPCs in preview. Enable `checkRevoked: true` on a dedicated trusted production backend for immediate session revocation.
- **Distributed rate limiting:** `express-rate-limit` currently uses an in-memory store per instance. Switch to a shared Redis/Memorystore backing store before scaling to multiple Cloud Run instances.
- **Live rules emulation:** Firestore and Storage rules passed static and schema parity tests; live `@firebase/rules-unit-testing` emulator execution (`npm run test:emulator`) requires JDK 11+ (`java` is unavailable in this container). See `FIREBASE_SECURITY_RULES.md`, `FIRESTORE_SECURITY_REMEDIATION_REPORT.md`, and `API_TEST_REPORT.md`.
