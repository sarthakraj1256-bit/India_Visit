# Environment Variables & Secrets — India Visit

This document defines the environment-specific configuration matrix, strict client vs. server variable boundaries, secret storage policies, and API key restrictions for **India Visit**.

> **Zero-Secret Rule:** Never commit `.env`, `.env.local`, service account JSON keys, or real API keys to git. Only placeholders belong in `.env.example` (already protected by `.gitignore`).  
> **No UI for API Keys:** The application must never render input fields or prompts asking end users to paste API keys.

---

## 1. Current `.env.example` State

Currently present in the repository root:

```env
GEMINI_API_KEY="MY_GEMINI_API_KEY"
APP_URL="MY_APP_URL"
```

---

## 2. Variable Classification Matrix

### 2.1 Server-Only Variables (NEVER prefix with `VITE_`)

| Variable | Required | Default / Example | Secret Store | Purpose |
| :--- | :---: | :--- | :--- | :--- |
| `NODE_ENV` | Yes | `development` \| `staging` \| `production` | Runtime config | Controls logging verbosity, error detail hiding, static serving vs Vite middleware |
| `PORT` | Yes | `3000` | Cloud Run runtime | HTTP listen port (AI Studio preview requires `3000`) |
| `APP_URL` | Yes | `https://...` | AI Studio / Cloud Run | Canonical origin used for self-links, CORS baseline, and OpenAPI metadata |
| `ALLOWED_ORIGINS` | Prod | Comma-separated origins | Cloud Run config | Explicit CORS allowlist (never `*` on authenticated routes) |
| `GEMINI_API_KEY` | Yes | Secret | AI Studio Secrets / Secret Manager | Server-side `@google/genai` Interactions API authentication |
| `GEMINI_MODEL_CHAT` | No | `gemini-helium` | Runtime config | Default concierge chat model alias (never deprecated models) |
| `GEMINI_MODEL_PLANNER` | No | `gemini-4-neon` | Runtime config | Complex multi-day itinerary synthesis model *(paid key required)* |
| `GOOGLE_MAPS_SERVER_API_KEY` | Phase 3 | Secret | AI Studio Secrets / Secret Manager | Server-only Maps REST proxy key (Geocoding, Routes `computeRouteMatrix`, Places New) |
| `FIREBASE_PROJECT_ID` | Phase 1 | `india-visit-prod` | Runtime config / `firebase-applet-config.json` | Used by `firebase-admin/auth` `verifyIdToken()` |
| `FIREBASE_DATABASE_ID` | Phase 1 | Named Enterprise DB ID | Runtime config / `firebase-applet-config.json` | Explicit Firestore Enterprise database ID (never assume `(default)`) |
| `LOG_LEVEL` | No | `debug` (dev) / `info` (prod) | Runtime config | Structured JSON logger threshold |
| `RATE_LIMIT_WINDOW_MS` | No | `60000` | Runtime config | Sliding window for Express rate limiter |
| `FEATURE_3D_ENABLED` | No | `true` | Runtime config | Global kill-switch for Three.js/R3F spatial module |
| `ADMIN_BOOTSTRAP_EMAIL` | Optional | Verified email | Secret/Runtime config | Initial admin verification reference (paired with `email_verified == true`) |

> **Never Store Service Account Private Keys:** On Cloud Run (user-owned GCP project), `firebase-admin` uses **Application Default Credentials (ADC)** attached to the Cloud Run service account.

### 2.2 Client-Public Variables (`VITE_` prefix — embedded in browser bundle)

> Anything prefixed with `VITE_` is **publicly readable** by anyone loading the website. Only put intentionally public, restricted identifiers here.

| Variable | Required | Purpose | Mandatory Restriction |
| :--- | :---: | :--- | :--- |
| `VITE_API_BASE_URL` | No | Defaults to `""` (same-origin `/api/v1`) | None needed (relative path recommended) |
| `VITE_APP_ENV` | No | `development` \| `staging` \| `production` | Non-secret environment badge/behavior toggle |
| `VITE_GOOGLE_MAPS_API_KEY` | Phase 3 | `@vis.gl/react-google-maps` JS SDK loader | HTTP referrer allowlist + Maps JS / Places (New) / Routes APIs only |
| `VITE_GOOGLE_MAPS_MAP_ID` | Phase 3 | Cloud-styled Map ID (required for `AdvancedMarkerElement`) | Non-secret identifier (`DEMO_MAP_ID` only in local prototyping) |
| `VITE_FEATURE_3D_ENABLED` | No | Client toggle matching server config | Non-secret boolean string |

*Firebase web client config (`apiKey`, `authDomain`, `projectId`, `storageBucket`, `appId`, `firestoreDatabaseId`) is loaded from generated `firebase-applet-config.json` once Firebase is provisioned—not duplicated manually into ad-hoc source files.*

---

## 3. Environment Matrix

| Setting | Local Dev | AI Studio Preview (`dev`) | Staging (Cloud Run) | Production (Cloud Run) |
| :--- | :--- | :--- | :--- | :--- |
| `NODE_ENV` | `development` | `development` | `production` | `production` |
| `LOG_LEVEL` | `debug` | `info` | `info` | `info` |
| Secret source | `.env.local` (untracked) | AI Studio **Settings → Secrets** | Secret Manager (`staging-*`) | Secret Manager (`prod-*`) |
| Firebase project | Local Emulator / Dev project | Provisioned AI Studio project | Dedicated staging project | Dedicated prod project (user-owned GCP) |
| Maps key restrictions | `localhost:3000/*` | Preview Cloud Run origin | Staging domain only | Production custom domain only |
| Gemini key tier | Dev/free or paid test key | Attached via Secrets panel | Billing-enabled staging key | Billing-enabled prod key + budget alerts |
| CORS allowlist | `http://localhost:3000` | `APP_URL` | Staging origin(s) | Production origin(s) |
| OpenAPI JSON route | Enabled | Enabled | Enabled | Optional / staff-only |

---

## 4. Target `.env.example` (To Update in Phase 1)

```env
# Runtime
NODE_ENV=development
PORT=3000
APP_URL=
ALLOWED_ORIGINS=
LOG_LEVEL=debug

# Server-Only AI (Gemini API)
GEMINI_API_KEY=
GEMINI_MODEL_CHAT=gemini-helium
GEMINI_MODEL_PLANNER=gemini-4-neon

# Server-Only Google Maps REST Proxy
GOOGLE_MAPS_SERVER_API_KEY=

# Client-Public Google Maps JS SDK (Restrict by HTTP Referrer + APIs!)
VITE_GOOGLE_MAPS_API_KEY=
VITE_GOOGLE_MAPS_MAP_ID=

# Feature Flags
VITE_FEATURE_3D_ENABLED=true
```

---

## 5. Mandatory Startup Validation (Phase 1)

`server/config/env.ts` will parse `process.env` using a strict **Zod schema** at server boot:
- Fail fast with a clear, non-secret error message listing missing/invalid required variable **names** (never values).
- Never allow boot in `production` with wildcard `ALLOWED_ORIGINS=*`.
- Gracefully mark optional Phase 3 integrations (e.g., Maps proxy) as `unconfigured` in `/api/v1/health/ready` while running Phase 1–2 locally, returning HTTP `503` on those specific endpoints rather than mocking data.
