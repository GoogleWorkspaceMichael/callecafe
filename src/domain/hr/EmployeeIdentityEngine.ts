import type { LeaveRequest, Location, Shift, ShiftLog, Staff, Timesheet } from '../../types/database.types';
import {
  isValidPagIbigNumber,
  isValidPhilHealthNumber,
  isValidSssNumber,
  isValidTinNumber
} from '../../core/utils/statutoryIds';

export const STATUTORY_GRACE_DAYS = 30;
export const STATUTORY_MIN_IDS_EXCEPTION = 2;

export const RECIPE_OFFICIAL_EXPORT_ROLES = [
  'Owner',
  'Admin',
  'HR',
  'Finance',
  'Head Finance',
  'Manager',
  'Floor Manager'
] as const;

export const SITE_LEAD_ROLE_PRIORITY: Record<string, number> = {
  Manager: 1,
  'Floor Manager': 2,
  OIC: 3,
  Supervisor: 4,
  'Trainee Manager': 5,
  'Head Barista': 6,
  'Head Chef': 7
};

const COMPOUND_SURNAME_PREFIXES = new Set([
  'de',
  'del',
  'dela',
  'delos',
  'san',
  'santa',
  'santo',
  'la',
  'las',
  'los',
  'van',
  'von',
  'mc',
  'mac'
]);

export interface NameParts {
  firstName: string;
  middleName: string;
  lastName: string;
}

export function composeLegalName(firstName: string, middleName: string, lastName: string): string {
  return [firstName.trim(), middleName.trim(), lastName.trim()].filter(Boolean).join(' ');
}

/**
 * Splits a single legacy full-name string into { firstName, middleName, lastName },
 * preserving common Filipino compound surnames (e.g. "Dela Cruz", "De Leon", "San Jose").
 */
export function splitLegacyFullName(fullName: string): NameParts {
  const tokens = fullName.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return { firstName: '', middleName: '', lastName: '' };
  if (tokens.length === 1) return { firstName: tokens[0], middleName: '', lastName: '' };
  if (tokens.length === 2) return { firstName: tokens[0], middleName: '', lastName: tokens[1] };

  // Detect compound surname at the end (e.g. "Juan Dizon Dela Cruz" or "Juan Dela Cruz")
  const secondToLast = tokens[tokens.length - 2].toLowerCase();
  if (COMPOUND_SURNAME_PREFIXES.has(secondToLast)) {
    if (tokens.length === 3) {
      return {
        firstName: tokens[0],
        middleName: '',
        lastName: `${tokens[1]} ${tokens[2]}`
      };
    }
    return {
      firstName: tokens.slice(0, tokens.length - 3).join(' '),
      middleName: tokens[tokens.length - 3],
      lastName: `${tokens[tokens.length - 2]} ${tokens[tokens.length - 1]}`
    };
  }

  return {
    firstName: tokens.slice(0, tokens.length - 2).join(' '),
    middleName: tokens[tokens.length - 2],
    lastName: tokens[tokens.length - 1]
  };
}

/**
 * Formats an employee name for the Calle Cafe Company ID with Middle Initial:
 * e.g., First: "Juan", Middle: "Dizon", Last: "Dela Cruz" -> "Juan D. Dela Cruz".
 */
export function formatCompanyIdName(input: {
  firstName?: string | null;
  middleName?: string | null;
  lastName?: string | null;
  fallbackFullName?: string | null;
}): string {
  const f = (input.firstName ?? '').trim();
  const m = (input.middleName ?? '').trim();
  const l = (input.lastName ?? '').trim();

  if (f || l) {
    const cleanMiddle = m.replace(/\.+$/, '');
    const middleInitial = cleanMiddle ? `${cleanMiddle[0].toUpperCase()}.` : '';
    return [f, middleInitial, l].filter(Boolean).join(' ');
  }

  const fallback = (input.fallbackFullName ?? '').trim();
  if (!fallback) return '';
  const parsed = splitLegacyFullName(fallback);
  if (!parsed.middleName) return fallback;
  const cleanMiddle = parsed.middleName.replace(/\.+$/, '');
  const middleInitial = cleanMiddle ? `${cleanMiddle[0].toUpperCase()}.` : '';
  return [parsed.firstName, middleInitial, parsed.lastName].filter(Boolean).join(' ');
}

export type StatutoryIdKind = 'SSS' | 'PhilHealth' | 'Pag-IBIG' | 'TIN';

export interface StatutoryComplianceStatus {
  /** True when Owner or all 3 core statutory IDs (SSS, PhilHealth, Pag-IBIG) are valid. */
  isComplete: boolean;
  /** True when Owner or all 4 statutory IDs (SSS, PhilHealth, Pag-IBIG, TIN) are valid. */
  isAllFourComplete: boolean;
  /** Count of strictly valid IDs across SSS, PhilHealth, Pag-IBIG, and TIN (0..4). */
  validCount: number;
  /** Missing IDs among the 3 core statutory IDs (SSS, PhilHealth, Pag-IBIG). */
  coreMissingIds: ('SSS' | 'PhilHealth' | 'Pag-IBIG')[];
  /** All missing IDs including TIN when not yet provided. */
  missingIds: StatutoryIdKind[];
  /** True when TIN is missing/invalid (non-blocking for punching). */
  tinMissing: boolean;
  /** True when punching is permitted via the >= 2 valid IDs exception (while >=1 ID is still missing). */
  isExceptionAllowed: boolean;
  /** True when employee has >= 2 valid IDs on file yet still has missing ID(s) — triggers every-login reminder. */
  needsLoginReminder: boolean;
  /** True when < 2 valid IDs and no valid hire_date is recorded on the account. */
  missingHireDate: boolean;
  daysElapsed: number;
  daysRemaining: number;
  isWithinGrace: boolean;
  isOverdueHold: boolean;
  graceStartDate: string | null;
  deadlineDate: string | null;
  blockMessage: string | null;
}

function parseIsoUtcMs(iso: string | null | undefined): number | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return null;
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return null;
  return Date.UTC(y, m - 1, d);
}

function addDaysIso(iso: string, days: number): string {
  const ms = parseIsoUtcMs(iso);
  if (ms === null) return iso;
  return new Date(ms + days * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Evaluates statutory compliance across SSS (10d), PhilHealth (12d), Pag-IBIG (12d), and TIN (9/12d).
 * Policy:
 *  - Owner role is always exempt.
 *  - TIN is collected during activation & self-service, but NEVER blocks time-clock punching on its own.
 *  - At least 2 valid statutory IDs (>= 2 of SSS/PhilHealth/Pag-IBIG/TIN) unlocks punching via exception,
 *    while flagging `needsLoginReminder` on every login until remaining IDs are completed.
 *  - With fewer than 2 valid IDs:
 *      • Verified new hires with a valid `hire_date` within 30 days (anchored to `min(hire_date, statutory_grace_started_at)`
 *        so account activation can never reset the clock) may punch within the 30-day grace window.
 *      • Tenured staff (> 30 days from `hire_date`) OR existing undated staff (no valid `hire_date`)
 *        are placed on immediate Statutory Hold (`isOverdueHold = true`).
 */
export function evaluateStatutoryCompliance(
  staff: Pick<
    Staff,
    | 'role'
    | 'hire_date'
    | 'created_at'
    | 'statutory_grace_started_at'
    | 'sss_number'
    | 'philhealth_number'
    | 'pagibig_number'
    | 'tin_number'
    | 'is_setup_complete'
  >,
  todayIso: string
): StatutoryComplianceStatus {
  const hasSss = isValidSssNumber(staff.sss_number);
  const hasPhil = isValidPhilHealthNumber(staff.philhealth_number);
  const hasPag = isValidPagIbigNumber(staff.pagibig_number);
  const hasTin = isValidTinNumber(staff.tin_number);

  const coreMissingIds: ('SSS' | 'PhilHealth' | 'Pag-IBIG')[] = [];
  if (!hasSss) coreMissingIds.push('SSS');
  if (!hasPhil) coreMissingIds.push('PhilHealth');
  if (!hasPag) coreMissingIds.push('Pag-IBIG');

  const tinMissing = !hasTin;
  const missingIds: StatutoryIdKind[] = [...coreMissingIds, ...(tinMissing ? (['TIN'] as const) : [])];
  const validCount = (hasSss ? 1 : 0) + (hasPhil ? 1 : 0) + (hasPag ? 1 : 0) + (hasTin ? 1 : 0);

  if (staff.role === 'Owner') {
    return {
      isComplete: true,
      isAllFourComplete: true,
      validCount: 4,
      coreMissingIds: [],
      missingIds: [],
      tinMissing: false,
      isExceptionAllowed: false,
      needsLoginReminder: false,
      missingHireDate: false,
      daysElapsed: 0,
      daysRemaining: STATUTORY_GRACE_DAYS,
      isWithinGrace: false,
      isOverdueHold: false,
      graceStartDate: staff.hire_date ?? staff.statutory_grace_started_at ?? null,
      deadlineDate: null,
      blockMessage: null
    };
  }

  const isCoreComplete = coreMissingIds.length === 0;
  const isAllFourComplete = missingIds.length === 0;
  const hasMinTwoIds = validCount >= STATUTORY_MIN_IDS_EXCEPTION;

  if (isCoreComplete || hasMinTwoIds) {
    return {
      isComplete: isCoreComplete,
      isAllFourComplete,
      validCount,
      coreMissingIds,
      missingIds,
      tinMissing,
      isExceptionAllowed: !isCoreComplete && hasMinTwoIds,
      needsLoginReminder: !isAllFourComplete && hasMinTwoIds,
      missingHireDate: false,
      daysElapsed: 0,
      daysRemaining: STATUTORY_GRACE_DAYS,
      isWithinGrace: false,
      isOverdueHold: false,
      graceStartDate: staff.hire_date ?? staff.statutory_grace_started_at ?? null,
      deadlineDate: null,
      blockMessage: null
    };
  }

  // Fewer than 2 valid statutory IDs: anchor 30-day grace strictly to verified hire_date
  const hireMs = parseIsoUtcMs(staff.hire_date);
  const graceMs = parseIsoUtcMs(staff.statutory_grace_started_at);
  const todayMs = parseIsoUtcMs(todayIso);

  if (hireMs === null) {
    const missingLabel = coreMissingIds.join(', ');
    return {
      isComplete: false,
      isAllFourComplete: false,
      validCount,
      coreMissingIds,
      missingIds,
      tinMissing,
      isExceptionAllowed: false,
      needsLoginReminder: false,
      missingHireDate: true,
      daysElapsed: STATUTORY_GRACE_DAYS + 1,
      daysRemaining: 0,
      isWithinGrace: false,
      isOverdueHold: true,
      graceStartDate: null,
      deadlineDate: null,
      blockMessage: `Time-clock suspended (Statutory Hold): ${validCount}/3 core government IDs on file (missing ${missingLabel}) and no verified hire date on record. Submit at least 2 valid government IDs in the Staff Portal to unlock punching (TIN is not required to punch).`
    };
  }

  // Use the earlier of hire_date and statutory_grace_started_at so activation can NEVER reset a tenured hire_date
  const effectiveStartMs = graceMs !== null && graceMs < hireMs ? graceMs : hireMs;
  const startIso = new Date(effectiveStartMs).toISOString().slice(0, 10);
  const daysElapsed =
    todayMs !== null ? Math.max(0, Math.floor((todayMs - effectiveStartMs) / 86_400_000)) : 0;
  const daysRemaining = Math.max(0, STATUTORY_GRACE_DAYS - daysElapsed);
  const deadlineDate = addDaysIso(startIso, STATUTORY_GRACE_DAYS);
  const isOverdueHold = daysElapsed > STATUTORY_GRACE_DAYS;
  const isWithinGrace = !isOverdueHold;

  const missingLabel = coreMissingIds.join(', ');
  const blockMessage = isOverdueHold
    ? `Time-clock suspended (Statutory Hold): Only ${validCount} valid government ID on file (missing ${missingLabel}) after the 30-day new-hire window (${daysElapsed} days since ${startIso}). Submit at least 2 valid government IDs in the Staff Portal to resume punching (TIN is not required to punch).`
    : null;

  return {
    isComplete: false,
    isAllFourComplete: false,
    validCount,
    coreMissingIds,
    missingIds,
    tinMissing,
    isExceptionAllowed: false,
    needsLoginReminder: false,
    missingHireDate: false,
    daysElapsed,
    daysRemaining,
    isWithinGrace,
    isOverdueHold,
    graceStartDate: startIso,
    deadlineDate,
    blockMessage
  };
}

export interface BirthdayCelebrant {
  staff: Staff;
  month: number;
  day: number;
  dateLabel: string;
  isToday: boolean;
  daysUntil: number; // 0 = today, >0 = upcoming this month, <0 = earlier this month
  relativeLabel: string;
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MONTH_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

export function getMonthTitle(todayIso: string): string {
  const parts = todayIso.split('-').map(Number);
  const monthIdx = (parts[1] ?? 1) - 1;
  return MONTH_LONG[monthIdx] ?? 'This Month';
}

/**
 * Returns active staff whose birthday falls in the same calendar month as `todayIso`.
 * Privacy-safe: exposes Month & Day only (never birth year or age).
 * Ordered: Today first -> upcoming days ascending -> earlier days this month ascending.
 */
export function getMonthlyBirthdayCelebrants(
  staffList: Staff[],
  todayIso: string,
  branchFilter?: string
): BirthdayCelebrant[] {
  const todayParts = todayIso.split('-').map(Number);
  const currentMonth = todayParts[1] ?? 1;
  const currentDay = todayParts[2] ?? 1;

  const celebrants: BirthdayCelebrant[] = [];

  for (const s of staffList) {
    if (s.account_status === 'Suspended') continue;
    if (branchFilter && branchFilter !== 'ALL' && s.branch !== branchFilter) continue;
    if (!s.birthdate || !/^\d{4}-\d{2}-\d{2}/.test(s.birthdate)) continue;

    const [, bMonth, bDay] = s.birthdate.slice(0, 10).split('-').map(Number);
    if (bMonth !== currentMonth || !bDay) continue;

    const diff = bDay - currentDay;
    const isToday = diff === 0;
    const dateLabel = `${MONTH_SHORT[bMonth - 1] ?? ''} ${bDay}`;
    let relativeLabel: string;
    if (isToday) relativeLabel = 'Celebrating Today';
    else if (diff === 1) relativeLabel = 'Tomorrow';
    else if (diff > 1) relativeLabel = `In ${diff} days`;
    else if (diff === -1) relativeLabel = 'Yesterday';
    else relativeLabel = `${Math.abs(diff)} days ago`;

    celebrants.push({
      staff: s,
      month: bMonth,
      day: bDay,
      dateLabel,
      isToday,
      daysUntil: diff,
      relativeLabel
    });
  }

  return celebrants.sort((a, b) => {
    const rank = (c: BirthdayCelebrant) => (c.isToday ? 0 : c.daysUntil > 0 ? 1 : 2);
    const rDiff = rank(a) - rank(b);
    if (rDiff !== 0) return rDiff;
    return a.day - b.day;
  });
}

export function canExportOfficialRecipePdf(role: string | null | undefined): boolean {
  if (!role) return false;
  return (RECIPE_OFFICIAL_EXPORT_ROLES as readonly string[]).includes(role);
}

export function isValidContactNumber(raw: string): boolean {
  const digits = raw.replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 13;
}

export function isValidEmailAddress(raw: string): boolean {
  const trimmed = raw.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed) && trimmed.length <= 120;
}

export function isValidBirthdate(iso: string, todayIso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return false;
  const [ty] = todayIso.split('-').map(Number);
  const age = ty - y;
  return age >= 16 && age <= 90;
}

export function isValidOwnerPin(pin: string): boolean {
  return /^\d{6}$/.test(pin.trim());
}

export type OwnerLiveStaffStatus =
  | 'ON_DUTY'
  | 'ON_BREAK'
  | 'TIMED_OUT'
  | 'ON_LEAVE'
  | 'STATUTORY_HOLD'
  | 'OFF_DUTY';

export function isLeaveActiveOnDate(leave: LeaveRequest, isoDate: string): boolean {
  if (leave.status !== 'Approved') return false;
  const start = (leave.start_date || '').slice(0, 10);
  const end = (leave.end_date || start).slice(0, 10);
  return Boolean(start && isoDate >= start && isoDate <= end);
}

export function getStaffLiveStatus(
  staff: Staff,
  shiftLogs: ShiftLog[],
  leaves: LeaveRequest[],
  todayIso: string
): { status: OwnerLiveStaffStatus; log: ShiftLog | null; leave: LeaveRequest | null } {
  const activeLeave = leaves.find((lv) => lv.emp_id === staff.emp_id && isLeaveActiveOnDate(lv, todayIso)) ?? null;
  if (activeLeave) {
    return { status: 'ON_LEAVE', log: null, leave: activeLeave };
  }

  const todayLog =
    shiftLogs.find((l) => l.emp_id === staff.emp_id && l.date === todayIso && !l.is_invalidated) ?? null;

  if (todayLog?.time_in) {
    if (todayLog.time_out) {
      return { status: 'TIMED_OUT', log: todayLog, leave: null };
    }
    if (todayLog.break_start && !todayLog.break_end) {
      return { status: 'ON_BREAK', log: todayLog, leave: null };
    }
    return { status: 'ON_DUTY', log: todayLog, leave: null };
  }

  const compliance = evaluateStatutoryCompliance(staff, todayIso);
  if (compliance.isOverdueHold) {
    return { status: 'STATUTORY_HOLD', log: null, leave: null };
  }

  return { status: 'OFF_DUTY', log: null, leave: null };
}

export interface OwnerSiteSnapshot {
  branch: string;
  regionCode: string;
  locationType: string;
  managerInCharge: {
    staff: Staff;
    liveStatus: OwnerLiveStaffStatus;
    isScheduledToday: boolean;
  } | null;
  totalStaff: number;
  scheduledToday: number;
  onDutyCount: number;
  onBreakCount: number;
  onLeaveCount: number;
  statutoryHoldCount: number;
  grossPayroll: number;
  netPayroll: number;
  unpaidPayroll: number;
  paidPayroll: number;
}

export function computeOwnerSiteSnapshots(input: {
  locations: Location[];
  staff: Staff[];
  shifts: Shift[];
  shiftLogs: ShiftLog[];
  timesheets: Timesheet[];
  leaves: LeaveRequest[];
  todayIso: string;
}): OwnerSiteSnapshot[] {
  const { locations, staff, shifts, shiftLogs, timesheets, leaves, todayIso } = input;

  return locations.map((loc) => {
    const branchStaff = staff.filter((s) => s.branch === loc.name && s.role !== 'Owner');
    const branchShiftsToday = shifts.filter((sh) => sh.branch === loc.name && sh.date === todayIso && !sh.is_standby);
    const scheduledIds = new Set(branchShiftsToday.map((s) => s.emp_id));

    let onDutyCount = 0;
    let onBreakCount = 0;
    let onLeaveCount = 0;
    let statutoryHoldCount = 0;

    const statusByEmp = new Map<string, OwnerLiveStaffStatus>();
    for (const s of branchStaff) {
      const live = getStaffLiveStatus(s, shiftLogs, leaves, todayIso);
      statusByEmp.set(s.emp_id, live.status);
      if (live.status === 'ON_DUTY') onDutyCount++;
      else if (live.status === 'ON_BREAK') onBreakCount++;
      else if (live.status === 'ON_LEAVE') onLeaveCount++;
      else if (live.status === 'STATUTORY_HOLD') statutoryHoldCount++;
    }

    // Identify Manager / OIC in charge for this site:
    // Priority: On-duty lead scheduled/at site -> Scheduled lead today -> Highest-priority assigned lead at site.
    const candidateLeads = branchStaff.filter((s) => SITE_LEAD_ROLE_PRIORITY[s.role] !== undefined);
    candidateLeads.sort((a, b) => {
      const aStatus = statusByEmp.get(a.emp_id) ?? 'OFF_DUTY';
      const bStatus = statusByEmp.get(b.emp_id) ?? 'OFF_DUTY';
      const aActive = aStatus === 'ON_DUTY' || aStatus === 'ON_BREAK' ? 0 : 1;
      const bActive = bStatus === 'ON_DUTY' || bStatus === 'ON_BREAK' ? 0 : 1;
      if (aActive !== bActive) return aActive - bActive;
      const aSched = scheduledIds.has(a.emp_id) ? 0 : 1;
      const bSched = scheduledIds.has(b.emp_id) ? 0 : 1;
      if (aSched !== bSched) return aSched - bSched;
      return (SITE_LEAD_ROLE_PRIORITY[a.role] ?? 99) - (SITE_LEAD_ROLE_PRIORITY[b.role] ?? 99);
    });

    const lead = candidateLeads[0] ?? null;
    const managerInCharge = lead
      ? {
          staff: lead,
          liveStatus: statusByEmp.get(lead.emp_id) ?? 'OFF_DUTY',
          isScheduledToday: scheduledIds.has(lead.emp_id)
        }
      : null;

    const branchTimesheets = timesheets.filter((t) => t.worked_branch === loc.name);
    let grossPayroll = 0;
    let netPayroll = 0;
    let unpaidPayroll = 0;
    let paidPayroll = 0;
    for (const ts of branchTimesheets) {
      grossPayroll += Number(ts.gross_pay) || 0;
      netPayroll += Number(ts.net_pay) || 0;
      if (ts.is_paid) paidPayroll += Number(ts.net_pay) || 0;
      else unpaidPayroll += Number(ts.net_pay) || 0;
    }

    return {
      branch: loc.name,
      regionCode: loc.region_code,
      locationType: loc.location_type,
      managerInCharge,
      totalStaff: branchStaff.length,
      scheduledToday: branchShiftsToday.length,
      onDutyCount,
      onBreakCount,
      onLeaveCount,
      statutoryHoldCount,
      grossPayroll: Math.round(grossPayroll * 100) / 100,
      netPayroll: Math.round(netPayroll * 100) / 100,
      unpaidPayroll: Math.round(unpaidPayroll * 100) / 100,
      paidPayroll: Math.round(paidPayroll * 100) / 100
    };
  });
}
