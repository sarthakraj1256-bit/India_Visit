# India Visit — Phase 3 Security Audit

**Audit Date:** 2026-12-31  
**Scope:** Backend Express API, Firebase Auth & RBAC, Firestore Security Rules, SSRF Guard, Scheduler Authentication, XSS/DOM Hygiene, Caching & Data Exposure, Dependencies

---

## 1. Summary of Security Posture

- **Critical vulnerabilities:** 0
- **High vulnerabilities:** 0
- **Medium vulnerabilities:** 1 (`portalApi.ts` unbounded client queries — **fixed**)
- **Low / defense-in-depth:** 1 (`maintenanceRouter.ts` secret-length timing branch — **fixed**)
- **Dependency vulnerabilities (`bun audit`):** 0 across 542 packages (`bun.lock`)

---

## 2. Controls Verified

### Authentication & Authorization
- All admin CMS routes sit behind `appCheck` and `requireAuth` middleware (`server/app.ts`).
- `requireAuth` rejects missing, malformed, and expired tokens (`401`), and blocks both `deactivated` user records and disabled Auth accounts (`verified.disabled === true`).
- Least-privilege RBAC enforced via `requirePermission(...)`:
  - `traveller` receives `403` on all CMS admin routes.
  - `read_only_admin` can read CMS records but receives `403` on article creation, editing, approval, and source mutations.
  - `content_editor` receives `403` on approve, publish, and role-management routes.
  - `content_reviewer` receives `403` on role management and is explicitly blocked from approving their own article (`existing.authorId === auth.uid`) with an audit record written (`cms.article_self_approval_denied`).
- Unverified email accounts are blocked by `requireVerifiedEmail()` on sensitive mutations and by `isVerified()` in `firestore.rules`.

### Firestore Security Rules & Immutability
- `informationReviews`: read by CMS viewers; create-only by verified reviewer/admin; `allow update, delete: if false`.
- `informationVersions`: read by CMS viewers; `allow create, update, delete: if false` (server-managed immutable snapshots).
- `informationAuditLogs`: read only by `isCmsAuditReader()` (ordinary editors excluded); `allow create, update, delete: if false` (append-only server-written trail).
- `informationMaintenanceTasks`: read by CMS viewers only; `allow create, update, delete: if false`.
- `informationLinkChecks`: read by CMS viewers only; `allow create, update, delete: if false`.
- `contentCategories`: public read only when `active == true`; writes restricted to verified admins; deletes restricted to verified super admins.
- Root and `firebase/` copies of `firestore.rules`, `firestore.indexes.json`, and `firebase-blueprint.json` are byte-identical.

### Public Exposure & Cache Isolation
- Public API endpoints (`/api/v1/information-centre/*`) return only approved and published projections built from immutable `informationVersions` snapshots when newer unapproved edits exist on the live article document.
- Internal fields (`internalNotes`, `rejectionReason`, `investigationNotes`, private reviewer/author details) are stripped before responses leave the server.
- Archived articles return `410 Gone`; draft, submitted, under-review, and rejected articles return `404`.
- Cache invalidation fires on publish, archive, source verification/archival, and link-monitor flag/resolution updates.

### Outbound URL & SSRF Protections (`server/modules/infoCms/urlHealthCheck.ts`)
- HTTPS only on port 443; embedded credentials rejected.
- Hostname denylist covers `localhost`, `metadata`, `metadata.google.internal`, `metadata.goog`, `metadata.azure.internal`, and suffixes `.localhost`, `.local`, `.internal`, `.home.arpa`, `.corp`.
- IPv4 and IPv6 blocking covers loopback, RFC 1918 private, carrier-grade NAT (`100.64.0.0/10`), link-local / cloud metadata (`169.254.169.254`), documentation/benchmarking, multicast/reserved, IPv4-mapped IPv6 (`::ffff:...`), NAT64 (`64:ff9b::...`), unique-local (`fc00::/7`), and link-local IPv6 (`fe80::/10`).
- DNS pre-resolution checks returned addresses before making outbound requests.
- Manual redirect handling (capped at 5 hops) re-validates every hop and blocks HTTPS-to-HTTP downgrades.
- Requests use `HEAD` with `AbortController` timeouts (500–10,000 ms), body cancellation, and per-minute sliding-window rate limiting.

### Scheduler Trigger Protection (`server/modules/infoCms/maintenanceRouter.ts`)
- Returns `503 Service Unavailable` when `CMS_SCHEDULER_SECRET` is unset or shorter than 16 characters.
- Phase 3.8 hardened comparison to hash both configured and provided secrets with SHA-256 before `crypto.timingSafeEqual`, preventing secret-length timing differences.
- Payload is strictly validated; endpoint is rate-limited (6/min); secret values are never logged or returned in responses.
- `CMS_SCHEDULER_SECRET` is referenced only in server code and never exposed to `src/` or `VITE_*`.

### Client-Side DOM, XSS & Storage Hygiene
- Static scan across `src/`, `server/`, and `shared/` found **zero** uses of `dangerouslySetInnerHTML=`, `innerHTML`, `outerHTML`, `document.write`, `eval(`, `new Function`, or stray `console.log(`.
- Rich-text article rendering uses `SafeRichTextRenderer` with sanitization and HTTPS-only lazy images.
- `localStorage` holds only non-sensitive UI preferences, bookmarks, trip/checklist drafts, and local editor draft recovery — no auth tokens, passwords, or passport numbers.

---

## 3. Residual Notes (Non-Blocking)
1. **DNS rebinding window (Low):** Standard `fetch` performs its own DNS lookup after `validateSafeHttpsTarget`. For hardened production deployments behind outbound egress proxies, enforcing network-level egress rules against private/metadata IP ranges provides an extra layer of defense.
2. **Live emulator verification (Gap — environment limitation):** Firestore and Storage rule logic was verified through static rule tests and backend integration tests, not a live Firebase Emulator instance because Java (JDK 17/21) is not installed in this container.
3. **Unapproved edit fallback on legacy published articles (Informational):** When a published article has a version/hash mismatch and no prior approved snapshot in `informationVersions`, `resolveActivePublishedProjection` fails closed (`null`) rather than leaking unapproved content.
