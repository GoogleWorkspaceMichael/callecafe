import type { DayMode } from '../../config/constants';
import type { BranchShiftTemplate, Holiday, LeaveRequest, Location, Shift, Staff } from '../../types/database.types';
import { ShiftRuleValidator } from './ShiftRuleValidator';

export interface UnfilledSlot {
  date: string;
  template: string;
  role: string;
  isCritical: boolean;
  reason: string;
}

export interface AutoScheduleDayResult {
  date: string;
  dayMode: DayMode;
  modeReason: string;
  shifts: Shift[];
  unfilledSlots: UnfilledSlot[];
  standbyEmpIds: string[];
}

export interface AutoScheduleResult {
  shifts: Shift[];
  unfilledSlots: UnfilledSlot[];
  standbyEmpIds: string[];
  days: AutoScheduleDayResult[];
}

export function addDaysIso(isoDate: string, delta: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m ?? 1) - 1, (d ?? 1) + delta));
  return dt.toISOString().slice(0, 10);
}

export function weekdayOfIso(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1)).toLocaleDateString('en-US', {
    weekday: 'long',
    timeZone: 'UTC'
  });
}

/**
 * Automatically selects REGULAR, PEAK, or LOW_TRAFFIC from the branch PDF pattern,
 * branch peak_days, and holiday calendar — zero manual mode selection required.
 */
export function resolveDayMode(params: {
  location: Pick<Location, 'name' | 'peak_days'>;
  date: string;
  holidays: Holiday[];
  templates: BranchShiftTemplate[];
}): { dayMode: DayMode; reason: string } {
  const { location, date, holidays, templates } = params;
  const activeForBranch = templates.filter((t) => t.branch === location.name && t.is_active);
  const hasLowTraffic = activeForBranch.some((t) => t.day_mode === 'LOW_TRAFFIC');
  const hasPeak = activeForBranch.some((t) => t.day_mode === 'PEAK');

  const holiday = holidays.find((h) => h.date === date);
  if (holiday && hasLowTraffic) {
    return { dayMode: 'LOW_TRAFFIC', reason: `Holiday (${holiday.name})` };
  }

  const weekday = weekdayOfIso(date);
  const peakDays = location.peak_days && location.peak_days.length > 0
    ? location.peak_days
    : ['Friday', 'Saturday', 'Sunday'];
  if (peakDays.some((d) => d.toLowerCase() === weekday.toLowerCase()) && hasPeak) {
    return { dayMode: 'PEAK', reason: `Peak day (${weekday.slice(0, 3)})` };
  }

  if (holiday) {
    return { dayMode: 'REGULAR', reason: `Holiday (${holiday.name}) · Regular blueprint` };
  }

  return { dayMode: 'REGULAR', reason: `Regular (${weekday.slice(0, 3)})` };
}

function selectTemplatesForDay(
  templates: BranchShiftTemplate[],
  branch: string,
  dayMode: DayMode
): BranchShiftTemplate[] {
  const active = templates.filter((t) => t.branch === branch && t.is_active);
  const exact = active.filter((t) => t.day_mode === dayMode);
  if (exact.length > 0) return exact;
  return active.filter((t) => t.day_mode === 'REGULAR');
}

/**
 * Constraint-aware, fair auto-scheduler supporting Single Day, 1 Week (7 days),
 * and 30 Days with automatic PDF day-mode detection and optional per-day overrides.
 */
export class AutoScheduleEngine {
  constructor(private readonly validator: ShiftRuleValidator) {}

  public generateDay(params: {
    branch: string;
    date: string;
    dayMode: DayMode;
    modeReason?: string;
    templates: BranchShiftTemplate[];
    staffPool: Staff[];
    existingShifts: Shift[];
    approvedLeaves: LeaveRequest[];
  }): AutoScheduleDayResult {
    const { branch, date, dayMode, modeReason, templates, staffPool, approvedLeaves } = params;
    const branchTemplates = selectTemplatesForDay(templates, branch, dayMode);
    // Exclude suspended or locked staff from auto-scheduling
    const activePool = staffPool.filter(
      (s) => s.branch === branch && s.account_status !== 'Suspended' && !s.is_locked
    );

    // Replace only the generated target date's shifts during ranking/conflict checks
    const workingShifts = [...params.existingShifts];
    const created: Shift[] = [];
    const unfilledSlots: UnfilledSlot[] = [];
    const usedToday = new Set<string>(
      workingShifts.filter((s) => s.date === date && !s.is_standby).map((s) => s.emp_id)
    );

    const recentWindowStart = addDaysIso(date, -6);
    const weeklyShiftCount = (empId: string) =>
      workingShifts.filter((s) => s.emp_id === empId && !s.is_standby && s.date >= recentWindowStart && s.date <= date).length;

    const tryAssignRole = (tpl: BranchShiftTemplate, role: string, count: number, isCritical: boolean) => {
      const isFlexible = role.toLowerCase() === 'any';
      for (let i = 0; i < count; i++) {
        const eligible: Array<{ staff: Staff; isPrimary: boolean; recentCount: number }> = [];
        const rejectionReasons = new Map<string, number>();

        for (const s of activePool) {
          if (usedToday.has(s.emp_id)) continue;
          const isPrimary = isFlexible ? true : s.role === role;
          const isSecondary = !isFlexible && (s.secondary_roles ?? []).includes(role);
          if (!isPrimary && !isSecondary) continue;

          const check = this.validator.validateAssignment({
            staff: s,
            date,
            startTime: tpl.start_time,
            endTime: tpl.end_time,
            existingShifts: workingShifts,
            approvedLeaves
          });

          if (check.valid) {
            eligible.push({ staff: s, isPrimary, recentCount: weeklyShiftCount(s.emp_id) });
          } else {
            const firstReason = check.reasons[0] ?? 'Unavailable';
            rejectionReasons.set(firstReason, (rejectionReasons.get(firstReason) ?? 0) + 1);
          }
        }

        if (eligible.length === 0) {
          let reason = isFlexible
            ? 'No active available staff left for flexible slot'
            : `No eligible ${role} available`;
          if (rejectionReasons.size > 0) {
            const topReason = Array.from(rejectionReasons.entries()).sort((a, b) => b[1] - a[1])[0][0];
            reason = topReason;
          }
          unfilledSlots.push({ date, template: tpl.shift_name, role, isCritical, reason });
          continue;
        }

        // Fair ranking: primary role match -> fewest shifts in 7-day window -> Regular before Part-Time -> deterministic ID
        eligible.sort((a, b) => {
          if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
          if (a.recentCount !== b.recentCount) return a.recentCount - b.recentCount;
          if (a.staff.type !== b.staff.type) return a.staff.type === 'Regular' ? -1 : 1;
          return a.staff.emp_id.localeCompare(b.staff.emp_id);
        });

        const chosen = eligible[0].staff;
        const assignedRole = isFlexible ? chosen.role : role;
        const shift: Shift = {
          id: `SHF-${date}-${tpl.shift_name.replace(/\s+/g, '')}-${role.replace(/\s+/g, '')}-${i}-${chosen.emp_id}`,
          emp_id: chosen.emp_id,
          barista: chosen.name,
          branch,
          date,
          start_time: tpl.start_time,
          end_time: tpl.end_time,
          role: assignedRole,
          is_standby: false
        };
        created.push(shift);
        workingShifts.push(shift);
        usedToday.add(chosen.emp_id);
      }
    };

    for (const tpl of branchTemplates) {
      for (const [role, qty] of Object.entries(tpl.critical_roles ?? {})) {
        tryAssignRole(tpl, role, qty, true);
      }
      for (const [role, qty] of Object.entries(tpl.buffer_roles ?? {})) {
        tryAssignRole(tpl, role, qty, false);
      }
    }

    const standbyEmpIds = activePool
      .filter((s) => !usedToday.has(s.emp_id))
      .sort((a, b) => weeklyShiftCount(a.emp_id) - weeklyShiftCount(b.emp_id))
      .slice(0, 2)
      .map((s) => s.emp_id);

    return {
      date,
      dayMode,
      modeReason: modeReason ?? dayMode,
      shifts: created,
      unfilledSlots,
      standbyEmpIds
    };
  }

  public generateRange(params: {
    location: Pick<Location, 'name' | 'peak_days'>;
    startDate: string;
    numDays: number;
    templates: BranchShiftTemplate[];
    staffPool: Staff[];
    existingShifts: Shift[];
    approvedLeaves: LeaveRequest[];
    holidays: Holiday[];
    modeOverrides?: Record<string, DayMode>;
  }): AutoScheduleResult {
    const {
      location,
      startDate,
      numDays,
      templates,
      staffPool,
      approvedLeaves,
      holidays,
      modeOverrides = {}
    } = params;

    const totalDays = Math.max(1, Math.min(31, Math.floor(numDays)));
    const targetDates = new Set(Array.from({ length: totalDays }, (_, i) => addDaysIso(startDate, i)));
    // Ignore pre-existing shifts for this branch inside the regenerated range so regeneration is clean and duplicate-free
    const rollingShifts = params.existingShifts.filter(
      (s) => !(s.branch === location.name && targetDates.has(s.date))
    );

    const days: AutoScheduleDayResult[] = [];
    const allCreated: Shift[] = [];
    const allUnfilled: UnfilledSlot[] = [];

    for (let i = 0; i < totalDays; i++) {
      const date = addDaysIso(startDate, i);
      const auto = resolveDayMode({ location, date, holidays, templates });
      const override = modeOverrides[date];
      const dayMode = override ?? auto.dayMode;
      const modeReason = override ? `Override (${weekdayOfIso(date).slice(0, 3)})` : auto.reason;

      const dayResult = this.generateDay({
        branch: location.name,
        date,
        dayMode,
        modeReason,
        templates,
        staffPool,
        existingShifts: rollingShifts,
        approvedLeaves
      });

      days.push(dayResult);
      allCreated.push(...dayResult.shifts);
      allUnfilled.push(...dayResult.unfilledSlots);
      rollingShifts.push(...dayResult.shifts);
    }

    return {
      shifts: allCreated,
      unfilledSlots: allUnfilled,
      standbyEmpIds: days[0]?.standbyEmpIds ?? [],
      days
    };
  }
}
