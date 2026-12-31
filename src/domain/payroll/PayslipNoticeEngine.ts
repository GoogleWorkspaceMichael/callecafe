import type { Memo, Staff, Timesheet } from '../../types/database.types';
import {
  groupPaidTimesheetsIntoCutoffPayslips,
  resolveCutoffWindowForDate,
  type CutoffPayslipSummary
} from './CutoffPayslipHelper';
import { safeNum } from './RegionalWageResolver';

export const PAYSLIP_NOTICE_PREFIX = 'PAYSLIP_NOTICE::';
export const PAYSLIP_NOTICE_MEMO_TYPE: Memo['type'] = 'Payslip Receipt';

export type PayslipPayoutKind = 'CUTOFF' | 'THIRTEENTH_MONTH';
export type PayslipNoticeResponseState = 'PENDING' | 'ACKNOWLEDGED' | 'ISSUE_REPORTED';

export interface PayslipNoticePayload {
  periodKey: string;
  periodLabel: string;
  payoutKind: PayslipPayoutKind;
  netPay: number;
  memoText: string;
  responseState: PayslipNoticeResponseState;
  issuedByEmpId: string;
  issuedByName: string;
  issuedByRole: string;
  issuedAt: string;
  acknowledgedAt: string | null;
  issueNote: string | null;
  issueReportedAt: string | null;
  reminderCount: number;
  lastRemindedAt: string | null;
  resolutionNote: string | null;
  resolvedByName: string | null;
  resolvedAt: string | null;
}

export interface PayslipNoticeRecord extends PayslipNoticePayload {
  memoId: string;
  empId: string;
  status: Memo['status'];
  createdAt: string;
}

export interface PayoutPeriodRecipient {
  empId: string;
  employeeName: string;
  role: string;
  branch: string;
  netPay: number;
}

export interface PayoutPeriodOption {
  periodKey: string;
  periodLabel: string;
  payoutKind: PayslipPayoutKind;
  sortDate: string;
  recipients: PayoutPeriodRecipient[];
}

const round2 = (v: number): number => Math.round(safeNum(v) * 100) / 100;

export function getPayslipPeriodKey(
  slip: Pick<CutoffPayslipSummary, 'kind' | 'periodEnd' | 'periodStart' | 'thirteenthMonthYear'>
): string {
  if (slip.kind === 'THIRTEENTH_MONTH') {
    const year = slip.thirteenthMonthYear ?? Number(String(slip.periodStart || slip.periodEnd || '').slice(0, 4));
    return `13M-${Number.isFinite(year) && year > 2000 ? year : 'CUSTOM'}`;
  }
  return resolveCutoffWindowForDate(slip.periodEnd || slip.periodStart).key;
}

export function isPayslipReceiptMemo(
  memo: Pick<Memo, 'type' | 'message'> | null | undefined
): boolean {
  if (!memo) return false;
  return (
    memo.type === PAYSLIP_NOTICE_MEMO_TYPE ||
    (typeof memo.message === 'string' && memo.message.startsWith(PAYSLIP_NOTICE_PREFIX))
  );
}

export function serializePayslipNoticeMessage(payload: PayslipNoticePayload): string {
  return `${PAYSLIP_NOTICE_PREFIX}${JSON.stringify(payload)}`;
}

export function parsePayslipNoticeMemo(memo: Memo | null | undefined): PayslipNoticeRecord | null {
  if (!memo || !isPayslipReceiptMemo(memo)) return null;
  if (typeof memo.message !== 'string' || !memo.message.startsWith(PAYSLIP_NOTICE_PREFIX)) {
    return null;
  }

  try {
    const raw = JSON.parse(memo.message.slice(PAYSLIP_NOTICE_PREFIX.length)) as Partial<PayslipNoticePayload>;
    if (!raw || typeof raw.periodKey !== 'string' || !raw.periodKey.trim()) return null;

    const payoutKind: PayslipPayoutKind =
      raw.payoutKind === 'THIRTEENTH_MONTH' ? 'THIRTEENTH_MONTH' : 'CUTOFF';

    let responseState: PayslipNoticeResponseState = 'PENDING';
    if (raw.responseState === 'ACKNOWLEDGED' || memo.status === 'Acknowledged') {
      responseState = 'ACKNOWLEDGED';
    } else if (raw.responseState === 'ISSUE_REPORTED') {
      responseState = 'ISSUE_REPORTED';
    }

    const createdAt = memo.created_at || raw.issuedAt || new Date().toISOString();

    return {
      memoId: memo.id,
      empId: memo.emp_id,
      status: responseState === 'ACKNOWLEDGED' ? 'Acknowledged' : 'Unread',
      createdAt,
      periodKey: raw.periodKey.trim(),
      periodLabel:
        typeof raw.periodLabel === 'string' && raw.periodLabel.trim()
          ? raw.periodLabel.trim()
          : raw.periodKey.trim(),
      payoutKind,
      netPay: round2(safeNum(raw.netPay)),
      memoText:
        typeof raw.memoText === 'string' && raw.memoText.trim()
          ? raw.memoText.trim()
          : 'Your official payslip is now ready. Please confirm once received.',
      responseState,
      issuedByEmpId: typeof raw.issuedByEmpId === 'string' ? raw.issuedByEmpId : '',
      issuedByName:
        typeof raw.issuedByName === 'string' && raw.issuedByName.trim()
          ? raw.issuedByName.trim()
          : memo.issued_by || 'Finance / HR',
      issuedByRole: typeof raw.issuedByRole === 'string' ? raw.issuedByRole : 'Finance',
      issuedAt: typeof raw.issuedAt === 'string' && raw.issuedAt ? raw.issuedAt : createdAt,
      acknowledgedAt: typeof raw.acknowledgedAt === 'string' && raw.acknowledgedAt ? raw.acknowledgedAt : null,
      issueNote: typeof raw.issueNote === 'string' && raw.issueNote.trim() ? raw.issueNote.trim() : null,
      issueReportedAt:
        typeof raw.issueReportedAt === 'string' && raw.issueReportedAt ? raw.issueReportedAt : null,
      reminderCount: Number.isFinite(Number(raw.reminderCount)) ? Math.max(0, Math.floor(Number(raw.reminderCount))) : 0,
      lastRemindedAt:
        typeof raw.lastRemindedAt === 'string' && raw.lastRemindedAt ? raw.lastRemindedAt : null,
      resolutionNote:
        typeof raw.resolutionNote === 'string' && raw.resolutionNote.trim() ? raw.resolutionNote.trim() : null,
      resolvedByName:
        typeof raw.resolvedByName === 'string' && raw.resolvedByName.trim() ? raw.resolvedByName.trim() : null,
      resolvedAt: typeof raw.resolvedAt === 'string' && raw.resolvedAt ? raw.resolvedAt : null
    };
  } catch {
    return null;
  }
}

export function buildDefaultPayslipMemoText(periodLabel: string, payoutKind: PayslipPayoutKind): string {
  if (payoutKind === 'THIRTEENTH_MONTH') {
    return `Your ${periodLabel} payslip has been released. Please review it under My Profile → Official Payslips and confirm receipt. If you did not receive your payout or noticed a discrepancy, select Report Issue.`;
  }
  return `Your official payslip for ${periodLabel} is now available under My Profile → Official Payslips. Please confirm once you have received your pay. If you have not received it or spotted a discrepancy, select Report Issue.`;
}

export function buildPayslipNoticeMemo(input: {
  id?: string;
  empId: string;
  periodKey: string;
  periodLabel: string;
  payoutKind: PayslipPayoutKind;
  netPay: number;
  memoText: string;
  issuedByEmpId: string;
  issuedByName: string;
  issuedByRole: string;
  nowIso?: string;
}): Memo {
  const nowIso = input.nowIso ?? new Date().toISOString();
  const cleanPeriodKey = input.periodKey.trim().slice(0, 48);
  const cleanPeriodLabel = input.periodLabel.trim().slice(0, 120) || cleanPeriodKey;
  const cleanMemoText =
    input.memoText.trim().slice(0, 600) || buildDefaultPayslipMemoText(cleanPeriodLabel, input.payoutKind);

  const payload: PayslipNoticePayload = {
    periodKey: cleanPeriodKey,
    periodLabel: cleanPeriodLabel,
    payoutKind: input.payoutKind,
    netPay: round2(safeNum(input.netPay)),
    memoText: cleanMemoText,
    responseState: 'PENDING',
    issuedByEmpId: input.issuedByEmpId.trim(),
    issuedByName: input.issuedByName.trim() || input.issuedByEmpId,
    issuedByRole: input.issuedByRole.trim() || 'Finance',
    issuedAt: nowIso,
    acknowledgedAt: null,
    issueNote: null,
    issueReportedAt: null,
    reminderCount: 0,
    lastRemindedAt: null,
    resolutionNote: null,
    resolvedByName: null,
    resolvedAt: null
  };

  const safeSlug = cleanPeriodKey.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 20) || 'PERIOD';
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  const id = input.id || `PSN-${safeSlug}-${input.empId}-${Date.now().toString(36).toUpperCase()}-${suffix}`;

  return {
    id,
    emp_id: input.empId,
    type: PAYSLIP_NOTICE_MEMO_TYPE,
    message: serializePayslipNoticeMessage(payload),
    issued_by: payload.issuedByName,
    status: 'Unread',
    created_at: nowIso
  };
}

export function applyEmployeePayslipResponse(
  memo: Memo,
  action: 'ACKNOWLEDGE' | 'REPORT_ISSUE',
  opts?: { issueNote?: string; nowIso?: string }
): { status: Memo['status']; message: string; payload: PayslipNoticePayload } {
  const existing = parsePayslipNoticeMemo(memo);
  if (!existing) {
    throw new Error('Memo is not a valid Payslip Receipt notice.');
  }
  const nowIso = opts?.nowIso ?? new Date().toISOString();

  if (action === 'ACKNOWLEDGE') {
    const payload: PayslipNoticePayload = {
      periodKey: existing.periodKey,
      periodLabel: existing.periodLabel,
      payoutKind: existing.payoutKind,
      netPay: existing.netPay,
      memoText: existing.memoText,
      responseState: 'ACKNOWLEDGED',
      issuedByEmpId: existing.issuedByEmpId,
      issuedByName: existing.issuedByName,
      issuedByRole: existing.issuedByRole,
      issuedAt: existing.issuedAt,
      acknowledgedAt: nowIso,
      issueNote: existing.issueNote,
      issueReportedAt: existing.issueReportedAt,
      reminderCount: existing.reminderCount,
      lastRemindedAt: existing.lastRemindedAt,
      resolutionNote: existing.resolutionNote,
      resolvedByName: existing.resolvedByName,
      resolvedAt: existing.resolvedAt
    };
    return {
      status: 'Acknowledged',
      message: serializePayslipNoticeMessage(payload),
      payload
    };
  }

  const cleanIssue = (opts?.issueNote ?? '').trim().slice(0, 500);
  if (!cleanIssue) {
    throw new Error('Please describe why you have not received or need a review of your payslip.');
  }

  const payload: PayslipNoticePayload = {
    periodKey: existing.periodKey,
    periodLabel: existing.periodLabel,
    payoutKind: existing.payoutKind,
    netPay: existing.netPay,
    memoText: existing.memoText,
    responseState: 'ISSUE_REPORTED',
    issuedByEmpId: existing.issuedByEmpId,
    issuedByName: existing.issuedByName,
    issuedByRole: existing.issuedByRole,
    issuedAt: existing.issuedAt,
    acknowledgedAt: null,
    issueNote: cleanIssue,
    issueReportedAt: nowIso,
    reminderCount: existing.reminderCount,
    lastRemindedAt: existing.lastRemindedAt,
    resolutionNote: null,
    resolvedByName: null,
    resolvedAt: null
  };

  return {
    status: 'Unread',
    message: serializePayslipNoticeMessage(payload),
    payload
  };
}

export function applyPayslipReminder(
  memo: Memo,
  nowIso?: string
): { status: Memo['status']; message: string; payload: PayslipNoticePayload } {
  const existing = parsePayslipNoticeMemo(memo);
  if (!existing) {
    throw new Error('Memo is not a valid Payslip Receipt notice.');
  }
  const ts = nowIso ?? new Date().toISOString();
  const payload: PayslipNoticePayload = {
    periodKey: existing.periodKey,
    periodLabel: existing.periodLabel,
    payoutKind: existing.payoutKind,
    netPay: existing.netPay,
    memoText: existing.memoText,
    responseState: existing.responseState,
    issuedByEmpId: existing.issuedByEmpId,
    issuedByName: existing.issuedByName,
    issuedByRole: existing.issuedByRole,
    issuedAt: existing.issuedAt,
    acknowledgedAt: existing.acknowledgedAt,
    issueNote: existing.issueNote,
    issueReportedAt: existing.issueReportedAt,
    reminderCount: existing.reminderCount + 1,
    lastRemindedAt: ts,
    resolutionNote: existing.resolutionNote,
    resolvedByName: existing.resolvedByName,
    resolvedAt: existing.resolvedAt
  };
  return {
    status: existing.responseState === 'ACKNOWLEDGED' ? 'Acknowledged' : 'Unread',
    message: serializePayslipNoticeMessage(payload),
    payload
  };
}

export function applyPayslipIssueResolution(
  memo: Memo,
  opts: { resolutionNote: string; resolvedByName: string; nowIso?: string }
): { status: Memo['status']; message: string; payload: PayslipNoticePayload } {
  const existing = parsePayslipNoticeMemo(memo);
  if (!existing) {
    throw new Error('Memo is not a valid Payslip Receipt notice.');
  }
  const cleanResolution = opts.resolutionNote.trim().slice(0, 500);
  if (!cleanResolution) {
    throw new Error('Resolution note is required.');
  }
  const ts = opts.nowIso ?? new Date().toISOString();
  const payload: PayslipNoticePayload = {
    periodKey: existing.periodKey,
    periodLabel: existing.periodLabel,
    payoutKind: existing.payoutKind,
    netPay: existing.netPay,
    memoText: existing.memoText,
    responseState: 'PENDING',
    issuedByEmpId: existing.issuedByEmpId,
    issuedByName: existing.issuedByName,
    issuedByRole: existing.issuedByRole,
    issuedAt: existing.issuedAt,
    acknowledgedAt: null,
    issueNote: existing.issueNote,
    issueReportedAt: existing.issueReportedAt,
    reminderCount: existing.reminderCount,
    lastRemindedAt: existing.lastRemindedAt,
    resolutionNote: cleanResolution,
    resolvedByName: opts.resolvedByName.trim() || 'Finance / HR',
    resolvedAt: ts
  };
  return {
    status: 'Unread',
    message: serializePayslipNoticeMessage(payload),
    payload
  };
}

/**
 * Collects all finalized (paid) semi-monthly cutoff periods and 13th Month Pay
 * releases from paid timesheets so Finance and HR can pick a period and issue
 * Payslip Receipt notices in one batch.
 */
export function collectPayoutPeriodsForNotices(
  timesheets: Timesheet[],
  resolveName: (raw: string) => string = (raw) => raw
): PayoutPeriodOption[] {
  const summaries = groupPaidTimesheetsIntoCutoffPayslips(timesheets, { resolveName });
  const byPeriod = new Map<string, PayoutPeriodOption>();

  for (const slip of summaries) {
    const periodKey = getPayslipPeriodKey(slip);
    const payoutKind: PayslipPayoutKind =
      slip.kind === 'THIRTEENTH_MONTH' ? 'THIRTEENTH_MONTH' : 'CUTOFF';
    const existing = byPeriod.get(periodKey);
    const recipient: PayoutPeriodRecipient = {
      empId: slip.empId,
      employeeName: slip.employeeName,
      role: slip.role,
      branch: slip.workedBranch,
      netPay: round2(slip.netPay)
    };

    if (!existing) {
      byPeriod.set(periodKey, {
        periodKey,
        periodLabel: slip.periodLabel,
        payoutKind,
        sortDate: slip.sortDate,
        recipients: [recipient]
      });
    } else {
      const existingRec = existing.recipients.find((r) => r.empId === recipient.empId);
      if (existingRec) {
        existingRec.netPay = round2(existingRec.netPay + recipient.netPay);
      } else {
        existing.recipients.push(recipient);
      }
      if (slip.sortDate > existing.sortDate) {
        existing.sortDate = slip.sortDate;
      }
    }
  }

  return Array.from(byPeriod.values())
    .map((period) => ({
      ...period,
      recipients: [...period.recipients].sort((a, b) => a.employeeName.localeCompare(b.employeeName))
    }))
    .sort((a, b) => b.sortDate.localeCompare(a.sortDate) || a.periodKey.localeCompare(b.periodKey));
}

export function escapeCsvCell(raw: unknown): string {
  const str = String(raw ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

export function buildPayslipNoticesAuditCsv(
  records: PayslipNoticeRecord[],
  staffByEmpId: Map<string, Pick<Staff, 'emp_id' | 'branch' | 'role'> & { displayName: string }>
): string {
  const headers = [
    'Employee ID',
    'Employee Name',
    'Role',
    'Branch',
    'Period Key',
    'Period Label',
    'Payout Type',
    'Net Pay (PHP)',
    'Receipt Status',
    'Issued By',
    'Issued At',
    'Acknowledged At',
    'Reminders Sent',
    'Issue Note',
    'Resolution Note'
  ];

  const statusLabel = (state: PayslipNoticeResponseState): string => {
    if (state === 'ACKNOWLEDGED') return 'Confirmed Received';
    if (state === 'ISSUE_REPORTED') return 'Issue Reported';
    return 'Not Yet Received';
  };

  const rows = records.map((r) => {
    const staff = staffByEmpId.get(r.empId);
    return [
      r.empId,
      staff?.displayName || r.empId,
      staff?.role || '',
      staff?.branch || '',
      r.periodKey,
      r.periodLabel,
      r.payoutKind === 'THIRTEENTH_MONTH' ? '13th Month Pay' : 'Regular Cutoff',
      r.netPay.toFixed(2),
      statusLabel(r.responseState),
      `${r.issuedByName} (${r.issuedByRole})`,
      r.issuedAt,
      r.acknowledgedAt || '',
      r.reminderCount,
      r.issueNote || '',
      r.resolutionNote || ''
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  return [headers.map(escapeCsvCell).join(','), ...rows].join('\n');
}
