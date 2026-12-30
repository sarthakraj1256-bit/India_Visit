# Testing Strategy & Quality Gates — India Visit

This document defines the testing pyramid, security-rule TDD workflow, mocking strategy for external Google APIs, accessibility/WebGL checks, and CI quality gates.

> **Current Repository State:** No test runner or ESLint config is installed yet. `npm run lint` currently executes only `tsc --noEmit`. All test frameworks below are scheduled for **Phase 1**.

---

## 1. Test Pyramid & Tooling Plan

| Layer | Tooling | Scope | Target Speed |
| :--- | :--- | :--- | :--- |
| Static Analysis & Type Check | TypeScript (`strict: true`, split client/server configs), ESLint + `@firebase/eslint-plugin-security-rules` | Types, hooks, import boundaries, security rules syntax/patterns | < 10s |
| Unit Tests | **Vitest** | `shared/` Zod schemas, RBAC permission checks, itinerary math, prompt builders, error mappers, formatters | < 10s |
| Component Tests | **Vitest** + **React Testing Library** + `jest-axe` | Design-system primitives, forms, itinerary day editor, concierge UI states, keyboard/a11y checks | < 30s |
| API Integration Tests | **Vitest** + **Supertest** | `/api/v1/*` routes, auth middleware, RBAC denials, Zod validation, rate limits, error envelope, SSE streaming | < 30s |
| Firebase Security Rules Tests | **@firebase/rules-unit-testing** + Firebase Local Emulator | Eight Pillars TDD ("Dirty Dozen" adversarial payloads) for `firestore.rules` & `storage.rules` | < 45s |
| Contract Tests | **@redocly/cli** / Spectral + schema assertions | `docs/openapi/openapi.yaml` validity and API response parity | < 10s |
| End-to-End (E2E) | **Playwright** | Critical user journeys against local build + emulators (incl. headless no-WebGL fallback) | < 3 min |

---

## 2. Critical Test Suites by Domain

### 2.1 Firestore & Storage Rules ("Dirty Dozen" Payload TDD)
Before finalizing `firestore.rules` in Phase 1, create `tests/security/firestore.rules.test.ts` validating at minimum these 12 adversarial payloads return `PERMISSION_DENIED`:

1. **Identity Spoofing:** Creating an itinerary with `ownerId` set to another user's UID.
2. **Self-Role Escalation:** Traveller updating `/users/{uid}` or `/roleAssignments/{uid}` with `role: "admin"`.
3. **Email Spoofing:** Request matching admin email with `email_verified: false`.
4. **Shadow Field Injection:** Valid itinerary create payload plus ghost field `isVerified: true`.
5. **Value Poisoning:** Updating an allowed field (e.g., `title`) with a boolean or 50 KB string.
6. **ID Poisoning:** Reading/writing a document with a 1.5 KB junk or slash/special-char document ID.
7. **PII Blanket Read:** Signed-in non-owner calling `get` or `list` on `/users/{otherUid}/private/profile`.
8. **Query Trust Bypass:** Unfiltered `collection('itineraries')` list query without `where('ownerId', '==', uid)`.
9. **Terminal State Edit:** Non-admin updating an itinerary whose `status` is `completed` or `cancelled`.
10. **Timestamp Forgery:** Creating a document with a client-backdated `createdAt` (`!= request.time`).
11. **Revoked Member Access:** Former collaborator reading/writing `/itineraries/{id}/days/{dayId}` after removal from `members/{uid}`.
12. **Storage XSS Upload:** Uploading `image/svg+xml` or `text/html` or exceeding max byte size under `users/{uid}/avatar/*`.

### 2.2 Backend API Integration Tests
- Rejects missing/malformed/expired Firebase ID tokens with `401 UNAUTHENTICATED`.
- Rejects insufficient role with `403 FORBIDDEN` (never leaks record existence for private resources).
- Validates every `POST`/`PATCH` body with strict Zod schemas; returns `400 VALIDATION_ERROR` with field-level details.
- Verifies `X-Request-Id` echo and absence of stack traces/secrets in `NODE_ENV=production` error responses.
- Verifies rate limiting emits `429 RATE_LIMITED` with standard error envelope.
- Verifies `POST /api/v1/concierge/chat` SSE sequence (`created` → `delta` → `completed` / `error`) and rejects unverified foreign `previous_interaction_id`.

### 2.3 External Service Mocking Boundaries
- **Gemini API (`@google/genai`):** Never hit live Gemini endpoints in CI unit/integration tests. Wrap SDK behind an adapter (`server/adapters/gemini.adapter.ts`) and test with deterministic fixture streams, malformed JSON outputs (verifying Zod catches them), `429` quota errors, and `502` upstream failures.
- **Google Maps Platform:** Mock server REST proxy (`fetch`) responses for Geocoding/Route Matrix/Places, covering empty results, `429 RESOURCE_EXHAUSTED`, timeout handling, and strict error propagation.
- **Smoke Tests (Manual / Pre-Release):** Run a bounded manual smoke test against staging credentials verifying live Gemini Interactions grounding citations and live Maps JS/Places autocomplete + Routes rendering.

### 2.4 Frontend, Accessibility & Spatial Fallbacks
- **WCAG 2.1 AA Baseline:** Automated `jest-axe` / Playwright axe scans on core pages (Home, Explore, Destination Detail, Itinerary Builder, Concierge, Guides); keyboard navigation & focus trapping on drawers/modals; color contrast checks against design tokens.
- **Headless / No-WebGL Resilience:** Playwright test explicitly simulating unavailable WebGL2 confirms the 3D spatial preview degrades cleanly to the static 2D circuit map with zero unhandled errors.
- **Reduced Motion:** Verify `prefers-reduced-motion: reduce` disables non-essential parallax/scroll-scrub animations.
- **Responsive Viewports:** Verify desktop (`1440×900`), tablet (`768×1024`), and mobile (`390×844`) layouts—especially ensuring `<Map>` containers have non-zero height.

---

## 3. Coverage & Quality Targets

| Scope | Target |
| :--- | :--- |
| `shared/` (schemas, RBAC, utilities) | >= 90% lines/branches |
| `server/middleware/` & security helpers | >= 90% lines/branches |
| `server/modules/*/service.ts` | >= 80% lines |
| Firestore & Storage Rules (critical paths + Dirty Dozen) | 100% pass rate, zero ESLint errors |
| Core UI components & critical flows | Key journeys + error/empty/loading states covered |

---

## 4. Planned CI Pipeline Order (GitHub Actions / Cloud Build)

1. Install dependencies (frozen lockfile matching `bun.lock` or standardized lockfile).
2. Typecheck: `tsc --noEmit` (both `tsconfig.client.json` and `tsconfig.server.json`).
3. Lint: ESLint (app code, import-boundary rules, `@firebase/eslint-plugin-security-rules`).
4. OpenAPI validation: lint `docs/openapi/openapi.yaml`.
5. Unit + component + API integration tests (`vitest run --coverage`).
6. Security rules test suite against Firebase Local Emulator.
7. Production build: `npm run build` (client + server bundle verification).
8. Dependency vulnerability audit (`bun audit` / `npm audit --omit=dev`).
9. Playwright E2E smoke suite (against staging preview or built container).

---

## 5. Planned `package.json` Test Scripts (Phase 1)

```json
{
  "test": "vitest run",
  "test:watch": "vitest",
  "test:coverage": "vitest run --coverage",
  "test:rules": "firebase emulators:exec --only firestore,storage 'vitest run tests/security'",
  "test:e2e": "playwright test",
  "lint:rules": "eslint firebase/firestore.rules",
  "api:lint": "redocly lint docs/openapi/openapi.yaml"
}
```
