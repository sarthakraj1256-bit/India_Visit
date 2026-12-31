# Database & Storage Schema — India Visit

India Visit uses **Cloud Firestore (Enterprise Edition)** as its primary operational datastore and **Firebase Storage** for media assets and traveller-uploaded documents.

> **Important:** Always initialize Firestore with the explicit `firestoreDatabaseId` from `firebase-applet-config.json`—never rely on `(default)`.  
> **Companion Artifacts (Phase 1):** `firebase/firebase-blueprint.json` (Intermediate Representation), `firebase/firestore.rules`, `firebase/storage.rules`, `firebase/firestore.indexes.json`.

---

## 1. Data Modeling Principles

1. **PII Isolation (Split Collection Pattern):** Public display attributes (`displayName`, `avatarUrl`, `homeCountryCode`) are separated from sensitive traveller data (`email`, `phone`, `emergencyContact`, `passportCountry`, `dietaryMedicalNotes`). No blanket `isSignedIn()` read rules are allowed on PII documents.
2. **Subcollections for Unbounded Growth:** Itinerary days, itinerary items, chat messages, trip collaborators, and review entries live in subcollections—never unbounded document arrays (prevents 1 MB document limits and reduces per-write billing).
3. **Bounded Arrays Only:** Tag lists, accessibility flags, or destination highlights embedded in a document are strictly bounded (e.g., `.size() <= 10`).
4. **No Base64 Media or JSON Strings:** Store native Firestore Maps/Lists and put all binary files/images in Firebase Storage (referencing Storage paths, not raw blobs).
5. **Strict Server Timestamps:** All `createdAt` / `updatedAt` fields must equal `request.time` in Firestore rules (immutable `createdAt`).
6. **Valid Document IDs:** Document IDs match `^[a-zA-Z0-9_\-]+$` with max length `128`.
7. **Deterministic Denormalization:** Store `ownerId` and `memberIds` (or `role` subcollection membership doc) as needed so `allow list` rules can enforce authorization cleanly without excessive `get()` fan-out.
8. **No Permanent Maps Content Caching:** Do **not** store Google Places reviews, ratings, photos, or live hours in Firestore; store only `googlePlaceId` and user-authored notes/scheduling metadata to comply with Google Maps Platform ToS.

---

## 2. Role & Access Source of Truth

Firestore Auth tokens do **not** carry custom claims on Starter Tier projects. Role checks read trusted Firestore documents:

| Collection Path | Purpose | Who Can Write |
| :--- | :--- | :--- |
| `/roleAssignments/{uid}` | Canonical RBAC record (`role`: `traveller` \| `verified_partner` \| `concierge` \| `editor` \| `admin`, `status`: `active` \| `suspended`) | Admin only (bootstrapped initial admin verified by `request.auth.token.email_verified == true`) |
| `/admins/{uid}` | Fast existence check (`exists(...)`) for `isAdmin()` rule primitive | Manually bootstrapped / Admin only |

*Users can **never** create or modify their own role or status fields.*

---

## 3. Firestore Collection Hierarchy

### 3.1 Users & Profiles (PII-Split)

| Path | Entity | Access |
| :--- | :--- | :--- |
| `/users/{uid}` | `UserPublic` | Read: signed-in (public profile fields only) · Write: owner (validated, no RBAC fields) |
| `/users/{uid}/private/profile` | `UserPrivate` | Read/Write: owner or admin only |
| `/users/{uid}/private/preferences` | `TravelPreferences` | Read/Write: owner or admin only |
| `/users/{uid}/savedDestinations/{destinationId}` | `SavedRef` | Read/Write: owner only |

**`UserPublic` fields:**
- `uid` (`string`, immutable, `== auth.uid`)
- `displayName` (`string`, 1–80)
- `photoUrl` (`string`, optional, HTTPS only, `<= 512`)
- `preferredLanguage` (`string`, BCP-47 e.g. `en-US`, `<= 16`)
- `createdAt`, `updatedAt` (`timestamp`, `request.time`)

**`UserPrivate` fields:**
- `email` (`string`, verified email, `<= 254`)
- `phone` (`string`, optional E.164, `<= 20`)
- `nationalityCode` (`string`, ISO-3166-1 alpha-2, `<= 2`)
- `emergencyContact` (`map`, optional: `{ name, relation, phone }`)
- `dietaryNotes` (`string`, optional, `<= 300`)
- `accessibilityNotes` (`string`, optional, `<= 300`)
- `consentAcceptedAt` (`timestamp`, privacy/terms consent)
- `createdAt`, `updatedAt` (`timestamp`)

*(Do **not** store raw passport numbers or payment card data in Firestore.)*

---

### 3.2 Editorial Catalog: Destinations & Experiences

| Path | Entity | Access |
| :--- | :--- | :--- |
| `/destinations/{destinationId}` | `Destination` | Read: public (`status == 'published'`) or editor/admin · Write: editor/admin |
| `/destinations/{destinationId}/highlights/{highlightId}` | `DestinationHighlight` | Read: follows parent published state · Write: editor/admin |
| `/experiences/{experienceId}` | `Experience` | Read: public (`status == 'published'`), creator partner, or staff · Create: `verified_partner`/editor/admin (`status: 'draft'` for partners) · Approve/Publish: editor/admin |

**`Destination` fields:**
- `id`, `slug` (`^[a-z0-9\-]+$`, `<= 80`), `name` (`<= 120`), `stateOrRegion` (`<= 80`)
- `themeTags` (`list<string>`, max 8 items)
- `summary` (`string`, `<= 400`), `editorialOverview` (`string`, `<= 4000`)
- `bestMonths` (`list<int>`, values 1–12, max 12)
- `typicalDays` (`map`: `{ min: int, max: int }`)
- `paceLevel` (`enum`: `relaxed` \| `balanced` \| `active`)
- `budgetTier` (`enum`: `boutique` \| `luxury` \| `ultra_luxury`)
- `heroImagePath` (`string`, Storage path `<= 256`)
- `coordinates` (`map`: `{ lat: number, lng: number }` — curated region centroid for 3D globe; live POIs use Maps API)
- `status` (`enum`: `draft` \| `review` \| `published` \| `archived`)
- `authorId`, `createdAt`, `updatedAt`

**`Experience` fields:**
- `id`, `destinationId` (verified via `exists()` on create), `partnerUid`
- `title` (`<= 120`), `category` (`enum`: `heritage` \| `culinary` \| `wellness` \| `craft` \| `nature` \| `spiritual` \| `private_tour`)
- `durationMinutes` (`int`, 15–1440), `priceHintUsd` (`map`: `{ min: number, max: number, currency: 'USD' }`)
- `description` (`<= 2000`), `languagesOffered` (`list<string>`, max 8)
- `cancellationPolicySummary` (`<= 500`), `heroImagePath` (`<= 256`)
- `googlePlaceId` (`string`, optional, `<= 200` — reference only)
- `status` (`enum`: `draft` \| `pending_review` \| `published` \| `suspended`)
- `createdAt`, `updatedAt`

---

### 3.3 Travel Intelligence: Guides & Advisories

| Path | Entity | Access |
| :--- | :--- | :--- |
| `/guides/{guideId}` | `TravelGuide` | Read: public (`status == 'published'`) or staff · Write: editor/admin |
| `/advisories/{advisoryId}` | `SafetyAdvisory` | Read: public (`active == true`) or staff · Write: concierge/editor/admin |

**`TravelGuide` fields:** `id`, `category` (`visa` \| `etiquette` \| `health` \| `transport` \| `currency` \| `safety` \| `packing` \| `connectivity`), `title` (`<= 140`), `summary` (`<= 400`), `bodyMarkdown` (`<= 15000`), `applicableNationalities` (`list<string>`, max 20), `sourceUrls` (`list<string>`, max 10, HTTPS only), `lastVerifiedAt` (`timestamp`), `status`, `authorId`, `createdAt`, `updatedAt`.

**`SafetyAdvisory` fields:** `id`, `region` (`<= 80`), `severity` (`info` \| `advisory` \| `caution` \| `critical`), `title` (`<= 120`), `guidance` (`<= 1500`), `effectiveFrom`, `effectiveUntil`, `sourceName` (`<= 100`), `sourceUrl` (HTTPS), `active` (`bool`), `createdBy`, `createdAt`, `updatedAt`.

---

### 3.4 Itineraries (Collaborative Trip Planner)

| Path | Entity | Access |
| :--- | :--- | :--- |
| `/itineraries/{itineraryId}` | `Itinerary` | Read: owner, listed collaborator (`members/{uid}`), or assigned concierge/admin · Create: verified signed-in user (`ownerId == auth.uid`) · Update: action-based tiers · Delete: owner/admin (non-terminal) |
| `/itineraries/{itineraryId}/members/{memberUid}` | `ItineraryMember` | Read: member/owner/assigned concierge · Write: owner/admin (revocation instantly cuts subcollection access) |
| `/itineraries/{itineraryId}/days/{dayId}` | `ItineraryDay` | Read/Write: parent Master Gate (`owner` or `editor` member) |
| `/itineraries/{itineraryId}/days/{dayId}/items/{itemId}` | `ItineraryItem` | Read/Write: parent Master Gate |
| `/itineraries/{itineraryId}/checklists/{checklistId}` | `ChecklistItem` | Read/Write: parent Master Gate |

**`Itinerary` fields:**
- `id`, `ownerId` (immutable), `assignedConciergeUid` (optional, admin/concierge set)
- `title` (`<= 120`), `startDate` (`YYYY-MM-DD`), `endDate` (`YYYY-MM-DD`), `travellerCount` (`int`, 1–20)
- `originCountryCode` (`string`, 2 chars), `budgetTier` (`boutique` \| `luxury` \| `ultra_luxury`), `pace` (`relaxed` \| `balanced` \| `active`)
- `interests` (`list<string>`, max 10)
- `status` (`enum`: `draft` \| `concierge_review` \| `confirmed` \| `in_progress` \| `completed` \| `cancelled`) — `completed` and `cancelled` are **terminal-locked** (admin override only)
- `dayCount` (`int`, 1–60), `visibility` (`private` \| `concierge_shared`)
- `createdAt`, `updatedAt`

**`ItineraryItem` fields:**
- `id`, `dayId`, `orderIndex` (`int`), `type` (`experience` \| `stay` \| `transfer` \| `dining` \| `free_time` \| `flight_note` \| `poi`)
- `title` (`<= 140`), `startTime` (`HH:MM`, optional), `durationMinutes` (`int`, optional)
- `experienceId` (optional ref), `googlePlaceId` (optional ref, no cached Google review text)
- `notes` (`<= 1000`), `estimatedCostUsd` (`number`, optional, `>= 0`), `status` (`planned` \| `requested` \| `booked` \| `skipped`)
- `createdBy`, `createdAt`, `updatedAt`

---

### 3.5 Concierge (AI Threads & Human Escalations)

| Path | Entity | Access |
| :--- | :--- | :--- |
| `/conciergeThreads/{threadId}` | `ConciergeThread` | Read/Write: owner (`userId == auth.uid`), assigned concierge, or admin |
| `/conciergeThreads/{threadId}/messages/{messageId}` | `ConciergeMessage` | Read: parent Master Gate · Create: owner (role `user`) or assigned concierge (role `concierge`) — `assistant` messages validated/bounded |
| `/supportTickets/{ticketId}` | `SupportTicket` | Read: owner, assigned concierge, or admin · Create: owner · Update: tiered (owner can cancel/add note; concierge/admin updates status & assignment) |

**`ConciergeThread` fields:** `id`, `userId` (immutable), `itineraryId` (optional), `title` (`<= 120`), `channel` (`ai` \| `hybrid` \| `human`), `assignedConciergeUid` (optional), `lastInteractionId` (opaque server-managed Gemini ID—**system field**, server-only update once Admin SDK enabled or stored in `/serverState` on user-owned projects), `status` (`open` \| `escalated` \| `resolved` \| `archived`), `messageCount` (`int`), `createdAt`, `updatedAt`.

**`ConciergeMessage` fields:** `id`, `senderRole` (`user` \| `assistant` \| `concierge` \| `system`), `senderUid` (nullable for assistant), `content` (`<= 8000`), `citations` (`list<map>`, max 10: `{ title, uri, sourceType }`), `structuredDraftRef` (optional), `createdAt`.

---

### 3.6 Media Assets, Audit Logs & Idempotency

| Path | Entity | Access |
| :--- | :--- | :--- |
| `/mediaAssets/{assetId}` | `MediaAsset` | Read: public if `visibility == 'public'`, else owner/assigned staff/admin · Create: authenticated uploader · Delete: owner/admin |
| `/auditLogs/{logId}` | `AuditLog` | Read: admin only · Write: **append-only**, immutable (no update/delete); server-written on user-owned GCP or strictly validated admin action log |
| `/idempotencyKeys/{keyHash}` | `IdempotencyRecord` | Admin/server-only (TTL 24h via Firestore TTL policy) |

---

## 4. Composite Indexes (`firestore.indexes.json` / `firebase/firestore.indexes.json`)

The active index configuration contains **58 composite indexes** across **11 collections**, wired in `firebase.json` (`"indexes": "firestore.indexes.json"`). Key query families:

| Collection | Count | Indexed Query Shapes |
| :--- | :--- | :--- |
| `trips` | 2 | `(ownerId, createdAt DESC/ASC)` |
| `tripPlans` | 1 | `(ownerId, updatedAt DESC)` |
| `itineraries` | 6 | `(ownerId, createdAt DESC/ASC)`, `(ownerId, tripId, createdAt DESC/ASC)`, `(tripId, createdAt DESC/ASC)` |
| `bookings` | 17 | Scoped by `travellerId`, `providerId`, `status`, `tripId` with `createdAt` / `preferredDate` |
| `notifications` | 2 | `(recipientUid, createdAt DESC/ASC)` |
| `supportTickets` | 2 | `(ownerId, createdAt DESC/ASC)` |
| `providers` | 2 | `(verificationStatus, createdAt DESC/ASC)` |
| `organisationMembers` | 2 | `(organisationId, status, createdAt DESC/ASC)` |
| `destinations` | 8 | `(status, name ASC/DESC)`, `(status, createdAt DESC/ASC)`, `(status, category/state/slug, name)` |
| `experiences` | 8 | `(status, createdAt DESC/ASC)`, `(status, title)`, `(status, priceHintUsd)`, `(status, destinationId/providerId/category, createdAt DESC)` |
| `auditLogs` | 8 | Combinations of `actorUid`, `resourceType`, `outcome` with `createdAt DESC/ASC` |

*Every backend `store.query()` call appends `documentId()` (`__name__`) in matching sort direction for deterministic keyset pagination.*

---

## 5. Firebase Storage Layout

| Storage Path | Visibility | Max Size | Allowed MIME Types | Who Can Write |
| :--- | :--- | :--- | :--- | :--- |
| `public/destinations/{destinationId}/{fileName}` | Public read | 8 MB | `image/jpeg`, `image/png`, `image/webp` | `editor`, `admin` |
| `public/experiences/{experienceId}/{fileName}` | Public read | 8 MB | `image/jpeg`, `image/png`, `image/webp` | Owning `verified_partner`, `editor`, `admin` |
| `users/{uid}/avatar/{fileName}` | Authenticated read | 2 MB | `image/jpeg`, `image/png`, `image/webp` | Owner (`uid == auth.uid`) |
| `users/{uid}/itineraries/{itineraryId}/{fileName}` | Owner / assigned concierge / admin | 10 MB | `image/jpeg`, `image/png`, `image/webp`, `application/pdf` | Owner / collaborator |
| `private/tickets/{ticketId}/{fileName}` | Ticket owner / assigned concierge / admin | 10 MB | `image/jpeg`, `image/png`, `image/webp`, `application/pdf` | Ticket owner / assigned concierge |

*Store only safe generated UUID filenames (`^[a-zA-Z0-9_\-]+\.(jpg|png|webp|pdf)$`)—never user-supplied raw filenames.*

---

## 6. Quota & Cost Efficiency Strategy

Firestore Enterprise free-tier daily caps (reset midnight Pacific): **50k read units**, **40k write units**, **50k real-time update units**.

1. **Paginated, Bounded Queries:** All collection queries enforce `limit(20)` (hard max `50`).
2. **One-Time Reads Over Listeners:** Use `getDoc` / `getDocs` for editorial catalogs, guides, and historical lists; reserve `onSnapshot` strictly for active concierge chat threads and collaborative itinerary editing (with cleanup on unmount).
3. **Aggregates for KPIs:** Admin dashboards use `getCountFromServer()` rather than downloading full collections.
4. **Debounced / Submit-Based Writes:** Never write on keystrokes or drag ticks; keep draft itinerary edits in local React state and flush on explicit save or `>= 1s` debounce, skipping no-op writes.
5. **No Automatic Mount Seeding:** Any sample catalog seeding runs **once** via explicit admin action (`<= 10` docs per batch), guarded by a sentinel doc.
