import type { Staff, Timesheet } from '../../types/database.types';
import {
  escapeCsvCell,
  normalizeBranchLabel,
  normalizeRoleLabel,
  type UnprocessedLoginRow
} from './FinancePayrollHelper';
import { safeNum } from './RegionalWageResolver';

export interface ThirteenthMonthInput {
  year: number;
  staff: Staff[];
  timesheets: Timesheet[];
  unprocessedRows?: UnprocessedLoginRow[];
  includeUnprocessedPreview?: boolean;
  decryptName: (raw: string) => string;
  referenceDateIso?: string;
}

export interface ThirteenthMonthEmployeeRow {
  empId: string;
  employeeName: string;
  role: string;
  branch: string;
  hireDate: string | null;
  workedShiftsCount: number;
  previewShiftsCount: number;
  distinctMonthsWorked: number;
  serviceDaysInYear: number;
  isEligible: boolean;
  eligibilityReason: string;
  finalizedBasicPayYtd: number;
  previewBasicPayYtd: number;
  totalBasicPayYtd: number;
  excludedEarningsYtd: number;
  proRataAccrual: number;
  accruedThirteenthMonth: number;
}

export interface ThirteenthMonthGroupSummary {
  key: string;
  headcount: number;
  eligibleCount: number;
  totalBasicPayYtd: number;
  excludedEarningsYtd: number;
  accruedLiability: number;
}

export interface ThirteenthMonthReport {
  year: number;
  includeUnprocessedPreview: boolean;
  rows: ThirteenthMonthEmployeeRow[];
  byBranch: ThirteenthMonthGroupSummary[];
  byRole: ThirteenthMonthGroupSummary[];
  totals: {
    headcount: number;
    eligibleCount: number;
    totalBasicPayYtd: number;
    excludedEarningsYtd: number;
    totalAccruedLiability: number;
  };
}

const round2 = (v: number): number => Math.round(safeNum(v) * 100) / 100;

function parseIsoUtc(iso?: string | null): Date | null {
  if (!iso || typeof iso !== 'string') return null;
  const trimmed = iso.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const [y, m, d] = trimmed.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(dt.getTime())) return null;
  return dt;
}

function getManilaTodayIso(): string {
  const now = new Date();
  return new Date(now.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/**
 * Extracts strictly basic worked salary from a Timesheet record under Philippine DOLE PD 851.
 * Formula: (reg_hrs * base_rate) - late_deduct - undertime_deduct, clamped >= 0.
 * Explicitly excludes OT pay, Night Differential, Holiday premium add-ons (> 1.0x),
 * cash allowances, and non-taxable deployment per diem.
 */
export function extractBasicPayFromTimesheet(ts: Timesheet): {
  basicPay: number;
  excludedEarnings: number;
} {
  const rawBasic =
    safeNum(ts.reg_hrs) * safeNum(ts.base_rate) -
    safeNum(ts.late_deduct) -
    safeNum(ts.undertime_deduct);
  const basicPay = Math.max(0, round2(rawBasic));
  const gross = Math.max(0, safeNum(ts.gross_pay));
  // Everything paid above basic salary (OT, ND, holiday premiums, allowances, deployment per diem)
  const excludedEarnings = Math.max(0, round2(gross - basicPay));
  return { basicPay, excludedEarnings };
}

/**
 * Extracts strictly basic worked salary from a completed unprocessed ShiftLog calculation.
 */
export function extractBasicPayFromUnprocessed(row: UnprocessedLoginRow): {
  basicPay: number;
  excludedEarnings: number;
} {
  if (!row.canCutoff || !row.computed) {
    return { basicPay: 0, excludedEarnings: 0 };
  }
  const c = row.computed;
  const rawBasic =
    safeNum(c.regHrs) * safeNum(row.effectiveBaseRate) -
    safeNum(c.lateDeduct) -
    safeNum(c.undertimeDeduct);
  const basicPay = Math.max(0, round2(rawBasic));
  const gross = Math.max(0, safeNum(row.estimatedGrossPay));
  const excludedEarnings = Math.max(0, round2(gross - basicPay));
  return { basicPay, excludedEarnings };
}

function computeServiceDaysInCalendarYear(
  hireDateIso: string | null | undefined,
  year: number,
  referenceDateIso: string
): number | null {
  const hireDt = parseIsoUtc(hireDateIso);
  if (!hireDt) return null;

  const yearStart = new Date(Date.UTC(year, 0, 1));
  const yearEnd = new Date(Date.UTC(year, 11, 31));
  const refDt = parseIsoUtc(referenceDateIso) ?? yearEnd;
  const effectiveEnd = refDt.getTime() < yearEnd.getTime() ? refDt : yearEnd;

  if (hireDt.getTime() > effectiveEnd.getTime()) return 0;
  const effectiveStart = hireDt.getTime() > yearStart.getTime() ? hireDt : yearStart;
  return Math.max(0, Math.floor((effectiveEnd.getTime() - effectiveStart.getTime()) / 86_400_000) + 1);
}

function groupRows(
  rows: ThirteenthMonthEmployeeRow[],
  keyFn: (row: ThirteenthMonthEmployeeRow) => string
): ThirteenthMonthGroupSummary[] {
  const map = new Map<string, ThirteenthMonthGroupSummary>();
  for (const row of rows) {
    const key = keyFn(row);
    const curr = map.get(key) ?? {
      key,
      headcount: 0,
      eligibleCount: 0,
      totalBasicPayYtd: 0,
      excludedEarningsYtd: 0,
      accruedLiability: 0
    };
    curr.headcount += 1;
    if (row.isEligible) curr.eligibleCount += 1;
    curr.totalBasicPayYtd = round2(curr.totalBasicPayYtd + row.totalBasicPayYtd);
    curr.excludedEarningsYtd = round2(curr.excludedEarningsYtd + row.excludedEarningsYtd);
    curr.accruedLiability = round2(curr.accruedLiability + row.accruedThirteenthMonth);
    map.set(key, curr);
  }
  return [...map.values()].sort(
    (a, b) => b.accruedLiability - a.accruedLiability || a.key.localeCompare(b.key)
  );
}

/**
 * Pure Philippine DOLE Presidential Decree No. 851 (PD 851) 13th Month Pay Engine.
 * - Computes Total Basic Salary Earned in the target calendar year / 12.
 * - Pro-rates automatically for employees with at least 1 month (~28+ service days) in the calendar year.
 * - Excludes OT, Night Differential, Holiday premiums, cash allowances, and non-taxable deployment per diem.
 */
export function computeThirteenthMonthReport(input: ThirteenthMonthInput): ThirteenthMonthReport {
  const yearPrefix = `${input.year}-`;
  const includePreview = Boolean(input.includeUnprocessedPreview);
  const referenceIso = input.referenceDateIso ?? getManilaTodayIso();

  const staffById = new Map(input.staff.map((s) => [s.emp_id, s]));

  interface Acc {
    empId: string;
    employeeName: string;
    role: string;
    branch: string;
    hireDate: string | null;
    workedShiftsCount: number;
    previewShiftsCount: number;
    monthsWorked: Set<string>;
    finalizedBasicPayYtd: number;
    previewBasicPayYtd: number;
    excludedEarningsYtd: number;
    timesheetDayKeys: Set<string>;
  }

  const accMap = new Map<string, Acc>();

  const ensureAcc = (empId: string, fallbackName?: string, fallbackRole?: string, fallbackBranch?: string): Acc => {
    const existing = accMap.get(empId);
    if (existing) return existing;
    const emp = staffById.get(empId);
    const created: Acc = {
      empId,
      employeeName: emp ? input.decryptName(emp.name) || emp.emp_id : (fallbackName || empId),
      role: normalizeRoleLabel(emp?.role ?? fallbackRole),
      branch: normalizeBranchLabel(emp?.branch ?? fallbackBranch),
      hireDate: emp?.hire_date ?? null,
      workedShiftsCount: 0,
      previewShiftsCount: 0,
      monthsWorked: new Set<string>(),
      finalizedBasicPayYtd: 0,
      previewBasicPayYtd: 0,
      excludedEarningsYtd: 0,
      timesheetDayKeys: new Set<string>()
    };
    accMap.set(empId, created);
    return created;
  };

  // Seed all active staff so employees with 0 recorded shifts still appear transparently
  for (const emp of input.staff) {
    ensureAcc(emp.emp_id);
  }

  // 1) Aggregate finalized/recorded timesheets for target calendar year
  for (const ts of input.timesheets) {
    if (!ts.date.startsWith(yearPrefix)) continue;
    const acc = ensureAcc(
      ts.emp_id,
      input.decryptName(ts.employee_name),
      ts.role,
      ts.worked_branch
    );
    const { basicPay, excludedEarnings } = extractBasicPayFromTimesheet(ts);
    acc.finalizedBasicPayYtd = round2(acc.finalizedBasicPayYtd + basicPay);
    acc.excludedEarningsYtd = round2(acc.excludedEarningsYtd + excludedEarnings);
    acc.workedShiftsCount += 1;
    acc.monthsWorked.add(ts.date.slice(0, 7));
    acc.timesheetDayKeys.add(`${ts.emp_id}::${ts.date}`);
  }

  // 2) Optionally fold in completed unprocessed shift logs not yet materialized in timesheets
  if (input.unprocessedRows && input.unprocessedRows.length > 0) {
    for (const row of input.unprocessedRows) {
      if (!row.canCutoff || !row.log.date.startsWith(yearPrefix)) continue;
      const dayKey = `${row.empId}::${row.log.date}`;
      const acc = ensureAcc(row.empId, row.employeeName, row.role, row.homeBranch);
      if (acc.timesheetDayKeys.has(dayKey)) continue;
      const { basicPay, excludedEarnings } = extractBasicPayFromUnprocessed(row);
      acc.previewBasicPayYtd = round2(acc.previewBasicPayYtd + basicPay);
      acc.previewShiftsCount += 1;
      if (includePreview) {
        acc.excludedEarningsYtd = round2(acc.excludedEarningsYtd + excludedEarnings);
        acc.monthsWorked.add(row.log.date.slice(0, 7));
      }
    }
  }

  const rows: ThirteenthMonthEmployeeRow[] = [];
  for (const acc of accMap.values()) {
    const totalBasicPayYtd = round2(
      acc.finalizedBasicPayYtd + (includePreview ? acc.previewBasicPayYtd : 0)
    );
    const serviceDays = computeServiceDaysInCalendarYear(acc.hireDate, input.year, referenceIso);
    const totalShifts = acc.workedShiftsCount + (includePreview ? acc.previewShiftsCount : 0);

    // PD 851: Entitled if employee has worked at least 1 month (>= 28 calendar days) in the year
    let isEligible = false;
    let eligibilityReason = 'No basic salary recorded yet';

    if (serviceDays !== null) {
      if (serviceDays >= 28 && totalBasicPayYtd > 0) {
        isEligible = true;
        eligibilityReason = 'PD 851 Eligible (≥ 1 mo service)';
      } else if (serviceDays >= 28 && totalBasicPayYtd === 0) {
        isEligible = true;
        eligibilityReason = 'Eligible — awaiting finalized basic pay';
      } else {
        isEligible = false;
        eligibilityReason = `Under 1 month service (${serviceDays}d in ${input.year})`;
      }
    } else if (totalShifts > 0 && totalBasicPayYtd > 0) {
      isEligible = true;
      eligibilityReason = 'Eligible (hire date not set)';
    }

    const proRataAccrual = round2(totalBasicPayYtd / 12);
    const accruedThirteenthMonth = isEligible ? proRataAccrual : 0;

    rows.push({
      empId: acc.empId,
      employeeName: acc.employeeName,
      role: acc.role,
      branch: acc.branch,
      hireDate: acc.hireDate,
      workedShiftsCount: acc.workedShiftsCount,
      previewShiftsCount: acc.previewShiftsCount,
      distinctMonthsWorked: acc.monthsWorked.size,
      serviceDaysInYear: serviceDays ?? 0,
      isEligible,
      eligibilityReason,
      finalizedBasicPayYtd: acc.finalizedBasicPayYtd,
      previewBasicPayYtd: acc.previewBasicPayYtd,
      totalBasicPayYtd,
      excludedEarningsYtd: acc.excludedEarningsYtd,
      proRataAccrual,
      accruedThirteenthMonth
    });
  }

  rows.sort(
    (a, b) =>
      b.accruedThirteenthMonth - a.accruedThirteenthMonth ||
      b.totalBasicPayYtd - a.totalBasicPayYtd ||
      a.employeeName.localeCompare(b.employeeName)
  );

  const byBranch = groupRows(rows, (r) => r.branch);
  const byRole = groupRows(rows, (r) => r.role);

  const totals = {
    headcount: rows.length,
    eligibleCount: rows.filter((r) => r.isEligible).length,
    totalBasicPayYtd: round2(rows.reduce((s, r) => s + r.totalBasicPayYtd, 0)),
    excludedEarningsYtd: round2(rows.reduce((s, r) => s + r.excludedEarningsYtd, 0)),
    totalAccruedLiability: round2(rows.reduce((s, r) => s + r.accruedThirteenthMonth, 0))
  };

  return {
    year: input.year,
    includeUnprocessedPreview: includePreview,
    rows,
    byBranch,
    byRole,
    totals
  };
}

/**
 * Generates a formula-injection-safe CSV audit export for Philippine DOLE PD 851 13th Month Pay.
 */
export function buildThirteenthMonthCsv(report: ThirteenthMonthReport): string {
  const headers = [
    'Calendar Year',
    'Employee ID',
    'Employee Name',
    'Role',
    'Branch',
    'Hire Date',
    'Finalized Shifts',
    'Preview Shifts',
    'PD 851 Eligible',
    'Eligibility Basis',
    'Finalized Basic Pay YTD (PHP)',
    'Preview Basic Pay YTD (PHP)',
    'Total Basic Pay Used (PHP)',
    'Excluded OT/ND/Holiday/PerDiem (PHP)',
    'Accrued 13th Month Pay (PHP)'
  ];

  const lines = report.rows.map((r) => [
    report.year,
    r.empId,
    r.employeeName,
    r.role,
    r.branch,
    r.hireDate ?? '',
    r.workedShiftsCount,
    report.includeUnprocessedPreview ? r.previewShiftsCount : 0,
    r.isEligible ? 'Yes' : 'No',
    r.eligibilityReason,
    r.finalizedBasicPayYtd.toFixed(2),
    (report.includeUnprocessedPreview ? r.previewBasicPayYtd : 0).toFixed(2),
    r.totalBasicPayYtd.toFixed(2),
    r.excludedEarningsYtd.toFixed(2),
    r.accruedThirteenthMonth.toFixed(2)
  ]);

  return [headers, ...lines].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
}
