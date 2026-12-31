import type { ApprovalRecord, Staff, Timesheet } from '../../types/database.types';
import {
  escapeCsvCell,
  normalizeBranchLabel,
  normalizeRoleLabel,
  type UnprocessedLoginRow
} from './FinancePayrollHelper';
import { safeNum } from './RegionalWageResolver';

export const THIRTEENTH_MONTH_NOTE_PREFIX = '13TH_MONTH_PAY::';

export type ThirteenthMonthDistributionStatus = 'NONE' | 'PENDING' | 'PARTIAL' | 'DISTRIBUTED';

export interface ThirteenthMonthPayoutItem {
  emp_id: string;
  employee_name: string;
  role: string;
  branch: string;
  computed_accrual: number;
  amount: number;
}

export interface ThirteenthMonthPayoutPayload {
  year: number;
  release_date: string;
  note: string;
  items: ThirteenthMonthPayoutItem[];
  total_amount: number;
}

export interface ThirteenthMonthInput {
  year: number;
  staff: Staff[];
  timesheets: Timesheet[];
  approvals?: ApprovalRecord[];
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
  distributedAmount: number;
  pendingDistributionAmount: number;
  remainingAccrued: number;
  distributionCount: number;
  distributionStatus: ThirteenthMonthDistributionStatus;
}

export interface ThirteenthMonthGroupSummary {
  key: string;
  headcount: number;
  eligibleCount: number;
  totalBasicPayYtd: number;
  excludedEarningsYtd: number;
  accruedLiability: number;
  distributedAmount: number;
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
    totalDistributed: number;
    totalPendingDistribution: number;
    totalRemainingLiability: number;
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
 * Returns true if a Timesheet record represents a finalized 13th Month Pay payout
 * rather than a worked shift. These rows are excluded from Basic Pay YTD accrual
 * and displayed as dedicated 13th Month Payslips in My Profile.
 */
export function isThirteenthMonthPayoutTimesheet(ts: Pick<Timesheet, 'note'>): boolean {
  return typeof ts.note === 'string' && ts.note.startsWith(THIRTEENTH_MONTH_NOTE_PREFIX);
}

export function buildThirteenthMonthPayoutNote(year: number, label: string): string {
  const cleanLabel = label.trim().replace(/\s+/g, ' ').slice(0, 120) || `FY ${year} 13th Month Pay`;
  return `${THIRTEENTH_MONTH_NOTE_PREFIX}${year}::${cleanLabel}`;
}

export function parseThirteenthMonthPayoutNote(
  note: string | null | undefined
): { year: number; label: string } | null {
  if (!note || !note.startsWith(THIRTEENTH_MONTH_NOTE_PREFIX)) return null;
  const rest = note.slice(THIRTEENTH_MONTH_NOTE_PREFIX.length);
  const sepIdx = rest.indexOf('::');
  if (sepIdx === -1) {
    const yearOnly = Number(rest.trim());
    if (!Number.isFinite(yearOnly) || yearOnly < 2000 || yearOnly > 2100) return null;
    return { year: yearOnly, label: `FY ${yearOnly} 13th Month Pay` };
  }
  const year = Number(rest.slice(0, sepIdx).trim());
  if (!Number.isFinite(year) || year < 2000 || year > 2100) return null;
  const label = rest.slice(sepIdx + 2).trim() || `FY ${year} 13th Month Pay`;
  return { year, label };
}

/**
 * Builds a dual-Finance approval record (1/2 pre-signed by the proposing Finance user)
 * for manual or batch 13th Month Pay distribution.
 */
export function buildThirteenthMonthPayoutApprovalRecord(input: {
  year: number;
  note: string;
  releaseDateIso?: string;
  items: ThirteenthMonthPayoutItem[];
  requestedBy: string;
  requestedByName: string;
  id?: string;
  createdAt?: string;
}): ApprovalRecord {
  const cleanNote = input.note.trim().slice(0, 120) || `FY ${input.year} 13th Month Pay Release`;
  const releaseDate =
    input.releaseDateIso && /^\d{4}-\d{2}-\d{2}$/.test(input.releaseDateIso)
      ? input.releaseDateIso
      : getManilaTodayIso();
  const sanitizedItems: ThirteenthMonthPayoutItem[] = input.items
    .map((item) => ({
      emp_id: String(item.emp_id).trim(),
      employee_name: String(item.employee_name).trim() || String(item.emp_id).trim(),
      role: normalizeRoleLabel(item.role),
      branch: normalizeBranchLabel(item.branch),
      computed_accrual: round2(Math.max(0, safeNum(item.computed_accrual))),
      amount: round2(Math.max(0, safeNum(item.amount)))
    }))
    .filter((item) => item.emp_id.length > 0 && item.amount > 0);

  const totalAmount = round2(sanitizedItems.reduce((sum, i) => sum + i.amount, 0));
  const payload: ThirteenthMonthPayoutPayload = {
    year: input.year,
    release_date: releaseDate,
    note: cleanNote,
    items: sanitizedItems,
    total_amount: totalAmount
  };

  const recipientSummary =
    sanitizedItems.length === 1
      ? `${sanitizedItems[0].employee_name} (${sanitizedItems[0].emp_id})`
      : `${sanitizedItems.length} staff`;

  return {
    id: input.id ?? `APR-13M-${Date.now()}`,
    action_type: 'THIRTEENTH_MONTH_PAYOUT',
    target_info: `13th Month Pay FY ${input.year} · ${recipientSummary} · PHP ${totalAmount.toLocaleString('en-PH', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    })} (${cleanNote})`,
    payload: payload as unknown as Record<string, unknown>,
    requested_by: input.requestedBy,
    requested_by_name: input.requestedByName,
    approved_by: [input.requestedBy],
    status: 'Pending',
    created_at: input.createdAt ?? releaseDate
  };
}

export function parseThirteenthMonthPayoutPayload(
  payload: Record<string, unknown> | null | undefined
): ThirteenthMonthPayoutPayload | null {
  if (!payload || typeof payload !== 'object') return null;
  const year = Number(payload.year);
  if (!Number.isFinite(year) || year < 2000 || year > 2100) return null;
  const rawItems = Array.isArray(payload.items) ? payload.items : [];
  const items: ThirteenthMonthPayoutItem[] = [];
  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object') continue;
    const obj = raw as Record<string, unknown>;
    const emp_id = typeof obj.emp_id === 'string' ? obj.emp_id.trim() : '';
    const amount = round2(Math.max(0, safeNum(obj.amount)));
    if (!emp_id || amount <= 0) continue;
    items.push({
      emp_id,
      employee_name: typeof obj.employee_name === 'string' && obj.employee_name.trim() ? obj.employee_name.trim() : emp_id,
      role: typeof obj.role === 'string' ? normalizeRoleLabel(obj.role) : 'Unassigned',
      branch: typeof obj.branch === 'string' ? normalizeBranchLabel(obj.branch) : 'Unassigned',
      computed_accrual: round2(Math.max(0, safeNum(obj.computed_accrual))),
      amount
    });
  }
  if (items.length === 0) return null;
  const release_date =
    typeof payload.release_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(payload.release_date)
      ? payload.release_date
      : getManilaTodayIso();
  const note =
    typeof payload.note === 'string' && payload.note.trim()
      ? payload.note.trim().slice(0, 120)
      : `FY ${year} 13th Month Pay Release`;
  const total_amount = round2(items.reduce((sum, i) => sum + i.amount, 0));
  return {
    year,
    release_date,
    note,
    items,
    total_amount
  };
}

/**
 * Materializes finalized, paid Timesheet payout rows upon 2/2 Finance co-sign
 * of a THIRTEENTH_MONTH_PAYOUT approval. Zero statutory deductions (tax-exempt up to
 * PHP 90,000 under NIRC Sec. 32(B)(7)(e) / DOLE PD 851).
 */
export function buildThirteenthMonthPayoutTimesheets(
  payload: ThirteenthMonthPayoutPayload,
  approvalId: string,
  staffLookup?: Map<string, Pick<Staff, 'emp_id' | 'name' | 'role' | 'branch'>>
): Timesheet[] {
  const safeSuffix = approvalId.replace(/[^A-Za-z0-9]/g, '').slice(-8) || String(Date.now()).slice(-8);
  const encodedNote = buildThirteenthMonthPayoutNote(payload.year, payload.note);

  return payload.items.map((item, idx) => {
    const staffRow = staffLookup?.get(item.emp_id);
    const amount = round2(item.amount);
    return {
      id: `13M-${payload.year}-${item.emp_id}-${safeSuffix}-${idx + 1}`,
      emp_id: item.emp_id,
      employee_name: staffRow?.name || item.employee_name,
      role: staffRow?.role || item.role,
      worked_branch: staffRow?.branch || item.branch,
      date: payload.release_date,
      time_in: '00:00',
      time_out: '00:00',
      reg_hrs: 0,
      ot_hrs: 0,
      base_rate: 0,
      allowance: 0,
      deployment_allowance: 0,
      nd_pay: 0,
      late_deduct: 0,
      undertime_deduct: 0,
      gross_pay: amount,
      sss_deduct: 0,
      phic_deduct: 0,
      hdmf_deduct: 0,
      net_pay: amount,
      note: encodedNote,
      early_out_reason: null,
      ot_approved: false,
      is_paid: true
    };
  });
}

/**
 * Extracts strictly basic worked salary from a Timesheet record under Philippine DOLE PD 851.
 * Formula: (reg_hrs * base_rate) - late_deduct - undertime_deduct, clamped >= 0.
 * Explicitly excludes 13th month payout rows, OT pay, Night Differential, Holiday premium
 * add-ons (> 1.0x), cash allowances, and non-taxable deployment per diem.
 */
export function extractBasicPayFromTimesheet(ts: Timesheet): {
  basicPay: number;
  excludedEarnings: number;
} {
  if (isThirteenthMonthPayoutTimesheet(ts)) {
    return { basicPay: 0, excludedEarnings: 0 };
  }
  const rawBasic =
    safeNum(ts.reg_hrs) * safeNum(ts.base_rate) -
    safeNum(ts.late_deduct) -
    safeNum(ts.undertime_deduct);
  const basicPay = Math.max(0, round2(rawBasic));
  const gross = Math.max(0, safeNum(ts.gross_pay));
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
      accruedLiability: 0,
      distributedAmount: 0
    };
    curr.headcount += 1;
    if (row.isEligible) curr.eligibleCount += 1;
    curr.totalBasicPayYtd = round2(curr.totalBasicPayYtd + row.totalBasicPayYtd);
    curr.excludedEarningsYtd = round2(curr.excludedEarningsYtd + row.excludedEarningsYtd);
    curr.accruedLiability = round2(curr.accruedLiability + row.accruedThirteenthMonth);
    curr.distributedAmount = round2(curr.distributedAmount + row.distributedAmount);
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
 * - Excludes 13th month payout rows, OT, Night Differential, Holiday premiums, cash allowances, and deployment per diem.
 * - Tracks distributed payouts and pending Finance dual-approval payout proposals per employee.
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
    distributedAmount: number;
    pendingDistributionAmount: number;
    distributionCount: number;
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
      distributedAmount: 0,
      pendingDistributionAmount: 0,
      distributionCount: 0,
      timesheetDayKeys: new Set<string>()
    };
    accMap.set(empId, created);
    return created;
  };

  for (const emp of input.staff) {
    ensureAcc(emp.emp_id);
  }

  // 1) Aggregate finalized/recorded timesheets AND separate 13th month payout rows
  for (const ts of input.timesheets) {
    if (isThirteenthMonthPayoutTimesheet(ts)) {
      const parsed = parseThirteenthMonthPayoutNote(ts.note);
      const payoutYear = parsed?.year ?? Number(ts.date.slice(0, 4));
      if (payoutYear === input.year && ts.is_paid) {
        const acc = ensureAcc(
          ts.emp_id,
          input.decryptName(ts.employee_name),
          ts.role,
          ts.worked_branch
        );
        const amt = Math.max(0, safeNum(ts.net_pay || ts.gross_pay));
        acc.distributedAmount = round2(acc.distributedAmount + amt);
        acc.distributionCount += 1;
      }
      continue;
    }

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

  // 2) Fold pending THIRTEENTH_MONTH_PAYOUT approvals for target year
  if (input.approvals && input.approvals.length > 0) {
    for (const apr of input.approvals) {
      if (apr.status !== 'Pending' || apr.action_type !== 'THIRTEENTH_MONTH_PAYOUT') continue;
      const parsed = parseThirteenthMonthPayoutPayload(apr.payload);
      if (!parsed || parsed.year !== input.year) continue;
      for (const item of parsed.items) {
        const acc = ensureAcc(item.emp_id, item.employee_name, item.role, item.branch);
        acc.pendingDistributionAmount = round2(acc.pendingDistributionAmount + item.amount);
      }
    }
  }

  // 3) Optionally fold in completed unprocessed shift logs not yet materialized in timesheets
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
    const remainingAccrued = Math.max(0, round2(accruedThirteenthMonth - acc.distributedAmount));

    let distributionStatus: ThirteenthMonthDistributionStatus = 'NONE';
    if (acc.distributedAmount > 0 && (accruedThirteenthMonth <= 0 || acc.distributedAmount >= accruedThirteenthMonth - 0.01)) {
      distributionStatus = 'DISTRIBUTED';
    } else if (acc.pendingDistributionAmount > 0) {
      distributionStatus = 'PENDING';
    } else if (acc.distributedAmount > 0) {
      distributionStatus = 'PARTIAL';
    }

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
      accruedThirteenthMonth,
      distributedAmount: acc.distributedAmount,
      pendingDistributionAmount: acc.pendingDistributionAmount,
      remainingAccrued,
      distributionCount: acc.distributionCount,
      distributionStatus
    });
  }

  rows.sort(
    (a, b) =>
      b.accruedThirteenthMonth - a.accruedThirteenthMonth ||
      b.distributedAmount - a.distributedAmount ||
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
    totalAccruedLiability: round2(rows.reduce((s, r) => s + r.accruedThirteenthMonth, 0)),
    totalDistributed: round2(rows.reduce((s, r) => s + r.distributedAmount, 0)),
    totalPendingDistribution: round2(rows.reduce((s, r) => s + r.pendingDistributionAmount, 0)),
    totalRemainingLiability: round2(rows.reduce((s, r) => s + r.remainingAccrued, 0))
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
    'Accrued 13th Month Pay (PHP)',
    'Distributed (PHP)',
    'Pending Co-Sign (PHP)',
    'Remaining Accrued (PHP)',
    'Distribution Status'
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
    r.accruedThirteenthMonth.toFixed(2),
    r.distributedAmount.toFixed(2),
    r.pendingDistributionAmount.toFixed(2),
    r.remainingAccrued.toFixed(2),
    r.distributionStatus
  ]);

  return [headers, ...lines].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
}
