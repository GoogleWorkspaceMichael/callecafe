# Pure QR Store Kiosk & First-Punch GPS Warm-Up Plan

This upgrade removes the numeric PIN keypad from the Store Kiosk to make branch attendance purely QR-driven with a gated Manager Override fallback, and eliminates the first-punch indoor GPS timeout by silently pre-warming device location as soon as Kiosk or Personal Portal opens.

---

## User Review & Critical Decisions

> [!IMPORTANT]
> All core workflow decisions below were confirmed during clarification. Please review and click **Proceed** to apply these changes.

- **Confirmed Decision 1 — Pure QR Kiosk + Manager Override Lookup**: Remove the 0–9 PIN keypad completely from the Store Kiosk. Regular staff punch exclusively by scanning their signed Company ID QR (or scanning the Kiosk's 20-minute rotating Branch QR from their Personal Portal). If an employee forgets their ID, an authorized Manager, Floor Manager, Supervisor, HR, or Admin can unlock a searchable Staff Lookup override.
- **Confirmed Decision 2 — Post-Scan Employee Action Card**: Scanning an employee's Company ID QR (or selecting them via Manager Override) displays their verified full name, role, and today's shift status along with explicit **Time In**, **On Break**, **Break In**, and **Time Out** buttons rather than guessing the action automatically.
- **Confirmed Decision 3 — Pre-Warmed GPS + Longer Cold-Start Timeout**: Keep GPS geofence enforcement on Time In and Time Out, but start warming up device location silently when the Store Kiosk or Personal Portal loads, expand the warm-fix cache, and lengthen the indoor cold-start timeout so the very first punch succeeds without telling staff to move near a window.

---

## 1. Overview & Core Concept

- **What It Does**:
  1. Replaces the PIN keypad on the Store Kiosk with a dedicated QR-first verification terminal paired with the live 20-minute Rotating Branch QR and a Manager-authorized forgotten-ID lookup modal.
  2. Adds automatic background GPS pre-warming and smarter cold-start timeout handling across both the Store Kiosk and Personal Portal so location verification is ready instantaneously on the first punch.
- **Target Audience / Persona**:
  - **Store Staff**: Scan their Company ID QR badge at the Kiosk (or scan the Kiosk's rotating Branch QR from their own phone) and tap their punch button with zero manual PIN typing.
  - **Store Managers / OIC / HR**: Assist employees who forgot their printed or digital ID card through a verified, auditable Manager Override lookup without re-enabling open PIN guessing.
- **Key Value**: Eliminates buddy-punching via shared numeric IDs, speeds up shift handovers at the counter, and removes the frustrating first-attempt GPS timeout error indoors.

---

## 2. User Experience & Visual Design

### Key User Flows

1. **Standard Store Kiosk QR Punch**:
   - Employee opens the Kiosk screen (GPS is already warming up silently in the background).
   - Employee taps **Scan Company ID QR** on the Kiosk terminal and holds up the back of their printed or phone Company ID Card.
   - Kiosk validates the signed QR token and transitions the terminal panel to the **Verified Employee Action Card**, showing their full name, role, today's scheduled shift, current punch times, and four clearly labeled action buttons (**Time In**, **On Break**, **Break In**, **Time Out**) plus a **Done / Scan Next** reset action.
   - Tapping **Time In** or **Time Out** triggers the early-logout check (if 15+ minutes early) and selfie capture; GPS pulls directly from the pre-warmed fix and saves asynchronously with the non-blocking status toast. **On Break** and **Break In** save immediately with no GPS or selfie.
   - After a successful punch, the Employee Action Card clears automatically so the next employee can scan right away.

2. **Manager Override Lookup (Forgotten ID Fallback)**:
   - A quiet secondary action (**Manager Override · Forgot ID?**) sits below the primary QR scan area.
   - Step 1 (**Manager Authorization**): If the logged-in Kiosk session already belongs to an authorized Manager/HR/Admin role, they can confirm override authorization in one click—or any on-duty Manager/HR/Admin can scan their own Company ID QR to unlock the lookup for a single punch.
   - Step 2 (**Employee Search**): Manager searches active staff by name or ID (defaulting to the current branch first), selects the employee, and loads them into the exact same Verified Employee Action Card. The employee still completes the required verification selfie on Time In / Time Out, and the punch audit trail records that Manager Override was used.

3. **Background GPS Warm-Up (Kiosk & Personal Portal)**:
   - Upon opening either the Store Kiosk or Personal Portal, device location starts warming quietly in the background without popping any intrusive dialogs or fake telemetry tickers.
   - If the device has already obtained a warm position while the employee was scanning their QR or framing their selfie, the punch uses that fresh coordinate instantly.
   - If a user taps punch within the first second before the warm fix completes, the app waits smoothly on the active location lock with a generous indoor fallback timeout rather than prematurely aborting at 4.5 seconds.

### Visual Identity & Theme

- **Aesthetic Direction**: Utilitarian dark-roast espresso kiosk hardware paired with crisp high-contrast surfaces, maintaining Calle Cafe's established brand palette (`--beanCore` `#120A07`, `--espresso` `#1C0F0A`, `--roast` `#3D2516`, `--caramel` `#C67C4E`, `--latte` `#F1E9DB`).
- **Typography & Hierarchy**: Existing display heading face paired with readable body copy and strict `tabular-nums` monospace styling for live Manila clock, QR rotation countdown, shift hours, and employee IDs.
- **Component Styling & Restraint**:
  - Single-elevation flat surfaces with subtle 1px hairline borders—no nested card sandwiches, no thick left accent stripes, and no decorative pulsing status dots.
  - Unboxed inline text with `·` separators for employee metadata (role, branch, scheduled shift window) instead of pill badge clusters.
  - All primary controls meet touch targets (`>= 44px`) and remain single-line (`whitespace-nowrap shrink-0`).
- **Interactive Feedback**: Non-blocking bottom-right status toast for background processing, success, warnings, and errors; clear empty states in the Manager Override search list and Branch Floor Status board.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1 — Removing the PIN Keypad Completely vs. Keeping a Hidden Keypad**
  - *Chosen Approach*: Remove all numeric keypad UI and PIN state entirely; rely strictly on signed QR scanning plus a Manager-authorized searchable lookup modal.
  - *Why*: Eliminates PIN sharing and buddy-punching while still giving branches a clean operational escape hatch when an employee leaves their badge at home.
  - *Alternatives Considered*: Keeping a hidden PIN tab was rejected because it re-introduces unverified manual ID entry.

- **Decision 2 — Keeping Both Kiosk QR Modes Active (Hybrid Pure-QR)**
  - *Chosen Approach*: Retain the 20-minute Rotating Branch QR card in the Kiosk header (for staff scanning on their own phones via Personal Portal) alongside the Kiosk's Employee Company ID QR scanner (for staff without phones or sharing a branch tablet).
  - *Why*: Covers both personal-device and shared-tablet workflows seamlessly using the same cryptographic QR validation.

- **Decision 3 — Background `watchPosition` Warm-Up + 60s Freshness Cache + 10s Indoor Cold-Start Fallback**
  - *Chosen Approach*: Start a reference-counted background `watchPosition` listener when Kiosk or Personal Portal mounts, prefer higher-accuracy fixes when they arrive within the freshness window, coalesce concurrent requests onto a single pending GPS promise, extend the indoor low-accuracy fallback timeout from 4.5s to 10s, and clean up the watcher on unmount.
  - *Why*: Cold-start indoor Wi-Fi/GPS locks routinely take 5–9 seconds on the first request. Pre-warming hides that entire latency behind page load and selfie capture while keeping geofence enforcement intact and battery impact minimal.
  - *Alternatives Considered*: Dropping GPS entirely was rejected to preserve strict 20m store geofence compliance.

---

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

### Architecture & Component Diagram

```text
┌────────────────────────────────────────────────────────────────────────────┐
│                        Browser Geolocation Adapter                         │
│  startWarmUp() ──► navigator.geolocation.watchPosition (ref-counted)       │
│  • Keeps latest fix warm in memory (60s TTL; upgrades to better accuracy)  │
│  • Coalesces in-flight cold lock + 10s indoor fallback (no 4.5s premature  │
│    timeout)                                                                │
│  • stopWarmUp() clears watcher cleanly on view unmount                     │
└───────────────────────────────┬──────────────────────┬─────────────────────┘
                                │ mounts/unmounts      │ mounts/unmounts
                                ▼                      ▼
┌──────────────────────────────────────────┐  ┌──────────────────────────────┐
│           Store Kiosk Terminal           │  │        Personal Portal       │
│  • Top Header: Live Clock + 20m Rotating │  │  • Pre-warms GPS on mount    │
│    Branch QR (for staff phones)          │  │  • Scan Branch QR + Web      │
│  • Main Panel (NO PIN Keypad):           │  │    Timeclock consume warm    │
│    1. Idle State: Scan Company ID QR CTA │  │    GPS fix immediately       │
│       + Manager Override trigger         │  └──────────────────────────────┘
│    2. Verified State: Employee Action    │
│       Card (Name, Shift, Today's Log +   │
│       Time In / On Break / Break In /    │
│       Time Out buttons + Clear)          │
│  • Right Panel: Privacy-Filtered Branch  │
│    Floor Status Board                    │
└───────────────────┬──────────────────────┘
                    │
         ┌──────────┴──────────┐
         ▼                     ▼
┌──────────────────┐  ┌────────────────────────────────────────┐
│ QR Scanner Modal │  │      Manager Override Lookup Modal     │
│ • Signed Emp ID  │  │  Step 1: Verify Manager/HR/Admin       │
│   QR validation  │  │          (Active session or Manager QR)│
│ • Live camera /  │  │  Step 2: Search & pick active employee │
│   image / paste  │  │  Output: Loads Verified Employee Card  │
└──────────────────┘  │          tagged with Manager Override  │
                      └────────────────────────────────────────┘
```

### Data Model & State

- **Verified Kiosk Subject State**: Replaces raw `pin` string state with a structured `verifiedSubject` object (`staff`, `displayName`, `method: 'EMPLOYEE_QR' | 'MANAGER_OVERRIDE'`, `overrideByName?: string`).
- **Geolocation Warm Cache State**:
  - `cachedCoords` + `cachedAtMs` with `CACHE_TTL_MS = 60_000` (upgrading immediately if a newer fix has tighter accuracy or is fresher).
  - `watchRefCount` + `watchId` so multiple views can safely request background warm-up without leaking watchers.
  - `inFlightRequest` promise deduplication so rapid double-taps share one active location lock.
- **Audit Trail**: When a punch is executed through Manager Override, the saved `hr_note` appends the authorizing manager context (e.g., `Valid · Mgr Override (Manager Name)` or `Late 18m · Mgr Override (Manager Name)`) while keeping existing `Late`/`Valid` prefix rules compatible with payroll and floor-board helpers.

### Interactive Component & State Mapping

- **Kiosk Idle → Verified Transition**:
  - Clicking **Scan Company ID QR** opens the QR scanner modal; decoding a valid signed `CALLE-EMP-QR` payload looks up the employee and populates `verifiedSubject`.
  - Clicking **Manager Override (Forgot ID?)** opens the override modal; once authorized by an eligible Manager/HR/Admin (via current authenticated manager session or scanning a Manager's Company ID QR), searching and selecting an employee populates `verifiedSubject` with `method: 'MANAGER_OVERRIDE'`.
- **Verified Action Card Handlers**:
  - Displays today's shift window and live punch status (`Time In`, `Break`, `Time Out`) for the verified employee, disabling already-completed or out-of-order buttons appropriately while preserving the 30-minute No-Show lockout and 15-minute Early Logout reason modal.
  - Clicking **Clear / Scan Next** resets `verifiedSubject` to `null`.
  - Completing any punch automatically clears `verifiedSubject` and refreshes the live Branch Floor Status board.
- **Verification**:
  - Add/update unit tests covering Manager Override `hr_note` formatting compatibility (ensuring `Late` prefix and floor-board classification remain accurate) and geolocation warm-up cache / timeout behavior.
  - Run full TypeScript check, Vitest suite, production compile, and lint validation.
