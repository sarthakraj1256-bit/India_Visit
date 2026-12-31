# Security Summary

We completed a full quality, regression, and security review of the India Visit Traveller Information Centre and its Admin CMS (Phases 3.1 through 3.7) along with earlier traveller portal features. No critical or high-severity security flaws were found, and the dependency check reported zero known vulnerabilities across 542 installed packages.

Three targeted improvements were applied during this audit:
1. **Bounded traveller portal queries** — Five client-side database reads in the Traveller Portal (trips, itineraries, bookings, support tickets, and notifications) now request at most 50 records each, matching the server API and preventing oversized reads as account history grows.
2. **Smaller, faster initial page load with isolated admin code** — The Traveller Portal, Trip Planner, Shared Itinerary view, Information Centre, and entire Admin CMS now load only when a visitor opens those sections. This cut the initial public script bundle from 2,695 kB (702 kB compressed) down to 504 kB (145 kB compressed) — an 81% reduction — and keeps admin interface code out of the public landing page. Separate vendor bundles were also created for Firebase and PDF export without hiding build size advisories.
3. **Stronger scheduler secret verification** — The external maintenance trigger now hashes both the configured secret and the incoming header to fixed-length digests before performing a constant-time comparison, eliminating any timing clue about the secret's length. It continues to stay disabled (returning 503) when unconfigured.

## PoC Verification

Each security control and remediation was checked with automated tests executed locally (`npm run test:security`, **20/20 test files, 191/191 tests passed**), TypeScript checks (`tsc --noEmit`, 0 errors), and a full production build (`npm run build`):

- **Disabled accounts, expired tokens, and role boundaries:** Automated requests verified that missing, expired, disabled, deactivated, and standard traveller accounts are denied access to Admin CMS endpoints. Read-only admins can view but cannot create or edit articles, sources, or roles. Content editors cannot approve, publish, or change roles. Content reviewers cannot manage roles and are blocked with a 403 error and an audit record if they attempt to approve their own article using a complete review checklist.
- **Scheduler trigger fail-closed protection:** Calling the scheduler endpoint with no configured secret or a short secret returns `503`. With a valid secret configured in tests, empty, incorrect, shortened, and extended headers all return `401` without echoing the secret, while the valid header returns `200`.
- **Outbound URL safety checks:** Automated tests confirmed the link checker rejects cloud metadata addresses, loopback and private IPv4/IPv6 ranges, IPv4-mapped IPv6 and NAT64 forms, non-HTTPS schemes, embedded credentials, non-443 ports, and HTTPS-to-HTTP redirect downgrades.
- **Query bounds & code splitting:** Automated checks confirmed all five client-side Traveller Portal queries apply `limit(50)`, all five secondary routes use lazy loading with accessible loading fallbacks, secret comparison uses SHA-256 digests, and build size warnings remain enabled.
- **Environment limits noted honestly:** Live Firestore and Storage Emulator rule tests could not be run in this container because Java (JDK 17/21) is not installed. Automated background scheduling is also not active in the preview environment because no scheduler secret is configured. No deployments were performed.
