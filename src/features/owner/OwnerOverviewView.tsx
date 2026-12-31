import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Banknote,
  Building2,
  CalendarOff,
  Clock,
  CreditCard,
  Crown,
  Images,
  KeyRound,
  LogIn,
  RefreshCw,
  Search,
  ShieldCheck,
  UserCheck,
  X
} from 'lucide-react';
import Swal from 'sweetalert2';
import { useAuth } from '../../context/AuthContext';
import { cipherService, repos } from '../../di/container';
import { todayManilaIso } from '../../core/utils/deviceInfo';
import {
  computeOwnerSiteSnapshots,
  evaluateStatutoryCompliance,
  formatCompanyIdName,
  getStaffLiveStatus,
  isLeaveActiveOnDate,
  isValidOwnerPin,
  type OwnerLiveStaffStatus
} from '../../domain/hr/EmployeeIdentityEngine';
import type {
  LeaveRequest,
  Location,
  LoginEvent,
  Shift,
  ShiftLog,
  Staff,
  Timesheet
} from '../../types/database.types';
import { KpiIconBadge } from '../../components/KpiIconBadge';
import { WorkspaceSkeleton } from '../../components/Skeleton';
import { TableAccessBanner, extractLoadErrorMessage } from '../../components/TableAccessBanner';
import { CompanyIdCardModal } from '../../components/CompanyIdCardModal';
import { StoreCollageManagerModal } from '../../components/StoreCollageManagerModal';

type OwnerTab = 'floor' | 'ids' | 'payroll' | 'leaves';

export interface OwnerOverviewViewProps {
  onOpenFinance?: () => void;
  onOpenMonitor?: () => void;
}

const LIVE_STATUS_META: Record<OwnerLiveStaffStatus, { label: string; textClass: string; dotClass: string }> = {
  ON_DUTY: { label: 'On Duty', textClass: 'text-emerald-700', dotClass: 'bg-emerald-500' },
  ON_BREAK: { label: 'On Break', textClass: 'text-amber-700', dotClass: 'bg-amber-500' },
  TIMED_OUT: { label: 'Timed Out', textClass: 'text-stone-600', dotClass: 'bg-stone-400' },
  ON_LEAVE: { label: 'On Leave', textClass: 'text-sky-700', dotClass: 'bg-sky-500' },
  STATUTORY_HOLD: { label: 'Statutory Hold', textClass: 'text-red-700', dotClass: 'bg-red-500' },
  OFF_DUTY: { label: 'Off Duty', textClass: 'text-roast/60', dotClass: 'bg-stone-300' }
};

const formatPhp = (amount: number): string =>
  `₱${amount.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const formatEventTime = (iso: string): string => {
  try {
    return new Date(iso).toLocaleString('en-PH', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    });
  } catch {
    return iso;
  }
};

export const OwnerOverviewView: React.FC<OwnerOverviewViewProps> = ({
  onOpenFinance,
  onOpenMonitor
}) => {
  const { updateOwnerPin } = useAuth();
  const [locations, setLocations] = useState<Location[]>([]);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [shiftLogs, setShiftLogs] = useState<ShiftLog[]>([]);
  const [timesheets, setTimesheets] = useState<Timesheet[]>([]);
  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [loginEvents, setLoginEvents] = useState<LoginEvent[]>([]);
  const [resolvedNames, setResolvedNames] = useState<Record<string, string>>({});
  const [resolvedPhones, setResolvedPhones] = useState<Record<string, string>>({});

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadErrors, setLoadErrors] = useState<string[]>([]);

  const [selectedSite, setSelectedSite] = useState<string>('ALL');
  const [activeTab, setActiveTab] = useState<OwnerTab>('floor');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIdStaff, setSelectedIdStaff] = useState<Staff | null>(null);
  const [collageOpen, setCollageOpen] = useState(false);

  // Change Owner PIN modal state
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [currentPin, setCurrentPin] = useState('');
  const [nextPin, setNextPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [pinBusy, setPinBusy] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);

  const todayIso = todayManilaIso();

  const loadAll = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    const errors: string[] = [];

    const results = await Promise.allSettled([
      repos.locations.list(),
      repos.staff.list(),
      repos.shifts.list(),
      repos.shiftLogs.list(),
      repos.timesheets.list(),
      repos.leaves.list(),
      repos.loginEvents.list()
    ]);

    const unpack = <T,>(idx: number, label: string, fallback: T[]): T[] => {
      const r = results[idx];
      if (r.status === 'fulfilled') return r.value as T[];
      errors.push(extractLoadErrorMessage(label, r.reason));
      return fallback;
    };

    const locs = unpack<Location>(0, 'locations', []);
    const st = unpack<Staff>(1, 'staff_directory', []);
    const sh = unpack<Shift>(2, 'shifts', []);
    const logs = unpack<ShiftLog>(3, 'shift_logs', []);
    const ts = unpack<Timesheet>(4, 'timesheets', []);
    const lv = unpack<LeaveRequest>(5, 'leave_requests', []);
    const ev = unpack<LoginEvent>(6, 'login_events', []);

    setLocations(locs);
    setStaff(st);
    setShifts(sh);
    setShiftLogs(logs);
    setTimesheets(ts);
    setLeaves(lv);
    setLoginEvents(ev);
    setLoadErrors(errors);

    // Resolve decrypted ID-formatted names and contact numbers
    const nameEntries = await Promise.all(
      st.map(async (s) => {
        const [full, first, middle, last, phone] = await Promise.all([
          cipherService.resolvePlain(s.name),
          s.first_name ? cipherService.resolvePlain(s.first_name) : Promise.resolve(''),
          s.middle_name ? cipherService.resolvePlain(s.middle_name) : Promise.resolve(''),
          s.last_name ? cipherService.resolvePlain(s.last_name) : Promise.resolve(''),
          s.contact_number ? cipherService.resolvePlain(s.contact_number) : Promise.resolve('')
        ]);
        const formatted = formatCompanyIdName({
          firstName: first,
          middleName: middle,
          lastName: last,
          fallbackFullName: full
        });
        return { emp_id: s.emp_id, name: formatted || full || s.emp_id, phone };
      })
    );
    const nextNames: Record<string, string> = {};
    const nextPhones: Record<string, string> = {};
    for (const item of nameEntries) {
      nextNames[item.emp_id] = item.name;
      if (item.phone) nextPhones[item.emp_id] = item.phone;
    }
    setResolvedNames(nextNames);
    setResolvedPhones(nextPhones);

    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    void loadAll(false);
  }, [loadAll]);

  const siteSnapshots = useMemo(
    () =>
      computeOwnerSiteSnapshots({
        locations,
        staff,
        shifts,
        shiftLogs,
        timesheets,
        leaves,
        todayIso
      }),
    [locations, staff, shifts, shiftLogs, timesheets, leaves, todayIso]
  );

  const visibleStaff = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return staff
      .filter((s) => s.role !== 'Owner')
      .filter((s) => selectedSite === 'ALL' || s.branch === selectedSite)
      .filter((s) => {
        if (!q) return true;
        const name = (resolvedNames[s.emp_id] ?? cipherService.decryptName(s.name) ?? '').toLowerCase();
        return (
          name.includes(q) ||
          s.emp_id.toLowerCase().includes(q) ||
          s.role.toLowerCase().includes(q) ||
          s.branch.toLowerCase().includes(q)
        );
      });
  }, [staff, selectedSite, searchQuery, resolvedNames]);

  const visibleTimesheets = useMemo(
    () =>
      timesheets
        .filter((t) => selectedSite === 'ALL' || t.worked_branch === selectedSite)
        .sort((a, b) => (b.date || '').localeCompare(a.date || '')),
    [timesheets, selectedSite]
  );

  const visibleLoginEvents = useMemo(
    () =>
      loginEvents
        .filter((e) => selectedSite === 'ALL' || e.branch === selectedSite)
        .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))
        .slice(0, 20),
    [loginEvents, selectedSite]
  );

  const activeLeavesToday = useMemo(
    () =>
      leaves.filter((lv) => {
        if (!isLeaveActiveOnDate(lv, todayIso)) return false;
        if (selectedSite === 'ALL') return true;
        const member = staff.find((s) => s.emp_id === lv.emp_id);
        return member?.branch === selectedSite;
      }),
    [leaves, todayIso, selectedSite, staff]
  );

  const pendingLeaves = useMemo(
    () =>
      leaves.filter((lv) => {
        if (lv.status !== 'Pending') return false;
        if (selectedSite === 'ALL') return true;
        const member = staff.find((s) => s.emp_id === lv.emp_id);
        return member?.branch === selectedSite;
      }),
    [leaves, selectedSite, staff]
  );

  const summary = useMemo(() => {
    const scopedSnapshots =
      selectedSite === 'ALL'
        ? siteSnapshots
        : siteSnapshots.filter((s) => s.branch === selectedSite);
    return scopedSnapshots.reduce(
      (acc, s) => ({
        totalStaff: acc.totalStaff + s.totalStaff,
        scheduledToday: acc.scheduledToday + s.scheduledToday,
        onDutyCount: acc.onDutyCount + s.onDutyCount,
        onBreakCount: acc.onBreakCount + s.onBreakCount,
        onLeaveCount: acc.onLeaveCount + s.onLeaveCount,
        statutoryHoldCount: acc.statutoryHoldCount + s.statutoryHoldCount,
        grossPayroll: acc.grossPayroll + s.grossPayroll,
        netPayroll: acc.netPayroll + s.netPayroll,
        unpaidPayroll: acc.unpaidPayroll + s.unpaidPayroll
      }),
      {
        totalStaff: 0,
        scheduledToday: 0,
        onDutyCount: 0,
        onBreakCount: 0,
        onLeaveCount: 0,
        statutoryHoldCount: 0,
        grossPayroll: 0,
        netPayroll: 0,
        unpaidPayroll: 0
      }
    );
  }, [siteSnapshots, selectedSite]);

  const focusedSnapshot =
    selectedSite === 'ALL' ? null : siteSnapshots.find((s) => s.branch === selectedSite) ?? null;

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinError(null);
    if (!isValidOwnerPin(currentPin) || !isValidOwnerPin(nextPin)) {
      setPinError('PINs must be exactly 6 numeric digits.');
      return;
    }
    if (nextPin !== confirmPin) {
      setPinError('New PIN and confirmation do not match.');
      return;
    }
    setPinBusy(true);
    const res = await updateOwnerPin(currentPin, nextPin);
    setPinBusy(false);
    if (!res.ok) {
      setPinError(res.message ?? 'Could not update Owner PIN.');
      return;
    }
    setPinModalOpen(false);
    setCurrentPin('');
    setNextPin('');
    setConfirmPin('');
    await Swal.fire({
      icon: 'success',
      title: 'Owner PIN Updated',
      text: 'Use your new 6-digit PIN the next time you sign in via Owner PIN.',
      confirmButtonColor: '#1C0F0A'
    });
  };

  if (loading) {
    return <WorkspaceSkeleton label="Loading Owner Executive Overview..." kpiCount={4} tableRows={6} tableCols={5} />;
  }

  return (
    <div className="space-y-6">
      <TableAccessBanner errors={loadErrors} onRetry={() => void loadAll(true)} />

      {/* Top Executive Site Filter & Actions Bar */}
      <div className="coffee-card p-4 sm:p-5 flex flex-col gap-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-10 w-10 rounded-2xl bg-espresso text-amber-300 flex items-center justify-center shrink-0">
              <Crown className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-heading text-lg font-bold text-espresso truncate">
                {selectedSite === 'ALL' ? 'All Calle Cafe Branches' : selectedSite}
              </h2>
              <p className="text-xs text-roast/70">
                Real-time owner snapshot · {todayIso} · Tap any site to drill down
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setCollageOpen(true)}
              className="btn-ghost text-xs whitespace-nowrap shrink-0"
            >
              <Images className="h-3.5 w-3.5" /> ID Collage
            </button>
            <button
              type="button"
              onClick={() => {
                setPinError(null);
                setCurrentPin('');
                setNextPin('');
                setConfirmPin('');
                setPinModalOpen(true);
              }}
              className="btn-ghost text-xs whitespace-nowrap shrink-0"
            >
              <KeyRound className="h-3.5 w-3.5" /> Change PIN
            </button>
            <button
              type="button"
              onClick={() => void loadAll(true)}
              disabled={refreshing}
              className="btn-primary text-xs whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} /> Refresh
            </button>
          </div>
        </div>

        {/* Site Switcher Strip */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          <button
            type="button"
            onClick={() => setSelectedSite('ALL')}
            className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              selectedSite === 'ALL'
                ? 'bg-espresso text-latte'
                : 'bg-latte/75 text-roast hover:bg-latte'
            }`}
          >
            All Sites ({siteSnapshots.length})
          </button>
          {siteSnapshots.map((snap) => (
            <button
              key={snap.branch}
              type="button"
              onClick={() => setSelectedSite(snap.branch)}
              className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                selectedSite === snap.branch
                  ? 'bg-espresso text-latte'
                  : 'bg-latte/75 text-roast hover:bg-latte'
              }`}
            >
              {snap.branch}
            </button>
          ))}
        </div>
      </div>

      {/* 4 Uniform Executive KPI Cards */}
      <div className="grid gap-3 sm:gap-4 min-[360px]:grid-cols-2 xl:grid-cols-4">
        <div className="coffee-card p-3.5 sm:p-5 flex items-start justify-between gap-2.5 sm:gap-3">
          <div className="min-w-0">
            <p className="text-[11px] sm:text-xs font-semibold text-roast/65 truncate">Total Payroll (Net)</p>
            <p className="mt-1 font-heading text-lg sm:text-2xl font-extrabold text-espresso tabular-nums truncate">
              {formatPhp(summary.netPayroll)}
            </p>
            <p className="mt-1 text-[11px] sm:text-xs text-roast/70 tabular-nums truncate">
              Gross {formatPhp(summary.grossPayroll)} · Unpaid {formatPhp(summary.unpaidPayroll)}
            </p>
          </div>
          <KpiIconBadge icon={Banknote} tone="emerald" motion="lift" />
        </div>

        <div className="coffee-card p-3.5 sm:p-5 flex items-start justify-between gap-2.5 sm:gap-3">
          <div className="min-w-0">
            <p className="text-[11px] sm:text-xs font-semibold text-roast/65 truncate">On Duty Today</p>
            <p className="mt-1 font-heading text-lg sm:text-2xl font-extrabold text-espresso tabular-nums truncate">
              {summary.onDutyCount + summary.onBreakCount}
              <span className="text-xs sm:text-sm font-semibold text-roast/55"> / {summary.scheduledToday} sched</span>
            </p>
            <p className="mt-1 text-[11px] sm:text-xs text-roast/70 tabular-nums truncate">
              {summary.onDutyCount} active · {summary.onBreakCount} on break
            </p>
          </div>
          <KpiIconBadge
            icon={UserCheck}
            tone="caramel"
            live={summary.onDutyCount + summary.onBreakCount > 0}
            motion="pop"
          />
        </div>

        <div className="coffee-card p-3.5 sm:p-5 flex items-start justify-between gap-2.5 sm:gap-3">
          <div className="min-w-0">
            <p className="text-[11px] sm:text-xs font-semibold text-roast/65 truncate">Currently On Leave</p>
            <p className="mt-1 font-heading text-lg sm:text-2xl font-extrabold text-espresso tabular-nums">
              {summary.onLeaveCount}
            </p>
            <p className="mt-1 text-[11px] sm:text-xs text-roast/70 tabular-nums truncate">
              {pendingLeaves.length} pending leave {pendingLeaves.length === 1 ? 'request' : 'requests'}
            </p>
          </div>
          <KpiIconBadge
            icon={CalendarOff}
            tone="blue"
            attention={pendingLeaves.length > 0}
            motion="tilt"
          />
        </div>

        <div className="coffee-card p-3.5 sm:p-5 flex items-start justify-between gap-2.5 sm:gap-3">
          <div className="min-w-0">
            <p className="text-[11px] sm:text-xs font-semibold text-roast/65 truncate">Active Team &amp; Compliance</p>
            <p className="mt-1 font-heading text-lg sm:text-2xl font-extrabold text-espresso tabular-nums truncate">
              {summary.totalStaff} Staff
            </p>
            <p className={`mt-1 text-[11px] sm:text-xs tabular-nums truncate ${summary.statutoryHoldCount > 0 ? 'font-semibold text-red-700' : 'text-emerald-700'}`}>
              {summary.statutoryHoldCount > 0
                ? `${summary.statutoryHoldCount} on 30-day statutory hold`
                : 'All statutory IDs compliant'}
            </p>
          </div>
          <KpiIconBadge
            icon={summary.statutoryHoldCount > 0 ? AlertTriangle : ShieldCheck}
            tone={summary.statutoryHoldCount > 0 ? 'rose' : 'slate'}
            attention={summary.statutoryHoldCount > 0}
            motion={summary.statutoryHoldCount > 0 ? 'wiggle' : 'pop'}
          />
        </div>
      </div>

      {/* Per-Site Branch Snapshot Grid (All Sites) OR Single-Site Manager In Charge Banner */}
      {selectedSite === 'ALL' ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <h3 className="font-heading text-base font-bold text-espresso">Branch Leaders &amp; Site Snapshot</h3>
            <span className="text-xs text-roast/65">Select a branch to inspect its floor, IDs &amp; payroll</span>
          </div>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {siteSnapshots.map((snap) => {
              const mic = snap.managerInCharge;
              const micName = mic
                ? resolvedNames[mic.staff.emp_id] ?? cipherService.decryptName(mic.staff.name)
                : null;
              const micPhone = mic ? resolvedPhones[mic.staff.emp_id] : null;
              const micMeta = mic ? LIVE_STATUS_META[mic.liveStatus] : null;
              return (
                <button
                  key={snap.branch}
                  type="button"
                  onClick={() => setSelectedSite(snap.branch)}
                  className="coffee-card p-4 sm:p-5 text-left hover:border-caramel/50 transition-all flex flex-col justify-between gap-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Building2 className="h-4 w-4 text-caramel shrink-0" />
                        <h4 className="font-heading text-base font-bold text-espresso truncate">{snap.branch}</h4>
                      </div>
                      <p className="text-xs text-roast/65 mt-0.5">
                        {snap.regionCode} · {snap.locationType}
                      </p>
                    </div>
                    <span className="text-xs font-bold text-espresso tabular-nums shrink-0">
                      {formatPhp(snap.netPayroll)}
                    </span>
                  </div>

                  {/* Manager In Charge Row */}
                  <div className="rounded-xl border border-stone-200 bg-latte/40 px-3.5 py-2.5">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-roast/60">
                      Manager / OIC In Charge
                    </p>
                    {mic && micName && micMeta ? (
                      <div className="mt-1 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-espresso truncate">{micName}</p>
                          <p className="text-[11px] text-roast/70 truncate">
                            {mic.staff.role}
                            {micPhone ? ` · ${micPhone}` : ''}
                          </p>
                        </div>
                        <span className={`inline-flex items-center gap-1.5 text-xs font-semibold shrink-0 ${micMeta.textClass}`}>
                          <span className={`h-2 w-2 rounded-full ${micMeta.dotClass}`} />
                          {micMeta.label}
                        </span>
                      </div>
                    ) : (
                      <p className="mt-1 text-xs text-roast/60 italic">No branch manager assigned</p>
                    )}
                  </div>

                  {/* Simple Numeric Site Metrics */}
                  <div className="grid grid-cols-3 gap-2 text-center border-t border-stone-100 pt-3">
                    <div>
                      <p className="text-[11px] text-roast/60">On Duty</p>
                      <p className="font-heading text-sm font-bold text-emerald-700 tabular-nums">
                        {snap.onDutyCount + snap.onBreakCount}/{snap.scheduledToday}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-roast/60">On Leave</p>
                      <p className="font-heading text-sm font-bold text-sky-700 tabular-nums">{snap.onLeaveCount}</p>
                    </div>
                    <div>
                      <p className="text-[11px] text-roast/60">Team Size</p>
                      <p className="font-heading text-sm font-bold text-espresso tabular-nums">{snap.totalStaff}</p>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        focusedSnapshot && (
          <div className="coffee-card p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-caramel">
                Manager / OIC In Charge — {focusedSnapshot.branch}
              </p>
              {focusedSnapshot.managerInCharge ? (
                <div className="mt-1 flex flex-wrap items-center gap-2.5">
                  <span className="font-heading text-lg font-bold text-espresso">
                    {resolvedNames[focusedSnapshot.managerInCharge.staff.emp_id] ??
                      cipherService.decryptName(focusedSnapshot.managerInCharge.staff.name)}
                  </span>
                  <span className="text-xs font-semibold text-roast/75">
                    {focusedSnapshot.managerInCharge.staff.role}
                    {resolvedPhones[focusedSnapshot.managerInCharge.staff.emp_id]
                      ? ` · ${resolvedPhones[focusedSnapshot.managerInCharge.staff.emp_id]}`
                      : ''}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                      LIVE_STATUS_META[focusedSnapshot.managerInCharge.liveStatus].textClass
                    }`}
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${
                        LIVE_STATUS_META[focusedSnapshot.managerInCharge.liveStatus].dotClass
                      }`}
                    />
                    {LIVE_STATUS_META[focusedSnapshot.managerInCharge.liveStatus].label}
                  </span>
                </div>
              ) : (
                <p className="mt-1 text-sm text-roast/70">No branch manager currently assigned to this site.</p>
              )}
            </div>
            <div className="flex items-center gap-2">
              {focusedSnapshot.managerInCharge && (
                <button
                  type="button"
                  onClick={() => setSelectedIdStaff(focusedSnapshot.managerInCharge!.staff)}
                  className="btn-ghost text-xs whitespace-nowrap shrink-0"
                >
                  <CreditCard className="h-3.5 w-3.5" /> View Manager ID
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedSite('ALL')}
                className="btn-ghost text-xs whitespace-nowrap shrink-0"
              >
                All Branches
              </button>
            </div>
          </div>
        )
      )}

      {/* Segmented Workspace Tabs + Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-2xl bg-latte/80 p-1 border border-stone-200">
          {([
            { id: 'floor', label: 'Live Floor & Logins', icon: Activity },
            { id: 'ids', label: 'Employee ID Cards', icon: CreditCard },
            { id: 'payroll', label: 'Payroll Summary', icon: Banknote },
            { id: 'leaves', label: 'On Leave', icon: CalendarOff }
          ] as const).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  activeTab === t.id ? 'bg-espresso text-latte shadow-sm' : 'text-roast hover:text-espresso'
                }`}
              >
                <Icon className="h-3.5 w-3.5" /> {t.label}
              </button>
            );
          })}
        </div>

        {(activeTab === 'floor' || activeTab === 'ids') && (
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-roast/50" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, ID, role..."
              className="input-field pl-10 py-2 text-xs"
            />
          </div>
        )}
      </div>

      {/* TAB 1: Live Floor Presence + Recent Device Logins */}
      {activeTab === 'floor' && (
        <div className="grid gap-5 xl:grid-cols-3">
          <div className="coffee-card overflow-hidden xl:col-span-2">
            <div className="flex items-center justify-between gap-2 border-b border-stone-200/80 px-5 py-4">
              <div>
                <h3 className="font-heading text-base font-bold text-espresso">Live Team Floor Status</h3>
                <p className="text-xs text-roast/65">
                  Showing {visibleStaff.length} staff {selectedSite === 'ALL' ? 'across all branches' : `at ${selectedSite}`}
                </p>
              </div>
              {onOpenMonitor && (
                <button type="button" onClick={onOpenMonitor} className="btn-ghost text-xs whitespace-nowrap shrink-0">
                  Full Monitor
                </button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-stone-200 bg-stone-50/70 text-[11px] uppercase tracking-wider text-roast/65">
                  <tr>
                    <th className="py-3 px-4">Employee</th>
                    <th className="py-3 px-4">Branch · Role</th>
                    <th className="py-3 px-4">Live Status</th>
                    <th className="py-3 px-4">Today’s Punch</th>
                    <th className="py-3 px-4 text-right">Company ID</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleStaff.map((member) => {
                    const live = getStaffLiveStatus(member, shiftLogs, leaves, todayIso);
                    const meta = LIVE_STATUS_META[live.status];
                    const displayName = resolvedNames[member.emp_id] ?? cipherService.decryptName(member.name);
                    return (
                      <tr key={member.emp_id} className="border-b border-stone-100 last:border-none hover:bg-latte/25">
                        <td className="py-3 px-4">
                          <p className="font-bold text-espresso">{displayName}</p>
                          <p className="font-mono text-[11px] text-roast/60 tabular-nums">{member.emp_id}</p>
                        </td>
                        <td className="py-3 px-4 text-roast/80">
                          <p className="font-semibold text-espresso">{member.branch}</p>
                          <p className="text-[11px] text-roast/65">{member.role}</p>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span className={`inline-flex items-center gap-1.5 font-semibold ${meta.textClass}`}>
                            <span className={`h-2 w-2 rounded-full ${meta.dotClass}`} />
                            {meta.label}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-roast/80 tabular-nums whitespace-nowrap">
                          {live.log?.time_in
                            ? `${live.log.time_in.slice(11, 16) || live.log.time_in}${live.log.time_out ? ` – ${live.log.time_out.slice(11, 16) || live.log.time_out}` : ' · In'}`
                            : live.leave
                            ? `${live.leave.type} Leave`
                            : '—'}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setSelectedIdStaff(member)}
                            className="inline-flex items-center gap-1 rounded-xl border border-stone-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-espresso hover:border-caramel hover:text-caramel transition-colors"
                          >
                            <CreditCard className="h-3.5 w-3.5" /> View ID
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {visibleStaff.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-xs text-roast/60">
                        No employees match the current filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Recent App Login Monitor */}
          <div className="coffee-card overflow-hidden flex flex-col">
            <div className="border-b border-stone-200/80 px-5 py-4">
              <div className="flex items-center gap-2">
                <LogIn className="h-4 w-4 text-caramel" />
                <h3 className="font-heading text-base font-bold text-espresso">Recent App Logins</h3>
              </div>
              <p className="text-xs text-roast/65 mt-0.5">Live device sign-in activity</p>
            </div>
            <div className="divide-y divide-stone-100 max-h-[460px] overflow-y-auto">
              {visibleLoginEvents.map((ev) => {
                const name = resolvedNames[ev.emp_id] ?? cipherService.decryptName(ev.employee_name) ?? ev.emp_id;
                return (
                  <div key={ev.id} className="px-5 py-3 flex items-start justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-bold text-espresso truncate">{name}</p>
                      <p className="text-[11px] text-roast/70 truncate">
                        {ev.role} · {ev.branch}
                      </p>
                      <p className="text-[11px] text-roast/55 truncate mt-0.5">{ev.device_label}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <span
                        className={`font-semibold ${
                          ev.event_type === 'LOGIN' ? 'text-emerald-700' : 'text-stone-500'
                        }`}
                      >
                        {ev.event_type === 'LOGIN' ? 'Signed In' : 'Signed Out'}
                      </span>
                      <p className="text-[10.5px] text-roast/60 tabular-nums mt-0.5">
                        {ev.created_at ? formatEventTime(ev.created_at) : '—'}
                      </p>
                    </div>
                  </div>
                );
              })}
              {visibleLoginEvents.length === 0 && (
                <div className="px-5 py-8 text-center text-xs text-roast/60">
                  No device login events recorded yet for this site.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Visual Employee ID Card Directory */}
      {activeTab === 'ids' && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {visibleStaff.map((member) => {
            const name = resolvedNames[member.emp_id] ?? cipherService.decryptName(member.name) ?? member.emp_id;
            const initials = name
              .split(/\s+/)
              .filter(Boolean)
              .slice(0, 2)
              .map((p) => p[0]?.toUpperCase() ?? '')
              .join('') || 'CC';
            const compliance = evaluateStatutoryCompliance(member, todayIso);
            const live = getStaffLiveStatus(member, shiftLogs, leaves, todayIso);
            const liveMeta = LIVE_STATUS_META[live.status];

            return (
              <button
                key={member.emp_id}
                type="button"
                onClick={() => setSelectedIdStaff(member)}
                className="coffee-card overflow-hidden text-left hover:border-caramel/60 transition-all flex flex-col justify-between"
              >
                <div className="bg-espresso px-4 py-2.5 flex items-center justify-between text-[11px] text-latte">
                  <span className="font-mono font-bold tabular-nums">{member.emp_id}</span>
                  <span className="text-amber-300 font-semibold truncate">{member.branch}</span>
                </div>
                <div className="p-4 flex items-center gap-3.5">
                  <div className="h-16 w-16 aspect-square rounded-2xl overflow-hidden border-2 border-caramel/70 bg-latte/70 shrink-0 flex items-center justify-center font-heading text-base font-bold text-espresso">
                    {member.reference_photo?.startsWith('data:image/') ? (
                      <img src={member.reference_photo} alt={name} className="h-full w-full object-cover" />
                    ) : (
                      initials
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-heading text-sm font-bold text-espresso truncate">{name}</p>
                    <p className="text-xs font-semibold text-caramel truncate">{member.role}</p>
                    <div className="mt-1.5 flex items-center gap-1.5 text-[11px]">
                      <span className={`h-2 w-2 rounded-full ${liveMeta.dotClass}`} />
                      <span className={`font-semibold ${liveMeta.textClass}`}>{liveMeta.label}</span>
                    </div>
                  </div>
                </div>
                <div className="border-t border-stone-100 bg-stone-50/70 px-4 py-2 flex items-center justify-between text-[11px]">
                  <span
                    className={
                      compliance.isOverdueHold
                        ? 'font-semibold text-red-700'
                        : compliance.isWithinGrace
                        ? 'font-semibold text-amber-700'
                        : 'text-emerald-700 font-semibold'
                    }
                  >
                    {compliance.isOverdueHold
                      ? 'Statutory Hold (>30d)'
                      : compliance.isWithinGrace
                      ? `Gov IDs (${compliance.daysRemaining}d left)`
                      : 'Gov IDs Complete'}
                  </span>
                  <span className="font-semibold text-espresso">Open ID →</span>
                </div>
              </button>
            );
          })}
          {visibleStaff.length === 0 && (
            <div className="sm:col-span-2 lg:col-span-3 xl:col-span-4 coffee-card p-8 text-center text-xs text-roast/65">
              No employees found for this filter.
            </div>
          )}
        </div>
      )}

      {/* TAB 3: Payroll Summary */}
      {activeTab === 'payroll' && (
        <div className="space-y-5">
          <div className="coffee-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200/80 px-5 py-4">
              <div>
                <h3 className="font-heading text-base font-bold text-espresso">Branch Payroll Totals</h3>
                <p className="text-xs text-roast/65">Cost-center totals grouped by worked branch</p>
              </div>
              {onOpenFinance && (
                <button type="button" onClick={onOpenFinance} className="btn-caramel text-xs whitespace-nowrap shrink-0">
                  Open Finance &amp; Payroll Hub
                </button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-stone-200 bg-stone-50/70 text-[11px] uppercase tracking-wider text-roast/65">
                  <tr>
                    <th className="py-3 px-4">Branch</th>
                    <th className="py-3 px-4 text-right">Gross Pay</th>
                    <th className="py-3 px-4 text-right">Net Pay</th>
                    <th className="py-3 px-4 text-right">Paid</th>
                    <th className="py-3 px-4 text-right">Unpaid Balance</th>
                  </tr>
                </thead>
                <tbody>
                  {(selectedSite === 'ALL'
                    ? siteSnapshots
                    : siteSnapshots.filter((s) => s.branch === selectedSite)
                  ).map((snap) => (
                    <tr key={snap.branch} className="border-b border-stone-100 last:border-none">
                      <td className="py-3 px-4 font-bold text-espresso">{snap.branch}</td>
                      <td className="py-3 px-4 text-right tabular-nums text-roast">{formatPhp(snap.grossPayroll)}</td>
                      <td className="py-3 px-4 text-right tabular-nums font-bold text-espresso">{formatPhp(snap.netPayroll)}</td>
                      <td className="py-3 px-4 text-right tabular-nums text-emerald-700">{formatPhp(snap.paidPayroll)}</td>
                      <td className="py-3 px-4 text-right tabular-nums font-semibold text-caramel">{formatPhp(snap.unpaidPayroll)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="coffee-card overflow-hidden">
            <div className="border-b border-stone-200/80 px-5 py-4">
              <h3 className="font-heading text-base font-bold text-espresso">Recent Timesheets</h3>
              <p className="text-xs text-roast/65">{visibleTimesheets.length} payroll entries in scope</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-stone-200 bg-stone-50/70 text-[11px] uppercase tracking-wider text-roast/65">
                  <tr>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Employee</th>
                    <th className="py-3 px-4">Worked Branch</th>
                    <th className="py-3 px-4 text-right">Hours</th>
                    <th className="py-3 px-4 text-right">Net Pay</th>
                    <th className="py-3 px-4 text-right">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleTimesheets.slice(0, 25).map((ts) => (
                    <tr key={ts.id} className="border-b border-stone-100 last:border-none">
                      <td className="py-3 px-4 font-mono tabular-nums text-roast/75">{ts.date}</td>
                      <td className="py-3 px-4 font-bold text-espresso">
                        {resolvedNames[ts.emp_id] ?? cipherService.decryptName(ts.employee_name) ?? ts.emp_id}
                      </td>
                      <td className="py-3 px-4 text-roast/80">{ts.worked_branch}</td>
                      <td className="py-3 px-4 text-right tabular-nums">
                        {(Number(ts.reg_hrs || 0) + Number(ts.ot_hrs || 0)).toFixed(2)}h
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums font-bold text-espresso">{formatPhp(Number(ts.net_pay) || 0)}</td>
                      <td className="py-3 px-4 text-right font-semibold">
                        <span className={ts.is_paid ? 'text-emerald-700' : 'text-amber-700'}>
                          {ts.is_paid ? 'Paid' : 'Pending Payout'}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {visibleTimesheets.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-xs text-roast/60">
                        No timesheets recorded for this site yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: Currently On Leave & Monthly Birthday Celebrants */}
      {activeTab === 'leaves' && (
        <div className="space-y-5">
          <div className="grid gap-5 lg:grid-cols-2">
            <div className="coffee-card p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-heading text-base font-bold text-espresso">Currently On Leave Today</h3>
                  <p className="text-xs text-roast/65">Approved leaves active on {todayIso}</p>
                </div>
                <span className="font-heading text-lg font-extrabold text-sky-700 tabular-nums">
                  {activeLeavesToday.length}
                </span>
              </div>
              {activeLeavesToday.length === 0 ? (
                <div className="rounded-2xl border border-stone-200 bg-latte/30 px-4 py-6 text-center text-xs text-roast/65">
                  No employees are on approved leave today.
                </div>
              ) : (
                <div className="space-y-2">
                  {activeLeavesToday.map((lv) => {
                    const member = staff.find((s) => s.emp_id === lv.emp_id);
                    const name =
                      resolvedNames[lv.emp_id] ??
                      (member ? cipherService.decryptName(member.name) : null) ??
                      lv.emp_id;
                    return (
                      <div key={lv.id} className="rounded-2xl border border-stone-200 bg-latte/35 px-4 py-3 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <p className="font-bold text-espresso truncate">{name}</p>
                          <p className="text-roast/70 truncate">
                            {member ? `${member.role} · ${member.branch}` : lv.emp_id}
                          </p>
                          <p className="text-[11px] text-roast/60 mt-0.5">{lv.reason}</p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-semibold text-sky-700">{lv.type} Leave</p>
                          <p className="text-[11px] text-roast/65 tabular-nums">
                            {lv.start_date} – {lv.end_date}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="coffee-card p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-heading text-base font-bold text-espresso">Pending Leave Requests</h3>
                  <p className="text-xs text-roast/65">Awaiting HR or Manager decision</p>
                </div>
                <span className="font-heading text-lg font-extrabold text-amber-700 tabular-nums">
                  {pendingLeaves.length}
                </span>
              </div>
              {pendingLeaves.length === 0 ? (
                <div className="rounded-2xl border border-stone-200 bg-latte/30 px-4 py-6 text-center text-xs text-roast/65">
                  No pending leave requests right now.
                </div>
              ) : (
                <div className="space-y-2">
                  {pendingLeaves.map((lv) => {
                    const member = staff.find((s) => s.emp_id === lv.emp_id);
                    const name =
                      resolvedNames[lv.emp_id] ??
                      (member ? cipherService.decryptName(member.name) : null) ??
                      lv.emp_id;
                    return (
                      <div key={lv.id} className="rounded-2xl border border-stone-200 bg-amber-50/40 px-4 py-3 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <p className="font-bold text-espresso truncate">{name}</p>
                          <p className="text-roast/70 truncate">
                            {member ? `${member.role} · ${member.branch}` : lv.emp_id}
                          </p>
                          <p className="text-[11px] text-roast/60 mt-0.5">{lv.reason}</p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-semibold text-amber-800 inline-flex items-center gap-1">
                            <Clock className="h-3 w-3" /> {lv.type}
                          </p>
                          <p className="text-[11px] text-roast/65 tabular-nums">
                            {lv.start_date} – {lv.end_date}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Company ID Modal */}
      <CompanyIdCardModal staff={selectedIdStaff} onClose={() => setSelectedIdStaff(null)} />

      {/* Store Collage Manager Modal */}
      <StoreCollageManagerModal open={collageOpen} onClose={() => setCollageOpen(false)} />

      {/* Change Owner PIN Modal */}
      {pinModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget && !pinBusy) setPinModalOpen(false);
          }}
        >
          <div className="w-full max-w-sm rounded-3xl bg-white border border-stone-200 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-stone-200 px-5 py-4">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-caramel" />
                <h3 className="font-heading text-base font-bold text-espresso">Change Owner PIN</h3>
              </div>
              <button
                type="button"
                disabled={pinBusy}
                onClick={() => setPinModalOpen(false)}
                aria-label="Close PIN modal"
                className="rounded-xl p-1.5 text-roast/60 hover:bg-stone-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSavePin} className="p-5 space-y-3.5">
              {pinError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                  {pinError}
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-roast/75 mb-1">Current 6-Digit PIN</label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  value={currentPin}
                  onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="••••••"
                  className="input-field font-mono tracking-widest tabular-nums"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-roast/75 mb-1">New 6-Digit PIN</label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  value={nextPin}
                  onChange={(e) => setNextPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="••••••"
                  className="input-field font-mono tracking-widest tabular-nums"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-roast/75 mb-1">Confirm New PIN</label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  value={confirmPin}
                  onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="••••••"
                  className="input-field font-mono tracking-widest tabular-nums"
                  required
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button type="button" onClick={() => setPinModalOpen(false)} className="btn-ghost text-xs">
                  Cancel
                </button>
                <button type="submit" disabled={pinBusy} className="btn-primary text-xs">
                  {pinBusy ? 'Saving…' : 'Update PIN'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
