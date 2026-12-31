# India Visit — API Reference (`/api/v1`)

Machine-readable OpenAPI 3.1 specification: **`docs/openapi/openapi.yaml`** (served live at `GET /api/v1/openapi.json`).

## 1. Conventions

- **Base path:** `/api/v1`
- **Authentication:** `Authorization: Bearer <Firebase ID Token>` on protected endpoints.
- **App Check (when `APP_CHECK_ENFORCED=true`):** `X-Firebase-AppCheck: <token>`.
- **Idempotency:** Required on `POST /api/v1/bookings` via `Idempotency-Key` header (`8–128` alphanumeric, `_`, `-`, or `:` chars). Replays return the original status/payload with header `Idempotency-Replayed: true`.
- **Pagination query params (list endpoints):** `limit` (default `20`, max `50`), `cursor` (opaque base64url keyset token bound to `sortBy` + `sortOrder` + document ID tie-breaker; malformed, offset, or cross-sort cursors return `400 VALIDATION_ERROR`), `sortOrder` (`asc` | `desc`).
- **Success envelope:** `{ "data": <payload>, "meta": { "requestId", "timestamp", "limit?", "nextCursor?", "hasMore?" } }`
- **Error envelope:** `{ "error": { "code", "message", "details?", "requestId" } }`
- **Standard error codes:** `BAD_REQUEST` (`400`), `VALIDATION_ERROR` (`400`), `IDEMPOTENCY_KEY_REQUIRED` (`400`), `UNAUTHENTICATED` (`401`), `APP_CHECK_REQUIRED` (`401`), `FORBIDDEN` (`403`), `ACCOUNT_SUSPENDED` (`403`), `MFA_REQUIRED` (`403`), `NOT_FOUND` (`404`), `CONFLICT` (`409`), `TERMINAL_STATE_LOCKED` (`409`), `PAYLOAD_TOO_LARGE` (`413`), `RATE_LIMITED` (`429`), `INTERNAL_ERROR` (`500`), `UPSTREAM_ERROR` (`502`), `SERVICE_UNAVAILABLE` (`503`).

## 2. Endpoints by Module (15 Domain Modules + Health/Spec)

### Platform Health & OpenAPI
| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| `GET` | `/health/live` | Public | Liveness check (`{ status: "ok", version }`) |
| `GET` | `/health/ready` | Public | Reports configuration flags (`databaseConfigured`, `aiConfigured`, `firebaseAuthConfigured`, `appCheckEnforced`, `privilegedMfaRequired`) |
| `GET` | `/openapi.json` | Public | Serves parsed OpenAPI 3.1 JSON from `docs/openapi/openapi.yaml` |

### 1. Authentication (`/auth`)
| Method | Path | Auth / Role | Notes |
| --- | --- | --- | --- |
| `GET` | `/auth/session` | Authenticated | Returns verified `uid`, `emailVerified`, authoritative `role`, `organisationId`, `status`, `mfaVerified` |
| `POST` | `/auth/register-profile` | Verified email | Creates account strictly as `role: "traveller"` (`.strict()` schema rejects privileged fields) |

### 2. Users (`/users`)
| Method | Path | Auth / Role | Notes |
| --- | --- | --- | --- |
| `GET` | `/users/me` | Authenticated | Current user's account record |
| `PATCH` | `/users/me` | Authenticated | Updates `displayName` / `preferredLanguage` only (`.strict()`) |
| `GET` | `/users` | `admin`, `super_admin` (`users:read_any`) | Paginated user listing |
| `GET` | `/users/:userId` | Owner, `admin`, `super_admin` | Single user lookup |

### 3. Traveller Profiles (`/traveller-profiles` — Isolated PII)
| Method | Path | Auth / Role | Notes |
| --- | --- | --- | --- |
| `GET` | `/traveller-profiles/me` | Authenticated | Reads caller's own PII profile |
| `PUT` | `/traveller-profiles/me` | Verified email | Upserts nationality, phone (E.164), emergency contact, dietary/accessibility notes, and `consentAccepted: true` |
| `GET` | `/traveller-profiles/:userId` | Owner, `support_agent`, `admin`, `super_admin` | Staff reads emit `traveller_profile.pii_accessed` audit log |

### 4. Trips (`/trips`)
| Method | Path | Auth / Role | Notes |
| --- | --- | --- | --- |
| `GET` | `/trips` | Authenticated | Scoped to owner (or all for `support_agent`, `admin`, `super_admin`) |
| `POST` | `/trips` | Verified email (`trips:manage_own`) | Creates `draft` trip; validates `endDate >= startDate`; `ownerId` from token |
| `GET` | `/trips/:id` | Owner, `support_agent`, `admin`, `super_admin` | Fetch single trip |
| `PATCH` | `/trips/:id` | Verified email; owner, `admin`, `super_admin` | Blocked with `409 TERMINAL_STATE_LOCKED` for non-admins on `completed`/`cancelled` trips |

### 5. Itineraries (`/itineraries`)
| Method | Path | Auth / Role | Notes |
| --- | --- | --- | --- |
| `POST` | `/itineraries` | Verified email (`itineraries:manage_own`) | Validates parent trip ownership |
| `GET` | `/itineraries/:id` | Owner, `support_agent`, `admin`, `super_admin` | Fetch single itinerary |
| `PATCH` | `/itineraries/:id` | Verified email; owner, `admin`, `super_admin` | Blocked with `409 TERMINAL_STATE_LOCKED` if parent trip is terminal |

### 6. Destinations (`/destinations`)
| Method | Path | Auth / Role | Notes |
| --- | --- | --- | --- |
| `GET` | `/destinations` | Public | Published destinations only; filters: `category`, `state`; `sortBy`: `name` \| `createdAt` |
| `GET` | `/destinations/:slug` | Public | Published destination by slug |
| `POST` | `/destinations` | `content_editor`, `admin`, `super_admin` | Creates editorial destination; audited |

### 7. Providers (`/providers`)
| Method | Path | Auth / Role | Notes |
| --- | --- | --- | --- |
| `GET` | `/providers` | Public | Approved providers only; `contactEmail` stripped from public response |
| `GET` | `/providers/:id` | Org member, `support_agent`, `admin`, `super_admin` | Full org detail view |
| `POST` | `/providers` | Verified email | Submits provider application strictly as `verificationStatus: "pending"` |

### 8. Experiences (`/experiences`)
| Method | Path | Auth / Role | Notes |
| --- | --- | --- | --- |
| `GET` | `/experiences` | Public | Published only; filters: `destinationId`, `providerId`, `category`; `sortBy`: `title` \| `priceHintUsd` \| `createdAt` |
| `POST` | `/experiences` | Verified email; `partner_owner`, `admin`, `super_admin` | Org-scoped; created strictly as `status: "draft"` |
| `PATCH` | `/experiences/:id/status` | `content_editor`, `admin`, `super_admin` | Controls publication state; audited |

### 9. Partner Management (`/partners`)
| Method | Path | Auth / Role | Notes |
| --- | --- | --- | --- |
| `GET` | `/partners/organisations/:orgId/members` | Org member, `admin`, `super_admin` | Lists active members |
| `POST` | `/partners/organisations/:orgId/members` | `partner_owner` (own org), `admin`, `super_admin` | Invites `partner_staff` only; cannot modify privileged accounts; audited |

### 10. Booking Requests (`/bookings`)
| Method | Path | Auth / Role | Notes |
| --- | --- | --- | --- |
| `GET` | `/bookings` | Authenticated | Scoped by traveller, partner org, or support/admin; filters: `status`, `tripId`, `providerId`; `sortBy`: `createdAt` \| `preferredDate` |
| `POST` | `/bookings` | Verified email (`bookings:create`) + `Idempotency-Key` | Rate-limited (`15/min`), checks trip ownership and published experience, prevents duplicates, audited |
| `PATCH` | `/bookings/:id/status` | Traveller (`cancelled` only on own), org member, `support_agent`, `admin`, `super_admin` | Enforces `BOOKING_TRANSITIONS` state machine (`409 TERMINAL_STATE_LOCKED`), audited |

### 11. Support Tickets (`/support`)
| Method | Path | Auth / Role | Notes |
| --- | --- | --- | --- |
| `GET` | `/support/tickets` | Authenticated | Scoped to owner or `support_agent`/`admin`/`super_admin` |
| `POST` | `/support/tickets` | Verified email (`support:create`) | Creates `open` ticket |
| `POST` | `/support/tickets/:id/messages` | Verified email; owner, `support_agent`, `admin`, `super_admin` | Travellers blocked on closed/resolved tickets (`409 TERMINAL_STATE_LOCKED`) |
| `PATCH` | `/support/tickets/:id` | `support_agent`, `admin`, `super_admin` | Updates status/priority/assignee; audited |

### 12. Notifications (`/notifications`)
| Method | Path | Auth / Role | Notes |
| --- | --- | --- | --- |
| `GET` | `/notifications` | Authenticated | Caller's own notifications |
| `PATCH` | `/notifications/:id/read` | Owner only | Marks read |
| `POST` | `/notifications` | `support_agent`, `admin`, `super_admin` | Sends targeted notification |

### 13. AI Concierge (`/concierge`)
| Method | Path | Auth / Role | Notes |
| --- | --- | --- | --- |
| `POST` | `/concierge/chat` | `traveller`, `support_agent`, `content_editor`, `admin`, `super_admin` | Rate-limited (`12/min`), server-side Gemini proxy (`store: false`), fails closed `503` if unconfigured |
| `POST` | `/concierge/cultural-brief` | Same as `/concierge/chat` | Regional cultural etiquette brief via server-side Gemini proxy |

### 14. Admin Operations (`/admin`)
| Method | Path | Auth / Role | Notes |
| --- | --- | --- | --- |
| `POST` | `/admin/uploads/validate` | Authenticated (`uploads:validate`) | Validates file purpose, safe filename, MIME allowlist, blocked extensions, and size limit |
| `GET` | `/admin/overview` | `admin`, `super_admin` (MFA enforced) | Aggregate platform counts |
| `PATCH` | `/admin/users/:userId/role` | `admin` (non-privileged targets only), `super_admin` (all) | Denials audited (`admin.role_assignment_denied`) |
| `PATCH` | `/admin/users/:userId/status` | `admin` (non-privileged), `super_admin` (all) | Suspends/reactivates account; audited |
| `PATCH` | `/admin/providers/:id/status` | `admin`, `super_admin` | Approves/rejects/suspends provider; audited |

### 15. Audit Logging (`/audit`)
| Method | Path | Auth / Role | Notes |
| --- | --- | --- | --- |
| `GET` | `/audit/logs` | `admin`, `super_admin` (MFA enforced) | Filters: `actorUid`, `resourceType`, `outcome` |
| `PUT/PATCH/DELETE` | `/audit/logs/:id` | Denied for all | Always returns `403 FORBIDDEN` (append-only trail) |
