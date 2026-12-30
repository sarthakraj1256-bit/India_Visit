# Architecture — India Visit

This document defines the modular monolith architecture, runtime boundaries, integration patterns, cross-cutting concerns, and phased implementation roadmap for **India Visit**.

---

## 1. Architectural Principles

1. **Modular Monolith First:** Deploy a single Node.js + TypeScript service (Express) serving versioned REST APIs (`/api/v1/*`) alongside the compiled React SPA. Domain boundaries (`users`, `destinations`, `experiences`, `itineraries`, `concierge`, `guides`, `maps`, `media`, `admin`) are strictly isolated in folders so any high-scale domain can be extracted into a microservice later without rewriting contracts.
2. **Strict Layer & Runtime Separation:**
   - `src/` (Browser runtime) **never** imports `server/`, `@google/genai`, or server secrets.
   - `server/` (Node runtime) **never** imports React components or DOM-only libraries.
   - `shared/` (Isomorphic TypeScript) contains only pure types, Zod schemas, validation constants, and permission matrices.
3. **Zero-Trust Boundaries:** Client state is never trusted for pricing, roles, ownership, AI system prompts, or timestamps. Security is enforced both in server middleware and in hardened Firestore/Storage security rules.
4. **Grounded Truth Over Fabrication:** Place names, coordinates, hours, ratings, and routes must originate from live Google Maps Platform or Gemini Grounding calls—never hardcoded or hallucinated from LLM memory.
5. **Quota & Cost Efficiency by Design:** Respect Firestore Enterprise free-tier unit limits, Places API session tokens, stateless Gemini calls (`store: false` by default), and lazy-loaded 3D assets.
6. **Progressive Visual Richness:** Core concierge planning, maps, and guides must work gracefully on devices without WebGL or with reduced motion preferences.

---

## 2. System Context & Container Architecture

```text
                        ┌───────────────────────────────────────┐
                        │   International Traveller / Staff     │
                        │       (Desktop / Mobile Browser)      │
                        └───────────────────┬───────────────────┘
                                            │ HTTPS
                                            ▼
┌───────────────────────────────────────────────────────────────────────────────────┐
│                      Google Cloud Run (Single Service Container)                  │
│                                                                                   │
│  ┌──────────────────────────────┐        ┌─────────────────────────────────────┐  │
│  │  React 19 + TS + Tailwind    │        │  Express Modular Monolith (Node.js) │  │
│  │  SPA (static dist/ assets)   │◄──────►│  /api/v1/*                          │  │
│  │  • @vis.gl/react-google-maps │  JSON/ │  • Middleware: ReqID, Helmet, CORS, │  │
│  │  • R3F / Three.js (lazy)     │  SSE   │    RateLimit, Auth, RBAC, Zod       │  │
│  │  • Framer Motion / GSAP      │        │  • Domain Services & Controllers    │  │
│  │  • Firebase Client SDK       │        │  • Repositories & External Adapters │  │
│  └──────┬────────────────┬──────┘        └───────┬──────────────────┬──────────┘  │
└─────────┼────────────────┼───────────────────────┼──────────────────┼─────────────┘
          │                │                       │                  │
          │ Firebase SDK   │ Maps JS SDK           │ @google/genai    │ Server REST
          │ (Rules-gated)  │ (Browser key)         │ (GEMINI_API_KEY) │ (Server key)
          ▼                ▼                       ▼                  ▼
┌──────────────────┐ ┌───────────────┐   ┌──────────────────┐ ┌──────────────────┐
│ Firebase Auth    │ │ Google Maps   │   │ Gemini API       │ │ Google Maps      │
│ Cloud Firestore  │ │ JS / Places   │   │ (Interactions    │ │ Platform REST    │
│ (Enterprise)     │ │ (New) / Route │   │  API + Grounding)│ │ (Geocoding /     │
│ Firebase Storage │ │ Class         │   │                  │ │  Route Matrix)   │
└──────────────────┘ └───────────────┘   └──────────────────┘ └──────────────────┘
                                            │
                                            ▼
                                ┌──────────────────────┐
                                │ Cloud Logging /      │
                                │ Monitoring / Error   │
                                │ Reporting / Secrets  │
                                └──────────────────────┘
```

### Runtime Mode Split: Development vs. Production

| Aspect | Development (AI Studio Preview / Local) | Production (Cloud Run) |
| :--- | :--- | :--- |
| Entrypoint | `tsx server/index.ts` on port `3000` | `node dist/server/index.js` on `$PORT` (default `3000`) |
| Frontend serving | Express mounts `vite.middlewares` in dev mode | Express serves pre-built static files from `dist/` with SPA fallback |
| Secrets | AI Studio Secrets Panel / `.env.local` | Google Secret Manager injected as Cloud Run env vars |
| HMR | Controlled by `DISABLE_HMR` (disabled in AI Studio) | Not applicable |

---

## 3. Dependency Direction Rules

Enforced via ESLint `import/no-restricted-paths` (to be added in Phase 1):

```text
src/features/* ──► src/components/*, src/hooks/*, src/services/*, shared/*
src/services/* ──► shared/*
server/modules/*/controller.ts ──► server/modules/*/service.ts, shared/*
server/modules/*/service.ts    ──► server/repositories/*, server/adapters/*, shared/*
server/repositories/*          ──► server/config/*, shared/*
shared/*                       ──► (zero imports from src/ or server/)
```

Cross-module communication inside `server/modules/`:
- A module **must not** directly query another module's internal repository helper.
- It calls the sibling module's exported **service interface** (e.g., `itineraries.service` calls `users.service` or `maps.service`).

---

## 4. Module Responsibilities (Modular Monolith)

| Module | Frontend Slice (`src/features/`) | Backend Slice (`server/modules/`) | Primary Data |
| :--- | :--- | :--- | :--- |
| **Auth & Profile** | Sign-in gate, onboarding, travel preferences, emergency contacts | Token verification helper, profile validation, role lookup | `users/{uid}/public`, `users/{uid}/private/profile`, `roleAssignments/{uid}` |
| **Destinations** | Editorial region explorer (Golden Triangle, Kerala, Rajasthan, Himalayas, Goa, etc.) | Read-through cached catalog, search/filter API, editorial curation | `destinations`, `destinations/{id}/highlights` |
| **Experiences** | Curated heritage walks, private chefs, wellness retreats, artisans | Partner submission workflow, moderation, search | `experiences` |
| **Itineraries** | Day-by-day trip builder, packing/doc checklists, share links | Itinerary validation, budget/time summaries, AI draft import | `itineraries`, subcollections `days`, `items`, `members` |
| **Concierge (AI + Human)** | Streaming concierge chat, quick prompts, escalation to human concierge | Gemini `ai.interactions.create()` orchestrator, SSE stream bridge, grounding citations, ticket escalation | `conciergeThreads`, `messages`, `supportTickets` |
| **Guides & Intelligence** | Visa/e-Visa navigator, cultural etiquette, monsoon/seasonal planner, safety advisories | Structured guide retrieval, advisory updates, Gemini Decisions/routing helper | `guides`, `advisories` |
| **Maps & Routing** | Interactive destination & itinerary map, route polylines, place autocomplete | Server proxy for CORS-blocked REST APIs (Geocoding, Route Matrix, Places details), quota/cache layer | In-memory / short-TTL cache (no violation of Maps caching ToS!) |
| **Media** | Gallery viewer, traveller document/photo upload widget | Upload policy enforcement, metadata persistence, content-type validation | Firebase Storage + `mediaAssets` metadata |
| **Admin & Operations** | Role-gated dashboard (approvals, advisories, audit log, user roles) | RBAC-gated admin endpoints, audit trail writer | `auditLogs`, `roleAssignments`, moderation queues |
| **3D Showcase** | Lazy-loaded heritage/terrain diorama or stylized India route globe | None (pure client asset rendering) | Static/Storage GLTF & compressed textures |

---

## 5. Firebase Data Access Architecture (Starter Tier vs. User-Owned GCP)

A critical architectural decision for AI Studio Build compatibility:

- **Client SDK + Hardened Security Rules (Default Path):**  
  Works identically on both Google-hosted **Starter Tier** projects and user-owned Google Cloud projects. All CRUD operations on traveller profiles, itineraries, saved destinations, and public catalog reads execute through the Firebase Client SDK bound explicitly to `firebaseConfig.firestoreDatabaseId` (Firestore Enterprise Edition—never `(default)`).
- **Server-Side Token Verification (`firebase-admin` `verifyIdToken`):**  
  Needs **no IAM role** and works on every project type. Every protected `/api/v1/*` route verifies the `Authorization: Bearer <idToken>` header using `firebase-admin/auth` initialized solely with `projectId`.
- **Server-Side Firestore / Auth Management (`firebase-admin`):**  
  Requires IAM (`roles/datastore.user`, `roles/firebaseauth.admin`), which is **unavailable on Google-hosted Starter Tier projects**. Therefore:
  - Phase 1–2 keep authoritative data writes in client SDK + Eight Pillars `firestore.rules` (using `admins/{uid}` / `roleAssignments/{uid}` lookups, never unverified claims).
  - Server-side privileged workflows requiring Admin SDK (e.g., automated cron advisories, custom claim provisioning, server-only writes to `auditLogs` / system AI summaries) are designed behind a `Repository` interface so they plug in cleanly once the project is upgraded to a user-owned GCP project with Cloud Billing and IAM.

---

## 6. Gemini API Architecture (`@google/genai`)

- **SDK & Surface:** Exclusively server-side via `@google/genai` (`^2.4.0`), initialized once in `server/config/gemini.ts` with `httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }`.
- **Primary Pattern:** `ai.interactions.create()` (never legacy `generateContent`, `chats.create`, or deprecated `gemini-1.5-*`/`gemini-2.0-*` models).
- **Model Routing Strategy:**

| Task | Model | API / Mode | Key Settings |
| :--- | :--- | :--- | :--- |
| Fast concierge Q&A, summaries, etiquette tips | `gemini-helium` | `ai.interactions.create()` (SSE stream) | `store: false`, `thinking_level: "low"` or default |
| Multi-day complex itinerary planning & synthesis | `gemini-4-neon` *(paid key required)* | `ai.interactions.create()` + JSON Schema `response_format` | Structured output, grounded tools |
| Live factual verification (festivals, visa rule changes, hours) | `gemini-helium` + `google_search` / `google_maps` grounding | `ai.interactions.create()` | Citations returned to UI |
| High-craft editorial hero/region visuals (admin authoring only) | `gemini-3.1-flash-lite-image` or `gemini-nano-banana-3` *(paid key)* | Server-side image route → Firebase Storage | Stored as files, never base64 in Firestore |
| Intent routing / safety & policy classification | `gemini-decision-2` *(requires SDK upgrade to `>= 3.2.0` + `v1beta`)* | `ai.decisions.create()` | Calibrated choice/rubric score |
| Multilingual voice concierge *(Phase 4+)* | `gemini-4-live` / `gemini-4-live-translate` / `gemini-3.5-transcribe` | Live API / `v1beta` | Explicit user mic opt-in |

- **Privacy & Multi-User Isolation:**
  - Stateless single-turn requests pass `store: false`.
  - Multi-turn concierge chats replay app-owned turn history or store `previous_interaction_id` in server-controlled thread records keyed by `uid`, verifying ownership before forwarding. Never accept an unverified `previous_interaction_id` from the browser.
- **Structured Outputs:** Use `response_format: { type: "text", mime_type: "application/json", schema }` with lowercase JSON Schema types (`"object"`, `"array"`, `"string"`, `"number"`, `"integer"`, `"boolean"`). Validate parsed output with Zod before returning to client or writing to Firestore.
- **No Silent Fallbacks:** Upstream Gemini errors (400/403/429/5xx) propagate clean structured error codes to the client rather than returning hardcoded fake itineraries.

---

## 7. Google Maps Platform Architecture

- **React Integration:** Exclusively `@vis.gl/react-google-maps` wrapped in `<APIProvider>` with explicit `language` and `region` props for international travellers.
- **Usage Attribution:** Every `<Map>` component includes `internalUsageAttributionIds={["gmp_mcp_codeassist_v1_aistudio"]}` and explicit CSS height.
- **Modern APIs Only (No Legacy Services):**
  - Markers: `AdvancedMarkerElement` (requires `mapId`)—never `google.maps.Marker`.
  - Autocomplete & Places: `PlaceAutocompleteElement` (mounted imperatively via `useRef` + `useEffect`) or `AutocompleteSuggestion.fetchAutocompleteSuggestions()` paired with `AutocompleteSessionToken` and `Place.fetchFields()`.
  - Routing: `Route.computeRoutes()` via `useMapsLibrary('routes')` and server-proxied Routes API (`computeRouteMatrix`) for multi-stop day optimization.
  - Geocoding: Server-side REST proxy `/api/v1/maps/geocode` (avoids CORS errors and legacy JS `Geocoder`).
- **Key Separation:**
  - Browser key (`VITE_GOOGLE_MAPS_API_KEY`): Restricted by HTTP referrers + allowed JS/Places APIs.
  - Server proxy key (`GOOGLE_MAPS_SERVER_API_KEY`): Server-only, restricted to Geocoding/Routes/Places REST APIs and egress IP/service.
- **ToS Compliance:** Respect Google Maps Platform ToS—do **not** permanently persist/cache Google Places content outside allowed temporary lat/lng caching rules; display required attributions and links; surface cost awareness to project owners; verify EEA terms if operating for EEA users.

---

## 8. 3D Spatial & Motion Architecture

### Three.js / React Three Fiber (`src/features/spatial/`)
- **Purpose:** Editorial hero destination globe/route visualizer showing curated India circuits (Golden Triangle, Rajasthan Palaces, Kerala Backwaters, Himalayan Passes) with smooth camera transitions tied to scroll/selection.
- **Compatibility Gate:** Verify React 19 peer dependency compatibility (`@react-three/fiber` v9+, `@react-three/drei` v10+) prior to Phase 1 installation.
- **Performance & Resilience:**
  - Dynamically imported (`React.lazy` + `Suspense`) so core pages incur zero 3D bundle cost.
  - WebGL2 capability probe before mounting `<Canvas>`; falls back cleanly to a high-resolution static SVG/raster circuit map (critical for headless environments, older laptops, and low-power mobile devices).
  - Strict resource disposal (`geometry.dispose()`, `material.dispose()`, `texture.dispose()`), capped DPR (`[1, 1.5]`), and `frameloop="demand"` when idle.

### GSAP / Framer Motion (`src/components/motion/`)
- **Role Split:**
  - **Framer Motion** for React-idiomatic UI transitions, drawer/modal reveals, tab indicators, and staggered card entrances.
  - **GSAP** (with `ScrollTrigger`) reserved strictly for pinned editorial scroll narratives and synchronized camera/HUD timelines if required—avoid overlapping both libraries on the same DOM property.
- **Accessibility:** Wrap app in `<MotionConfig reducedMotion="user">` and gate GSAP timelines on `matchMedia('(prefers-reduced-motion: reduce)')`.

---

## 9. Frontend Design System Foundation

- **Aesthetic Direction:** Warm, editorial luxury concierge palette inspired by limestone sandstone, deep indigo ink, heritage brass/saffron accents, and crisp off-white parchment surfaces—zero generic SaaS gradients or clutter.
- **Typography:** High-contrast editorial serif display headings paired with a clean geometric sans-serif body and tabular numerals for budgets, distances, and times.
- **Tokenization:** Defined via Tailwind CSS v4 `@theme` inside `src/index.css` (colors, spacing, radii, elevation, typography, z-index layers).
- **Reusable Primitives (`src/components/ui/`):** Button, Input, Select, Textarea, Card, Sheet/Drawer, Modal, Skeleton, Toast, EmptyState, ErrorState, Breadcrumb, Accessible Table, ConfirmDialog.
- **Resilience:** Top-level React `ErrorBoundary`, route-level error boundaries, Firestore connection check (`testConnection()`), and typed API error translator.

---

## 10. Logging, Monitoring & Error Handling

### Structured Logging (`server/config/logger.ts`)
- JSON-structured logs compatible with Google Cloud Logging severity levels (`DEBUG`, `INFO`, `WARNING`, `ERROR`, `CRITICAL`).
- Required fields per request log: `timestamp`, `severity`, `requestId` (`X-Request-Id` header or generated UUID), `method`, `path`, `statusCode`, `latencyMs`, `uid` (hashed/opaque when present—never email/phone/tokens), `routeModule`.
- Redaction allowlist strips `authorization`, `cookie`, `apiKey`, `GEMINI_API_KEY`, `passportNumber`, `phone`, `email`.

### Monitoring & Alerting (Cloud Run / Cloud Monitoring)
- **Golden Signals:** Request rate, error rate (4xx/5xx ratio), latency p50/p95/p99, container CPU/memory saturation, cold-start latency.
- **Dependency Signals:** Gemini API latency/429/5xx counts, Maps proxy quota/429 counts, Firestore enterprise daily read/write unit utilization alerts (at 60% and 85% of free-tier cap).
- **Health Probes:**
  - `GET /api/v1/health/live` — Process up (no external calls).
  - `GET /api/v1/health/ready` — Config loaded & dependency readiness summary.

### Error Handling Standard
- Central Express error-handling middleware maps domain error classes (`ValidationError`, `UnauthorizedError`, `ForbiddenError`, `NotFoundError`, `ConflictError`, `RateLimitError`, `UpstreamApiError`) to the standard envelope defined in [`API_REFERENCE.md`](./API_REFERENCE.md).
- Stack traces and raw upstream internals are logged server-side and **never** leaked in production HTTP responses.
- Client-side Firestore calls wrap errors using the structured `OperationType` / `FirestoreErrorInfo` handler so permission denials surface contextual diagnostics during development and friendly recovery UI in production.

---

## 11. Phased Implementation Roadmap

> **Note:** Phase 1 will begin only after architecture sign-off.

| Phase | Scope | Exit Criteria |
| :--- | :--- | :--- |
| **Phase 1 — Foundation** | Split `tsconfig` (`strict: true`), ESLint + security rules plugin, Vitest, `shared/` schemas & RBAC, Express `/api/v1` skeleton + health/logging/error middleware, Tailwind v4 `@theme` design system, app shell & `ErrorBoundary`, Firebase provisioning + `firebase-blueprint.json` + hardened `firestore.rules` / `storage.rules` | Clean `tsc`, lint, rules tests passing, `/api/v1/health/*` live |
| **Phase 2 — Core Discovery & Accounts** | Google Sign-In (`signInWithPopup`), Traveller onboarding & split PII profile, Destinations explorer, Curated Experiences, Visa/Culture/Safety Guides, Editorial seed workflow (≤10 docs manual action), Admin moderation basics | Full auth/RBAC verified, WCAG AA baseline, zero unguarded routes |
| **Phase 3 — Planner, AI Concierge & Maps** | Multi-day Itinerary builder (subcollections + optimistic updates), `@vis.gl/react-google-maps` interactive circuit map + Places (New) + Routes API proxy, Server-side Gemini Interactions API concierge (SSE streaming + grounded search/maps + structured itinerary drafts) | Grounded citations verified, Maps ToS review done, cost guards active |
| **Phase 4 — Spatial 3D & Signature Polish** | Lazy-loaded R3F India circuit globe/diorama with WebGL fallback, Framer Motion / GSAP editorial choreography (reduced-motion safe), human concierge ticket escalation & Firebase Storage uploads | Core Web Vitals within budget, fallback verified in headless mode |
| **Phase 5 — Hardening & Cloud Run Launch** | OpenAPI contract tests, Playwright E2E, Red Team Firestore rules audit, load/quota checks, production `Dockerfile` & Cloud Run staging → prod rollout, alerts & runbooks | Production checklist signed off, zero critical audit findings |
