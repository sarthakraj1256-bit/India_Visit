# India Visit — Traveller Portal QA Report

**Audit Date:** 2026-12-30  
**Scope:** End-to-end functional, state-machine, error-handling, accessibility, and responsive QA review of the existing authenticated Traveller Portal  
**Design Preservation:** Existing burgundy, cream, terracotta, and antique-gold editorial system preserved unchanged; no redesign or new features added  
**Final Verdict:** **NO-GO** (pending live emulator execution on JDK 17/21 and production browser E2E testing on physical Android devices)

---

## Summary of Results

| Area | Status | Notes |
| --- | --- | --- |
| Build (`vite build`) | Passed | Clean production bundle |
| TypeScript (`tsc --noEmit`) | Passed | 0 errors |
| Dependency Audit (`bun audit`) | Passed | 0 vulnerabilities across 517 packages |
| Offline Vitest Suite | Passed (82/82 run) | 25 live emulator tests skipped (`JAVA_MISSING`) |
| Mirror File Parity | Passed | All 3 pairs byte-for-byte identical |
| Live Firestore Emulator (14 tests) | Not Executed | Blocked by missing Java runtime |
| Live Storage Emulator (11 tests) | Not Executed | Blocked by missing Java runtime |
| Real Android Device E2E | Not Executed | Static layout & viewport math audited; manual device verification pending |

---

## Confirmed QA & Usability Defects Found & Fixed

### Q-01 — State Update Executed Directly During Render in Trips Section
- **Severity:** Medium
- **Status:** Fixed & Verified
- **Affected File & Function:** `src/components/portal/TripsAndItinerariesSection.tsx` — `TripsAndItinerariesSection`
- **Reproduction Steps:** Click "Create Trip" from Overview to mount `TripsAndItinerariesSection` with `openCreateInitially={true}`.
- **Actual Behavior:** Called `setCreateOpen(true)` and `onConsumeOpenCreate?.()` synchronously inside the component render body, triggering React side-effect-in-render warnings and potential state loop edge cases under Strict Mode.
- **Expected Behavior:** Synchronize prop-to-state transition inside `useEffect`.
- **Root Cause:** Side effect placed directly in render path.
- **Fix Applied:** Moved `setCreateOpen(true)` and `onConsumeOpenCreate?.()` into `useEffect([openCreateInitially, onConsumeOpenCreate])`.
- **Verification Evidence:** `compile_applet` and `tsc --noEmit` succeeded.

### Q-02 — Missing `aria-current="page"` on Active Portal Navigation Controls
- **Severity:** Low
- **Status:** Fixed & Verified
- **Affected File & Function:** `src/components/portal/TravellerPortal.tsx`
- **Reproduction Steps:** Inspect active navigation buttons in desktop sidebar, mobile quick tabs, and mobile bottom bar with a screen reader or accessibility inspector.
- **Actual Behavior:** Active tab styling changed visually only; no programmatic `aria-current` state exposed.
- **Expected Behavior:** Active section button sets `aria-current="page"`.
- **Root Cause:** Attribute omitted during initial implementation.
- **Fix Applied:** Added `aria-current={active ? 'page' : undefined}` across desktop sidebar, mobile quick bar, and mobile bottom tab bar.
- **Verification Evidence:** `compile_applet` and `tsc --noEmit` succeeded.

### Q-03 — Duplicate Day Numbers & Item IDs Accepted in Itinerary Drafts
- **Severity:** Medium
- **Status:** Fixed & Verified
- **Affected File & Function:** `shared/schemas/index.ts` — `createItinerarySchema`, `updateItinerarySchema`
- **Reproduction Steps:** Submit an itinerary containing duplicate `dayNumber` or duplicate `item.id`.
- **Actual Behavior:** Accepted silently, risking React key collisions and confusing day schedules.
- **Expected Behavior:** Reject duplicate entries with a clear validation error.
- **Root Cause:** Missing uniqueness validation refinement.
- **Fix Applied:** Added `validateItineraryDaysUniqueness`.
- **Verification Evidence:** Verified in `tests/security/travellerPortal.audit.test.ts`.

### Q-04 — Silent Truncation of First Message in Support Thread
- **Severity:** Medium
- **Status:** Fixed & Verified
- **Affected File & Function:** `server/modules/support/router.ts` — `POST /api/v1/support/tickets/:id/messages`
- **Reproduction Steps:** Append a 51st message to a ticket thread.
- **Actual Behavior:** Original opening message (`messages[0]`) was silently discarded via `.slice(-49)`.
- **Expected Behavior:** Reject with `409 TICKET_MESSAGE_LIMIT_REACHED` while preserving message history intact.
- **Root Cause:** Sliding window array slice instead of explicit limit rejection.
- **Fix Applied:** Replaced `.slice(-49)` with an explicit `409` guard and aligned client SDK `replyPortalTicket` inside `runTransaction`.
- **Verification Evidence:** Verified in `tests/security/travellerPortal.audit.test.ts`.

---

## Responsive & Android Viewport Audit (Static Inspection)

| Viewport | Sticky Top + Bottom Bar | Share of Height | Horizontal Overflow Risk | Touch Targets |
| --- | --- | --- | --- | --- |
| `360×800` | `52px + 56px = 108px` | `13.5%` (<= 15%) | Quick bar scrolls horizontally cleanly | Sidebar/bottom/header icons `>= 44px`; quick tabs `38px` (note: bump to `44px` in future polish) |
| `390×844` | `52px + 56px = 108px` | `12.8%` | Low | Same as above |
| `412×915` | `52px + 56px = 108px` | `11.8%` | Low | Same as above |
| `1440×900` | Sticky sidebar (`260px`) | N/A | Bounded `max-w-[1160px]` main area | Desktop standard (`42px+`) |

### Additional Usability Observations (Non-Blocking)
- `pb-24` clearance on mobile main content prevents fixed bottom navigation overlap at scroll bottom.
- No fake confirmed bookings or mock provider confirmations are displayed anywhere in the portal.
- Passport fields collect ISO-3166 alpha-2 **issuing country code only** — never passport numbers.
- Reduced-motion preference and live physical Android keyboard-overlap testing should be performed during pre-launch device QA.

---

## Final Verdict

**NO-GO** — Code-level QA checks and offline tests are clean, but release cannot be signed off until live Firestore/Storage emulator tests pass on JDK 17/21 and a real-device Android QA sweep confirms keyboard/modal ergonomics and auth flows.
