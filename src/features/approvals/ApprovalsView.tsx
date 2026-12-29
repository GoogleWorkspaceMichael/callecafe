import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  CalendarClock,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  ShieldCheck,
  Users,
  X
} from 'lucide-react';
import Swal from 'sweetalert2';
import { useAuth } from '../../context/AuthContext';
import { ENV } from '../../config/env';
import {
  APPROVAL_LANE_META,
  approvalLaneForAction,
  approvalLanesForAction,
  canRoleViewApproval,
  getAccessibleApprovalLanes,
  requiredSignaturesFor,
  type ApprovalLane
} from '../../config/constants';
import { approvalRegistry, cipherService, repos, supabaseClient } from '../../di/container';
import { formatManilaTime } from '../../core/utils/timeFormat';
import {
  parseSchedulePublishPayload,
  type SchedulePublishPayload
} from '../../domain/approvals/ScheduleApprovalHelper';
import {
  parseEarlyOutFullPayPayload,
  parseShiftInvalidatePayload
} from '../../domain/attendance/ShiftLogHelper';
import { parsePayrollCutoffPayload } from '../../domain/payroll/FinancePayrollHelper';
import { previewLeavePtoImpact } from '../../domain/hr/TenurePtoEngine';
import { formatMinutesDuration } from '../../domain/attendance/DailyFloorStatusHelper';
import { weekdayOfIso } from '../../domain/scheduling/AutoScheduleEngine';
import { classifyShiftBand, formatShiftBandLabel } from '../../domain/scheduling/ShiftRuleValidator';
import type { ApprovalRecord, LeaveRequest, Location, Shift, ShiftLog, Staff } from '../../types/database.types';
import { PunchPhotoAuditModal } from '../../components/PunchPhotoAuditModal';
import { CardListSkeleton } from '../../components/Skeleton';
import { TableAccessBanner, extractLoadErrorMessage } from '../../components/TableAccessBanner';

type StatusFilter = 'Pending' | 'Approved' | 'Rejected' | 'All';

const LANE_ICONS: Record<ApprovalLane, React.ComponentType<{ className?: string }>> = {
  scheduling: CalendarClock,
  finance: Banknote,
  hr: Users,
  general: ShieldCheck
};

function formatActionLabel(actionType: string): string {
  return actionType.replace(/_/g, ' ');
}

function formatShortDate(iso: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return iso || '—';
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1)).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC'
  });
}

function formatCreatedAt(iso?: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Manila'
  });
}

function groupShiftsByDate(shifts: Shift[]): Array<{ date: string; shifts: Shift[] }> {
  const map = new Map<string, Shift[]>();
  for (const s of shifts) {
    const list = map.get(s.date) ?? [];
    list.push(s);
    map.set(s.date, list);
  }
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, list]) => ({
      date,
      shifts: [...list].sort((a, b) => a.start_time.localeCompare(b.start_time) || a.role.localeCompare(b.role))
    }));
}

function statusDisplay(rec: ApprovalRecord): { label: string; toneClass: string } {
  if (rec.status === 'Approved') {
    return {
      label: rec.action_type === 'PUBLISH_SCHEDULE' ? 'Published' : 'Approved',
      toneClass: 'text-emerald-700'
    };
  }
  if (rec.status === 'Rejected') {
    return { label: 'Rejected', toneClass: 'text-red-700' };
  }
  return {
    label: rec.action_type === 'PUBLISH_SCHEDULE' ? 'Pending Co-Sign' : 'Pending',
    toneClass: 'text-amber-800'
  };
}

export const ApprovalsView: React.FC = () => {
  const { user } = useAuth();
  const [items, setItems] = useState<ApprovalRecord[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [shiftLogs, setShiftLogs] = useState<ShiftLog[]>([]);
  const [staffList, setStaffList] = useState<Staff[]>([]);
  const [leavesList, setLeavesList] = useState<LeaveRequest[]>([]);
  const [auditModalLog, setAuditModalLog] = useState<ShiftLog | null>(null);
  const [loadErrors, setLoadErrors] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [initialLoaded, setInitialLoaded] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const accessibleLanes = useMemo(
    () => getAccessibleApprovalLanes(user?.role),
    [user?.role]
  );

  const [activeLane, setActiveLane] = useState<ApprovalLane>(accessibleLanes[0] ?? 'scheduling');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('Pending');
  const [branchFilter, setBranchFilter] = useState<string>('ALL');
  const [expandedPreviews, setExpandedPreviews] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (accessibleLanes.length > 0 && !accessibleLanes.includes(activeLane)) {
      setActiveLane(accessibleLanes[0]);
    }
  }, [accessibleLanes, activeLane]);

  const load = async () => {
    setLoading(true);
    try {
      const canInspectPhotos = Boolean(user && (user.role === 'HR' || user.role === 'Admin' || user.role === 'Finance' || user.role === 'Head Finance'));
      const [aprRes, locRes, logRes, staffRes, lvRes] = await Promise.allSettled([
        repos.approvals.list(),
        repos.locations.list(),
        canInspectPhotos ? repos.shiftLogs.list() : Promise.resolve([] as ShiftLog[]),
        repos.staff.list(),
        repos.leaves.list()
      ]);
      const errors: string[] = [];
      if (aprRes.status === 'fulfilled') {
        const authorized = aprRes.value
          .filter((a) => Boolean(user && canRoleViewApproval(user.role, a.action_type)))
          .sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''));
        setItems(authorized);
      } else {
        errors.push(extractLoadErrorMessage('hr_approvals', aprRes.reason));
      }
      if (locRes.status === 'fulfilled') {
        setLocations(locRes.value);
      }
      if (logRes.status === 'fulfilled') {
        setShiftLogs(logRes.value);
      }
      if (staffRes.status === 'fulfilled') {
        setStaffList(staffRes.value);
      }
      if (lvRes.status === 'fulfilled') {
        setLeavesList(lvRes.value);
      }
      setLoadErrors(errors);
    } finally {
      setLoading(false);
      setInitialLoaded(true);
    }
  };

  useEffect(() => {
    load();
  }, [user?.role]);

  // Map every employee_id to their decrypted full display name so Approvals never show raw IDs
  const staffNameByEmpId = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of staffList) {
      const plain = cipherService.decryptName(s.name) || s.emp_id;
      map.set(s.emp_id, plain);
      map.set(s.emp_id.toUpperCase(), plain);
    }
    if (user) {
      map.set(user.emp_id, user.displayName);
      map.set(user.emp_id.toUpperCase(), user.displayName);
    }
    return map;
  }, [staffList, user]);

  const resolveStaffName = (empIdOrValue: string | null | undefined, fallbackName?: string | null): string => {
    const raw = (empIdOrValue ?? '').trim();
    if (raw) {
      const matched = staffNameByEmpId.get(raw) ?? staffNameByEmpId.get(raw.toUpperCase());
      if (matched) return matched;
    }
    if (fallbackName && fallbackName.trim()) {
      const fb = fallbackName.trim();
      const matchedFb = staffNameByEmpId.get(fb) ?? staffNameByEmpId.get(fb.toUpperCase());
      if (matchedFb) return matchedFb;
      return cipherService.decryptName(fb);
    }
    return raw ? cipherService.decryptName(raw) : 'Employee';
  };

  const formatTargetInfoWithNames = (rec: ApprovalRecord): string => {
    const inv = rec.action_type === 'SHIFT_INVALIDATE' ? parseShiftInvalidatePayload(rec.payload) : null;
    if (inv) {
      const empName = resolveStaffName(inv.emp_id, inv.employee_name);
      return `Invalidate ${inv.date} Punch — ${empName}${inv.branch ? ` (${inv.branch})` : ''}`;
    }
    const eo = rec.action_type === 'EARLY_OUT_FULL_PAY' ? parseEarlyOutFullPayPayload(rec.payload) : null;
    if (eo) {
      const empName = resolveStaffName(eo.emp_id, eo.employee_name);
      return `Early Logout Full-Pay — ${empName} (${eo.date}${eo.branch ? ` · ${eo.branch}` : ''})`;
    }
    let text = rec.target_info;
    // Replace any raw employee_id codes embedded in generic target_info strings with the employee's full name
    for (const s of staffList) {
      if (!s.emp_id || !text.includes(s.emp_id)) continue;
      const fullName = staffNameByEmpId.get(s.emp_id) ?? s.emp_id;
      if (text.includes(fullName)) {
        text = text.replace(`(${s.emp_id})`, '').replace(`${s.emp_id} · `, '').replace(` · ${s.emp_id}`, '').replace(s.emp_id, '');
      } else {
        text = text.split(s.emp_id).join(fullName);
      }
    }
    return text.replace(/\s{2,}/g, ' ').trim();
  };

  // Pending counts per authorized lane for clean tab badges (EARLY_OUT_FULL_PAY counts in BOTH Finance & HR)
  const pendingCountByLane = useMemo(() => {
    const counts: Record<ApprovalLane, number> = {
      scheduling: 0,
      finance: 0,
      hr: 0,
      general: 0
    };
    for (const rec of items) {
      if (rec.status !== 'Pending') continue;
      for (const lane of approvalLanesForAction(rec.action_type)) {
        counts[lane]++;
      }
      counts.general++;
    }
    return counts;
  }, [items]);

  // Branch filter options derived from locations + any branch present in schedule drafts
  const branchOptions = useMemo(() => {
    const set = new Set<string>(locations.map((l) => l.name));
    for (const rec of items) {
      const parsed = parseSchedulePublishPayload(rec.payload);
      if (parsed?.branch) set.add(parsed.branch);
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [locations, items]);

  // Records inside the currently selected lane
  const laneItems = useMemo(() => {
    return items.filter((rec) => {
      if (activeLane === 'general') return true;
      return approvalLanesForAction(rec.action_type).includes(activeLane);
    });
  }, [items, activeLane]);

  const statusCounts = useMemo(() => {
    const counts: Record<StatusFilter, number> = { Pending: 0, Approved: 0, Rejected: 0, All: laneItems.length };
    for (const rec of laneItems) {
      if (rec.status === 'Pending') counts.Pending++;
      else if (rec.status === 'Approved') counts.Approved++;
      else if (rec.status === 'Rejected') counts.Rejected++;
    }
    return counts;
  }, [laneItems]);

  const showBranchFilter = activeLane === 'scheduling' || activeLane === 'general';

  const visibleItems = useMemo(() => {
    return laneItems.filter((rec) => {
      if (statusFilter !== 'All' && rec.status !== statusFilter) return false;
      if (showBranchFilter && branchFilter !== 'ALL') {
        const parsed = parseSchedulePublishPayload(rec.payload);
        if (parsed) return parsed.branch === branchFilter;
        const payloadBranch = typeof rec.payload?.branch === 'string' ? rec.payload.branch : '';
        if (payloadBranch) return payloadBranch === branchFilter;
        return rec.target_info.toLowerCase().includes(branchFilter.toLowerCase());
      }
      return true;
    });
  }, [laneItems, statusFilter, showBranchFilter, branchFilter]);

  const sign = async (rec: ApprovalRecord) => {
    if (!user) return;
    if (rec.approved_by.includes(user.emp_id)) {
      await Swal.fire({
        icon: 'info',
        title: 'Already Signed',
        text: 'A different authorized approver must provide the co-signature.',
        confirmButtonColor: '#1C0F0A'
      });
      return;
    }

    const required = requiredSignaturesFor(rec.action_type);
    const isSchedule = rec.action_type === 'PUBLISH_SCHEDULE';
    const isInvalidation = rec.action_type === 'SHIFT_INVALIDATE';
    const isEarlyOut = rec.action_type === 'EARLY_OUT_FULL_PAY';
    const parsedSchedule = isSchedule ? parseSchedulePublishPayload(rec.payload) : null;
    const parsedInvalidation = isInvalidation ? parseShiftInvalidatePayload(rec.payload) : null;
    const parsedEarlyOut = isEarlyOut ? parseEarlyOutFullPayPayload(rec.payload) : null;
    const invEmpName = parsedInvalidation
      ? resolveStaffName(parsedInvalidation.emp_id, parsedInvalidation.employee_name)
      : '';
    const eoEmpName = parsedEarlyOut
      ? resolveStaffName(parsedEarlyOut.emp_id, parsedEarlyOut.employee_name)
      : '';

    setBusyId(rec.id);
    try {
      if (!ENV.IS_DEMO_MODE && supabaseClient) {
        const { data, error } = await supabaseClient.rpc('co_sign_approval', { p_approval_id: rec.id });
        if (error) {
          await Swal.fire({
            icon: 'error',
            title: 'Co-Sign Refused',
            text: error.message,
            confirmButtonColor: '#1C0F0A'
          });
          return;
        }
        const status = (data as { status?: string } | null)?.status ?? 'Pending';
        const signatures = (data as { signatures?: number } | null)?.signatures ?? 0;
        const needed = (data as { required?: number } | null)?.required ?? required;
        await Swal.fire({
          icon: 'success',
          title:
            status === 'Approved'
              ? isSchedule
                ? 'Schedule Published Live'
                : isInvalidation
                ? 'Day Invalidated & Excluded from Payroll'
                : isEarlyOut
                ? 'Full-Day Pay Approved'
                : 'Approved & Executed'
              : 'Signature Recorded',
          text:
            status === 'Approved'
              ? isSchedule && parsedSchedule
                ? `${parsedSchedule.branch} (${parsedSchedule.shift_count} shifts) reached ${needed}/${needed} signatures and is now live.`
                : isInvalidation && parsedInvalidation
                ? `${invEmpName} (${parsedInvalidation.date}) reached ${needed}/${needed} HR signatures and is now excluded from payroll.`
                : isEarlyOut && parsedEarlyOut
                ? `${eoEmpName} (${parsedEarlyOut.date}) reached ${needed}/${needed} Finance/HR signatures and will receive full-day payment.`
                : `${formatActionLabel(rec.action_type)} reached ${needed}/${needed} signatures and executed on the server.`
              : `${signatures}/${needed} signatures complete.`,
          confirmButtonColor: '#1C0F0A'
        });
        await load();
        return;
      }

      const updatedSigs = [...rec.approved_by, user.emp_id];
      if (updatedSigs.length >= required) {
        await repos.approvals.update('id', rec.id, { approved_by: updatedSigs });
        const handler = approvalRegistry.getHandler(rec.action_type);
        await handler.execute(
          { ...rec, approved_by: updatedSigs },
          { approverEmpId: user.emp_id, approverName: user.displayName }
        );
        await Swal.fire({
          icon: 'success',
          title: isSchedule
            ? 'Schedule Published Live'
            : isInvalidation
            ? 'Day Invalidated & Excluded from Payroll'
            : isEarlyOut
            ? 'Full-Day Pay Approved'
            : 'Approved & Executed',
          text:
            isSchedule && parsedSchedule
              ? `${parsedSchedule.branch} (${parsedSchedule.shift_count} shifts) reached ${required}/${required} signatures and is now live.`
              : isInvalidation && parsedInvalidation
              ? `${invEmpName} (${parsedInvalidation.date}) reached ${required}/${required} HR signatures and is now excluded from payroll.`
              : isEarlyOut && parsedEarlyOut
              ? `${eoEmpName} (${parsedEarlyOut.date}) reached ${required}/${required} Finance/HR signatures and will receive full-day payment.`
              : `${formatActionLabel(rec.action_type)} reached ${required}/${required} signatures and executed.`,
          confirmButtonColor: '#1C0F0A'
        });
      } else {
        await repos.approvals.update('id', rec.id, { approved_by: updatedSigs });
        await Swal.fire({
          icon: 'success',
          title: 'Signature Recorded',
          text: `${updatedSigs.length}/${required} signatures complete.`,
          confirmButtonColor: '#1C0F0A'
        });
      }
      await load();
    } finally {
      setBusyId(null);
    }
  };

  const reject = async (rec: ApprovalRecord, isWithdraw = false) => {
    const confirm = await Swal.fire({
      icon: 'warning',
      title: isWithdraw ? 'Withdraw this draft?' : 'Reject this request?',
      text: formatTargetInfoWithNames(rec),
      showCancelButton: true,
      confirmButtonText: isWithdraw ? 'Withdraw Draft' : 'Reject',
      confirmButtonColor: '#B91C1C'
    });
    if (!confirm.isConfirmed) return;

    setBusyId(rec.id);
    try {
      if (!ENV.IS_DEMO_MODE && supabaseClient) {
        const { error } = await supabaseClient.rpc('reject_approval', { p_approval_id: rec.id });
        if (error) {
          await Swal.fire({
            icon: 'error',
            title: isWithdraw ? 'Withdraw Refused' : 'Reject Refused',
            text: error.message,
            confirmButtonColor: '#1C0F0A'
          });
          return;
        }
      } else {
        await repos.approvals.update('id', rec.id, { status: 'Rejected' });
      }
      await load();
    } finally {
      setBusyId(null);
    }
  };

  const toggleShiftPreview = (id: string) => {
    setExpandedPreviews((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const laneMeta = APPROVAL_LANE_META[activeLane];

  if (accessibleLanes.length === 0) {
    return (
      <div className="coffee-card p-6 text-sm text-roast/75">
        Your current role ({user?.role ?? 'Staff'}) does not have access to approval queues.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <TableAccessBanner errors={loadErrors} onRetry={load} />

      {/* Separated Concern Lane Navigation Bar */}
      <section className="coffee-card p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-heading text-lg font-bold text-espresso">
              {laneMeta.label} Queue
            </h2>
            <p className="text-xs text-roast/70 mt-0.5">
              {laneMeta.description} Signed in as <strong className="text-espresso">{user?.role}</strong> · 2 unique signatures required.
            </p>
          </div>
          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="btn-ghost text-xs min-h-[40px] whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>

        {/* Dedicated Lane Tabs — strictly filtered to lanes this role is authorized to access */}
        <div className="flex flex-wrap gap-2 pt-2 border-t border-stone-200" role="tablist" aria-label="Approval lanes">
          {accessibleLanes.map((lane) => {
            const Icon = LANE_ICONS[lane];
            const selected = lane === activeLane;
            const pendingCount = pendingCountByLane[lane];
            return (
              <button
                key={lane}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => {
                  setActiveLane(lane);
                  if (lane !== 'scheduling' && lane !== 'general') setBranchFilter('ALL');
                }}
                className={`inline-flex items-center gap-2 rounded-xl px-3.5 min-h-[42px] text-xs font-bold transition whitespace-nowrap shrink-0 ${
                  selected
                    ? 'bg-espresso text-canvasLight shadow-sm'
                    : 'bg-latte/60 text-roast hover:bg-latte'
                }`}
              >
                <Icon className={`h-4 w-4 ${selected ? 'text-caramel' : 'text-roast/70'}`} />
                <span>{APPROVAL_LANE_META[lane].label}</span>
                <span
                  className={`tabular-nums text-[11px] font-extrabold ${
                    selected
                      ? 'text-caramel'
                      : pendingCount > 0
                      ? 'text-espresso'
                      : 'text-roast/50'
                  }`}
                >
                  ({pendingCount})
                </span>
              </button>
            );
          })}
        </div>

        {/* Lane Filter Controls: Status + Branch (for Scheduling / General) */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-stone-200/70">
          <div className="inline-flex flex-wrap rounded-xl border border-stone-200 bg-latte/40 p-1 gap-1 self-start">
            {(['Pending', 'Approved', 'Rejected', 'All'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold transition whitespace-nowrap shrink-0 tabular-nums ${
                  statusFilter === st
                    ? 'bg-espresso text-canvasLight'
                    : 'text-roast hover:bg-white/70'
                }`}
              >
                {st} ({statusCounts[st]})
              </button>
            ))}
          </div>

          {showBranchFilter && (
            <div className="flex items-center gap-2">
              <label htmlFor="approvals-branch-filter" className="text-xs font-semibold text-roast/70 whitespace-nowrap">
                Branch
              </label>
              <select
                id="approvals-branch-filter"
                value={branchFilter}
                onChange={(e) => setBranchFilter(e.target.value)}
                className="input-field w-auto text-xs min-h-[40px] py-1.5"
              >
                <option value="ALL">All Branches</option>
                {branchOptions.map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </select>
            </div>
          )}
        </div>
      </section>

      {/* Queue Items */}
      {!initialLoaded && loading ? (
        <CardListSkeleton count={4} columns={2} />
      ) : visibleItems.length === 0 ? (
        <section className="coffee-card p-8 text-center space-y-1">
          <p className="font-heading text-base font-bold text-espresso">
            No {statusFilter === 'All' ? '' : `${statusFilter.toLowerCase()} `}items in {laneMeta.label}
          </p>
          <p className="text-xs text-roast/65">
            {activeLane === 'scheduling'
              ? 'Submitted schedule drafts from Command Center will appear here for Manager+ co-sign.'
              : 'Items requiring your department authorization will appear here automatically.'}
          </p>
        </section>
      ) : (
        <div className={activeLane === 'scheduling' ? 'space-y-4' : 'grid gap-4 md:grid-cols-2'}>
          {visibleItems.map((rec) => {
            const required = requiredSignaturesFor(rec.action_type);
            const sigCount = rec.approved_by.length;
            const pct = Math.min(100, Math.round((sigCount / required) * 100));
            const alreadySigned = Boolean(user && rec.approved_by.includes(user.emp_id));
            const isSubmitter = Boolean(user && rec.requested_by === user.emp_id);
            const status = statusDisplay(rec);
            const isSchedule = rec.action_type === 'PUBLISH_SCHEDULE';
            const schedulePayload: SchedulePublishPayload | null = isSchedule
              ? parseSchedulePublishPayload(rec.payload)
              : null;
            const invalidationPayload =
              rec.action_type === 'SHIFT_INVALIDATE'
                ? parseShiftInvalidatePayload(rec.payload)
                : null;
            const earlyOutPayload =
              rec.action_type === 'EARLY_OUT_FULL_PAY'
                ? parseEarlyOutFullPayPayload(rec.payload)
                : null;
            const payrollCutoffPayload =
              rec.action_type === 'PAYROLL_CUTOFF'
                ? parsePayrollCutoffPayload(rec.payload)
                : null;
            const linkedShiftLog = invalidationPayload
              ? shiftLogs.find((l) => l.id === invalidationPayload.shift_log_id) ?? null
              : earlyOutPayload
              ? shiftLogs.find((l) => l.id === earlyOutPayload.shift_log_id) ?? null
              : null;
            const isExpanded = Boolean(expandedPreviews[rec.id]);
            const groupedShifts = schedulePayload && isExpanded
              ? groupShiftsByDate(schedulePayload.shifts)
              : [];
            const willExecuteOnSign = sigCount + 1 >= required;
            const isBusy = busyId === rec.id;
            const submitterDisplayName = resolveStaffName(rec.requested_by, rec.requested_by_name);
            const signerDisplayNames = rec.approved_by.map((id) => resolveStaffName(id));

            return (
              <article key={rec.id} className="coffee-card p-5 space-y-4">
                {/* Header */}
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-caramel">
                      {activeLane === 'general'
                        ? `${
                            rec.action_type === 'EARLY_OUT_FULL_PAY'
                              ? 'Finance & HR'
                              : APPROVAL_LANE_META[approvalLaneForAction(rec.action_type)].label
                          } · ${formatActionLabel(rec.action_type)}`
                        : formatActionLabel(rec.action_type)}
                    </p>
                    <h3 className="mt-1 font-heading text-base font-bold text-espresso">
                      {schedulePayload
                        ? `${schedulePayload.branch} · ${
                            schedulePayload.start_date === schedulePayload.end_date
                              ? formatShortDate(schedulePayload.start_date)
                              : `${formatShortDate(schedulePayload.start_date)} – ${formatShortDate(schedulePayload.end_date)}`
                          }`
                        : formatTargetInfoWithNames(rec)}
                    </h3>
                  </div>
                  <span className={`text-xs font-bold whitespace-nowrap shrink-0 ${status.toneClass}`}>
                    {status.label}
                  </span>
                </div>

                {/* Unboxed Metadata Row */}
                <p className="text-xs text-roast/75 tabular-nums leading-relaxed">
                  Submitted by <strong className="text-espresso">{submitterDisplayName}</strong>
                  {' · '}
                  {formatCreatedAt(rec.created_at)}
                  {schedulePayload && (
                    <>
                      {' · '}
                      <strong className="text-espresso">{schedulePayload.shift_count}</strong> shift{schedulePayload.shift_count === 1 ? '' : 's'}
                      {' · '}
                      {schedulePayload.num_days} day{schedulePayload.num_days === 1 ? '' : 's'}
                      {schedulePayload.unfilled_count > 0 && (
                        <span className="text-amber-800 font-semibold">
                          {' · '}
                          {schedulePayload.unfilled_count} unfilled
                        </span>
                      )}
                    </>
                  )}
                </p>

                {/* Signature Progress */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-semibold text-roast/80">
                    <span>
                      Co-Sign Progress
                      {signerDisplayNames.length > 0 && (
                        <span className="font-normal text-roast/60"> · Signed by {signerDisplayNames.join(', ')}</span>
                      )}
                    </span>
                    <span className="tabular-nums text-espresso">
                      {sigCount} / {required}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-latte">
                    <div
                      className="h-full rounded-full bg-caramel transition-all duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                {/* Schedule Draft Shift Preview Toggle */}
                {schedulePayload && (
                  <div className="pt-2 border-t border-stone-200 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => toggleShiftPreview(rec.id)}
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-espresso hover:text-caramel transition min-h-[36px]"
                      >
                        {isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                        {isExpanded ? 'Hide Shift Breakdown' : `Inspect Shifts (${schedulePayload.shifts.length})`}
                      </button>
                      {schedulePayload.unfilled_count > 0 && (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          {schedulePayload.unfilled_count} unfilled slot{schedulePayload.unfilled_count === 1 ? '' : 's'} noted
                        </span>
                      )}
                    </div>

                    {isExpanded && (
                      <div className="divide-y divide-stone-200 border-t border-stone-200 pt-2">
                        {groupedShifts.length === 0 ? (
                          <p className="py-2 text-xs text-roast/60">
                            No individual shift rows attached to this draft payload.
                          </p>
                        ) : (
                          groupedShifts.map((dayGroup) => (
                            <div key={dayGroup.date} className="py-2.5 space-y-1.5">
                              <p className="text-xs font-bold text-espresso tabular-nums">
                                {weekdayOfIso(dayGroup.date).slice(0, 3)}, {formatShortDate(dayGroup.date)} · {dayGroup.shifts.length} shift{dayGroup.shifts.length === 1 ? '' : 's'}
                              </p>
                              <div className="space-y-1">
                                {dayGroup.shifts.map((sh) => (
                                  <div
                                    key={sh.id}
                                    className="flex flex-wrap items-center justify-between gap-2 text-xs py-1 text-roast/85"
                                  >
                                    <span className="truncate">
                                      <strong className="text-espresso">{cipherService.decryptName(sh.barista)}</strong>
                                      {' · '}
                                      {sh.role}
                                      {' · '}
                                      <span className="text-roast/60">
                                        {formatShiftBandLabel(classifyShiftBand(sh.start_time))}
                                      </span>
                                    </span>
                                    <span className="font-mono text-[11px] font-semibold text-caramel tabular-nums whitespace-nowrap shrink-0">
                                      {formatManilaTime(sh.start_time)} – {formatManilaTime(sh.end_time)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Shift Invalidation Audit Details + Direct Photo Inspection for 2nd HR Co-Signer */}
                {invalidationPayload && (
                  <div className="pt-2 border-t border-stone-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-roast/85">
                        <strong className="text-espresso">Audit Reason:</strong> {invalidationPayload.reason}
                      </p>
                      <p className="text-[11px] text-roast/65 tabular-nums">
                        {invalidationPayload.date}
                        {invalidationPayload.time_in ? ` · In ${formatManilaTime(invalidationPayload.time_in)}` : ''}
                        {invalidationPayload.time_out ? ` · Out ${formatManilaTime(invalidationPayload.time_out)}` : ''}
                        {' · '}Excludes day from payroll once 2/2 HR signatures complete.
                      </p>
                    </div>
                    {linkedShiftLog && (
                      <button
                        type="button"
                        onClick={() => setAuditModalLog(linkedShiftLog)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 min-h-[38px] text-xs font-semibold text-espresso hover:border-caramel hover:text-caramel transition-colors whitespace-nowrap shrink-0"
                      >
                        <Camera className="h-3.5 w-3.5 text-caramel" /> Inspect Punch Photos
                      </button>
                    )}
                  </div>
                )}

                {/* Early Logout Full-Pay Waiver Details */}
                {earlyOutPayload && (
                  <div className="pt-2 border-t border-stone-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="min-w-0 space-y-1">
                      <p className="text-roast/85">
                        <strong className="text-espresso">Employee:</strong>{' '}
                        {resolveStaffName(earlyOutPayload.emp_id, earlyOutPayload.employee_name)}
                        {' · '}
                        <strong className="text-espresso">Reason:</strong> {earlyOutPayload.reason}
                      </p>
                      <p className="text-[11px] text-roast/70 tabular-nums">
                        {earlyOutPayload.date}
                        {earlyOutPayload.actual_time_in ? ` · In ${formatManilaTime(earlyOutPayload.actual_time_in)}` : ''}
                        {' · '}Out {formatManilaTime(earlyOutPayload.actual_time_out)}
                        {earlyOutPayload.scheduled_end ? ` (Sched End ${formatManilaTime(earlyOutPayload.scheduled_end)} · ${formatMinutesDuration(earlyOutPayload.remaining_minutes)} early)` : ''}
                      </p>
                      <p className="text-[11px] text-amber-800 font-medium">
                        {rec.status === 'Approved'
                          ? 'Full-day pay approved (2/2 Finance/HR signatures).'
                          : rec.status === 'Rejected'
                          ? 'Rejected — day pay reflects actual hours rendered.'
                          : 'Day pay follows actual rendered hours unless 2 Finance/HR approvals grant full-day pay.'}
                      </p>
                    </div>
                    {linkedShiftLog && (
                      <button
                        type="button"
                        onClick={() => setAuditModalLog(linkedShiftLog)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 min-h-[38px] text-xs font-semibold text-espresso hover:border-caramel hover:text-caramel transition-colors whitespace-nowrap shrink-0"
                      >
                        <Camera className="h-3.5 w-3.5 text-caramel" /> Inspect Punch Photos
                      </button>
                    )}
                  </div>
                )}

                {/* Payroll Cutoff Batch Summary */}
                {payrollCutoffPayload && (
                  <div className="pt-2 border-t border-stone-200 text-xs space-y-1">
                    <p className="text-roast/85">
                      <strong className="text-espresso">Scope:</strong>{' '}
                      {payrollCutoffPayload.branch_filter === 'ALL' ? 'All Branches' : payrollCutoffPayload.branch_filter}
                      {' · '}
                      {payrollCutoffPayload.role_filter === 'ALL' ? 'All Roles' : payrollCutoffPayload.role_filter}
                      {payrollCutoffPayload.date_start || payrollCutoffPayload.date_end
                        ? ` · ${payrollCutoffPayload.date_start || 'Start'} to ${payrollCutoffPayload.date_end || 'Latest'}`
                        : ' · All Unprocessed Dates'}
                    </p>
                    <p className="text-[11px] text-roast/70 tabular-nums">
                      {payrollCutoffPayload.ready_log_ids.length} ready login(s)
                      {payrollCutoffPayload.unpaid_timesheet_ids.length > 0
                        ? ` · ${payrollCutoffPayload.unpaid_timesheet_ids.length} unpaid timesheet(s)`
                        : ''}
                      {payrollCutoffPayload.estimated_net_pay > 0
                        ? ` · Est. Net Payout ₱${payrollCutoffPayload.estimated_net_pay.toLocaleString('en-PH', { minimumFractionDigits: 2 })}`
                        : ''}
                    </p>
                    <p className="text-[11px] text-emerald-800 font-medium">
                      Once 2/2 Finance signatures complete, approved logins finalize into Processed Payroll by Branch &amp; Role.
                    </p>
                  </div>
                )}

                {/* Leave Action PTO Deduction Preview */}
                {rec.action_type === 'LEAVE_ACTION' && typeof rec.payload.leave_id === 'string' && (() => {
                  const lv = leavesList.find((l) => l.id === rec.payload.leave_id);
                  if (!lv) return null;
                  const emp = staffList.find((s) => s.emp_id === lv.emp_id);
                  const impact = emp ? previewLeavePtoImpact(emp.pto_balance, lv) : null;
                  return (
                    <div className="pt-2 border-t border-stone-200 text-xs space-y-1">
                      <p className="text-roast/85">
                        <strong className="text-espresso">{lv.type}</strong> ({lv.duration}) ·{' '}
                        <span className="font-mono tabular-nums">
                          {lv.end_date && lv.end_date > lv.start_date
                            ? `${lv.start_date} → ${lv.end_date}`
                            : lv.start_date}
                        </span>
                        {lv.is_paid ? ' · Paid' : ' · Unpaid'}
                      </p>
                      {impact && impact.deductDays > 0 && (
                        <p
                          className={`text-[11px] font-semibold tabular-nums ${
                            impact.wouldOverdraft ? 'text-red-700' : 'text-emerald-800'
                          }`}
                        >
                          {rec.status === 'Approved'
                            ? `Deducted ${impact.deductDays}d PTO upon approval.`
                            : impact.wouldOverdraft
                            ? `Overdraft alert: needs ${impact.deductDays}d PTO (available ${impact.currentBalance}d).`
                            : `Approving deducts ${impact.deductDays}d PTO (${impact.currentBalance}d → ${impact.projectedBalance}d).`}
                        </p>
                      )}
                    </div>
                  );
                })()}

                {/* Action Footer */}
                {rec.status === 'Pending' && (
                  <div className="pt-3 border-t border-stone-200 flex flex-wrap items-center justify-between gap-2.5">
                    {alreadySigned ? (
                      <>
                        <p className="text-xs text-roast/70">
                          {isSchedule
                            ? 'You signed (1/2) — awaiting 1 other Manager or above to co-sign & publish.'
                            : invalidationPayload
                            ? 'You signed (1/2 HR) — awaiting 1 other HR signature to invalidate & exclude from payroll.'
                            : earlyOutPayload
                            ? 'You signed (1/2) — awaiting 1 more Finance or HR signature to grant full-day pay.'
                            : 'You already signed — awaiting another authorized approver.'}
                        </p>
                        {isSubmitter && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => reject(rec, true)}
                            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-red-200 px-3 min-h-[40px] text-xs font-semibold text-red-700 hover:bg-red-50 transition whitespace-nowrap shrink-0"
                          >
                            <X className="h-3.5 w-3.5" /> Withdraw Draft
                          </button>
                        )}
                      </>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto sm:ml-auto">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => sign(rec)}
                          className={`${isSchedule || earlyOutPayload ? 'btn-caramel' : 'btn-primary'} flex-1 sm:flex-none text-xs min-h-[42px] whitespace-nowrap shrink-0`}
                        >
                          <Check className="h-4 w-4" />
                          {isBusy
                            ? 'Working...'
                            : isSchedule && willExecuteOnSign
                            ? 'Co-Sign & Publish'
                            : invalidationPayload && willExecuteOnSign
                            ? 'Co-Sign & Invalidate'
                            : earlyOutPayload && willExecuteOnSign
                            ? 'Co-Sign & Grant Full Pay'
                            : willExecuteOnSign
                            ? 'Co-Sign & Execute'
                            : 'Co-Sign'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => reject(rec, false)}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-red-200 px-3.5 min-h-[42px] text-xs font-semibold text-red-700 hover:bg-red-50 transition whitespace-nowrap shrink-0"
                        >
                          <X className="h-4 w-4" /> Reject
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      <PunchPhotoAuditModal
        log={auditModalLog}
        canTagInvalid={false}
        onClose={() => setAuditModalLog(null)}
      />
    </div>
  );
};
