# India Visit

**India Visit** is a premium international travel concierge platform helping foreign travellers plan, understand, and experience travel across India—combining human-curated hospitality, visa and cultural orientation, grounded route planning, spatial destination previews, and server-side AI concierge assistance.

> **Status:** Pre-Phase 1 — Architecture, Audit & Technical Baseline Complete.  
> **Gate:** Implementation (Phase 1) will **not** begin until this architecture package is reviewed and approved.

---

## 1. Repository Audit Report (Current State)

A full inspection of the workspace was performed before creating this documentation suite. No application code (`src/*`), build config (`vite.config.ts`, `tsconfig.json`), or dependency manifest (`package.json`) was deleted or rewritten.

### 1.1 Existing Folder Structure

```text
/
├── .env.example          # Env var placeholders (GEMINI_API_KEY, APP_URL)
├── .gitignore            # Ignores node_modules, build, dist, coverage, .env*
├── bun.lock              # Lockfile (Bun package manager)
├── index.html            # SPA entry HTML (updated meta/title for India Visit)
├── metadata.json         # AI Studio metadata (updated name/description; server Gemini capability preserved)
├── package.json          # Vite + React 19 + Express + @google/genai starter manifest
├── tsconfig.json         # TypeScript 7.0 config (bundler resolution, noEmit)
├── vite.config.ts        # Vite 8 + React + Tailwind v4 + static asset copy plugin
└── src/
    ├── App.tsx           # Empty placeholder component
    ├── index.css         # Tailwind CSS v4 entry (@import "tailwindcss";)
    └── main.tsx          # React root mount
```

### 1.2 Installed Dependencies

| Category | Package | Version | Purpose |
| :--- | :--- | :--- | :--- |
| Runtime | `react`, `react-dom` | `^19.0.1` | UI framework (React 19) |
| Runtime | `lucide-react` | `^0.546.0` | Icon library |
| Runtime | `express` | `^4.21.2` | Planned modular-monolith HTTP server |
| Runtime | `dotenv` | `^17.2.3` | Local environment loading |
| Runtime | `@google/genai` | `^2.4.0` | Modern Gemini Interactions API SDK (server-side) |
| Runtime | `@tailwindcss/vite`, `tailwindcss` | `^4.3.3` | Tailwind CSS v4 styling pipeline |
| Runtime | `@vitejs/plugin-react` | `^6.1.1` | React Vite plugin |
| Runtime | `vite` | `^8.3.0` | Frontend bundler & dev server |
| Dev | `typescript` | `^7.0.2` | TypeScript compiler (typechecking via `tsc --noEmit`) |
| Dev | `tsx` | `^4.21.0` | TypeScript runtime for dev server (`tsx server.ts`) |
| Dev | `esbuild` | `^0.25.0` | Fast server bundling candidate for production |
| Dev | `autoprefixer` | `^10.4.21` | CSS vendor prefixing |
| Dev | `@types/express`, `@types/node`, `@types/react`, `@types/react-dom` | latest | Type definitions |

### 1.3 Existing Working Features (Preserve)

1. **Vite 8 + React 19 + Tailwind CSS v4 build pipeline** (`vite.config.ts`, `src/index.css`, `src/main.tsx`).
2. **Unbundled static asset copy plugin** (`copy-unbundled-src-assets` in `vite.config.ts`) that copies `src/assets` into `dist/src/assets` during production builds—must be preserved.
3. **Dependency pre-bundling guard** (`optimizeDeps.include` for `react`, `react-dom`, `react-dom/client`, `lucide-react`) preventing split React instances when HMR is disabled.
4. **AI Studio HMR guard** (`DISABLE_HMR` check in `vite.config.ts`) preventing flickering/CPU spikes during automated edits—must be preserved.
5. **Server-side Gemini capability flag** (`MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API` in `metadata.json`).
6. **Secret hygiene baseline** (`.gitignore` excludes `.env*` while keeping `!.env.example`).
7. **Module alias** (`@/*` → repository root in both `tsconfig.json` and `vite.config.ts`).

### 1.4 Incomplete Features & Missing Platform Layers

| Area | Current State | Required for India Visit |
| :--- | :--- | :--- |
| Backend server | No `server.ts` or `server/` directory; `express` is installed but unused | Modular monolith Express + TypeScript server with `/api/v1/*`, Vite dev middleware, and Cloud Run static serving |
| Frontend routing & layout | Empty `src/App.tsx`; no router, shell, or error boundary | Client-side router, Auth readiness gate, global `ErrorBoundary`, design system shell |
| Design system | Single `@import "tailwindcss";` line | Brand tokens (`@theme`), typography scale, accessible reusable primitives |
| Shared types & contracts | None | `shared/` package boundary for types, Zod validation, RBAC matrix, API DTOs, constants |
| Firebase ecosystem | Not provisioned or installed | Firebase Auth, Cloud Firestore (Enterprise), Firebase Storage, `firebase-blueprint.json`, `firestore.rules`, `storage.rules` |
| Gemini AI concierge | SDK installed; zero routes or services | Server-side `/api/v1/concierge/*` using `ai.interactions.create()`, grounded search/maps, privacy defaults (`store: false`) |
| Google Maps Platform | Not installed or configured | `@vis.gl/react-google-maps`, Places API (New), Routes API, server-side proxy for CORS-blocked REST APIs |
| 3D & Motion | Not installed | Three.js / React Three Fiber (React 19–compatible), GSAP / Framer Motion with reduced-motion & WebGL fallbacks |
| API documentation | None | Versioned OpenAPI 3.1 contract (`docs/openapi/openapi.yaml`) + `API_REFERENCE.md` |
| Logging & observability | None | Structured JSON logger, request ID correlation, Cloud Logging/Monitoring/Error Reporting hooks |
| Testing & linting | Only `tsc --noEmit` (`npm run lint`) | ESLint (incl. `@firebase/eslint-plugin-security-rules`), Vitest, Supertest, Playwright, Firestore Rules tests |
| Production container/start | Missing `"start"` script and `Dockerfile` | Production server build + `"start": "node dist/server.js"` (or `node server.ts`) + multi-stage `Dockerfile` |

### 1.5 Security Weaknesses Identified in Baseline

1. **No authentication or authorization layer** exists yet; no middleware verifies Firebase ID tokens or enforces RBAC.
2. **No security headers, CORS policy, or rate limiting** middleware are configured (Express not initialized).
3. **No runtime request validation** library (e.g., Zod) is installed to guard API payloads against malformed/poisoned inputs or NoSQL injection shapes.
4. **No Firestore or Storage security rules** exist yet; once Firebase is provisioned, default-deny rules must be authored and tested before any client access.
5. **No server-side AI/Maps proxy** exists yet; care must be taken to never expose `GEMINI_API_KEY` or server Maps keys in `VITE_*` variables or client bundles.
6. **No Content Security Policy (CSP)** configured yet (will need deliberate allowlists for Firebase Auth popups, Google Maps, fonts, and Cloud Run/iframe embedding without breaking AI Studio preview).

### 1.6 Architectural Problems & Technical Debt

1. **TypeScript strictness disabled:** `tsconfig.json` does not set `"strict": true`, `"noUncheckedIndexedAccess": true`, or `"exactOptionalPropertyTypes": true`, weakening type safety across a multi-role travel platform.
2. **Missing server TypeScript boundary:** Single `tsconfig.json` includes `DOM` libs and `types: ["vite/client"]`, which will leak browser globals into future `server/` code unless split (`tsconfig.client.json`, `tsconfig.server.json`, base/shared config).
3. **Package metadata mismatch:** `package.json` still reports `"name": "react-example"` and lacks a `"start"` script, `"test"` scripts, and `"dev": "tsx server.ts"` full-stack runner.
4. **Alias ambiguity:** `@/*` currently resolves to repo root (`./*`). In a modular monolith separating `src/`, `server/`, and `shared/`, distinct aliases (`@app/*`, `@server/*`, `@shared/*`) prevent accidental server-module imports into browser bundles.
5. **No ESLint / formatter configuration:** `npm run lint` only runs `tsc --noEmit`, so unused code, React hook errors, security-rule mistakes, and accidental cross-boundary imports are unchecked.
6. **Dependency compatibility watchpoint:** `react@^19.0.1` + `typescript@^7.0.2` + `vite@^8.3.0` are cutting-edge major versions; React Three Fiber, `@vis.gl/react-google-maps`, ESLint plugins, and `@firebase/*` packages must be compatibility-checked before Phase 1 installation.
7. **Lockfile alignment:** Repository uses `bun.lock` (no `package-lock.json`); dependency audits and CI installs must use matching tooling.

---

## 2. Target Technology Stack

- **Frontend:** React 19, TypeScript, Tailwind CSS v4, `@vis.gl/react-google-maps`, Three.js / React Three Fiber, GSAP / Framer Motion
- **Backend:** Node.js + Express + TypeScript (modular monolith, `/api/v1/*`)
- **Identity & Data:** Firebase Authentication (Google Sign-In default), Cloud Firestore (Enterprise Edition), Firebase Storage
- **AI & Geospatial:** Gemini API (`@google/genai` Interactions API, server-side only), Google Maps Platform (Maps JS API, Places API New, Routes API, Geocoding API via server proxy)
- **Hosting & Ops:** Google Cloud Run, Cloud Logging, Cloud Monitoring, Cloud Error Reporting, Secret Manager

---

## 3. Target Repository Layout (Modular Monolith)

Planned directory structure starting in Phase 1 (not yet created):

```text
/
├── docs/
│   └── openapi/openapi.yaml          # OpenAPI 3.1 contract
├── firebase/
│   ├── firebase-blueprint.json       # IR data model & path definitions
│   ├── firestore.rules               # Hardened Eight Pillars rules
│   ├── firestore.indexes.json        # Composite indexes
│   └── storage.rules                 # File upload & access rules
├── server/
│   ├── index.ts                      # Express entry point (+ Vite middleware in dev)
│   ├── config/                       # Env validation, logger, Firebase/Gemini clients
│   ├── middleware/                   # Auth, RBAC, Zod validator, rate limit, error handler, request ID
│   ├── modules/                      # Feature-aligned vertical slices
│   │   ├── health/
│   │   ├── users/
│   │   ├── destinations/
│   │   ├── experiences/
│   │   ├── itineraries/
│   │   ├── concierge/                # Gemini Interactions API + grounded chat
│   │   ├── guides/                   # Visa, safety, etiquette, seasonal advisories
│   │   ├── maps/                     # Server-side proxy (Geocoding, Route Matrix, Places)
│   │   ├── media/                    # Signed upload coordination & metadata
│   │   └── admin/                    # Moderation, RBAC, audit reads
│   └── repositories/                 # Data access abstraction (Firestore/Storage)
├── shared/
│   ├── schemas/                      # Zod schemas & JSON Schema constants (shared w/ rules)
│   ├── types/                        # DTOs, domain entities, API envelopes
│   ├── rbac/                         # Role enum & permission matrix
│   └── constants/                    # Version, pagination limits, regexes
├── src/
│   ├── app/                          # App shell, router, providers, ErrorBoundary
│   ├── components/                   # Reusable design-system primitives & layout
│   ├── features/                     # Feature UI modules (explore, planner, concierge, guides, maps, 3d, admin)
│   ├── services/                     # Typed HTTP API client & Firebase client SDK wrappers
│   ├── hooks/                        # Reusable React hooks
│   ├── lib/                          # Formatting, error mapping, motion/WebGL helpers
│   ├── assets/                       # Static media (copied by Vite plugin)
│   ├── index.css                     # Tailwind v4 + @theme design tokens
│   └── main.tsx                      # Entry point
├── tests/                            # Unit, API integration, Firestore rules, E2E
└── [Architecture & Ops Docs]         # See index below
```

---

## 4. Documentation Index

| Document | Contents |
| :--- | :--- |
| [`ARCHITECTURE.md`](./ARCHITECTURE.md) | Modular monolith design, C4 diagrams, layer boundaries, AI/Maps/3D/Motion design, observability, Phase 1–5 roadmap |
| [`DATABASE_SCHEMA.md`](./DATABASE_SCHEMA.md) | Cloud Firestore Enterprise collections, PII splitting, indexes, Storage layout, quota efficiency |
| [`API_REFERENCE.md`](./API_REFERENCE.md) | `/api/v1` REST conventions, error envelope, endpoint catalog, OpenAPI 3.1 blueprint |
| [`SECURITY_ARCHITECTURE.md`](./SECURITY_ARCHITECTURE.md) | Audit findings, threat model, RBAC matrix, Eight Pillars rules, secret handling, privacy/compliance |
| [`ENVIRONMENT_VARIABLES.md`](./ENVIRONMENT_VARIABLES.md) | Complete client/server env matrix, Secret Manager & AI Studio Secrets, key restrictions |
| [`TESTING.md`](./TESTING.md) | Test pyramid, Firestore Rules Dirty Dozen TDD, API/AI/Maps/3D/a11y testing, CI gates |
| [`DEPLOYMENT.md`](./DEPLOYMENT.md) | Cloud Run topology, Dockerfile blueprint, preview vs production, Firebase deploy, rollback |
| [`ASSUMPTIONS_AND_RISKS.md`](./ASSUMPTIONS_AND_RISKS.md) | Key assumptions, risk register, mitigations, pre-Phase 1 decisions needed |

---

## 5. Next Step Gate

No Phase 1 implementation work has been started. Upon approval of this architecture package (and resolution of the open decisions in [`ASSUMPTIONS_AND_RISKS.md`](./ASSUMPTIONS_AND_RISKS.md)), Phase 1 will begin with:
1. Tooling hardening (`tsconfig` split with `strict: true`, ESLint, Vitest, alias separation).
2. Firebase provisioning & `firebase-blueprint.json` + hardened `firestore.rules` / `storage.rules`.
3. `shared/` contract layer and Express modular monolith skeleton (`server/index.ts` + `/api/v1/health`).
4. Design system tokens and accessible app shell in `src/`.
