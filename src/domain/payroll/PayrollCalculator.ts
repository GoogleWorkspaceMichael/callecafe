import { PAYROLL_CONSTANTS } from '../../config/constants';
import { safeNum } from './RegionalWageResolver';

export interface PayrollShiftInput {
  timeIn: string; // 'HH:MM'
  timeOut: string; // 'HH:MM'
  scheduledStart?: string; // 'HH:MM'
  breakStart?: string | null;
  breakEnd?: string | null;
  baseRate: number;
  payType: 'Hourly' | 'Fixed';
  allowance?: number;
  deploymentAllowance?: number;
  otApproved?: boolean;
  undertimeForgiven?: boolean;
  holidayType?: 'Regular' | 'Special' | null;
  absentBeforeHoliday?: boolean;
}

export interface PayrollShiftResult {
  regHrs: number;
  otHrs: number;
  breakHrs: number;
  lateMins: number;
  ndHrs: number;
  ndPay: number;
  basePay: number;
  otPay: number;
  holidayMultiplier: number;
  lateDeduct: number;
  undertimeDeduct: number;
  grossPay: number;
  sssDeduct: number;
  phicDeduct: number;
  hdmfDeduct: number;
  deploymentAllowance: number;
  netPay: number;
  earnsHustleBadge: boolean;
  isEarlyOut: boolean;
  note: string;
}

export const toMinutes = (hhmm: string): number => {
  const [h, m] = hhmm.split(':').map((v) => safeNum(v));
  return h * 60 + m;
};

const round2 = (v: number): number => Math.round(safeNum(v) * 100) / 100;

/**
 * Pure Payroll Engine — zero DB, network, or DOM dependencies.
 * Handles overnight wrap, 9h/1h break deduction, Hustle Badge, ND (22:00-06:00),
 * OT cap (2.0h), Holiday multipliers + preceding-absence forfeiture, and Anti-NaN guards.
 */
export class PayrollCalculator {
  public calculateShift(input: PayrollShiftInput): PayrollShiftResult {
    const startMin = toMinutes(input.timeIn);
    let endMin = toMinutes(input.timeOut);
    if (endMin <= startMin) endMin += 24 * 60;

    const elapsedHrs = Math.max(0, (endMin - startMin) / 60);

    let breakHrs = 0;
    const hadBreakLog = Boolean(input.breakStart);
    if (input.breakStart && input.breakEnd) {
      let bStart = toMinutes(input.breakStart);
      let bEnd = toMinutes(input.breakEnd);
      if (bEnd <= bStart) bEnd += 24 * 60;
      breakHrs = Math.min(PAYROLL_CONSTANTS.MAX_BREAK_DEDUCTION_HRS, Math.max(0, (bEnd - bStart) / 60));
    }

    const netWorkedHrs = Math.max(0, elapsedHrs - breakHrs);
    const regHrs = Math.min(PAYROLL_CONSTANTS.STANDARD_SHIFT_WORK_HRS, netWorkedHrs);
    const rawOt = Math.max(0, netWorkedHrs - PAYROLL_CONSTANTS.STANDARD_SHIFT_WORK_HRS);
    const otHrs = input.otApproved ? Math.min(PAYROLL_CONSTANTS.OT_MAX_HOURS, rawOt) : 0;

    const lateMins = input.scheduledStart
      ? Math.max(0, startMin - toMinutes(input.scheduledStart))
      : 0;

    const ndHrs = this.computeNightDiffHours(startMin, endMin);
    const rate = Math.max(0, safeNum(input.baseRate));
    const allowance = Math.max(0, safeNum(input.allowance));
    const deploymentAllowance = Math.max(0, safeNum(input.deploymentAllowance));

    let holidayMultiplier = 1.0;
    let note = 'Regular Shift';
    if (input.holidayType && !input.absentBeforeHoliday) {
      holidayMultiplier = input.holidayType === 'Regular'
        ? PAYROLL_CONSTANTS.REGULAR_HOLIDAY_MULT
        : PAYROLL_CONSTANTS.SPECIAL_HOLIDAY_MULT;
      note = `${input.holidayType} Holiday (${Math.round(holidayMultiplier * 100)}%)`;
    } else if (input.holidayType && input.absentBeforeHoliday) {
      note = `${input.holidayType} Holiday (Forfeited — preceding absence)`;
    }

    const basePay = regHrs * rate * holidayMultiplier;
    const otPay = otHrs * rate * PAYROLL_CONSTANTS.OT_MULTIPLIER;
    const ndPay = ndHrs * rate * PAYROLL_CONSTANTS.ND_PREMIUM_RATE;
    const lateDeduct = lateMins * (rate / 60);
    const undertimeHrs = Math.max(0, PAYROLL_CONSTANTS.STANDARD_SHIFT_WORK_HRS - regHrs);
    const undertimeDeduct =
      input.payType === 'Fixed' && !input.undertimeForgiven ? undertimeHrs * rate : 0;

    const taxableGross = Math.max(0, basePay + otPay + ndPay + allowance);
    const sssDeduct = taxableGross * PAYROLL_CONSTANTS.SSS_RATE;
    const phicDeduct = taxableGross * PAYROLL_CONSTANTS.PHIC_RATE;
    const hdmfDeduct = PAYROLL_CONSTANTS.HDMF_PER_SHIFT;

    const grossPay = taxableGross + deploymentAllowance;
    const totalDeductions = sssDeduct + phicDeduct + hdmfDeduct + lateDeduct + undertimeDeduct;
    const netPay = Math.max(0, grossPay - totalDeductions);

    return {
      regHrs: round2(regHrs),
      otHrs: round2(otHrs),
      breakHrs: round2(breakHrs),
      lateMins: Math.round(lateMins),
      ndHrs: round2(ndHrs),
      ndPay: round2(ndPay),
      basePay: round2(basePay),
      otPay: round2(otPay),
      holidayMultiplier,
      lateDeduct: round2(lateDeduct),
      undertimeDeduct: round2(undertimeDeduct),
      grossPay: round2(grossPay),
      sssDeduct: round2(sssDeduct),
      phicDeduct: round2(phicDeduct),
      hdmfDeduct: round2(hdmfDeduct),
      deploymentAllowance: round2(deploymentAllowance),
      netPay: round2(netPay),
      earnsHustleBadge: netWorkedHrs >= PAYROLL_CONSTANTS.STANDARD_SHIFT_WORK_HRS && !hadBreakLog,
      isEarlyOut: netWorkedHrs < PAYROLL_CONSTANTS.STANDARD_SHIFT_WORK_HRS,
      note
    };
  }

  private computeNightDiffHours(startMin: number, endMin: number): number {
    let ndMinutes = 0;
    for (let m = startMin; m < endMin; m++) {
      const hourOfDay = Math.floor((m % 1440) / 60);
      if (hourOfDay >= PAYROLL_CONSTANTS.ND_START_HOUR || hourOfDay < PAYROLL_CONSTANTS.ND_END_HOUR) {
        ndMinutes++;
      }
    }
    return ndMinutes / 60;
  }
}
