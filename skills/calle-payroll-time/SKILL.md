---
name: calle-payroll-time
description: Rules for Calle Cafe payroll calculations, DOLE Art. 100 cross-region wage protection, shift validation, self-healing coverage, and Asia/Manila 12-hour clock time formatting. Use when editing payroll, timesheets, schedules, or time display logic.
---

# Calle Cafe Payroll, Scheduling & Timezones

## Time Display Standard (`Asia/Manila`)
- Always format `time_in` and `time_out` through `formatManilaTime()` (`src/core/utils/timeFormat.ts`).
- Legacy rows imported from Google Sheets store full UTC ISO strings (e.g. `2026-07-23T05:30:50.750Z`). Render them in **12-hour Philippine Time (`Asia/Manila`, UTC+8)** -> `1:30 PM`.
- Live punches stored as plain 24-hour strings (`08:00`, `17:00`, `00:00`) convert directly to 12-hour format (`8:00 AM`, `5:00 PM`, `12:00 AM`) without shifting timezones.
- Empty or missing timestamps render as `—`. Never mutate historical database rows just for display formatting.

## Payroll & DOLE Art. 100 Invariants
- Cross-region deployment preserves the higher of the employee's home rate or the worked branch's prevailing rate (`RegionalWageResolver`).
- Cross-region deployments grant the non-taxable `out_of_region_per_diem` (default PHP 350).
- A 9-hour block with a 1-hour break yields exactly `8.0` regular hours (`PayrollCalculator`).
- Zero break logs on shifts `>= 8h` earn a Hustle Badge.
- Night differential applies strictly between `22:00` and `06:00`.
- Payroll finalization (`is_paid`, `ot_approved`, `ot_hrs`, `undertime_deduct`) is guarded by the `timesheets_guard_payroll` trigger and must execute through `co_sign_approval()`.

## Attendance & Scheduling
- Shifts punched `> 30 min` late forfeit the shift, issue an idempotent strike, and auto-suspend at 3 monthly strikes (`DisciplinarySweeper`).
- Contingency coverage follows the 4-tier cascade (`ContingencySolver`): on-floor buffer -> off-duty same branch -> cluster floaters -> shift managers.
- Run `npm test` after any change to domain engines or `timeFormat.ts`.
