import type { Timesheet } from '../../types/database.types';
import { safeNum } from './RegionalWageResolver';
import {
  isThirteenthMonthPayoutTimesheet,
  parseThirteenthMonthPayoutNote
} from './ThirteenthMonthEngine';

export interface CutoffWindow {
  key: string;
  label: string;
  shortLabel: string;
  periodStart: string;
  periodEnd: string;
  cutoffNumber: 1 | 2;
}

export interface CutoffPayslipSummary {
  id: string;
  kind: 'CUTOFF' | 'THIRTEENTH_MONTH' | 'SINGLE_SHIFT';
  empId: string;
  employeeName: string;
  role: string;
  workedBranch: string;
  periodLabel: string;
  shortLabel: string;
  periodStart: string;
  periodEnd: string;
  sortDate: string;
  cutoffNumber?: 1 | 2;
  thirteenthMonthYear?: number;
  releaseNote?: string | null;
  shiftCount: number;
  regHrs: number;
  otHrs: number;
  basePay: number;
  otPay: number;
  ndPay: number;
  allowance: number;
  deploymentAllowance: number;
  lateDeduct: number;
  undertimeDeduct: number;
  sssDeduct: number;
  phicDeduct: number;
  hdmfDeduct: number;
  grossPay: number;
  totalDeductions: number;
  netPay: number;
  isPaid: boolean;
  shifts: Timesheet[];
}

const MONTH_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
] as const;

const round2 = (v: number): number => Math.round(safeNum(v) * 100) / 100;
const pad2 = (n: number): string => String(n).padStart(2, '0');

function formatIsoShort(iso: string, includeYear = false): string {
  const parts = iso.slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return iso;
  const [y, m, d] = parts;
  const mon = MONTH_SHORT[(m - 1 + 12) % 12] ?? 'Jan';
  return includeYear ? `${mon} ${d}, ${y}` : `${mon} ${d}`;
}

/**
 * Maps any YYYY-MM-DD date to Calle Cafe's official semi-monthly payroll cutoff:
 * - Cutoff 1: 24th of previous/current month through 8th of next/current month
 * - Cutoff 2: 9th through 23rd of the same month
 */
export function resolveCutoffWindowForDate(dateIso: string): CutoffWindow {
  const clean = dateIso.trim().slice(0, 10);
  const parts = clean.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return {
      key: `C2-${clean}`,
      label: `${clean} · Payroll Cutoff`,
      shortLabel: clean,
      periodStart: clean,
      periodEnd: clean,
      cutoffNumber: 2
    };
  }
  const [year, month, day] = parts;

  if (day >= 9 && day <= 23) {
    const periodStart = `${year}-${pad2(month)}-09`;
    const periodEnd = `${year}-${pad2(month)}-23`;
    const shortLabel = `${formatIsoShort(periodStart)} – ${formatIsoShort(periodEnd, true)}`;
    return {
      key: `C2-${year}-${pad2(month)}`,
      label: `${shortLabel} · Cutoff 2`,
      shortLabel,
      periodStart,
      periodEnd,
      cutoffNumber: 2
    };
  }

  let startYear = year;
  let startMonth = month;
  let endYear = year;
  let endMonth = month;

  if (day >= 24) {
    endMonth = month === 12 ? 1 : month + 1;
    endYear = month === 12 ? year + 1 : year;
  } else {
    // day 1..8 belongs to Cutoff 1 that opened on the 24th of the prior month
    startMonth = month === 1 ? 12 : month - 1;
    startYear = month === 1 ? year - 1 : year;
  }

  const periodStart = `${startYear}-${pad2(startMonth)}-24`;
  const periodEnd = `${endYear}-${pad2(endMonth)}-08`;
  const shortLabel =
    startYear === endYear
      ? `${formatIsoShort(periodStart)} – ${formatIsoShort(periodEnd, true)}`
      : `${formatIsoShort(periodStart, true)} – ${formatIsoShort(periodEnd, true)}`;

  return {
    key: `C1-${endYear}-${pad2(endMonth)}`,
    label: `${shortLabel} · Cutoff 1`,
    shortLabel,
    periodStart,
    periodEnd,
    cutoffNumber: 1
  };
}

function computeTimesheetParts(ts: Timesheet) {
  const regHrs = round2(safeNum(ts.reg_hrs));
  const otHrs = ts.ot_approved ? round2(safeNum(ts.ot_hrs)) : 0;
  const basePay = round2(regHrs * safeNum(ts.base_rate));
  const otPay = ts.ot_approved ? round2(otHrs * safeNum(ts.base_rate) * 1.25) : 0;
  const ndPay = round2(safeNum(ts.nd_pay));
  const allowance = round2(safeNum(ts.allowance));
  const deploymentAllowance = round2(safeNum(ts.deployment_allowance));
  const lateDeduct = round2(safeNum(ts.late_deduct));
  const undertimeDeduct = round2(safeNum(ts.undertime_deduct));
  const sssDeduct = round2(safeNum(ts.sss_deduct));
  const phicDeduct = round2(safeNum(ts.phic_deduct));
  const hdmfDeduct = round2(safeNum(ts.hdmf_deduct));
  const grossPay = round2(safeNum(ts.gross_pay));
  const totalDeductions = round2(lateDeduct + undertimeDeduct + sssDeduct + phicDeduct + hdmfDeduct);
  const netPay = round2(safeNum(ts.net_pay));

  return {
    regHrs,
    otHrs,
    basePay,
    otPay,
    ndPay,
    allowance,
    deploymentAllowance,
    lateDeduct,
    undertimeDeduct,
    sssDeduct,
    phicDeduct,
    hdmfDeduct,
    grossPay,
    totalDeductions,
    netPay
  };
}

/**
 * Wraps a single Timesheet record (regular shift or 13th month payout) into a
 * CutoffPayslipSummary so PayslipModal renders a single unified modern layout.
 */
export function buildSingleShiftPayslipSummary(
  ts: Timesheet,
  resolvedName?: string
): CutoffPayslipSummary {
  const employeeName = (resolvedName && resolvedName.trim()) || ts.employee_name || ts.emp_id;
  if (isThirteenthMonthPayoutTimesheet(ts)) {
    const parsed = parseThirteenthMonthPayoutNote(ts.note);
    const year = parsed?.year ?? Number(ts.date.slice(0, 4));
    const releaseNote = parsed?.label ?? `FY ${year} 13th Month Pay`;
    const amount = round2(safeNum(ts.net_pay || ts.gross_pay));
    return {
      id: ts.id,
      kind: 'THIRTEENTH_MONTH',
      empId: ts.emp_id,
      employeeName,
      role: ts.role,
      workedBranch: ts.worked_branch,
      periodLabel: `FY ${year} · 13th Month Pay (PD 851)`,
      shortLabel: `FY ${year} 13th Month`,
      periodStart: ts.date,
      periodEnd: ts.date,
      sortDate: ts.date,
      thirteenthMonthYear: year,
      releaseNote,
      shiftCount: 0,
      regHrs: 0,
      otHrs: 0,
      basePay: amount,
      otPay: 0,
      ndPay: 0,
      allowance: 0,
      deploymentAllowance: 0,
      lateDeduct: 0,
      undertimeDeduct: 0,
      sssDeduct: 0,
      phicDeduct: 0,
      hdmfDeduct: 0,
      grossPay: amount,
      totalDeductions: 0,
      netPay: amount,
      isPaid: Boolean(ts.is_paid),
      shifts: [ts]
    };
  }

  const p = computeTimesheetParts(ts);
  return {
    id: ts.id,
    kind: 'SINGLE_SHIFT',
    empId: ts.emp_id,
    employeeName,
    role: ts.role,
    workedBranch: ts.worked_branch,
    periodLabel: `${formatIsoShort(ts.date, true)} · Shift Statement`,
    shortLabel: formatIsoShort(ts.date, true),
    periodStart: ts.date,
    periodEnd: ts.date,
    sortDate: ts.date,
    shiftCount: 1,
    ...p,
    isPaid: Boolean(ts.is_paid),
    shifts: [ts]
  };
}

/**
 * Groups finalized (paid) timesheets into Calle Cafe's semi-monthly cutoff payslips
 * (Cutoff 1: 24th–8th, Cutoff 2: 9th–23rd), keeping 13th Month Pay payouts as
 * standalone official payslips sorted newest-first.
 */
export function groupPaidTimesheetsIntoCutoffPayslips(
  timesheets: Timesheet[],
  opts?: {
    empId?: string;
    resolveName?: (raw: string) => string;
  }
): CutoffPayslipSummary[] {
  const resolveName = opts?.resolveName ?? ((raw: string) => raw);
  const filtered = timesheets.filter(
    (t) => t.is_paid && (!opts?.empId || t.emp_id === opts.empId)
  );

  const summaries: CutoffPayslipSummary[] = [];
  const cutoffGroups = new Map<string, { window: CutoffWindow; empId: string; rows: Timesheet[] }>();

  for (const ts of filtered) {
    if (isThirteenthMonthPayoutTimesheet(ts)) {
      summaries.push(buildSingleShiftPayslipSummary(ts, resolveName(ts.employee_name)));
      continue;
    }

    const win = resolveCutoffWindowForDate(ts.date);
    const groupKey = `${ts.emp_id}::${win.key}`;
    const existing = cutoffGroups.get(groupKey);
    if (existing) {
      existing.rows.push(ts);
    } else {
      cutoffGroups.set(groupKey, { window: win, empId: ts.emp_id, rows: [ts] });
    }
  }

  for (const [groupKey, group] of cutoffGroups.entries()) {
    const sortedShifts = [...group.rows].sort((a, b) => a.date.localeCompare(b.date));
    const latest = sortedShifts[sortedShifts.length - 1];
    const branches = Array.from(new Set(sortedShifts.map((s) => s.worked_branch).filter(Boolean)));

    let regHrs = 0;
    let otHrs = 0;
    let basePay = 0;
    let otPay = 0;
    let ndPay = 0;
    let allowance = 0;
    let deploymentAllowance = 0;
    let lateDeduct = 0;
    let undertimeDeduct = 0;
    let sssDeduct = 0;
    let phicDeduct = 0;
    let hdmfDeduct = 0;
    let grossPay = 0;
    let totalDeductions = 0;
    let netPay = 0;

    for (const shift of sortedShifts) {
      const p = computeTimesheetParts(shift);
      regHrs = round2(regHrs + p.regHrs);
      otHrs = round2(otHrs + p.otHrs);
      basePay = round2(basePay + p.basePay);
      otPay = round2(otPay + p.otPay);
      ndPay = round2(ndPay + p.ndPay);
      allowance = round2(allowance + p.allowance);
      deploymentAllowance = round2(deploymentAllowance + p.deploymentAllowance);
      lateDeduct = round2(lateDeduct + p.lateDeduct);
      undertimeDeduct = round2(undertimeDeduct + p.undertimeDeduct);
      sssDeduct = round2(sssDeduct + p.sssDeduct);
      phicDeduct = round2(phicDeduct + p.phicDeduct);
      hdmfDeduct = round2(hdmfDeduct + p.hdmfDeduct);
      grossPay = round2(grossPay + p.grossPay);
      totalDeductions = round2(totalDeductions + p.totalDeductions);
      netPay = round2(netPay + p.netPay);
    }

    summaries.push({
      id: `SLIP-${groupKey}`,
      kind: 'CUTOFF',
      empId: group.empId,
      employeeName: resolveName(latest.employee_name) || group.empId,
      role: latest.role,
      workedBranch: branches.length <= 1 ? (branches[0] || latest.worked_branch) : `${branches[0]} (+${branches.length - 1})`,
      periodLabel: group.window.label,
      shortLabel: group.window.shortLabel,
      periodStart: group.window.periodStart,
      periodEnd: group.window.periodEnd,
      sortDate: group.window.periodEnd,
      cutoffNumber: group.window.cutoffNumber,
      shiftCount: sortedShifts.length,
      regHrs,
      otHrs,
      basePay,
      otPay,
      ndPay,
      allowance,
      deploymentAllowance,
      lateDeduct,
      undertimeDeduct,
      sssDeduct,
      phicDeduct,
      hdmfDeduct,
      grossPay,
      totalDeductions,
      netPay,
      isPaid: true,
      shifts: sortedShifts
    });
  }

  return summaries.sort((a, b) => b.sortDate.localeCompare(a.sortDate) || a.id.localeCompare(b.id));
}
