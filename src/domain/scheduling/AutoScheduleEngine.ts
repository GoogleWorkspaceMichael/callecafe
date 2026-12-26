import type { DayMode } from '../../config/constants';
import type { BranchShiftTemplate, LeaveRequest, Shift, Staff } from '../../types/database.types';
import { ShiftRuleValidator } from './ShiftRuleValidator';

export interface AutoScheduleResult {
  shifts: Shift[];
  unfilledSlots: Array<{ template: string; role: string; isCritical: boolean }>;
  standbyEmpIds: string[];
}

/**
 * Pure blueprint slot filler — includes Managers & Floor Managers and marks 1-2 standby alternates.
 */
export class AutoScheduleEngine {
  constructor(private readonly validator: ShiftRuleValidator) {}

  public generateDay(params: {
    branch: string;
    date: string;
    dayMode: DayMode;
    templates: BranchShiftTemplate[];
    staffPool: Staff[];
    existingShifts: Shift[];
    approvedLeaves: LeaveRequest[];
  }): AutoScheduleResult {
    const { branch, date, dayMode, templates, staffPool, approvedLeaves } = params;
    const branchTemplates = templates.filter((t) => t.branch === branch && t.is_active && t.day_mode === dayMode);
    const activePool = staffPool.filter((s) => s.branch === branch);
    const workingShifts = [...params.existingShifts];
    const created: Shift[] = [];
    const unfilledSlots: AutoScheduleResult['unfilledSlots'] = [];
    const usedToday = new Set<string>(workingShifts.filter((s) => s.date === date).map((s) => s.emp_id));

    const tryAssignRole = (tpl: BranchShiftTemplate, role: string, count: number, isCritical: boolean) => {
      for (let i = 0; i < count; i++) {
        const candidate = activePool.find((s) => {
          if (usedToday.has(s.emp_id)) return false;
          const matchesRole = s.role === role || s.secondary_roles.includes(role);
          if (!matchesRole) return false;
          return this.validator.validateAssignment({
            staff: s,
            date,
            startTime: tpl.start_time,
            endTime: tpl.end_time,
            existingShifts: workingShifts,
            approvedLeaves
          }).valid;
        });

        if (!candidate) {
          unfilledSlots.push({ template: tpl.shift_name, role, isCritical });
          continue;
        }

        const shift: Shift = {
          id: `SHF-${date}-${tpl.shift_name.replace(/\s+/g, '')}-${role.replace(/\s+/g, '')}-${i}-${candidate.emp_id}`,
          emp_id: candidate.emp_id,
          barista: candidate.name,
          branch,
          date,
          start_time: tpl.start_time,
          end_time: tpl.end_time,
          role,
          is_standby: false
        };
        created.push(shift);
        workingShifts.push(shift);
        usedToday.add(candidate.emp_id);
      }
    };

    for (const tpl of branchTemplates) {
      for (const [role, qty] of Object.entries(tpl.critical_roles)) tryAssignRole(tpl, role, qty, true);
      for (const [role, qty] of Object.entries(tpl.buffer_roles)) tryAssignRole(tpl, role, qty, false);
    }

    const standbyEmpIds = activePool
      .filter((s) => !usedToday.has(s.emp_id))
      .slice(0, 2)
      .map((s) => s.emp_id);

    return { shifts: created, unfilledSlots, standbyEmpIds };
  }
}
