import type { Holiday, LeaveRequest, Shift, ShiftLog } from '../../types/database.types';

export interface CalendarHoliday extends Holiday {
  source: 'PH_AUTO' | 'CUSTOM';
}

export interface HolidayEntitlementResult {
  entitled: boolean;
  checkedDate: string | null;
  lookedPastRestDays: number;
  reason: string;
}

const pad2 = (n: number): string => String(n).padStart(2, '0');

const toIsoUtc = (year: number, month1To12: number, day: number): string =>
  `${year}-${pad2(month1To12)}-${pad2(day)}`;

const addDaysIsoUtc = (isoDate: string, delta: number): string => {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, (m ?? 1) - 1, (d ?? 1) + delta)).toISOString().slice(0, 10);
};

const weekdayUtc = (isoDate: string): string => {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1)).toLocaleDateString('en-US', {
    weekday: 'long',
    timeZone: 'UTC'
  });
};

/**
 * Anonymous Gregorian algorithm (Meeus/Jones/Butcher) for Easter Sunday.
 */
export function computeEasterSundayIso(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return toIsoUtc(year, month, day);
}

/**
 * Philippine National Heroes Day: Last Monday of August.
 */
export function computeNationalHeroesDayIso(year: number): string {
  const aug31 = new Date(Date.UTC(year, 7, 31));
  const dow = aug31.getUTCDay(); // 0=Sun, 1=Mon, ...
  const offset = (dow + 6) % 7; // days back to Monday
  return toIsoUtc(year, 8, 31 - offset);
}

const CHINESE_NEW_YEAR_BY_YEAR: Record<number, string> = {
  2024: '2024-02-10',
  2025: '2025-01-29',
  2026: '2026-02-17',
  2027: '2027-02-06',
  2028: '2028-01-26',
  2029: '2029-02-13',
  2030: '2030-02-03'
};

/**
 * Generates official Philippine Regular and Special Non-Working Holidays for any year.
 */
export function getPhilippineHolidaysForYear(year: number): CalendarHoliday[] {
  const easter = computeEasterSundayIso(year);
  const maundyThursday = addDaysIsoUtc(easter, -3);
  const goodFriday = addDaysIsoUtc(easter, -2);
  const blackSaturday = addDaysIsoUtc(easter, -1);
  const heroesDay = computeNationalHeroesDayIso(year);

  const items: Array<{ date: string; name: string; type: 'Regular' | 'Special' }> = [
    { date: toIsoUtc(year, 1, 1), name: "New Year's Day", type: 'Regular' },
    { date: toIsoUtc(year, 2, 25), name: 'EDSA People Power Revolution Anniversary', type: 'Special' },
    { date: maundyThursday, name: 'Maundy Thursday', type: 'Regular' },
    { date: goodFriday, name: 'Good Friday', type: 'Regular' },
    { date: blackSaturday, name: 'Black Saturday', type: 'Special' },
    { date: toIsoUtc(year, 4, 9), name: 'Araw ng Kagitingan (Day of Valor)', type: 'Regular' },
    { date: toIsoUtc(year, 5, 1), name: 'Labor Day', type: 'Regular' },
    { date: toIsoUtc(year, 6, 12), name: 'Independence Day', type: 'Regular' },
    { date: toIsoUtc(year, 8, 21), name: 'Ninoy Aquino Day', type: 'Special' },
    { date: heroesDay, name: 'National Heroes Day', type: 'Regular' },
    { date: toIsoUtc(year, 11, 1), name: "All Saints' Day", type: 'Special' },
    { date: toIsoUtc(year, 11, 2), name: "All Souls' Day", type: 'Special' },
    { date: toIsoUtc(year, 11, 30), name: 'Bonifacio Day', type: 'Regular' },
    { date: toIsoUtc(year, 12, 8), name: 'Feast of the Immaculate Conception', type: 'Special' },
    { date: toIsoUtc(year, 12, 24), name: 'Christmas Eve', type: 'Special' },
    { date: toIsoUtc(year, 12, 25), name: 'Christmas Day', type: 'Regular' },
    { date: toIsoUtc(year, 12, 30), name: 'Rizal Day', type: 'Regular' },
    { date: toIsoUtc(year, 12, 31), name: 'Last Day of the Year', type: 'Special' }
  ];

  const cny = CHINESE_NEW_YEAR_BY_YEAR[year];
  if (cny) {
    items.push({ date: cny, name: 'Chinese New Year', type: 'Special' });
  }

  return items
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((h) => ({
      id: `ph-auto-${h.date}`,
      date: h.date,
      name: h.name,
      type: h.type,
      source: 'PH_AUTO'
    }));
}

/**
 * Merges saved/custom DB holidays with official auto-generated Philippine holidays.
 * Any saved holiday on the same YYYY-MM-DD takes precedence over the auto entry.
 */
export function mergeWithPhilippineHolidays(
  savedHolidays: Holiday[],
  years: number[]
): CalendarHoliday[] {
  const byDate = new Map<string, CalendarHoliday>();

  for (const year of years) {
    for (const autoHoliday of getPhilippineHolidaysForYear(year)) {
      byDate.set(autoHoliday.date, autoHoliday);
    }
  }

  for (const custom of savedHolidays) {
    byDate.set(custom.date, {
      ...custom,
      source: 'CUSTOM'
    });
  }

  return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
}

export function findHolidayForDate(
  isoDate: string,
  savedHolidays: Holiday[]
): CalendarHoliday | null {
  const year = Number(isoDate.slice(0, 4));
  const merged = mergeWithPhilippineHolidays(
    savedHolidays,
    Number.isFinite(year) ? [year] : []
  );
  return merged.find((h) => h.date === isoDate) ?? null;
}

/**
 * Philippine DOLE Holiday Pay Preceding-Workday Entitlement Rule (with Rest-Day Lookback):
 * - For Regular Holidays:
 *   1. If the employee was scheduled to work the day immediately before the holiday,
 *      they must be PRESENT (valid, non-invalidated attendance log) or on APPROVED PAID LEAVE.
 *   2. If the day before the holiday was the employee's Rest Day (or another holiday),
 *      walk backward to the last scheduled working day immediately before the rest day(s)
 *      and require presence (or approved paid leave) on that workday.
 *   3. Absent or HR-invalidated on that required preceding workday => holiday pay forfeited.
 * - For Special Non-Working Holidays:
 *   When worked, employees receive the 130% special holiday rate without preceding-day forfeiture.
 */
export function checkDoleHolidayEntitlement(params: {
  empId: string;
  holidayDate: string;
  holidayType: 'Regular' | 'Special' | null;
  shifts: Shift[];
  shiftLogs: ShiftLog[];
  approvedLeaves: LeaveRequest[];
  holidays?: Holiday[];
  staffRestriction?: string | null;
  maxLookbackDays?: number;
}): HolidayEntitlementResult {
  const {
    empId,
    holidayDate,
    holidayType,
    shifts,
    shiftLogs,
    approvedLeaves,
    holidays = [],
    staffRestriction,
    maxLookbackDays = 7
  } = params;

  if (!holidayType) {
    return {
      entitled: true,
      checkedDate: null,
      lookedPastRestDays: 0,
      reason: 'Ordinary working day'
    };
  }

  if (holidayType === 'Special') {
    return {
      entitled: true,
      checkedDate: null,
      lookedPastRestDays: 0,
      reason: 'Special Non-Working Holiday (worked rate applies)'
    };
  }

  const holidayYear = Number(holidayDate.slice(0, 4));
  const mergedHolidays = mergeWithPhilippineHolidays(
    holidays,
    Number.isFinite(holidayYear) ? [holidayYear - 1, holidayYear] : []
  );
  const holidayDates = new Set(mergedHolidays.map((h) => h.date));

  const empShifts = shifts.filter((s) => s.emp_id === empId && !s.is_standby);
  const empLogs = shiftLogs.filter((l) => l.emp_id === empId);
  const empLeaves = approvedLeaves.filter((l) => l.emp_id === empId && l.status === 'Approved');

  const isPresentOn = (isoDate: string): boolean => {
    const validLog = empLogs.some(
      (l) => l.date === isoDate && Boolean(l.time_in) && !l.is_invalidated
    );
    if (validLog) return true;

    const onPaidLeave = empLeaves.some(
      (l) =>
        l.is_paid &&
        l.type !== 'Schedule Request' &&
        l.start_date <= isoDate &&
        l.end_date >= isoDate
    );
    return onPaidLeave;
  };

  const isRestDayMarker = (isoDate: string): boolean => {
    const requestedOff = empLeaves.some(
      (l) =>
        l.type === 'Schedule Request' &&
        l.duration === 'Rest Day' &&
        l.start_date <= isoDate &&
        l.end_date >= isoDate
    );
    if (requestedOff) return true;
    if (staffRestriction && staffRestriction !== 'None') {
      return weekdayUtc(isoDate).toLowerCase() === staffRestriction.trim().toLowerCase();
    }
    return false;
  };

  const hasAnyRecentSchedule = empShifts.some((s) => {
    const earliest = addDaysIsoUtc(holidayDate, -maxLookbackDays);
    return s.date >= earliest && s.date < holidayDate;
  });

  let lookedPastRestDays = 0;

  for (let step = 1; step <= maxLookbackDays; step++) {
    const checkDate = addDaysIsoUtc(holidayDate, -step);

    // Successive holidays rule: skip prior holidays and keep looking back to the workday before them
    if (holidayDates.has(checkDate)) {
      continue;
    }

    const hadScheduledShift = empShifts.some((s) => s.date === checkDate);

    if (hasAnyRecentSchedule) {
      if (!hadScheduledShift) {
        // Employee had no scheduled shift on this date => Rest Day / Day Off; walk back further
        lookedPastRestDays++;
        continue;
      }

      // Found the immediate preceding scheduled workday (before any rest day(s))
      const present = isPresentOn(checkDate);
      if (present) {
        return {
          entitled: true,
          checkedDate: checkDate,
          lookedPastRestDays,
          reason:
            lookedPastRestDays > 0
              ? `Entitled — present on last scheduled shift before rest day (${checkDate})`
              : `Entitled — present on preceding scheduled shift (${checkDate})`
        };
      }

      const wasInvalidated = empLogs.some((l) => l.date === checkDate && l.is_invalidated);
      return {
        entitled: false,
        checkedDate: checkDate,
        lookedPastRestDays,
        reason: wasInvalidated
          ? `Holiday pay forfeited — preceding shift (${checkDate}) was invalidated by HR`
          : lookedPastRestDays > 0
          ? `Holiday pay forfeited — absent on last scheduled shift before rest day (${checkDate})`
          : `Holiday pay forfeited — absent on preceding scheduled shift (${checkDate})`
      };
    }

    // Fallback when no shift schedule rows exist in DB for the lookback window:
    // skip explicit rest day restriction, then check attendance log on the day before.
    if (isRestDayMarker(checkDate)) {
      lookedPastRestDays++;
      continue;
    }

    if (isPresentOn(checkDate)) {
      return {
        entitled: true,
        checkedDate: checkDate,
        lookedPastRestDays,
        reason:
          lookedPastRestDays > 0
            ? `Entitled — present before rest day (${checkDate})`
            : `Entitled — present on preceding workday (${checkDate})`
      };
    }

    // If an employee has an invalidated log on that preceding workday, forfeit
    if (empLogs.some((l) => l.date === checkDate && l.is_invalidated)) {
      return {
        entitled: false,
        checkedDate: checkDate,
        lookedPastRestDays,
        reason: `Holiday pay forfeited — preceding attendance (${checkDate}) was invalidated by HR`
      };
    }

    return {
      entitled: true,
      checkedDate: null,
      lookedPastRestDays,
      reason: 'No preceding scheduled shift on record (entitled)'
    };
  }

  return {
    entitled: true,
    checkedDate: null,
    lookedPastRestDays,
    reason: 'No preceding scheduled shift within 7-day lookback (entitled)'
  };
}
