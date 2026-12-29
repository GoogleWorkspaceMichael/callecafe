import React, { useEffect, useMemo, useState } from 'react';
import { BarElement, CategoryScale, Chart as ChartJS, Legend, LinearScale, Tooltip } from 'chart.js';
import { Bar } from 'react-chartjs-2';
import {
  Banknote,
  BarChart3,
  Building2,
  CalendarRange,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Filter,
  Gift,
  MapPin,
  Users,
  X
} from 'lucide-react';
import Swal from 'sweetalert2';
import { KpiIconBadge } from '../../components/KpiIconBadge';
import { useAuth } from '../../context/AuthContext';
import { cipherService, payrollCalculator, regionalWageResolver, repos } from '../../di/container';
import { excludeInvalidatedTimesheets } from '../../domain/attendance/ShiftLogHelper';
import {
  aggregateProcessedPayrollByBranch,
  aggregateProcessedPayrollByRole,
  buildPayrollCutoffPayload,
  buildProcessedPayrollCsv,
  buildTimesheetFromUnprocessedRow,
  classifyUnprocessedShiftLogs,
  getActiveCutoffWindow,
  getCutoffDatePresetRange,
  normalizeBranchLabel,
  normalizeRoleLabel,
  type CutoffDatePreset,
  type UnprocessedReadiness
} from '../../domain/payroll/FinancePayrollHelper';
import {
  buildThirteenthMonthCsv,
  computeThirteenthMonthReport
} from '../../domain/payroll/ThirteenthMonthEngine';
import { todayManilaIso } from '../../core/utils/deviceInfo';
import { formatManilaTime } from '../../core/utils/timeFormat';
import type {
  Holiday,
  LeaveRequest,
  Location,
  SalesRecord,
  Shift,
  ShiftLog,
  Staff,
  Timesheet
} from '../../types/database.types';
import { PayslipModal } from '../../components/PayslipModal';
import { HolidayCalendarPanel } from '../../components/HolidayCalendarPanel';
import { TableAccessBanner, extractLoadErrorMessage } from '../../components/TableAccessBanner';
import { ActivitySummaryStrip } from '../../components/ActivitySummaryStrip';
import { WorkspaceSkeleton } from '../../components/Skeleton';

ChartJS.register(CategoryScale, LinearScale, BarElement, Tooltip, Legend);

type FinanceTab = 'unprocessed' | 'processed' | 'thirteenth' | 'pnl';
type ReadinessFilter = 'ALL' | UnprocessedReadiness;

const fmtPeso = (value: number): string =>
  `₱${Number(value || 0).toLocaleString('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;

export const FinanceHubView: React.FC<{ onOpenMonitor?: () => void }> = ({ onOpenMonitor }) => {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<FinanceTab>('unprocessed');
  const [timesheets, setTimesheets] = useState<Timesheet[]>([]);
  const [shiftLogs, setShiftLogs] = useState<ShiftLog[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [sales, setSales] = useState<SalesRecord[]>([]);
  const [selectedSlip, setSelectedSlip] = useState<Timesheet | null>(null);
  const [loadErrors, setLoadErrors] = useState<string[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [submittingCutoff, setSubmittingCutoff] = useState(false);

  // Unprocessed Logins filters
  const [unpBranch, setUnpBranch] = useState<string>('ALL');
  const [unpRole, setUnpRole] = useState<string>('ALL');
  const [unpPreset, setUnpPreset] = useState<CutoffDatePreset>('ALL');
  const [unpStart, setUnpStart] = useState<string>('');
  const [unpEnd, setUnpEnd] = useState<string>('');
  const [unpReadiness, setUnpReadiness] = useState<ReadinessFilter>('ALL');

  // Processed / Cutoff Payroll filters
  const [procBranch, setProcBranch] = useState<string>('ALL');
  const [procRole, setProcRole] = useState<string>('ALL');
  const [procPreset, setProcPreset] = useState<CutoffDatePreset>('ALL');
  const [procStart, setProcStart] = useState<string>('');
  const [procEnd, setProcEnd] = useState<string>('');

  // 13th Month Pay (DOLE PD 851) filters
  const currentManilaYear = Number(todayManilaIso().slice(0, 4)) || new Date().getFullYear();
  const [thirteenthYear, setThirteenthYear] = useState<number>(currentManilaYear);
  const [includePreviewShifts, setIncludePreviewShifts] = useState<boolean>(true);
  const [thirteenthBranch, setThirteenthBranch] = useState<string>('ALL');
  const [thirteenthRole, setThirteenthRole] = useState<string>('ALL');

  const activeCutoff = useMemo(() => getActiveCutoffWindow(todayManilaIso()), []);

  const load = async () => {
    try {
      const [tsRes, sRes, logRes, holRes, shRes, lvRes, stRes, locRes] = await Promise.allSettled([
        repos.timesheets.list(),
        repos.sales.list(),
        repos.shiftLogs.list(),
        repos.holidays.list(),
        repos.shifts.list(),
        repos.leaves.list(),
        repos.staff.list(),
        repos.locations.list()
      ]);
      const errors: string[] = [];
      if (tsRes.status === 'fulfilled') setTimesheets(tsRes.value);
      else errors.push(extractLoadErrorMessage('timesheets', tsRes.reason));
      if (sRes.status === 'fulfilled') setSales(sRes.value);
      else errors.push(extractLoadErrorMessage('sales_data', sRes.reason));
      if (logRes.status === 'fulfilled') setShiftLogs(logRes.value);
      if (holRes.status === 'fulfilled') setHolidays(holRes.value);
      if (shRes.status === 'fulfilled') setShifts(shRes.value);
      if (lvRes.status === 'fulfilled') setLeaves(lvRes.value);
      if (stRes.status === 'fulfilled') setStaff(stRes.value);
      if (locRes.status === 'fulfilled') setLocations(locRes.value);
      setLoadErrors(errors);
    } finally {
      setInitialLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const { eligible: eligibleTimesheets, excluded: excludedTimesheets } = useMemo(
    () => excludeInvalidatedTimesheets(timesheets, shiftLogs),
    [timesheets, shiftLogs]
  );

  // Part 1: Unprocessed attendance logins not yet finalized into a paid Timesheet
  const allUnprocessedRows = useMemo(
    () =>
      classifyUnprocessedShiftLogs({
        shiftLogs,
        timesheets,
        staff,
        locations,
        shifts,
        leaves,
        holidays,
        decryptName: (raw) => cipherService.decryptName(raw),
        payrollCalculator,
        regionalWageResolver
      }),
    [shiftLogs, timesheets, staff, locations, shifts, leaves, holidays]
  );

  // Also track any legacy unpaid Timesheets whose shift_log wasn't present in shift_logs
  const orphanUnpaidTimesheets = useMemo(() => {
    const logKeys = new Set(shiftLogs.map((l) => `${l.emp_id}::${l.date}`));
    return eligibleTimesheets.filter((t) => !t.is_paid && !logKeys.has(`${t.emp_id}::${t.date}`));
  }, [eligibleTimesheets, shiftLogs]);

  // Part 2: Finalized / Cutoff Payroll (paid Timesheets)
  const paidTimesheets = useMemo(
    () =>
      eligibleTimesheets
        .filter((t) => Boolean(t.is_paid))
        .sort(
          (a, b) =>
            b.date.localeCompare(a.date) ||
            normalizeBranchLabel(a.worked_branch).localeCompare(normalizeBranchLabel(b.worked_branch))
        ),
    [eligibleTimesheets]
  );

  // Shared Branch & Role dropdown options
  const branchOptions = useMemo(() => {
    const set = new Set<string>(locations.map((l) => l.name));
    for (const r of allUnprocessedRows) set.add(r.workedBranch);
    for (const t of eligibleTimesheets) set.add(normalizeBranchLabel(t.worked_branch));
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [locations, allUnprocessedRows, eligibleTimesheets]);

  const roleOptions = useMemo(() => {
    const set = new Set<string>();
    for (const s of staff) set.add(normalizeRoleLabel(s.role));
    for (const r of allUnprocessedRows) set.add(r.role);
    for (const t of eligibleTimesheets) set.add(normalizeRoleLabel(t.role));
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [staff, allUnprocessedRows, eligibleTimesheets]);

  const applyUnpPreset = (preset: CutoffDatePreset) => {
    setUnpPreset(preset);
    const range = getCutoffDatePresetRange(preset, todayManilaIso());
    setUnpStart(range.start);
    setUnpEnd(range.end);
  };

  const applyProcPreset = (preset: CutoffDatePreset) => {
    setProcPreset(preset);
    const range = getCutoffDatePresetRange(preset, todayManilaIso());
    setProcStart(range.start);
    setProcEnd(range.end);
  };

  // Filtered Unprocessed Logins
  const filteredUnprocessed = useMemo(() => {
    return allUnprocessedRows.filter((row) => {
      if (unpBranch !== 'ALL' && row.workedBranch !== unpBranch) return false;
      if (unpRole !== 'ALL' && row.role !== unpRole) return false;
      if (unpStart && row.log.date < unpStart) return false;
      if (unpEnd && row.log.date > unpEnd) return false;
      if (unpReadiness !== 'ALL' && row.readiness !== unpReadiness) return false;
      return true;
    });
  }, [allUnprocessedRows, unpBranch, unpRole, unpStart, unpEnd, unpReadiness]);

  const filteredReadyUnprocessed = useMemo(
    () => filteredUnprocessed.filter((r) => r.canCutoff),
    [filteredUnprocessed]
  );

  const filteredOrphanUnpaid = useMemo(() => {
    return orphanUnpaidTimesheets.filter((t) => {
      if (unpBranch !== 'ALL' && normalizeBranchLabel(t.worked_branch) !== unpBranch) return false;
      if (unpRole !== 'ALL' && normalizeRoleLabel(t.role) !== unpRole) return false;
      if (unpStart && t.date < unpStart) return false;
      if (unpEnd && t.date > unpEnd) return false;
      return true;
    });
  }, [orphanUnpaidTimesheets, unpBranch, unpRole, unpStart, unpEnd]);

  const filteredReadyNetTotal = useMemo(
    () =>
      filteredReadyUnprocessed.reduce((sum, r) => sum + r.estimatedNetPay, 0) +
      filteredOrphanUnpaid.reduce((sum, t) => sum + Number(t.net_pay ?? 0), 0),
    [filteredReadyUnprocessed, filteredOrphanUnpaid]
  );

  const unprocessedCounts = useMemo(() => {
    const counts = { total: 0, ready: 0, missing: 0, earlyOut: 0, invalidated: 0, estNet: 0 };
    for (const r of allUnprocessedRows) {
      counts.total++;
      if (r.readiness === 'READY') counts.ready++;
      else if (r.readiness === 'MISSING_TIME_OUT') counts.missing++;
      else if (r.readiness === 'EARLY_OUT_PENDING') counts.earlyOut++;
      else if (r.readiness === 'INVALIDATED') counts.invalidated++;
      if (r.canCutoff) counts.estNet += r.estimatedNetPay;
    }
    for (const t of orphanUnpaidTimesheets) {
      counts.total++;
      counts.ready++;
      counts.estNet += Number(t.net_pay ?? 0);
    }
    return counts;
  }, [allUnprocessedRows, orphanUnpaidTimesheets]);

  // Filtered Processed / Cutoff Payroll (date-scoped first so breakdowns show full context inside date range)
  const dateScopedPaidTimesheets = useMemo(() => {
    return paidTimesheets.filter((ts) => {
      if (procStart && ts.date < procStart) return false;
      if (procEnd && ts.date > procEnd) return false;
      return true;
    });
  }, [paidTimesheets, procStart, procEnd]);

  const processedByBranch = useMemo(
    () =>
      aggregateProcessedPayrollByBranch(
        procRole === 'ALL'
          ? dateScopedPaidTimesheets
          : dateScopedPaidTimesheets.filter((t) => normalizeRoleLabel(t.role) === procRole)
      ),
    [dateScopedPaidTimesheets, procRole]
  );

  const processedByRole = useMemo(
    () =>
      aggregateProcessedPayrollByRole(
        procBranch === 'ALL'
          ? dateScopedPaidTimesheets
          : dateScopedPaidTimesheets.filter((t) => normalizeBranchLabel(t.worked_branch) === procBranch)
      ),
    [dateScopedPaidTimesheets, procBranch]
  );

  const filteredPaidTimesheets = useMemo(() => {
    return dateScopedPaidTimesheets.filter((ts) => {
      if (procBranch !== 'ALL' && normalizeBranchLabel(ts.worked_branch) !== procBranch) return false;
      if (procRole !== 'ALL' && normalizeRoleLabel(ts.role) !== procRole) return false;
      return true;
    });
  }, [dateScopedPaidTimesheets, procBranch, procRole]);

  const filteredPaidNetTotal = useMemo(
    () => filteredPaidTimesheets.reduce((sum, t) => sum + Number(t.net_pay ?? 0), 0),
    [filteredPaidTimesheets]
  );

  // Part 3: Philippine DOLE PD 851 13th Month Pay Engine
  const availableThirteenthYears = useMemo(() => {
    const set = new Set<number>([currentManilaYear, currentManilaYear - 1]);
    for (const ts of eligibleTimesheets) {
      const yr = Number(ts.date.slice(0, 4));
      if (Number.isFinite(yr) && yr >= 2020) set.add(yr);
    }
    for (const r of allUnprocessedRows) {
      const yr = Number(r.log.date.slice(0, 4));
      if (Number.isFinite(yr) && yr >= 2020) set.add(yr);
    }
    return [...set].sort((a, b) => b - a);
  }, [currentManilaYear, eligibleTimesheets, allUnprocessedRows]);

  const thirteenthReport = useMemo(
    () =>
      computeThirteenthMonthReport({
        year: thirteenthYear,
        staff,
        timesheets: eligibleTimesheets,
        unprocessedRows: allUnprocessedRows,
        includeUnprocessedPreview: includePreviewShifts,
        decryptName: (raw) => cipherService.decryptName(raw),
        referenceDateIso: todayManilaIso()
      }),
    [thirteenthYear, staff, eligibleTimesheets, allUnprocessedRows, includePreviewShifts]
  );

  const filteredThirteenthRows = useMemo(
    () =>
      thirteenthReport.rows.filter((row) => {
        if (thirteenthBranch !== 'ALL' && row.branch !== thirteenthBranch) return false;
        if (thirteenthRole !== 'ALL' && row.role !== thirteenthRole) return false;
        return true;
      }),
    [thirteenthReport.rows, thirteenthBranch, thirteenthRole]
  );

  // Top KPI Strip metrics
  const totalRevenue = sales.reduce((a, b) => a + Number(b.revenue ?? 0), 0);
  const totalPaidNet = paidTimesheets.reduce((a, b) => a + Number(b.net_pay ?? 0), 0);
  const totalPerDiem = eligibleTimesheets.reduce((a, b) => a + Number(b.deployment_allowance ?? 0), 0);

  // P&L chart data grouped by worked_branch
  const branchSet = Array.from(
    new Set([
      ...sales.map((s) => normalizeBranchLabel(s.branch)),
      ...eligibleTimesheets.map((t) => normalizeBranchLabel(t.worked_branch))
    ])
  );
  const salesByBranch = branchSet.map((b) =>
    sales.filter((s) => normalizeBranchLabel(s.branch) === b).reduce((a, x) => a + Number(x.revenue ?? 0), 0)
  );
  const laborByBranch = branchSet.map((b) =>
    eligibleTimesheets
      .filter((t) => normalizeBranchLabel(t.worked_branch) === b)
      .reduce((a, x) => a + Number(x.gross_pay ?? 0), 0)
  );

  const submitCutoffBatch = async () => {
    const readyLogIds = filteredReadyUnprocessed.map((r) => r.log.id);
    const unpaidTimesheetIds = [
      ...filteredReadyUnprocessed
        .map((r) => r.unpaidTimesheetId)
        .filter((id): id is string => Boolean(id)),
      ...filteredOrphanUnpaid.map((t) => t.id)
    ];
    const batchCount = readyLogIds.length + filteredOrphanUnpaid.length;

    if (batchCount === 0) {
      await Swal.fire({
        icon: 'info',
        title: 'No Ready Logins in Current Filter',
        text: 'Completed, non-invalidated attendance logins are required before submitting a payroll cutoff batch.',
        confirmButtonColor: '#1C0F0A'
      });
      return;
    }

    const scopeLabel = [
      unpBranch === 'ALL' ? 'All Branches' : unpBranch,
      unpRole === 'ALL' ? 'All Roles' : unpRole,
      unpStart || unpEnd ? `${unpStart || 'Start'}–${unpEnd || 'Latest'}` : 'All Dates'
    ].join(' · ');

    const confirm = await Swal.fire({
      icon: 'question',
      title: `Submit Payroll Cutoff Batch (${batchCount} shift${batchCount === 1 ? '' : 's'})?`,
      text: `${scopeLabel} — Est. Net Payout ${fmtPeso(filteredReadyNetTotal)}. Routes to Approvals → Finance (1/2) and moves finalized shifts into Processed Payroll once co-signed.`,
      showCancelButton: true,
      confirmButtonText: 'Submit Cutoff (1/2)',
      confirmButtonColor: '#1C0F0A'
    });
    if (!confirm.isConfirmed) return;

    setSubmittingCutoff(true);
    try {
      // Stage unpaid draft Timesheet rows (is_paid: false) for any ready shift logs that do not yet have a Timesheet row,
      // so both Live Supabase co_sign_approval and Demo cutoff execution finalize them atomically on 2/2 signatures.
      const stagedTimesheetIds = [...unpaidTimesheetIds];
      for (const row of filteredReadyUnprocessed) {
        if (row.hasUnpaidTimesheet) continue;
        const draftTs = buildTimesheetFromUnprocessedRow(row, { isPaid: false });
        if (!draftTs) continue;
        const ins = await repos.timesheets.insert(draftTs);
        if (!ins.success) {
          await Swal.fire({
            icon: 'error',
            title: 'Could Not Stage Shift for Cutoff',
            text: ins.error ?? `Failed to stage ${row.employeeName} (${row.log.date}) into timesheets.`,
            confirmButtonColor: '#1C0F0A'
          });
          return;
        }
        stagedTimesheetIds.push(draftTs.id);
      }

      const requesterId = user?.emp_id ?? 'CC-003';
      const requesterName = user?.displayName ?? 'Finance Hub';
      const payload = buildPayrollCutoffPayload({
        readyLogIds,
        unpaidTimesheetIds: stagedTimesheetIds,
        branchFilter: unpBranch,
        roleFilter: unpRole,
        dateStart: unpStart,
        dateEnd: unpEnd,
        estimatedNetPay: filteredReadyNetTotal
      });

      const res = await repos.approvals.insert({
        id: `APR-${Date.now()}`,
        action_type: 'PAYROLL_CUTOFF',
        target_info: `Payroll Cutoff (${batchCount} shifts · ${unpBranch === 'ALL' ? 'All Branches' : unpBranch})`,
        payload: payload as unknown as Record<string, unknown>,
        requested_by: requesterId,
        requested_by_name: requesterName,
        approved_by: [requesterId],
        status: 'Pending',
        created_at: new Date().toISOString()
      });
      if (!res.success) {
        await Swal.fire({
          icon: 'error',
          title: 'Could Not Submit Cutoff',
          text: res.error ?? 'Permission denied.',
          confirmButtonColor: '#1C0F0A'
        });
        return;
      }
      await Swal.fire({
        icon: 'success',
        title: 'Cutoff Batch Routed to Finance Approvals (1/2)',
        text: 'Requires 1 other Finance co-signature in Approvals → Finance. HR-invalidated and incomplete punches are excluded automatically.',
        confirmButtonColor: '#1C0F0A'
      });
      await load();
    } finally {
      setSubmittingCutoff(false);
    }
  };

  const handleExportProcessedCsv = () => {
    if (filteredPaidTimesheets.length === 0) return;
    const csv = buildProcessedPayrollCsv(filteredPaidTimesheets, (raw) =>
      cipherService.decryptName(raw)
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const branchTag = procBranch === 'ALL' ? 'all-branches' : procBranch.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const roleTag = procRole === 'ALL' ? 'all-roles' : procRole.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    link.href = url;
    link.download = `calle-payroll-cutoff-${branchTag}-${roleTag}-${todayManilaIso()}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportThirteenthMonthCsv = () => {
    const scopedReport = {
      ...thirteenthReport,
      rows: filteredThirteenthRows
    };
    if (scopedReport.rows.length === 0) return;
    const csv = buildThirteenthMonthCsv(scopedReport);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `calle-13th-month-pay-${thirteenthYear}-${todayManilaIso()}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  if (initialLoading) {
    return (
      <WorkspaceSkeleton
        label="Loading Finance Hub payroll and 13th month ledger..."
        kpiCount={4}
        tableRows={6}
        tableCols={6}
      />
    );
  }

  return (
    <div className="space-y-6">
      <TableAccessBanner errors={loadErrors} onRetry={load} />
      <ActivitySummaryStrip onOpenMonitor={onOpenMonitor} title="Today’s Login & Branch Activity" />

      {/* Top KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="coffee-card p-5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-roast/60">POS Revenue</p>
            <p className="mt-1 font-heading text-2xl font-black tabular-nums">
              ₱{totalRevenue.toLocaleString('en-PH')}
            </p>
          </div>
          <KpiIconBadge icon={Banknote} tone="caramel" />
        </div>
        <div className="coffee-card p-5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-roast/60">
              Unprocessed Logins
            </p>
            <p className="mt-1 font-heading text-2xl font-black tabular-nums text-amber-800">
              {unprocessedCounts.total}{' '}
              <span className="text-xs font-semibold text-roast/65">
                ({unprocessedCounts.ready + unprocessedCounts.earlyOut} ready)
              </span>
            </p>
            <p className="mt-0.5 text-xs text-roast/70 tabular-nums">
              Est. Net {fmtPeso(unprocessedCounts.estNet)}
            </p>
          </div>
          <KpiIconBadge icon={Clock} tone="amber" />
        </div>
        <div className="coffee-card p-5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-roast/60">
              Processed / Cutoff Payroll
            </p>
            <p className="mt-1 font-heading text-2xl font-black tabular-nums text-emerald-800">
              {fmtPeso(totalPaidNet)}
            </p>
            <p className="mt-0.5 text-xs text-roast/70 tabular-nums">
              {paidTimesheets.length} finalized shift{paidTimesheets.length === 1 ? '' : 's'}
            </p>
          </div>
          <KpiIconBadge icon={CheckCircle2} tone="emerald" />
        </div>
        <div className="coffee-card p-5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-roast/60">
              Travel Per Diem (Non-Tax)
            </p>
            <p className="mt-1 font-heading text-2xl font-black text-caramel tabular-nums">
              {fmtPeso(totalPerDiem)}
            </p>
          </div>
          <KpiIconBadge icon={MapPin} tone="orange" />
        </div>
      </div>

      {/* Dedicated Segmented Finance Workspace Tabs */}
      <div
        role="tablist"
        aria-label="Finance Hub sections"
        className="flex flex-wrap items-center gap-2 border-b border-stone-200 pb-3"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'unprocessed'}
          onClick={() => setActiveTab('unprocessed')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 min-h-[44px] text-xs font-bold transition whitespace-nowrap shrink-0 ${
            activeTab === 'unprocessed'
              ? 'bg-espresso text-canvasLight shadow-sm'
              : 'bg-latte/60 text-roast hover:bg-latte'
          }`}
        >
          <Clock className={`h-4 w-4 ${activeTab === 'unprocessed' ? 'text-caramel' : 'text-roast/70'}`} />
          Unprocessed Logins
          <span className="tabular-nums opacity-85">({unprocessedCounts.total})</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'processed'}
          onClick={() => setActiveTab('processed')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 min-h-[44px] text-xs font-bold transition whitespace-nowrap shrink-0 ${
            activeTab === 'processed'
              ? 'bg-espresso text-canvasLight shadow-sm'
              : 'bg-latte/60 text-roast hover:bg-latte'
          }`}
        >
          <Banknote className={`h-4 w-4 ${activeTab === 'processed' ? 'text-caramel' : 'text-roast/70'}`} />
          Processed / Cutoff Payroll
          <span className="tabular-nums opacity-85">({paidTimesheets.length})</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'thirteenth'}
          onClick={() => setActiveTab('thirteenth')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 min-h-[44px] text-xs font-bold transition whitespace-nowrap shrink-0 ${
            activeTab === 'thirteenth'
              ? 'bg-espresso text-canvasLight shadow-sm'
              : 'bg-latte/60 text-roast hover:bg-latte'
          }`}
        >
          <Gift className={`h-4 w-4 ${activeTab === 'thirteenth' ? 'text-caramel' : 'text-roast/70'}`} />
          13th Month Pay (PD 851)
          <span className="tabular-nums opacity-85">({thirteenthReport.totals.eligibleCount})</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'pnl'}
          onClick={() => setActiveTab('pnl')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 min-h-[44px] text-xs font-bold transition whitespace-nowrap shrink-0 ${
            activeTab === 'pnl'
              ? 'bg-espresso text-canvasLight shadow-sm'
              : 'bg-latte/60 text-roast hover:bg-latte'
          }`}
        >
          <BarChart3 className={`h-4 w-4 ${activeTab === 'pnl' ? 'text-caramel' : 'text-roast/70'}`} />
          P&amp;L &amp; Holidays
        </button>
      </div>

      {/* PART 1: UNPROCESSED LOGINS (PENDING CUTOFF) */}
      {activeTab === 'unprocessed' && (
        <section className="coffee-card p-5 sm:p-6 space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h2 className="font-heading text-lg font-bold text-espresso">
                Unprocessed Logins — Pending Payroll Cutoff
              </h2>
              <p className="text-xs text-roast/70 mt-0.5">
                Every shift login not yet cut off &amp; paid. Review live DOLE holiday/GY pay, spot missing Time Outs or early logouts, and submit a dual-signature cutoff batch.
              </p>
            </div>
            <button
              type="button"
              onClick={submitCutoffBatch}
              disabled={submittingCutoff || filteredReadyUnprocessed.length + filteredOrphanUnpaid.length === 0}
              className="btn-caramel text-xs min-h-[44px] px-4 whitespace-nowrap shrink-0 disabled:opacity-45"
            >
              <CheckCircle2 className="h-4 w-4" />
              {submittingCutoff
                ? 'Submitting…'
                : `Submit Cutoff Batch (${filteredReadyUnprocessed.length + filteredOrphanUnpaid.length} Ready · ${fmtPeso(filteredReadyNetTotal)})`}
            </button>
          </div>

          {/* Filter Bar */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 pt-3 border-t border-stone-200">
            <label className="text-xs font-semibold text-roast/75">
              Destination Branch
              <select
                value={unpBranch}
                onChange={(e) => setUnpBranch(e.target.value)}
                className="input-field mt-1 min-h-[42px] text-xs"
              >
                <option value="ALL">All Branches</option>
                {branchOptions.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-semibold text-roast/75">
              Role
              <select
                value={unpRole}
                onChange={(e) => setUnpRole(e.target.value)}
                className="input-field mt-1 min-h-[42px] text-xs"
              >
                <option value="ALL">All Roles</option>
                {roleOptions.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-semibold text-roast/75">
              Readiness
              <select
                value={unpReadiness}
                onChange={(e) => setUnpReadiness(e.target.value as ReadinessFilter)}
                className="input-field mt-1 min-h-[42px] text-xs"
              >
                <option value="ALL">All Statuses ({allUnprocessedRows.length})</option>
                <option value="READY">Ready for Cutoff ({unprocessedCounts.ready - orphanUnpaidTimesheets.length})</option>
                <option value="EARLY_OUT_PENDING">Early Out Pending ({unprocessedCounts.earlyOut})</option>
                <option value="MISSING_TIME_OUT">Missing Time Out ({unprocessedCounts.missing})</option>
                <option value="INVALIDATED">HR Invalidated ({unprocessedCounts.invalidated})</option>
              </select>
            </label>
            <label className="text-xs font-semibold text-roast/75">
              From Date
              <input
                type="date"
                value={unpStart}
                onChange={(e) => {
                  setUnpStart(e.target.value);
                  setUnpPreset('ALL');
                }}
                className="input-field mt-1 min-h-[42px] text-xs tabular-nums"
              />
            </label>
            <label className="text-xs font-semibold text-roast/75">
              To Date
              <input
                type="date"
                value={unpEnd}
                onChange={(e) => {
                  setUnpEnd(e.target.value);
                  setUnpPreset('ALL');
                }}
                className="input-field mt-1 min-h-[42px] text-xs tabular-nums"
              />
            </label>
          </div>

          {/* Quick Cutoff Period Presets */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <Filter className="h-3.5 w-3.5 text-roast/60" />
              <span className="font-semibold text-roast/70 mr-1">Cutoff Period:</span>
              {(
                [
                  ['ALL', 'All Dates'],
                  ['FIRST_HALF', 'Cutoff 1 (24th–8th)'],
                  ['SECOND_HALF', 'Cutoff 2 (9th–23rd)'],
                  ['THIS_MONTH', 'This Month']
                ] as const
              ).map(([preset, label]) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => applyUnpPreset(preset)}
                  className={`rounded-lg px-2.5 min-h-[34px] text-xs font-semibold transition whitespace-nowrap shrink-0 ${
                    unpPreset === preset
                      ? 'bg-espresso text-canvasLight'
                      : 'bg-latte/50 text-roast hover:bg-latte'
                  }`}
                >
                  {label}
                </button>
              ))}
              <span className="ml-1 inline-flex items-center gap-1 text-[11px] text-roast/65 tabular-nums">
                <CalendarRange className="h-3.5 w-3.5 text-caramel" />
                Active: {activeCutoff.label} ({activeCutoff.start} → {activeCutoff.end})
              </span>
            </div>
            {(unpBranch !== 'ALL' || unpRole !== 'ALL' || unpReadiness !== 'ALL' || unpStart || unpEnd) && (
              <button
                type="button"
                onClick={() => {
                  setUnpBranch('ALL');
                  setUnpRole('ALL');
                  setUnpReadiness('ALL');
                  applyUnpPreset('ALL');
                }}
                className="inline-flex items-center gap-1 font-semibold text-caramel hover:underline"
              >
                <X className="h-3.5 w-3.5" /> Reset Filters
              </button>
            )}
          </div>

          {/* Unprocessed Staging Table */}
          {filteredUnprocessed.length === 0 && filteredOrphanUnpaid.length === 0 ? (
            <div className="rounded-2xl border border-stone-200 bg-latte/30 p-8 text-center">
              <p className="font-heading text-base font-bold text-espresso">
                No unprocessed logins match this filter
              </p>
              <p className="mt-1 text-xs text-roast/65">
                All matching attendance shifts have already been cut off and moved to Processed Payroll.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-stone-200 text-xs uppercase tracking-wider text-roast/60">
                  <tr>
                    <th className="py-2 pr-3">Date</th>
                    <th className="py-2 pr-3">Employee &amp; Role</th>
                    <th className="py-2 pr-3">Branch</th>
                    <th className="py-2 pr-3">In – Out</th>
                    <th className="py-2 pr-3">DOLE / Audit Note</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3 text-right">ND Pay</th>
                    <th className="py-2 text-right">Est. Net</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredUnprocessed.map((row) => (
                    <tr key={row.log.id} className="border-b border-stone-100 last:border-none">
                      <td className="py-3 pr-3 tabular-nums whitespace-nowrap text-xs font-medium">
                        {row.log.date}
                      </td>
                      <td className="py-3 pr-3 whitespace-nowrap">
                        <p className="font-semibold text-espresso leading-tight">{row.employeeName}</p>
                        <p className="text-[11px] text-roast/65">{row.role}</p>
                      </td>
                      <td className="py-3 pr-3 whitespace-nowrap text-xs">
                        <p className="font-medium text-espresso">{row.workedBranch}</p>
                        {row.workedBranch !== row.homeBranch && (
                          <p className="text-[11px] text-caramel">Deployed (Home: {row.homeBranch})</p>
                        )}
                      </td>
                      <td className="py-3 pr-3 text-xs tabular-nums whitespace-nowrap text-roast/80">
                        {formatManilaTime(row.log.time_in)} – {formatManilaTime(row.log.time_out)}
                      </td>
                      <td className="py-3 pr-3 text-xs max-w-[240px]">
                        {row.readiness === 'INVALIDATED' ? (
                          <span className="font-semibold text-red-700">{row.log.hr_note || 'Invalidated by HR'}</span>
                        ) : row.readiness === 'MISSING_TIME_OUT' ? (
                          <span className="text-amber-800">Awaiting Time Out punch before cutoff</span>
                        ) : (
                          <div className="space-y-0.5">
                            {row.dayHoliday ? (
                              <p
                                className={`font-semibold ${
                                  row.dayHoliday.type === 'Regular' && !row.holidayEntitled
                                    ? 'text-red-700'
                                    : 'text-espresso'
                                }`}
                              >
                                {row.dayHoliday.name} ({row.dayHoliday.type})
                              </p>
                            ) : row.nextHoliday ? (
                              <p className="font-semibold text-caramel">
                                Crosses into {row.nextHoliday.name}
                              </p>
                            ) : (
                              <p className="text-roast/70">Ordinary Shift</p>
                            )}
                            {row.earlyOutApproved ? (
                              <p className="text-[11px] font-semibold text-emerald-700">
                                Early Out · Full Pay Approved (8h)
                              </p>
                            ) : row.log.early_out_reason ? (
                              <p className="text-[11px] font-semibold text-amber-800">
                                Early Out ({row.computed?.regHrs.toFixed(2) ?? '0'}h rendered)
                              </p>
                            ) : null}
                          </div>
                        )}
                      </td>
                      <td className="py-3 pr-3 whitespace-nowrap text-xs font-bold">
                        <span
                          className={
                            row.readiness === 'READY'
                              ? 'text-emerald-700'
                              : row.readiness === 'EARLY_OUT_PENDING'
                              ? 'text-amber-800'
                              : row.readiness === 'MISSING_TIME_OUT'
                              ? 'text-sky-800'
                              : 'text-red-700'
                          }
                        >
                          {row.readinessLabel}
                        </span>
                      </td>
                      <td className="py-3 pr-3 text-right tabular-nums whitespace-nowrap text-xs text-caramel font-semibold">
                        {row.computed ? fmtPeso(row.computed.ndPay) : '—'}
                      </td>
                      <td className="py-3 text-right font-bold tabular-nums whitespace-nowrap">
                        {row.canCutoff ? fmtPeso(row.estimatedNetPay) : '—'}
                      </td>
                    </tr>
                  ))}
                  {filteredOrphanUnpaid.map((ts) => (
                    <tr key={ts.id} className="border-b border-stone-100 last:border-none bg-latte/15">
                      <td className="py-3 pr-3 tabular-nums whitespace-nowrap text-xs font-medium">{ts.date}</td>
                      <td className="py-3 pr-3 whitespace-nowrap">
                        <p className="font-semibold text-espresso leading-tight">
                          {cipherService.decryptName(ts.employee_name)}
                        </p>
                        <p className="text-[11px] text-roast/65">{normalizeRoleLabel(ts.role)}</p>
                      </td>
                      <td className="py-3 pr-3 whitespace-nowrap text-xs">
                        {normalizeBranchLabel(ts.worked_branch)}
                      </td>
                      <td className="py-3 pr-3 text-xs tabular-nums whitespace-nowrap text-roast/80">
                        {formatManilaTime(ts.time_in)} – {formatManilaTime(ts.time_out)}
                      </td>
                      <td className="py-3 pr-3 text-xs text-roast/75">{ts.note || 'Unpaid Timesheet Draft'}</td>
                      <td className="py-3 pr-3 whitespace-nowrap text-xs font-bold text-emerald-700">
                        Ready for Cutoff
                      </td>
                      <td className="py-3 pr-3 text-right tabular-nums whitespace-nowrap text-xs text-caramel font-semibold">
                        {fmtPeso(Number(ts.nd_pay ?? 0))}
                      </td>
                      <td className="py-3 text-right font-bold tabular-nums whitespace-nowrap">
                        {fmtPeso(Number(ts.net_pay ?? 0))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* PART 2: PROCESSED / CUTOFF PAYROLL (BY BRANCH & ROLE DESTINATION) */}
      {activeTab === 'processed' && (
        <div className="space-y-6">
          {/* Cutoff Filters & CSV Export */}
          <section className="coffee-card p-5 sm:p-6 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h2 className="font-heading text-lg font-bold text-espresso">
                  Processed / Cutoff Payroll — By Branch &amp; Role
                </h2>
                <p className="text-xs text-roast/70 mt-0.5">
                  Finalized payroll disbursement ledger grouped by Branch cost center and Role destination. Click any branch or role row below to drill down.
                </p>
              </div>
              <button
                type="button"
                onClick={handleExportProcessedCsv}
                disabled={filteredPaidTimesheets.length === 0}
                className="btn-primary text-xs min-h-[44px] px-4 whitespace-nowrap shrink-0 disabled:opacity-45"
              >
                <Download className="h-4 w-4 text-caramel" /> Export Filtered CSV ({filteredPaidTimesheets.length})
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 pt-3 border-t border-stone-200">
              <label className="text-xs font-semibold text-roast/75">
                Destination Branch
                <select
                  value={procBranch}
                  onChange={(e) => setProcBranch(e.target.value)}
                  className="input-field mt-1 min-h-[42px] text-xs"
                >
                  <option value="ALL">All Branches</option>
                  {branchOptions.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-semibold text-roast/75">
                Destination Role
                <select
                  value={procRole}
                  onChange={(e) => setProcRole(e.target.value)}
                  className="input-field mt-1 min-h-[42px] text-xs"
                >
                  <option value="ALL">All Roles</option>
                  {roleOptions.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-semibold text-roast/75">
                Cutoff From
                <input
                  type="date"
                  value={procStart}
                  onChange={(e) => {
                    setProcStart(e.target.value);
                    setProcPreset('ALL');
                  }}
                  className="input-field mt-1 min-h-[42px] text-xs tabular-nums"
                />
              </label>
              <label className="text-xs font-semibold text-roast/75">
                Cutoff To
                <input
                  type="date"
                  value={procEnd}
                  onChange={(e) => {
                    setProcEnd(e.target.value);
                    setProcPreset('ALL');
                  }}
                  className="input-field mt-1 min-h-[42px] text-xs tabular-nums"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <Filter className="h-3.5 w-3.5 text-roast/60" />
                <span className="font-semibold text-roast/70 mr-1">Cutoff Period:</span>
                {(
                  [
                    ['ALL', 'All Cutoffs'],
                    ['FIRST_HALF', 'Cutoff 1 (24th–8th)'],
                    ['SECOND_HALF', 'Cutoff 2 (9th–23rd)'],
                    ['THIS_MONTH', 'This Month']
                  ] as const
                ).map(([preset, label]) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => applyProcPreset(preset)}
                    className={`rounded-lg px-2.5 min-h-[34px] text-xs font-semibold transition whitespace-nowrap shrink-0 ${
                      procPreset === preset
                        ? 'bg-espresso text-canvasLight'
                        : 'bg-latte/50 text-roast hover:bg-latte'
                    }`}
                  >
                    {label}
                  </button>
                ))}
                <span className="ml-1 inline-flex items-center gap-1 text-[11px] text-roast/65 tabular-nums">
                  <CalendarRange className="h-3.5 w-3.5 text-caramel" />
                  Cutoffs: every 8th &amp; 23rd
                </span>
              </div>
              {(procBranch !== 'ALL' || procRole !== 'ALL' || procStart || procEnd) && (
                <button
                  type="button"
                  onClick={() => {
                    setProcBranch('ALL');
                    setProcRole('ALL');
                    applyProcPreset('ALL');
                  }}
                  className="inline-flex items-center gap-1 font-semibold text-caramel hover:underline"
                >
                  <X className="h-3.5 w-3.5" /> Reset Filters
                </button>
              )}
            </div>
          </section>

          {/* Interactive Disbursement Destination Breakdowns: By Branch & By Role */}
          <div className="grid gap-6 xl:grid-cols-2">
            {/* By Branch (Cost Center) */}
            <section className="coffee-card p-5 sm:p-6 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-heading text-base font-bold text-espresso flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-caramel" /> Destination by Branch
                </h3>
                <span className="text-xs text-roast/60">Click row to filter</span>
              </div>
              {processedByBranch.length === 0 ? (
                <p className="text-xs text-roast/60 py-4">No finalized payroll records in this period.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-stone-200 text-[11px] uppercase tracking-wider text-roast/60">
                      <tr>
                        <th className="py-2 pr-3">Branch</th>
                        <th className="py-2 pr-3 text-right">Staff</th>
                        <th className="py-2 pr-3 text-right">Hrs</th>
                        <th className="py-2 pr-3 text-right">Per Diem</th>
                        <th className="py-2 text-right">Net Payout</th>
                      </tr>
                    </thead>
                    <tbody>
                      {processedByBranch.map((row) => {
                        const selected = procBranch === row.key;
                        return (
                          <tr
                            key={row.key}
                            onClick={() => setProcBranch(selected ? 'ALL' : row.key)}
                            className={`border-b border-stone-100 last:border-none cursor-pointer transition-colors ${
                              selected ? 'bg-caramel/15 font-semibold' : 'hover:bg-latte/40'
                            }`}
                          >
                            <td className="py-2.5 pr-3 font-semibold text-espresso whitespace-nowrap">
                              {row.key}
                            </td>
                            <td className="py-2.5 pr-3 text-right tabular-nums">
                              {row.headcount} <span className="text-roast/55">({row.shiftCount})</span>
                            </td>
                            <td className="py-2.5 pr-3 text-right tabular-nums">{row.totalHrs.toFixed(1)}h</td>
                            <td className="py-2.5 pr-3 text-right tabular-nums text-caramel font-semibold">
                              {fmtPeso(row.perDiem)}
                            </td>
                            <td className="py-2.5 text-right tabular-nums font-bold text-espresso">
                              {fmtPeso(row.netPay)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* By Role */}
            <section className="coffee-card p-5 sm:p-6 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-heading text-base font-bold text-espresso flex items-center gap-2">
                  <Users className="h-4 w-4 text-caramel" /> Destination by Role
                </h3>
                <span className="text-xs text-roast/60">Click row to filter</span>
              </div>
              {processedByRole.length === 0 ? (
                <p className="text-xs text-roast/60 py-4">No finalized payroll records in this period.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-stone-200 text-[11px] uppercase tracking-wider text-roast/60">
                      <tr>
                        <th className="py-2 pr-3">Role</th>
                        <th className="py-2 pr-3 text-right">Staff</th>
                        <th className="py-2 pr-3 text-right">Hrs</th>
                        <th className="py-2 pr-3 text-right">Deductions</th>
                        <th className="py-2 text-right">Net Payout</th>
                      </tr>
                    </thead>
                    <tbody>
                      {processedByRole.map((row) => {
                        const selected = procRole === row.key;
                        return (
                          <tr
                            key={row.key}
                            onClick={() => setProcRole(selected ? 'ALL' : row.key)}
                            className={`border-b border-stone-100 last:border-none cursor-pointer transition-colors ${
                              selected ? 'bg-caramel/15 font-semibold' : 'hover:bg-latte/40'
                            }`}
                          >
                            <td className="py-2.5 pr-3 font-semibold text-espresso whitespace-nowrap">
                              {row.key}
                            </td>
                            <td className="py-2.5 pr-3 text-right tabular-nums">
                              {row.headcount} <span className="text-roast/55">({row.shiftCount})</span>
                            </td>
                            <td className="py-2.5 pr-3 text-right tabular-nums">{row.totalHrs.toFixed(1)}h</td>
                            <td className="py-2.5 pr-3 text-right tabular-nums text-roast/75">
                              {fmtPeso(row.deductions)}
                            </td>
                            <td className="py-2.5 text-right tabular-nums font-bold text-espresso">
                              {fmtPeso(row.netPay)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>

          {/* Finalized Payroll Ledger & Official PDF Payslips */}
          <section className="coffee-card p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h3 className="font-heading text-base font-bold text-espresso flex items-center gap-2">
                  <Banknote className="h-4 w-4 text-caramel" /> Finalized Cutoff Payroll Ledger
                </h3>
                <p className="text-xs text-roast/65 tabular-nums mt-0.5">
                  Showing {filteredPaidTimesheets.length} finalized shift{filteredPaidTimesheets.length === 1 ? '' : 's'} · Total Net Payout{' '}
                  <strong className="text-espresso">{fmtPeso(filteredPaidNetTotal)}</strong>
                </p>
              </div>
              {excludedTimesheets.length > 0 && (
                <p className="text-xs font-semibold text-red-700 tabular-nums">
                  {excludedTimesheets.length} HR-invalidated shift day(s) excluded
                </p>
              )}
            </div>

            {filteredPaidTimesheets.length === 0 ? (
              <p className="text-sm text-roast/60 py-6 text-center">
                No finalized cutoff timesheets match the selected branch, role, and date range.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-stone-200 text-xs uppercase tracking-wider text-roast/60">
                    <tr>
                      <th className="py-2 pr-3">Date</th>
                      <th className="py-2 pr-3">Employee &amp; Role</th>
                      <th className="py-2 pr-3">Destination Branch</th>
                      <th className="py-2 pr-3 text-right">Hrs</th>
                      <th className="py-2 pr-3 text-right">Per Diem</th>
                      <th className="py-2 pr-3 text-right">Net Pay</th>
                      <th className="py-2 text-right">Payslip</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredPaidTimesheets.map((ts) => (
                      <tr key={ts.id} className="border-b border-stone-100 last:border-none">
                        <td className="py-3 pr-3 tabular-nums whitespace-nowrap text-xs">{ts.date}</td>
                        <td className="py-3 pr-3 whitespace-nowrap">
                          <p className="font-semibold text-espresso leading-tight">
                            {cipherService.decryptName(ts.employee_name)}
                          </p>
                          <p className="text-[11px] text-roast/65">{normalizeRoleLabel(ts.role)}</p>
                        </td>
                        <td className="py-3 pr-3 whitespace-nowrap text-xs">
                          {normalizeBranchLabel(ts.worked_branch)}
                        </td>
                        <td className="py-3 pr-3 text-right tabular-nums text-xs whitespace-nowrap">
                          {(Number(ts.reg_hrs ?? 0) + Number(ts.ot_hrs ?? 0)).toFixed(1)}h
                        </td>
                        <td className="py-3 pr-3 text-right tabular-nums text-xs text-caramel font-semibold whitespace-nowrap">
                          {fmtPeso(Number(ts.deployment_allowance ?? 0))}
                        </td>
                        <td className="py-3 pr-3 text-right font-bold tabular-nums whitespace-nowrap">
                          {fmtPeso(Number(ts.net_pay ?? 0))}
                        </td>
                        <td className="py-3 text-right">
                          <button
                            type="button"
                            onClick={() => setSelectedSlip(ts)}
                            className="inline-flex items-center gap-1 rounded-xl bg-latte px-3 py-1.5 text-xs font-semibold text-espresso hover:bg-caramel hover:text-white transition-colors whitespace-nowrap"
                          >
                            <FileText className="h-3.5 w-3.5" /> PDF
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* PART 3: PHILIPPINE DOLE PD 851 13TH MONTH PAY ENGINE */}
      {activeTab === 'thirteenth' && (
        <div className="space-y-6">
          <section className="coffee-card p-5 sm:p-6 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h2 className="font-heading text-lg font-bold text-espresso">
                  13th Month Pay Engine — Philippine DOLE PD 851
                </h2>
                <p className="text-xs text-roast/70 mt-0.5">
                  Computed strictly as <strong>Total Basic Salary Earned ÷ 12</strong> for calendar year {thirteenthYear}. Overtime, Night Differential, Holiday premiums, cash allowances, and non-taxable deployment per diem are automatically excluded.
                </p>
              </div>
              <button
                type="button"
                onClick={handleExportThirteenthMonthCsv}
                disabled={filteredThirteenthRows.length === 0}
                className="btn-primary text-xs min-h-[44px] px-4 whitespace-nowrap shrink-0 disabled:opacity-45"
              >
                <Download className="h-4 w-4 text-caramel" /> Export 13th Month CSV ({filteredThirteenthRows.length})
              </button>
            </div>

            {/* Summary KPI Strip */}
            <div className="grid gap-3 sm:grid-cols-3 pt-3 border-t border-stone-200">
              <div className="rounded-2xl border border-stone-200 bg-latte/30 p-4">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-roast/60">
                  Total Basic Pay Used ({thirteenthYear})
                </p>
                <p className="mt-1 font-heading text-xl font-black text-espresso tabular-nums">
                  {fmtPeso(thirteenthReport.totals.totalBasicPayYtd)}
                </p>
                <p className="text-[11px] text-roast/65 tabular-nums mt-0.5">
                  {thirteenthReport.totals.eligibleCount} / {thirteenthReport.totals.headcount} PD 851 eligible (≥ 1 mo)
                </p>
              </div>
              <div className="rounded-2xl border border-stone-200 bg-latte/30 p-4">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-roast/60">
                  Excluded Earnings (OT/ND/Holiday/Per Diem)
                </p>
                <p className="mt-1 font-heading text-xl font-black text-roast tabular-nums">
                  {fmtPeso(thirteenthReport.totals.excludedEarningsYtd)}
                </p>
                <p className="text-[11px] text-roast/65 mt-0.5">
                  Auto-excluded per DOLE PD 851 guidelines
                </p>
              </div>
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-800">
                  Accrued 13th Month Liability (÷ 12)
                </p>
                <p className="mt-1 font-heading text-xl font-black text-emerald-800 tabular-nums">
                  {fmtPeso(thirteenthReport.totals.totalAccruedLiability)}
                </p>
                <p className="text-[11px] text-emerald-800/80 mt-0.5">
                  {includePreviewShifts ? 'Finalized timesheets + completed shift preview' : 'Finalized timesheets only'}
                </p>
              </div>
            </div>

            {/* Filters */}
            <div className="flex flex-wrap items-end justify-between gap-3 pt-2 border-t border-stone-200">
              <div className="grid gap-3 sm:grid-cols-3 flex-1 min-w-[260px]">
                <label className="text-xs font-semibold text-roast/75">
                  Calendar Year
                  <select
                    value={thirteenthYear}
                    onChange={(e) => setThirteenthYear(Number(e.target.value))}
                    className="input-field mt-1 min-h-[42px] text-xs tabular-nums"
                  >
                    {availableThirteenthYears.map((yr) => (
                      <option key={yr} value={yr}>
                        {yr}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs font-semibold text-roast/75">
                  Branch Filter
                  <select
                    value={thirteenthBranch}
                    onChange={(e) => setThirteenthBranch(e.target.value)}
                    className="input-field mt-1 min-h-[42px] text-xs"
                  >
                    <option value="ALL">All Branches</option>
                    {branchOptions.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs font-semibold text-roast/75">
                  Role Filter
                  <select
                    value={thirteenthRole}
                    onChange={(e) => setThirteenthRole(e.target.value)}
                    className="input-field mt-1 min-h-[42px] text-xs"
                  >
                    <option value="ALL">All Roles</option>
                    {roleOptions.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="inline-flex items-center gap-2 min-h-[42px] px-3 rounded-xl border border-stone-200 bg-latte/35 text-xs font-semibold text-espresso cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includePreviewShifts}
                  onChange={(e) => setIncludePreviewShifts(e.target.checked)}
                  className="h-4 w-4 rounded border-stone-300 text-caramel focus:ring-caramel"
                />
                <span>Include completed unprocessed shifts</span>
              </label>
            </div>
          </section>

          {/* Liability by Branch & by Role */}
          <div className="grid gap-6 xl:grid-cols-2">
            <section className="coffee-card p-5 sm:p-6 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-heading text-base font-bold text-espresso flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-caramel" /> 13th Month Liability by Branch
                </h3>
                <span className="text-xs text-roast/60">Click row to filter</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-stone-200 text-[11px] uppercase tracking-wider text-roast/60">
                    <tr>
                      <th className="py-2 pr-3">Branch</th>
                      <th className="py-2 pr-3 text-right">Eligible</th>
                      <th className="py-2 pr-3 text-right">Basic YTD</th>
                      <th className="py-2 text-right">Accrued Liability</th>
                    </tr>
                  </thead>
                  <tbody>
                    {thirteenthReport.byBranch.map((row) => {
                      const selected = thirteenthBranch === row.key;
                      return (
                        <tr
                          key={row.key}
                          onClick={() => setThirteenthBranch(selected ? 'ALL' : row.key)}
                          className={`border-b border-stone-100 last:border-none cursor-pointer transition-colors ${
                            selected ? 'bg-caramel/15 font-semibold' : 'hover:bg-latte/40'
                          }`}
                        >
                          <td className="py-2.5 pr-3 font-semibold text-espresso whitespace-nowrap">
                            {row.key}
                          </td>
                          <td className="py-2.5 pr-3 text-right tabular-nums">
                            {row.eligibleCount} / {row.headcount}
                          </td>
                          <td className="py-2.5 pr-3 text-right tabular-nums">
                            {fmtPeso(row.totalBasicPayYtd)}
                          </td>
                          <td className="py-2.5 text-right tabular-nums font-bold text-emerald-800">
                            {fmtPeso(row.accruedLiability)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="coffee-card p-5 sm:p-6 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-heading text-base font-bold text-espresso flex items-center gap-2">
                  <Users className="h-4 w-4 text-caramel" /> 13th Month Liability by Role
                </h3>
                <span className="text-xs text-roast/60">Click row to filter</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-stone-200 text-[11px] uppercase tracking-wider text-roast/60">
                    <tr>
                      <th className="py-2 pr-3">Role</th>
                      <th className="py-2 pr-3 text-right">Eligible</th>
                      <th className="py-2 pr-3 text-right">Basic YTD</th>
                      <th className="py-2 text-right">Accrued Liability</th>
                    </tr>
                  </thead>
                  <tbody>
                    {thirteenthReport.byRole.map((row) => {
                      const selected = thirteenthRole === row.key;
                      return (
                        <tr
                          key={row.key}
                          onClick={() => setThirteenthRole(selected ? 'ALL' : row.key)}
                          className={`border-b border-stone-100 last:border-none cursor-pointer transition-colors ${
                            selected ? 'bg-caramel/15 font-semibold' : 'hover:bg-latte/40'
                          }`}
                        >
                          <td className="py-2.5 pr-3 font-semibold text-espresso whitespace-nowrap">
                            {row.key}
                          </td>
                          <td className="py-2.5 pr-3 text-right tabular-nums">
                            {row.eligibleCount} / {row.headcount}
                          </td>
                          <td className="py-2.5 pr-3 text-right tabular-nums">
                            {fmtPeso(row.totalBasicPayYtd)}
                          </td>
                          <td className="py-2.5 text-right tabular-nums font-bold text-emerald-800">
                            {fmtPeso(row.accruedLiability)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          {/* Employee-Level Audit Ledger */}
          <section className="coffee-card p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h3 className="font-heading text-base font-bold text-espresso flex items-center gap-2">
                  <Gift className="h-4 w-4 text-caramel" /> Employee 13th Month Accrual Audit ({thirteenthYear})
                </h3>
                <p className="text-xs text-roast/65 mt-0.5 tabular-nums">
                  Showing {filteredThirteenthRows.length} employee{filteredThirteenthRows.length === 1 ? '' : 's'}
                  {(thirteenthBranch !== 'ALL' || thirteenthRole !== 'ALL') && ' (filtered)'}
                </p>
              </div>
              {(thirteenthBranch !== 'ALL' || thirteenthRole !== 'ALL') && (
                <button
                  type="button"
                  onClick={() => {
                    setThirteenthBranch('ALL');
                    setThirteenthRole('ALL');
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-caramel hover:underline"
                >
                  <X className="h-3.5 w-3.5" /> Reset Branch/Role Filter
                </button>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-stone-200 text-xs uppercase tracking-wider text-roast/60">
                  <tr>
                    <th className="py-2 pr-3">Employee &amp; Role</th>
                    <th className="py-2 pr-3">Branch</th>
                    <th className="py-2 pr-3">PD 851 Eligibility</th>
                    <th className="py-2 pr-3 text-right">Shifts</th>
                    <th className="py-2 pr-3 text-right">Basic Pay YTD</th>
                    <th className="py-2 pr-3 text-right">Excluded</th>
                    <th className="py-2 text-right">Accrued (÷ 12)</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredThirteenthRows.map((row) => (
                    <tr key={row.empId} className="border-b border-stone-100 last:border-none">
                      <td className="py-3 pr-3 whitespace-nowrap">
                        <p className="font-semibold text-espresso leading-tight">{row.employeeName}</p>
                        <p className="text-[11px] text-roast/65">
                          <span className="font-mono">{row.empId}</span> · {row.role}
                        </p>
                      </td>
                      <td className="py-3 pr-3 text-xs whitespace-nowrap">{row.branch}</td>
                      <td className="py-3 pr-3 text-xs">
                        <p className={`font-semibold ${row.isEligible ? 'text-emerald-700' : 'text-amber-800'}`}>
                          {row.isEligible ? 'Eligible' : 'Not Yet Eligible'}
                        </p>
                        <p className="text-[11px] text-roast/60">{row.eligibilityReason}</p>
                      </td>
                      <td className="py-3 pr-3 text-right text-xs tabular-nums whitespace-nowrap">
                        {row.workedShiftsCount}
                        {includePreviewShifts && row.previewShiftsCount > 0 && (
                          <span className="text-caramel font-semibold"> +{row.previewShiftsCount}</span>
                        )}
                      </td>
                      <td className="py-3 pr-3 text-right text-xs font-semibold tabular-nums whitespace-nowrap">
                        {fmtPeso(row.totalBasicPayYtd)}
                      </td>
                      <td className="py-3 pr-3 text-right text-xs text-roast/65 tabular-nums whitespace-nowrap">
                        {fmtPeso(row.excludedEarningsYtd)}
                      </td>
                      <td className="py-3 text-right font-bold text-emerald-800 tabular-nums whitespace-nowrap">
                        {fmtPeso(row.accruedThirteenthMonth)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* PART 4: P&L ANALYTICS & PHILIPPINE HOLIDAY CALENDAR */}
      {activeTab === 'pnl' && (
        <div className="space-y-6">
          <section className="coffee-card p-6">
            <h2 className="font-heading text-lg font-bold mb-4">
              True Cost-Center P&amp;L: Sales vs Labor Burn by Worked Branch
            </h2>
            <div className="h-72">
              <Bar
                data={{
                  labels: branchSet.map((b) => b.replace(/^Calle\s+/i, '')),
                  datasets: [
                    { label: 'POS Revenue (₱)', data: salesByBranch, backgroundColor: '#1C0F0A', borderRadius: 10 },
                    { label: 'Labor Cost (₱)', data: laborByBranch, backgroundColor: '#C67C4E', borderRadius: 10 }
                  ]
                }}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  plugins: { legend: { position: 'top' } }
                }}
              />
            </div>
          </section>

          <HolidayCalendarPanel holidays={holidays} onRefresh={load} />
        </div>
      )}

      <PayslipModal timesheet={selectedSlip} onClose={() => setSelectedSlip(null)} />
    </div>
  );
};
