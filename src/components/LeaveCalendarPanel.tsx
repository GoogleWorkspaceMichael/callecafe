import React, { useMemo, useState } from 'react';
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  X
} from 'lucide-react';
import Swal from 'sweetalert2';
import { useAuth } from '../context/AuthContext';
import { cipherService, repos } from '../di/container';
import { PlainName } from '../core/crypto/PlainName';
import { todayManilaIso } from '../core/utils/deviceInfo';
import {
  buildCalendarMonthGrid,
  expandLeaveDatesInMonth,
  formatLeaveCode
} from '../domain/attendance/DailyFloorStatusHelper';
import {
  applyPtoDeduction,
  calculateLeavePtoDeduction,
  previewLeavePtoImpact
} from '../domain/hr/TenurePtoEngine';
import type { LeaveRequest, Location, Staff } from '../types/database.types';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
] as const;

const DAY_HEADERS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export interface LeaveCalendarPanelProps {
  leaves: LeaveRequest[];
  staff: Staff[];
  locations: Location[];
  onRefresh: () => Promise<void> | void;
}

type StatusFilter = 'ALL' | 'PENDING_ANY' | 'Pending' | 'Pending Med Cert' | 'Approved' | 'Rejected';
type TypeFilter = 'ALL' | LeaveRequest['type'];

function statusSortRank(status: LeaveRequest['status']): number {
  if (status === 'Pending') return 0;
  if (status === 'Pending Med Cert') return 1;
  if (status === 'Approved') return 2;
  return 3;
}

function isPendingStatus(status: LeaveRequest['status']): boolean {
  return status === 'Pending' || status === 'Pending Med Cert';
}

function statusTextClass(status: LeaveRequest['status']): string {
  if (status === 'Approved') return 'text-emerald-700';
  if (status === 'Rejected') return 'text-red-700';
  return 'text-amber-800';
}

function shortDisplayName(encryptedOrPlain: string): string {
  const plain = cipherService.decryptName(encryptedOrPlain).trim();
  if (!plain) return 'Staff';
  const parts = plain.split(/\s+/);
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1][0]}.`;
}

function formatReadableDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1)).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC'
  });
}

export const LeaveCalendarPanel: React.FC<LeaveCalendarPanelProps> = ({
  leaves,
  staff,
  locations,
  onRefresh
}) => {
  const { user } = useAuth();
  const canActOnLeaves = Boolean(user && (user.role === 'HR' || user.role === 'Admin'));

  const todayIso = todayManilaIso();
  const [todayYear, todayMonthNum] = todayIso.split('-').map(Number);

  const [year, setYear] = useState<number>(todayYear);
  const [month, setMonth] = useState<number>((todayMonthNum ?? 1) - 1);
  const [selectedDate, setSelectedDate] = useState<string>(todayIso);
  const [branchFilter, setBranchFilter] = useState<string>('ALL');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [busyId, setBusyId] = useState<string | null>(null);

  const staffById = useMemo(() => {
    const map = new Map<string, Staff>();
    for (const s of staff) map.set(s.emp_id, s);
    return map;
  }, [staff]);

  const branchOptions = useMemo(() => {
    const set = new Set<string>([
      ...locations.map((l) => l.name),
      ...staff.map((s) => s.branch)
    ]);
    return Array.from(set).filter(Boolean).sort();
  }, [locations, staff]);

  const filteredLeaves = useMemo(() => {
    return leaves.filter((lv) => {
      const emp = staffById.get(lv.emp_id);
      if (branchFilter !== 'ALL' && emp?.branch !== branchFilter) return false;
      if (typeFilter !== 'ALL' && lv.type !== typeFilter) return false;
      if (statusFilter === 'PENDING_ANY' && !isPendingStatus(lv.status)) return false;
      if (
        statusFilter !== 'ALL' &&
        statusFilter !== 'PENDING_ANY' &&
        lv.status !== statusFilter
      ) {
        return false;
      }
      return true;
    });
  }, [leaves, staffById, branchFilter, typeFilter, statusFilter]);

  const calendarCells = useMemo(() => buildCalendarMonthGrid(year, month), [year, month]);

  // Index filtered leaves by YYYY-MM-DD for the displayed month (and adjacent visible cells)
  const leavesByDate = useMemo(() => {
    const map = new Map<string, LeaveRequest[]>();
    const prevDt = new Date(Date.UTC(year, month - 1, 1));
    const nextDt = new Date(Date.UTC(year, month + 1, 1));
    const targetMonths: Array<[number, number]> = [
      [prevDt.getUTCFullYear(), prevDt.getUTCMonth()],
      [year, month],
      [nextDt.getUTCFullYear(), nextDt.getUTCMonth()]
    ];

    for (const lv of filteredLeaves) {
      const dateSet = new Set<string>();
      for (const [y, m] of targetMonths) {
        for (const d of expandLeaveDatesInMonth(lv, y, m)) {
          dateSet.add(d);
        }
      }
      for (const d of dateSet) {
        const list = map.get(d);
        if (list) list.push(lv);
        else map.set(d, [lv]);
      }
    }

    for (const list of map.values()) {
      list.sort(
        (a, b) =>
          statusSortRank(a.status) - statusSortRank(b.status) ||
          a.emp_id.localeCompare(b.emp_id)
      );
    }
    return map;
  }, [filteredLeaves, year, month]);

  const monthStats = useMemo(() => {
    const seen = new Set<string>();
    let pending = 0;
    let approved = 0;
    let rejected = 0;
    const prefix = `${year}-${String(month + 1).padStart(2, '0')}-`;
    for (const [dateKey, list] of leavesByDate.entries()) {
      if (!dateKey.startsWith(prefix)) continue;
      for (const lv of list) {
        if (seen.has(lv.id)) continue;
        seen.add(lv.id);
        if (isPendingStatus(lv.status)) pending++;
        else if (lv.status === 'Approved') approved++;
        else rejected++;
      }
    }
    return { total: seen.size, pending, approved, rejected };
  }, [leavesByDate, year, month]);

  const selectedDayLeaves = useMemo(() => {
    // Also cover dates outside the 3-month window if user somehow jumped
    const fromMap = leavesByDate.get(selectedDate);
    if (fromMap) return fromMap;
    return filteredLeaves
      .filter((lv) => {
        const end = lv.end_date && lv.end_date >= lv.start_date ? lv.end_date : lv.start_date;
        return lv.start_date <= selectedDate && end >= selectedDate;
      })
      .sort(
        (a, b) =>
          statusSortRank(a.status) - statusSortRank(b.status) ||
          a.emp_id.localeCompare(b.emp_id)
      );
  }, [leavesByDate, filteredLeaves, selectedDate]);

  const selectedDayBranchImpact = useMemo(() => {
    const counts = new Map<string, number>();
    for (const lv of selectedDayLeaves) {
      const br = staffById.get(lv.emp_id)?.branch ?? 'Unassigned';
      counts.set(br, (counts.get(br) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [selectedDayLeaves, staffById]);

  const selectedDayStatusCounts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let rejected = 0;
    for (const lv of selectedDayLeaves) {
      if (isPendingStatus(lv.status)) pending++;
      else if (lv.status === 'Approved') approved++;
      else rejected++;
    }
    return { pending, approved, rejected };
  }, [selectedDayLeaves]);

  const shiftMonth = (delta: number) => {
    const next = new Date(Date.UTC(year, month + delta, 1));
    setYear(next.getUTCFullYear());
    setMonth(next.getUTCMonth());
  };

  const jumpToToday = () => {
    setYear(todayYear);
    setMonth((todayMonthNum ?? 1) - 1);
    setSelectedDate(todayIso);
  };

  const handleDecision = async (lv: LeaveRequest, decision: 'Approved' | 'Rejected') => {
    if (!canActOnLeaves) return;
    setBusyId(lv.id);
    try {
      const emp = staffById.get(lv.emp_id);
      const deductDays =
        lv.status !== 'Approved' && decision === 'Approved'
          ? calculateLeavePtoDeduction(lv)
          : 0;
      const nextBalance =
        emp && deductDays > 0 ? applyPtoDeduction(emp.pto_balance, deductDays) : null;

      const res = await repos.leaves.update('id', lv.id, {
        status: decision,
        hr_note:
          decision === 'Approved'
            ? deductDays > 0
              ? `Approved by ${user?.displayName ?? 'HR'} via Leave Calendar (-${deductDays}d PTO)`
              : `Approved by ${user?.displayName ?? 'HR'} via Leave Calendar`
            : `Rejected by ${user?.displayName ?? 'HR'} via Leave Calendar`
      });
      if (!res.success) {
        await Swal.fire({
          icon: 'error',
          title: 'Could Not Update Leave Request',
          text: res.error ?? 'Permission denied.',
          confirmButtonColor: '#1C0F0A'
        });
        return;
      }

      if (emp && deductDays > 0 && nextBalance !== null) {
        await repos.staff.update('emp_id', emp.emp_id, { pto_balance: nextBalance });
      }
      await onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="coffee-card p-6 space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-heading text-lg font-bold flex items-center gap-2 text-espresso">
            <CalendarDays className="h-5 w-5 text-caramel" /> Leave Requests Calendar
          </h2>
          <p className="text-xs text-roast/70 mt-0.5 tabular-nums">
            {MONTHS[month]} {year}: <strong className="text-espresso">{monthStats.total}</strong> request{monthStats.total === 1 ? '' : 's'}
            {' · '}
            <span className="font-semibold text-amber-800">{monthStats.pending} Pending</span>
            {' · '}
            <span className="font-semibold text-emerald-700">{monthStats.approved} Approved</span>
            {' · '}
            <span className="font-semibold text-red-700">{monthStats.rejected} Rejected</span>
          </p>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter leave calendar by branch"
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
            className="input-field w-auto min-h-[38px] text-xs"
          >
            <option value="ALL">All Branches</option>
            {branchOptions.map((b) => (
              <option key={b} value={b}>{b}</option>
            ))}
          </select>

          <select
            aria-label="Filter leave calendar by type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as TypeFilter)}
            className="input-field w-auto min-h-[38px] text-xs"
          >
            <option value="ALL">All Leave Types</option>
            <option value="Vacation">Vacation (VL)</option>
            <option value="Sick">Sick (SL)</option>
            <option value="Unplanned">Unplanned</option>
            <option value="Emergency">Emergency</option>
            <option value="Flexi-Shift">Flexi-Shift</option>
            <option value="Schedule Request">Schedule Request</option>
          </select>

          <select
            aria-label="Filter leave calendar by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
            className="input-field w-auto min-h-[38px] text-xs"
          >
            <option value="ALL">All Statuses</option>
            <option value="PENDING_ANY">All Pending</option>
            <option value="Pending">Pending</option>
            <option value="Pending Med Cert">Pending Med Cert</option>
            <option value="Approved">Approved</option>
            <option value="Rejected">Rejected</option>
          </select>
        </div>
      </div>

      {/* Month Navigation + Legend */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => shiftMonth(-1)}
            aria-label="Previous leave month"
            className="inline-flex items-center justify-center rounded-xl border border-stone-200 bg-white h-9 w-9 text-roast hover:border-caramel hover:text-caramel transition-colors"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="font-heading text-sm font-bold text-espresso min-w-[140px] text-center tabular-nums">
            {MONTHS[month]} {year}
          </span>
          <button
            type="button"
            onClick={() => shiftMonth(1)}
            aria-label="Next leave month"
            className="inline-flex items-center justify-center rounded-xl border border-stone-200 bg-white h-9 w-9 text-roast hover:border-caramel hover:text-caramel transition-colors"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={jumpToToday}
            className="btn-ghost text-xs min-h-[36px] px-3 whitespace-nowrap shrink-0"
          >
            Today
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-roast/75">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-amber-600" aria-hidden="true" /> Pending
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" aria-hidden="true" /> Approved
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-red-600" aria-hidden="true" /> Rejected
          </span>
        </div>
      </div>

      {/* Master-Detail Split: Fixed-Height Grid (Left) + Selected-Day Inspector (Right) */}
      <div className="grid gap-5 lg:grid-cols-[1.45fr_1fr] items-start">
        {/* Left: Fixed-Height Anti-Scatter Calendar Grid */}
        <div className="overflow-x-auto">
          <div className="min-w-[540px] rounded-2xl border border-stone-200 overflow-hidden bg-stone-200">
            <div className="grid grid-cols-7 gap-px bg-stone-200">
              {DAY_HEADERS.map((d) => (
                <div
                  key={d}
                  className="bg-latte/60 py-2 px-2 text-center text-[11px] font-bold uppercase tracking-wider text-roast/70"
                >
                  {d}
                </div>
              ))}

              {calendarCells.map((cell) => {
                const dayLeaves = leavesByDate.get(cell.date) ?? [];
                const total = dayLeaves.length;
                const pendingCnt = dayLeaves.filter((l) => isPendingStatus(l.status)).length;
                const approvedCnt = dayLeaves.filter((l) => l.status === 'Approved').length;
                const rejectedCnt = dayLeaves.filter((l) => l.status === 'Rejected').length;
                const isToday = cell.date === todayIso;
                const isSelected = cell.date === selectedDate;

                const cellBg = !cell.inMonth
                  ? 'bg-stone-50/75 text-roast/35'
                  : pendingCnt > 0
                    ? 'bg-amber-50/45 hover:bg-amber-50/80'
                    : approvedCnt > 0
                      ? 'bg-emerald-50/35 hover:bg-emerald-50/70'
                      : 'bg-white hover:bg-latte/25';

                return (
                  <button
                    key={cell.date}
                    type="button"
                    onClick={() => setSelectedDate(cell.date)}
                    className={`h-[86px] overflow-hidden p-1.5 text-left flex flex-col justify-between transition-colors ${cellBg} ${
                      isSelected ? 'ring-2 ring-inset ring-caramel' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 shrink-0">
                      <span
                        className={`inline-flex h-5 w-5 items-center justify-center rounded-full font-mono text-[11px] font-bold tabular-nums ${
                          isToday
                            ? 'bg-espresso text-canvasLight'
                            : cell.inMonth
                              ? 'text-espresso'
                              : 'text-roast/40'
                        }`}
                      >
                        {cell.day}
                      </span>
                      {total > 0 && (
                        <span
                          className={`font-mono text-[10px] font-bold tabular-nums ${
                            pendingCnt > 0 ? 'text-amber-800' : approvedCnt > 0 ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {total}
                        </span>
                      )}
                    </div>

                    {/* Strictly max 2 single-line rows inside cell so 5+ requests never stretch the grid */}
                    {total === 0 ? (
                      <span className="text-[10px] text-roast/25">&nbsp;</span>
                    ) : total <= 2 ? (
                      <div className="space-y-0.5 min-w-0">
                        {dayLeaves.map((lv) => {
                          const emp = staffById.get(lv.emp_id);
                          const code = formatLeaveCode(lv.type);
                          return (
                            <p
                              key={lv.id}
                              className={`truncate text-[10px] font-semibold leading-tight ${statusTextClass(lv.status)}`}
                            >
                              {code} · {emp ? shortDisplayName(emp.name) : lv.emp_id}
                            </p>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="space-y-0.5 min-w-0">
                        {pendingCnt > 0 ? (
                          <p className="truncate text-[10px] font-bold leading-tight text-amber-800 tabular-nums">
                            {pendingCnt} Pending
                            {approvedCnt > 0 ? ` · ${approvedCnt} Appr` : ''}
                          </p>
                        ) : approvedCnt > 0 ? (
                          <p className="truncate text-[10px] font-bold leading-tight text-emerald-700 tabular-nums">
                            {approvedCnt} Approved
                            {rejectedCnt > 0 ? ` · ${rejectedCnt} Rej` : ''}
                          </p>
                        ) : (
                          <p className="truncate text-[10px] font-bold leading-tight text-red-700 tabular-nums">
                            {rejectedCnt} Rejected
                          </p>
                        )}
                        <p className="truncate text-[10px] font-semibold leading-tight text-roast/75 tabular-nums">
                          +{total} total · Click to view
                        </p>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: Focused Selected-Day Inspector Panel (handles 5+ same-day requests cleanly) */}
        <div className="rounded-2xl border border-stone-200 bg-latte/25 p-4 flex flex-col gap-3">
          <div className="border-b border-stone-200 pb-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-heading text-sm font-bold text-espresso">
                {formatReadableDate(selectedDate)}
              </h3>
              <span className="font-mono text-xs font-bold text-roast/70 tabular-nums">
                {selectedDayLeaves.length} {selectedDayLeaves.length === 1 ? 'request' : 'requests'}
              </span>
            </div>

            {selectedDayLeaves.length > 0 && (
              <div className="mt-1.5 space-y-1 text-xs">
                <p className="text-roast/75 tabular-nums">
                  {selectedDayStatusCounts.pending > 0 && (
                    <span className="font-semibold text-amber-800">{selectedDayStatusCounts.pending} Pending</span>
                  )}
                  {selectedDayStatusCounts.pending > 0 && (selectedDayStatusCounts.approved > 0 || selectedDayStatusCounts.rejected > 0) && ' · '}
                  {selectedDayStatusCounts.approved > 0 && (
                    <span className="font-semibold text-emerald-700">{selectedDayStatusCounts.approved} Approved</span>
                  )}
                  {selectedDayStatusCounts.approved > 0 && selectedDayStatusCounts.rejected > 0 && ' · '}
                  {selectedDayStatusCounts.rejected > 0 && (
                    <span className="font-semibold text-red-700">{selectedDayStatusCounts.rejected} Rejected</span>
                  )}
                </p>
                {selectedDayBranchImpact.length > 0 && (
                  <p className="text-[11px] text-roast/65 tabular-nums">
                    Branch coverage impact:{' '}
                    {selectedDayBranchImpact.map(([br, cnt]) => `${br} (${cnt})`).join(' · ')}
                  </p>
                )}
              </div>
            )}
          </div>

          {selectedDayLeaves.length === 0 ? (
            <div className="py-10 text-center text-xs text-roast/60">
              No leave requests scheduled for {selectedDate}. Click any highlighted date to inspect requests.
            </div>
          ) : (
            <div className="max-h-[460px] overflow-y-auto space-y-2.5 pr-1">
              {selectedDayLeaves.map((lv) => {
                const emp = staffById.get(lv.emp_id);
                const code = formatLeaveCode(lv.type);
                const pending = isPendingStatus(lv.status);
                const multiDay = lv.end_date && lv.end_date > lv.start_date;

                return (
                  <div
                    key={lv.id}
                    className={`rounded-xl border bg-white p-3 space-y-2 ${
                      pending
                        ? 'border-amber-300/90'
                        : lv.status === 'Approved'
                          ? 'border-emerald-200'
                          : 'border-stone-200'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-espresso truncate">
                          {emp ? <PlainName value={emp.name} /> : lv.emp_id}
                        </p>
                        <p className="text-[11px] text-roast/65 truncate">
                          <span className="font-mono">{lv.emp_id}</span>
                          {emp ? ` · ${emp.role} · ${emp.branch}` : ''}
                        </p>
                      </div>
                      <span className={`text-[11px] font-bold whitespace-nowrap shrink-0 ${statusTextClass(lv.status)}`}>
                        {lv.status}
                      </span>
                    </div>

                    <div className="text-xs text-roast/85 space-y-0.5">
                      <p className="font-semibold text-espresso">
                        {code} · {lv.type}
                        {lv.type === 'Schedule Request' ? ` (${lv.duration})` : lv.duration !== 'Full' ? ` (${lv.duration})` : ''}
                      </p>
                      <p className="font-mono text-[11px] text-roast/65 tabular-nums">
                        {multiDay ? `${lv.start_date} → ${lv.end_date}` : lv.start_date}
                        {lv.is_paid ? ' · Paid' : ''}
                      </p>
                      {emp && pending && (() => {
                        const impact = previewLeavePtoImpact(emp.pto_balance, lv);
                        if (impact.deductDays <= 0) return null;
                        return (
                          <p
                            className={`text-[11px] font-semibold tabular-nums ${
                              impact.wouldOverdraft ? 'text-red-700' : 'text-caramel'
                            }`}
                          >
                            {impact.wouldOverdraft
                              ? `PTO Overdraft: needs ${impact.deductDays}d (avail ${impact.currentBalance}d)`
                              : `PTO Deduction: -${impact.deductDays}d (${impact.currentBalance}d → ${impact.projectedBalance}d)`}
                          </p>
                        );
                      })()}
                      {lv.reason && <p className="text-xs text-roast/75">{lv.reason}</p>}
                      {lv.hr_note && <p className="text-[11px] text-roast/55 italic">HR Note: {lv.hr_note}</p>}
                    </div>

                    {pending && canActOnLeaves && (
                      <div className="flex items-center justify-end gap-2 pt-1 border-t border-stone-100">
                        <button
                          type="button"
                          disabled={busyId === lv.id}
                          onClick={() => handleDecision(lv, 'Rejected')}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50 whitespace-nowrap"
                        >
                          <X className="h-3.5 w-3.5" /> Reject
                        </button>
                        <button
                          type="button"
                          disabled={busyId === lv.id}
                          onClick={() => handleDecision(lv, 'Approved')}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
                        >
                          <Check className="h-3.5 w-3.5" /> {busyId === lv.id ? 'Saving...' : 'Approve'}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
