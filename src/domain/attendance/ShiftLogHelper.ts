import {
  DEFAULT_GEOFENCE_RADIUS_M,
  evaluateGeofence,
  validateCoordinates,
  type GeofenceCheckResult
} from './GeofenceHelper';
import { generateUuid } from '../../core/utils/deviceInfo';
import { formatManilaTime } from '../../core/utils/timeFormat';
import type { ApprovalRecord, Location, ShiftLog } from '../../types/database.types';

export type PunchAction = 'TIME_IN' | 'BREAK_START' | 'BREAK_END' | 'TIME_OUT';

/** Only shift clock-in and clock-out require a verification photo; breaks do not. */
export function punchRequiresPhoto(action: PunchAction): boolean {
  return action === 'TIME_IN' || action === 'TIME_OUT';
}

/** Only shift clock-in and clock-out require GPS geofence checks; breaks inherit verified Time In location. */
export function punchRequiresGps(action: PunchAction): boolean {
  return action === 'TIME_IN' || action === 'TIME_OUT';
}

/**
 * Formats Kiosk hr_note while keeping leading "Valid" or "Late (+Xm)" prefixes intact
 * so payroll, floor-board status, and audit queries continue to parse reliably.
 */
export function formatKioskHrNote(baseNote: string, overrideByName?: string | null): string {
  const cleanBase = baseNote.trim() || 'Valid';
  const cleanMgr = overrideByName?.trim();
  if (!cleanMgr) return cleanBase;
  return `${cleanBase} · Mgr Override (${cleanMgr})`;
}

export interface PunchGeofenceGateInput {
  branchName: string;
  location: Pick<Location, 'name' | 'latitude' | 'longitude' | 'geofence_radius_m'> | null | undefined;
  coords: { lat: number; lng: number; accuracy: number } | null;
  geoError?: string | null;
}

export interface PunchGeofenceGateResult {
  allowed: boolean;
  title?: string;
  errorMessage?: string;
  gpsLabel?: string;
  check?: GeofenceCheckResult;
}

/**
 * Enforces the branch geofence (default 20 meters) for ALL users — including Admin —
 * on store punches (Kiosk and Personal Web Timeclock). Fails closed if coordinates
 * are missing or GPS cannot be verified.
 */
export function checkStorePunchGeofence(input: PunchGeofenceGateInput): PunchGeofenceGateResult {
  const { branchName, location, coords, geoError } = input;
  const radius = location?.geofence_radius_m ?? DEFAULT_GEOFENCE_RADIUS_M;

  if (
    !location ||
    location.latitude === null ||
    location.latitude === undefined ||
    location.longitude === null ||
    location.longitude === undefined ||
    !validateCoordinates(location.latitude, location.longitude, radius).valid
  ) {
    return {
      allowed: false,
      title: 'Store Location Not Set',
      errorMessage: `${branchName} does not have GPS coordinates saved yet. Set the branch pin in Command Center before punching.`
    };
  }

  if (!coords) {
    return {
      allowed: false,
      title: 'GPS Location Required',
      errorMessage:
        geoError ||
        `Unable to verify your location for ${location.name}. Allow Location access in your browser/device settings and try again.`
    };
  }

  const check = evaluateGeofence({
    branchLat: location.latitude,
    branchLng: location.longitude,
    baseRadiusMeters: radius,
    userLat: coords.lat,
    userLng: coords.lng,
    accuracyMeters: coords.accuracy
  });

  if (!check.inside) {
    return {
      allowed: false,
      title: 'Outside Store Area',
      errorMessage: `You must be within ${radius}m of ${location.name} to punch. Current distance: ${Math.round(check.distanceMeters)}m away (GPS tolerance limit: ${Math.round(check.effectiveRadiusMeters)}m).`,
      check
    };
  }

  return {
    allowed: true,
    gpsLabel: `${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)} (${Math.round(check.distanceMeters)}m)`,
    check
  };
}

/**
 * Finds the employee's single daily attendance row for the given Manila date (YYYY-MM-DD).
 * If legacy duplicate rows exist prior to the UNIQUE (emp_id, date) migration, prefers
 * the open (not clocked-out) row so updates apply cleanly.
 */
export function findDailyShiftLog(
  logs: ShiftLog[],
  empId: string,
  manilaDate: string
): ShiftLog | null {
  const matches = logs.filter((l) => l.emp_id === empId && l.date === manilaDate);
  if (matches.length === 0) return null;
  const open = matches.find((l) => !l.time_out);
  return open ?? matches[0];
}

/**
 * Finds today's daily log, OR if none exists yet, an open (not timed-out) overnight log from yesterday.
 * Keeps 24-hour branch graveyard shifts seamless across midnight (12:01 AM Break / Time Out).
 */
export function findActiveOrTodayShiftLog(
  logs: ShiftLog[],
  empId: string,
  manilaDate: string
): ShiftLog | null {
  const today = findDailyShiftLog(logs, empId, manilaDate);
  if (today) return today;

  const [y, m, d] = manilaDate.split('-').map(Number);
  const yesterday = new Date(Date.UTC(y, (m ?? 1) - 1, (d ?? 1) - 1)).toISOString().slice(0, 10);
  const openYesterday = logs.find(
    (l) => l.emp_id === empId && l.date === yesterday && Boolean(l.time_in) && !l.time_out && !l.is_invalidated
  );
  return openYesterday ?? null;
}

export type DailyPunchPlan =
  | { ok: false; title: string; message: string }
  | { ok: true; mode: 'insert'; record: ShiftLog }
  | { ok: true; mode: 'update'; logId: string; patch: Partial<ShiftLog> };

/**
 * Computes the exact insert or update operation so every employee has at most
 * ONE shift_logs row per Manila calendar day — Time In creates the row, and
 * Break Start, Break End, and Time Out update that same row.
 */
export function buildDailyPunchPlan(params: {
  action: PunchAction;
  existingLog: ShiftLog | null;
  empId: string;
  employeeName: string;
  homeBranch: string;
  workedBranch: string;
  manilaDate: string;
  manilaTime: string;
  photo?: string | null;
  gpsLabel?: string | null;
  hrNote?: string;
  earlyOutReason?: string | null;
  isInvalidated?: boolean;
  newId?: string;
}): DailyPunchPlan {
  const {
    action,
    existingLog,
    empId,
    employeeName,
    homeBranch,
    workedBranch,
    manilaDate,
    manilaTime,
    photo = null,
    gpsLabel,
    hrNote = 'Valid',
    earlyOutReason = null,
    isInvalidated = false,
    newId
  } = params;
  const resolvedGpsLabel = gpsLabel ?? existingLog?.gps_data ?? 'In-store (Time In verified)';

  if (action === 'TIME_IN') {
    if (existingLog?.time_in) {
      return {
        ok: false,
        title: 'Already Timed In Today',
        message: existingLog.time_out
          ? `Your attendance for ${manilaDate} is already complete (${formatManilaTime(existingLog.time_in)} – ${formatManilaTime(existingLog.time_out)}).`
          : `You already timed in today at ${formatManilaTime(existingLog.time_in)}. Use Start Break, End Break, or Time Out to update today's record.`
      };
    }
    if (existingLog) {
      return {
        ok: true,
        mode: 'update',
        logId: existingLog.id,
        patch: {
          time_in: manilaTime,
          time_in_photo: photo,
          punched_in_branch: workedBranch,
          gps_data: resolvedGpsLabel,
          hr_note: hrNote,
          is_invalidated: isInvalidated
        }
      };
    }
    return {
      ok: true,
      mode: 'insert',
      record: {
        id: newId ?? generateUuid(),
        emp_id: empId,
        employee_name: employeeName,
        branch: homeBranch,
        date: manilaDate,
        time_in: manilaTime,
        time_in_photo: photo,
        punched_in_branch: workedBranch,
        break_start: null,
        break_end: null,
        time_out: null,
        time_out_photo: null,
        punched_out_branch: null,
        gps_data: resolvedGpsLabel,
        early_out_reason: null,
        hr_note: hrNote,
        is_invalidated: isInvalidated
      }
    };
  }

  if (!existingLog || !existingLog.time_in) {
    return {
      ok: false,
      title: 'Time In Required',
      message: 'Please Time In first before recording a break or Time Out.'
    };
  }

  if (existingLog.time_out) {
    return {
      ok: false,
      title: 'Shift Already Completed',
      message: `You already timed out today at ${formatManilaTime(existingLog.time_out)}.`
    };
  }

  if (action === 'BREAK_START') {
    if (existingLog.break_start && !existingLog.break_end) {
      return {
        ok: false,
        title: 'Already On Break',
        message: `Break started at ${formatManilaTime(existingLog.break_start)}. Tap End Break when you return.`
      };
    }
    if (existingLog.break_start && existingLog.break_end) {
      return {
        ok: false,
        title: 'Break Already Logged',
        message: `Today's break (${formatManilaTime(existingLog.break_start)} – ${formatManilaTime(existingLog.break_end)}) is already recorded.`
      };
    }
    return {
      ok: true,
      mode: 'update',
      logId: existingLog.id,
      patch: {
        break_start: manilaTime,
        ...(gpsLabel ? { gps_data: gpsLabel } : {})
      }
    };
  }

  if (action === 'BREAK_END') {
    if (!existingLog.break_start) {
      return {
        ok: false,
        title: 'No Active Break',
        message: 'Tap Start Break first before ending your break.'
      };
    }
    if (existingLog.break_end) {
      return {
        ok: false,
        title: 'Break Already Ended',
        message: `Your break already ended at ${formatManilaTime(existingLog.break_end)}.`
      };
    }
    return {
      ok: true,
      mode: 'update',
      logId: existingLog.id,
      patch: {
        break_end: manilaTime,
        ...(gpsLabel ? { gps_data: gpsLabel } : {})
      }
    };
  }

  // TIME_OUT
  const cleanEarlyReason = earlyOutReason?.trim() ? earlyOutReason.trim().slice(0, 240) : null;
  const timeOutPatch: Partial<ShiftLog> = {
    time_out: manilaTime,
    time_out_photo: photo,
    punched_out_branch: workedBranch,
    gps_data: resolvedGpsLabel
  };
  if (cleanEarlyReason) {
    timeOutPatch.early_out_reason = cleanEarlyReason;
    const baseNote = existingLog.hr_note && existingLog.hr_note !== 'Valid' ? `${existingLog.hr_note} · ` : '';
    timeOutPatch.hr_note = `${baseNote}Early Out (Pending Full-Pay Approval)`;
  }

  return {
    ok: true,
    mode: 'update',
    logId: existingLog.id,
    patch: timeOutPatch
  };
}

const SAFE_RASTER_DATA_URL_RE = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=\s]+$/i;
const SAFE_STORAGE_PATH_RE = /^[A-Za-z0-9._/-]+$/;

export function isSafePunchPhotoDataUrl(value: string): boolean {
  return SAFE_RASTER_DATA_URL_RE.test(value.trim());
}

export function isSafeStoragePhotoPath(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || trimmed.startsWith('/') || trimmed.includes('..') || trimmed.includes(':')) {
    return false;
  }
  return SAFE_STORAGE_PATH_RE.test(trimmed);
}

/**
 * Safely resolves a stored punch photo reference (raster data URL, HTTPS URL,
 * or private Supabase Storage object path via signed URL) while blocking unsafe
 * schemes like javascript:, data:text/html, or data:image/svg+xml.
 */
export async function resolvePunchPhotoUrl(
  photoRef: string | null | undefined,
  createSignedUrl?: (path: string) => Promise<string>
): Promise<string | null> {
  if (!photoRef || typeof photoRef !== 'string') return null;
  const trimmed = photoRef.trim();
  if (!trimmed) return null;

  if (isSafePunchPhotoDataUrl(trimmed)) return trimmed;

  if (trimmed.toLowerCase().startsWith('https://')) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:') return parsed.toString();
    } catch {
      return null;
    }
    return null;
  }

  if (isSafeStoragePhotoPath(trimmed) && createSignedUrl) {
    try {
      const signed = await createSignedUrl(trimmed);
      const parsed = new URL(signed);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.toString();
      }
    } catch {
      return null;
    }
  }

  return null;
}

export interface ShiftInvalidatePayload {
  shift_log_id: string;
  emp_id: string;
  employee_name: string;
  branch: string;
  date: string;
  time_in: string | null;
  time_out: string | null;
  reason: string;
}

export function buildShiftInvalidateApprovalRecord(params: {
  log: ShiftLog;
  employeeDisplayName: string;
  reason: string;
  submitterEmpId: string;
  submitterName: string;
}): ApprovalRecord {
  const cleanReason = params.reason.trim().slice(0, 240);
  const workedBranch = params.log.punched_in_branch ?? params.log.branch;
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  const payload: ShiftInvalidatePayload = {
    shift_log_id: params.log.id,
    emp_id: params.log.emp_id,
    employee_name: params.log.employee_name,
    branch: workedBranch,
    date: params.log.date,
    time_in: params.log.time_in ?? null,
    time_out: params.log.time_out ?? null,
    reason: cleanReason
  };

  return {
    id: `APR-INV-${params.log.emp_id}-${Date.now()}-${rand}`,
    action_type: 'SHIFT_INVALIDATE',
    target_info: `Invalidate ${params.log.date} Punch — ${params.employeeDisplayName} (${params.log.emp_id} · ${workedBranch})`,
    payload: payload as unknown as Record<string, unknown>,
    requested_by: params.submitterEmpId,
    requested_by_name: params.submitterName,
    approved_by: [params.submitterEmpId],
    status: 'Pending',
    created_at: new Date().toISOString()
  };
}

export function parseShiftInvalidatePayload(
  payload: Record<string, unknown> | null | undefined
): ShiftInvalidatePayload | null {
  if (!payload || typeof payload !== 'object') return null;
  const shift_log_id = typeof payload.shift_log_id === 'string' ? payload.shift_log_id.trim() : '';
  const emp_id = typeof payload.emp_id === 'string' ? payload.emp_id.trim() : '';
  const date = typeof payload.date === 'string' ? payload.date.trim() : '';
  if (!shift_log_id || !emp_id || !date) return null;

  return {
    shift_log_id,
    emp_id,
    employee_name: typeof payload.employee_name === 'string' ? payload.employee_name : emp_id,
    branch: typeof payload.branch === 'string' ? payload.branch : '',
    date,
    time_in: typeof payload.time_in === 'string' ? payload.time_in : null,
    time_out: typeof payload.time_out === 'string' ? payload.time_out : null,
    reason: typeof payload.reason === 'string' ? payload.reason : 'Tagged invalid by HR'
  };
}

/**
 * Separates timesheets whose (emp_id, date) has an HR-invalidated shift_log
 * so invalidated days are excluded from payroll totals, P&L, and cutoffs.
 */
export function excludeInvalidatedTimesheets<T extends { emp_id: string; date: string }>(
  timesheets: T[],
  shiftLogs: Array<Pick<ShiftLog, 'emp_id' | 'date' | 'is_invalidated'>>
): { eligible: T[]; excluded: T[] } {
  const invalidatedKeys = new Set<string>();
  for (const log of shiftLogs) {
    if (log.is_invalidated) {
      invalidatedKeys.add(`${log.emp_id}::${log.date}`);
    }
  }

  const eligible: T[] = [];
  const excluded: T[] = [];
  for (const ts of timesheets) {
    if (invalidatedKeys.has(`${ts.emp_id}::${ts.date}`)) {
      excluded.push(ts);
    } else {
      eligible.push(ts);
    }
  }
  return { eligible, excluded };
}

export const EARLY_OUT_APPROVED_NOTE = 'Early Out — Full Pay Approved';

export function isEarlyOutFullPayApproved(log: Pick<ShiftLog, 'hr_note'> | null | undefined): boolean {
  if (!log?.hr_note) return false;
  return log.hr_note.includes(EARLY_OUT_APPROVED_NOTE);
}

export interface EarlyOutFullPayPayload {
  shift_log_id: string;
  emp_id: string;
  employee_name: string;
  branch: string;
  date: string;
  scheduled_start: string | null;
  scheduled_end: string;
  actual_time_in: string | null;
  actual_time_out: string;
  remaining_minutes: number;
  reason: string;
}

/**
 * Builds an EARLY_OUT_FULL_PAY approval record starting with 0/2 signatures so
 * 2 authorized Finance and/or HR approvers must co-sign to grant full-day pay.
 * If pending or rejected, payroll strictly reflects actual hours rendered.
 */
export function buildEarlyOutFullPayApprovalRecord(params: {
  shiftLogId: string;
  empId: string;
  employeeDisplayName: string;
  encryptedEmployeeName: string;
  branch: string;
  date: string;
  scheduledStart: string | null;
  scheduledEnd: string;
  actualTimeIn: string | null;
  actualTimeOut: string;
  remainingMinutes: number;
  reason: string;
}): ApprovalRecord {
  const cleanReason = params.reason.trim().slice(0, 240);
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  const payload: EarlyOutFullPayPayload = {
    shift_log_id: params.shiftLogId,
    emp_id: params.empId,
    employee_name: params.encryptedEmployeeName,
    branch: params.branch,
    date: params.date,
    scheduled_start: params.scheduledStart,
    scheduled_end: params.scheduledEnd,
    actual_time_in: params.actualTimeIn,
    actual_time_out: params.actualTimeOut,
    remaining_minutes: Math.max(0, Math.round(params.remainingMinutes)),
    reason: cleanReason
  };

  return {
    id: `APR-EO-${params.empId}-${Date.now()}-${rand}`,
    action_type: 'EARLY_OUT_FULL_PAY',
    target_info: `Early Logout Full-Pay Request — ${params.employeeDisplayName} (${params.date} · ${params.branch})`,
    payload: payload as unknown as Record<string, unknown>,
    requested_by: params.empId,
    requested_by_name: params.employeeDisplayName,
    approved_by: [],
    status: 'Pending',
    created_at: new Date().toISOString()
  };
}

export function parseEarlyOutFullPayPayload(
  payload: Record<string, unknown> | null | undefined
): EarlyOutFullPayPayload | null {
  if (!payload || typeof payload !== 'object') return null;
  const shift_log_id = typeof payload.shift_log_id === 'string' ? payload.shift_log_id.trim() : '';
  const emp_id = typeof payload.emp_id === 'string' ? payload.emp_id.trim() : '';
  const date = typeof payload.date === 'string' ? payload.date.trim() : '';
  const actual_time_out = typeof payload.actual_time_out === 'string' ? payload.actual_time_out.trim() : '';
  if (!shift_log_id || !emp_id || !date || !actual_time_out) return null;

  return {
    shift_log_id,
    emp_id,
    employee_name: typeof payload.employee_name === 'string' ? payload.employee_name : emp_id,
    branch: typeof payload.branch === 'string' ? payload.branch : '',
    date,
    scheduled_start: typeof payload.scheduled_start === 'string' ? payload.scheduled_start : null,
    scheduled_end: typeof payload.scheduled_end === 'string' ? payload.scheduled_end : '',
    actual_time_in: typeof payload.actual_time_in === 'string' ? payload.actual_time_in : null,
    actual_time_out,
    remaining_minutes: Number(payload.remaining_minutes ?? 0),
    reason: typeof payload.reason === 'string' ? payload.reason : 'Early shift logout'
  };
}


