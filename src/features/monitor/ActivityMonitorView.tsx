import React, { useEffect, useMemo, useState } from 'react';
import { Camera, Eye, MonitorSmartphone, RefreshCw, Search, Timer, Users } from 'lucide-react';
import Swal from 'sweetalert2';
import { useAuth } from '../../context/AuthContext';
import { ALL_ROLES, canViewDeviceLogins } from '../../config/constants';
import { cipherService, repos } from '../../di/container';
import { PlainName } from '../../core/crypto/PlainName';
import { nowManilaHHMM, todayManilaIso } from '../../core/utils/deviceInfo';
import { formatManilaTime } from '../../core/utils/timeFormat';
import {
  buildShiftInvalidateApprovalRecord,
  parseShiftInvalidatePayload
} from '../../domain/attendance/ShiftLogHelper';
import {
  buildDailyBranchFloorStatus,
  type DailyFloorStatusKey
} from '../../domain/attendance/DailyFloorStatusHelper';
import type {
  ApprovalRecord,
  LeaveRequest,
  Location,
  LoginEvent,
  Shift,
  ShiftLog,
  Staff
} from '../../types/database.types';
import { PunchPhotoAuditModal } from '../../components/PunchPhotoAuditModal';
import { FloorBoardSkeleton } from '../../components/Skeleton';
import { TableAccessBanner, extractLoadErrorMessage } from '../../components/TableAccessBanner';

type MonitorTab = 'floor' | 'punches' | 'logins';
type PunchStatusFilter = 'ALL' | 'ON_DUTY' | 'ON_BREAK' | 'CLOCKED_OUT' | 'FORFEITED';
type FloorStatusFilter = 'ALL' | DailyFloorStatusKey;

const ALL_BRANCH_VIEWER_ROLES = new Set(['Admin', 'HR', 'Finance', 'Head Finance', 'Supervisor']);

function derivePunchStatus(log: ShiftLog): { key: Exclude<PunchStatusFilter, 'ALL'>; label: string; className: string } {
  if (log.is_invalidated) return { key: 'FORFEITED', label: 'Invalid / Excluded', className: 'text-red-700 font-semibold' };
  if (log.time_out) return { key: 'CLOCKED_OUT', label: 'Clocked Out', className: 'text-roast/75 font-medium' };
  if (log.break_start && !log.break_end) return { key: 'ON_BREAK', label: 'On Break', className: 'text-amber-800 font-semibold' };
  return { key: 'ON_DUTY', label: 'On Duty', className: 'text-emerald-700 font-semibold' };
}

function floorStatusClassName(status: DailyFloorStatusKey): string {
  switch (status) {
    case 'ON_TIME':
    case 'BREAK_IN':
      return 'text-emerald-700 font-semibold';
    case 'LATE':
    case 'ON_BREAK':
      return 'text-amber-800 font-semibold';
    case 'NO_SHOW':
      return 'text-red-700 font-bold';
    case 'ON_LEAVE':
      return 'text-indigo-700 font-semibold';
    case 'TIMED_OUT':
    case 'UPCOMING':
    case 'REST_DAY':
      return 'text-roast/75 font-medium';
  }
}

export const ActivityMonitorView: React.FC<{ onOpenApprovals?: () => void }> = ({ onOpenApprovals }) => {
  const { user, deviceId } = useAuth();
  const isAdmin = canViewDeviceLogins(user?.role);
  const canHrInvalidate = Boolean(user && (user.role === 'HR' || user.role === 'Admin'));
  const [activeTab, setActiveTab] = useState<MonitorTab>('floor');
  const [locations, setLocations] = useState<Location[]>([]);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [loginEvents, setLoginEvents] = useState<LoginEvent[]>([]);
  const [shiftLogs, setShiftLogs] = useState<ShiftLog[]>([]);
  const [approvals, setApprovals] = useState<ApprovalRecord[]>([]);
  const [auditLog, setAuditLog] = useState<ShiftLog | null>(null);
  const [submittingInvalidation, setSubmittingInvalidation] = useState(false);
  const [loading, setLoading] = useState(true);
  const [initialLoaded, setInitialLoaded] = useState(false);
  const [loadErrors, setLoadErrors] = useState<string[]>([]);
  const [nowClock, setNowClock] = useState(() => ({
    today: todayManilaIso(),
    hhmm: nowManilaHHMM()
  }));

  // Filters
  const canViewAllBranches = Boolean(user && ALL_BRANCH_VIEWER_ROLES.has(user.role));
  const [branchFilter, setBranchFilter] = useState<string>('ALL');
  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [eventTypeFilter, setEventTypeFilter] = useState<'ALL' | 'LOGIN' | 'LOGOUT'>('ALL');
  const [punchStatusFilter, setPunchStatusFilter] = useState<PunchStatusFilter>('ALL');
  const [floorStatusFilter, setFloorStatusFilter] = useState<FloorStatusFilter>('ALL');
  const [floorDate, setFloorDate] = useState<string>(() => todayManilaIso());
  const [dateFilter, setDateFilter] = useState<string>('');
  const [search, setSearch] = useState('');

  const load = async () => {
    setLoading(true);
    const [locRes, stRes, sftRes, lvRes, lgnRes, shRes, aprRes] = await Promise.allSettled([
      repos.locations.list(),
      repos.staff.list(),
      repos.shifts.list(),
      repos.leaves.list(),
      isAdmin ? repos.loginEvents.list() : Promise.resolve([] as LoginEvent[]),
      repos.shiftLogs.list(),
      canHrInvalidate ? repos.approvals.list() : Promise.resolve([] as ApprovalRecord[])
    ]);
    const errors: string[] = [];
    if (locRes.status === 'fulfilled') setLocations(locRes.value);
    else errors.push(extractLoadErrorMessage('locations', locRes.reason));

    if (stRes.status === 'fulfilled') setStaff(stRes.value);
    else errors.push(extractLoadErrorMessage('staff', stRes.reason));

    if (sftRes.status === 'fulfilled') setShifts(sftRes.value);
    else errors.push(extractLoadErrorMessage('shifts', sftRes.reason));

    if (lvRes.status === 'fulfilled') setLeaves(lvRes.value);
    else errors.push(extractLoadErrorMessage('leaves', lvRes.reason));

    if (isAdmin) {
      if (lgnRes.status === 'fulfilled') {
        const sorted = [...lgnRes.value].sort((a, b) =>
          (b.created_at ?? b.event_date).localeCompare(a.created_at ?? a.event_date)
        );
        setLoginEvents(sorted);
      } else {
        errors.push(extractLoadErrorMessage('login_events', lgnRes.reason));
      }
    } else {
      setLoginEvents([]);
    }

    if (shRes.status === 'fulfilled') {
      const sorted = [...shRes.value].sort((a, b) =>
        b.date.localeCompare(a.date) || (b.time_in ?? '').localeCompare(a.time_in ?? '')
      );
      setShiftLogs(sorted);
    } else {
      errors.push(extractLoadErrorMessage('shift_logs', shRes.reason));
    }

    if (aprRes.status === 'fulfilled') {
      setApprovals(aprRes.value);
    }

    setNowClock({ today: todayManilaIso(), hhmm: nowManilaHHMM() });
    setLoadErrors(errors);
    setLoading(false);
    setInitialLoaded(true);
  };

  useEffect(() => {
    load();
  }, [isAdmin, canHrInvalidate]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowClock({ today: todayManilaIso(), hhmm: nowManilaHHMM() });
    }, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!isAdmin && activeTab === 'logins') {
      setActiveTab('floor');
    }
  }, [isAdmin, activeTab]);

  useEffect(() => {
    if (user && !canViewAllBranches) {
      setBranchFilter(user.branch);
    }
  }, [user, canViewAllBranches]);

  const scopedLogins = useMemo(() => {
    if (!user || !isAdmin) return [];
    return loginEvents;
  }, [loginEvents, user, isAdmin]);

  const scopedPunches = useMemo(() => {
    if (!user) return [];
    if (canViewAllBranches) return shiftLogs;
    return shiftLogs.filter(
      (s) => s.branch === user.branch || s.punched_in_branch === user.branch || s.emp_id === user.emp_id
    );
  }, [shiftLogs, user, canViewAllBranches]);

  const myLatestLogin = useMemo(() => {
    if (!user || !isAdmin) return null;
    return scopedLogins.find((e) => e.emp_id === user.emp_id && e.event_type === 'LOGIN') ?? null;
  }, [scopedLogins, user, isAdmin]);

  const today = nowClock.today;
  const effectiveBranchFilter = canViewAllBranches ? branchFilter : (user?.branch ?? branchFilter);

  const floorBoard = useMemo(
    () =>
      buildDailyBranchFloorStatus({
        date: floorDate || today,
        nowHHMM: nowClock.hhmm,
        todayIso: today,
        staff,
        shifts,
        shiftLogs,
        leaves,
        branchFilter: effectiveBranchFilter
      }),
    [floorDate, today, nowClock.hhmm, staff, shifts, shiftLogs, leaves, effectiveBranchFilter]
  );

  const filteredFloorRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return floorBoard.rows.filter((row) => {
      if (floorStatusFilter !== 'ALL' && row.status !== floorStatusFilter) return false;
      if (q) {
        const plainName = cipherService.decryptName(row.employee_name).toLowerCase();
        const hay = `${row.emp_id} ${plainName} ${row.role} ${row.active_branch} ${row.home_branch} ${row.status_label}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [floorBoard.rows, floorStatusFilter, search]);

  const branchPresenceToday = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const e of scopedLogins) {
      if (e.event_date !== today || e.event_type !== 'LOGIN') continue;
      if (!map.has(e.branch)) map.set(e.branch, new Set());
      map.get(e.branch)!.add(e.emp_id);
    }
    return Array.from(map.entries())
      .map(([branch, ids]) => ({ branch, count: ids.size }))
      .sort((a, b) => b.count - a.count || a.branch.localeCompare(b.branch));
  }, [scopedLogins, today]);

  const filteredLogins = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedLogins.filter((e) => {
      if (branchFilter !== 'ALL' && e.branch !== branchFilter) return false;
      if (roleFilter !== 'ALL' && e.role !== roleFilter) return false;
      if (eventTypeFilter !== 'ALL' && e.event_type !== eventTypeFilter) return false;
      if (dateFilter && e.event_date !== dateFilter) return false;
      if (q) {
        const hay = `${e.emp_id} ${e.role} ${e.branch} ${e.device_label} ${e.device_id}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedLogins, branchFilter, roleFilter, eventTypeFilter, dateFilter, search]);

  const filteredPunches = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedPunches.filter((s) => {
      const worked = s.punched_in_branch ?? s.branch;
      if (branchFilter !== 'ALL' && worked !== branchFilter && s.branch !== branchFilter) return false;
      if (dateFilter && s.date !== dateFilter) return false;
      if (punchStatusFilter !== 'ALL' && derivePunchStatus(s).key !== punchStatusFilter) return false;
      if (q) {
        const hay = `${s.emp_id} ${s.branch} ${worked} ${s.hr_note ?? ''} ${s.gps_data ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedPunches, branchFilter, dateFilter, punchStatusFilter, search]);

  const punchCounts = useMemo(() => {
    const todayRows = scopedPunches.filter((s) => s.date === (dateFilter || today));
    return {
      onDuty: todayRows.filter((s) => derivePunchStatus(s).key === 'ON_DUTY').length,
      onBreak: todayRows.filter((s) => derivePunchStatus(s).key === 'ON_BREAK').length,
      clockedOut: todayRows.filter((s) => derivePunchStatus(s).key === 'CLOCKED_OUT').length,
      forfeited: todayRows.filter((s) => derivePunchStatus(s).key === 'FORFEITED').length
    };
  }, [scopedPunches, dateFilter, today]);

  const branchOptions = useMemo(() => {
    if (!canViewAllBranches && user) return [user.branch];
    const names = new Set<string>([
      ...locations.map((l) => l.name),
      ...staff.map((s) => s.branch),
      ...scopedLogins.map((e) => e.branch),
      ...scopedPunches.map((s) => s.punched_in_branch ?? s.branch)
    ]);
    return Array.from(names).filter(Boolean).sort();
  }, [canViewAllBranches, user, locations, staff, scopedLogins, scopedPunches]);

  const pendingInvalidationByLogId = useMemo(() => {
    const map = new Map<string, ApprovalRecord>();
    for (const apr of approvals) {
      if (apr.action_type !== 'SHIFT_INVALIDATE' || apr.status !== 'Pending') continue;
      const parsed = parseShiftInvalidatePayload(apr.payload);
      if (parsed?.shift_log_id) {
        map.set(parsed.shift_log_id, apr);
      }
    }
    return map;
  }, [approvals]);

  const handleSubmitInvalidation = async (log: ShiftLog, reason: string) => {
    if (!user || !canHrInvalidate) return;
    setSubmittingInvalidation(true);
    try {
      const employeeDisplayName = cipherService.decryptName(log.employee_name);
      const record = buildShiftInvalidateApprovalRecord({
        log,
        employeeDisplayName,
        reason,
        submitterEmpId: user.emp_id,
        submitterName: user.displayName
      });
      const res = await repos.approvals.insert(record);
      if (!res.success) {
        await Swal.fire({
          icon: 'error',
          title: 'Could Not Submit Invalidation',
          text: `${res.error ?? 'Permission denied.'} Verify your HR role and run the latest Supabase SQL update.`,
          confirmButtonColor: '#1C0F0A'
        });
        return;
      }

      setAuditLog(null);
      await load();

      const next = await Swal.fire({
        icon: 'success',
        title: 'Invalidation Queued (1/2 HR)',
        text: `${employeeDisplayName} (${log.date}) has been queued for HR approval. Once 1 other HR approver co-signs in Approvals → HR, the day will be marked invalid and excluded from payroll.`,
        showCancelButton: Boolean(onOpenApprovals),
        confirmButtonText: onOpenApprovals ? 'Open HR Approvals' : 'Done',
        cancelButtonText: 'Stay Here',
        confirmButtonColor: '#1C0F0A'
      });
      if (next.isConfirmed && onOpenApprovals) {
        onOpenApprovals();
      }
    } finally {
      setSubmittingInvalidation(false);
    }
  };

  const missingLoginTable = isAdmin && loadErrors.some((e) => /login_events/i.test(e));
  const currentTab: MonitorTab = !isAdmin && activeTab === 'logins' ? 'floor' : activeTab;

  if (!initialLoaded && loading) {
    return <FloorBoardSkeleton />;
  }

  return (
    <div className="space-y-6">
      <TableAccessBanner errors={loadErrors} onRetry={load} />

      {/* Header Summary Strip */}
      {isAdmin ? (
        <section className="coffee-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-roast/65">Live Branch Attendance &amp; Admin Audit</p>
            {myLatestLogin ? (
              <p className="mt-1 text-sm text-espresso tabular-nums">
                <span className="font-semibold">{myLatestLogin.emp_id}</span>
                <span className="mx-2 text-stone-300" aria-hidden="true">·</span>
                <span>{myLatestLogin.role}</span>
                <span className="mx-2 text-stone-300" aria-hidden="true">·</span>
                <span>{myLatestLogin.branch}</span>
                <span className="mx-2 text-stone-300" aria-hidden="true">·</span>
                <span>{myLatestLogin.device_label}</span>
                <span className="mx-2 text-stone-300" aria-hidden="true">·</span>
                <span>{myLatestLogin.event_date} at {formatManilaTime(myLatestLogin.created_at)}</span>
              </p>
            ) : (
              <p className="mt-1 text-sm text-roast/70">
                {missingLoginTable
                  ? 'Run the Supabase SQL update to create the login_events table and start recording logins.'
                  : `Monitoring live attendance across all branches · Current Manila time: ${formatManilaTime(nowClock.hhmm)} (${deviceId}).`}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={load}
            className="btn-ghost min-h-[44px] px-4 text-xs whitespace-nowrap shrink-0"
          >
            <RefreshCw className="h-4 w-4" /> Refresh
          </button>
        </section>
      ) : (
        <section className="coffee-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-roast/65">Live Branch Attendance &amp; Floor Status</p>
            <p className="mt-1 text-sm text-espresso tabular-nums">
              Tracking Logged In, Late (&gt;15m), No-Show (&gt;30m blocked), Breaks, VL/SL Leaves, and Rest Days for{' '}
              <span className="font-semibold">{canViewAllBranches ? 'All Branches' : user?.branch}</span> · Manila {formatManilaTime(nowClock.hhmm)}.
            </p>
          </div>
          <button
            type="button"
            onClick={load}
            className="btn-ghost min-h-[44px] px-4 text-xs whitespace-nowrap shrink-0"
          >
            <RefreshCw className="h-4 w-4" /> Refresh
          </button>
        </section>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap rounded-xl border border-stone-200 bg-latte/60 p-1 gap-1" role="tablist" aria-label="Activity Monitor Views">
          <button
            type="button"
            role="tab"
            aria-selected={currentTab === 'floor'}
            onClick={() => setActiveTab('floor')}
            className={`inline-flex items-center gap-2 min-h-[40px] px-4 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
              currentTab === 'floor' ? 'bg-espresso text-canvasLight shadow-sm' : 'text-roast hover:bg-white/70'
            }`}
          >
            <Users className="h-4 w-4" /> Live Floor Status
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={currentTab === 'punches'}
            onClick={() => setActiveTab('punches')}
            className={`inline-flex items-center gap-2 min-h-[40px] px-4 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
              currentTab === 'punches' ? 'bg-espresso text-canvasLight shadow-sm' : 'text-roast hover:bg-white/70'
            }`}
          >
            <Timer className="h-4 w-4" /> Shift Punches &amp; Audit
          </button>
          {isAdmin && (
            <button
              type="button"
              role="tab"
              aria-selected={currentTab === 'logins'}
              onClick={() => setActiveTab('logins')}
              className={`inline-flex items-center gap-2 min-h-[40px] px-4 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                currentTab === 'logins' ? 'bg-espresso text-canvasLight shadow-sm' : 'text-roast hover:bg-white/70'
              }`}
            >
              <MonitorSmartphone className="h-4 w-4" /> App Logins &amp; Devices
            </button>
          )}
        </div>

        <p className="text-xs text-roast/65">
          Scope: <span className="font-semibold text-espresso">{canViewAllBranches ? (branchFilter === 'ALL' ? 'All Branches' : branchFilter) : user?.branch}</span>
        </p>
      </div>

      {/* Filters Toolbar */}
      <section className="coffee-card p-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5 items-center">
        <label className="relative flex items-center lg:col-span-2">
          <Search className="pointer-events-none absolute left-3 h-4 w-4 text-roast/50" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              currentTab === 'floor'
                ? 'Search employee name, ID, role, status...'
                : currentTab === 'logins'
                  ? 'Search ID, role, branch, device...'
                  : 'Search ID, branch, note, GPS...'
            }
            className="input-field pl-9 min-h-[44px]"
          />
        </label>

        <select
          aria-label="Filter by branch"
          value={effectiveBranchFilter}
          disabled={!canViewAllBranches}
          onChange={(e) => setBranchFilter(e.target.value)}
          className="input-field min-h-[44px]"
        >
          {canViewAllBranches && <option value="ALL">All Branches</option>}
          {branchOptions.map((b) => <option key={b} value={b}>{b}</option>)}
        </select>

        {currentTab === 'floor' ? (
          <select
            aria-label="Filter by floor status"
            value={floorStatusFilter}
            onChange={(e) => setFloorStatusFilter(e.target.value as FloorStatusFilter)}
            className="input-field min-h-[44px]"
          >
            <option value="ALL">All Floor Statuses</option>
            <option value="ON_TIME">Logged In (On Time)</option>
            <option value="LATE">Late (16–30m)</option>
            <option value="ON_BREAK">On Break</option>
            <option value="BREAK_IN">Break In (Back on Floor)</option>
            <option value="TIMED_OUT">Timed Out</option>
            <option value="UPCOMING">Scheduled / Not In Yet</option>
            <option value="NO_SHOW">No-Show (&gt;30m Blocked)</option>
            <option value="ON_LEAVE">On Leave (VL / SL)</option>
            <option value="REST_DAY">Rest Day</option>
          </select>
        ) : currentTab === 'logins' ? (
          <select
            aria-label="Filter by role"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="input-field min-h-[44px]"
          >
            <option value="ALL">All Roles</option>
            {ALL_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        ) : (
          <select
            aria-label="Filter by punch status"
            value={punchStatusFilter}
            onChange={(e) => setPunchStatusFilter(e.target.value as PunchStatusFilter)}
            className="input-field min-h-[44px]"
          >
            <option value="ALL">All Punch Statuses</option>
            <option value="ON_DUTY">On Duty</option>
            <option value="ON_BREAK">On Break</option>
            <option value="CLOCKED_OUT">Clocked Out</option>
            <option value="FORFEITED">Invalid / Excluded</option>
          </select>
        )}

        {currentTab === 'floor' ? (
          <div className="flex gap-2">
            <input
              aria-label="Floor status date"
              type="date"
              value={floorDate}
              onChange={(e) => setFloorDate(e.target.value || today)}
              className="input-field min-h-[44px] tabular-nums"
            />
            {floorDate !== today && (
              <button
                type="button"
                onClick={() => setFloorDate(today)}
                className="btn-ghost min-h-[44px] px-3 text-xs whitespace-nowrap shrink-0"
              >
                Today
              </button>
            )}
          </div>
        ) : (
          <div className="flex gap-2">
            <input
              aria-label="Filter by date"
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="input-field min-h-[44px]"
            />
            {dateFilter && (
              <button
                type="button"
                onClick={() => setDateFilter('')}
                className="btn-ghost min-h-[44px] px-3 text-xs whitespace-nowrap shrink-0"
              >
                All
              </button>
            )}
          </div>
        )}
      </section>

      {currentTab === 'floor' ? (
        <div className="space-y-4">
          {/* Live Floor KPI Summary Strip (click any card to quick-filter) */}
          <section className="grid gap-3 grid-cols-1 min-[360px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-6">
            <button
              type="button"
              onClick={() => setFloorStatusFilter((prev) => (prev === 'ON_TIME' ? 'ALL' : 'ON_TIME'))}
              className={`coffee-card p-4 text-left transition-colors ${floorStatusFilter === 'ON_TIME' ? 'ring-2 ring-emerald-600' : ''}`}
            >
              <p className="text-xs font-semibold text-roast/65">Logged In / Back</p>
              <p className="mt-1 font-heading text-2xl font-black text-emerald-700 tabular-nums">
                {floorBoard.summary.onTime + floorBoard.summary.breakIn}
              </p>
              <p className="text-[11px] text-roast/55 tabular-nums">
                {floorBoard.summary.breakIn} Break In · {floorBoard.summary.scheduled} sched
              </p>
            </button>

            <button
              type="button"
              onClick={() => setFloorStatusFilter((prev) => (prev === 'LATE' ? 'ALL' : 'LATE'))}
              className={`coffee-card p-4 text-left transition-colors ${floorStatusFilter === 'LATE' ? 'ring-2 ring-amber-600' : ''}`}
            >
              <p className="text-xs font-semibold text-roast/65">Late (16–30m)</p>
              <p className="mt-1 font-heading text-2xl font-black text-amber-800 tabular-nums">
                {floorBoard.summary.late}
              </p>
              <p className="text-[11px] text-roast/55">15m grace rule</p>
            </button>

            <button
              type="button"
              onClick={() => setFloorStatusFilter((prev) => (prev === 'ON_BREAK' ? 'ALL' : 'ON_BREAK'))}
              className={`coffee-card p-4 text-left transition-colors ${floorStatusFilter === 'ON_BREAK' ? 'ring-2 ring-amber-600' : ''}`}
            >
              <p className="text-xs font-semibold text-roast/65">On Break</p>
              <p className="mt-1 font-heading text-2xl font-black text-amber-700 tabular-nums">
                {floorBoard.summary.onBreak}
              </p>
              <p className="text-[11px] text-roast/55 tabular-nums">{floorBoard.summary.timedOut} Timed Out</p>
            </button>

            <button
              type="button"
              onClick={() => setFloorStatusFilter((prev) => (prev === 'NO_SHOW' ? 'ALL' : 'NO_SHOW'))}
              className={`coffee-card p-4 text-left transition-colors ${floorStatusFilter === 'NO_SHOW' ? 'ring-2 ring-red-600' : ''}`}
            >
              <p className="text-xs font-semibold text-roast/65">No-Show (&gt;30m)</p>
              <p className="mt-1 font-heading text-2xl font-black text-red-700 tabular-nums">
                {floorBoard.summary.noShow}
              </p>
              <p className="text-[11px] text-roast/55">Login blocked</p>
            </button>

            <button
              type="button"
              onClick={() => setFloorStatusFilter((prev) => (prev === 'ON_LEAVE' ? 'ALL' : 'ON_LEAVE'))}
              className={`coffee-card p-4 text-left transition-colors ${floorStatusFilter === 'ON_LEAVE' ? 'ring-2 ring-indigo-600' : ''}`}
            >
              <p className="text-xs font-semibold text-roast/65">On Leave</p>
              <p className="mt-1 font-heading text-2xl font-black text-indigo-700 tabular-nums">
                {floorBoard.summary.onLeave}
              </p>
              <p className="text-[11px] text-roast/55 tabular-nums">
                VL {floorBoard.summary.onLeaveVl} · SL {floorBoard.summary.onLeaveSl}
              </p>
            </button>

            <button
              type="button"
              onClick={() => setFloorStatusFilter((prev) => (prev === 'REST_DAY' ? 'ALL' : 'REST_DAY'))}
              className={`coffee-card p-4 text-left transition-colors ${floorStatusFilter === 'REST_DAY' ? 'ring-2 ring-espresso' : ''}`}
            >
              <p className="text-xs font-semibold text-roast/65">Rest Day / Off</p>
              <p className="mt-1 font-heading text-2xl font-black text-espresso tabular-nums">
                {floorBoard.summary.restDay}
              </p>
              <p className="text-[11px] text-roast/55 tabular-nums">{floorBoard.summary.upcoming} Upcoming</p>
            </button>
          </section>

          {/* Per-Branch Live Floor Roster Table */}
          <section className="coffee-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 px-4 py-3 text-xs text-roast/70">
              <span className="font-semibold text-espresso tabular-nums">
                Floor Roster · {floorDate} ({filteredFloorRows.length} of {floorBoard.summary.total} staff)
              </span>
              {floorStatusFilter !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => setFloorStatusFilter('ALL')}
                  className="font-semibold text-caramel hover:underline"
                >
                  Clear status filter
                </button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-stone-200 bg-latte/35 text-xs font-semibold text-roast/70">
                  <tr>
                    <th className="py-3 px-4 whitespace-nowrap">Employee</th>
                    <th className="py-3 px-4 whitespace-nowrap">Role &amp; Site</th>
                    <th className="py-3 px-4 whitespace-nowrap">Scheduled Shift</th>
                    <th className="py-3 px-4 whitespace-nowrap">Time In</th>
                    <th className="py-3 px-4 whitespace-nowrap">Break</th>
                    <th className="py-3 px-4 whitespace-nowrap">Time Out</th>
                    <th className="py-3 px-4 whitespace-nowrap">Live Status</th>
                    <th className="py-3 px-4 whitespace-nowrap text-right">Audit</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    Array.from({ length: 5 }).map((_, i) => (
                      <tr key={i} className="border-b border-stone-100">
                        <td colSpan={8} className="py-3 px-4">
                          <div className="h-5 rounded bg-latte/60 animate-pulse" />
                        </td>
                      </tr>
                    ))
                  ) : filteredFloorRows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-10 px-4 text-center text-sm text-roast/65">
                        No employees match the selected branch, date, and status filter.
                      </td>
                    </tr>
                  ) : (
                    filteredFloorRows.map((row) => {
                      const crossBranch = row.active_branch !== row.home_branch;
                      const log = row.shift_log;
                      const photoCount = log ? (log.time_in_photo ? 1 : 0) + (log.time_out_photo ? 1 : 0) : 0;
                      const breakLabel = row.break_start
                        ? `${formatManilaTime(row.break_start)} – ${row.break_end ? formatManilaTime(row.break_end) : 'Active'}`
                        : '—';
                      return (
                        <tr key={row.emp_id} className="border-b border-stone-100 last:border-none hover:bg-latte/20">
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span className="font-semibold text-espresso"><PlainName value={row.employee_name} /></span>
                            <span className="ml-2 font-mono text-xs text-roast/60 tabular-nums">{row.emp_id}</span>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap text-xs text-roast/85">
                            <span className="font-medium text-espresso">{row.role}</span>
                            <span className="mx-1.5 text-stone-300" aria-hidden="true">·</span>
                            <span>{row.active_branch}</span>
                            {crossBranch && (
                              <span className="ml-1.5 text-caramel font-medium">(home: {row.home_branch})</span>
                            )}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap text-xs tabular-nums text-roast/80">
                            {row.scheduled_start && row.scheduled_end
                              ? `${formatManilaTime(row.scheduled_start)} – ${formatManilaTime(row.scheduled_end)}`
                              : row.status === 'ON_LEAVE'
                                ? 'Excused (Approved Leave)'
                                : 'Off Schedule'}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap text-xs tabular-nums">{formatManilaTime(row.time_in)}</td>
                          <td className="py-3 px-4 whitespace-nowrap text-xs tabular-nums">{breakLabel}</td>
                          <td className="py-3 px-4 whitespace-nowrap text-xs tabular-nums">{formatManilaTime(row.time_out)}</td>
                          <td className={`py-3 px-4 whitespace-nowrap text-xs ${floorStatusClassName(row.status)}`}>
                            {row.status_label}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap text-right">
                            {log ? (
                              <button
                                type="button"
                                onClick={() => setAuditLog(log)}
                                className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-2.5 min-h-[34px] text-xs font-semibold text-espresso hover:border-caramel hover:text-caramel transition-colors whitespace-nowrap"
                              >
                                {photoCount > 0 ? <Camera className="h-3.5 w-3.5 text-caramel" /> : <Eye className="h-3.5 w-3.5 text-roast/60" />}
                                {photoCount > 0 ? `Photos (${photoCount})` : 'Audit'}
                              </button>
                            ) : (
                              <span className="text-xs text-roast/35">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      ) : currentTab === 'logins' ? (
        <div className="space-y-4">
          {/* Today's Branch Login Coverage Strip */}
          {branchPresenceToday.length > 0 && (
            <section className="coffee-card p-5">
              <p className="text-xs font-semibold text-roast/65 mb-2">
                Unique Users Logged In Today ({today})
              </p>
              <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm tabular-nums">
                {branchPresenceToday.map((item) => (
                  <button
                    key={item.branch}
                    type="button"
                    onClick={() => setBranchFilter((prev) => (prev === item.branch ? 'ALL' : item.branch))}
                    className={`text-left transition-colors ${
                      branchFilter === item.branch ? 'text-caramel font-bold underline underline-offset-4' : 'text-espresso hover:text-caramel'
                    }`}
                  >
                    {item.branch}: <span className="font-bold">{item.count}</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Event Type Sub-filter */}
          <div className="flex items-center justify-between gap-3">
            <div className="inline-flex rounded-lg border border-stone-200 bg-white p-0.5 text-xs">
              {(['ALL', 'LOGIN', 'LOGOUT'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setEventTypeFilter(t)}
                  className={`min-h-[36px] px-3 rounded-md font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    eventTypeFilter === t ? 'bg-espresso text-canvasLight' : 'text-roast hover:bg-latte/50'
                  }`}
                >
                  {t === 'ALL' ? 'All Events' : t === 'LOGIN' ? 'Logged In' : 'Logged Out'}
                </button>
              ))}
            </div>
            <p className="text-xs text-roast/65 tabular-nums">{filteredLogins.length} event(s)</p>
          </div>

          {/* Login & Device Events Table */}
          <section className="coffee-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-stone-200 bg-latte/35 text-xs font-semibold text-roast/70">
                  <tr>
                    <th className="py-3 px-4 whitespace-nowrap">Manila Time</th>
                    <th className="py-3 px-4 whitespace-nowrap">Employee</th>
                    <th className="py-3 px-4 whitespace-nowrap">Role</th>
                    <th className="py-3 px-4 whitespace-nowrap">Branch</th>
                    <th className="py-3 px-4 whitespace-nowrap">Event</th>
                    <th className="py-3 px-4 whitespace-nowrap">Device &amp; Browser</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    Array.from({ length: 4 }).map((_, i) => (
                      <tr key={i} className="border-b border-stone-100">
                        <td colSpan={6} className="py-3 px-4">
                          <div className="h-5 rounded bg-latte/60 animate-pulse" />
                        </td>
                      </tr>
                    ))
                  ) : filteredLogins.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 px-4 text-center text-sm text-roast/65">
                        No app login events match these filters yet.
                      </td>
                    </tr>
                  ) : (
                    filteredLogins.map((evt) => (
                      <tr key={evt.id} className="border-b border-stone-100 last:border-none hover:bg-latte/20">
                        <td className="py-3 px-4 tabular-nums whitespace-nowrap text-xs text-espresso">
                          {evt.event_date} · {formatManilaTime(evt.created_at)}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span className="font-semibold text-espresso"><PlainName value={evt.employee_name} /></span>
                          <span className="ml-2 font-mono text-xs text-roast/60 tabular-nums">{evt.emp_id}</span>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap text-roast/80">{evt.role}</td>
                        <td className="py-3 px-4 whitespace-nowrap text-roast/80">{evt.branch}</td>
                        <td className={`py-3 px-4 whitespace-nowrap text-xs font-semibold ${evt.event_type === 'LOGIN' ? 'text-emerald-700' : 'text-roast/70'}`}>
                          {evt.event_type === 'LOGIN' ? 'Logged In' : 'Logged Out'}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap text-xs text-roast/80 tabular-nums">
                          {evt.device_label}
                          <span className="mx-1.5 text-stone-300" aria-hidden="true">·</span>
                          <span className="font-mono text-roast/60">{evt.device_id}</span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Punch Status Counts */}
          <section className="grid gap-3 grid-cols-1 min-[360px]:grid-cols-2 lg:grid-cols-4">
            <div className="coffee-card p-4">
              <p className="text-xs font-semibold text-roast/65">On Duty</p>
              <p className="mt-1 font-heading text-2xl font-black text-emerald-700 tabular-nums">{punchCounts.onDuty}</p>
            </div>
            <div className="coffee-card p-4">
              <p className="text-xs font-semibold text-roast/65">On Break</p>
              <p className="mt-1 font-heading text-2xl font-black text-amber-800 tabular-nums">{punchCounts.onBreak}</p>
            </div>
            <div className="coffee-card p-4">
              <p className="text-xs font-semibold text-roast/65">Clocked Out</p>
              <p className="mt-1 font-heading text-2xl font-black text-espresso tabular-nums">{punchCounts.clockedOut}</p>
            </div>
            <div className="coffee-card p-4">
              <p className="text-xs font-semibold text-roast/65">Invalid / Excluded</p>
              <p className="mt-1 font-heading text-2xl font-black text-red-700 tabular-nums">{punchCounts.forfeited}</p>
            </div>
          </section>

          {/* Shift Punches & Breaks Table */}
          <section className="coffee-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-stone-200 bg-latte/35 text-xs font-semibold text-roast/70">
                  <tr>
                    <th className="py-3 px-4 whitespace-nowrap">Date</th>
                    <th className="py-3 px-4 whitespace-nowrap">Employee</th>
                    <th className="py-3 px-4 whitespace-nowrap">Worked Branch</th>
                    <th className="py-3 px-4 whitespace-nowrap">Time In</th>
                    <th className="py-3 px-4 whitespace-nowrap">Break</th>
                    <th className="py-3 px-4 whitespace-nowrap">Time Out</th>
                    <th className="py-3 px-4 whitespace-nowrap">GPS / Source</th>
                    <th className="py-3 px-4 whitespace-nowrap">Status</th>
                    <th className="py-3 px-4 whitespace-nowrap text-right">Audit / Photos</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    Array.from({ length: 4 }).map((_, i) => (
                      <tr key={i} className="border-b border-stone-100">
                        <td colSpan={9} className="py-3 px-4">
                          <div className="h-5 rounded bg-latte/60 animate-pulse" />
                        </td>
                      </tr>
                    ))
                  ) : filteredPunches.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-10 px-4 text-center text-sm text-roast/65">
                        No shift punch or break records match these filters.
                      </td>
                    </tr>
                  ) : (
                    filteredPunches.map((s) => {
                      const worked = s.punched_in_branch ?? s.branch;
                      const crossBranch = worked !== s.branch;
                      const status = derivePunchStatus(s);
                      const pendingInv = pendingInvalidationByLogId.get(s.id) ?? null;
                      const photoCount = (s.time_in_photo ? 1 : 0) + (s.time_out_photo ? 1 : 0);
                      const breakLabel = s.break_start
                        ? `${formatManilaTime(s.break_start)} – ${s.break_end ? formatManilaTime(s.break_end) : 'Active'}`
                        : '—';
                      return (
                        <tr key={s.id} className="border-b border-stone-100 last:border-none hover:bg-latte/20">
                          <td className="py-3 px-4 tabular-nums whitespace-nowrap text-xs">{s.date}</td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span className="font-semibold text-espresso"><PlainName value={s.employee_name} /></span>
                            <span className="ml-2 font-mono text-xs text-roast/60 tabular-nums">{s.emp_id}</span>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap text-xs text-roast/85">
                            {worked}
                            {crossBranch && (
                              <span className="ml-1.5 text-caramel font-medium">(home: {s.branch})</span>
                            )}
                          </td>
                          <td className="py-3 px-4 tabular-nums whitespace-nowrap text-xs">{formatManilaTime(s.time_in)}</td>
                          <td className="py-3 px-4 tabular-nums whitespace-nowrap text-xs">{breakLabel}</td>
                          <td className="py-3 px-4 tabular-nums whitespace-nowrap text-xs">{formatManilaTime(s.time_out)}</td>
                          <td className="py-3 px-4 whitespace-nowrap text-xs text-roast/70 tabular-nums">{s.gps_data ?? '—'}</td>
                          <td className={`py-3 px-4 whitespace-nowrap text-xs ${status.className}`}>
                            {status.label}
                            {pendingInv && !s.is_invalidated && (
                              <span className="ml-1.5 font-semibold text-amber-800 tabular-nums">
                                · Pending HR Invalid ({pendingInv.approved_by.length}/2)
                              </span>
                            )}
                            {s.hr_note && s.hr_note !== 'Valid' && (
                              <span className="ml-1.5 font-normal text-roast/60">· {s.hr_note}</span>
                            )}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap text-right">
                            <button
                              type="button"
                              onClick={() => setAuditLog(s)}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 min-h-[36px] text-xs font-semibold text-espresso hover:border-caramel hover:text-caramel transition-colors whitespace-nowrap"
                            >
                              {photoCount > 0 ? <Camera className="h-3.5 w-3.5 text-caramel" /> : <Eye className="h-3.5 w-3.5 text-roast/60" />}
                              {photoCount > 0 ? `Photos (${photoCount})` : canHrInvalidate ? 'Audit' : 'Details'}
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      <PunchPhotoAuditModal
        log={auditLog}
        canTagInvalid={canHrInvalidate}
        pendingInvalidation={auditLog ? (pendingInvalidationByLogId.get(auditLog.id) ?? null) : null}
        submittingInvalidation={submittingInvalidation}
        onSubmitInvalidation={handleSubmitInvalidation}
        onOpenApprovals={onOpenApprovals}
        onClose={() => setAuditLog(null)}
      />
    </div>
  );
};
