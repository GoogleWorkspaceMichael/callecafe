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
  /** Optional next-day holiday type for overnight/GY shifts crossing midnight into or out of a holiday */
  nextDayHolidayType?: 'Regular' | 'Special' | null;
  absentBeforeNextDayHoliday?: boolean;
  isInvalidated?: boolean;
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

function resolveHolidayMultiplier(
  holidayType?: 'Regular' | 'Special' | null,
  absentBeforeHoliday?: boolean
): number {
  if (!holidayType) return 1.0;
  if (holidayType === 'Regular') {
    return absentBeforeHoliday ? 1.0 : PAYROLL_CONSTANTS.REGULAR_HOLIDAY_MULT;
  }
  return PAYROLL_CONSTANTS.SPECIAL_HOLIDAY_MULT;
}

/**
 * Pure Philippine DOLE Payroll Engine — zero DB, network, or DOM dependencies.
 * Handles:
 * - Overnight wrap & midnight-crossing Holiday splits (ordinary <-> Regular/Special Holiday)
 * - 9h/1h break deduction + break-adjusted Graveyard / Night Differential (22:00-06:00)
 * - Holiday Night Differential (+10% of applicable Holiday hourly rate)
 * - Holiday Overtime (Ordinary 125%, Special Holiday 169%, Regular Holiday 260%, capped at 2.0h)
 * - Preceding-workday Regular Holiday forfeiture & HR-invalidated shift exclusion
 * - Hustle Badge, Fixed-salary undertime, non-taxable deployment per diem, Anti-NaN guards
 */
export class PayrollCalculator {
  public calculateShift(input: PayrollShiftInput): PayrollShiftResult {
    if (input.isInvalidated) {
      return {
        regHrs: 0,
        otHrs: 0,
        breakHrs: 0,
        lateMins: 0,
        ndHrs: 0,
        ndPay: 0,
        basePay: 0,
        otPay: 0,
        holidayMultiplier: 1.0,
        lateDeduct: 0,
        undertimeDeduct: 0,
        grossPay: 0,
        sssDeduct: 0,
        phicDeduct: 0,
        hdmfDeduct: 0,
        deploymentAllowance: 0,
        netPay: 0,
        earnsHustleBadge: false,
        isEarlyOut: false,
        note: 'Invalidated by HR — Excluded from Payroll'
      };
    }

    const startMin = toMinutes(input.timeIn);
    let endMin = toMinutes(input.timeOut);
    if (endMin <= startMin) endMin += 24 * 60;

    const elapsedMins = Math.max(0, endMin - startMin);

    // Align break interval onto the shift timeline [startMin, endMin) and cap deductible break at 60 mins
    const hadBreakLog = Boolean(input.breakStart);
    let breakWindowStart = -1;
    let breakWindowEnd = -1;
    let breakMins = 0;

    if (input.breakStart && input.breakEnd) {
      let bStart = toMinutes(input.breakStart);
      let bEnd = toMinutes(input.breakEnd);
      if (bStart < startMin) bStart += 24 * 60;
      if (bEnd <= bStart) bEnd += 24 * 60;

      const clampedStart = Math.max(startMin, bStart);
      const clampedEnd = Math.min(endMin, bEnd);
      const rawBreakMins = Math.max(0, clampedEnd - clampedStart);
      const maxBreakMins = PAYROLL_CONSTANTS.MAX_BREAK_DEDUCTION_HRS * 60;
      breakMins = Math.min(maxBreakMins, rawBreakMins);
      if (breakMins > 0) {
        breakWindowStart = clampedStart;
        breakWindowEnd = clampedStart + breakMins;
      }
    }

    const breakHrs = breakMins / 60;
    const netWorkedMins = Math.max(0, elapsedMins - breakMins);
    const netWorkedHrs = netWorkedMins / 60;
    const stdWorkMins = PAYROLL_CONSTANTS.STANDARD_SHIFT_WORK_HRS * 60;
    const maxOtMins = PAYROLL_CONSTANTS.OT_MAX_HOURS * 60;

    const forgivenFullShift = Boolean(input.undertimeForgiven) && netWorkedHrs < PAYROLL_CONSTANTS.STANDARD_SHIFT_WORK_HRS;
    const regHrs = forgivenFullShift
      ? PAYROLL_CONSTANTS.STANDARD_SHIFT_WORK_HRS
      : Math.min(PAYROLL_CONSTANTS.STANDARD_SHIFT_WORK_HRS, netWorkedHrs);
    const rawOtHrs = Math.max(0, netWorkedHrs - PAYROLL_CONSTANTS.STANDARD_SHIFT_WORK_HRS);
    const otHrs = input.otApproved ? Math.min(PAYROLL_CONSTANTS.OT_MAX_HOURS, rawOtHrs) : 0;

    const lateMins = input.scheduledStart
      ? Math.max(0, startMin - toMinutes(input.scheduledStart))
      : 0;

    const rate = Math.max(0, safeNum(input.baseRate));
    const allowance = Math.max(0, safeNum(input.allowance));
    const deploymentAllowance = Math.max(0, safeNum(input.deploymentAllowance));

    const day1Mult = resolveHolidayMultiplier(input.holidayType, input.absentBeforeHoliday);
    const hasExplicitNextDay = input.nextDayHolidayType !== undefined;
    const day2Mult = hasExplicitNextDay
      ? resolveHolidayMultiplier(input.nextDayHolidayType, input.absentBeforeNextDayHoliday)
      : day1Mult;

    // Minute-accurate walk across worked time (excluding unpaid break minutes) for:
    // - Base pay (regular minutes with exact day1/day2 holiday multiplier)
    // - DOLE Holiday Overtime (125% ordinary, 169% special holiday, 260% regular holiday)
    // - Break-adjusted Graveyard / Night Differential (22:00-06:00, +10% of applicable hourly rate)
    let workedCounter = 0;
    let basePayRaw = 0;
    let otPayRaw = 0;
    let ndMins = 0;
    let ndPayRaw = 0;
    let regMultWeightedSum = 0;
    let regMinutesCounted = 0;

    for (let m = startMin; m < endMin; m++) {
      if (breakWindowStart >= 0 && m >= breakWindowStart && m < breakWindowEnd) {
        continue; // Unpaid break minute does not accrue worked hours or ND
      }

      const mult = m >= 1440 ? day2Mult : day1Mult;
      const hourOfDay = Math.floor((m % 1440) / 60);
      const isNdMinute =
        hourOfDay >= PAYROLL_CONSTANTS.ND_START_HOUR || hourOfDay < PAYROLL_CONSTANTS.ND_END_HOUR;

      const isRegMinute = workedCounter < stdWorkMins;
      const isApprovedOtMinute =
        input.otApproved && workedCounter >= stdWorkMins && workedCounter < stdWorkMins + maxOtMins;

      if (isRegMinute) {
        basePayRaw += (rate / 60) * mult;
        regMultWeightedSum += mult;
        regMinutesCounted++;
      } else if (isApprovedOtMinute) {
        const otMult = mult > 1 ? mult * PAYROLL_CONSTANTS.HOLIDAY_OT_MULTIPLIER : PAYROLL_CONSTANTS.OT_MULTIPLIER;
        otPayRaw += (rate / 60) * otMult;
      }

      // Night Differential applies to all worked minutes inside 22:00-06:00 (excluding unapproved OT? Standard: all worked shift minutes in 22:00-06:00)
      if (isNdMinute) {
        ndMins++;
        ndPayRaw += (rate / 60) * mult * PAYROLL_CONSTANTS.ND_PREMIUM_RATE;
      }

      workedCounter++;
    }

    const ndHrs = ndMins / 60;
    const holidayMultiplier =
      regMinutesCounted > 0 && hasExplicitNextDay && day1Mult !== day2Mult
        ? round2(regMultWeightedSum / regMinutesCounted)
        : day1Mult;

    let note = 'Regular Shift';
    if (hasExplicitNextDay && day1Mult !== day2Mult) {
      const partA = input.holidayType
        ? `${input.holidayType} Holiday (${Math.round(day1Mult * 100)}%)`
        : 'Ordinary Day (100%)';
      const partB = input.nextDayHolidayType
        ? `${input.nextDayHolidayType} Holiday (${Math.round(day2Mult * 100)}%)`
        : 'Ordinary Day (100%)';
      note = `Midnight Split: ${partA} → ${partB}`;
    } else if (input.holidayType && !input.absentBeforeHoliday) {
      note = `${input.holidayType} Holiday (${Math.round(day1Mult * 100)}%)`;
    } else if (input.holidayType && input.absentBeforeHoliday) {
      note = `${input.holidayType} Holiday (Forfeited — preceding absence)`;
    }
    if (ndHrs > 0) {
      note = `${note} · GY ND ${round2(ndHrs)}h`;
    }

    // Approved Early-Out Full-Pay Waiver credits remaining scheduled shift minutes (up to 8h)
    // for BOTH Hourly and Fixed employees; otherwise pay depends strictly on rendered hours.
    let forgivenTopUpPay = 0;
    if (forgivenFullShift) {
      const missingRegMins = Math.max(0, stdWorkMins - regMinutesCounted);
      forgivenTopUpPay = (missingRegMins * (rate / 60)) * day1Mult;
      note = `${note} · Early Out Full Pay Approved`;
    }

    const basePay = basePayRaw + forgivenTopUpPay;
    const otPay = otPayRaw;
    const ndPay = ndPayRaw;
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
}
