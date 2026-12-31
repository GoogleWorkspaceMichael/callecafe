import { PAYROLL_CONSTANTS, WEEKDAYS } from '../../config/constants';
import type { LeaveRequest, Location, Shift, Staff } from '../../types/database.types';
import { toMinutes } from '../payroll/PayrollCalculator';

export type ShiftBand = 'MORNING' | 'MID' | 'CLOSING' | 'OVERNIGHT';

export type BranchHoursContext = Pick<Location, 'is_24_hours' | 'open_time' | 'close_time'>;

export interface ShiftCandidateCheck {
  valid: boolean;
  reasons: string[];
}

export const dayNameOfUtc = (isoDate: string): string => {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1)).toLocaleDateString('en-US', {
    weekday: 'long',
    timeZone: 'UTC'
  });
};

const addDaysIsoUtc = (isoDate: string, delta: number): string => {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, (m ?? 1) - 1, (d ?? 1) + delta)).toISOString().slice(0, 10);
};

const toAbsoluteRange = (date: string, start: string, end: string): [number, number] => {
  const baseMs = Date.parse(`${date}T00:00:00Z`);
  const s = baseMs + toMinutes(start) * 60_000;
  let e = baseMs + toMinutes(end) * 60_000;
  if (e <= s) e += 24 * 60 * 60_000;
  return [s, e];
};

/**
 * Classifies a shift dynamically using the branch's operating mode:
 *
 * 1. 24-Hour Branches (`is_24_hours === true`) — continuous 4-band cycle:
 *    - MORNING:   04:00–09:59 (e.g. 8am-5pm, 9am-6pm)
 *    - MID:       10:00–14:59 (e.g. 10am-7pm, 11am-8pm, 12nn-9pm, 1pm-10pm, 2pm-11pm)
 *    - CLOSING:   15:00–20:59 (Evening: 3pm-12am, 5pm-2am, 6pm-3am)
 *    - OVERNIGHT: 21:00–03:59 (Graveyard: 9pm-6am, 11pm-8am, 12am-9am)
 *
 * 2. Standard Operating Hours Branches (`open_time` & `close_time` configured, e.g. 08:00–02:00):
 *    - MORNING (Opening): Starts within 45 mins of branch `open_time` (e.g. 8am-5pm)
 *    - CLOSING (Closing): Ends within 45 mins of branch `close_time` (e.g. 5pm-2am)
 *    - OVERNIGHT: Starts after 21:00 or before 04:00 when not aligned to open/close
 *    - MID (Mid Shift): All staggered shifts strictly between Opening and Closing
 *      (e.g. 9am-6pm, 10am-7pm, 11am-8pm, 12nn-9pm, 1pm-10pm, 2pm-11pm, 3pm-12am)
 *
 * 3. Fallback (no branchHours provided): uses standard 4-band time ranges.
 */
export function classifyShiftBand(
  startTime: string,
  endTime?: string,
  branchHours?: BranchHoursContext | null
): ShiftBand {
  const startMin = toMinutes(startTime);

  // 24-hour continuous 4-band cycle
  if (branchHours?.is_24_hours) {
    if (startMin >= 21 * 60 || startMin < 4 * 60) return 'OVERNIGHT';
    if (startMin < 10 * 60) return 'MORNING';
    if (startMin < 15 * 60) return 'MID';
    return 'CLOSING';
  }

  // Standard operating-hours dynamic classification relative to branch open & close times
  if (branchHours && branchHours.open_time && branchHours.close_time) {
    const openMin = toMinutes(branchHours.open_time);
    let closeMin = toMinutes(branchHours.close_time);
    if (closeMin <= openMin) closeMin += 1440;

    let sMin = startMin;
    if (sMin < openMin - 120 && closeMin > 1440) {
      sMin += 1440;
    }

    // Starts at store opening (within 45 mins of open_time)
    if (Math.abs(sMin - openMin) <= 45) {
      return 'MORNING';
    }

    // Ends at store closing (within 45 mins of close_time)
    if (endTime) {
      let eMin = toMinutes(endTime);
      while (eMin <= sMin) eMin += 1440;
      if (Math.abs(eMin - closeMin) <= 45) {
        return 'CLOSING';
      }
    }

    // Late graveyard start (21:00–03:59)
    if (startMin >= 21 * 60 || startMin < 4 * 60) {
      return 'OVERNIGHT';
    }

    // If no endTime was supplied, fallback near close_time (within ~9h of close)
    if (!endTime && closeMin - sMin <= 9 * 60 + 45 && closeMin - sMin >= 7 * 60) {
      return 'CLOSING';
    }

    // Everything staggered strictly between Opening and Closing is Mid Shift
    return 'MID';
  }

  // Legacy / default 4-band classification when no branch context is supplied
  if (startMin >= 21 * 60 || startMin < 4 * 60) return 'OVERNIGHT';
  if (startMin < 10 * 60) return 'MORNING';
  if (startMin < 15 * 60) return 'MID';
  return 'CLOSING';
}

export function formatShiftBandLabel(band: ShiftBand, branchHours?: BranchHoursContext | null): string {
  if (branchHours?.is_24_hours) {
    switch (band) {
      case 'MORNING':
        return 'Morning';
      case 'MID':
        return 'Mid';
      case 'CLOSING':
        return 'Evening';
      case 'OVERNIGHT':
        return 'Graveyard';
    }
  }
  if (branchHours) {
    switch (band) {
      case 'MORNING':
        return 'Opening';
      case 'MID':
        return 'Mid Shift';
      case 'CLOSING':
        return 'Closing';
      case 'OVERNIGHT':
        return 'Overnight';
    }
  }
  switch (band) {
    case 'MORNING':
      return 'Morning';
    case 'MID':
      return 'Mid Shift';
    case 'CLOSING':
      return 'Closing';
    case 'OVERNIGHT':
      return 'Overnight';
  }
}

export function requestPreferenceMatchesBand(preference: string, band: ShiftBand): boolean {
  if (preference === 'Morning') return band === 'MORNING';
  if (preference === 'Mid') return band === 'MID';
  if (preference === 'Closing') return band === 'CLOSING' || band === 'OVERNIGHT';
  if (preference === 'Overnight') return band === 'OVERNIGHT';
  return false;
}

const isTrueOvernightShift = (
  shift: Pick<Shift, 'start_time' | 'end_time'>,
  branchHours?: BranchHoursContext | null
): boolean => classifyShiftBand(shift.start_time, shift.end_time, branchHours) === 'OVERNIGHT';

const normalizeWeekday = (raw: string | null | undefined): string | null => {
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed === 'none') return null;
  return WEEKDAYS.find((w) => w.toLowerCase() === trimmed) ?? null;
};

/**
 * Computes deterministic weekly rest days for each employee in a branch pool:
 * - Regular staff get 1 rest day/week (profile `restriction` if set, otherwise 1 auto-staggered non-peak weekday).
 * - Part-Time staff get 2 rest days/week (ensuring max 5 working days/week), preferring non-peak weekdays.
 */
export function resolveEffectiveRestDays(
  staffPool: Staff[],
  peakDays: string[] = ['Friday', 'Saturday', 'Sunday']
): Map<string, string[]> {
  const peakSet = new Set(
    (peakDays.length > 0 ? peakDays : ['Friday', 'Saturday', 'Sunday']).map((d) => d.toLowerCase())
  );
  const baseOrder = ['Tuesday', 'Wednesday', 'Thursday', 'Monday', 'Friday', 'Saturday', 'Sunday'];
  const nonPeakOrder = baseOrder.filter((d) => !peakSet.has(d.toLowerCase()));
  const peakOrder = baseOrder.filter((d) => peakSet.has(d.toLowerCase()));
  const staggerOrder = [...nonPeakOrder, ...peakOrder];

  const byBranch = new Map<string, Staff[]>();
  for (const s of staffPool) {
    const list = byBranch.get(s.branch) ?? [];
    list.push(s);
    byBranch.set(s.branch, list);
  }

  const result = new Map<string, string[]>();
  for (const group of byBranch.values()) {
    const sorted = [...group].sort((a, b) => a.role.localeCompare(b.role) || a.emp_id.localeCompare(b.emp_id));
    let staggerCursor = 0;
    for (const s of sorted) {
      const fixed = normalizeWeekday(s.restriction);
      if (s.type === 'Part-Time') {
        const first = fixed ?? staggerOrder[staggerCursor % staggerOrder.length];
        if (!fixed) staggerCursor++;
        let second = staggerOrder[(staggerCursor + 1) % staggerOrder.length];
        if (second.toLowerCase() === first.toLowerCase()) {
          second = staggerOrder[(staggerCursor + 2) % staggerOrder.length];
        }
        staggerCursor++;
        result.set(s.emp_id, [first, second]);
      } else if (fixed) {
        result.set(s.emp_id, [fixed]);
      } else {
        result.set(s.emp_id, [staggerOrder[staggerCursor % staggerOrder.length]]);
        staggerCursor++;
      }
    }
  }
  return result;
}

export class ShiftRuleValidator {
  public validateAssignment(params: {
    staff: Staff;
    date: string;
    startTime: string;
    endTime: string;
    existingShifts: Shift[];
    approvedLeaves: LeaveRequest[];
    isCorporateFlexi?: boolean;
    effectiveRestDays?: string[];
    ignoreAutoRestDay?: boolean;
    branchHours?: BranchHoursContext | null;
  }): ShiftCandidateCheck {
    const reasons: string[] = [];
    const {
      staff,
      date,
      startTime,
      endTime,
      existingShifts,
      approvedLeaves,
      isCorporateFlexi,
      effectiveRestDays,
      ignoreAutoRestDay,
      branchHours
    } = params;
    const weekday = dayNameOfUtc(date);

    // 1. Approved Manager Schedule Request — Requested Day Off
    const hasApprovedDayOff = approvedLeaves.some(
      (l) =>
        l.emp_id === staff.emp_id &&
        l.status === 'Approved' &&
        l.type === 'Schedule Request' &&
        l.duration === 'Rest Day' &&
        l.start_date <= date &&
        l.end_date >= date
    );
    if (hasApprovedDayOff) {
      reasons.push('Approved requested day off');
    }

    // 2. Approved full-day leave (Sick, Vacation, Emergency, etc.)
    const onFullLeave = approvedLeaves.some(
      (l) =>
        l.emp_id === staff.emp_id &&
        l.status === 'Approved' &&
        l.type !== 'Schedule Request' &&
        l.duration === 'Full' &&
        l.start_date <= date &&
        l.end_date >= date
    );
    if (onFullLeave) reasons.push('On approved full-day leave');

    // 3. Mandatory / auto-staggered weekly rest day
    const fixedRest = normalizeWeekday(staff.restriction);
    if (!isCorporateFlexi && !ignoreAutoRestDay) {
      if (fixedRest && fixedRest.toLowerCase() === weekday.toLowerCase()) {
        reasons.push(`Rest day restriction (${fixedRest})`);
      } else if (
        effectiveRestDays &&
        effectiveRestDays.some((d) => d.toLowerCase() === weekday.toLowerCase())
      ) {
        reasons.push(
          staff.type === 'Part-Time'
            ? `Part-Time rest day (${weekday})`
            : `Auto-staggered rest day (${weekday})`
        );
      }
    }

    // 4. Rolling 7-day working-day caps (Part-Time: max 5 days/week, Regular: max 6 days/week)
    const targetMs = Date.parse(`${date}T00:00:00Z`);
    const weekStartMs = targetMs - 6 * 24 * 60 * 60_000;
    const staffShifts = existingShifts.filter((s) => s.emp_id === staff.emp_id && !s.is_standby);
    const sameWeekCount = staffShifts.filter((s) => {
      const ms = Date.parse(`${s.date}T00:00:00Z`);
      return ms >= weekStartMs && ms <= targetMs && s.date !== date;
    }).length;

    if (staff.type === 'Part-Time') {
      if (sameWeekCount >= PAYROLL_CONSTANTS.PART_TIME_WEEKLY_SHIFT_CAP) {
        reasons.push(`Part-Time cap reached (${PAYROLL_CONSTANTS.PART_TIME_WEEKLY_SHIFT_CAP} working days/week)`);
      }

      // Student / Part-Time availability window check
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
    } else if (!isCorporateFlexi && sameWeekCount >= PAYROLL_CONSTANTS.REGULAR_WEEKLY_SHIFT_CAP) {
      reasons.push(`Weekly rest day required (max ${PAYROLL_CONSTANTS.REGULAR_WEEKLY_SHIFT_CAP} working days/week)`);
    }

    // 5. Minimum 10h cooldown between consecutive shifts + overlap guard
    const [newStart, newEnd] = toAbsoluteRange(date, startTime, endTime);
    const minRestMs = PAYROLL_CONSTANTS.MIN_REST_HOURS_BETWEEN_SHIFTS * 60 * 60_000;
    for (const s of staffShifts) {
      const [sStart, sEnd] = toAbsoluteRange(s.date, s.start_time, s.end_time);
      if (newStart < sEnd && newEnd > sStart) {
        reasons.push(`Overlaps existing shift (${s.date} ${s.start_time}-${s.end_time})`);
      } else if (newStart >= sEnd && newStart - sEnd < minRestMs) {
        reasons.push(`Less than ${PAYROLL_CONSTANTS.MIN_REST_HOURS_BETWEEN_SHIFTS}h cooldown after ${s.date}`);
      } else if (sStart >= newEnd && sStart - newEnd < minRestMs) {
        reasons.push(`Less than ${PAYROLL_CONSTANTS.MIN_REST_HOURS_BETWEEN_SHIFTS}h cooldown before ${s.date}`);
      }
    }

    // 6. Smart shift-band guard: no backward jump to Morning/Opening after yesterday's Mid/Closing/Graveyard
    const newBand = classifyShiftBand(startTime, endTime, branchHours);
    const prevDate = addDaysIsoUtc(date, -1);
    const nextDate = addDaysIsoUtc(date, 1);

    if (newBand === 'MORNING') {
      const workedLateYesterday = staffShifts.find((s) => {
        if (s.date !== prevDate) return false;
        const prevBand = classifyShiftBand(s.start_time, s.end_time, branchHours);
        return prevBand === 'MID' || prevBand === 'CLOSING' || prevBand === 'OVERNIGHT';
      });
      if (workedLateYesterday) {
        const prevLabel = formatShiftBandLabel(
          classifyShiftBand(workedLateYesterday.start_time, workedLateYesterday.end_time, branchHours),
          branchHours
        );
        reasons.push(`No backward jump to ${formatShiftBandLabel('MORNING', branchHours)} after ${prevLabel} shift (rest day required)`);
      }
    } else {
      const hasMorningTomorrow = staffShifts.some(
        (s) => s.date === nextDate && classifyShiftBand(s.start_time, s.end_time, branchHours) === 'MORNING'
      );
      if (hasMorningTomorrow) {
        reasons.push(`Would create a backward jump into tomorrow’s ${formatShiftBandLabel('MORNING', branchHours)} shift`);
      }
    }

    // 7. True Overnight / Graveyard (21:00–03:59 start) post-rest-day pivot
    if (isTrueOvernightShift({ start_time: startTime, end_time: endTime }, branchHours)) {
      const priorOvernight = staffShifts.some((s) => {
        const diffDays = (targetMs - Date.parse(`${s.date}T00:00:00Z`)) / 86_400_000;
        return diffDays >= 2 && diffDays <= 3 && isTrueOvernightShift(s, branchHours);
      });
      if (priorOvernight) {
        reasons.push('Post-rest-day pivot requires Morning/Mid shift after Overnight');
      }
    }

    return { valid: reasons.length === 0, reasons };
  }
}
