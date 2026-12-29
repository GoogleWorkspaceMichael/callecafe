import { PayrollCalculator, toMinutes, type PayrollShiftResult } from './PayrollCalculator';
import { RegionalWageResolver, safeNum } from './RegionalWageResolver';
import { checkDoleHolidayEntitlement, findHolidayForDate } from './PhilippineHolidayCalendar';
import { isEarlyOutFullPayApproved } from '../attendance/ShiftLogHelper';
import { generateUuid } from '../../core/utils/deviceInfo';
import type {
  Holiday,
  LeaveRequest,
  Location,
  Shift,
  ShiftLog,
  Staff,
  Timesheet
} from '../../types/database.types';

export type UnprocessedReadiness =
  | 'READY'
  | 'EARLY_OUT_PENDING'
  | 'MISSING_TIME_OUT'
  | 'INVALIDATED';

export type CutoffDatePreset = 'ALL' | 'FIRST_HALF' | 'SECOND_HALF' | 'THIS_MONTH';

export interface UnprocessedLoginRow {
  log: ShiftLog;
  empId: string;
  employeeName: string;
  role: string;
  homeBranch: string;
  workedBranch: string;
  readiness: UnprocessedReadiness;
  readinessLabel: string;
  canCutoff: boolean;
  hasUnpaidTimesheet: boolean;
  unpaidTimesheetId: string | null;
  dayHoliday: Holiday | null;
  nextHoliday: Holiday | null;
  holidayEntitled: boolean;
  holidayEntitlementReason: string | null;
  earlyOutApproved: boolean;
  effectiveBaseRate: number;
  deploymentAllowance: number;
  computed: PayrollShiftResult | null;
  estimatedGrossPay: number;
  estimatedNetPay: number;
}

export interface PayrollDestinationSummary {
  key: string;
  headcount: number;
  shiftCount: number;
  totalHrs: number;
  grossPay: number;
  perDiem: number;
  deductions: number;
  netPay: number;
}

export interface PayrollCutoffBatchPayload {
  ready_log_ids: string[];
  unpaid_timesheet_ids: string[];
  branch_filter: string;
  role_filter: string;
  date_start: string;
  date_end: string;
  estimated_net_pay: number;
  pending_count: number;
}

const round2 = (v: number): number => Math.round(safeNum(v) * 100) / 100;

export function nextIsoDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, (m ?? 1) - 1, (d ?? 1) + 1)).toISOString().slice(0, 10);
}

export function normalizeBranchLabel(value?: string | null): string {
  return value?.trim() || 'Unassigned';
}

export function normalizeRoleLabel(value?: string | null): string {
  return value?.trim() || 'Unassigned';
}

export function getCutoffDatePresetRange(
  preset: CutoffDatePreset,
  referenceIso: string
): { start: string; end: string } {
  if (preset === 'ALL') return { start: '', end: '' };
  const [yRaw, mRaw] = referenceIso.split('-').map(Number);
  const year = Number.isFinite(yRaw) ? yRaw : new Date().getUTCFullYear();
  const month = Number.isFinite(mRaw) ? mRaw : new Date().getUTCMonth() + 1;
  const mm = String(month).padStart(2, '0');
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const lastDayStr = String(lastDay).padStart(2, '0');

  if (preset === 'FIRST_HALF') {
    // 1st Cutoff (ends on the 8th): 24th of previous month -> 8th of current month
    const prevMonthDt = new Date(Date.UTC(year, month - 2, 24));
    const start = prevMonthDt.toISOString().slice(0, 10);
    return { start, end: `${year}-${mm}-08` };
  }
  if (preset === 'SECOND_HALF') {
    // 2nd Cutoff (ends on the 23rd): 9th -> 23rd of current month (exact 15-day window)
    return { start: `${year}-${mm}-09`, end: `${year}-${mm}-23` };
  }
  return { start: `${year}-${mm}-01`, end: `${year}-${mm}-${lastDayStr}` };
}

export interface ActiveCutoffWindow {
  preset: 'FIRST_HALF' | 'SECOND_HALF';
  label: string;
  start: string;
  end: string;
  cutoffDate: string;
}

/**
 * Resolves the active Calle Cafe semi-monthly cutoff cycle (8th and 23rd) for a reference date:
 * - Days 1..8  -> Cutoff 1 (24th prev month – 8th current month)
 * - Days 9..23 -> Cutoff 2 (9th – 23rd current month)
 * - Days 24..31 -> Next month's Cutoff 1 (24th current month – 8th next month)
 */
export function getActiveCutoffWindow(referenceIso: string): ActiveCutoffWindow {
  const [yRaw, mRaw, dRaw] = referenceIso.split('-').map(Number);
  const year = Number.isFinite(yRaw) ? yRaw : new Date().getUTCFullYear();
  const month = Number.isFinite(mRaw) ? mRaw : new Date().getUTCMonth() + 1;
  const day = Number.isFinite(dRaw) ? dRaw : new Date().getUTCDate();
  const mm = String(month).padStart(2, '0');

  if (day <= 8) {
    const range = getCutoffDatePresetRange('FIRST_HALF', `${year}-${mm}-08`);
    return {
      preset: 'FIRST_HALF',
      label: 'Cutoff 1 (24th–8th)',
      start: range.start,
      end: range.end,
      cutoffDate: range.end
    };
  }

  if (day <= 23) {
    const range = getCutoffDatePresetRange('SECOND_HALF', `${year}-${mm}-23`);
    return {
      preset: 'SECOND_HALF',
      label: 'Cutoff 2 (9th–23rd)',
      start: range.start,
      end: range.end,
      cutoffDate: range.end
    };
  }

  const nextMonthDt = new Date(Date.UTC(year, month, 8));
  const nextCutoffEnd = nextMonthDt.toISOString().slice(0, 10);
  return {
    preset: 'FIRST_HALF',
    label: 'Cutoff 1 (24th–8th)',
    start: `${year}-${mm}-24`,
    end: nextCutoffEnd,
    cutoffDate: nextCutoffEnd
  };
}

export interface ClassifyUnprocessedInput {
  shiftLogs: ShiftLog[];
  timesheets: Timesheet[];
  staff: Staff[];
  locations: Location[];
  shifts: Shift[];
  leaves: LeaveRequest[];
  holidays: Holiday[];
  decryptName: (raw: string) => string;
  payrollCalculator?: PayrollCalculator;
  regionalWageResolver?: RegionalWageResolver;
}

/**
 * Classifies every attendance shift log that has NOT yet been finalized into a paid Timesheet.
 * Enforces DOLE holiday entitlement, GY midnight splits, HR-invalidated exclusion, and Early-Out status.
 */
export function classifyUnprocessedShiftLogs(input: ClassifyUnprocessedInput): UnprocessedLoginRow[] {
  const calc = input.payrollCalculator ?? new PayrollCalculator();
  const wageResolver = input.regionalWageResolver ?? new RegionalWageResolver();

  const staffMap = new Map(input.staff.map((s) => [s.emp_id, s]));
  const locMap = new Map(input.locations.map((l) => [l.name, l]));
  const paidKeys = new Set(
    input.timesheets.filter((t) => Boolean(t.is_paid)).map((t) => `${t.emp_id}::${t.date}`)
  );
  const unpaidTimesheetByKey = new Map<string, Timesheet>();
  for (const ts of input.timesheets) {
    if (!ts.is_paid) {
      unpaidTimesheetByKey.set(`${ts.emp_id}::${ts.date}`, ts);
    }
  }

  const rows: UnprocessedLoginRow[] = [];

  for (const log of input.shiftLogs) {
    const dayKey = `${log.emp_id}::${log.date}`;
    if (paidKeys.has(dayKey)) continue; // Already cut off & paid

    const emp = staffMap.get(log.emp_id);
    const homeBranch = normalizeBranchLabel(emp?.branch ?? log.branch);
    const workedBranch = normalizeBranchLabel(log.punched_in_branch ?? log.branch);
    const role = normalizeRoleLabel(emp?.role);
    const homeLoc = locMap.get(homeBranch);
    const workedLoc = locMap.get(workedBranch);
    const resolvedWage =
      homeLoc && workedLoc
        ? wageResolver.resolve(emp?.rate ?? workedLoc.base_rate, homeLoc, workedLoc)
        : { effectiveBaseRate: emp?.rate ?? workedLoc?.base_rate ?? 80.63, deploymentAllowance: 0 };

    const unpaidTs = unpaidTimesheetByKey.get(dayKey) ?? null;
    const employeeName = input.decryptName(log.employee_name) || log.emp_id;
    const earlyOutApproved = isEarlyOutFullPayApproved(log);
    const dayHoliday = findHolidayForDate(log.date, input.holidays);
    const entitlement = checkDoleHolidayEntitlement({
      empId: log.emp_id,
      holidayDate: log.date,
      holidayType: dayHoliday?.type ?? null,
      shifts: input.shifts,
      shiftLogs: input.shiftLogs,
      approvedLeaves: input.leaves,
      holidays: input.holidays,
      staffRestriction: emp?.restriction
    });

    if (log.is_invalidated) {
      rows.push({
        log,
        empId: log.emp_id,
        employeeName,
        role,
        homeBranch,
        workedBranch,
        readiness: 'INVALIDATED',
        readinessLabel: 'HR Invalidated (₱0)',
        canCutoff: false,
        hasUnpaidTimesheet: Boolean(unpaidTs),
        unpaidTimesheetId: unpaidTs?.id ?? null,
        dayHoliday,
        nextHoliday: null,
        holidayEntitled: false,
        holidayEntitlementReason: 'Excluded by HR invalidation',
        earlyOutApproved: false,
        effectiveBaseRate: resolvedWage.effectiveBaseRate,
        deploymentAllowance: 0,
        computed: null,
        estimatedGrossPay: 0,
        estimatedNetPay: 0
      });
      continue;
    }

    if (!log.time_in || !log.time_out) {
      rows.push({
        log,
        empId: log.emp_id,
        employeeName,
        role,
        homeBranch,
        workedBranch,
        readiness: 'MISSING_TIME_OUT',
        readinessLabel: log.time_in ? 'Missing Time Out' : 'Missing Time In',
        canCutoff: false,
        hasUnpaidTimesheet: Boolean(unpaidTs),
        unpaidTimesheetId: unpaidTs?.id ?? null,
        dayHoliday,
        nextHoliday: null,
        holidayEntitled: entitlement.entitled,
        holidayEntitlementReason: dayHoliday ? entitlement.reason : null,
        earlyOutApproved,
        effectiveBaseRate: resolvedWage.effectiveBaseRate,
        deploymentAllowance: resolvedWage.deploymentAllowance,
        computed: null,
        estimatedGrossPay: 0,
        estimatedNetPay: 0
      });
      continue;
    }

    const crossesMidnight = toMinutes(log.time_out) <= toMinutes(log.time_in);
    const nextDate = crossesMidnight ? nextIsoDate(log.date) : null;
    const nextHoliday = nextDate ? findHolidayForDate(nextDate, input.holidays) : null;
    const nextEntitlement = nextDate
      ? checkDoleHolidayEntitlement({
          empId: log.emp_id,
          holidayDate: nextDate,
          holidayType: nextHoliday?.type ?? null,
          shifts: input.shifts,
          shiftLogs: input.shiftLogs,
          approvedLeaves: input.leaves,
          holidays: input.holidays,
          staffRestriction: emp?.restriction
        })
      : null;

    const scheduledShift = input.shifts.find(
      (s) => s.emp_id === log.emp_id && s.date === log.date && !s.is_standby
    );

    const computed = calc.calculateShift({
      timeIn: log.time_in,
      timeOut: log.time_out,
      scheduledStart: scheduledShift?.start_time,
      breakStart: log.break_start,
      breakEnd: log.break_end,
      baseRate: resolvedWage.effectiveBaseRate,
      payType: emp?.pay_type ?? 'Hourly',
      allowance: 0,
      deploymentAllowance: resolvedWage.deploymentAllowance,
      otApproved: Boolean(unpaidTs?.ot_approved),
      undertimeForgiven: earlyOutApproved,
      holidayType: dayHoliday?.type ?? null,
      absentBeforeHoliday: dayHoliday?.type === 'Regular' ? !entitlement.entitled : false,
      nextDayHolidayType: nextHoliday?.type ?? null,
      absentBeforeNextDayHoliday:
        nextHoliday?.type === 'Regular' && nextEntitlement ? !nextEntitlement.entitled : false,
      isInvalidated: false
    });

    const isEarlyOutPending = Boolean(log.early_out_reason) && !earlyOutApproved;
    const readiness: UnprocessedReadiness = isEarlyOutPending ? 'EARLY_OUT_PENDING' : 'READY';

    rows.push({
      log,
      empId: log.emp_id,
      employeeName,
      role,
      homeBranch,
      workedBranch,
      readiness,
      readinessLabel: isEarlyOutPending ? 'Early Out (Rendered Hrs)' : 'Ready for Cutoff',
      canCutoff: true,
      hasUnpaidTimesheet: Boolean(unpaidTs),
      unpaidTimesheetId: unpaidTs?.id ?? null,
      dayHoliday,
      nextHoliday,
      holidayEntitled: entitlement.entitled,
      holidayEntitlementReason: dayHoliday ? entitlement.reason : null,
      earlyOutApproved,
      effectiveBaseRate: resolvedWage.effectiveBaseRate,
      deploymentAllowance: resolvedWage.deploymentAllowance,
      computed,
      estimatedGrossPay: unpaidTs ? safeNum(unpaidTs.gross_pay) : computed.grossPay,
      estimatedNetPay: unpaidTs ? safeNum(unpaidTs.net_pay) : computed.netPay
    });
  }

  return rows.sort(
    (a, b) =>
      b.log.date.localeCompare(a.log.date) ||
      a.workedBranch.localeCompare(b.workedBranch) ||
      a.employeeName.localeCompare(b.employeeName)
  );
}

/**
 * Converts a completed, non-invalidated UnprocessedLoginRow into a schema-exact Timesheet record.
 */
export function buildTimesheetFromUnprocessedRow(
  row: UnprocessedLoginRow,
  opts?: { isPaid?: boolean; id?: string }
): Timesheet | null {
  if (!row.canCutoff || !row.computed || !row.log.time_in || !row.log.time_out) return null;
  const c = row.computed;
  return {
    id: opts?.id ?? generateUuid(),
    emp_id: row.empId,
    employee_name: row.log.employee_name,
    role: row.role,
    worked_branch: row.workedBranch,
    date: row.log.date,
    time_in: row.log.time_in,
    time_out: row.log.time_out,
    reg_hrs: c.regHrs,
    ot_hrs: c.otHrs,
    base_rate: round2(row.effectiveBaseRate),
    allowance: 0,
    deployment_allowance: c.deploymentAllowance,
    nd_pay: c.ndPay,
    late_deduct: c.lateDeduct,
    undertime_deduct: c.undertimeDeduct,
    gross_pay: c.grossPay,
    sss_deduct: c.sssDeduct,
    phic_deduct: c.phicDeduct,
    hdmf_deduct: c.hdmfDeduct,
    net_pay: c.netPay,
    note: c.note,
    early_out_reason: row.log.early_out_reason ?? null,
    ot_approved: false,
    is_paid: opts?.isPaid ?? true
  };
}

function aggregateByDimension(
  timesheets: Timesheet[],
  keyFn: (ts: Timesheet) => string
): PayrollDestinationSummary[] {
  const buckets = new Map<
    string,
    {
      emps: Set<string>;
      shiftCount: number;
      totalHrs: number;
      grossPay: number;
      perDiem: number;
      deductions: number;
      netPay: number;
    }
  >();

  for (const ts of timesheets) {
    const key = keyFn(ts);
    const curr = buckets.get(key) ?? {
      emps: new Set<string>(),
      shiftCount: 0,
      totalHrs: 0,
      grossPay: 0,
      perDiem: 0,
      deductions: 0,
      netPay: 0
    };
    curr.emps.add(ts.emp_id);
    curr.shiftCount += 1;
    curr.totalHrs += safeNum(ts.reg_hrs) + safeNum(ts.ot_hrs);
    curr.grossPay += safeNum(ts.gross_pay);
    curr.perDiem += safeNum(ts.deployment_allowance);
    curr.deductions +=
      safeNum(ts.sss_deduct) +
      safeNum(ts.phic_deduct) +
      safeNum(ts.hdmf_deduct) +
      safeNum(ts.late_deduct) +
      safeNum(ts.undertime_deduct);
    curr.netPay += safeNum(ts.net_pay);
    buckets.set(key, curr);
  }

  return [...buckets.entries()]
    .map(([key, b]) => ({
      key,
      headcount: b.emps.size,
      shiftCount: b.shiftCount,
      totalHrs: round2(b.totalHrs),
      grossPay: round2(b.grossPay),
      perDiem: round2(b.perDiem),
      deductions: round2(b.deductions),
      netPay: round2(b.netPay)
    }))
    .sort((a, b) => b.netPay - a.netPay || a.key.localeCompare(b.key));
}

export function aggregateProcessedPayrollByBranch(
  timesheets: Timesheet[]
): PayrollDestinationSummary[] {
  return aggregateByDimension(timesheets, (ts) => normalizeBranchLabel(ts.worked_branch));
}

export function aggregateProcessedPayrollByRole(
  timesheets: Timesheet[]
): PayrollDestinationSummary[] {
  return aggregateByDimension(timesheets, (ts) => normalizeRoleLabel(ts.role));
}

export function buildPayrollCutoffPayload(input: {
  readyLogIds: string[];
  unpaidTimesheetIds: string[];
  branchFilter: string;
  roleFilter: string;
  dateStart: string;
  dateEnd: string;
  estimatedNetPay: number;
}): PayrollCutoffBatchPayload {
  const readyLogIds = Array.from(new Set(input.readyLogIds));
  const unpaidTimesheetIds = Array.from(new Set(input.unpaidTimesheetIds));
  return {
    ready_log_ids: readyLogIds,
    unpaid_timesheet_ids: unpaidTimesheetIds,
    branch_filter: input.branchFilter || 'ALL',
    role_filter: input.roleFilter || 'ALL',
    date_start: input.dateStart || '',
    date_end: input.dateEnd || '',
    estimated_net_pay: round2(input.estimatedNetPay),
    pending_count: Math.max(readyLogIds.length, unpaidTimesheetIds.length)
  };
}

export function parsePayrollCutoffPayload(
  payload: Record<string, unknown> | null | undefined
): PayrollCutoffBatchPayload | null {
  if (!payload || typeof payload !== 'object') return null;
  const readyLogIds = Array.isArray(payload.ready_log_ids)
    ? payload.ready_log_ids.filter((v): v is string => typeof v === 'string')
    : [];
  const unpaidTimesheetIds = Array.isArray(payload.unpaid_timesheet_ids)
    ? payload.unpaid_timesheet_ids.filter((v): v is string => typeof v === 'string')
    : [];
  const hasScopedBatch = readyLogIds.length > 0 || unpaidTimesheetIds.length > 0;
  if (!hasScopedBatch && typeof payload.pendingCount !== 'number' && typeof payload.pending_count !== 'number') {
    return null;
  }
  return {
    ready_log_ids: readyLogIds,
    unpaid_timesheet_ids: unpaidTimesheetIds,
    branch_filter: typeof payload.branch_filter === 'string' ? payload.branch_filter : 'ALL',
    role_filter: typeof payload.role_filter === 'string' ? payload.role_filter : 'ALL',
    date_start: typeof payload.date_start === 'string' ? payload.date_start : '',
    date_end: typeof payload.date_end === 'string' ? payload.date_end : '',
    estimated_net_pay: safeNum(payload.estimated_net_pay),
    pending_count: safeNum(payload.pending_count ?? payload.pendingCount)
  };
}

/**
 * Escapes CSV cells per RFC 4180 and neutralizes spreadsheet formula injection (=, +, -, @, tab, CR).
 */
export function escapeCsvCell(value: unknown): string {
  let str = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildProcessedPayrollCsv(
  timesheets: Timesheet[],
  decryptName: (raw: string) => string
): string {
  const headers = [
    'Date',
    'Employee ID',
    'Employee Name',
    'Role',
    'Destination Branch',
    'Time In',
    'Time Out',
    'Reg Hrs',
    'OT Hrs',
    'Eff. Rate',
    'ND Pay',
    'Per Diem',
    'Gross Pay',
    'SSS',
    'PhilHealth',
    'Pag-IBIG',
    'Late/Undertime',
    'Net Pay',
    'Note'
  ];

  const rows = timesheets.map((ts) => [
    ts.date,
    ts.emp_id,
    decryptName(ts.employee_name),
    normalizeRoleLabel(ts.role),
    normalizeBranchLabel(ts.worked_branch),
    ts.time_in,
    ts.time_out,
    safeNum(ts.reg_hrs).toFixed(2),
    safeNum(ts.ot_hrs).toFixed(2),
    safeNum(ts.base_rate).toFixed(2),
    safeNum(ts.nd_pay).toFixed(2),
    safeNum(ts.deployment_allowance).toFixed(2),
    safeNum(ts.gross_pay).toFixed(2),
    safeNum(ts.sss_deduct).toFixed(2),
    safeNum(ts.phic_deduct).toFixed(2),
    safeNum(ts.hdmf_deduct).toFixed(2),
    (safeNum(ts.late_deduct) + safeNum(ts.undertime_deduct)).toFixed(2),
    safeNum(ts.net_pay).toFixed(2),
    ts.note ?? ''
  ]);

  return [headers, ...rows].map((line) => line.map(escapeCsvCell).join(',')).join('\n');
}
