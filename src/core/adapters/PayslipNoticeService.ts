import { ENV } from '../../config/env';
import { canManagePayslipNotices } from '../../config/constants';
import { cipherService, repos, supabaseClient } from '../../di/container';
import {
  applyEmployeePayslipResponse,
  applyPayslipIssueResolution,
  applyPayslipReminder,
  buildPayslipNoticeMemo,
  parsePayslipNoticeMemo,
  type PayslipNoticeRecord,
  type PayslipPayoutKind
} from '../../domain/payroll/PayslipNoticeEngine';

export interface SendPayslipNoticesInput {
  periodKey: string;
  periodLabel: string;
  payoutKind: PayslipPayoutKind;
  memoText: string;
  recipients: Array<{ empId: string; netPay: number }>;
  issuer: { empId: string; name: string; role: string };
}

export interface SendPayslipNoticesResult {
  ok: boolean;
  sentCount: number;
  skippedCount: number;
  error?: string;
}

export interface RemindPayslipNoticesResult {
  ok: boolean;
  remindedCount: number;
  error?: string;
}

export interface RespondPayslipNoticeResult {
  ok: boolean;
  error?: string;
}

async function authedFetch<T>(
  url: string,
  options: { method: 'GET' | 'POST'; body?: unknown }
): Promise<{ ok: boolean; data: T & { ok?: boolean; error?: string }; status: number }> {
  const attempt = async (forceRefresh: boolean) => {
    const token = supabaseClient ? await cipherService.getValidAccessToken(forceRefresh) : null;
    if (!token) {
      return {
        ok: false,
        status: 401,
        data: { ok: false, error: 'Your sign-in session expired. Please log in again.' } as T & {
          ok?: boolean;
          error?: string;
        }
      };
    }

    const res = await fetch(url, {
      method: options.method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {})
      },
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {})
    });

    const data = (await res.json().catch(() => ({}))) as T & { ok?: boolean; error?: string };
    return { ok: res.ok && data.ok !== false, status: res.status, data };
  };

  let result = await attempt(false);
  if (result.status === 401) {
    result = await attempt(true);
  }
  return result;
}

export async function listPayslipNotices(opts?: {
  scope?: 'all' | 'self';
  empId?: string;
}): Promise<PayslipNoticeRecord[]> {
  if (ENV.IS_DEMO_MODE) {
    const allMemos = await repos.memos.list();
    return allMemos
      .map((m) => parsePayslipNoticeMemo(m))
      .filter((r): r is PayslipNoticeRecord => r !== null)
      .filter((r) => (opts?.scope === 'self' && opts.empId ? r.empId === opts.empId : true))
      .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));
  }

  const query = opts?.scope === 'self' ? '?scope=self' : '';
  const res = await authedFetch<{ notices?: PayslipNoticeRecord[] }>(
    `/api/payslip-notices/list${query}`,
    { method: 'GET' }
  );
  if (!res.ok) {
    throw new Error(res.data.error || 'Unable to load payslip receipt notices.');
  }
  return Array.isArray(res.data.notices) ? res.data.notices : [];
}

export async function sendPayslipNotices(
  input: SendPayslipNoticesInput
): Promise<SendPayslipNoticesResult> {
  if (!canManagePayslipNotices(input.issuer.role)) {
    return { ok: false, sentCount: 0, skippedCount: 0, error: 'Finance, HR, or Admin role required.' };
  }

  if (ENV.IS_DEMO_MODE) {
    const existingMemos = await repos.memos.list();
    const alreadySent = new Set<string>();
    for (const memo of existingMemos) {
      const parsed = parsePayslipNoticeMemo(memo);
      if (parsed && parsed.periodKey === input.periodKey) {
        alreadySent.add(parsed.empId);
      }
    }

    const nowIso = new Date().toISOString();
    let sentCount = 0;
    let skippedCount = 0;

    for (const rec of input.recipients) {
      if (alreadySent.has(rec.empId)) {
        skippedCount += 1;
        continue;
      }
      const memo = buildPayslipNoticeMemo({
        empId: rec.empId,
        periodKey: input.periodKey,
        periodLabel: input.periodLabel,
        payoutKind: input.payoutKind,
        netPay: rec.netPay,
        memoText: input.memoText,
        issuedByEmpId: input.issuer.empId,
        issuedByName: input.issuer.name,
        issuedByRole: input.issuer.role,
        nowIso
      });
      await repos.memos.insert(memo);
      alreadySent.add(rec.empId);
      sentCount += 1;
    }

    return { ok: true, sentCount, skippedCount };
  }

  const res = await authedFetch<{ sentCount?: number; skippedCount?: number }>(
    '/api/payslip-notices/send',
    {
      method: 'POST',
      body: {
        periodKey: input.periodKey,
        periodLabel: input.periodLabel,
        payoutKind: input.payoutKind,
        memoText: input.memoText,
        recipients: input.recipients
      }
    }
  );
  if (!res.ok) {
    return {
      ok: false,
      sentCount: 0,
      skippedCount: 0,
      error: res.data.error || 'Could not send payslip notices.'
    };
  }
  return {
    ok: true,
    sentCount: Number(res.data.sentCount ?? 0),
    skippedCount: Number(res.data.skippedCount ?? 0)
  };
}

export async function remindPayslipNotices(opts: {
  memoIds?: string[];
  periodKey?: string;
  actorRole: string;
}): Promise<RemindPayslipNoticesResult> {
  if (!canManagePayslipNotices(opts.actorRole)) {
    return { ok: false, remindedCount: 0, error: 'Finance, HR, or Admin role required.' };
  }

  if (ENV.IS_DEMO_MODE) {
    const allMemos = await repos.memos.list();
    const idSet = opts.memoIds && opts.memoIds.length > 0 ? new Set(opts.memoIds) : null;
    const nowIso = new Date().toISOString();
    let remindedCount = 0;

    for (const memo of allMemos) {
      if (idSet && !idSet.has(memo.id)) continue;
      const parsed = parsePayslipNoticeMemo(memo);
      if (!parsed || parsed.responseState !== 'PENDING') continue;
      if (opts.periodKey && parsed.periodKey !== opts.periodKey) continue;

      const updated = applyPayslipReminder(memo, nowIso);
      await repos.memos.update('id', memo.id, {
        status: updated.status,
        message: updated.message
      });
      remindedCount += 1;
    }

    return { ok: true, remindedCount };
  }

  const res = await authedFetch<{ remindedCount?: number }>('/api/payslip-notices/remind', {
    method: 'POST',
    body: {
      memoIds: opts.memoIds,
      periodKey: opts.periodKey
    }
  });
  if (!res.ok) {
    return { ok: false, remindedCount: 0, error: res.data.error || 'Could not send reminders.' };
  }
  return { ok: true, remindedCount: Number(res.data.remindedCount ?? 0) };
}

export async function respondToPayslipNotice(opts: {
  memoId: string;
  empId: string;
  action: 'ACKNOWLEDGE' | 'REPORT_ISSUE';
  issueNote?: string;
}): Promise<RespondPayslipNoticeResult> {
  if (ENV.IS_DEMO_MODE) {
    const allMemos = await repos.memos.list();
    const memo = allMemos.find((m) => m.id === opts.memoId && m.emp_id === opts.empId);
    if (!memo) {
      return { ok: false, error: 'Payslip notice not found.' };
    }
    try {
      const updated = applyEmployeePayslipResponse(memo, opts.action, {
        issueNote: opts.issueNote
      });
      await repos.memos.update('id', memo.id, {
        status: updated.status,
        message: updated.message
      });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Unable to save response.' };
    }
  }

  const res = await authedFetch<{ ok?: boolean }>('/api/payslip-notices/respond', {
    method: 'POST',
    body: {
      memoId: opts.memoId,
      action: opts.action,
      issueNote: opts.issueNote
    }
  });
  if (!res.ok) {
    return { ok: false, error: res.data.error || 'Could not record your response.' };
  }
  return { ok: true };
}

export async function resolvePayslipNoticeIssue(opts: {
  memoId: string;
  resolutionNote: string;
  resolverName: string;
  actorRole: string;
}): Promise<RespondPayslipNoticeResult> {
  if (!canManagePayslipNotices(opts.actorRole)) {
    return { ok: false, error: 'Finance, HR, or Admin role required.' };
  }

  if (ENV.IS_DEMO_MODE) {
    const allMemos = await repos.memos.list();
    const memo = allMemos.find((m) => m.id === opts.memoId);
    if (!memo) return { ok: false, error: 'Payslip notice not found.' };
    try {
      const updated = applyPayslipIssueResolution(memo, {
        resolutionNote: opts.resolutionNote,
        resolvedByName: opts.resolverName
      });
      await repos.memos.update('id', memo.id, {
        status: updated.status,
        message: updated.message
      });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Unable to resolve issue.' };
    }
  }

  const res = await authedFetch<{ ok?: boolean }>('/api/payslip-notices/resolve', {
    method: 'POST',
    body: {
      memoId: opts.memoId,
      resolutionNote: opts.resolutionNote
    }
  });
  if (!res.ok) {
    return { ok: false, error: res.data.error || 'Could not resolve reported issue.' };
  }
  return { ok: true };
}
