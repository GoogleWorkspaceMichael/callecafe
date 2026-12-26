import { PAYROLL_CONSTANTS } from '../../config/constants';
import type { LeaveRequest, Shift, Staff } from '../../types/database.types';
import { toMinutes } from '../payroll/PayrollCalculator';

export interface ShiftCandidateCheck {
  valid: boolean;
  reasons: string[];
}

const dayNameOf = (isoDate: string): string => {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1).toLocaleDateString('en-US', { weekday: 'long' });
};

const toAbsoluteRange = (date: string, start: string, end: string): [number, number] => {
  const baseMs = Date.parse(`${date}T00:00:00Z`);
  const s = baseMs + toMinutes(start) * 60_000;
  let e = baseMs + toMinutes(end) * 60_000;
  if (e <= s) e += 24 * 60 * 60_000;
  return [s, e];
};

const isGraveyardShift = (shift: Pick<Shift, 'start_time' | 'end_time'>): boolean =>
  toMinutes(shift.start_time) >= 21 * 60 || toMinutes(shift.end_time) <= 9 * 60;

export class ShiftRuleValidator {
  public validateAssignment(params: {
    staff: Staff;
    date: string;
    startTime: string;
    endTime: string;
    existingShifts: Shift[];
    approvedLeaves: LeaveRequest[];
    isCorporateFlexi?: boolean;
  }): ShiftCandidateCheck {
    const reasons: string[] = [];
    const { staff, date, startTime, endTime, existingShifts, approvedLeaves, isCorporateFlexi } = params;
    const weekday = dayNameOf(date);

    // 1. Mandatory weekly rest day (skipped only for authorized corporate flexi-shifts)
    if (!isCorporateFlexi && staff.restriction && staff.restriction !== 'None' && staff.restriction.toLowerCase() === weekday.toLowerCase()) {
      reasons.push(`Rest day restriction (${staff.restriction})`);
    }

    // 2. Approved full-day leave
    const onFullLeave = approvedLeaves.some(
      (l) => l.emp_id === staff.emp_id && l.status === 'Approved' && l.duration === 'Full' && l.start_date <= date && l.end_date >= date
    );
    if (onFullLeave) reasons.push('On approved full-day leave');

    // 3. Part-time weekly shift cap (max 5 shifts)
    const weekStartMs = Date.parse(`${date}T00:00:00Z`) - 6 * 24 * 60 * 60_000;
    const staffShifts = existingShifts.filter((s) => s.emp_id === staff.emp_id);
    if (staff.type === 'Part-Time') {
      const sameWeekCount = staffShifts.filter((s) => {
        const ms = Date.parse(`${s.date}T00:00:00Z`);
        return ms >= weekStartMs && ms <= Date.parse(`${date}T00:00:00Z`);
      }).length;
      if (sameWeekCount >= PAYROLL_CONSTANTS.PART_TIME_WEEKLY_SHIFT_CAP) {
        reasons.push(`Part-Time cap reached (${PAYROLL_CONSTANTS.PART_TIME_WEEKLY_SHIFT_CAP}/week)`);
      }

      // Student availability window check
      const dayWindows = staff.availability?.[weekday];
      if (dayWindows && dayWindows.length > 0) {
        const reqS = toMinutes(startTime);
        let reqE = toMinutes(endTime);
        if (reqE <= reqS) reqE += 1440;
        const fits = dayWindows.some((w) => {
          const [ws, we] = w.split('-');
          const a = toMinutes(ws);
          let b = toMinutes(we);
          if (b <= a) b += 1440;
          return reqS >= a && reqE <= b;
        });
        if (!fits) reasons.push(`Outside student availability (${dayWindows.join(', ')})`);
      }
    }

    // 4. Minimum 10h rest between consecutive shifts + overlap guard
    const [newStart, newEnd] = toAbsoluteRange(date, startTime, endTime);
    const minRestMs = PAYROLL_CONSTANTS.MIN_REST_HOURS_BETWEEN_SHIFTS * 60 * 60_000;
    for (const s of staffShifts) {
      const [sStart, sEnd] = toAbsoluteRange(s.date, s.start_time, s.end_time);
      if (newStart < sEnd && newEnd > sStart) {
        reasons.push(`Overlaps existing shift (${s.date} ${s.start_time}-${s.end_time})`);
      } else if (newStart >= sEnd && newStart - sEnd < minRestMs) {
        reasons.push(`Less than ${PAYROLL_CONSTANTS.MIN_REST_HOURS_BETWEEN_SHIFTS}h rest after ${s.date}`);
      } else if (sStart >= newEnd && sStart - newEnd < minRestMs) {
        reasons.push(`Less than ${PAYROLL_CONSTANTS.MIN_REST_HOURS_BETWEEN_SHIFTS}h rest before ${s.date}`);
      }
    }

    // 5. Post-rest-day graveyard pivot
    const priorGraveyard = staffShifts.some((s) => {
      const diffDays = (Date.parse(`${date}T00:00:00Z`) - Date.parse(`${s.date}T00:00:00Z`)) / 86_400_000;
      return diffDays >= 2 && diffDays <= 3 && isGraveyardShift(s);
    });
    if (priorGraveyard && isGraveyardShift({ start_time: startTime, end_time: endTime })) {
      reasons.push('Post-rest-day pivot requires Morning/Mid shift after graveyard');
    }

    return { valid: reasons.length === 0, reasons };
  }
}
