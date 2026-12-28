import { todayManilaIso } from '../../core/utils/deviceInfo';
import type { ApprovalRecord, Shift } from '../../types/database.types';

export interface SchedulePublishPayload {
  branch: string;
  start_date: string;
  end_date: string;
  num_days: number;
  dates: string[];
  shift_count: number;
  unfilled_count: number;
  shifts: Shift[];
  batch_id?: string;
}

export function sanitizeShiftForPayload(shift: Shift): Shift {
  return {
    id: shift.id,
    emp_id: shift.emp_id,
    barista: shift.barista,
    branch: shift.branch,
    date: shift.date,
    start_time: shift.start_time,
    end_time: shift.end_time,
    role: shift.role,
    is_standby: Boolean(shift.is_standby)
  };
}

export function buildScheduleApprovalRecord(params: {
  branch: string;
  dates: string[];
  shifts: Shift[];
  unfilledCount: number;
  submitterEmpId: string;
  submitterName: string;
  batchId?: string;
}): ApprovalRecord {
  const sortedDates = [...params.dates].sort();
  const startDate = sortedDates[0] ?? todayManilaIso();
  const endDate = sortedDates[sortedDates.length - 1] ?? startDate;
  const cleanShifts = params.shifts.map(sanitizeShiftForPayload);
  const slug = params.branch.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8).toUpperCase() || 'BR';
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();

  const payload: SchedulePublishPayload = {
    branch: params.branch,
    start_date: startDate,
    end_date: endDate,
    num_days: sortedDates.length,
    dates: sortedDates,
    shift_count: cleanShifts.length,
    unfilled_count: params.unfilledCount,
    shifts: cleanShifts,
    ...(params.batchId ? { batch_id: params.batchId } : {})
  };

  const rangeText = startDate === endDate ? startDate : `${startDate} to ${endDate}`;
  return {
    id: `APR-SCH-${slug}-${Date.now()}-${rand}`,
    action_type: 'PUBLISH_SCHEDULE',
    target_info: `${params.branch} Schedule (${rangeText} · ${cleanShifts.length} shifts)`,
    payload: payload as unknown as Record<string, unknown>,
    requested_by: params.submitterEmpId,
    requested_by_name: params.submitterName,
    approved_by: [params.submitterEmpId],
    status: 'Pending',
    created_at: new Date().toISOString()
  };
}

export function parseSchedulePublishPayload(payload: Record<string, unknown> | null | undefined): SchedulePublishPayload | null {
  if (!payload || typeof payload !== 'object') return null;
  const branch = typeof payload.branch === 'string' ? payload.branch : '';
  if (!branch) return null;

  const rawShifts = Array.isArray(payload.shifts) ? (payload.shifts as Shift[]) : [];
  const rawDates = Array.isArray(payload.dates)
    ? payload.dates.filter((d): d is string => typeof d === 'string')
    : Array.from(new Set(rawShifts.map((s) => s.date))).sort();

  const startDate =
    typeof payload.start_date === 'string'
      ? payload.start_date
      : rawDates[0] ?? (typeof payload.week === 'string' ? payload.week : '');
  const endDate =
    typeof payload.end_date === 'string'
      ? payload.end_date
      : rawDates[rawDates.length - 1] ?? startDate;

  return {
    branch,
    start_date: startDate,
    end_date: endDate,
    num_days: typeof payload.num_days === 'number' ? payload.num_days : rawDates.length,
    dates: rawDates,
    shift_count: typeof payload.shift_count === 'number' ? payload.shift_count : rawShifts.length,
    unfilled_count: typeof payload.unfilled_count === 'number' ? payload.unfilled_count : 0,
    shifts: rawShifts,
    batch_id: typeof payload.batch_id === 'string' ? payload.batch_id : undefined
  };
}
