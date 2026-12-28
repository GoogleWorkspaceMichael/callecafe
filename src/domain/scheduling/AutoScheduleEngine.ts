import { PAYROLL_CONSTANTS, type DayMode } from '../../config/constants';
import type { BranchShiftTemplate, Holiday, LeaveRequest, Location, Shift, Staff } from '../../types/database.types';
import { findHolidayForDate } from '../payroll/PhilippineHolidayCalendar';
import {
  ShiftRuleValidator,
  classifyShiftBand,
  requestPreferenceMatchesBand,
  resolveEffectiveRestDays,
  type BranchHoursContext
} from './ShiftRuleValidator';

export interface UnfilledSlot {
  date: string;
  template: string;
  role: string;
  isCritical: boolean;
  reason: string;
}

export interface RestingStaffEntry {
  emp_id: string;
  name: string;
  reason: string;
}

export interface AutoScheduleDayResult {
  date: string;
  dayMode: DayMode;
  modeReason: string;
  shifts: Shift[];
  unfilledSlots: UnfilledSlot[];
  standbyEmpIds: string[];
  restingStaff: RestingStaffEntry[];
  requestedShiftIds: string[];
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

  const holiday = findHolidayForDate(date, holidays);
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

interface PendingSlot {
  tpl: BranchShiftTemplate;
  role: string;
  isCritical: boolean;
  remaining: number;
  filledCount: number;
}

/**
 * Smart, constraint-aware auto-scheduler supporting Single Day, 1 Week (7 days),
 * and 30 Days with:
 * - Manager-approved employee Schedule Requests honored first
 * - Guaranteed weekly rest days (Regular: 1 rest day / max 6 working days; Part-Time: 2 rest days / max 5 working days)
 * - Minimum 10-hour cooldown + no backward jump to Morning after Mid/Closing/Overnight
 * - Shift-band continuity & primary-first cross-trained backup role filling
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
    peakDays?: string[];
    precomputedRestDays?: Map<string, string[]>;
    branchHours?: BranchHoursContext | null;
  }): AutoScheduleDayResult {
    const {
      branch,
      date,
      dayMode,
      modeReason,
      templates,
      staffPool,
      approvedLeaves,
      peakDays,
      precomputedRestDays,
      branchHours
    } = params;
    const branchTemplates = selectTemplatesForDay(templates, branch, dayMode);
    // Exclude suspended or locked staff from auto-scheduling
    const activePool = staffPool.filter(
      (s) => s.branch === branch && s.account_status !== 'Suspended' && !s.is_locked
    );

    const restDayMap = precomputedRestDays ?? resolveEffectiveRestDays(activePool, peakDays);
    const weekday = weekdayOfIso(date);
    const prevDate = addDaysIso(date, -1);

    const workingShifts = [...params.existingShifts];
    const created: Shift[] = [];
    const unfilledSlots: UnfilledSlot[] = [];
    const requestedShiftIds: string[] = [];
    const usedToday = new Set<string>(
      workingShifts.filter((s) => s.date === date && !s.is_standby).map((s) => s.emp_id)
    );

    const recentWindowStart = addDaysIso(date, -6);
    const weeklyShiftCount = (empId: string) =>
      workingShifts.filter(
        (s) => s.emp_id === empId && !s.is_standby && s.date >= recentWindowStart && s.date <= date
      ).length;
    const totalShiftCount = (empId: string) =>
      workingShifts.filter((s) => s.emp_id === empId && !s.is_standby).length;

    const yesterdayBandOf = (empId: string) => {
      const prev = workingShifts.find((s) => s.emp_id === empId && !s.is_standby && s.date === prevDate);
      return prev ? classifyShiftBand(prev.start_time, prev.end_time, branchHours) : null;
    };

    // Flatten template demand into mutable pending slots
    const pendingSlots: PendingSlot[] = [];
    for (const tpl of branchTemplates) {
      for (const [role, qty] of Object.entries(tpl.critical_roles ?? {})) {
        if (qty > 0) pendingSlots.push({ tpl, role, isCritical: true, remaining: qty, filledCount: 0 });
      }
      for (const [role, qty] of Object.entries(tpl.buffer_roles ?? {})) {
        if (qty > 0) pendingSlots.push({ tpl, role, isCritical: false, remaining: qty, filledCount: 0 });
      }
    }

    // PASS 1: Honor Manager-Approved Employee Schedule Requests FIRST
    const approvedScheduleRequests = approvedLeaves.filter(
      (l) =>
        l.status === 'Approved' &&
        l.type === 'Schedule Request' &&
        l.start_date <= date &&
        l.end_date >= date
    );

    for (const req of approvedScheduleRequests) {
      if (req.duration === 'Rest Day') continue; // Enforced automatically by validator & restingStaff
      const staffMember = activePool.find((s) => s.emp_id === req.emp_id);
      if (!staffMember || usedToday.has(staffMember.emp_id)) continue;

      const matchingSlots = pendingSlots.filter(
        (slot) =>
          slot.remaining > 0 &&
          requestPreferenceMatchesBand(
            req.duration,
            classifyShiftBand(slot.tpl.start_time, slot.tpl.end_time, branchHours)
          )
      );

      // Rank matching slots: primary role -> secondary role -> flexible 'Any'; critical before buffer
      const rankedSlots = matchingSlots
        .map((slot) => {
          const isFlex = slot.role.toLowerCase() === 'any';
          const isPrimary = !isFlex && staffMember.role === slot.role;
          const isSecondary = !isFlex && (staffMember.secondary_roles ?? []).includes(slot.role);
          if (!isPrimary && !isSecondary && !isFlex) return null;
          const matchRank = isPrimary ? 0 : isSecondary ? 1 : 2;
          return { slot, matchRank, isFlex };
        })
        .filter((x): x is { slot: PendingSlot; matchRank: number; isFlex: boolean } => x !== null)
        .sort((a, b) => {
          if (a.matchRank !== b.matchRank) return a.matchRank - b.matchRank;
          if (a.slot.isCritical !== b.slot.isCritical) return a.slot.isCritical ? -1 : 1;
          return 0;
        });

      for (const candidate of rankedSlots) {
        const { slot, isFlex } = candidate;
        const check = this.validator.validateAssignment({
          staff: staffMember,
          date,
          startTime: slot.tpl.start_time,
          endTime: slot.tpl.end_time,
          existingShifts: workingShifts,
          approvedLeaves,
          effectiveRestDays: restDayMap.get(staffMember.emp_id),
          ignoreAutoRestDay: true,
          branchHours
        });
        if (!check.valid) continue;

        const assignedRole = isFlex ? staffMember.role : slot.role;
        const shift: Shift = {
          id: `SHF-${date}-${slot.tpl.shift_name.replace(/\s+/g, '')}-${slot.role.replace(/\s+/g, '')}-${slot.filledCount}-${staffMember.emp_id}`,
          emp_id: staffMember.emp_id,
          barista: staffMember.name,
          branch,
          date,
          start_time: slot.tpl.start_time,
          end_time: slot.tpl.end_time,
          role: assignedRole,
          is_standby: false
        };
        created.push(shift);
        workingShifts.push(shift);
        usedToday.add(staffMember.emp_id);
        requestedShiftIds.push(shift.id);
        slot.remaining -= 1;
        slot.filledCount += 1;
        break;
      }
    }

    // PASS 2: Fill Remaining Critical & Buffer Slots with Role Priority, Cross-Trained Backups & Shift-Band Continuity
    for (const slot of pendingSlots) {
      const { tpl, role, isCritical } = slot;
      const isFlexible = role.toLowerCase() === 'any';
      const targetBand = classifyShiftBand(tpl.start_time, tpl.end_time, branchHours);

      while (slot.remaining > 0) {
        const eligible: Array<{
          staff: Staff;
          isPrimary: boolean;
          bandMismatch: number;
          recentCount: number;
          totalCount: number;
        }> = [];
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
            approvedLeaves,
            effectiveRestDays: restDayMap.get(s.emp_id),
            branchHours
          });

          if (check.valid) {
            const prevBand = yesterdayBandOf(s.emp_id);
            const bandMismatch = prevBand === null || prevBand === targetBand ? 0 : 1;
            eligible.push({
              staff: s,
              isPrimary,
              bandMismatch,
              recentCount: weeklyShiftCount(s.emp_id),
              totalCount: totalShiftCount(s.emp_id)
            });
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
          slot.remaining -= 1;
          continue;
        }

        // Smart fair ranking:
        // 1. Primary role before cross-trained secondary backup
        // 2. Shift-band continuity (stay in yesterday's band if worked yesterday)
        // 3. Fewest shifts in rolling 7-day window
        // 4. Fewest total shifts in period (prevents alphabetical drift across 30-day ranges)
        // 5. Regular before Part-Time
        // 6. Deterministic emp_id
        eligible.sort((a, b) => {
          if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
          if (a.bandMismatch !== b.bandMismatch) return a.bandMismatch - b.bandMismatch;
          if (a.recentCount !== b.recentCount) return a.recentCount - b.recentCount;
          if (a.totalCount !== b.totalCount) return a.totalCount - b.totalCount;
          if (a.staff.type !== b.staff.type) return a.staff.type === 'Regular' ? -1 : 1;
          return a.staff.emp_id.localeCompare(b.staff.emp_id);
        });

        const chosen = eligible[0].staff;
        const assignedRole = isFlexible ? chosen.role : role;
        const shift: Shift = {
          id: `SHF-${date}-${tpl.shift_name.replace(/\s+/g, '')}-${role.replace(/\s+/g, '')}-${slot.filledCount}-${chosen.emp_id}`,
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
        slot.remaining -= 1;
        slot.filledCount += 1;
      }
    }

    // Build restingStaff breakdown & truly-available standby alternates
    const restingStaff: RestingStaffEntry[] = [];
    const availableOffDuty: Staff[] = [];

    for (const s of activePool) {
      if (usedToday.has(s.emp_id)) continue;

      const hasApprovedOff = approvedLeaves.some(
        (l) =>
          l.emp_id === s.emp_id &&
          l.status === 'Approved' &&
          l.type === 'Schedule Request' &&
          l.duration === 'Rest Day' &&
          l.start_date <= date &&
          l.end_date >= date
      );
      if (hasApprovedOff) {
        restingStaff.push({ emp_id: s.emp_id, name: s.name, reason: 'Approved Day Off' });
        continue;
      }

      const approvedLeave = approvedLeaves.find(
        (l) =>
          l.emp_id === s.emp_id &&
          l.status === 'Approved' &&
          l.type !== 'Schedule Request' &&
          l.duration === 'Full' &&
          l.start_date <= date &&
          l.end_date >= date
      );
      if (approvedLeave) {
        const leaveLabel =
          approvedLeave.type === 'Vacation'
            ? 'On Leave (VL)'
            : approvedLeave.type === 'Sick'
              ? 'On Leave (SL)'
              : approvedLeave.type === 'Flexi-Shift'
                ? 'Flexi-Shift'
                : `On Leave (${approvedLeave.type})`;
        restingStaff.push({ emp_id: s.emp_id, name: s.name, reason: leaveLabel });
        continue;
      }

      const fixedRest = s.restriction && s.restriction !== 'None' ? s.restriction : null;
      if (fixedRest && fixedRest.toLowerCase() === weekday.toLowerCase()) {
        restingStaff.push({ emp_id: s.emp_id, name: s.name, reason: `Rest Day (${fixedRest})` });
        continue;
      }

      const assignedRestDays = restDayMap.get(s.emp_id) ?? [];
      if (assignedRestDays.some((d) => d.toLowerCase() === weekday.toLowerCase())) {
        restingStaff.push({
          emp_id: s.emp_id,
          name: s.name,
          reason: s.type === 'Part-Time' ? 'Part-Time Rest Day' : 'Staggered Rest Day'
        });
        continue;
      }

      const weeklyCap =
        s.type === 'Part-Time'
          ? PAYROLL_CONSTANTS.PART_TIME_WEEKLY_SHIFT_CAP
          : PAYROLL_CONSTANTS.REGULAR_WEEKLY_SHIFT_CAP;
      if (weeklyShiftCount(s.emp_id) >= weeklyCap) {
        restingStaff.push({
          emp_id: s.emp_id,
          name: s.name,
          reason: s.type === 'Part-Time' ? 'Part-Time 5-Day Cap' : 'Weekly 6-Day Cap'
        });
        continue;
      }

      availableOffDuty.push(s);
    }

    const standbyEmpIds = availableOffDuty
      .sort((a, b) => weeklyShiftCount(a.emp_id) - weeklyShiftCount(b.emp_id))
      .slice(0, 2)
      .map((s) => s.emp_id);

    return {
      date,
      dayMode,
      modeReason: modeReason ?? dayMode,
      shifts: created,
      unfilledSlots,
      standbyEmpIds,
      restingStaff,
      requestedShiftIds
    };
  }

  public generateRange(params: {
    location: Pick<Location, 'name' | 'peak_days'> & Partial<BranchHoursContext>;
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

    const branchHours: BranchHoursContext | null =
      location.is_24_hours !== undefined || location.open_time !== undefined || location.close_time !== undefined
        ? {
            is_24_hours: Boolean(location.is_24_hours),
            open_time: location.open_time ?? null,
            close_time: location.close_time ?? null
          }
        : null;

    const totalDays = Math.max(1, Math.min(31, Math.floor(numDays)));
    const targetDates = new Set(Array.from({ length: totalDays }, (_, i) => addDaysIso(startDate, i)));
    // Ignore pre-existing shifts for this branch inside the regenerated range so regeneration is clean and duplicate-free
    const rollingShifts = params.existingShifts.filter(
      (s) => !(s.branch === location.name && targetDates.has(s.date))
    );

    const activeBranchPool = staffPool.filter(
      (s) => s.branch === location.name && s.account_status !== 'Suspended' && !s.is_locked
    );
    const precomputedRestDays = resolveEffectiveRestDays(activeBranchPool, location.peak_days);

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
        approvedLeaves,
        peakDays: location.peak_days,
        precomputedRestDays,
        branchHours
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
