import type { LeaveRequest, Staff } from '../../types/database.types';
import { safeNum } from '../payroll/RegionalWageResolver';

export const DOLE_SIL_MIN_MONTHS = 12;
export const DOLE_SIL_BASE_DAYS = 5;

export interface TenurePtoProfile {
  empId: string;
  hireDate: string | null;
  totalMonths: number;
  yearsOfService: number;
  monthsRemainder: number;
  tenureLabel: string;
  isSilEligible: boolean;
  monthsUntilSilUnlock: number;
  silUnlockDate: string | null;
  nextAnniversaryDate: string | null;
  annualEntitlementDays: number;
  tierLabel: string;
  currentBalance: number;
  usedPaidLeaveDaysYtd: number;
  pendingPaidLeaveDays: number;
}

export interface LeavePtoImpact {
  deductDays: number;
  currentBalance: number;
  projectedBalance: number;
  wouldOverdraft: boolean;
  shortfallDays: number;
}

const round2 = (v: number): number => Math.round(safeNum(v) * 100) / 100;

function parseIsoDateUtc(iso?: string | null): Date | null {
  if (!iso || typeof iso !== 'string') return null;
  const trimmed = iso.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const [y, m, d] = trimmed.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(dt.getTime())) return null;
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return dt;
}

function formatUtcIso(dt: Date): string {
  return dt.toISOString().slice(0, 10);
}

function getTodayManilaIso(): string {
  const now = new Date();
  const manila = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  return manila.toISOString().slice(0, 10);
}

/**
 * Returns whether a leave request consumes paid PTO/SIL credits when approved.
 * Schedule Requests and unpaid leaves never deduct from pto_balance.
 */
export function isDeductiblePaidLeave(
  leave: Pick<LeaveRequest, 'type' | 'is_paid'>
): boolean {
  if (!leave.is_paid) return false;
  if (leave.type === 'Schedule Request') return false;
  return true;
}

/**
 * Calculates inclusive leave days between start_date and end_date.
 * Supports Half-Day ('Half') deductions (0.5 day per date, e.g. 0.5 for single day).
 */
export function calculateLeaveDurationDays(
  startDate: string,
  endDate: string,
  duration: LeaveRequest['duration'] = 'Full'
): number {
  const start = parseIsoDateUtc(startDate);
  const end = parseIsoDateUtc(endDate || startDate);
  if (!start || !end) return 0;

  const diffMs = end.getTime() - start.getTime();
  if (diffMs < 0) return 0;

  const inclusiveDays = Math.floor(diffMs / 86_400_000) + 1;
  if (duration === 'Half') {
    return round2(inclusiveDays * 0.5);
  }
  return inclusiveDays;
}

/**
 * Exact PTO days to deduct upon approving a leave request (0 for unpaid or Schedule Request).
 */
export function calculateLeavePtoDeduction(
  leave: Pick<LeaveRequest, 'type' | 'is_paid' | 'start_date' | 'end_date' | 'duration'>
): number {
  if (!isDeductiblePaidLeave(leave)) return 0;
  return calculateLeaveDurationDays(leave.start_date, leave.end_date, leave.duration);
}

/**
 * Previews how approving or submitting a leave request impacts an employee's remaining PTO credits.
 */
export function previewLeavePtoImpact(
  currentBalance: number,
  leave: Pick<LeaveRequest, 'type' | 'is_paid' | 'start_date' | 'end_date' | 'duration'>
): LeavePtoImpact {
  const balance = Math.max(0, round2(currentBalance));
  const deductDays = calculateLeavePtoDeduction(leave);
  const wouldOverdraft = deductDays > 0 && deductDays > balance;
  const shortfallDays = wouldOverdraft ? round2(deductDays - balance) : 0;
  const projectedBalance = Math.max(0, round2(balance - deductDays));

  return {
    deductDays,
    currentBalance: balance,
    projectedBalance,
    wouldOverdraft,
    shortfallDays
  };
}

/**
 * Clamps updated PTO balance safely to >= 0 after deducting approved leave days.
 */
export function applyPtoDeduction(currentBalance: number, deductDays: number): number {
  const balance = Math.max(0, round2(currentBalance));
  const deduction = Math.max(0, round2(deductDays));
  return Math.max(0, round2(balance - deduction));
}

/**
 * Philippine DOLE Art. 95 SIL + Calle Cafe Tenure Entitlement Tiers:
 * - < 1 year: 0 statutory days (Probationary / accruing toward 1st anniversary)
 * - 1–2 years: 5 days (DOLE Statutory SIL)
 * - 3–4 years: 7 days (Tenure Loyalty Tier)
 * - 5+ years: 10 days (Senior Tenure Tier)
 */
export function resolveAnnualPtoEntitlement(yearsOfService: number): {
  days: number;
  tierLabel: string;
} {
  if (yearsOfService < 1) {
    return { days: 0, tierLabel: 'Accruing (< 1 yr)' };
  }
  if (yearsOfService < 3) {
    return { days: DOLE_SIL_BASE_DAYS, tierLabel: 'DOLE SIL (5d/yr)' };
  }
  if (yearsOfService < 5) {
    return { days: 7, tierLabel: 'Tenure 3+ yrs (7d/yr)' };
  }
  return { days: 10, tierLabel: 'Senior 5+ yrs (10d/yr)' };
}

/**
 * Computes complete tenure, DOLE SIL eligibility, anniversary dates, and YTD PTO usage for a staff member.
 */
export function computeTenurePtoProfile(
  staff: Staff,
  leaves: LeaveRequest[],
  referenceDateIso: string = getTodayManilaIso()
): TenurePtoProfile {
  const refDate = parseIsoDateUtc(referenceDateIso) ?? new Date();
  const refYear = String(refDate.getUTCFullYear());
  const hireDateObj = parseIsoDateUtc(staff.hire_date);

  let totalMonths = 0;
  let yearsOfService = 0;
  let monthsRemainder = 0;
  let tenureLabel = 'Hire date not set';
  let silUnlockDate: string | null = null;
  let nextAnniversaryDate: string | null = null;

  if (hireDateObj) {
    let months =
      (refDate.getUTCFullYear() - hireDateObj.getUTCFullYear()) * 12 +
      (refDate.getUTCMonth() - hireDateObj.getUTCMonth());
    if (refDate.getUTCDate() < hireDateObj.getUTCDate()) {
      months -= 1;
    }
    totalMonths = Math.max(0, months);
    yearsOfService = Math.floor(totalMonths / 12);
    monthsRemainder = totalMonths % 12;

    if (yearsOfService === 0 && monthsRemainder === 0) {
      tenureLabel = '< 1 mo';
    } else if (yearsOfService === 0) {
      tenureLabel = `${monthsRemainder} ${monthsRemainder === 1 ? 'mo' : 'mos'}`;
    } else if (monthsRemainder === 0) {
      tenureLabel = `${yearsOfService} ${yearsOfService === 1 ? 'yr' : 'yrs'}`;
    } else {
      tenureLabel = `${yearsOfService} ${yearsOfService === 1 ? 'yr' : 'yrs'} ${monthsRemainder} ${monthsRemainder === 1 ? 'mo' : 'mos'}`;
    }

    const unlockDt = new Date(
      Date.UTC(
        hireDateObj.getUTCFullYear() + 1,
        hireDateObj.getUTCMonth(),
        hireDateObj.getUTCDate()
      )
    );
    silUnlockDate = formatUtcIso(unlockDt);

    let nextAnnivYear = refDate.getUTCFullYear();
    const candidateAnniv = new Date(
      Date.UTC(nextAnnivYear, hireDateObj.getUTCMonth(), hireDateObj.getUTCDate())
    );
    if (candidateAnniv.getTime() <= refDate.getTime()) {
      nextAnnivYear += 1;
    }
    nextAnniversaryDate = formatUtcIso(
      new Date(Date.UTC(nextAnnivYear, hireDateObj.getUTCMonth(), hireDateObj.getUTCDate()))
    );
  }

  const isSilEligible = Boolean(hireDateObj) && totalMonths >= DOLE_SIL_MIN_MONTHS;
  const monthsUntilSilUnlock = hireDateObj
    ? Math.max(0, DOLE_SIL_MIN_MONTHS - totalMonths)
    : DOLE_SIL_MIN_MONTHS;

  const entitlement = resolveAnnualPtoEntitlement(yearsOfService);

  const empLeaves = leaves.filter((l) => l.emp_id === staff.emp_id);
  const usedPaidLeaveDaysYtd = round2(
    empLeaves
      .filter((l) => l.status === 'Approved' && l.start_date.startsWith(refYear))
      .reduce((sum, l) => sum + calculateLeavePtoDeduction(l), 0)
  );
  const pendingPaidLeaveDays = round2(
    empLeaves
      .filter((l) => l.status === 'Pending' || l.status === 'Pending Med Cert')
      .reduce((sum, l) => sum + calculateLeavePtoDeduction(l), 0)
  );

  return {
    empId: staff.emp_id,
    hireDate: staff.hire_date ?? null,
    totalMonths,
    yearsOfService,
    monthsRemainder,
    tenureLabel,
    isSilEligible,
    monthsUntilSilUnlock,
    silUnlockDate,
    nextAnniversaryDate,
    annualEntitlementDays: entitlement.days,
    tierLabel: entitlement.tierLabel,
    currentBalance: Math.max(0, round2(staff.pto_balance)),
    usedPaidLeaveDaysYtd,
    pendingPaidLeaveDays
  };
}
