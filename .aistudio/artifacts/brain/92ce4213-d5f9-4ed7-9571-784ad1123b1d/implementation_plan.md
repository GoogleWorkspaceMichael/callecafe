# Single-Row Shift Punches, Strict 20m Geofence, Admin-Only Login Logs & Test Roster

Fix missing attendance punch data, keep one Attendance row per employee per day (updating it for Time In, Break Start, Break End, and Time Out), move app login/device monitoring strictly to Admin, enforce a strict 20-meter branch geofence on store punches for everyone including Admin, and provide both a one-click button and a ready SQL seed script for `TEST-` dummy employees so schedules can be tested right away.

## User Review & Critical Decisions

> [!IMPORTANT]
> Your three confirmed answers are locked in below. When you approve, I will update the app and also provide one ready-to-paste SQL block for **Supabase Dashboard → SQL Editor → Run** (database security rules, the 1-row-per-day constraint, and the optional `TEST-` employee seed script).

- **Confirmed Decision 1 (Geofence Scope)**: The 20-meter store geofence blocks **store punches only** (Store Kiosk and Personal Web Timeclock). Remote app login remains allowed from anywhere.
- **Confirmed Decision 2 (No Geofence Bypass)**: Block **everyone including Admin** whenever a punch is attempted outside the branch geofence, when GPS permission is denied/unavailable, or when branch coordinates are not yet saved.
- **Confirmed Decision 3 (Test Employees)**: Provide **both** the in-app one-click **Add Test Team** button (with clear error feedback) **and** a ready-to-paste SQL seed script for Supabase SQL Editor.

---

## 1. Overview & Core Concept

- **What It Does**:
  1. **Real Single-Row Daily Attendance**: Every employee gets **at most one `shift_logs` row per Manila calendar day**. Clocking in creates that day's row; starting a break, ending a break, and clocking out **update that same row** instead of adding duplicates.
  2. **Missing Punch Data Fix**: Fixes the database permission block that prevented Kiosk punches made by Managers, Finance, Head Finance, Floor Managers, or Supervisors on behalf of staff from saving — and stops silent failures by displaying clear error popups whenever a write is rejected.
  3. **Admin-Only Device Login Monitoring**: Moves the **App Logins & Devices** log strictly to **Admin** (both in the interface and at the database permission layer). HR, Finance, Head Finance, Supervisors, and Branch Managers keep full access to **Shift Punches & Breaks** only.
  4. **Strict 20-Meter Store Geofence**: Before completing any punch (`Time In`, `Start Break`, `End Break`, `Time Out`) in either **Store Kiosk** or **Personal Web Timeclock**, verifies live GPS distance against the branch's saved latitude, longitude, and radius (default **20 meters**, with capped GPS accuracy allowance). Blocks **everyone including Admin** with a plain-English error showing the exact distance vs. the allowed limit.
  5. **Test Roster & Schedule Creation Reliability**: Adds a ready-to-paste SQL seed script for Taft, Dapitan, and Tagaytay `TEST-` employees (with zero login credentials) alongside clearer error reporting in **Command Center** whenever a branch has no staff or a schedule save fails.
- **Target Audience / Persona**: Business Owner / Admin (sole viewer of device logins), HR, Finance, Head Finance, Supervisors, Branch Managers, and store staff punching in/out.
- **Key Value**: Clean 1-row-per-day payroll data, accurate branch-level punch logs that actually appear in Activity Monitor, tighter privacy for login/device history, strict on-site punch integrity, and frictionless schedule testing.

---

## 2. User Experience & Visual Design

### Key User Flows

1. **Punching at the Store Kiosk or Staff Portal (1 Row Per Day)**
   - Open **Store Kiosk** (select branch, enter staff digits) or **Staff Portal → Personal Web Timeclock** (now upgraded with all four controls: **Time In**, **Start Break**, **End Break**, and **Time Out**, plus a live status line showing today's saved punch times).
   - Take the verification selfie.
   - Before saving, the app checks live GPS against the branch's coordinates and radius (default **20 meters**):
     - **Outside 20m**: Blocks the punch immediately (even for Admin) and displays a clear error message, e.g., *"Too far from Calle Taft to punch in. You are 142m away; must be within 20m."*
     - **Location denied / branch coordinates missing**: Blocks the punch with a clear message telling the user to allow Location permissions or ask an Admin/Manager to save the branch's GPS pin in Command Center.
     - **Within range**: Saves using **Manila date (`YYYY-MM-DD`) and Manila 24-hour time**, updating the employee's single row for today:
       - **Time In** inserts today's row (or blocks cleanly if already timed in today — no duplicate rows).
       - **Start Break** / **End Break** / **Time Out** update that same row (showing clear guidance if clicked out of order, e.g., *"Please Time In first"* or *"Break has not started yet"*).
2. **Monitoring Activity (Admin vs. Manager+ Roles)**
   - **Admin** sees both tabs in **Activity Monitor**: **App Logins & Devices** (plus the *"Your Latest Captured Login"* banner) and **Shift Punches & Breaks**, and sees the *"logged in today"* count in HR/Finance summary strips.
   - **HR, Finance, Head Finance, Supervisors, and Branch Managers** open directly to **Shift Punches & Breaks** — the **App Logins & Devices** tab, banner, and device-login count are completely hidden from them.
3. **Seeding Test Employees & Creating Schedules**
   - In **Command Center**, clicking **Add Test Team** reports the exact count inserted or shows a clear error (for example, if your account role lacks permission to add staff).
   - Alternatively, paste the ready **TEST-** SQL seed script into **Supabase Dashboard → SQL Editor → Run** to insert Taft, Dapitan, and Tagaytay test rosters instantly with safe duplicate handling.
   - Running **Generate Preview** and **Save Schedule** clearly alerts if zero staff match the selected branch or if Supabase rejects the write.

### Visual Identity & Theme

- **Aesthetic Direction**: Matches Calle Cafe's existing warm espresso (`#1C0F0A`), caramel (`#C67C4E`), latte (`#F1E9DB`), and off-white canvas (`#FAF8F5`) with flat hairline borders and crisp tabular alignment.
- **Zero-Pill Metadata**: Dates, branches, and Manila 12-hour punch times render as clean unboxed monospace text separated by `·`; pills are reserved for interactive tab/filter buttons and compact semantic statuses (`On Duty`, `On Break`, `Clocked Out`, `Forfeited`).
- **Clear Error & Status Feedback**: Every blocked geofence, out-of-order punch, permission rejection, or empty branch schedule displays a calm, plain-English message with the exact next step — zero silent failures.
- **Touch Ergonomics**: All four punch buttons in Personal Web Timeclock and Store Kiosk maintain at least `44px` tap targets for Android phones and tablets.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1: Shared Single-Row Daily Attendance Rule + Database Uniqueness Guard**
  - *Chosen Approach*: Use one shared Manila-date attendance helper across both Store Kiosk and Staff Portal, paired with a deduplication step and `UNIQUE (emp_id, date)` constraint on `shift_logs` in Supabase.
  - *Why*: Eliminates duplicate rows per employee per day both in the app and at the database level, keeping Activity Monitor and payroll calculations clean.
  - *Alternatives Considered*: Keeping separate insert logic in Kiosk and Staff Portal (rejected — caused duplicates and missing buttons in Staff Portal).
- **Decision 2: Strict 20m Geofence on Both Punch Channels, Blocking Everyone**
  - *Chosen Approach*: Enforce the exact same live GPS check against the branch's saved coordinates/radius (default `20m`) inside both Store Kiosk and Personal Web Timeclock, with zero role bypass.
  - *Why*: Matches your confirmed requirement — prevents off-site punches universally while still letting Admin/HR/Finance/Managers sign into the web app remotely to review dashboards and schedules.
  - *Alternatives Considered*: Letting Admin bypass the fence or blocking remote app login (both rejected per your confirmed answers).
- **Decision 3: Move Device Login Monitoring Strictly to Admin (UI + Database)**
  - *Chosen Approach*: Restrict reading `login_events` to `Admin` only in Supabase security rules AND hide the tab/summary count from all non-Admin roles.
  - *Why*: Protects device/login metadata privacy strictly for Admin while preserving operational punch visibility for HR, Finance, Head Finance, Supervisors, and Managers.
  - *Alternatives Considered*: Hiding the tab only in the UI (rejected — anyone could still query the table directly without tightened RLS).

---

## 4. Technical Architecture & Data Strategy

### Architecture & Data Flow

```text
┌──────────────────────────────────────────────────────────────────────┐
│                       Browser / Android PWA                          │
│                                                                      │
│  ┌──────────────┐   ┌──────────────────┐   ┌──────────────────────┐  │
│  │ Store Kiosk  │   │   Staff Portal   │   │   Command Center     │  │
│  │ (All Staff)  │   │  Web Timeclock   │   │  GPS + Test Roster   │  │
│  └──────┬───────┘   │ In/BrkIn/Out/End │   │  + Auto-Scheduler    │  │
│         │           └────────┬─────────┘   └──────────┬───────────┘  │
│         └──────────┬─────────┘                        │              │
│                    ▼                                  │              │
│  ┌─────────────────────────────────────┐              │              │
│  │   Shared Punch & Geofence Rules     │              │              │
│  │   1. Verify GPS ≤ 20m (No Bypass)   │              │              │
│  │   2. Manila Date Key (YYYY-MM-DD)   │              │              │
│  │   3. Upsert 1 Row (In/Brk/Out)      │              │              │
│  │   4. Surface Real DB Error Alerts   │              │              │
│  └─────────────────┬───────────────────┘              │              │
│                    ▼                                  ▼              │
│  ┌────────────────────────────────────────────────────────────────┐  │
│  │                    Activity Monitor View                       │  │
│  │   • Admin ONLY: App Logins & Devices + Your Latest Login       │  │
│  │   • Manager+ & Admin: Shift Punches & Breaks                   │  │
│  └───────────────────────────┬────────────────────────────────────┘  │
└──────────────────────────────┼───────────────────────────────────────┘
                               ▼
┌──────────────────────────────────────────────────────────────────────┐
│                  Supabase (PostgreSQL + Auth + RLS)                  │
│   • login_events: Self INSERT; Admin-ONLY SELECT                     │
│   • shift_logs: UNIQUE (emp_id, date); Self + Manager+ Kiosk R/W     │
│   • staff: One-click + ready SQL seed for TEST- (no Auth creds)      │
│   • locations: Branch latitude, longitude & radius (default 20m)     │
└──────────────────────────────────────────────────────────────────────┘
```

### Data Model & State

- **`shift_logs` (1 Row Per Employee Per Manila Day)**: Guaranteed by a unique key on `(emp_id, date)` after safely consolidating any historical duplicates into one row per day. Holds `time_in`, `break_start`, `break_end`, `time_out`, `punched_in_branch`, `punched_out_branch`, `gps_data` (including distance reading in meters), and `hr_note`.
- **`login_events` (Admin-Only Visibility)**: Every authenticated user still records their own `LOGIN` / `LOGOUT` event silently, **but only `Admin` can read the table**.
- **`locations`**: Branch GPS center (`latitude`, `longitude`) and `geofence_radius_m` (defaults to `20`).
- **`staff` (`TEST-` Dummy Roster)**: Prefixed rows (`TEST-TAFT-*`, `TEST-DAP-*`, `TEST-TAG-*`) with zero Auth accounts/passwords (`auth_user_id = NULL`, setup incomplete), insertable via either the one-click button or the standalone SQL seed script (`ON CONFLICT (emp_id) DO NOTHING`).

### Interactive Component & State Mapping

- **Shared Attendance Transition Logic**: Pure state helper validates each punch against today's existing row (`TIME_IN` only when no `time_in` exists yet, `BREAK_START` requires active `time_in` without existing `break_start`/`time_out`, `BREAK_END` requires active `break_start` without `break_end`/`time_out`, `TIME_OUT` requires active `time_in` without `time_out`) and returns the exact fields to insert or update.
- **Strict Geofence Gate**: Evaluates current GPS coordinates vs. selected branch coordinates using the configured radius (default `20m`). Fails closed if coordinates are missing, GPS fails, or distance exceeds limit — blocks **all roles including Admin** before writing any punch.
- **Activity Monitor & Summary Strips**: Checks `user.role === 'Admin'` to conditionally render the `App Logins & Devices` tab, skip fetching `login_events` for non-Admins, and hide the device-login counter in HR/Finance summary strips.
- **Command Center & Seed Script**: Checks every Supabase write result (`res.success`), surfaces plain-English error messages when a branch has zero staff or when permissions block a write, and pairs the button with a ready-to-paste SQL seed script for Taft, Dapitan, and Tagaytay.

### Security Safeguards

- **Admin-only login audit privacy:** `login_events` database read access is tightened strictly to `Admin` (authenticated users may only `INSERT` their own `emp_id` event; zero anonymous access).
- **Scoped kiosk attendance writes:** `shift_logs` allows employees to update their own single daily row and authorized `Manager+` roles operating the Store Kiosk to record punches for staff, while keeping payroll finalization and `staff_secrets` locked down.
- **Safe credential-free test data:** Ready SQL seed rows for `TEST-` dummy employees contain zero passwords, zero Auth accounts, and use `ON CONFLICT (emp_id) DO NOTHING` so rerunning the script is completely safe.
