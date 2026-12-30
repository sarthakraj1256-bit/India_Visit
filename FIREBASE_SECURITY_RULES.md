# India Visit — Firebase Security Rules

Rule files (kept byte-for-byte identical):
- Firestore (primary): **`firestore.rules`** (559 lines)
- Firestore (mirror): **`firebase/firestore.rules`** (559 lines)
- Storage: **`firebase/storage.rules`**
- Schema Blueprint: **`firebase/firebase-blueprint.json`**
- Local Emulator Config: **`firebase.json`** (`127.0.0.1:8080`)
- Project / Named Database: `gen-lang-client-0966069065` / `ai-studio-indiavisit-d9fe454f-afba-4be9-ac29-3ab75ee8ae42`

> **Status:** Remediated locally — **NOT deployed**. Run `npm run test:emulator` with JDK 11+ before deploying.

## 1. Firestore Collection Access Matrix

Global safety net: `match /{document=**} { allow read, write: if false; }` (default-deny). No collection permits open public writes (`allow write: if true`) or unrestricted support PII reads.

| Collection | `get` | `list` | `create` | `update` | `delete` | Key Guards |
| --- | --- | --- | --- | --- | --- | --- |
| `/users/{uid}` | Self or `admin`/`super_admin` | `admin`/`super_admin` | Verified self (`role == 'traveller'`, `status == 'active'`) | Self (`displayName`, `preferredLanguage`, `updatedAt`); `admin` (non-privileged targets); `super_admin` | Denied | Prevents self-role escalation; locks `status`/`organisationId`; enforces `request.time` |
| `/supportPiiGrants/{grantId}` | `admin`/`super_admin` or matching `support_agent` | `admin`/`super_admin` | Denied (server-only) | Denied (server-only) | Denied | Deterministic `{targetUid}_{agentUid}` IDs; created/revoked only by trusted backend |
| `/travellerProfiles/{uid}` | Self, `admin`/`super_admin`, or `support_agent` with `hasTicketScopedPiiAccess(uid)` | `admin`/`super_admin` | Verified self (`consentAcceptedAt == request.time`) | Verified self (`uid` & `consentAcceptedAt` immutable) | Verified self or `super_admin` | Strict `emergencyContact` map (`name`, `relation`, E.164 `phone`); no support profile enumeration |
| `/trips/{tripId}` | Owner or staff | Owner-filtered or staff | Verified owner (`status == 'draft'`, `endDate >= startDate`, `createdAt == request.time`) | Owner or `admin`, strictly enforcing `isValidTripTransition` and terminal locks | Owner (`draft` only) or `admin` | ISO date ordering (`YYYY-MM-DD`, months 01–12, days 01–31); terminal states locked even for admins |
| `/itineraries/{itineraryId}` | Owner or staff | Owner-filtered or staff | Verified owner of existing parent trip (`createdAt == request.time`) | Verified existing owner (`ownerId`, `tripId`, `createdAt` immutable) | `admin`/`super_admin` | Cross-document trip ownership verification |
| `/destinations/{destinationId}` | `published` or editor/admin | `published` or editor/admin | Editor/admin (`updatedAt == request.time`) | Editor/admin (`updatedAt == request.time`) | `super_admin` | Drafts hidden from public |
| `/providers/{providerId}` | Org member or staff | `admin`/`super_admin` | Verified self with strict schema (`ownerUid == auth.uid`, `verificationStatus == 'pending'`, valid email) | `admin`/`super_admin` (`verificationStatus`, `verificationReason`, `updatedAt` only; `ownerUid`/`createdAt` immutable) | Denied | Prevents self-verification, impersonation, and unexpected fields |
| `/experiences/{experienceId}` | `published`, org member, or editor/admin | `published` or editor/admin | Verified org member or editor/admin (`status == 'draft'`, existing provider & destination, strict schema) | Editor/admin; or org member strictly within `draft`/`pending_review` (cannot self-publish) | `super_admin` | `providerId`, `destinationId`, `createdBy`, `createdAt` immutable |
| `/organisationMembers/{membershipId}` | Org member or `admin`/`super_admin` | `admin`/`super_admin` | Denied (server-only) | Denied (server-only) | Denied | Mutated solely via trusted backend |
| `/bookings/{bookingId}` | Traveller, org member, or staff | Traveller-filtered, org-filtered, or staff | Verified owner of trip & published experience (`status == 'requested'`, matching `providerId`, `idempotencyKey`) | Strict `isValidBookingTransition` across **all** roles (traveller cancels only; partner follows per-state transitions; support/admin cannot bypass or reopen terminal states) | Denied | Mirrors `BOOKING_TRANSITIONS` in `shared/constants/index.ts` |
| `/supportTickets/{ticketId}` | Owner or staff | Owner-filtered or staff | Verified owner (`status == 'open'`, `assignedAgentUid == null`, 1 valid message) | Owner (append 1 message on non-resolved/non-closed tickets); support/admin enforcing `isValidTicketTransition` (`closed` terminal, no cross-agent hijacking) | Denied | Immutable `ownerId`, `subject`, `category`, `createdAt` |
| `/notifications/{notificationId}` | Recipient only | Recipient-filtered | Denied (server-only) | Recipient (`read` bool only) | Denied | Prevents spoofed notifications |
| `/auditLogs/{logId}` | `admin`/`super_admin` | `admin`/`super_admin` | Denied (server-only) | Denied | Denied | Strictly immutable append-only |
| `/idempotencyKeys/{keyHash}` | Denied | Denied | Denied | Denied | Denied | Strictly server-only |

## 2. Firebase Storage Rules Matrix (`firebase/storage.rules`)

Default deny: `match /{allPaths=**} { allow read, write: if false; }`.

| Path | Read | Write | Limits & Content Restrictions |
| --- | --- | --- | --- |
| `/users/{uid}/avatar/{fileName}` | Authenticated | Verified owner (`request.auth.uid == uid`) | Max **2 MB**; `image/jpeg`, `image/png`, `image/webp`; safe alphanumeric filename regex |
| `/users/{uid}/documents/{fileName}` | Owner only | Verified owner | Max **10 MB**; `image/jpeg`, `image/png`, `image/webp`, `application/pdf`; blocks `.svg`, `.html`, traversal |
| `/public/destinations/{destinationId}/{fileName}` | Public read | Denied (server/admin only) | Editorial media managed server-side |

## 3. Verification & Next Steps Before Deployment

1. Static & schema parity checks pass (`tests/security/rules.static.test.ts`: 13/13, `tests/security/rules.remediation.test.ts`: 6/6, mirror `diff` identical).
2. **Run live emulator tests with JDK 11+:** `npm run test:emulator` executes all 10 suites in `tests/emulator/firestore.rules.emulator.test.ts` using `@firebase/rules-unit-testing`. Live emulator tests could **not** execute in this container because Java is missing.
3. Review `FIRESTORE_SECURITY_REMEDIATION_REPORT.md` for remaining limitations (subcollection migration for ticket messages, calendar-exact date validation, future trusted backend for server-managed collections) before deploying.
