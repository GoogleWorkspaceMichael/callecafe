import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Edit3,
  Layers,
  MapPin,
  Navigation,
  Plus,
  Radio,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  UserPlus,
  Wifi,
  X
} from 'lucide-react';
import Swal from 'sweetalert2';
import { KpiIconBadge } from '../../components/KpiIconBadge';
import { useAuth } from '../../context/AuthContext';
import {
  autoScheduleEngine,
  cipherService,
  contingencySolver,
  demandForecaster,
  gatekeeperService,
  repos
} from '../../di/container';
import { DEFAULT_BRANCH_SHIFT_TEMPLATES } from '../../core/data/DemoDataStore';
import { todayManilaIso } from '../../core/utils/deviceInfo';
import { formatManilaTime } from '../../core/utils/timeFormat';
import {
  buildScheduleApprovalRecord,
  parseSchedulePublishPayload
} from '../../domain/approvals/ScheduleApprovalHelper';
import {
  DEFAULT_GEOFENCE_RADIUS_M,
  evaluateGeofence,
  validateCoordinates,
  type GeofenceCheckResult
} from '../../domain/attendance/GeofenceHelper';
import {
  addDaysIso,
  resolveDayMode,
  weekdayOfIso,
  type AutoScheduleDayResult
} from '../../domain/scheduling/AutoScheduleEngine';
import { classifyShiftBand, formatShiftBandLabel } from '../../domain/scheduling/ShiftRuleValidator';
import {
  findApprovedDayOffForDate,
  findApprovedFullLeaveForDate,
  formatLeaveShortLabel
} from '../../domain/attendance/DailyFloorStatusHelper';
import { buildTestStaffRows, isTestStaffId } from '../../domain/scheduling/TestRosterSeed';
import { syncBranchStoreWifiIp } from '../../core/adapters/NetworkVerificationService';
import { ENV } from '../../config/env';
import type { ReplacementRecommendation } from '../../domain/scheduling/ContingencySolver';
import { STORE_ROLES, type DayMode } from '../../config/constants';
import type {
  ApprovalRecord,
  BranchShiftTemplate,
  Holiday,
  LeaveRequest,
  Location,
  Shift,
  Staff
} from '../../types/database.types';
import { TableAccessBanner, extractLoadErrorMessage } from '../../components/TableAccessBanner';
import { BranchBlueprintEditorModal } from '../../components/BranchBlueprintEditorModal';
import { WorkspaceSkeleton } from '../../components/Skeleton';

export interface ManagerCommandViewProps {
  onOpenApprovals?: () => void;
}

type ScheduleRange = 1 | 7 | 30;

interface SchedulePreview {
  branch: string;
  startDate: string;
  numDays: ScheduleRange;
  days: AutoScheduleDayResult[];
}

const MODE_BADGE_STYLES: Record<DayMode, string> = {
  REGULAR: 'bg-stone-200/80 text-espresso',
  PEAK: 'bg-amber-100 text-amber-900 border border-amber-300',
  LOW_TRAFFIC: 'bg-sky-100 text-sky-900 border border-sky-300'
};

const MODE_LABELS: Record<DayMode, string> = {
  REGULAR: 'REGULAR',
  PEAK: 'PEAK',
  LOW_TRAFFIC: 'LOW TRAFFIC'
};

const MODE_ORDER: DayMode[] = ['REGULAR', 'PEAK', 'LOW_TRAFFIC'];

function formatDisplayDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1)).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC'
  });
}

function getBrowserPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('GPS geolocation is not supported by this browser.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: true,
      timeout: 10000,
      maximumAge: 0
    });
  });
}

function describeGeolocationError(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err) {
    const code = (err as GeolocationPositionError).code;
    if (code === 1) return 'Location permission denied. Allow location access in your browser settings and retry.';
    if (code === 2) return 'Unable to determine device location. Check that GPS/location services are enabled.';
    if (code === 3) return 'Location request timed out. Move near a window or retry.';
  }
  return err instanceof Error ? err.message : 'Unable to read GPS coordinates.';
}

function countTemplateRoles(tpl: BranchShiftTemplate): number {
  const crit = Object.values(tpl.critical_roles ?? {}).reduce((a, b) => a + b, 0);
  const buf = Object.values(tpl.buffer_roles ?? {}).reduce((a, b) => a + b, 0);
  return crit + buf;
}

function normalizeBranchKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

function buildFallbackBranchTemplates(branch: string, openTime?: string | null): BranchShiftTemplate[] {
  const open = openTime && /^\d{2}:\d{2}$/.test(openTime) ? openTime : '08:00';
  return [
    {
      id: `fallback-${branch}-reg-open`,
      branch,
      shift_name: 'Opening',
      start_time: open,
      end_time: open === '10:00' ? '19:00' : '17:00',
      day_mode: 'REGULAR',
      critical_roles: { Manager: 1, Barista: 1, Kitchen: 1 },
      buffer_roles: { Counter: 1 },
      is_active: true
    },
    {
      id: `fallback-${branch}-reg-mid`,
      branch,
      shift_name: 'Mid Shift',
      start_time: '12:00',
      end_time: '21:00',
      day_mode: 'REGULAR',
      critical_roles: { Counter: 1, Barista: 1 },
      buffer_roles: { Dining: 1 },
      is_active: true
    },
    {
      id: `fallback-${branch}-reg-close`,
      branch,
      shift_name: 'Closing',
      start_time: '17:00',
      end_time: '02:00',
      day_mode: 'REGULAR',
      critical_roles: { Manager: 1, Barista: 1, Kitchen: 1 },
      buffer_roles: { Dining: 1 },
      is_active: true
    },
    {
      id: `fallback-${branch}-pk-open`,
      branch,
      shift_name: 'Opening',
      start_time: open,
      end_time: open === '10:00' ? '19:00' : '17:00',
      day_mode: 'PEAK',
      critical_roles: { Manager: 1, Counter: 1, Barista: 1, Kitchen: 1 },
      buffer_roles: {},
      is_active: true
    },
    {
      id: `fallback-${branch}-pk-mid`,
      branch,
      shift_name: 'Mid Shift',
      start_time: '12:00',
      end_time: '21:00',
      day_mode: 'PEAK',
      critical_roles: { Barista: 1, Kitchen: 1, Dining: 1 },
      buffer_roles: {},
      is_active: true
    },
    {
      id: `fallback-${branch}-pk-close`,
      branch,
      shift_name: 'Closing',
      start_time: '17:00',
      end_time: '02:00',
      day_mode: 'PEAK',
      critical_roles: { Manager: 1, Counter: 1, Barista: 1, Kitchen: 1 },
      buffer_roles: { Dining: 1 },
      is_active: true
    }
  ];
}

export const ManagerCommandView: React.FC<ManagerCommandViewProps> = ({ onOpenApprovals }) => {
  const { user } = useAuth();
  const [locations, setLocations] = useState<Location[]>([]);
  const [templates, setTemplates] = useState<BranchShiftTemplate[]>([]);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [approvals, setApprovals] = useState<ApprovalRecord[]>([]);
  const [loadErrors, setLoadErrors] = useState<string[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);

  const [branch, setBranch] = useState('Calle Taft');
  const [liveToday, setLiveToday] = useState(todayManilaIso());
  const [startDate, setStartDate] = useState(todayManilaIso());
  const [blueprintDate, setBlueprintDate] = useState(todayManilaIso());
  const [blueprintView, setBlueprintView] = useState<'daily' | 'all'>('daily');
  const [blueprintEditorOpen, setBlueprintEditorOpen] = useState(false);
  const [range, setRange] = useState<ScheduleRange>(7);
  const [modeOverrides, setModeOverrides] = useState<Record<string, DayMode>>({});
  const [preview, setPreview] = useState<SchedulePreview | null>(null);
  const [expandedDays, setExpandedDays] = useState<Record<string, boolean>>({});
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [queuingAll, setQueuingAll] = useState(false);
  const [requestBusyId, setRequestBusyId] = useState<string | null>(null);

  // Inline add-shift form state inside a day card
  const [addingShiftDate, setAddingShiftDate] = useState<string | null>(null);
  const [newShiftEmpId, setNewShiftEmpId] = useState('');
  const [newShiftRole, setNewShiftRole] = useState<string>('Barista');
  const [newShiftStart, setNewShiftStart] = useState('08:00');
  const [newShiftEnd, setNewShiftEnd] = useState('17:00');

  // Radar filter
  const [radarScope, setRadarScope] = useState<'date' | 'all'>('all');

  // Coverage solver
  const [recs, setRecs] = useState<ReplacementRecommendation[] | null>(null);

  // Branch GPS coordinates editor & tester
  const [latInput, setLatInput] = useState('');
  const [lngInput, setLngInput] = useState('');
  const [radiusInput, setRadiusInput] = useState(String(DEFAULT_GEOFENCE_RADIUS_M));
  const [gpsBusy, setGpsBusy] = useState(false);
  const [savingCoords, setSavingCoords] = useState(false);
  const [geoResult, setGeoResult] = useState<GeofenceCheckResult | null>(null);
  const [geoStatus, setGeoStatus] = useState<{ kind: 'info' | 'error' | 'ok'; text: string } | null>(null);
  const [wifiSyncBusy, setWifiSyncBusy] = useState(false);
  const [wifiStatus, setWifiStatus] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [testRosterBusy, setTestRosterBusy] = useState(false);

  // Real-time Asia/Manila day rollover so the daily blueprint switches automatically every day at midnight
  useEffect(() => {
    const timer = window.setInterval(() => {
      const nextToday = todayManilaIso();
      setLiveToday((prev) => {
        if (prev !== nextToday) {
          setStartDate((curr) => (curr === prev ? nextToday : curr));
          setBlueprintDate((curr) => (curr === prev ? nextToday : curr));
        }
        return nextToday;
      });
    }, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const load = async () => {
    const [locsRes, tplsRes, stRes, shRes, holRes, lvRes, aprRes] = await Promise.allSettled([
      repos.locations.list(),
      repos.templates.list(),
      repos.staff.list(),
      repos.shifts.list(),
      repos.holidays.list(),
      repos.leaves.list(),
      repos.approvals.list()
    ]);
    const errors: string[] = [];
    if (locsRes.status === 'fulfilled') {
      setLocations(locsRes.value);
      if (locsRes.value.length > 0 && !locsRes.value.some((l) => l.name === branch)) {
        setBranch(locsRes.value[0].name);
      }
    } else errors.push(extractLoadErrorMessage('locations', locsRes.reason));

    if (tplsRes.status === 'fulfilled') setTemplates(tplsRes.value);
    else errors.push(extractLoadErrorMessage('branch_shift_templates', tplsRes.reason));

    if (stRes.status === 'fulfilled') setStaff(stRes.value);
    else errors.push(extractLoadErrorMessage('staff', stRes.reason));

    if (shRes.status === 'fulfilled') setShifts(shRes.value);
    else errors.push(extractLoadErrorMessage('shifts', shRes.reason));

    if (holRes.status === 'fulfilled') setHolidays(holRes.value);
    else errors.push(extractLoadErrorMessage('holidays', holRes.reason));

    if (lvRes.status === 'fulfilled') setLeaves(lvRes.value);
    else errors.push(extractLoadErrorMessage('leaves', lvRes.reason));

    if (aprRes.status === 'fulfilled') setApprovals(aprRes.value);

    setLoadErrors(errors);
    setInitialLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const loc = locations.find((l) => l.name === branch);

  // Sync coordinate editor inputs whenever selected branch or its saved coordinates change
  useEffect(() => {
    if (!loc) return;
    setLatInput(loc.latitude !== null && loc.latitude !== undefined ? String(loc.latitude) : '');
    setLngInput(loc.longitude !== null && loc.longitude !== undefined ? String(loc.longitude) : '');
    setRadiusInput(String(loc.geofence_radius_m ?? DEFAULT_GEOFENCE_RADIUS_M));
    setGeoResult(null);
    setGeoStatus(null);
  }, [loc?.id, loc?.latitude, loc?.longitude, loc?.geofence_radius_m]);

  const handleBranchChange = (nextBranch: string) => {
    setBranch(nextBranch);
    setModeOverrides({});
    setPreview(null);
    setAddingShiftDate(null);
    setRecs(null);
  };

  const activeBranchStaff = useMemo(
    () =>
      staff
        .filter((s) => s.branch === branch && s.account_status !== 'Suspended' && !s.is_locked)
        .sort((a, b) => cipherService.decryptName(a.name).localeCompare(cipherService.decryptName(b.name))),
    [staff, branch]
  );

  const branchEmploymentBreakdown = useMemo(() => {
    const partTime = activeBranchStaff.filter((s) => s.type === 'Part-Time').length;
    return { regular: activeBranchStaff.length - partTime, partTime };
  }, [activeBranchStaff]);

  const branchScheduleRequests = useMemo(() => {
    const branchEmpIds = new Set(staff.filter((s) => s.branch === branch).map((s) => s.emp_id));
    return leaves
      .filter((l) => l.type === 'Schedule Request' && branchEmpIds.has(l.emp_id))
      .sort((a, b) => {
        if (a.status === 'Pending' && b.status !== 'Pending') return -1;
        if (a.status !== 'Pending' && b.status === 'Pending') return 1;
        return a.start_date.localeCompare(b.start_date);
      });
  }, [leaves, staff, branch]);

  const pendingScheduleRequests = useMemo(
    () => branchScheduleRequests.filter((r) => r.status === 'Pending'),
    [branchScheduleRequests]
  );

  const approvedScheduleRequests = useMemo(
    () => branchScheduleRequests.filter((r) => r.status === 'Approved' && r.end_date >= liveToday),
    [branchScheduleRequests, liveToday]
  );

  const handleScheduleRequestDecision = async (req: LeaveRequest, decision: 'Approved' | 'Rejected') => {
    setRequestBusyId(req.id);
    try {
      const res = await repos.leaves.update('id', req.id, { status: decision });
      if (!res.success) {
        await Swal.fire({
          icon: 'error',
          title: 'Could Not Update Schedule Request',
          text: `${res.error ?? 'Permission denied.'} Make sure you have run the latest Supabase SQL policy update.`,
          confirmButtonColor: '#1C0F0A'
        });
        return;
      }
      setLeaves((prev) => prev.map((l) => (l.id === req.id ? { ...l, status: decision } : l)));
    } finally {
      setRequestBusyId(null);
    }
  };

  const resolveTemplatesForBranch = (targetBranch: string, openTime?: string | null): BranchShiftTemplate[] => {
    const dbForBranch = templates.filter((t) => t.branch === targetBranch && t.is_active);
    if (dbForBranch.length > 0) return templates;
    const targetKey = normalizeBranchKey(targetBranch);
    const builtInForBranch = DEFAULT_BRANCH_SHIFT_TEMPLATES
      .filter((t) => normalizeBranchKey(t.branch) === targetKey)
      .map((t) => ({ ...t, branch: targetBranch }));
    if (builtInForBranch.length > 0) return [...templates, ...builtInForBranch];
    return [...templates, ...buildFallbackBranchTemplates(targetBranch, openTime)];
  };

  // Fall back to built-in multi-shift PDF blueprints if Supabase branch_shift_templates is empty for this branch
  const effectiveTemplates = useMemo(
    () => resolveTemplatesForBranch(branch, loc?.open_time),
    [templates, branch, loc?.open_time]
  );

  const allPendingScheduleDrafts = useMemo(
    () => approvals.filter((a) => a.action_type === 'PUBLISH_SCHEDULE' && a.status === 'Pending'),
    [approvals]
  );

  const branchPendingDrafts = useMemo(
    () => allPendingScheduleDrafts.filter((a) => parseSchedulePublishPayload(a.payload)?.branch === branch),
    [allPendingScheduleDrafts, branch]
  );

  const branchTemplatesByMode = useMemo(() => {
    const active = effectiveTemplates.filter((t) => t.branch === branch && t.is_active);
    return {
      REGULAR: active.filter((t) => t.day_mode === 'REGULAR'),
      PEAK: active.filter((t) => t.day_mode === 'PEAK'),
      LOW_TRAFFIC: active.filter((t) => t.day_mode === 'LOW_TRAFFIC')
    };
  }, [effectiveTemplates, branch]);

  const branchPatternSummary = useMemo(() => {
    const parts: string[] = [];
    const peakDays = loc?.peak_days ?? ['Friday', 'Saturday', 'Sunday'];
    const regTotal = branchTemplatesByMode.REGULAR.reduce((sum, t) => sum + countTemplateRoles(t), 0);
    const peakTotal = branchTemplatesByMode.PEAK.reduce((sum, t) => sum + countTemplateRoles(t), 0);
    const lowTotal = branchTemplatesByMode.LOW_TRAFFIC.reduce((sum, t) => sum + countTemplateRoles(t), 0);

    if (branchTemplatesByMode.REGULAR.length > 0) parts.push(`Regular (${regTotal} slots)`);
    if (branchTemplatesByMode.PEAK.length > 0) {
      parts.push(`Peak ${peakDays.map((d) => d.slice(0, 3)).join('/')} (${peakTotal} slots)`);
    }
    if (branchTemplatesByMode.LOW_TRAFFIC.length > 0) {
      parts.push(`Low-Traffic Holidays (${lowTotal} slots)`);
    }
    return parts.length > 0 ? parts.join(' · ') : 'Using Regular blueprint fallback';
  }, [branchTemplatesByMode, loc?.peak_days]);

  const startAutoMode = useMemo(() => {
    if (!loc) return null;
    return resolveDayMode({ location: loc, date: startDate, holidays, templates: effectiveTemplates });
  }, [loc, startDate, holidays, effectiveTemplates]);

  // Real-time 7-day blueprint strip starting from liveToday (or centered on blueprintDate's week)
  const blueprintWeekDays = useMemo(() => {
    if (!loc) return [];
    return Array.from({ length: 7 }, (_, i) => {
      const date = addDaysIso(liveToday, i);
      const resolved = resolveDayMode({ location: loc, date, holidays, templates: effectiveTemplates });
      const mode = modeOverrides[date] ?? resolved.dayMode;
      return {
        date,
        weekday: weekdayOfIso(date),
        dayMode: mode,
        reason: modeOverrides[date] ? `Override (${weekdayOfIso(date).slice(0, 3)})` : resolved.reason,
        isToday: date === liveToday
      };
    });
  }, [loc, liveToday, holidays, effectiveTemplates, modeOverrides]);

  const activeBlueprintInfo = useMemo(() => {
    if (!loc) return null;
    const resolved = resolveDayMode({ location: loc, date: blueprintDate, holidays, templates: effectiveTemplates });
    const dayMode = modeOverrides[blueprintDate] ?? resolved.dayMode;
    const reason = modeOverrides[blueprintDate]
      ? `Override (${weekdayOfIso(blueprintDate).slice(0, 3)})`
      : resolved.reason;
    const exact = branchTemplatesByMode[dayMode];
    const dayTemplates = exact.length > 0 ? exact : branchTemplatesByMode.REGULAR;
    const totalSlots = dayTemplates.reduce((sum, t) => sum + countTemplateRoles(t), 0);
    return {
      date: blueprintDate,
      weekday: weekdayOfIso(blueprintDate),
      isToday: blueprintDate === liveToday,
      dayMode,
      reason,
      templates: dayTemplates,
      totalSlots
    };
  }, [loc, blueprintDate, liveToday, holidays, effectiveTemplates, modeOverrides, branchTemplatesByMode]);

  const forecast = useMemo(() => {
    if (!loc || !startAutoMode) return null;
    return demandForecaster.forecast(loc, startDate, [], startAutoMode.dayMode);
  }, [loc, startDate, startAutoMode]);

  const branchShifts = useMemo(() => {
    const list = shifts.filter((s) => s.branch === branch);
    const filtered = radarScope === 'date' ? list.filter((s) => s.date === startDate) : list;
    return [...filtered].sort((a, b) => a.date.localeCompare(b.date) || a.start_time.localeCompare(b.start_time));
  }, [shifts, branch, radarScope, startDate]);

  const generatePreview = (nextRange: ScheduleRange = range, customOverrides = modeOverrides) => {
    if (!loc) {
      Swal.fire({
        icon: 'warning',
        title: 'No Branch Loaded',
        text: 'Select or seed a branch in the locations table before generating a schedule.',
        confirmButtonColor: '#1C0F0A'
      });
      return;
    }

    if (activeBranchStaff.length === 0) {
      Swal.fire({
        icon: 'info',
        title: `No Active Staff in ${loc.name}`,
        text: `Click "Add Test Team" below (or run supabase/seed_test_roster.sql in Supabase SQL Editor) so the scheduler has staff to assign for ${loc.name}.`,
        confirmButtonColor: '#1C0F0A'
      });
    }

    const result = autoScheduleEngine.generateRange({
      location: loc,
      startDate,
      numDays: nextRange,
      templates: effectiveTemplates,
      staffPool: staff,
      existingShifts: shifts,
      approvedLeaves: leaves,
      holidays,
      modeOverrides: customOverrides
    });

    setPreview({
      branch: loc.name,
      startDate,
      numDays: nextRange,
      days: result.days
    });

    const initialExpanded: Record<string, boolean> = {};
    result.days.forEach((d, idx) => {
      initialExpanded[d.date] = nextRange === 30 ? idx < 3 : true;
    });
    setExpandedDays(initialExpanded);
    setAddingShiftDate(null);
  };

  const regenerateSingleDay = (targetDate: string, overrideValue: DayMode | 'AUTO') => {
    if (!loc || !preview) return;
    const updatedOverrides = { ...modeOverrides };
    if (overrideValue === 'AUTO') delete updatedOverrides[targetDate];
    else updatedOverrides[targetDate] = overrideValue;
    setModeOverrides(updatedOverrides);

    const auto = resolveDayMode({ location: loc, date: targetDate, holidays, templates: effectiveTemplates });
    const dayMode = overrideValue === 'AUTO' ? auto.dayMode : overrideValue;
    const modeReason = overrideValue === 'AUTO'
      ? auto.reason
      : `Override (${weekdayOfIso(targetDate).slice(0, 3)})`;

    const previewDates = new Set(preview.days.map((d) => d.date));
    const otherPreviewShifts = preview.days
      .filter((d) => d.date !== targetDate)
      .flatMap((d) => d.shifts);
    const outsideShifts = shifts.filter(
      (s) => !(s.branch === loc.name && previewDates.has(s.date))
    );

    const dayResult = autoScheduleEngine.generateDay({
      branch: loc.name,
      date: targetDate,
      dayMode,
      modeReason,
      templates: effectiveTemplates,
      staffPool: staff,
      existingShifts: [...outsideShifts, ...otherPreviewShifts],
      approvedLeaves: leaves,
      peakDays: loc.peak_days,
      branchHours: loc
    });

    setPreview({
      ...preview,
      days: preview.days.map((d) => (d.date === targetDate ? dayResult : d))
    });
    setExpandedDays((prev) => ({ ...prev, [targetDate]: true }));
  };

  const swapShiftStaff = (targetDate: string, shiftId: string, nextEmpId: string) => {
    if (!preview) return;
    const member = activeBranchStaff.find((s) => s.emp_id === nextEmpId);
    if (!member) return;
    const approvedLeave = findApprovedFullLeaveForDate(leaves, member.emp_id, targetDate);
    const approvedDayOff = findApprovedDayOffForDate(leaves, member.emp_id, targetDate);
    if (approvedLeave || approvedDayOff) {
      const reasonLabel = approvedLeave ? formatLeaveShortLabel(approvedLeave.type) : 'Approved Day Off';
      void Swal.fire({
        icon: 'warning',
        title: 'Employee Unavailable on Date',
        text: `${cipherService.decryptName(member.name)} has an approved ${reasonLabel} on ${targetDate} and cannot be scheduled.`,
        confirmButtonColor: '#1C0F0A'
      });
      return;
    }
    setPreview({
      ...preview,
      days: preview.days.map((d) =>
        d.date !== targetDate
          ? d
          : {
              ...d,
              shifts: d.shifts.map((s) =>
                s.id === shiftId ? { ...s, emp_id: member.emp_id, barista: member.name } : s
              )
            }
      )
    });
  };

  const removePreviewShift = (targetDate: string, shiftId: string) => {
    if (!preview) return;
    setPreview({
      ...preview,
      days: preview.days.map((d) =>
        d.date !== targetDate
          ? d
          : { ...d, shifts: d.shifts.filter((s) => s.id !== shiftId) }
      )
    });
  };

  const openAddShiftForm = (targetDate: string) => {
    setAddingShiftDate(targetDate);
    setNewShiftEmpId(activeBranchStaff[0]?.emp_id ?? '');
    setNewShiftRole(activeBranchStaff[0]?.role ?? 'Barista');
    setNewShiftStart(loc?.open_time ?? '08:00');
    setNewShiftEnd(loc?.close_time ?? '17:00');
  };

  const confirmAddShift = (targetDate: string) => {
    if (!preview) return;
    const member = activeBranchStaff.find((s) => s.emp_id === newShiftEmpId);
    if (!member) {
      Swal.fire({ icon: 'warning', title: 'Select Staff', text: 'Choose an active branch employee first.', confirmButtonColor: '#1C0F0A' });
      return;
    }
    const approvedLeave = findApprovedFullLeaveForDate(leaves, member.emp_id, targetDate);
    const approvedDayOff = findApprovedDayOffForDate(leaves, member.emp_id, targetDate);
    if (approvedLeave || approvedDayOff) {
      const reasonLabel = approvedLeave ? formatLeaveShortLabel(approvedLeave.type) : 'Approved Day Off';
      void Swal.fire({
        icon: 'warning',
        title: 'Cannot Schedule — Approved Leave',
        text: `${cipherService.decryptName(member.name)} is marked ${reasonLabel} on ${targetDate}. Pick another team member.`,
        confirmButtonColor: '#1C0F0A'
      });
      return;
    }
    const created: Shift = {
      id: `SHF-${targetDate}-MANUAL-${Date.now()}-${member.emp_id}`,
      emp_id: member.emp_id,
      barista: member.name,
      branch: preview.branch,
      date: targetDate,
      start_time: newShiftStart,
      end_time: newShiftEnd,
      role: newShiftRole,
      is_standby: false
    };
    setPreview({
      ...preview,
      days: preview.days.map((d) =>
        d.date !== targetDate ? d : { ...d, shifts: [...d.shifts, created] }
      )
    });
    setAddingShiftDate(null);
  };

  const submitPreviewForApproval = async () => {
    if (!preview || !user) return;
    const allNewShifts = preview.days.flatMap((d) => d.shifts);
    if (allNewShifts.length === 0) {
      await Swal.fire({
        icon: 'warning',
        title: 'No Shifts To Submit',
        text: `This preview has 0 assigned shifts for ${preview.branch}. Add active staff or click "Add Test Team" first.`,
        confirmButtonColor: '#1C0F0A'
      });
      return;
    }
    setSavingSchedule(true);
    try {
      const record = buildScheduleApprovalRecord({
        branch: preview.branch,
        dates: preview.days.map((d) => d.date),
        shifts: allNewShifts,
        unfilledCount: previewStats?.totalUnfilled ?? 0,
        submitterEmpId: user.emp_id,
        submitterName: user.displayName
      });

      const res = await repos.approvals.insert(record);
      if (!res.success) {
        await Swal.fire({
          icon: 'error',
          title: 'Could Not Queue Schedule Draft',
          text: `${res.error ?? 'Permission denied.'} Verify your Manager+ role and run the latest Supabase SQL policies.`,
          confirmButtonColor: '#1C0F0A'
        });
        return;
      }

      setPreview(null);
      await load();

      const next = await Swal.fire({
        icon: 'success',
        title: 'Schedule Draft Queued (1/2)',
        text: `${preview.branch} (${allNewShifts.length} shifts across ${preview.numDays} day(s)) is saved as a pending draft. It will publish live automatically once 1 other Manager or above co-signs it in Approvals.`,
        showCancelButton: Boolean(onOpenApprovals),
        confirmButtonText: onOpenApprovals ? 'Open Approvals' : 'Done',
        cancelButtonText: 'Stay Here',
        confirmButtonColor: '#1C0F0A'
      });
      if (next.isConfirmed && onOpenApprovals) {
        onOpenApprovals();
      }
    } finally {
      setSavingSchedule(false);
    }
  };

  const queueAllBranchesForApproval = async () => {
    if (!user || locations.length === 0) return;

    const readyBranches = locations.filter((l) =>
      staff.some((s) => s.branch === l.name && s.account_status !== 'Suspended' && !s.is_locked)
    );
    const emptyBranches = locations.length - readyBranches.length;

    if (readyBranches.length === 0) {
      await Swal.fire({
        icon: 'info',
        title: 'No Branches With Active Staff',
        text: 'Add active staff (or use "Add Test Team") before queueing branch schedules.',
        confirmButtonColor: '#1C0F0A'
      });
      return;
    }

    const confirm = await Swal.fire({
      icon: 'question',
      title: `Queue ${readyBranches.length} branch draft(s)?`,
      text: `Generates ${range}-day smart schedules starting ${formatDisplayDate(startDate)} for ${readyBranches.length} staffed branch(es)${emptyBranches > 0 ? ` (${emptyBranches} unstaffed branch(es) skipped)` : ''}. Each draft starts at 1/2 signatures and publishes live once co-signed by another Manager+.`,
      showCancelButton: true,
      confirmButtonText: 'Queue All Drafts',
      confirmButtonColor: '#1C0F0A'
    });
    if (!confirm.isConfirmed) return;

    setQueuingAll(true);
    try {
      const batchId = `BATCH-${Date.now()}`;
      let queued = 0;
      let skipped = 0;
      let failed = 0;
      let lastError = '';

      for (const targetLoc of readyBranches) {
        const branchTemplates = resolveTemplatesForBranch(targetLoc.name, targetLoc.open_time);
        const result = autoScheduleEngine.generateRange({
          location: targetLoc,
          startDate,
          numDays: range,
          templates: branchTemplates,
          staffPool: staff,
          existingShifts: shifts,
          approvedLeaves: leaves,
          holidays
        });
        const generatedShifts = result.days.flatMap((d) => d.shifts);
        const unfilledCount = result.days.reduce((sum, d) => sum + d.unfilledSlots.length, 0);
        if (generatedShifts.length === 0) {
          skipped++;
          continue;
        }
        const record = buildScheduleApprovalRecord({
          branch: targetLoc.name,
          dates: result.days.map((d) => d.date),
          shifts: generatedShifts,
          unfilledCount,
          submitterEmpId: user.emp_id,
          submitterName: user.displayName,
          batchId
        });
        const res = await repos.approvals.insert(record);
        if (res.success) queued++;
        else {
          failed++;
          lastError = res.error ?? 'Insert blocked';
        }
      }

      await load();

      if (failed > 0) {
        await Swal.fire({
          icon: queued === 0 ? 'error' : 'warning',
          title: queued === 0 ? 'Could Not Queue Drafts' : `Queued ${queued} branch draft(s)`,
          text: `${failed} failed (${lastError}).${skipped > 0 ? ` ${skipped} skipped with 0 shifts.` : ''}`,
          confirmButtonColor: '#1C0F0A'
        });
      } else {
        const next = await Swal.fire({
          icon: 'success',
          title: `Queued ${queued} branch draft(s) (1/2)`,
          text: `All drafts are now in Approvals → Scheduling awaiting 1 other Manager+ co-sign to publish live.${skipped > 0 ? ` (${skipped} branch(es) skipped with 0 shifts.)` : ''}`,
          showCancelButton: Boolean(onOpenApprovals),
          confirmButtonText: onOpenApprovals ? 'Open Approvals' : 'Done',
          cancelButtonText: 'Stay Here',
          confirmButtonColor: '#1C0F0A'
        });
        if (next.isConfirmed && onOpenApprovals) {
          onOpenApprovals();
        }
      }
    } finally {
      setQueuingAll(false);
    }
  };

  const removeSavedShift = async (shift: Shift) => {
    const confirm = await Swal.fire({
      icon: 'question',
      title: 'Remove shift?',
      text: `${cipherService.decryptName(shift.barista)} · ${shift.date} (${formatManilaTime(shift.start_time)} – ${formatManilaTime(shift.end_time)})`,
      showCancelButton: true,
      confirmButtonText: 'Remove',
      confirmButtonColor: '#B91C1C'
    });
    if (!confirm.isConfirmed) return;
    const res = await repos.shifts.remove('id', shift.id);
    if (!res.success) {
      await Swal.fire({ icon: 'error', title: 'Could not remove shift', text: res.error ?? 'Permission denied.', confirmButtonColor: '#1C0F0A' });
      return;
    }
    await load();
  };

  const openCoverageSolver = () => {
    if (!loc) return;
    const onFloorBuffer = staff
      .filter((s) => s.branch === branch && s.secondary_roles.includes('Barista') && s.role !== 'Barista')
      .map((s) => ({ emp_id: s.emp_id, name: cipherService.decryptName(s.name), secondary_roles: s.secondary_roles }));
    const offDuty = staff
      .filter((s) => s.branch === branch && !branchShifts.some((sh) => sh.emp_id === s.emp_id))
      .map((s) => ({ emp_id: s.emp_id, name: cipherService.decryptName(s.name), role: s.role, is_part_time: s.type === 'Part-Time' }));
    const floaters = staff
      .filter((s) => s.branch !== branch && locations.find((l) => l.name === s.branch)?.cluster_zone === loc.cluster_zone)
      .map((s) => ({ emp_id: s.emp_id, name: cipherService.decryptName(s.name), branch: s.branch, role: s.role }));
    const managers = staff
      .filter((s) => s.branch === branch && s.role === 'Manager')
      .map((s) => ({ emp_id: s.emp_id, name: cipherService.decryptName(s.name) }));

    setRecs(contingencySolver.solveGap({
      date: startDate, missingRole: 'Barista', shiftStart: '17:00', shiftEnd: '02:00',
      branch, clusterZone: loc.cluster_zone,
      onFloorBufferStaff: onFloorBuffer, eligibleOffDutySameBranch: offDuty,
      eligibleClusterFloaters: floaters, shiftManagers: managers
    }));
  };

  const executeReplacement = async (rec: ReplacementRecommendation) => {
    const res = await repos.memos.insert({
      id: `MEM-${Date.now()}`,
      emp_id: rec.candidateEmpId,
      type: 'Shift Coverage',
      message: `Coverage assigned for ${branch} on ${startDate}: ${rec.actionSummary}.`,
      issued_by: 'Manager Command Center',
      status: 'Unread',
      created_at: todayManilaIso()
    });
    if (!res.success) {
      await Swal.fire({ icon: 'error', title: 'Dispatch failed', text: res.error ?? 'Could not save memo.', confirmButtonColor: '#1C0F0A' });
      return;
    }
    setRecs(null);
    await Swal.fire({ icon: 'success', title: 'Replacement Dispatched', text: `Memo sent to ${rec.candidateName}.`, confirmButtonColor: '#1C0F0A' });
  };

  const useMyLocation = async () => {
    setGpsBusy(true);
    setGeoStatus(null);
    try {
      const pos = await getBrowserPosition();
      setLatInput(pos.coords.latitude.toFixed(6));
      setLngInput(pos.coords.longitude.toFixed(6));
      setGeoStatus({
        kind: 'info',
        text: `Captured current GPS (±${Math.round(pos.coords.accuracy)}m accuracy). Click Save Coordinates to apply.`
      });
    } catch (err) {
      setGeoStatus({ kind: 'error', text: describeGeolocationError(err) });
    } finally {
      setGpsBusy(false);
    }
  };

  const testMyDistance = async () => {
    const lat = Number(latInput);
    const lng = Number(lngInput);
    const radius = Number(radiusInput);
    const validation = validateCoordinates(lat, lng, radius);
    if (!validation.valid) {
      setGeoStatus({ kind: 'error', text: validation.error ?? 'Invalid coordinates.' });
      setGeoResult(null);
      return;
    }
    setGpsBusy(true);
    setGeoStatus(null);
    try {
      const pos = await getBrowserPosition();
      const result = evaluateGeofence({
        branchLat: lat,
        branchLng: lng,
        baseRadiusMeters: radius,
        userLat: pos.coords.latitude,
        userLng: pos.coords.longitude,
        accuracyMeters: pos.coords.accuracy
      });
      setGeoResult(result);
    } catch (err) {
      setGeoResult(null);
      setGeoStatus({ kind: 'error', text: describeGeolocationError(err) });
    } finally {
      setGpsBusy(false);
    }
  };

  const saveCoordinates = async () => {
    if (!loc) return;
    const lat = Number(latInput);
    const lng = Number(lngInput);
    const radius = Number(radiusInput);
    const validation = validateCoordinates(lat, lng, radius);
    if (!validation.valid) {
      setGeoStatus({ kind: 'error', text: validation.error ?? 'Invalid coordinates.' });
      return;
    }
    setSavingCoords(true);
    setGeoStatus(null);
    try {
      const res = await repos.locations.update('id', loc.id, {
        latitude: lat,
        longitude: lng,
        geofence_radius_m: Math.round(radius)
      });
      if (!res.success) {
        const msg = res.error ?? 'Could not save coordinates.';
        const needsSql = /column|latitude|longitude|geofence_radius_m|schema cache/i.test(msg);
        setGeoStatus({
          kind: 'error',
          text: needsSql
            ? `${msg} Run the Supabase SQL update to add latitude, longitude, and geofence_radius_m to public.locations.`
            : msg
        });
        return;
      }
      setGeoStatus({ kind: 'ok', text: `Saved coordinates for ${loc.name} (${lat.toFixed(5)}, ${lng.toFixed(5)} · ${Math.round(radius)}m).` });
      await load();
    } finally {
      setSavingCoords(false);
    }
  };

  const handleSyncWifiIp = async (mode: 'replace' | 'add' | 'remove', removeIp?: string) => {
    if (!loc) return;
    setWifiSyncBusy(true);
    setWifiStatus(null);
    try {
      const res = await syncBranchStoreWifiIp(loc.name, mode, removeIp);
      if (!res.ok) {
        setWifiStatus({ kind: 'error', text: res.error ?? 'Could not update Store Wi-Fi IP.' });
        return;
      }
      setWifiStatus({
        kind: 'ok',
        text:
          mode === 'remove'
            ? `Removed ${removeIp ?? 'IP'} from ${loc.name} Store Wi-Fi allowlist.`
            : `Registered Store Wi-Fi IP (${res.clientIp ?? 'current router'}) for ${loc.name}.`
      });
      await load();
    } finally {
      setWifiSyncBusy(false);
    }
  };

  const previewStats = useMemo(() => {
    if (!preview) return null;
    const counts: Record<DayMode, number> = { REGULAR: 0, PEAK: 0, LOW_TRAFFIC: 0 };
    let totalShifts = 0;
    let totalUnfilled = 0;
    for (const d of preview.days) {
      counts[d.dayMode]++;
      totalShifts += d.shifts.length;
      totalUnfilled += d.unfilledSlots.length;
    }
    return { counts, totalShifts, totalUnfilled };
  }, [preview]);

  const setAllExpanded = (open: boolean) => {
    if (!preview) return;
    const next: Record<string, boolean> = {};
    preview.days.forEach((d) => { next[d.date] = open; });
    setExpandedDays(next);
  };

  const branchTestStaff = useMemo(
    () => staff.filter((s) => s.branch === branch && isTestStaffId(s.emp_id)),
    [staff, branch]
  );
  const allTestStaff = useMemo(
    () => staff.filter((s) => isTestStaffId(s.emp_id)),
    [staff]
  );

  const seedTestRoster = async () => {
    if (!loc) return;
    setTestRosterBusy(true);
    try {
      const candidateRows = await buildTestStaffRows(
        loc.name,
        loc.base_rate,
        (plain) => cipherService.encryptForStorage(plain),
        { includeDemoHashFields: ENV.IS_DEMO_MODE }
      );
      const existingIds = new Set(staff.map((s) => s.emp_id));
      const toInsert = candidateRows.filter((row) => !existingIds.has(row.emp_id));
      if (toInsert.length === 0) {
        await Swal.fire({
          icon: 'info',
          title: 'Test Team Ready',
          text: `${loc.name} already has all ${candidateRows.length} TEST- dummy employees.`,
          confirmButtonColor: '#1C0F0A'
        });
        return;
      }

      let inserted = 0;
      let failed = 0;
      let lastError = '';
      for (const row of toInsert) {
        const res = await repos.staff.insert(row);
        if (res.success) inserted++;
        else {
          failed++;
          lastError = res.error ?? 'Insert blocked';
        }
      }

      if (failed > 0) {
        await Swal.fire({
          icon: inserted === 0 ? 'error' : 'warning',
          title: inserted === 0 ? 'Could Not Add Test Team' : `Added ${inserted} of ${toInsert.length} test staff`,
          text: `Supabase error: ${lastError}. Only Admin or HR roles can insert staff from the app, or you can paste supabase/seed_test_roster.sql in Supabase SQL Editor.`,
          confirmButtonColor: '#1C0F0A'
        });
      } else {
        await Swal.fire({
          icon: 'success',
          title: `Added ${inserted} TEST- employees`,
          text: `Ready to test Auto-Scheduling for ${loc.name}. None of these rows have login passwords.`,
          confirmButtonColor: '#1C0F0A'
        });
      }
      await load();
    } finally {
      setTestRosterBusy(false);
    }
  };

  const removeTestRoster = async () => {
    if (allTestStaff.length === 0) return;
    const scopeList = branchTestStaff.length > 0 ? branchTestStaff : allTestStaff;
    const scopeIds = new Set(scopeList.map((s) => s.emp_id));
    const relatedShifts = shifts.filter((sh) => scopeIds.has(sh.emp_id));

    const confirm = await Swal.fire({
      icon: 'warning',
      title: `Remove ${scopeList.length} TEST- employees?`,
      text: `This also clears ${relatedShifts.length} shift(s) assigned to those TEST- rows${branchTestStaff.length > 0 ? ` in ${branch}` : ''}. Real staff are untouched.`,
      showCancelButton: true,
      confirmButtonText: 'Remove Test Team',
      confirmButtonColor: '#B91C1C'
    });
    if (!confirm.isConfirmed) return;

    setTestRosterBusy(true);
    try {
      for (const sh of relatedShifts) {
        await repos.shifts.remove('id', sh.id);
      }
      let removed = 0;
      let failed = 0;
      let lastError = '';
      for (const member of scopeList) {
        const res = await repos.staff.remove('emp_id', member.emp_id);
        if (res.success) removed++;
        else {
          failed++;
          lastError = res.error ?? 'Delete blocked';
        }
      }
      await Swal.fire({
        icon: failed > 0 ? 'warning' : 'success',
        title: `Removed ${removed} TEST- employee(s)`,
        text: failed > 0 ? `${failed} failed (${lastError}). Admin or HR access required.` : 'Test roster cleaned up cleanly.',
        confirmButtonColor: '#1C0F0A'
      });
      setPreview(null);
      await load();
    } finally {
      setTestRosterBusy(false);
    }
  };

  if (initialLoading) {
    return (
      <WorkspaceSkeleton
        label="Loading Manager Command Center and shift planner..."
        kpiCount={4}
        tableRows={5}
        tableCols={5}
      />
    );
  }

  return (
    <div className="space-y-6">
      <TableAccessBanner errors={loadErrors} onRetry={load} />

      {/* Automated Schedule Planner Control Bar (no manual day-mode selector required) */}
      <section className="coffee-card p-5 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Branch"
              value={branch}
              onChange={(e) => handleBranchChange(e.target.value)}
              className="input-field w-auto min-h-[44px]"
            >
              {locations.map((l) => <option key={l.id} value={l.name}>{l.name}</option>)}
            </select>
            <input
              aria-label="Start date"
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setBlueprintDate(e.target.value);
              }}
              className="input-field w-auto min-h-[44px]"
            />
            <div className="inline-flex rounded-xl border border-stone-200 bg-latte/50 p-1">
              {([
                { value: 1, label: '1 Day' },
                { value: 7, label: '1 Week' },
                { value: 30, label: '30 Days' }
              ] as const).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setRange(opt.value)}
                  className={`min-h-[36px] px-3 rounded-lg text-xs font-bold transition ${
                    range === opt.value
                      ? 'bg-espresso text-canvasLight shadow-sm'
                      : 'text-roast hover:bg-white/70'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={openCoverageSolver} className="btn-ghost min-h-[44px] whitespace-nowrap shrink-0">
              <UserCheck className="h-4 w-4" /> Self-Heal Coverage
            </button>
            <button
              type="button"
              onClick={queueAllBranchesForApproval}
              disabled={queuingAll || locations.length === 0}
              className="btn-ghost min-h-[44px] whitespace-nowrap shrink-0"
            >
              <Layers className="h-4 w-4" /> {queuingAll ? 'Queueing...' : 'Queue All Branches'}
            </button>
            <button type="button" onClick={() => generatePreview(range)} className="btn-caramel min-h-[44px] whitespace-nowrap shrink-0">
              <Sparkles className="h-4 w-4" /> Generate Preview
            </button>
          </div>
        </div>
        <p className="text-xs text-roast/70">
          Automatic pattern for <span className="font-semibold text-espresso">{branch}</span>: {branchPatternSummary}.
          Smart rules active: 10h cooldown, no backward jump to Morning after Mid/Closing, Regular max 6d/wk, Part-Time max 5d/wk.
        </p>

        {/* Active Team Readiness & Removable TEST- Dummy Roster Controls */}
        <div className="pt-3 border-t border-stone-200 flex flex-wrap items-center justify-between gap-2.5 text-xs">
          <p className="text-roast/75 tabular-nums">
            Active team ({branch}): <strong className="text-espresso">{activeBranchStaff.length}</strong>{' '}
            ({branchEmploymentBreakdown.regular} Regular · {branchEmploymentBreakdown.partTime} Part-Time)
            {' · '}
            <strong className="text-espresso">{branchTestStaff.length}</strong> TEST-
            {pendingScheduleRequests.length > 0 && (
              <span className="text-amber-800 font-semibold"> · {pendingScheduleRequests.length} pending schedule req</span>
            )}
            {approvedScheduleRequests.length > 0 && (
              <span className="text-emerald-700 font-semibold"> · {approvedScheduleRequests.length} approved req</span>
            )}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={seedTestRoster}
              disabled={testRosterBusy || !loc}
              className="btn-ghost min-h-[38px] px-3 text-xs whitespace-nowrap shrink-0"
            >
              <UserPlus className="h-3.5 w-3.5" /> {testRosterBusy ? 'Working...' : 'Add Test Team'}
            </button>
            {allTestStaff.length > 0 && (
              <button
                type="button"
                onClick={removeTestRoster}
                disabled={testRosterBusy}
                className="inline-flex items-center gap-1.5 min-h-[38px] rounded-xl border border-red-200 px-3 text-xs font-semibold text-red-700 hover:bg-red-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Trash2 className="h-3.5 w-3.5" /> Remove Test Team
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Pending Co-Sign Schedule Drafts Queue Notice */}
      {allPendingScheduleDrafts.length > 0 && (
        <section className="coffee-card p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-l-4 border-l-caramel">
          <div className="min-w-0">
            <p className="font-heading text-sm font-bold text-espresso flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-caramel shrink-0" />
              Pending Schedule Co-Sign Queue
            </p>
            <p className="text-xs text-roast/75 mt-0.5 tabular-nums">
              {allPendingScheduleDrafts.length} draft{allPendingScheduleDrafts.length === 1 ? '' : 's'} awaiting 1 Manager+ co-sign across all branches
              {' · '}
              <strong className="text-espresso">{branchPendingDrafts.length}</strong> for {branch}
            </p>
          </div>
          {onOpenApprovals && (
            <button
              type="button"
              onClick={onOpenApprovals}
              className="btn-primary text-xs min-h-[40px] whitespace-nowrap shrink-0"
            >
              Review in Approvals <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </section>
      )}

      {/* Manager Schedule Requests Queue (Honored First by Auto-Scheduler) */}
      {branchScheduleRequests.length > 0 && (
        <section className="coffee-card p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-heading text-base font-bold text-espresso">
                Employee Schedule Requests ({branch})
              </h2>
              <p className="text-xs text-roast/65">
                Approve a request below and the Smart Auto-Scheduler will follow that employee’s requested shift or day off first.
              </p>
            </div>
            <span className="text-xs font-semibold text-roast/70 tabular-nums">
              {pendingScheduleRequests.length} pending · {approvedScheduleRequests.length} approved upcoming
            </span>
          </div>
          <div className="space-y-2">
            {branchScheduleRequests.slice(0, 8).map((req) => {
              const member = staff.find((s) => s.emp_id === req.emp_id);
              const memberName = member ? cipherService.decryptName(member.name) : req.emp_id;
              return (
                <div
                  key={req.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-2xl border border-stone-200 bg-latte/30 p-3.5"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-espresso flex flex-wrap items-center gap-1.5">
                      <span>{memberName}</span>
                      {member && (
                        <span className="rounded bg-latte px-1.5 py-0.5 text-[10px] font-bold text-roast">
                          {member.role} · {member.type}
                        </span>
                      )}
                      <span className="rounded bg-caramel/15 px-1.5 py-0.5 text-[10px] font-bold text-caramel">
                        {req.duration === 'Rest Day' ? 'Requested Day Off' : `${req.duration} Shift`}
                      </span>
                    </p>
                    <p className="text-xs text-roast/70 mt-0.5">
                      {weekdayOfIso(req.start_date).slice(0, 3)}, {formatDisplayDate(req.start_date)} · {req.reason}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {req.status === 'Pending' ? (
                      <>
                        <button
                          type="button"
                          disabled={requestBusyId === req.id}
                          onClick={() => handleScheduleRequestDecision(req, 'Approved')}
                          className="btn-caramel text-xs min-h-[38px] px-3"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          disabled={requestBusyId === req.id}
                          onClick={() => handleScheduleRequestDecision(req, 'Rejected')}
                          className="inline-flex items-center justify-center rounded-xl border border-red-200 px-3 min-h-[38px] text-xs font-semibold text-red-700 hover:bg-red-50"
                        >
                          Decline
                        </button>
                      </>
                    ) : (
                      <span
                        className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                          req.status === 'Approved'
                            ? 'bg-emerald-100 text-emerald-700'
                            : 'bg-red-100 text-red-700'
                        }`}
                      >
                        {req.status}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Branch KPI Cards */}
      {loc && forecast && startAutoMode && (
        <div className="grid gap-4 md:grid-cols-3">
          <div className="coffee-card p-5 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wider text-roast/60">Branch Hours & Region</p>
              <p className="mt-1 font-heading text-xl font-black">
                {loc.is_24_hours
                  ? '24/7 Operations'
                  : `${formatManilaTime(loc.open_time)} – ${formatManilaTime(loc.close_time)}`}
              </p>
              <p className="text-xs text-caramel font-semibold mt-1">
                {loc.region_code} · {loc.cluster_zone} · ₱{loc.base_rate.toFixed(2)}/hr
              </p>
            </div>
            <KpiIconBadge icon={MapPin} tone="caramel" motion="lift" />
          </div>
          <div className="coffee-card p-5 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wider text-roast/60">Start Date Auto-Forecast</p>
              <p className="mt-1 font-heading text-xl font-black tabular-nums">{forecast.targetHeadcount} staff target</p>
              <p className="text-xs text-roast/75 mt-1 flex flex-wrap items-center gap-1.5">
                <span className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${MODE_BADGE_STYLES[startAutoMode.dayMode]}`}>
                  {MODE_LABELS[startAutoMode.dayMode]}
                </span>
                <span>{startAutoMode.reason}</span>
              </p>
            </div>
            <KpiIconBadge icon={CalendarClock} tone="amber" motion="tilt" />
          </div>
          <div className="coffee-card p-5 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wider text-roast/60">Dynamic Gatekeeper</p>
              <p className="mt-1 text-sm font-semibold text-espresso leading-snug">
                {gatekeeperService.evaluate(loc, loc.open_time ?? '06:00', loc.close_time ?? '15:00').reason}
              </p>
            </div>
            <KpiIconBadge icon={ShieldCheck} tone="emerald" motion="pop" />
          </div>
        </div>
      )}

      {/* Self-Healing 4-Tier Cascade */}
      {recs && (
        <section className="rounded-3xl bg-espresso text-latte border border-roast p-6 shadow-roast">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-heading text-lg font-bold text-caramel">4-Tier Self-Healing Coverage Options (Barista Gap)</h2>
            <button type="button" onClick={() => setRecs(null)} className="min-h-[36px] px-2 text-xs text-latte/70 hover:text-white">Close</button>
          </div>
          <div className="space-y-2.5">
            {recs.map((r, i) => (
              <div key={`${r.tier}-${i}`} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl bg-beanCore border border-roast p-4">
                <div>
                  <span className="text-[10px] font-bold tracking-widest text-caramel">{r.tier.replace(/_/g, ' ')}</span>
                  <p className="text-sm font-semibold mt-0.5">{r.actionSummary}</p>
                  <p className="text-xs text-latte/60">
                    Cost: {r.estimatedExtraCost === 0 ? '₱0 Extra' : 'Standard Shift'} · {r.requiresApproval ? 'Approval Required' : 'Instant Dispatch'}
                  </p>
                </div>
                <button type="button" onClick={() => executeReplacement(r)} className="btn-caramel text-xs shrink-0 min-h-[44px]">
                  Assign & Notify
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Day-by-Day Automated Schedule Preview & Per-Day Editor */}
      {preview && previewStats && (
        <section className="coffee-card p-5 sm:p-6 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-stone-200">
            <div>
              <h2 className="font-heading text-lg font-bold text-espresso">
                Schedule Preview · {preview.branch} ({preview.numDays} {preview.numDays === 1 ? 'Day' : 'Days'})
              </h2>
              <p className="text-xs text-roast/70 mt-1 tabular-nums">
                {previewStats.totalShifts} shifts ready · {previewStats.totalUnfilled} unfilled slot(s) ·{' '}
                {previewStats.counts.REGULAR} Regular · {previewStats.counts.PEAK} Peak · {previewStats.counts.LOW_TRAFFIC} Low Traffic
              </p>
              <p className="text-[11px] text-roast/60 mt-0.5">
                Submitting queues a Draft (1/2) — shifts publish live automatically once 1 other Manager or above co-signs.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {preview.days.length > 1 && (
                <>
                  <button type="button" onClick={() => setAllExpanded(true)} className="btn-ghost text-xs min-h-[40px]">
                    Expand All
                  </button>
                  <button type="button" onClick={() => setAllExpanded(false)} className="btn-ghost text-xs min-h-[40px]">
                    Collapse All
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => { setPreview(null); setAddingShiftDate(null); }}
                className="btn-ghost text-xs min-h-[40px]"
              >
                <X className="h-4 w-4" /> Discard
              </button>
              <button
                type="button"
                onClick={submitPreviewForApproval}
                disabled={savingSchedule}
                className="btn-caramel text-xs min-h-[44px] whitespace-nowrap shrink-0"
              >
                <Send className="h-4 w-4" /> {savingSchedule ? 'Submitting...' : 'Submit for Approval (1/2)'}
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {preview.days.map((day) => {
              const isOpen = !!expandedDays[day.date];
              const overrideVal = modeOverrides[day.date] ?? 'AUTO';
              const weekday = weekdayOfIso(day.date);

              return (
                <div key={day.date} className="rounded-2xl border border-stone-200 bg-latte/25 overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-2.5 p-3.5 sm:p-4">
                    <button
                      type="button"
                      onClick={() => setExpandedDays((prev) => ({ ...prev, [day.date]: !isOpen }))}
                      className="flex items-center gap-2.5 text-left min-h-[40px] flex-1 min-w-0 sm:min-w-[200px]"
                    >
                      {isOpen ? <ChevronUp className="h-4 w-4 text-roast/60 shrink-0" /> : <ChevronDown className="h-4 w-4 text-roast/60 shrink-0" />}
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-heading font-bold text-sm text-espresso">
                            {weekday.slice(0, 3)}, {formatDisplayDate(day.date)}
                          </span>
                          <span className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-bold tracking-wide ${MODE_BADGE_STYLES[day.dayMode]}`}>
                            {MODE_LABELS[day.dayMode]}
                          </span>
                          <span className="text-[11px] text-roast/65">{day.modeReason}</span>
                        </div>
                        <p className="text-[11px] text-roast/60 tabular-nums mt-0.5">
                          {day.shifts.length} assigned
                          {day.unfilledSlots.length > 0 && (
                            <span className="text-amber-800 font-semibold"> · {day.unfilledSlots.length} unfilled</span>
                          )}
                        </p>
                      </div>
                    </button>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        aria-label={`Mode override for ${day.date}`}
                        value={overrideVal}
                        onChange={(e) => regenerateSingleDay(day.date, e.target.value as DayMode | 'AUTO')}
                        className="input-field w-auto text-xs py-1.5 px-2.5 min-h-[40px]"
                      >
                        <option value="AUTO">Auto</option>
                        <option value="REGULAR">Regular</option>
                        <option value="PEAK">Peak</option>
                        <option value="LOW_TRAFFIC">Low Traffic</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => regenerateSingleDay(day.date, overrideVal)}
                        className="btn-ghost text-xs px-2.5 py-1.5 min-h-[40px]"
                        title="Regenerate this day"
                      >
                        <RefreshCw className="h-3.5 w-3.5" /> Regen Day
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setExpandedDays((prev) => ({ ...prev, [day.date]: true }));
                          openAddShiftForm(day.date);
                        }}
                        className="btn-ghost text-xs px-2.5 py-1.5 min-h-[40px]"
                      >
                        <Plus className="h-3.5 w-3.5" /> Add Shift
                      </button>
                    </div>
                  </div>

                  {isOpen && (
                    <div className="border-t border-stone-200 bg-white/80 p-3.5 sm:p-4 space-y-3">
                      {day.shifts.length === 0 ? (
                        <p className="text-xs text-roast/60">No shifts assigned for this day yet.</p>
                      ) : (
                        <div className="space-y-2">
                          {day.shifts.map((s) => {
                            const assignedMember = staff.find((m) => m.emp_id === s.emp_id);
                            const isFromApprovedRequest = (day.requestedShiftIds ?? []).includes(s.id);
                            const bandLabel = formatShiftBandLabel(classifyShiftBand(s.start_time));
                            return (
                              <div
                                key={s.id}
                                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-stone-200 bg-white p-3"
                              >
                                <div className="min-w-0">
                                  <p className="text-sm font-semibold text-espresso flex flex-wrap items-center gap-1.5">
                                    <span className="truncate">{cipherService.decryptName(s.barista)}</span>
                                    <span className="inline-block rounded bg-latte px-1.5 py-0.5 text-[10px] font-bold text-roast">
                                      {s.role}
                                    </span>
                                    {assignedMember?.type === 'Part-Time' && (
                                      <span className="inline-block rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-800">
                                        Part-Time
                                      </span>
                                    )}
                                    {isFromApprovedRequest && (
                                      <span className="inline-block rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                                        Approved Request
                                      </span>
                                    )}
                                  </p>
                                  <p className="text-xs font-mono text-roast/70 tabular-nums mt-0.5">
                                    {formatManilaTime(s.start_time)} – {formatManilaTime(s.end_time)}{' '}
                                    <span className="font-sans text-[11px] text-roast/55">· {bandLabel}</span>
                                  </p>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  <select
                                    aria-label={`Swap staff for ${s.role} shift on ${day.date}`}
                                    value={s.emp_id}
                                    onChange={(e) => swapShiftStaff(day.date, s.id, e.target.value)}
                                    className="input-field w-auto text-xs py-1.5 px-2.5 min-h-[40px]"
                                  >
                                    {activeBranchStaff.map((member) => (
                                      <option key={member.emp_id} value={member.emp_id}>
                                        {cipherService.decryptName(member.name)} ({member.role})
                                      </option>
                                    ))}
                                  </select>
                                  <button
                                    type="button"
                                    onClick={() => removePreviewShift(day.date, s.id)}
                                    className="inline-flex items-center justify-center rounded-xl border border-red-200 text-red-700 hover:bg-red-50 min-h-[40px] min-w-[40px]"
                                    aria-label="Remove shift"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {addingShiftDate === day.date && (
                        <div className="rounded-xl border border-caramel/40 bg-latte/40 p-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-5 items-end">
                          <label className="text-[11px] font-semibold text-roast/75">
                            Staff
                            <select
                              value={newShiftEmpId}
                              onChange={(e) => {
                                setNewShiftEmpId(e.target.value);
                                const found = activeBranchStaff.find((m) => m.emp_id === e.target.value);
                                if (found) setNewShiftRole(found.role);
                              }}
                              className="input-field mt-1 text-xs min-h-[40px]"
                            >
                              {activeBranchStaff.map((m) => (
                                <option key={m.emp_id} value={m.emp_id}>
                                  {cipherService.decryptName(m.name)}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="text-[11px] font-semibold text-roast/75">
                            Role
                            <select
                              value={newShiftRole}
                              onChange={(e) => setNewShiftRole(e.target.value)}
                              className="input-field mt-1 text-xs min-h-[40px]"
                            >
                              {STORE_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                            </select>
                          </label>
                          <label className="text-[11px] font-semibold text-roast/75">
                            Start
                            <input
                              type="time"
                              value={newShiftStart}
                              onChange={(e) => setNewShiftStart(e.target.value)}
                              className="input-field mt-1 text-xs min-h-[40px]"
                            />
                          </label>
                          <label className="text-[11px] font-semibold text-roast/75">
                            End
                            <input
                              type="time"
                              value={newShiftEnd}
                              onChange={(e) => setNewShiftEnd(e.target.value)}
                              className="input-field mt-1 text-xs min-h-[40px]"
                            />
                          </label>
                          <div className="flex gap-1.5">
                            <button type="button" onClick={() => confirmAddShift(day.date)} className="btn-caramel text-xs flex-1 min-h-[40px]">
                              Add
                            </button>
                            <button type="button" onClick={() => setAddingShiftDate(null)} className="btn-ghost text-xs min-h-[40px]">
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}

                      {day.unfilledSlots.length > 0 && (
                        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 space-y-1.5">
                          <p className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                            <AlertTriangle className="h-4 w-4 shrink-0" />
                            Unfilled Slots ({day.unfilledSlots.length})
                          </p>
                          <ul className="space-y-1 text-xs text-amber-950/90">
                            {day.unfilledSlots.map((u, idx) => (
                              <li key={`${u.template}-${u.role}-${idx}`}>
                                <span className="font-semibold">{u.template} · {u.role}</span>{' '}
                                <span className="text-[10px] font-bold uppercase text-amber-800">
                                  ({u.isCritical ? 'Critical' : 'Buffer'})
                                </span>
                                : {u.reason}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {(day.restingStaff?.length ?? 0) > 0 && (
                        <p className="text-[11px] text-roast/70">
                          <span className="font-semibold text-espresso">Resting / Off Today:</span>{' '}
                          {day.restingStaff
                            .map((r) => `${cipherService.decryptName(r.name)} (${r.reason})`)
                            .join(', ')}
                        </p>
                      )}

                      {day.standbyEmpIds.length > 0 && (
                        <p className="text-[11px] text-roast/65">
                          Standby alternates:{' '}
                          {day.standbyEmpIds
                            .map((id) => {
                              const found = staff.find((s) => s.emp_id === id);
                              return found ? cipherService.decryptName(found.name) : id;
                            })
                            .join(', ')}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Branch Coordinates & GPS Geofence Tester */}
      {loc && (
        <section className="coffee-card p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-heading text-lg font-bold flex items-center gap-2">
                <MapPin className="h-5 w-5 text-caramel" /> Branch Coordinates & GPS Test ({loc.name})
              </h2>
              <p className="text-xs text-roast/65 mt-0.5">
                Starter coordinates are editable. Stand at the branch and click Use My Location to calibrate accurately.
              </p>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-xs font-semibold text-roast/75">
              Latitude
              <input
                type="number"
                step="0.000001"
                value={latInput}
                onChange={(e) => setLatInput(e.target.value)}
                placeholder="14.564800"
                className="input-field mt-1 tabular-nums min-h-[44px]"
              />
            </label>
            <label className="text-xs font-semibold text-roast/75">
              Longitude
              <input
                type="number"
                step="0.000001"
                value={lngInput}
                onChange={(e) => setLngInput(e.target.value)}
                placeholder="120.993200"
                className="input-field mt-1 tabular-nums min-h-[44px]"
              />
            </label>
            <label className="text-xs font-semibold text-roast/75">
              Geofence Radius (m)
              <input
                type="number"
                min={5}
                max={500}
                value={radiusInput}
                onChange={(e) => setRadiusInput(e.target.value)}
                placeholder="20"
                className="input-field mt-1 tabular-nums min-h-[44px]"
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={useMyLocation} disabled={gpsBusy} className="btn-ghost min-h-[44px]">
              <Crosshair className="h-4 w-4" /> {gpsBusy ? 'Locating...' : 'Use My Location'}
            </button>
            <button type="button" onClick={testMyDistance} disabled={gpsBusy} className="btn-ghost min-h-[44px]">
              <Navigation className="h-4 w-4" /> Test My Distance
            </button>
            <button type="button" onClick={saveCoordinates} disabled={savingCoords} className="btn-caramel min-h-[44px]">
              <Save className="h-4 w-4" /> {savingCoords ? 'Saving...' : 'Save Coordinates'}
            </button>
          </div>

          {geoStatus && (
            <div
              className={`rounded-xl px-3.5 py-2.5 text-xs font-medium ${
                geoStatus.kind === 'error'
                  ? 'bg-red-50 border border-red-200 text-red-800'
                  : geoStatus.kind === 'ok'
                  ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
                  : 'bg-sky-50 border border-sky-200 text-sky-900'
              }`}
            >
              {geoStatus.text}
            </div>
          )}

          {geoResult && (
            <div
              className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                geoResult.inside
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                  : 'bg-amber-50 border-amber-300 text-amber-950'
              }`}
            >
              <div>
                <p className="text-sm font-bold">{geoResult.inside ? 'Inside Geofence' : 'Outside Geofence'}</p>
                <p className="text-xs mt-0.5 tabular-nums">{geoResult.summary}</p>
              </div>
              <p className="text-xs tabular-nums opacity-80">
                GPS accuracy: ±{geoResult.accuracyMeters}m (buffer capped at 30m)
              </p>
            </div>
          )}

          {/* Store Wi-Fi IP Allowlist (Anti-GPS-Spoofing) */}
          <div className="pt-4 border-t border-stone-200 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="font-heading text-sm font-bold text-espresso flex items-center gap-2">
                  <Wifi className="h-4 w-4 text-caramel" /> Store Wi-Fi IP Allowlist ({loc.name})
                </h3>
                <p className="text-xs text-roast/65 mt-0.5">
                  Connect to this branch’s café Wi-Fi and click Sync Store Wi-Fi IP. Personal Portal Time In &amp; Time Out require both this Wi-Fi IP and a live 60-second Kiosk QR scan.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleSyncWifiIp('replace')}
                  disabled={wifiSyncBusy}
                  className="btn-primary text-xs min-h-[40px] px-3.5 whitespace-nowrap shrink-0 disabled:opacity-45"
                >
                  <Wifi className="h-3.5 w-3.5 text-caramel" /> {wifiSyncBusy ? 'Syncing…' : 'Sync Store Wi-Fi IP'}
                </button>
                <button
                  type="button"
                  onClick={() => handleSyncWifiIp('add')}
                  disabled={wifiSyncBusy}
                  className="btn-ghost text-xs min-h-[40px] px-3 whitespace-nowrap shrink-0 disabled:opacity-45"
                >
                  <Plus className="h-3.5 w-3.5" /> Add Backup IP
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(loc.allowed_wifi_ips ?? []).length === 0 ? (
                <p className="text-xs font-medium text-amber-800">
                  No Store Wi-Fi IP registered yet — personal phone punches for {loc.name} will be blocked until synced.
                </p>
              ) : (
                (loc.allowed_wifi_ips ?? []).map((ip) => (
                  <span
                    key={ip}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-latte/45 px-2.5 py-1 text-xs font-mono font-semibold text-espresso tabular-nums"
                  >
                    {ip}
                    <button
                      type="button"
                      onClick={() => handleSyncWifiIp('remove', ip)}
                      disabled={wifiSyncBusy}
                      aria-label={`Remove ${ip}`}
                      className="text-roast/55 hover:text-red-700 transition-colors"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </span>
                ))
              )}
            </div>

            {wifiStatus && (
              <div
                className={`rounded-xl px-3.5 py-2.5 text-xs font-medium ${
                  wifiStatus.kind === 'error'
                    ? 'bg-red-50 border border-red-200 text-red-800'
                    : 'bg-emerald-50 border border-emerald-200 text-emerald-800'
                }`}
              >
                {wifiStatus.text}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Blueprints & Saved Shift Radar */}
      <div className="grid gap-4 sm:gap-6 md:grid-cols-2">
        <section className="coffee-card p-4 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-heading text-lg font-bold flex items-center gap-2">
                <CalendarClock className="h-5 w-5 text-caramel" /> Branch Shift Blueprints
              </h2>
              {loc && (
                <p className="text-xs text-roast/65 mt-0.5 tabular-nums">
                  {loc.is_24_hours
                    ? '24-Hour Operation · 4-Band Cycle (Morning / Mid / Evening / Graveyard)'
                    : `Standard Hours (${formatManilaTime(loc.open_time ?? '08:00')} – ${formatManilaTime(loc.close_time ?? '02:00')}) · Dynamic Opening / Mid Shift / Closing`}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {loc && (
                <button
                  type="button"
                  onClick={() => setBlueprintEditorOpen(true)}
                  className="btn-ghost text-xs px-3 min-h-[36px] whitespace-nowrap shrink-0"
                >
                  <Edit3 className="h-3.5 w-3.5" /> Edit Blueprint
                </button>
              )}
              <div className="inline-flex rounded-lg border border-stone-200 bg-latte/50 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setBlueprintView('daily')}
                  className={`px-2.5 py-1 rounded-md font-semibold ${blueprintView === 'daily' ? 'bg-espresso text-canvasLight' : 'text-roast'}`}
                >
                  Daily View
                </button>
                <button
                  type="button"
                  onClick={() => setBlueprintView('all')}
                  className={`px-2.5 py-1 rounded-md font-semibold ${blueprintView === 'all' ? 'bg-espresso text-canvasLight' : 'text-roast'}`}
                >
                  All Modes
                </button>
              </div>
            </div>
          </div>

          {blueprintView === 'daily' && activeBlueprintInfo ? (
            <div className="space-y-4">
              {/* Real-time Active Day Header */}
              <div className="rounded-2xl border border-stone-200 bg-latte/45 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-heading text-base font-extrabold text-espresso">
                        {activeBlueprintInfo.weekday}, {formatDisplayDate(activeBlueprintInfo.date)}
                      </span>
                      {activeBlueprintInfo.isToday && (
                        <span className="rounded bg-espresso px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-canvasLight">
                          Today
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-roast/75">
                      <span className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-bold tracking-wide ${MODE_BADGE_STYLES[activeBlueprintInfo.dayMode]}`}>
                        {MODE_LABELS[activeBlueprintInfo.dayMode]}
                      </span>
                      <span>{activeBlueprintInfo.reason}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-espresso tabular-nums">
                        {activeBlueprintInfo.templates.length} shifts · {activeBlueprintInfo.totalSlots} slots
                      </span>
                    </div>
                  </div>
                  {!activeBlueprintInfo.isToday && (
                    <button
                      type="button"
                      onClick={() => setBlueprintDate(liveToday)}
                      className="btn-ghost text-xs px-2.5 py-1.5 min-h-[34px]"
                    >
                      Back to Today
                    </button>
                  )}
                </div>

                {/* Real-time 7-day interactive day switcher */}
                {blueprintWeekDays.length > 0 && (
                  <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5 pt-2 border-t border-stone-200/80">
                    {blueprintWeekDays.map((d) => {
                      const selected = d.date === blueprintDate;
                      return (
                        <button
                          key={d.date}
                          type="button"
                          onClick={() => setBlueprintDate(d.date)}
                          className={`rounded-xl px-1.5 py-2 text-center transition border ${
                            selected
                              ? 'bg-espresso text-canvasLight border-espresso shadow-sm'
                              : 'bg-white/80 text-espresso border-stone-200 hover:border-caramel/60'
                          }`}
                        >
                          <div className="text-[10px] font-bold uppercase tracking-wide opacity-80">
                            {d.weekday.slice(0, 3)}
                          </div>
                          <div className="text-xs font-extrabold tabular-nums mt-0.5">
                            {d.date.slice(8, 10)}
                          </div>
                          <div
                            className={`mt-1 text-[9px] font-bold uppercase ${
                              selected
                                ? 'text-caramel'
                                : d.dayMode === 'PEAK'
                                ? 'text-amber-700'
                                : d.dayMode === 'LOW_TRAFFIC'
                                ? 'text-sky-700'
                                : 'text-roast/55'
                            }`}
                          >
                            {d.dayMode === 'PEAK' ? 'Peak' : d.dayMode === 'LOW_TRAFFIC' ? 'Low' : 'Reg'}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Distinct Shift-by-Shift Breakdown for Active Day */}
              {activeBlueprintInfo.templates.length === 0 ? (
                <p className="text-sm text-roast/60">No active shift templates configured for {branch}.</p>
              ) : (
                <div className="space-y-2.5">
                  {activeBlueprintInfo.templates.map((t) => {
                    const bandLabel = formatShiftBandLabel(classifyShiftBand(t.start_time, t.end_time, loc), loc);
                    const totalInShift = countTemplateRoles(t);
                    const scheduledCount = shifts.filter(
                      (s) =>
                        s.branch === branch &&
                        s.date === activeBlueprintInfo.date &&
                        s.start_time === t.start_time &&
                        s.end_time === t.end_time &&
                        !s.is_standby
                    ).length;
                    const criticalEntries = Object.entries(t.critical_roles ?? {}).filter(([, qty]) => qty > 0);
                    const bufferEntries = Object.entries(t.buffer_roles ?? {}).filter(([, qty]) => qty > 0);

                    return (
                      <div key={t.id} className="rounded-2xl bg-latte/45 border border-stone-200 p-4 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-heading font-bold text-sm text-espresso">{t.shift_name}</span>
                            <span className="rounded bg-white border border-stone-200 px-2 py-0.5 text-[10px] font-bold text-roast">
                              {bandLabel}
                            </span>
                          </div>
                          <span className="font-mono text-xs font-bold text-caramel tabular-nums">
                            {formatManilaTime(t.start_time)} – {formatManilaTime(t.end_time)}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {criticalEntries.map(([role, qty]) => (
                            <span
                              key={`crit-${role}`}
                              className="rounded-lg bg-white border border-stone-200 px-2.5 py-1 text-xs font-semibold text-espresso tabular-nums"
                            >
                              {qty} {role}
                            </span>
                          ))}
                          {bufferEntries.map(([role, qty]) => (
                            <span
                              key={`buf-${role}`}
                              className="rounded-lg bg-stone-100 border border-dashed border-stone-300 px-2.5 py-1 text-xs font-medium text-roast/80 tabular-nums"
                            >
                              +{qty} {role} (Buffer)
                            </span>
                          ))}
                        </div>

                        <div className="flex items-center justify-between text-[11px] text-roast/65 tabular-nums pt-1 border-t border-stone-200/70">
                          <span>Shift requirement: {totalInShift} staff</span>
                          <span className={scheduledCount >= totalInShift ? 'font-semibold text-emerald-700' : ''}>
                            Saved for {formatDisplayDate(activeBlueprintInfo.date).replace(/, \d{4}$/, '')}: {scheduledCount}/{totalInShift}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : MODE_ORDER.every((mode) => branchTemplatesByMode[mode].length === 0) ? (
            <p className="text-sm text-roast/60">No active shift templates configured for {branch}.</p>
          ) : (
            <div className="space-y-4">
              {MODE_ORDER.filter((mode) => branchTemplatesByMode[mode].length > 0).map((mode) => {
                const list = branchTemplatesByMode[mode];
                const modeTotal = list.reduce((sum, t) => sum + countTemplateRoles(t), 0);
                return (
                  <div key={mode} className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className={`inline-block rounded px-2 py-0.5 text-[10px] font-bold tracking-wide ${MODE_BADGE_STYLES[mode]}`}>
                        {MODE_LABELS[mode]}
                      </span>
                      <span className="text-[11px] font-semibold text-roast/60 tabular-nums">
                        {list.length} shift(s) · {modeTotal} slots/day
                      </span>
                    </div>
                    <div className="space-y-2">
                      {list.map((t) => (
                        <div key={t.id} className="rounded-2xl bg-latte/45 border border-stone-200 p-3.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-heading font-bold text-sm">
                              {t.shift_name}{' '}
                              <span className="ml-1 font-sans text-[10px] font-semibold text-roast/60">
                                ({formatShiftBandLabel(classifyShiftBand(t.start_time, t.end_time, loc), loc)})
                              </span>
                            </span>
                            <span className="font-mono text-xs font-semibold text-caramel tabular-nums">
                              {formatManilaTime(t.start_time)} – {formatManilaTime(t.end_time)}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-roast/80">
                            Required: {Object.entries(t.critical_roles ?? {}).map(([k, v]) => `${v} ${k}`).join(', ') || 'None'}
                          </p>
                          {Object.keys(t.buffer_roles ?? {}).length > 0 && (
                            <p className="text-xs text-roast/60">
                              Buffer: {Object.entries(t.buffer_roles ?? {}).map(([k, v]) => `${v} ${k}`).join(', ')}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="coffee-card p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-heading text-lg font-bold flex items-center gap-2">
              <Radio className="h-5 w-5 text-caramel" /> Live Shift Radar ({branchShifts.length})
            </h2>
            <div className="inline-flex rounded-lg border border-stone-200 bg-latte/50 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setRadarScope('all')}
                className={`px-2.5 py-1 rounded-md font-semibold ${radarScope === 'all' ? 'bg-espresso text-canvasLight' : 'text-roast'}`}
              >
                All
              </button>
              <button
                type="button"
                onClick={() => setRadarScope('date')}
                className={`px-2.5 py-1 rounded-md font-semibold ${radarScope === 'date' ? 'bg-espresso text-canvasLight' : 'text-roast'}`}
              >
                {formatDisplayDate(startDate).replace(/, \d{4}$/, '')}
              </button>
            </div>
          </div>

          {branchShifts.length === 0 ? (
            <p className="text-sm text-roast/60">
              No saved shifts for {branch}{radarScope === 'date' ? ` on ${startDate}` : ''}. Click Generate Preview above to build one.
            </p>
          ) : (
            <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
              {branchShifts.map((s) => (
                <div key={s.id} className="flex items-center justify-between gap-2 rounded-2xl border border-stone-200 p-3.5">
                  <div className="min-w-0">
                    <p className="font-semibold text-sm truncate">{cipherService.decryptName(s.barista)}</p>
                    <p className="text-xs text-roast/65 tabular-nums">
                      {s.role} · {s.date} · {formatManilaTime(s.start_time)} – {formatManilaTime(s.end_time)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${s.is_standby ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-700'}`}>
                      {s.is_standby ? 'Standby' : 'Scheduled'}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeSavedShift(s)}
                      className="inline-flex items-center justify-center rounded-lg border border-stone-200 text-roast/60 hover:text-red-700 hover:border-red-200 hover:bg-red-50 min-h-[34px] min-w-[34px]"
                      aria-label="Remove saved shift"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <BranchBlueprintEditorModal
        open={blueprintEditorOpen}
        location={loc ?? null}
        savedTemplates={templates}
        effectiveTemplates={effectiveTemplates}
        onSaved={load}
        onClose={() => setBlueprintEditorOpen(false)}
      />
    </div>
  );
};
