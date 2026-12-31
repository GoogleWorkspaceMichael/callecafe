import React, { useEffect, useMemo, useState } from 'react';
import { MonitorSmartphone, RefreshCw, Search, Timer } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { ALL_ROLES } from '../../config/constants';
import { repos } from '../../di/container';
import { PlainName } from '../../core/crypto/PlainName';
import { todayManilaIso } from '../../core/utils/deviceInfo';
import { formatManilaTime } from '../../core/utils/timeFormat';
import type { Location, LoginEvent, ShiftLog } from '../../types/database.types';
import { TableAccessBanner, extractLoadErrorMessage } from '../../components/TableAccessBanner';

type MonitorTab = 'logins' | 'punches';
type PunchStatusFilter = 'ALL' | 'ON_DUTY' | 'ON_BREAK' | 'CLOCKED_OUT' | 'FORFEITED';

const ALL_BRANCH_VIEWER_ROLES = new Set(['Admin', 'HR', 'Finance', 'Head Finance', 'Supervisor']);

function derivePunchStatus(log: ShiftLog): { key: Exclude<PunchStatusFilter, 'ALL'>; label: string; className: string } {
  if (log.is_invalidated) return { key: 'FORFEITED', label: 'Forfeited', className: 'text-red-700 font-semibold' };
  if (log.time_out) return { key: 'CLOCKED_OUT', label: 'Clocked Out', className: 'text-roast/75 font-medium' };
  if (log.break_start && !log.break_end) return { key: 'ON_BREAK', label: 'On Break', className: 'text-amber-800 font-semibold' };
  return { key: 'ON_DUTY', label: 'On Duty', className: 'text-emerald-700 font-semibold' };
}

export const ActivityMonitorView: React.FC = () => {
  const { user, deviceId } = useAuth();
  const [activeTab, setActiveTab] = useState<MonitorTab>('logins');
  const [locations, setLocations] = useState<Location[]>([]);
  const [loginEvents, setLoginEvents] = useState<LoginEvent[]>([]);
  const [shiftLogs, setShiftLogs] = useState<ShiftLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadErrors, setLoadErrors] = useState<string[]>([]);

  // Filters
  const canViewAllBranches = Boolean(user && ALL_BRANCH_VIEWER_ROLES.has(user.role));
  const [branchFilter, setBranchFilter] = useState<string>('ALL');
  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [eventTypeFilter, setEventTypeFilter] = useState<'ALL' | 'LOGIN' | 'LOGOUT'>('ALL');
  const [punchStatusFilter, setPunchStatusFilter] = useState<PunchStatusFilter>('ALL');
  const [dateFilter, setDateFilter] = useState<string>('');
  const [search, setSearch] = useState('');

  const load = async () => {
    setLoading(true);
    const [locRes, lgnRes, shRes] = await Promise.allSettled([
      repos.locations.list(),
      repos.loginEvents.list(),
      repos.shiftLogs.list()
    ]);
    const errors: string[] = [];
    if (locRes.status === 'fulfilled') setLocations(locRes.value);
    else errors.push(extractLoadErrorMessage('locations', locRes.reason));

    if (lgnRes.status === 'fulfilled') {
      const sorted = [...lgnRes.value].sort((a, b) =>
        (b.created_at ?? b.event_date).localeCompare(a.created_at ?? a.event_date)
      );
      setLoginEvents(sorted);
    } else {
      errors.push(extractLoadErrorMessage('login_events', lgnRes.reason));
    }

    if (shRes.status === 'fulfilled') {
      const sorted = [...shRes.value].sort((a, b) =>
        b.date.localeCompare(a.date) || (b.time_in ?? '').localeCompare(a.time_in ?? '')
      );
      setShiftLogs(sorted);
    } else {
      errors.push(extractLoadErrorMessage('shift_logs', shRes.reason));
    }
    setLoadErrors(errors);
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (user && !canViewAllBranches) {
      setBranchFilter(user.branch);
    }
  }, [user, canViewAllBranches]);

  const scopedLogins = useMemo(() => {
    if (!user) return [];
    if (canViewAllBranches) return loginEvents;
    return loginEvents.filter((e) => e.branch === user.branch || e.emp_id === user.emp_id);
  }, [loginEvents, user, canViewAllBranches]);

  const scopedPunches = useMemo(() => {
    if (!user) return [];
    if (canViewAllBranches) return shiftLogs;
    return shiftLogs.filter(
      (s) => s.branch === user.branch || s.punched_in_branch === user.branch || s.emp_id === user.emp_id
    );
  }, [shiftLogs, user, canViewAllBranches]);

  const myLatestLogin = useMemo(() => {
    if (!user) return null;
    return scopedLogins.find((e) => e.emp_id === user.emp_id && e.event_type === 'LOGIN') ?? null;
  }, [scopedLogins, user]);

  const today = todayManilaIso();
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
      ...scopedLogins.map((e) => e.branch),
      ...scopedPunches.map((s) => s.punched_in_branch ?? s.branch)
    ]);
    return Array.from(names).filter(Boolean).sort();
  }, [canViewAllBranches, user, locations, scopedLogins, scopedPunches]);

  const missingLoginTable = loadErrors.some((e) => /login_events/i.test(e));

  return (
    <div className="space-y-6">
      <TableAccessBanner errors={loadErrors} onRetry={load} />

      {/* Own login capture confirmation strip */}
      <section className="coffee-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-roast/65">Your Latest Captured Login</p>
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
                : `No login event captured yet for ${user?.emp_id ?? 'your account'} on device ${deviceId}. Sign out and sign back in to confirm.`}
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

      {/* Two Completely Separate Monitoring Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-stone-200 bg-latte/60 p-1" role="tablist" aria-label="Activity Monitor Views">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'logins'}
            onClick={() => setActiveTab('logins')}
            className={`inline-flex items-center gap-2 min-h-[40px] px-4 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'logins' ? 'bg-espresso text-canvasLight shadow-sm' : 'text-roast hover:bg-white/70'
            }`}
          >
            <MonitorSmartphone className="h-4 w-4" /> App Logins & Devices
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'punches'}
            onClick={() => setActiveTab('punches')}
            className={`inline-flex items-center gap-2 min-h-[40px] px-4 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'punches' ? 'bg-espresso text-canvasLight shadow-sm' : 'text-roast hover:bg-white/70'
            }`}
          >
            <Timer className="h-4 w-4" /> Shift Punches & Breaks
          </button>
        </div>

        <p className="text-xs text-roast/65">
          Scope: <span className="font-semibold text-espresso">{canViewAllBranches ? 'All Branches' : user?.branch}</span>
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
            placeholder={activeTab === 'logins' ? 'Search ID, role, branch, device...' : 'Search ID, branch, note, GPS...'}
            className="input-field pl-9 min-h-[44px]"
          />
        </label>

        <select
          aria-label="Filter by branch"
          value={branchFilter}
          disabled={!canViewAllBranches}
          onChange={(e) => setBranchFilter(e.target.value)}
          className="input-field min-h-[44px]"
        >
          {canViewAllBranches && <option value="ALL">All Branches</option>}
          {branchOptions.map((b) => <option key={b} value={b}>{b}</option>)}
        </select>

        {activeTab === 'logins' ? (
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
            <option value="FORFEITED">Forfeited</option>
          </select>
        )}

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
      </section>

      {activeTab === 'logins' ? (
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
                    <th className="py-3 px-4 whitespace-nowrap">Device & Browser</th>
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
          <section className="grid gap-3 grid-cols-2 lg:grid-cols-4">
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
              <p className="text-xs font-semibold text-roast/65">Forfeited</p>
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
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    Array.from({ length: 4 }).map((_, i) => (
                      <tr key={i} className="border-b border-stone-100">
                        <td colSpan={8} className="py-3 px-4">
                          <div className="h-5 rounded bg-latte/60 animate-pulse" />
                        </td>
                      </tr>
                    ))
                  ) : filteredPunches.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-10 px-4 text-center text-sm text-roast/65">
                        No shift punch or break records match these filters.
                      </td>
                    </tr>
                  ) : (
                    filteredPunches.map((s) => {
                      const worked = s.punched_in_branch ?? s.branch;
                      const crossBranch = worked !== s.branch;
                      const status = derivePunchStatus(s);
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
                            {s.hr_note && s.hr_note !== 'Valid' && (
                              <span className="ml-1.5 font-normal text-roast/60">· {s.hr_note}</span>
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
      )}
    </div>
  );
};
