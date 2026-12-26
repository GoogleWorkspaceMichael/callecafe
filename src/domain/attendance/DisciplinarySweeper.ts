import { PAYROLL_CONSTANTS } from '../../config/constants';
import type { LeaveRequest, Shift, ShiftLog, Staff } from '../../types/database.types';
import { toMinutes } from '../payroll/PayrollCalculator';

export interface LateCheckResult {
  isForfeited: boolean;
  lateMinutes: number;
  strikeIssued: boolean;
  note: string;
}

export interface StrikeEvaluation {
  newStrikes: number;
  newStatus: 'Active' | 'Suspended';
  newlySuspended: boolean;
}

export class DisciplinarySweeper {
  public evaluateLatePunch(scheduledStart: string, actualPunchIn: string, alreadyStruckToday: boolean): LateCheckResult {
    const lateMinutes = Math.max(0, toMinutes(actualPunchIn) - toMinutes(scheduledStart));
    if (lateMinutes > PAYROLL_CONSTANTS.LATE_FORFEIT_MINUTES) {
      return {
        isForfeited: true,
        lateMinutes,
        strikeIssued: !alreadyStruckToday,
        note: 'SHIFT_FORFEITED'
      };
    }
    return { isForfeited: false, lateMinutes, strikeIssued: false, note: 'Valid' };
  }

  public applyStrikes(currentStrikes: number, delta: number): StrikeEvaluation {
    const newStrikes = Math.max(0, currentStrikes + delta);
    const suspended = newStrikes >= PAYROLL_CONSTANTS.STRIKES_TO_SUSPEND;
    return {
      newStrikes,
      newStatus: suspended ? 'Suspended' : 'Active',
      newlySuspended: currentStrikes < PAYROLL_CONSTANTS.STRIKES_TO_SUSPEND && suspended
    };
  }

  public findNoShows(yesterday: string, shifts: Shift[], logs: ShiftLog[], approvedLeaves: LeaveRequest[]): string[] {
    const result: string[] = [];
    for (const sh of shifts.filter((s) => s.date === yesterday && !s.is_standby)) {
      const punched = logs.some((l) => l.emp_id === sh.emp_id && l.date === yesterday && Boolean(l.time_in));
      const excused = approvedLeaves.some(
        (lv) => lv.emp_id === sh.emp_id && lv.status === 'Approved' && lv.start_date <= yesterday && lv.end_date >= yesterday
      );
      if (!punched && !excused && !result.includes(sh.emp_id)) {
        result.push(sh.emp_id);
      }
    }
    return result;
  }

  public shouldResetForNewMonth(lastResetMonth: string, todayIso: string): boolean {
    const currentMonth = todayIso.slice(0, 7);
    return lastResetMonth !== currentMonth && todayIso.endsWith('-01');
  }

  public resetStaffForNewMonth(staff: Staff): Staff {
    return { ...staff, strikes: 0, account_status: 'Active' };
  }
}
