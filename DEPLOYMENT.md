# Deployment & Operations Guide — India Visit

This document covers build topology, AI Studio preview vs. Google Cloud Run production deployment, containerization, Firebase rules/index rollout, staging-to-production promotion, rollback procedures, and observability.

---

## 1. Environment Topology

| Environment | Hosting | Purpose | Data / Secrets |
| :--- | :--- | :--- | :--- |
| **Local Dev** | Workstation (`tsx server/index.ts`, port `3000`) | Active engineering & emulator testing | `.env.local` + Firebase Emulators |
| **AI Studio Preview** | Managed Cloud Run preview container (port `3000`, HMR disabled) | Interactive development preview inside Build mode | AI Studio Secrets + provisioned Starter Tier project |
| **Staging** | Google Cloud Run (`india-visit-staging`) | Pre-release QA, live Gemini/Maps smoke tests, E2E | Dedicated staging Firebase/GCP project + Secret Manager |
| **Production** | Google Cloud Run (`india-visit-prod`) | Live international traffic | User-owned GCP project (billing + IAM) + Secret Manager + CDN/Armor |

---

## 2. Build & Runtime Scripts Transition

### Current `package.json` Scripts
- `"dev": "vite --port=3000 --host=0.0.0.0"` (frontend-only)
- `"build": "vite build"` (frontend-only)
- `"lint": "tsc --noEmit"`
- Missing `"start"` script.

### Target Full-Stack Scripts (Phase 1+)
```json
{
  "dev": "tsx server/index.ts",
  "build": "vite build && esbuild server/index.ts --bundle --platform=node --format=esm --packages=external --outfile=dist/server.js",
  "start": "node dist/server.js",
  "clean": "rm -rf dist server.js",
  "lint": "tsc --noEmit"
}
```
*Preserves the existing `copy-unbundled-src-assets` Vite plugin so `/src/assets/...` URLs continue resolving in `dist/`.*

---

## 3. Production Container (`Dockerfile` Blueprint — Phase 5)

```dockerfile
# Stage 1: Build frontend SPA + Node server bundle
FROM node:22-slim AS builder
WORKDIR /app

COPY package.json bun.lock ./
RUN corepack enable || true
RUN npm install --no-audit --no-fund

COPY . .
ARG VITE_GOOGLE_MAPS_API_KEY
ARG VITE_GOOGLE_MAPS_MAP_ID
ARG VITE_FEATURE_3D_ENABLED=true
RUN npm run build

# Stage 2: Minimal production runtime
FROM node:22-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000

COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/firebase/firebase-blueprint.json ./firebase/firebase-blueprint.json
COPY --from=builder /app/docs/openapi ./docs/openapi

USER node
EXPOSE 3000
CMD ["node", "dist/server.js"]
```

*Note: Only `VITE_*` public build-time values are passed as build args. `GEMINI_API_KEY` and `GOOGLE_MAPS_SERVER_API_KEY` are **never** baked into image layers—they are injected solely at runtime from Secret Manager.*

---

## 4. Google Cloud Run Configuration Baseline

| Setting | Staging | Production | Rationale |
| :--- | :--- | :--- | :--- |
| Region | `asia-south1` (Mumbai) or multi-region edge | `asia-south1` (or `asia-south1` + CDN) | Low latency for India & APAC/EU/UK concierge flows |
| Port | `3000` (reads `$PORT`) | `3000` (reads `$PORT`) | Matches runtime convention |
| Min / Max Instances | `0` / `3` | `1` / `20` (tune by load) | Avoid cold starts in prod; control runaway spend |
| Concurrency | `80` | `80` | Efficient Node.js async I/O (tune lower for heavy SSE) |
| Request Timeout | `120s` | `120s` | Supports streaming Gemini SSE responses |
| CPU / Memory | `1 vCPU` / `512 MiB` | `1 vCPU` / `1 GiB` | Safe headroom for Express + `@google/genai` |
| Service Account | Dedicated `iv-staging-sa` | Dedicated `iv-prod-sa` | Least-privilege IAM (no default compute SA) |
| Secrets | Secret Manager references | Secret Manager references | Versioned rotation without rebuilds |
| Startup Probe | `GET /api/v1/health/live` | `GET /api/v1/health/live` | Fast boot confirmation |
| Liveness Probe | `GET /api/v1/health/ready` | `GET /api/v1/health/ready` | Detects broken runtime state |

### Optional Production Perimeter
- **Cloud Load Balancing + Cloud Armor:** WAF rules, DDoS protection, custom domain TLS, geo/rate-limiting ahead of Cloud Run.
- **Firebase Hosting Rewrite (optional):** Serve immutable hashed frontend bundles at global edge CDN while rewriting `/api/v1/**` to Cloud Run.

---

## 5. Firebase Deployment Sequence

Deploy Firebase artifacts **before** releasing app code that depends on new schemas or rules:

1. Lint rules locally: `npm run lint:rules` (must be zero errors).
2. Run rules test suite: `npm run test:rules` (Dirty Dozen + core flows pass).
3. In AI Studio Build preview: deploy Firestore rules via platform rules deployment flow.
4. In Staging / Production GCP projects (Firebase CLI):
   ```bash
   firebase use <staging|prod>
   firebase deploy --only firestore:rules,firestore:indexes,storage
   ```
5. Verify index build status in Firebase Console before enabling dependent queries in production traffic.

---

## 6. Release & Promotion Checklist

1. CI passes on `main` (typecheck, lint, OpenAPI lint, unit/integration, rules tests, build, dependency audit).
2. Deploy to **Staging**; run automated E2E + manual smoke test covering:
   - Google Sign-In (`signInWithPopup`)
   - Traveller profile PII split access
   - Itinerary creation & subcollection write
   - Live Gemini streaming concierge + citations
   - Google Maps autocomplete, markers, and server-proxied route matrix
   - No-WebGL fallback rendering
3. Review Cloud Run logs (zero 5xx spikes, zero leaked secrets/PII).
4. Promote immutable container digest (by SHA, never mutable `:latest`) to **Production** with gradual traffic splitting (e.g., `10%` → `50%` → `100%`).

---

## 7. Rollback Runbook

1. **Application Rollback (< 2 min):** Shift 100% Cloud Run traffic back to the previous healthy revision (`gcloud run services update-traffic india-visit-prod --to-revisions=<PREV_REV>=100`).
2. **Database Compatibility:** Use **expand-and-contract** schema migrations—never delete or rename live Firestore fields in the same release that switches app reads.
3. **Security Rules Rollback:** Keep previous verified `firestore.rules` / `storage.rules` in Git tags and redeploy immediately if a rules regression blocks valid traffic (never deploy wide-open rules as a workaround).
4. **Incident Escalation:** Disable AI or 3D subsystems independently via feature flags (`FEATURE_3D_ENABLED=false`) or Secret Manager key rotation without rolling back the entire platform.

---

## 8. Observability & Alerting Setup

- **Cloud Logging:** Auto-ingests structured JSON stdout logs from `server/config/logger.ts`.
- **Error Reporting:** Automatically groups uncaught/5xx JSON error entries.
- **Alert Policies (Production):**
  - 5xx error ratio `> 1%` over 5 minutes → Page on-call.
  - p95 latency `> 2.5s` (excluding `/concierge/chat` SSE stream duration) → Warning.
  - Gemini or Maps proxy `429` spike `> 20/min` → Warning (quota/abuse alert).
  - Billing budget alerts at `50%`, `80%`, and `100%` monthly budget (GCP Billing Budgets + Firestore free-tier daily unit monitoring).
- **Uptime Check:** Synthetic HTTP probe hitting `/api/v1/health/live` every 1 minute from multiple international regions.
