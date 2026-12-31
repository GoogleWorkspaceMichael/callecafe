import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Swal from 'sweetalert2';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Download,
  MailCheck,
  RefreshCw,
  Search,
  Send,
  X
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { cipherService } from '../di/container';
import { canManagePayslipNotices } from '../config/constants';
import type { Location, Staff, Timesheet } from '../types/database.types';
import {
  buildDefaultPayslipMemoText,
  buildPayslipNoticesAuditCsv,
  collectPayoutPeriodsForNotices,
  type PayslipNoticeRecord,
  type PayslipNoticeResponseState,
  type PayslipPayoutKind
} from '../domain/payroll/PayslipNoticeEngine';
import {
  listPayslipNotices,
  remindPayslipNotices,
  resolvePayslipNoticeIssue,
  sendPayslipNotices
} from '../core/adapters/PayslipNoticeService';

export interface PayslipReceiptTrackerPanelProps {
  staff: Staff[];
  timesheets: Timesheet[];
  locations: Location[];
  onCountsChange?: (counts: { pending: number; issues: number; acknowledged: number; total: number }) => void;
}

type StatusFilter = 'ALL' | PayslipNoticeResponseState;

const CUSTOM_PERIOD_VALUE = '__CUSTOM__';

const fmtPhp = (n: number): string =>
  `₱${Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const fmtTimestamp = (iso: string | null): string => {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('en-PH', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    });
  } catch {
    return iso.slice(0, 16);
  }
};

export const PayslipReceiptTrackerPanel: React.FC<PayslipReceiptTrackerPanelProps> = ({
  staff,
  timesheets,
  locations,
  onCountsChange
}) => {
  const { user } = useAuth();
  const [notices, setNotices] = useState<PayslipNoticeRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState(false);

  // Filters
  const [periodFilter, setPeriodFilter] = useState<string>('ALL');
  const [branchFilter, setBranchFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Composer Modal state
  const [showComposer, setShowComposer] = useState(false);
  const [selectedPeriodKey, setSelectedPeriodKey] = useState<string>('');
  const [customPeriodLabel, setCustomPeriodLabel] = useState<string>('');
  const [customPayoutKind, setCustomPayoutKind] = useState<PayslipPayoutKind>('CUTOFF');
  const [composerBranch, setComposerBranch] = useState<string>('ALL');
  const [memoText, setMemoText] = useState<string>('');
  const [selectedEmpIds, setSelectedEmpIds] = useState<Set<string>>(new Set());

  const canManage = canManagePayslipNotices(user?.role);

  const staffLookup = useMemo(() => {
    const map = new Map<string, Staff & { displayName: string }>();
    for (const s of staff) {
      map.set(s.emp_id, {
        ...s,
        displayName: cipherService.decryptName(s.name) || s.emp_id
      });
    }
    return map;
  }, [staff]);

  const payoutPeriods = useMemo(() => {
    return collectPayoutPeriodsForNotices(timesheets, (raw) => cipherService.decryptName(raw));
  }, [timesheets]);

  const loadNotices = useCallback(async () => {
    if (!canManage) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const list = await listPayslipNotices({ scope: 'all' });
      setNotices(list);
    } catch (err) {
      console.error('Failed to load payslip notices:', err);
    } finally {
      setLoading(false);
    }
  }, [canManage]);

  useEffect(() => {
    void loadNotices();
  }, [loadNotices]);

  // Notify parent hub of summary counters
  useEffect(() => {
    if (!onCountsChange) return;
    let pending = 0;
    let issues = 0;
    let acknowledged = 0;
    for (const n of notices) {
      if (n.responseState === 'ACKNOWLEDGED') acknowledged += 1;
      else if (n.responseState === 'ISSUE_REPORTED') issues += 1;
      else pending += 1;
    }
    onCountsChange({ pending, issues, acknowledged, total: notices.length });
  }, [notices, onCountsChange]);

  const distinctPeriods = useMemo(() => {
    const map = new Map<string, { key: string; label: string }>();
    for (const n of notices) {
      if (!map.has(n.periodKey)) {
        map.set(n.periodKey, { key: n.periodKey, label: n.periodLabel });
      }
    }
    return Array.from(map.values());
  }, [notices]);

  const branchOptions = useMemo(() => {
    const set = new Set<string>();
    for (const loc of locations) {
      if (loc.name) set.add(loc.name);
    }
    for (const s of staff) {
      if (s.branch) set.add(s.branch);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [locations, staff]);

  const filteredNotices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return notices.filter((n) => {
      if (periodFilter !== 'ALL' && n.periodKey !== periodFilter) return false;
      const st = staffLookup.get(n.empId);
      if (branchFilter !== 'ALL' && (st?.branch || '') !== branchFilter) return false;
      if (statusFilter !== 'ALL' && n.responseState !== statusFilter) return false;
      if (q) {
        const hay = `${n.empId} ${st?.displayName || ''} ${st?.branch || ''} ${n.periodLabel}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [notices, periodFilter, branchFilter, statusFilter, searchQuery, staffLookup]);

  const summaryCounts = useMemo(() => {
    let confirmed = 0;
    let pending = 0;
    let issues = 0;
    for (const n of filteredNotices) {
      if (n.responseState === 'ACKNOWLEDGED') confirmed += 1;
      else if (n.responseState === 'ISSUE_REPORTED') issues += 1;
      else pending += 1;
    }
    return {
      total: filteredNotices.length,
      confirmed,
      pending,
      issues
    };
  }, [filteredNotices]);

  const pendingMemoIdsInView = useMemo(
    () => filteredNotices.filter((n) => n.responseState === 'PENDING').map((n) => n.memoId),
    [filteredNotices]
  );

  // Composer derived data
  const activePeriodOption = useMemo(
    () => payoutPeriods.find((p) => p.periodKey === selectedPeriodKey) ?? null,
    [payoutPeriods, selectedPeriodKey]
  );

  const effectiveComposerPeriodKey = useMemo(() => {
    if (selectedPeriodKey === CUSTOM_PERIOD_VALUE) {
      const slug = customPeriodLabel
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 28);
      return slug ? `CUSTOM-${slug}` : '';
    }
    return selectedPeriodKey;
  }, [selectedPeriodKey, customPeriodLabel]);

  const alreadySentForComposerPeriod = useMemo(() => {
    const set = new Set<string>();
    if (!effectiveComposerPeriodKey) return set;
    for (const n of notices) {
      if (n.periodKey === effectiveComposerPeriodKey) {
        set.add(n.empId);
      }
    }
    return set;
  }, [notices, effectiveComposerPeriodKey]);

  const composerCandidates = useMemo(() => {
    if (selectedPeriodKey === CUSTOM_PERIOD_VALUE) {
      return staff
        .filter((s) => s.account_status !== 'Suspended')
        .map((s) => ({
          empId: s.emp_id,
          employeeName: cipherService.decryptName(s.name) || s.emp_id,
          role: s.role,
          branch: s.branch,
          netPay: 0
        }))
        .filter((r) => composerBranch === 'ALL' || r.branch === composerBranch)
        .sort((a, b) => a.employeeName.localeCompare(b.employeeName));
    }
    if (!activePeriodOption) return [];
    return activePeriodOption.recipients.filter(
      (r) => composerBranch === 'ALL' || r.branch === composerBranch
    );
  }, [selectedPeriodKey, activePeriodOption, staff, composerBranch]);

  const openComposer = () => {
    const defaultPeriod = payoutPeriods[0];
    if (defaultPeriod) {
      setSelectedPeriodKey(defaultPeriod.periodKey);
      setMemoText(buildDefaultPayslipMemoText(defaultPeriod.periodLabel, defaultPeriod.payoutKind));
      const existingSet = new Set(
        notices.filter((n) => n.periodKey === defaultPeriod.periodKey).map((n) => n.empId)
      );
      setSelectedEmpIds(
        new Set(defaultPeriod.recipients.filter((r) => !existingSet.has(r.empId)).map((r) => r.empId))
      );
    } else {
      setSelectedPeriodKey(CUSTOM_PERIOD_VALUE);
      setCustomPeriodLabel('');
      setCustomPayoutKind('CUTOFF');
      setMemoText(buildDefaultPayslipMemoText('this payroll period', 'CUTOFF'));
      setSelectedEmpIds(new Set());
    }
    setComposerBranch('ALL');
    setShowComposer(true);
  };

  const handlePeriodSelectionChange = (nextKey: string) => {
    setSelectedPeriodKey(nextKey);
    if (nextKey === CUSTOM_PERIOD_VALUE) {
      setMemoText(buildDefaultPayslipMemoText(customPeriodLabel || 'this payroll period', customPayoutKind));
      setSelectedEmpIds(new Set());
      return;
    }
    const found = payoutPeriods.find((p) => p.periodKey === nextKey);
    if (found) {
      setMemoText(buildDefaultPayslipMemoText(found.periodLabel, found.payoutKind));
      const existingSet = new Set(
        notices.filter((n) => n.periodKey === found.periodKey).map((n) => n.empId)
      );
      setSelectedEmpIds(
        new Set(found.recipients.filter((r) => !existingSet.has(r.empId)).map((r) => r.empId))
      );
    }
  };

  const toggleRecipient = (empId: string) => {
    setSelectedEmpIds((prev) => {
      const next = new Set(prev);
      if (next.has(empId)) next.delete(empId);
      else next.add(empId);
      return next;
    });
  };

  const selectAllUnnotified = () => {
    const next = new Set(selectedEmpIds);
    for (const c of composerCandidates) {
      if (!alreadySentForComposerPeriod.has(c.empId)) {
        next.add(c.empId);
      }
    }
    setSelectedEmpIds(next);
  };

  const clearSelectedRecipients = () => {
    setSelectedEmpIds(new Set());
  };

  const handleSendNotices = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    const isCustom = selectedPeriodKey === CUSTOM_PERIOD_VALUE;
    const periodLabel = isCustom
      ? customPeriodLabel.trim()
      : activePeriodOption?.periodLabel || '';
    const periodKey = effectiveComposerPeriodKey;
    const payoutKind: PayslipPayoutKind = isCustom
      ? customPayoutKind
      : activePeriodOption?.payoutKind || 'CUTOFF';

    if (!periodKey || !periodLabel) {
      void Swal.fire({
        icon: 'warning',
        title: 'Period Required',
        text: 'Select a finalized payout period or enter a custom period label.'
      });
      return;
    }

    const allSourceRecipients = isCustom
      ? staff.map((s) => ({ empId: s.emp_id, netPay: 0 }))
      : (activePeriodOption?.recipients ?? []).map((r) => ({ empId: r.empId, netPay: r.netPay }));

    const recipients = allSourceRecipients.filter(
      (r) => selectedEmpIds.has(r.empId) && !alreadySentForComposerPeriod.has(r.empId)
    );

    if (recipients.length === 0) {
      void Swal.fire({
        icon: 'info',
        title: 'No Recipients Selected',
        text: 'Select at least one employee who has not yet received a notice for this period.'
      });
      return;
    }

    setBusyAction(true);
    try {
      const issuerName = cipherService.decryptName(user.name) || user.emp_id;
      const result = await sendPayslipNotices({
        periodKey,
        periodLabel,
        payoutKind,
        memoText: memoText.trim() || buildDefaultPayslipMemoText(periodLabel, payoutKind),
        recipients,
        issuer: {
          empId: user.emp_id,
          name: issuerName,
          role: user.role
        }
      });

      if (!result.ok) {
        void Swal.fire({ icon: 'error', title: 'Could Not Send Notice', text: result.error });
        return;
      }

      setShowComposer(false);
      await loadNotices();
      void Swal.fire({
        icon: 'success',
        title: 'Payslip Notices Sent',
        text:
          result.skippedCount > 0
            ? `Delivered to ${result.sentCount} employee(s). ${result.skippedCount} already had a notice for this period.`
            : `Delivered Payslip Receipt notice to ${result.sentCount} employee(s). Employees who have not confirmed will remain marked as Not Yet Received.`,
        timer: 3200,
        showConfirmButton: false
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleRemind = async (memoIds: string[], label: string) => {
    if (!user || memoIds.length === 0) return;
    const confirm = await Swal.fire({
      icon: 'question',
      title: 'Send Acknowledgement Reminder?',
      text: `Send a follow-up reminder to ${label} who have not yet confirmed receipt of their payslip?`,
      showCancelButton: true,
      confirmButtonText: 'Send Reminder',
      confirmButtonColor: '#C67C4E'
    });
    if (!confirm.isConfirmed) return;

    setBusyAction(true);
    try {
      const res = await remindPayslipNotices({
        memoIds,
        actorRole: user.role
      });
      if (!res.ok) {
        void Swal.fire({ icon: 'error', title: 'Reminder Failed', text: res.error });
        return;
      }
      await loadNotices();
      void Swal.fire({
        icon: 'success',
        title: 'Reminder Sent',
        text: `Updated ${res.remindedCount} unacknowledged notice(s).`,
        timer: 2200,
        showConfirmButton: false
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleResolveIssue = async (notice: PayslipNoticeRecord) => {
    if (!user) return;
    const empName = staffLookup.get(notice.empId)?.displayName || notice.empId;
    const prompt = await Swal.fire({
      title: `Resolve Reported Issue · ${empName}`,
      html: `<p style="text-align:left;font-size:13px;color:#6F5A4B;margin-bottom:8px;"><strong>Employee reported:</strong> ${notice.issueNote ? notice.issueNote.replace(/</g, '&lt;').replace(/>/g, '&gt;') : 'No note provided.'}</p><p style="text-align:left;font-size:12px;color:#6F5A4B;">Enter your Finance/HR resolution note below. The notice will return to <strong>Not Yet Received</strong> so the employee can confirm receipt.</p>`,
      input: 'textarea',
      inputPlaceholder: 'e.g., Re-credited bank transfer via InstaPay ref #48291, please verify and confirm receipt.',
      inputAttributes: { maxlength: '500' },
      showCancelButton: true,
      confirmButtonText: 'Mark Resolved & Re-request Confirmation',
      confirmButtonColor: '#C67C4E',
      inputValidator: (val) => {
        if (!val || !val.trim()) return 'Please provide a brief resolution note for the employee.';
        return null;
      }
    });

    if (!prompt.isConfirmed || !prompt.value) return;

    setBusyAction(true);
    try {
      const resolverName = cipherService.decryptName(user.name) || user.emp_id;
      const res = await resolvePayslipNoticeIssue({
        memoId: notice.memoId,
        resolutionNote: String(prompt.value).trim(),
        resolverName,
        actorRole: user.role
      });
      if (!res.ok) {
        void Swal.fire({ icon: 'error', title: 'Update Failed', text: res.error });
        return;
      }
      await loadNotices();
      void Swal.fire({
        icon: 'success',
        title: 'Issue Marked Resolved',
        text: `${empName} will now see your note and can confirm receipt of their payslip.`,
        timer: 2600,
        showConfirmButton: false
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleExportCsv = () => {
    if (filteredNotices.length === 0) {
      void Swal.fire({ icon: 'info', title: 'Nothing to Export', text: 'No payslip notices match the current filter.' });
      return;
    }
    const csv = buildPayslipNoticesAuditCsv(filteredNotices, staffLookup);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `calle-cafe-payslip-receipts-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!canManage) {
    return null;
  }

  return (
    <section className="bg-white border border-[#E2D9CE] rounded-xl p-5 sm:p-6 space-y-5">
      {/* Header & Action Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#EFE8DF] pb-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[#1C0F0A]">
            <MailCheck className="w-5 h-5 text-[#C67C4E] shrink-0" />
            <h2 className="text-lg font-bold tracking-tight">Payslip Receipt Notices & Acknowledgement</h2>
          </div>
          <p className="text-xs text-[#6F5A4B] mt-1">
            Issue receipt notices per cutoff or 13th Month release. Unacknowledged staff remain flagged as Not Yet Received until they confirm.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={openComposer}
            disabled={busyAction}
            className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 py-2 rounded-lg bg-[#C67C4E] hover:bg-[#B26A3E] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            Send Payslip Notice
          </button>

          <button
            type="button"
            onClick={() =>
              void handleRemind(
                pendingMemoIdsInView,
                `${pendingMemoIdsInView.length} unacknowledged employee(s)`
              )
            }
            disabled={busyAction || pendingMemoIdsInView.length === 0}
            className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg border border-[#E2D9CE] bg-[#FAF8F5] hover:bg-[#F1E9DB] text-[#1C0F0A] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <Bell className="w-3.5 h-3.5 text-[#C67C4E]" />
            Remind Pending ({pendingMemoIdsInView.length})
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredNotices.length === 0}
            className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg border border-[#E2D9CE] bg-white hover:bg-[#FAF8F5] text-[#1C0F0A] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <Download className="w-3.5 h-3.5 text-[#6F5A4B]" />
            Export CSV
          </button>

          <button
            type="button"
            onClick={() => void loadNotices()}
            disabled={loading}
            aria-label="Refresh payslip notices"
            className="inline-flex items-center justify-center min-h-[40px] w-10 rounded-lg border border-[#E2D9CE] bg-white hover:bg-[#FAF8F5] text-[#6F5A4B] transition-colors shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 min-[360px]:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[#FAF8F5] border border-[#E2D9CE] rounded-xl p-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6F5A4B]">Total Notices Sent</p>
          <p className="text-2xl font-bold text-[#1C0F0A] tabular-nums mt-1">{summaryCounts.total}</p>
        </div>
        <div className="bg-[#FAF8F5] border border-[#E2D9CE] rounded-xl p-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6F5A4B]">Confirmed Received</p>
          <p className="text-2xl font-bold text-emerald-700 tabular-nums mt-1">{summaryCounts.confirmed}</p>
        </div>
        <div className="bg-[#FAF8F5] border border-[#E2D9CE] rounded-xl p-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6F5A4B]">Not Yet Received</p>
          <p className="text-2xl font-bold text-amber-700 tabular-nums mt-1">{summaryCounts.pending}</p>
        </div>
        <div className="bg-[#FAF8F5] border border-[#E2D9CE] rounded-xl p-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6F5A4B]">Issue Reported</p>
          <p className="text-2xl font-bold text-rose-700 tabular-nums mt-1">{summaryCounts.issues}</p>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col md:flex-row flex-wrap items-stretch md:items-center gap-2.5">
        <div className="relative flex-1 min-w-0 sm:min-w-[200px]">
          <Search className="w-4 h-4 text-[#8C7565] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search employee name, ID, or period..."
            className="w-full min-h-[40px] pl-9 pr-3 py-2 rounded-lg border border-[#E2D9CE] bg-white text-xs text-[#1C0F0A] placeholder:text-[#9A8576] focus:outline-none focus:border-[#C67C4E]"
          />
        </div>

        <select
          value={periodFilter}
          onChange={(e) => setPeriodFilter(e.target.value)}
          aria-label="Filter by payout period"
          className="min-h-[40px] px-3 py-2 rounded-lg border border-[#E2D9CE] bg-white text-xs text-[#1C0F0A] focus:outline-none focus:border-[#C67C4E]"
        >
          <option value="ALL">All Periods</option>
          {distinctPeriods.map((p) => (
            <option key={p.key} value={p.key}>
              {p.label}
            </option>
          ))}
        </select>

        <select
          value={branchFilter}
          onChange={(e) => setBranchFilter(e.target.value)}
          aria-label="Filter by branch"
          className="min-h-[40px] px-3 py-2 rounded-lg border border-[#E2D9CE] bg-white text-xs text-[#1C0F0A] focus:outline-none focus:border-[#C67C4E]"
        >
          <option value="ALL">All Branches</option>
          {branchOptions.map((b) => (
            <option key={b} value={b}>
              {b}
            </option>
          ))}
        </select>

        <div className="inline-flex rounded-lg border border-[#E2D9CE] bg-[#FAF8F5] p-0.5 shrink-0">
          {(
            [
              { id: 'ALL', label: 'All' },
              { id: 'PENDING', label: 'Not Received' },
              { id: 'ACKNOWLEDGED', label: 'Confirmed' },
              { id: 'ISSUE_REPORTED', label: 'Issues' }
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`min-h-[34px] px-3 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                statusFilter === tab.id
                  ? 'bg-[#1C0F0A] text-[#FAF8F5]'
                  : 'text-[#6F5A4B] hover:text-[#1C0F0A]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Audit Table */}
      {loading ? (
        <div className="py-12 text-center text-xs text-[#6F5A4B]">Loading payslip receipt records...</div>
      ) : filteredNotices.length === 0 ? (
        <div className="py-12 px-4 text-center border border-dashed border-[#E2D9CE] rounded-xl bg-[#FAF8F5]">
          <p className="text-sm font-semibold text-[#1C0F0A]">
            {notices.length === 0 ? 'No payslip receipt notices sent yet' : 'No notices match your filters'}
          </p>
          <p className="text-xs text-[#6F5A4B] mt-1 max-w-md mx-auto">
            {notices.length === 0
              ? 'Click "Send Payslip Notice" after releasing a cutoff or 13th Month payout to ask staff to confirm receipt.'
              : 'Try clearing the search query or switching the period/status filters.'}
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto border border-[#E2D9CE] rounded-xl">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#FAF8F5] border-b border-[#E2D9CE] text-[11px] font-semibold uppercase tracking-wider text-[#6F5A4B]">
                <th className="py-3 px-4">Employee & Branch</th>
                <th className="py-3 px-4">Period & Net Pay</th>
                <th className="py-3 px-4">Receipt Status</th>
                <th className="py-3 px-4">Audit Trail / Note</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFE8DF] text-xs">
              {filteredNotices.map((notice) => {
                const st = staffLookup.get(notice.empId);
                const empName = st?.displayName || notice.empId;
                return (
                  <tr key={notice.memoId} className="hover:bg-[#FAF8F5]/70 transition-colors align-top">
                    <td className="py-3.5 px-4">
                      <p className="font-semibold text-[#1C0F0A]">{empName}</p>
                      <p className="text-[11px] text-[#6F5A4B] mt-0.5 tabular-nums">
                        {notice.empId}
                        {st?.role ? ` · ${st.role}` : ''}
                        {st?.branch ? ` · ${st.branch}` : ''}
                      </p>
                    </td>

                    <td className="py-3.5 px-4">
                      <p className="font-medium text-[#1C0F0A]">{notice.periodLabel}</p>
                      <p className="text-[11px] text-[#6F5A4B] mt-0.5 tabular-nums">
                        {notice.payoutKind === 'THIRTEENTH_MONTH' ? '13th Month Pay' : 'Regular Cutoff'}
                        {notice.netPay > 0 ? ` · ${fmtPhp(notice.netPay)}` : ''}
                      </p>
                    </td>

                    <td className="py-3.5 px-4">
                      {notice.responseState === 'ACKNOWLEDGED' ? (
                        <div className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>Confirmed Received</span>
                        </div>
                      ) : notice.responseState === 'ISSUE_REPORTED' ? (
                        <div className="inline-flex items-center gap-1.5 font-semibold text-rose-700">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>Issue Reported</span>
                        </div>
                      ) : (
                        <div className="font-semibold text-amber-700">Not Yet Received</div>
                      )}
                      {notice.reminderCount > 0 && notice.responseState !== 'ACKNOWLEDGED' && (
                        <p className="text-[11px] text-[#6F5A4B] mt-0.5 tabular-nums">
                          Reminded {notice.reminderCount}x · {fmtTimestamp(notice.lastRemindedAt)}
                        </p>
                      )}
                    </td>

                    <td className="py-3.5 px-4 max-w-xs">
                      {notice.responseState === 'ACKNOWLEDGED' ? (
                        <p className="text-[11px] text-[#6F5A4B] tabular-nums">
                          Confirmed {fmtTimestamp(notice.acknowledgedAt)}
                        </p>
                      ) : notice.responseState === 'ISSUE_REPORTED' ? (
                        <div className="space-y-1">
                          <p className="text-xs text-rose-800 font-medium break-words">
                            “{notice.issueNote || 'Reported issue with payslip.'}”
                          </p>
                          <p className="text-[11px] text-[#6F5A4B] tabular-nums">
                            Reported {fmtTimestamp(notice.issueReportedAt)}
                          </p>
                        </div>
                      ) : (
                        <div className="space-y-1">
                          <p className="text-[11px] text-[#6F5A4B] tabular-nums">
                            Sent by {notice.issuedByName} ({notice.issuedByRole}) · {fmtTimestamp(notice.issuedAt)}
                          </p>
                          {notice.resolutionNote && (
                            <p className="text-[11px] text-emerald-800">
                              Resolved by {notice.resolvedByName || 'Finance/HR'}: {notice.resolutionNote}
                            </p>
                          )}
                        </div>
                      )}
                    </td>

                    <td className="py-3.5 px-4 text-right">
                      {notice.responseState === 'ISSUE_REPORTED' ? (
                        <button
                          type="button"
                          onClick={() => void handleResolveIssue(notice)}
                          disabled={busyAction}
                          className="inline-flex items-center justify-center min-h-[34px] px-3 py-1 rounded-lg bg-[#1C0F0A] hover:bg-[#3D2516] text-[#FAF8F5] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                        >
                          Mark Resolved
                        </button>
                      ) : notice.responseState === 'PENDING' ? (
                        <button
                          type="button"
                          onClick={() => void handleRemind([notice.memoId], empName)}
                          disabled={busyAction}
                          className="inline-flex items-center justify-center gap-1 min-h-[34px] px-3 py-1 rounded-lg border border-[#E2D9CE] bg-white hover:bg-[#F1E9DB] text-[#1C0F0A] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                        >
                          <Bell className="w-3 h-3 text-[#C67C4E]" />
                          Remind
                        </button>
                      ) : (
                        <span className="text-[11px] font-medium text-[#6F5A4B]">Verified</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Send Payslip Receipt Notice Modal */}
      {showComposer && (
        <div
          className="fixed inset-0 z-50 bg-[#1C0F0A]/55 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="payslip-notice-composer-title"
        >
          <div className="bg-white border border-[#E2D9CE] rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[#EFE8DF] bg-[#FAF8F5]">
              <div>
                <h3 id="payslip-notice-composer-title" className="text-base font-bold text-[#1C0F0A]">
                  Send Payslip Receipt Notice
                </h3>
                <p className="text-xs text-[#6F5A4B] mt-0.5">
                  Staff will see this notice on their Staff Portal and My Profile until they confirm receipt.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowComposer(false)}
                aria-label="Close modal"
                className="w-9 h-9 rounded-lg flex items-center justify-center text-[#6F5A4B] hover:bg-[#EFE8DF] hover:text-[#1C0F0A] transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSendNotices} className="flex-1 overflow-y-auto p-5 space-y-4">
              {/* Period selector */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#1C0F0A]">
                  Payroll Period / Release
                </label>
                <select
                  value={selectedPeriodKey}
                  onChange={(e) => handlePeriodSelectionChange(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-[#E2D9CE] bg-white text-xs text-[#1C0F0A] focus:outline-none focus:border-[#C67C4E]"
                >
                  {payoutPeriods.map((p) => (
                    <option key={p.periodKey} value={p.periodKey}>
                      {p.periodLabel} ({p.recipients.length} paid staff)
                    </option>
                  ))}
                  <option value={CUSTOM_PERIOD_VALUE}>+ Custom / Manual Payout Period</option>
                </select>
              </div>

              {selectedPeriodKey === CUSTOM_PERIOD_VALUE && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-xl bg-[#FAF8F5] border border-[#E2D9CE]">
                  <div className="sm:col-span-2 space-y-1">
                    <label className="block text-[11px] font-semibold text-[#6F5A4B]">
                      Custom Period Label
                    </label>
                    <input
                      type="text"
                      value={customPeriodLabel}
                      onChange={(e) => setCustomPeriodLabel(e.target.value)}
                      placeholder="e.g., May 9 – May 23, 2026 · Cutoff 2"
                      required
                      maxLength={120}
                      className="w-full min-h-[38px] px-3 py-1.5 rounded-lg border border-[#E2D9CE] bg-white text-xs text-[#1C0F0A] focus:outline-none focus:border-[#C67C4E]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] font-semibold text-[#6F5A4B]">
                      Payout Type
                    </label>
                    <select
                      value={customPayoutKind}
                      onChange={(e) => setCustomPayoutKind(e.target.value as PayslipPayoutKind)}
                      className="w-full min-h-[38px] px-3 py-1.5 rounded-lg border border-[#E2D9CE] bg-white text-xs text-[#1C0F0A] focus:outline-none focus:border-[#C67C4E]"
                    >
                      <option value="CUTOFF">Regular Cutoff</option>
                      <option value="THIRTEENTH_MONTH">13th Month Pay</option>
                    </select>
                  </div>
                </div>
              )}

              {/* Memo Text */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#1C0F0A]">
                  Notice / Memo Message
                </label>
                <textarea
                  value={memoText}
                  onChange={(e) => setMemoText(e.target.value)}
                  rows={3}
                  maxLength={600}
                  className="w-full px-3 py-2 rounded-lg border border-[#E2D9CE] bg-white text-xs text-[#1C0F0A] focus:outline-none focus:border-[#C67C4E]"
                  placeholder="Write a clear instruction asking staff to confirm payslip receipt..."
                />
              </div>

              {/* Recipient Checklist */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-[#1C0F0A]">
                    Recipients ({selectedEmpIds.size} selected)
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={composerBranch}
                      onChange={(e) => setComposerBranch(e.target.value)}
                      className="min-h-[34px] px-2.5 py-1 rounded-lg border border-[#E2D9CE] bg-white text-[11px] text-[#1C0F0A]"
                    >
                      <option value="ALL">All Branches</option>
                      {branchOptions.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={selectAllUnnotified}
                      className="min-h-[34px] px-2.5 py-1 rounded-lg border border-[#E2D9CE] bg-[#FAF8F5] hover:bg-[#F1E9DB] text-[11px] font-semibold text-[#1C0F0A] cursor-pointer whitespace-nowrap"
                    >
                      Select Unnotified
                    </button>
                    <button
                      type="button"
                      onClick={clearSelectedRecipients}
                      className="min-h-[34px] px-2.5 py-1 rounded-lg border border-[#E2D9CE] bg-white hover:bg-[#FAF8F5] text-[11px] font-semibold text-[#6F5A4B] cursor-pointer whitespace-nowrap"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                <div className="max-h-56 overflow-y-auto border border-[#E2D9CE] rounded-xl divide-y divide-[#EFE8DF]">
                  {composerCandidates.length === 0 ? (
                    <div className="py-6 text-center text-xs text-[#6F5A4B]">
                      No employees available for this branch/period filter.
                    </div>
                  ) : (
                    composerCandidates.map((rec) => {
                      const alreadySent = alreadySentForComposerPeriod.has(rec.empId);
                      const checked = !alreadySent && selectedEmpIds.has(rec.empId);
                      return (
                        <label
                          key={rec.empId}
                          className={`flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs ${
                            alreadySent ? 'bg-[#FAF8F5] opacity-60 cursor-not-allowed' : 'hover:bg-[#FAF8F5] cursor-pointer'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={alreadySent}
                              onChange={() => toggleRecipient(rec.empId)}
                              className="w-4 h-4 rounded accent-[#C67C4E]"
                            />
                            <div className="min-w-0">
                              <p className="font-semibold text-[#1C0F0A] truncate">{rec.employeeName}</p>
                              <p className="text-[11px] text-[#6F5A4B] truncate">
                                {rec.empId} · {rec.role} · {rec.branch}
                              </p>
                            </div>
                          </div>
                          <div className="text-right shrink-0 tabular-nums">
                            {alreadySent ? (
                              <span className="text-[11px] font-semibold text-[#6F5A4B]">Already Sent</span>
                            ) : rec.netPay > 0 ? (
                              <span className="font-semibold text-[#1C0F0A]">{fmtPhp(rec.netPay)}</span>
                            ) : (
                              <span className="text-[11px] text-[#6F5A4B]">Manual</span>
                            )}
                          </div>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#EFE8DF]">
                <button
                  type="button"
                  onClick={() => setShowComposer(false)}
                  className="min-h-[40px] px-4 py-2 rounded-lg border border-[#E2D9CE] bg-white hover:bg-[#FAF8F5] text-xs font-semibold text-[#6F5A4B] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyAction || selectedEmpIds.size === 0}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-lg bg-[#C67C4E] hover:bg-[#B26A3E] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Send className="w-3.5 h-3.5" />
                  {busyAction ? 'Sending...' : `Send Notice (${selectedEmpIds.size})`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
};
