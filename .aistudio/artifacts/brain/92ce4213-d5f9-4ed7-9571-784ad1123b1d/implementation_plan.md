# Branch Activity Monitoring, Dummy Test Roster & Android Testing

Separate app-login/device monitoring from shift punch/break monitoring across all branches, add real removable test employees in Supabase to verify auto-scheduling end-to-end, and outline how to test on an Android phone right away.

## User Review & Critical Decisions

> [!IMPORTANT]
> Confirmed choices from your answers are locked in below. One small Supabase step will be included when we execute: running a short SQL snippet in **Supabase Dashboard → SQL Editor → Run** to create the new login-events table and allow safe `TEST-` dummy staff inserts.

- **Confirmed Decision 1 (Two Separate Monitoring Streams)**: Keep **Device & App Logins** (who signed in/out of the web app, role, branch, device type, browser, device ID, Manila timestamp) completely separate from **Shift Punches & Breaks** (Time In, Break Start, Break End, Time Out, worked branch, GPS readout, and late/forfeited status).
- **Confirmed Decision 2 (Clean View Placement)**: Add a dedicated **Activity Monitor** page for **Admin, HR, Finance, Head Finance, and Branch Managers** (managers see their own branch; HR/Finance/Admin see all branches), plus a lightweight summary strip inside **HR Hub** and **Finance Hub** with an **Open Monitor** button so neither dashboard becomes overcrowded.
- **Confirmed Decision 3 (Real Dummy Employees in Supabase)**: Provide clearly prefixed `TEST-` employee rows in your real Supabase database (e.g., for **Calle Taft**, **Calle Dapitan**, and **Calle Tagaytay**) with a **Seed Test Team** action and a one-click **Remove Test Team** cleanup action so you can verify live Auto-Scheduling and clean up safely afterward.
- **Note on Existing Demo/Live Behaviour**: Dummy `TEST-` staff rows have no login password attached (`auth_user_id = NULL`, setup incomplete), so they test real scheduling and shift storage in Supabase **without creating usable login accounts**.

---

## 1. Overview & Core Concept

- **What It Does**:
  1. **App Logins & Devices Monitor**: Automatically records every sign-in and sign-out in the app — including your own login, Finance, Head Finance, HR, Admin, Managers, and store staff — with friendly device detection (e.g., `Android · Chrome`, `Windows · Chrome`, `Chromebook · Chrome`), device ID, branch, role, and Manila 12-hour timestamps.
  2. **Branch Shift Punches & Breaks Monitor**: Shows live clock-in, break start, break end, and clock-out activity across every branch, clearly highlighting who is currently on duty, on break, clocked out, or cross-branch deployed.
  3. **Dummy Test Roster for Auto-Scheduling**: Inserts realistic role-balanced `TEST-` employees into Supabase for Taft, Dapitan, and Tagaytay so you can generate real 1-day, 7-day, and 30-day schedules, save them to Supabase, and verify fairness, rest-day rules, and flexible `Any` slots.
  4. **Android Testing Workflow**: Uses the existing installable **Shared App URL** in Chrome on Android so you can verify login capture (`Android · Chrome`), camera capture, and live GPS geofence testing directly on a real phone.
- **Target Audience / Persona**: Business Owner / Admin, HR, Finance & Head Finance, and Branch Managers.
- **Key Value**: Full visibility into who is signed in from which device and branch (confirming your own logins are captured immediately), clean separation from timeclock punches, zero clutter in existing HR/Finance dashboards, and real end-to-end proof of the PDF auto-scheduler.

---

## 2. User Experience & Visual Design

### Key User Flows

1. **Verifying Your Own Login (Android or Desktop)**
   - Sign in as Admin, HR, Finance, Head Finance, or any employee.
   - The app silently logs a `LOGIN` event (with parsed device, browser, branch, role, and Manila time).
   - Open **Activity Monitor → App Logins & Devices** — a subtle **"Your latest login captured"** banner at the top confirms your exact session, device, and timestamp immediately.
2. **Checking Branch Activity From HR Hub & Finance Hub**
   - Inside **HR Hub** and **Finance Hub**, a single clean horizontal summary strip displays: *Logged In Today*, *Branches Active*, *On Duty / On Break*, and a single **Open Activity Monitor** button.
   - No giant tables are jammed into HR or Finance dashboards.
3. **Inspecting the Two Separate Monitoring Tabs**
   - **Tab 1 — App Logins & Devices**: Filter by branch, role, event (`LOGIN` / `LOGOUT`), date, or search by name/ID. Displays compact tabular rows: Time (Manila 12-hour), Employee & ID, Role, Branch, Event, and Device/Browser (`Android · Chrome · Device ID`). Includes a **Branch Presence Summary** showing how many unique users logged in per branch today.
   - **Tab 2 — Shift Punches & Breaks**: Filter by branch, status (`On Duty`, `On Break`, `Clocked Out`, `Forfeited`), date, or search. Shows Time In, Break Start, Break End, Time Out, Worked Branch vs. Home Branch, and GPS status.
   - Both tabs include **empty states**, **loading skeletons**, and **Refresh** buttons.
4. **Testing Auto-Scheduling With Real Dummy Employees**
   - In **Command Center**, a compact **Test Roster Helper** panel shows how many `TEST-` dummy employees exist for the selected branch.
   - Clicking **Add Test Team** inserts a realistic roster for the chosen branch (or all 3 PDF branches: Taft, Dapitan, Tagaytay) directly into Supabase.
   - Run **Generate Preview** (`1 Day`, `1 Week`, or `30 Days`) and **Save Schedule** to verify real DB inserts, fairness balancing, and zero duplicates.
   - Clicking **Remove Test Team** deletes all `TEST-` dummy employees (and offers to clear their `TEST-` shifts) cleanly.
5. **How to Test on an Android Device**
   - Open the **Shared App URL** (`https://ais-pre-lnwz74wzyhtexeipmwrprg-557587506456.asia-southeast1.run.app`) in **Chrome on Android**.
   - Tap the **⋮ menu → Add to Home screen / Install app** (your app is already PWA-configured with manifest and icons).
   - Sign in with your live account and allow **Location** and **Camera** permissions when prompted.
   - Open **Command Center → Branch Coordinates → Test My Distance** to verify GPS distance calculation, then check **Activity Monitor** on desktop or phone to see your `Android · Chrome` login appear live.

### Visual Identity & Theme

- **Aesthetic Direction**: Clean operational console matching Calle Cafe's existing warm espresso (`#1C0F0A`), caramel accent (`#C67C4E`), latte surface (`#F1E9DB`), and crisp off-white canvas (`#FAF8F5`) — flat single-elevation hairlines, zero card-within-card nesting.
- **Zero-Pill Metadata**: Dates, branches, device labels, and roles inside table rows render as crisp unboxed text separated by `·`, keeping pills strictly for interactive tab/filter buttons.
- **Typography & Tabular Discipline**: Existing Calle Cafe heading/body pairing plus monospace `tabular-nums` for all Employee IDs, Manila 12-hour timestamps, and branch counts.
- **Mobile & Touch Ergonomics**: Every filter button, tab, and action control keeps a minimum `44px` touch target on Android with horizontal scroll containment on dense tables so nothing clips on small screens.
- **Semantic State Signaling**: Always pair color with plain-English text (`Logged In`, `Logged Out`, `On Duty`, `On Break`, `Clocked Out`, `Forfeited`) — never hue-only dots.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1: Separate Dedicated `Activity Monitor` View + Compact Dashboard Strips**
  - *Chosen Approach*: Keep full login/device tables and punch/break tables inside a new dedicated view with two separate tabs, while showing a lightweight 1-row summary + link inside HR Hub and Finance Hub.
  - *Why*: Satisfies your request to avoid overwhelming HR/Finance dashboards while keeping monitoring immediately visible and one tap away.
  - *Alternatives Considered*: Embedding full multi-column login and punch tables directly in HR Hub and Finance Hub (rejected due to visual clutter and duplicate code).
- **Decision 2: Dedicated `login_events` Table + Friendly Client Device Parser**
  - *Chosen Approach*: Store every real app `LOGIN` and `LOGOUT` event in a dedicated Supabase table (and in memory in Demo Mode) with `device_label` (e.g., `Android · Chrome`), `device_id`, `branch`, `role`, and `event_time`.
  - *Why*: Supabase Auth does not expose a clean per-branch app-level login feed for HR/Finance/Managers, and storing it separately keeps `shift_logs` strictly reserved for attendance punches and breaks.
  - *Alternatives Considered*: Mixing app logins into `shift_logs` (rejected — would pollute payroll/timeclock records!).
- **Decision 3: Prefixed `TEST-` Dummy Staff With No Auth Credentials**
  - *Chosen Approach*: Insert clearly tagged `TEST-` staff rows directly into Supabase `staff` table for Taft, Dapitan, and Tagaytay with `auth_user_id = NULL` and a one-click cleanup tool.
  - *Why*: Lets you prove live Supabase auto-scheduling immediately without risking fake usable login accounts or polluting real employee records.
  - *Alternatives Considered*: Creating real Supabase Auth users with shared test passwords (rejected as an unnecessary security risk).

---

## 4. Technical Architecture & Data Strategy

### Architecture & Data Flow

```text
┌──────────────────────────────────────────────────────────────────────┐
│                         Browser / Android PWA                        │
│                                                                      │
│  ┌──────────────┐   ┌──────────────────┐   ┌──────────────────────┐  │
│  │ Auth Screen  │──►│   Auth Context   │──►│  Device Info Parser  │  │
│  │ Login/Logout │   │ (Live + Demo)    │   │ Android/Chrome/OS    │  │
│  └──────────────┘   └────────┬─────────┘   └──────────┬───────────┘  │
│                              │                        │              │
│                              ▼                        ▼              │
│  ┌────────────────────────────────────────────────────────────────┐  │
│  │                      Repositories Layer                        │  │
│  │   login_events (App Logins)  |  shift_logs (Punches/Breaks)    │  │
│  │   staff (Real + TEST- Dummy) |  shifts (Auto-Scheduled)        │  │
│  └───────────────────────────┬────────────────────────────────────┘  │
│                              │                                       │
│         ┌────────────────────┼────────────────────┐                  │
│         ▼                    ▼                    ▼                  │
│  ┌──────────────┐    ┌───────────────┐    ┌──────────────────────┐   │
│  │   HR Hub &   │    │   Activity    │    │   Command Center     │   │
│  │ Finance Hub  │    │    Monitor    │    │ Seed/Remove TEST-    │   │
│  │ Summary Strip│    │ 2 Clean Tabs  │    │ Roster + Auto-Sched  │   │
│  └──────────────┘    └───────────────┘    └──────────────────────┘   │
└──────────────────────────────────────────────────────────────────────┘
                               │
                               ▼
┌──────────────────────────────────────────────────────────────────────┐
│                  Supabase (PostgreSQL + Auth + RLS)                  │
│   login_events  |  shift_logs  |  staff  |  shifts  |  locations     │
└──────────────────────────────────────────────────────────────────────┘
```

### Data Model & State

- **`login_events` (new table)**: `id`, `emp_id`, `employee_name` (protected/encrypted matching `staff.name`), `role`, `branch`, `event_type` (`'LOGIN' | 'LOGOUT'`), `device_label` (e.g., `Android · Chrome`), `device_id`, `user_agent` (trimmed summary), `event_date` (`YYYY-MM-DD`), `created_at` (`TIMESTAMPTZ`).
- **`shift_logs` (existing table)**: Continues to hold exclusively `time_in`, `break_start`, `break_end`, `time_out`, `punched_in_branch`, `gps_data`, and `hr_note` — zero mixing with app logins.
- **`TEST-` dummy `staff` rows (real Supabase rows)**: Clearly prefixed IDs (`TEST-TAFT-01`, `TEST-DAP-01`, `TEST-TAG-01`, etc.) covering all required roles, part-time availability windows, secondary roles, and rest days so every PDF blueprint rule can be exercised and cleanly removed.
- **Role Scoping**:
  - `Admin`, `HR`, `Finance`, `Head Finance`, `Supervisor`: view **all branches** in Activity Monitor.
  - `Manager`, `Floor Manager`: view **their assigned branch** in Activity Monitor.
  - Regular store staff: cannot read other employees' login logs (can only insert their own login/logout event and view their own entries).

### Interactive Component & State Mapping

- **Login / Logout Hook**: On successful `LOGIN` (live or demo) and `LOGOUT`, records an event silently via `login_events` (never blocks sign-in if the table isn't migrated yet — surfaces a helpful setup notice in Activity Monitor instead).
- **Activity Monitor Tabs & Filters**: Client-side instant filtering by branch, role, event/punch status, date, and search term; live **Refresh** button; **Your Latest Captured Login** callout; per-branch today summary strip.
- **HR Hub & Finance Hub Strips**: Lightweight read-only summary component showing today's app login count, active branch count, and on-duty/on-break punch count, with a button that navigates straight to **Activity Monitor**.
- **Command Center Test Roster Panel**: Displays live count of `TEST-` rows, **Seed Test Team** (for Taft, Dapitan, or Tagaytay), and **Remove Test Team** (confirmation dialog + deletes `TEST-` staff and optionally their shifts).
- **Minor UX Polish**: Update the Store Kiosk return button label from *"Back to Login"* to *"Back to Portal"* so it matches the authenticated-only kiosk flow.

### Security Safeguards

- **Protected server-only credentials:** `staff_secrets` and Supabase service keys remain strictly server-side; dummy test staff rows carry no login credentials or Auth accounts.
- **Role-scoped Row-Level Security:** Every `login_events` insert must match the signed-in employee's own `emp_id` (no spoofing other users' logins), anonymous access stays blocked, and only Admin/HR/Finance/Head Finance/Supervisor (or branch Managers for their branch) can read branch-wide login history.
- **Safe client rendering:** Device/browser summaries and employee names are normalized and rendered strictly as plain text with zero raw HTML injection.
