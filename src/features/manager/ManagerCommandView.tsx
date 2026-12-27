import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Crosshair,
  MapPin,
  Navigation,
  Plus,
  Radio,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  UserPlus,
  X
} from 'lucide-react';
import Swal from 'sweetalert2';
import {
  autoScheduleEngine,
  cipherService,
  contingencySolver,
  demandForecaster,
  gatekeeperService,
  repos
} from '../../di/container';
import { todayIso } from '../../core/data/DemoDataStore';
import { formatManilaTime } from '../../core/utils/timeFormat';
import {
  DEFAULT_GEOFENCE_RADIUS_M,
  evaluateGeofence,
  validateCoordinates,
  type GeofenceCheckResult
} from '../../domain/attendance/GeofenceHelper';
import {
  resolveDayMode,
  weekdayOfIso,
  type AutoScheduleDayResult
} from '../../domain/scheduling/AutoScheduleEngine';
import { buildTestStaffRows, isTestStaffId } from '../../domain/scheduling/TestRosterSeed';
import { ENV } from '../../config/env';
import type { ReplacementRecommendation } from '../../domain/scheduling/ContingencySolver';
import { STORE_ROLES, type DayMode } from '../../config/constants';
import type {
  BranchShiftTemplate,
  Holiday,
  LeaveRequest,
  Location,
  Shift,
  Staff
} from '../../types/database.types';
import { TableAccessBanner, extractLoadErrorMessage } from '../../components/TableAccessBanner';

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

export const ManagerCommandView: React.FC = () => {
  const [locations, setLocations] = useState<Location[]>([]);
  const [templates, setTemplates] = useState<BranchShiftTemplate[]>([]);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [loadErrors, setLoadErrors] = useState<string[]>([]);

  const [branch, setBranch] = useState('Calle Taft');
  const [startDate, setStartDate] = useState(todayIso());
  const [range, setRange] = useState<ScheduleRange>(7);
  const [modeOverrides, setModeOverrides] = useState<Record<string, DayMode>>({});
  const [preview, setPreview] = useState<SchedulePreview | null>(null);
  const [expandedDays, setExpandedDays] = useState<Record<string, boolean>>({});
  const [savingSchedule, setSavingSchedule] = useState(false);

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
  const [testRosterBusy, setTestRosterBusy] = useState(false);

  const load = async () => {
    const [locsRes, tplsRes, stRes, shRes, holRes, lvRes] = await Promise.allSettled([
      repos.locations.list(),
      repos.templates.list(),
      repos.staff.list(),
      repos.shifts.list(),
      repos.holidays.list(),
      repos.leaves.list()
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

    setLoadErrors(errors);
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

  const branchTemplatesByMode = useMemo(() => {
    const active = templates.filter((t) => t.branch === branch && t.is_active);
    return {
      REGULAR: active.filter((t) => t.day_mode === 'REGULAR'),
      PEAK: active.filter((t) => t.day_mode === 'PEAK'),
      LOW_TRAFFIC: active.filter((t) => t.day_mode === 'LOW_TRAFFIC')
    };
  }, [templates, branch]);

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
    return resolveDayMode({ location: loc, date: startDate, holidays, templates });
  }, [loc, startDate, holidays, templates]);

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
    if (!loc) return;
    const result = autoScheduleEngine.generateRange({
      location: loc,
      startDate,
      numDays: nextRange,
      templates,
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

    const auto = resolveDayMode({ location: loc, date: targetDate, holidays, templates });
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
      templates,
      staffPool: staff,
      existingShifts: [...outsideShifts, ...otherPreviewShifts],
      approvedLeaves: leaves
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

  const savePreview = async () => {
    if (!preview) return;
    setSavingSchedule(true);
    try {
      const targetDates = new Set(preview.days.map((d) => d.date));
      const existingToReplace = shifts.filter(
        (s) => s.branch === preview.branch && targetDates.has(s.date)
      );
      const allNewShifts = preview.days.flatMap((d) => d.shifts);

      let failed = 0;
      let lastError = '';

      for (const oldShift of existingToReplace) {
        const res = await repos.shifts.remove('id', oldShift.id);
        if (!res.success) {
          failed++;
          lastError = res.error ?? 'Delete blocked';
        }
      }
      for (const nextShift of allNewShifts) {
        const res = await repos.shifts.insert(nextShift);
        if (!res.success) {
          failed++;
          lastError = res.error ?? 'Insert blocked';
        }
      }

      if (failed > 0) {
        await Swal.fire({
          icon: 'warning',
          title: 'Saved with warnings',
          text: `${failed} shift operation(s) failed (${lastError}). Verify your role permissions and Supabase SQL policies.`,
          confirmButtonColor: '#1C0F0A'
        });
      } else {
        await Swal.fire({
          icon: 'success',
          title: `Saved ${allNewShifts.length} shifts`,
          text: `${preview.branch} · ${preview.numDays} day(s) updated cleanly.`,
          confirmButtonColor: '#1C0F0A'
        });
      }
      setPreview(null);
      await load();
    } finally {
      setSavingSchedule(false);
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
      created_at: todayIso()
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
          icon: 'warning',
          title: `Added ${inserted} of ${toInsert.length} test staff`,
          text: `Some inserts failed (${lastError}). Only Admin or HR roles can add staff rows in live Supabase.`,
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
              onChange={(e) => setStartDate(e.target.value)}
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
            <button type="button" onClick={openCoverageSolver} className="btn-ghost min-h-[44px]">
              <UserCheck className="h-4 w-4" /> Self-Heal Coverage
            </button>
            <button type="button" onClick={() => generatePreview(range)} className="btn-caramel min-h-[44px]">
              <Sparkles className="h-4 w-4" /> Generate Preview
            </button>
          </div>
        </div>
        <p className="text-xs text-roast/70">
          Automatic pattern for <span className="font-semibold text-espresso">{branch}</span>: {branchPatternSummary}.
          Peak weekdays and holidays are detected automatically — override any single day below if needed.
        </p>

        {/* Compact Removable TEST- Dummy Roster Controls */}
        <div className="pt-3 border-t border-stone-200 flex flex-wrap items-center justify-between gap-2.5 text-xs">
          <p className="text-roast/75 tabular-nums">
            Test roster ({branch}): <strong className="text-espresso">{branchTestStaff.length}</strong> TEST- staff
            {allTestStaff.length > branchTestStaff.length && (
              <span className="text-roast/60"> · {allTestStaff.length} total across branches</span>
            )}
            <span className="text-roast/55"> · No login passwords attached</span>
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

      {/* Branch KPI Cards */}
      {loc && forecast && startAutoMode && (
        <div className="grid gap-4 md:grid-cols-3">
          <div className="coffee-card p-5">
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
          <div className="coffee-card p-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-roast/60">Start Date Auto-Forecast</p>
            <p className="mt-1 font-heading text-xl font-black tabular-nums">{forecast.targetHeadcount} staff target</p>
            <p className="text-xs text-roast/75 mt-1 flex flex-wrap items-center gap-1.5">
              <span className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${MODE_BADGE_STYLES[startAutoMode.dayMode]}`}>
                {MODE_LABELS[startAutoMode.dayMode]}
              </span>
              <span>{startAutoMode.reason}</span>
            </p>
          </div>
          <div className="coffee-card p-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-roast/60">Dynamic Gatekeeper</p>
            <p className="mt-1 text-sm font-semibold text-espresso flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-caramel shrink-0" />
              {gatekeeperService.evaluate(loc, loc.open_time ?? '06:00', loc.close_time ?? '15:00').reason}
            </p>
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
                onClick={savePreview}
                disabled={savingSchedule}
                className="btn-caramel text-xs min-h-[44px]"
              >
                <Save className="h-4 w-4" /> {savingSchedule ? 'Saving...' : 'Save Schedule'}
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
                      className="flex items-center gap-2.5 text-left min-h-[40px] flex-1 min-w-[200px]"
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
                          {day.shifts.map((s) => (
                            <div
                              key={s.id}
                              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-stone-200 bg-white p-3"
                            >
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-espresso truncate">
                                  {cipherService.decryptName(s.barista)}{' '}
                                  <span className="ml-1 inline-block rounded bg-latte px-1.5 py-0.5 text-[10px] font-bold text-roast">
                                    {s.role}
                                  </span>
                                </p>
                                <p className="text-xs font-mono text-roast/70 tabular-nums mt-0.5">
                                  {formatManilaTime(s.start_time)} – {formatManilaTime(s.end_time)}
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
                          ))}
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
        </section>
      )}

      {/* Blueprints & Saved Shift Radar */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="coffee-card p-6 space-y-4">
          <h2 className="font-heading text-lg font-bold flex items-center gap-2">
            <CalendarClock className="h-5 w-5 text-caramel" /> Branch Shift Blueprints
          </h2>
          {MODE_ORDER.every((mode) => branchTemplatesByMode[mode].length === 0) ? (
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
                            <span className="font-heading font-bold text-sm">{t.shift_name}</span>
                            <span className="font-mono text-xs font-semibold text-caramel tabular-nums">
                              {formatManilaTime(t.start_time)} – {formatManilaTime(t.end_time)}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-roast/80">
                            Critical: {Object.entries(t.critical_roles ?? {}).map(([k, v]) => `${v} ${k}`).join(', ') || 'None'}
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
    </div>
  );
};
