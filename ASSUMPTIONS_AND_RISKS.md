# Assumptions, Risks & Open Decisions — India Visit

This register documents foundational architectural assumptions, identified technical/business/compliance risks, mitigations, and decisions requiring stakeholder confirmation **before Phase 1 implementation begins**.

---

## 1. Key Assumptions

| ID | Assumption | Impact if Invalid |
| :--- | :--- | :--- |
| A1 | Initial launch targets international English-speaking travellers with BCP-47 localization hooks (`preferredLanguage`, `Accept-Language`) for future multilingual rollout. | Full i18n framework & translated editorial workflow must move earlier into Phase 2. |
| A2 | MVP operates as a **curated concierge & trip planning** platform (inquiry/booking-request workflow), **not** an automated payment/OTA checkout engine (no card processing in Phase 1–3). | Adding live payments introduces PCI-DSS scope, Stripe/Razorpay webhooks, refunds, and tax compliance. |
| A3 | AI Studio preview uses a **Google-hosted Starter Tier** Firebase project (Firestore Enterprise Edition, Google Sign-In default). Production will run on a **user-owned GCP project** with Cloud Billing and IAM. | Server-side Admin SDK Firestore writes and Auth management must wait for GCP project ownership/upgrade. |
| A4 | Users authenticate with **Google Sign-In (`signInWithPopup`)** by default unless email/password or SSO is explicitly enabled in Firebase Console. | Additional sign-in UX, password reset, and console setup are needed if email/password is required. |
| A5 | Exact travel facts (places, hours, ratings, routes) come from **Google Maps Platform** and **Gemini Grounding**—never invented statically. | Budget planning must account for Maps & Search grounding SKU charges in production. |
| A6 | Human concierge team size is small initially; concierge workflows run inside an internal role-gated admin view rather than an external CRM integration. | If Zendesk/HubSpot/WhatsApp integration is required at launch, add an adapter module and webhooks. |
| A7 | Legal compliance covers international visitors (GDPR/UK GDPR) and Indian data law (DPDP Act 2023), requiring explicit privacy notice, consent timestamp, and data deletion capability. | Dedicated legal counsel review is required prior to public production launch. |

---

## 2. Risk Register

| ID | Risk | Likelihood | Impact | Severity | Mitigation Strategy | Owner |
| :--- | :--- | :---: | :---: | :---: | :--- | :--- |
| R1 | **Cutting-edge stack incompatibility** (`react@19`, `typescript@7`, `vite@8` with `@react-three/fiber`, `@vis.gl/react-google-maps`, ESLint plugins) | High | Medium | **High** | Verify peer dependencies in Phase 1 before installing; pin compatible versions (e.g., R3F v9+, `@vis.gl/react-google-maps` latest) or isolate 3D package updates. | Tech Lead |
| R2 | **Starter Tier Admin SDK IAM blocker** (attempts to run `firebase-admin` Firestore writes fail with `PERMISSION_DENIED`) | High | High | **High** | Enforce Client SDK + hardened `firestore.rules` default path behind repository abstractions; only enable IAM-backed Admin SDK routes after upgrading to user-owned GCP project. | Tech Lead |
| R3 | **Denial-of-Wallet / Runaway API spend** (Gemini paid models, Maps Places/Routes, Firestore Enterprise read/write units) | Medium | High | **High** | Per-user/IP rate limits, daily AI/Maps caps, `limit(20)` queries, Places `AutocompleteSessionToken` + field masks, GCP billing budgets & alerts at 50%/80%/100%, `store: false` default. | Tech Lead / Ops |
| R4 | **Google Maps Platform ToS violation** (caching Place reviews/ratings/photos in Firestore or missing attribution/EEA compliance) | Medium | High | **High** | Store only `googlePlaceId` and user notes in Firestore; render live details via official SDK; enforce `internalUsageAttributionIds` and fetch ToS compliance review during Phase 3. | Architect / Legal |
| R5 | **AI hallucination of visa, safety, or travel advisories** causing traveller harm or legal exposure | Medium | Critical | **Critical** | Ground live advice via `google_search` / `google_maps`; display source citations + "verify with official embassy/government portals" disclaimers; pair critical visa/safety rules with editor-verified `/guides` and `/advisories`. | Product / AI Lead |
| R6 | **Firestore security rule regression or PII leak** | Low–Med | Critical | **Critical** | Split PII collections, default-deny safety net, Eight Pillars workflow, `@firebase/eslint-plugin-security-rules`, Dirty Dozen emulator test suite mandatory before every deploy. | Security / Tech Lead |
| R7 | **3D WebGL performance / crash on mobile or headless browsers** | High | Medium | **Medium** | Lazy-load R3F bundle, cap DPR, detect WebGL2 availability before mounting, render static 2D circuit fallback seamlessly, honor `prefers-reduced-motion`. | Frontend Lead |
| R8 | **CORS / Legacy API failures with Google Maps** (using deprecated `Marker`, `DirectionsService`, `Geocoder`, or direct browser REST calls) | Medium | Medium | **Medium** | Enforce `@vis.gl/react-google-maps`, `AdvancedMarkerElement` (+ `mapId`), `PlaceAutocompleteElement`, `Route.computeRoutes()`, and server-side proxy for REST APIs. | Frontend Lead |
| R9 | **Prompt injection / data exfiltration in AI concierge** | Medium | High | **High** | Strict server-side `system_instruction`, never let LLM mutate DB/roles directly, strip PII from prompts, verify `previous_interaction_id` ownership server-side, Zod-validate structured outputs. | Security / AI Lead |
| R10 | **Cross-boundary bundling leak** (importing server modules or secrets into Vite client bundle) | Low | Critical | **Critical** | Split `tsconfig.client.json` / `tsconfig.server.json`, distinct path aliases, ESLint `import/no-restricted-paths`, CI grep check ensuring no private env var names appear in `dist/assets/`. | Tech Lead |
| R11 | **TypeScript `strict: false` baseline debt** hiding null/undefined runtime bugs | High | Medium | **Medium** | Enable `strict: true` and `noUncheckedIndexedAccess: true` in Phase 1 while the codebase is still empty. | Tech Lead |
| R12 | **Single-region cold starts / SSE connection limits on Cloud Run** | Low–Med | Medium | **Medium** | Production `min-instances: 1`, `timeout: 120s`, tune concurrency under SSE load test in Phase 5, consider Firebase Hosting CDN for static assets. | Ops / Backend Lead |
| R13 | **Privacy / Regulatory noncompliance** (GDPR, India DPDP Act 2023) | Medium | High | **High** | Consent tracking, data export/deletion workflow, explicit minimization (no passport numbers/cards in MVP), Grievance Officer notice before public launch. | Product / Legal |
| R14 | **Lockfile tooling drift** (`bun.lock` present in starter while CI/Dockerfile often default to `npm`) | Medium | Low | **Low** | Standardize on either `bun` or `npm` consistently in Phase 1 CI/Dockerfile (avoid mixed lockfiles). | Tech Lead |

---

## 3. Open Decisions Required Before Phase 1 Sign-Off

Please confirm preferences on the following items to unlock Phase 1 implementation:

1. **Firebase Project Ownership:** Will we start on the AI Studio Starter Tier project (Google-hosted, client SDK + hardened rules) or connect an existing user-owned Firebase/GCP project ID?
2. **Authentication Providers:** Is Google Sign-In (`signInWithPopup`) sufficient for Phase 1–2, or do you also want email/password login (which requires manual enablement in Firebase Console)?
3. **Paid Gemini Model Budget:** Should Phase 3 itinerary synthesis use paid-tier **`gemini-4-neon`** (requires billing-enabled API key selection) or start on **`gemini-helium`** across all text flows until launch?
4. **3D Showcase Scope:** Confirm whether the Phase 4 Three.js / R3F feature should be an **interactive 3D India route globe / stylized terrain map** (recommended, lightweight) rather than heavy photorealistic monument meshes.
5. **Initial Admin Email:** Confirm the verified email address to bootstrap as the initial `admin` in Firestore rules (defaulting to the workspace owner email if approved).
6. **Package Manager Standard:** Keep `bun` (matching existing `bun.lock`) or standardize on `npm` for local CI and Docker builds?
7. **Target Cloud Run Region:** Confirm primary region (recommended: `asia-south1` Mumbai for India travel ecosystem proximity, or multi-region CDN if predominantly US/EU traffic).

---

## 4. Document Revision History

| Date | Version | Author | Notes |
| :--- | :--- | :--- | :--- |
| 2026-12-30 | `1.0.0` | Lead Software Architect | Initial pre-Phase 1 repository audit & full architecture documentation suite |
