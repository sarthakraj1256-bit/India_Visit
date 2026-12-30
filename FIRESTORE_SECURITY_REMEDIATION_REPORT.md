# India Visit — Firestore Security Rules Remediation Report

**Status:** Remediated locally — **NOT deployed**  
**Project ID:** `gen-lang-client-0966069065`  
**Named Database:** `ai-studio-indiavisit-d9fe454f-afba-4be9-ac29-3ab75ee8ae42`  
**Rule Files:** `firestore.rules` and `firebase/firestore.rules` (verified byte-for-byte identical, 559 lines each)  
**Unchanged Safeguards:** No rules deployed, no IAM permissions modified, no service-account keys created, no billing enabled.

---

## 1. Security Findings & Remediations (7 Objectives)

### 1. Support-Agent Traveller PII Access (`travellerProfiles/{uid}`)
- **Before:** Any `support_agent` could read any individual `travellerProfiles/{uid}` document via `isSupportOrAdmin()` without needing an active ticket or justification.
- **After:**
  - Removed blanket `isSupportOrAdmin()` access from `travellerProfiles/{uid}`.
  - Added `hasTicketScopedPiiAccess(targetUid)`, requiring:
    1. Active `support_agent` role (`isSupportAgent()`).
    2. An existing grant document at `/supportPiiGrants/{targetUid}_{agentUid}`.
    3. `travellerUid == targetUid`, `agentUid == request.auth.uid`, `active == true`, and `expiresAt > request.time`.
    4. Referenced `supportTickets/{ticketId}` exists, belongs to `targetUid`, is assigned to `request.auth.uid`, and is not in `['resolved', 'closed']`.
  - Locked `supportPiiGrants` to `allow create, update, delete: if false;` (trusted backend only), `allow list: if isAdmin();`, and agent/admin `get`.
  - Preserved `allow list: if isAdmin();` on `travellerProfiles` so support agents cannot enumerate unrelated profiles.
  - Kept separate controlled `isAdmin()` access on `travellerProfiles`.

### 2. Booking Status Transition Hardening (`bookings/{bookingId}`)
- **Before:** Privileged roles (`isSupportOrAdmin()`) bypassed state-transition checks beyond terminal-state locking; partner transitions did not enforce ordered step-by-step transitions (e.g., `requested` could jump straight to `confirmed`).
- **After:**
  - Added `isBookingStatus(status)` and `isValidBookingTransition(fromStatus, toStatus)` mirroring `shared/constants/index.ts` `BOOKING_TRANSITIONS`:
    - `requested` → `reviewing`, `cancelled`, `declined`
    - `reviewing` → `confirmed`, `declined`, `cancelled`
    - `confirmed` → `completed`, `cancelled`
    - `declined`, `cancelled`, `completed` → terminal (no transitions allowed)
  - Enforced `isBookingStatus(incoming().status)` and `isValidBookingTransition(...)` across **all** roles, including `support_agent`, `admin`, and `super_admin`.
  - Scoped per-role allowed transitions:
    - Traveller owner: `cancelled` only (from non-terminal states).
    - Partner org member (`isOrgMember(existing().providerId)`): `requested` → `reviewing|declined`, `reviewing` → `confirmed|declined`, `confirmed` → `completed|cancelled`.
    - Support/Admin: valid state-machine transitions only (cannot reopen terminal states, skip states, or inject arbitrary strings).

### 3. Strict Provider Creation & Update Validation (`providers/{providerId}`)
- **Before:** `providers` `create` checked only `ownerUid` and `verificationStatus == 'pending'`; `update` allowed any admin payload without schema validation.
- **After:**
  - Added `isValidProviderCreate(data)` with strict `hasAll`/`hasOnly` keys (`ownerUid`, `name`, `region`, `category`, `description`, `contactEmail`, `verificationStatus`, `createdAt`, `updatedAt`).
  - Verified `ownerUid == request.auth.uid && isValidId(ownerUid)`, field types and length bounds, category allowlist, email format regex (`isValidEmail`), `verificationStatus == 'pending'`, and `createdAt`/`updatedAt == request.time`.
  - Added `isValidProviderUpdate(data)` enforcing immutable `ownerUid`/`createdAt`, strict `affectedKeys().hasOnly(['verificationStatus', 'verificationReason', 'updatedAt'])`, valid status enum (`pending|approved|rejected|suspended`), and `updatedAt == request.time`.
  - Preserved `allow delete: if false;`.

### 4. Nested `emergencyContact` PII Validation (`travellerProfiles/{uid}`)
- **Before:** `emergencyContact` was listed in `hasOnly` with no schema validation for type, keys, or lengths; top-level `phone` checked length only.
- **After:**
  - Added `isValidEmergencyContact(ec)` requiring a strict map (`hasAll`/`hasOnly` `['name', 'relation', 'phone']`) with `name` (2–80 chars), `relation` (2–40 chars), and E.164 `phone` (`^\+[1-9]\d{6,14}$`).
  - Tightened top-level `phone` to `isValidE164Phone(data.phone)`.
  - Explicitly locked `uid == existing().uid` and `consentAcceptedAt == existing().consentAcceptedAt` on updates.

### 5. Support Ticket Hardening (`supportTickets/{ticketId}`)
- **Before:** `create` checked only `ownerId` and `status == 'open'`; `update` allowed any `isSupportOrAdmin()` write with no field, ownership, or transition controls; owners could not append messages via the rules.
- **After:**
  - Added `isValidTicketCreate(data)` and `isValidTicketMessage(msg, expectedSenderUid)` enforcing strict keys, `status == 'open'`, `assignedAgentUid == null`, `messages` list of length 1 with valid sender/body/timestamp, and `createdAt`/`updatedAt == request.time`.
  - Added `isValidTicketTransition(fromStatus, toStatus)` making `closed` strictly terminal and limiting `resolved` to `closed`.
  - Owner updates restricted to `['messages', 'updatedAt']` on non-resolved/non-closed tickets, appending exactly 1 validated message (max 50), preserving `messages[0]`, `ownerId`, and `createdAt`.
  - Support/Admin updates enforce `isValidTicketTransition`, immutable `ownerId`/`subject`/`category`/`createdAt`, bounded message appends, and prevent support agents from hijacking tickets assigned to other agents.
  - Preserved `allow delete: if false;`.

### 6. Experience Document Hardening (`experiences/{experienceId}`)
- **Before:** `create` checked only org membership and `status == 'draft'`; `update` allowed any `isEditorOrAdmin()` payload with no schema or immutability checks.
- **After:**
  - Added `isValidExperience(data)` enforcing strict keys (`providerId`, `destinationId`, `title`, `category`, `durationMinutes`, `priceHintUsd`, `description`, `status`, `createdBy`, `createdAt`, `updatedAt`), ranges (`durationMinutes` int 15–1440, `priceHintUsd` int/float 0–50000), and category/status allowlists.
  - `create` requires existing `providers/{providerId}` and `destinations/{destinationId}`, `createdBy == request.auth.uid`, `status == 'draft'`, `createdAt == request.time`, and org membership or editor/admin role.
  - `update` keeps `providerId`, `destinationId`, `createdBy`, and `createdAt` immutable, restricts editable keys via `affectedKeys().hasOnly(...)`, prevents partners from modifying `published`/`suspended` experiences or setting `status` to `published`/`suspended`, and leaves publication/suspension strictly to `content_editor`/`admin`/`super_admin`.

### 7. Trip Date Ordering & Status Transitions (`trips/{tripId}`)
- **Before:** `startDate` and `endDate` checked regex format only (allowing inverted dates and invalid months like `13`); `isAdmin()` bypassed terminal locks and field immutability; no status transition policy existed.
- **After:**
  - Tightened date format check (`isValidIsoDate`: months `01–12`, days `01–31`) and enforced `data.endDate >= data.startDate`.
  - Added optional enum validation for `pace` and `budgetTier`.
  - Added `isValidTripTransition(fromStatus, toStatus)`:
    - `draft` → `planning`, `cancelled`
    - `planning` → `confirmed`, `cancelled`
    - `confirmed` → `in_progress`, `cancelled`
    - `in_progress` → `completed`, `cancelled`
    - `completed`, `cancelled` → terminal
  - Enforced `ownerId`/`createdAt` immutability, terminal-state locking, and valid status transitions for **all** roles including `isAdmin()`.

---

## 2. Preserved Security Controls

- Global default-deny catch-all (`match /{document=**} { allow read, write: if false; }`).
- Zero open public wildcards.
- Self-registration strictly locked to `role == 'traveller'` and `status == 'active'`.
- Verified email requirement (`email_verified == true`) on client writes.
- Strict organisation isolation (`isOrgMember`).
- Locked server-only collections: `auditLogs` (admin read, zero client writes), `idempotencyKeys` (fully locked), `organisationMembers` (zero client writes), `supportPiiGrants` (zero client writes).
- Existing Firebase Client SDK architecture (`ENABLE_ADMIN_FIRESTORE=false`), named database ID, and project ID unchanged.

---

## 3. Files Added / Modified

- `firestore.rules` (updated, 559 lines)
- `firebase/firestore.rules` (mirrored identically, 559 lines)
- `firebase.json` (minimal Local Emulator Suite config for `firestore.rules` on `127.0.0.1:8080`)
- `package.json` (added `@firebase/rules-unit-testing` devDependency and `test:emulator` script)
- `tests/security/rules.static.test.ts` (expanded to 13 static rules/mirror assertions)
- `tests/security/rules.remediation.test.ts` (6 schema & state-machine parity tests)
- `tests/emulator/firestore.rules.emulator.test.ts` (10 live `@firebase/rules-unit-testing` test suites covering all 7 remediations, cross-user access, role escalation, default-deny paths, and terminal protections)
- `FIRESTORE_SECURITY_REMEDIATION_REPORT.md` (this report)

---

## 4. Test & Verification Results

| Check | Result |
| --- | --- |
| `diff -u firestore.rules firebase/firestore.rules` | **IDENTICAL** (559 lines each) |
| Java Runtime (`command -v java`) | **MISSING** (`JAVA=MISSING`) |
| `npx vitest run` | **5 passed \| 1 skipped (6 files), 60 passed \| 10 skipped (70 tests)** |
| — `tests/security/api.security.test.ts` | 27 passed |
| — `tests/security/clientSdkArchitecture.test.ts` | 7 passed |
| — `tests/security/firestoreProbe.test.ts` | 7 passed |
| — `tests/security/rules.remediation.test.ts` | 6 passed |
| — `tests/security/rules.static.test.ts` | 13 passed |
| — `tests/emulator/firestore.rules.emulator.test.ts` | **10 skipped (NOT executed — Java / Emulator unavailable)** |
| `bun audit` | **0 vulnerabilities** (517 packages checked) |
| `compile_applet` (`vite build` + `esbuild`) | **Passed** |
| `lint_applet` (`tsc --noEmit`) | **Passed** (including emulator test types) |

### Running Live Emulator Tests
Live `@firebase/rules-unit-testing` tests were **not executed** in this container because Java is not installed. Run them in CI or locally with JDK 11+ installed:

```bash
npm run test:emulator
```

---

## 5. Remaining Risks & Limitations

1. **Live Rules Compilation Not Yet Executed:** Because Java is unavailable here, `firestore.rules` has not yet been compiled or evaluated by the Firebase Local Emulator Suite runtime. Syntax edge cases, query-rule compatibility, and `get()`/`exists()` read counts must be verified via `npm run test:emulator` before deployment.
2. **Support Ticket Message Array Integrity:** Firestore Rules v2 cannot iterate every element of an array without slicing limits. The rules validate the first element (`messages[0]`) and the newly appended element (`messages[size() - 1]`), but middle elements in a multi-message array could theoretically be altered by an authorized writer. Moving messages to a `/supportTickets/{ticketId}/messages/{messageId}` subcollection eliminates this limitation and reduces write-size billing.
3. **Calendar Validity of ISO Dates:** `isValidIsoDate` rejects out-of-range months/days (e.g., `13`, `32`) and enforces `endDate >= startDate`, but regex cannot reject impossible calendar dates such as `2026-02-31`. Server-side validation (or a trusted backend) is still recommended for calendar-exact checks.
4. **Server-Managed Collections Require Future Trusted Backend:** Creating/revoking `supportPiiGrants`, appending `auditLogs`, managing `organisationMembers`, creating `notifications`, and enforcing transactional `idempotencyKeys` remain intentionally disabled for clients (`allow write: if false`).
5. **String Content Sanitization in Rules:** Security rules validate types and lengths, while HTML/script filtering (`safeText`) is enforced client-side/API-side via Zod. Always render user-generated fields safely as plain text.

---

## 6. Deployment Readiness Assessment

**Verdict: Conditional — Do NOT deploy yet.**

The updated rules close the identified authorization and validation gaps statically and match the repository's Zod schemas and state-machine constants. Before deploying to `gen-lang-client-0966069065` / `ai-studio-indiavisit-d9fe454f-afba-4be9-ac29-3ab75ee8ae42`:

1. Run `npm run test:emulator` in a Java-enabled environment and confirm all 10 live `@firebase/rules-unit-testing` suites pass with zero rules compiler warnings.
2. Verify any client UI workflows (particularly partner experience editing, support ticket replies, and booking cancellations) against the emulator.
3. Review the rules manually with your security team, then deploy deliberately via Firebase CLI (`firebase deploy --only firestore:rules`) when ready.
