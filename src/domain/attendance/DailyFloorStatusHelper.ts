import type { LeaveRequest, Shift, ShiftLog, Staff } from '../../types/database.types';
import { toMinutes } from '../payroll/PayrollCalculator';
import { weekdayOfIso } from '../scheduling/AutoScheduleEngine';

export const LATE_GRACE_MINUTES = 15;
export const NO_SHOW_CUTOFF_MINUTES = 30;

export type TimeInCutoffStatus = 'ON_TIME' | 'LATE' | 'NO_SHOW_BLOCKED';

export interface TimeInCutoffEvaluation {
  allowed: boolean;
  status: TimeInCutoffStatus;
  lateMinutes: number;
  hrNote: string;
  reason: string;
}

export type DailyFloorStatusKey =
  | 'ON_TIME'
  | 'LATE'
  | 'ON_BREAK'
  | 'BREAK_IN'
  | 'TIMED_OUT'
  | 'UPCOMING'
  | 'NO_SHOW'
  | 'ON_LEAVE'
  | 'REST_DAY';

export type KioskOperationalStatusKey =
  | 'ON_BREAK'
  | 'BREAK_IN'
  | 'TIMED_OUT'
  | 'LATE'
  | 'NO_SHOW'
  | 'REST_DAY';

export const KIOSK_OPERATIONAL_STATUSES: ReadonlySet<DailyFloorStatusKey> = new Set<DailyFloorStatusKey>([
  'ON_BREAK',
  'BREAK_IN',
  'TIMED_OUT',
  'LATE',
  'NO_SHOW',
  'REST_DAY'
]);

export type LeaveBadgeCode = 'VL' | 'SL' | 'UNPLANNED' | 'EMERGENCY' | 'FLEXI' | 'SCHED';

export interface DailyFloorEmployeeRow {
  emp_id: string;
  employee_name: string;
  role: string;
  home_branch: string;
  active_branch: string;
  status: DailyFloorStatusKey;
  status_label: string;
  scheduled_start: string | null;
  scheduled_end: string | null;
  time_in: string | null;
  break_start: string | null;
  break_end: string | null;
  time_out: string | null;
  late_minutes: number;
  was_late: boolean;
  leave_code: Exclude<LeaveBadgeCode, 'SCHED'> | null;
  leave_type: LeaveRequest['type'] | null;
  rest_reason: string | null;
  shift_log: ShiftLog | null;
}

export interface DailyFloorSummaryCounts {
  total: number;
  scheduled: number;
  onTime: number;
  late: number;
  onBreak: number;
  breakIn: number;
  timedOut: number;
  upcoming: number;
  noShow: number;
  onLeave: number;
  onLeaveVl: number;
  onLeaveSl: number;
  restDay: number;
}

export interface CalendarGridCell {
  date: string;
  day: number;
  inMonth: boolean;
  isWeekend: boolean;
}

/**
 * Signed minutes elapsed past a scheduled start time.
 * Handles overnight/graveyard wraparound (e.g. scheduled 23:00, punch 00:20 -> +80m;
 * scheduled 00:00, punch 23:50 -> -10m early).
 */
export function computeMinutesPastShiftStart(scheduledStartHHMM: string, actualOrNowHHMM: string): number {
  const schedMin = toMinutes(scheduledStartHHMM);
  const actualMin = toMinutes(actualOrNowHHMM);
  let diff = actualMin - schedMin;

  if (schedMin >= 18 * 60 && actualMin < 10 * 60) {
    diff += 24 * 60;
  } else if (schedMin < 6 * 60 && actualMin >= 20 * 60) {
    diff -= 24 * 60;
  }
  return diff;
}

/**
 * Enforces Calle Cafe attendance timing rules:
 * - 0–15 min past scheduled start -> ON_TIME (allowed)
 * - 16–30 min past scheduled start -> LATE (allowed, tagged Late +Xm)
 * - >30 min past scheduled start -> NO_SHOW_BLOCKED (hard-blocked from Time In)
 */
export function evaluateTimeInCutoff(
  scheduledStartHHMM: string,
  actualTimeInHHMM: string
): TimeInCutoffEvaluation {
  const rawDiff = computeMinutesPastShiftStart(scheduledStartHHMM, actualTimeInHHMM);
  const lateMinutes = Math.max(0, rawDiff);

  if (lateMinutes <= LATE_GRACE_MINUTES) {
    return {
      allowed: true,
      status: 'ON_TIME',
      lateMinutes,
      hrNote: 'Valid',
      reason: ''
    };
  }

  if (lateMinutes <= NO_SHOW_CUTOFF_MINUTES) {
    return {
      allowed: true,
      status: 'LATE',
      lateMinutes,
      hrNote: `Late (+${lateMinutes}m)`,
      reason: `Clocked in ${lateMinutes} min past scheduled start (${LATE_GRACE_MINUTES}-min grace exceeded).`
    };
  }

  return {
    allowed: false,
    status: 'NO_SHOW_BLOCKED',
    lateMinutes,
    hrNote: 'SHIFT_FORFEITED',
    reason: `Clock-in blocked: ${lateMinutes} min past scheduled ${scheduledStartHHMM} shift start (30-min No-Show cutoff exceeded).`
  };
}

export const EARLY_OUT_THRESHOLD_MINUTES = 15;

export interface EarlyTimeOutEvaluation {
  isEarly: boolean;
  remainingMinutes: number;
  formattedRemaining: string;
  scheduledEndHHMM: string;
}

export function formatMinutesDuration(totalMinutes: number): string {
  const mins = Math.max(0, Math.round(totalMinutes));
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  if (hrs === 0) return `${rem}m`;
  if (rem === 0) return `${hrs}h`;
  return `${hrs}h ${String(rem).padStart(2, '0')}m`;
}

/**
 * Evaluates whether an attempted Time Out is 15+ minutes before the scheduled shift end.
 * Properly handles overnight/graveyard shifts crossing midnight (e.g., 22:00–07:00).
 */
export function evaluateEarlyTimeOut(
  scheduledStartHHMM: string,
  scheduledEndHHMM: string,
  actualTimeOutHHMM: string
): EarlyTimeOutEvaluation {
  const schedStart = toMinutes(scheduledStartHHMM);
  let schedEnd = toMinutes(scheduledEndHHMM);
  const isOvernight = schedEnd <= schedStart;
  if (isOvernight) schedEnd += 24 * 60;

  let actualOut = toMinutes(actualTimeOutHHMM);
  if (isOvernight && actualOut < schedStart - 120) {
    actualOut += 24 * 60;
  }

  const remainingMinutes = Math.max(0, schedEnd - actualOut);
  return {
    isEarly: remainingMinutes >= EARLY_OUT_THRESHOLD_MINUTES,
    remainingMinutes,
    formattedRemaining: formatMinutesDuration(remainingMinutes),
    scheduledEndHHMM
  };
}

export function formatLeaveCode(type: LeaveRequest['type']): LeaveBadgeCode {
  switch (type) {
    case 'Vacation':
      return 'VL';
    case 'Sick':
      return 'SL';
    case 'Unplanned':
      return 'UNPLANNED';
    case 'Emergency':
      return 'EMERGENCY';
    case 'Flexi-Shift':
      return 'FLEXI';
    case 'Schedule Request':
      return 'SCHED';
  }
}

export function formatLeaveShortLabel(type: LeaveRequest['type']): string {
  switch (type) {
    case 'Vacation':
      return 'On Leave (VL)';
    case 'Sick':
      return 'On Leave (SL)';
    case 'Unplanned':
      return 'On Leave (Unplanned)';
    case 'Emergency':
      return 'On Leave (Emergency)';
    case 'Flexi-Shift':
      return 'Flexi-Shift';
    case 'Schedule Request':
      return 'Approved Day Off';
  }
}

export function findApprovedFullLeaveForDate(
  leaves: LeaveRequest[],
  empId: string,
  isoDate: string
): LeaveRequest | null {
  return (
    leaves.find(
      (l) =>
        l.emp_id === empId &&
        l.status === 'Approved' &&
        l.type !== 'Schedule Request' &&
        l.duration === 'Full' &&
        l.start_date <= isoDate &&
        l.end_date >= isoDate
    ) ?? null
  );
}

export function findApprovedDayOffForDate(
  leaves: LeaveRequest[],
  empId: string,
  isoDate: string
): LeaveRequest | null {
  return (
    leaves.find(
      (l) =>
        l.emp_id === empId &&
        l.status === 'Approved' &&
        l.type === 'Schedule Request' &&
        l.duration === 'Rest Day' &&
        l.start_date <= isoDate &&
        l.end_date >= isoDate
    ) ?? null
  );
}

const STATUS_SORT_ORDER: Record<DailyFloorStatusKey, number> = {
  NO_SHOW: 0,
  LATE: 1,
  ON_BREAK: 2,
  BREAK_IN: 3,
  ON_TIME: 4,
  UPCOMING: 5,
  ON_LEAVE: 6,
  TIMED_OUT: 7,
  REST_DAY: 8
};

export function buildDailyBranchFloorStatus(params: {
  date: string;
  nowHHMM: string;
  todayIso: string;
  staff: Staff[];
  shifts: Shift[];
  shiftLogs: ShiftLog[];
  leaves: LeaveRequest[];
  branchFilter?: string; // 'ALL' or specific branch name
}): { rows: DailyFloorEmployeeRow[]; summary: DailyFloorSummaryCounts } {
  const { date, nowHHMM, todayIso, staff, shifts, shiftLogs, leaves, branchFilter = 'ALL' } = params;
  const isToday = date === todayIso;
  const isPastDate = date < todayIso;
  const weekday = weekdayOfIso(date);

  const dayShiftsByEmp = new Map<string, Shift>();
  for (const sh of shifts) {
    if (sh.date !== date || sh.is_standby) continue;
    if (!dayShiftsByEmp.has(sh.emp_id)) {
      dayShiftsByEmp.set(sh.emp_id, sh);
    }
  }

  const dayLogsByEmp = new Map<string, ShiftLog>();
  for (const lg of shiftLogs) {
    if (lg.date !== date) continue;
    const prev = dayLogsByEmp.get(lg.emp_id);
    if (!prev || (!prev.time_in && lg.time_in)) {
      dayLogsByEmp.set(lg.emp_id, lg);
    }
  }

  const rows: DailyFloorEmployeeRow[] = [];

  for (const member of staff) {
    if (member.is_locked) continue;

    const shift = dayShiftsByEmp.get(member.emp_id) ?? null;
    const log = dayLogsByEmp.get(member.emp_id) ?? null;
    const activeBranch = log?.punched_in_branch ?? shift?.branch ?? member.branch;

    if (branchFilter !== 'ALL') {
      const matchesBranch =
        member.branch === branchFilter ||
        shift?.branch === branchFilter ||
        log?.punched_in_branch === branchFilter ||
        log?.branch === branchFilter;
      if (!matchesBranch) continue;
    }

    const approvedLeave = findApprovedFullLeaveForDate(leaves, member.emp_id, date);
    const approvedDayOff = findApprovedDayOffForDate(leaves, member.emp_id, date);

    let status: DailyFloorStatusKey;
    let statusLabel: string;
    let lateMinutes = 0;
    let wasLate = false;
    let leaveCode: Exclude<LeaveBadgeCode, 'SCHED'> | null = null;
    let leaveType: LeaveRequest['type'] | null = null;
    let restReason: string | null = null;

    if (log && log.is_invalidated) {
      status = 'NO_SHOW';
      statusLabel = log.hr_note === 'SHIFT_FORFEITED' ? 'No-Show (Forfeited)' : 'Invalid / Excluded';
      if (shift && log.time_in) {
        lateMinutes = Math.max(0, computeMinutesPastShiftStart(shift.start_time, log.time_in));
      }
      wasLate = lateMinutes > LATE_GRACE_MINUTES;
    } else if (log && log.time_in) {
      if (shift) {
        const evalRes = evaluateTimeInCutoff(shift.start_time, log.time_in);
        lateMinutes = evalRes.lateMinutes;
        wasLate = evalRes.status === 'LATE' || evalRes.status === 'NO_SHOW_BLOCKED';
      }

      if (log.time_out) {
        status = 'TIMED_OUT';
        statusLabel = wasLate ? `Timed Out (Late +${lateMinutes}m)` : 'Timed Out';
      } else if (log.break_start && !log.break_end) {
        status = 'ON_BREAK';
        statusLabel = wasLate ? `On Break (Late +${lateMinutes}m)` : 'On Break';
      } else if (log.break_start && log.break_end) {
        status = 'BREAK_IN';
        statusLabel = wasLate ? `Break In (Late +${lateMinutes}m)` : 'Break In';
      } else if (wasLate) {
        status = 'LATE';
        statusLabel = `Late (+${lateMinutes}m)`;
      } else {
        status = 'ON_TIME';
        statusLabel = 'Logged In';
      }
    } else if (approvedLeave) {
      status = 'ON_LEAVE';
      const code = formatLeaveCode(approvedLeave.type);
      leaveCode = code === 'SCHED' ? null : code;
      leaveType = approvedLeave.type;
      statusLabel = formatLeaveShortLabel(approvedLeave.type);
    } else if (shift) {
      if (isPastDate) {
        status = 'NO_SHOW';
        statusLabel = 'No-Show (Missed Shift)';
      } else if (isToday) {
        const elapsed = computeMinutesPastShiftStart(shift.start_time, nowHHMM);
        if (elapsed > NO_SHOW_CUTOFF_MINUTES) {
          status = 'NO_SHOW';
          lateMinutes = elapsed;
          wasLate = true;
          statusLabel = `No-Show (+${elapsed}m · Blocked)`;
        } else if (elapsed > LATE_GRACE_MINUTES) {
          status = 'LATE';
          lateMinutes = elapsed;
          wasLate = true;
          statusLabel = `Late · Not In (+${elapsed}m)`;
        } else {
          status = 'UPCOMING';
          statusLabel = 'Not Logged In Yet';
        }
      } else {
        status = 'UPCOMING';
        statusLabel = 'Scheduled';
      }
    } else {
      status = 'REST_DAY';
      if (approvedDayOff) {
        restReason = 'Approved Day Off';
      } else if (member.restriction && member.restriction !== 'None' && member.restriction.toLowerCase() === weekday.toLowerCase()) {
        restReason = `Rest Day (${member.restriction})`;
      } else {
        restReason = 'Rest Day';
      }
      statusLabel = restReason;
    }

    rows.push({
      emp_id: member.emp_id,
      employee_name: member.name,
      role: shift?.role ?? member.role,
      home_branch: member.branch,
      active_branch: activeBranch,
      status,
      status_label: statusLabel,
      scheduled_start: shift?.start_time ?? null,
      scheduled_end: shift?.end_time ?? null,
      time_in: log?.time_in ?? null,
      break_start: log?.break_start ?? null,
      break_end: log?.break_end ?? null,
      time_out: log?.time_out ?? null,
      late_minutes: lateMinutes,
      was_late: wasLate,
      leave_code: leaveCode,
      leave_type: leaveType,
      rest_reason: restReason,
      shift_log: log
    });
  }

  rows.sort((a, b) => {
    const orderDiff = STATUS_SORT_ORDER[a.status] - STATUS_SORT_ORDER[b.status];
    if (orderDiff !== 0) return orderDiff;
    return a.emp_id.localeCompare(b.emp_id);
  });

  const summary: DailyFloorSummaryCounts = {
    total: rows.length,
    scheduled: rows.filter((r) => Boolean(r.scheduled_start)).length,
    onTime: rows.filter((r) => r.status === 'ON_TIME').length,
    late: rows.filter((r) => r.status === 'LATE').length,
    onBreak: rows.filter((r) => r.status === 'ON_BREAK').length,
    breakIn: rows.filter((r) => r.status === 'BREAK_IN').length,
    timedOut: rows.filter((r) => r.status === 'TIMED_OUT').length,
    upcoming: rows.filter((r) => r.status === 'UPCOMING').length,
    noShow: rows.filter((r) => r.status === 'NO_SHOW').length,
    onLeave: rows.filter((r) => r.status === 'ON_LEAVE').length,
    onLeaveVl: rows.filter((r) => r.status === 'ON_LEAVE' && r.leave_code === 'VL').length,
    onLeaveSl: rows.filter((r) => r.status === 'ON_LEAVE' && r.leave_code === 'SL').length,
    restDay: rows.filter((r) => r.status === 'REST_DAY').length
  };

  return { rows, summary };
}

/**
 * Privacy-filtered Kiosk operational view:
 * Shows ONLY Rest Day, On Break, Break In, Timed Out, Late, and No-Show.
 * Explicitly omits personal VL / SL leave statuses on shared store tablets.
 */
export function filterKioskOperationalRows(rows: DailyFloorEmployeeRow[]): DailyFloorEmployeeRow[] {
  return rows.filter((r) => KIOSK_OPERATIONAL_STATUSES.has(r.status));
}

/**
 * Pure UTC Sun–Sat calendar month grid generator (35 or 42 cells).
 * Shared by both the Philippine Holiday Calendar and the HR Leave Requests Calendar.
 */
export function buildCalendarMonthGrid(year: number, month0To11: number): CalendarGridCell[] {
  const firstOfMonth = new Date(Date.UTC(year, month0To11, 1));
  const startDow = firstOfMonth.getUTCDay(); // 0 = Sunday .. 6 = Saturday
  const daysInMonth = new Date(Date.UTC(year, month0To11 + 1, 0)).getUTCDate();
  const totalCells = startDow + daysInMonth > 35 ? 42 : 35;

  const cells: CalendarGridCell[] = [];
  for (let i = 0; i < totalCells; i++) {
    const dt = new Date(Date.UTC(year, month0To11, 1 - startDow + i));
    const y = dt.getUTCFullYear();
    const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const d = String(dt.getUTCDate()).padStart(2, '0');
    const dow = dt.getUTCDay();
    cells.push({
      date: `${y}-${m}-${d}`,
      day: dt.getUTCDate(),
      inMonth: dt.getUTCFullYear() === year && dt.getUTCMonth() === month0To11,
      isWeekend: dow === 0 || dow === 6
    });
  }
  return cells;
}

/**
 * Expands a leave request into every YYYY-MM-DD date within the target month (inclusive).
 */
export function expandLeaveDatesInMonth(
  leave: Pick<LeaveRequest, 'start_date' | 'end_date'>,
  year: number,
  month0To11: number
): string[] {
  if (!leave.start_date) return [];
  const startStr = leave.start_date;
  const endStr = leave.end_date && leave.end_date >= startStr ? leave.end_date : startStr;

  const monthStart = `${year}-${String(month0To11 + 1).padStart(2, '0')}-01`;
  const lastDay = new Date(Date.UTC(year, month0To11 + 1, 0)).getUTCDate();
  const monthEnd = `${year}-${String(month0To11 + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

  if (endStr < monthStart || startStr > monthEnd) return [];

  const clampedStart = startStr < monthStart ? monthStart : startStr;
  const clampedEnd = endStr > monthEnd ? monthEnd : endStr;

  const [sy, sm, sd] = clampedStart.split('-').map(Number);
  const [ey, em, ed] = clampedEnd.split('-').map(Number);
  const startDt = new Date(Date.UTC(sy, (sm ?? 1) - 1, sd ?? 1));
  const endDt = new Date(Date.UTC(ey, (em ?? 1) - 1, ed ?? 1));

  const dates: string[] = [];
  for (let cur = new Date(startDt); cur <= endDt; cur.setUTCDate(cur.getUTCDate() + 1)) {
    dates.push(cur.toISOString().slice(0, 10));
  }
  return dates;
}
