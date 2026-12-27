import React, { useEffect, useState } from 'react';
import { Check, ShieldCheck, X } from 'lucide-react';
import Swal from 'sweetalert2';
import { useAuth } from '../../context/AuthContext';
import { ENV } from '../../config/env';
import { canRoleViewApproval, requiredSignaturesFor } from '../../config/constants';
import { approvalRegistry, repos, supabaseClient } from '../../di/container';
import type { ApprovalRecord } from '../../types/database.types';
import { TableAccessBanner, extractLoadErrorMessage } from '../../components/TableAccessBanner';

export const ApprovalsView: React.FC = () => {
  const { user } = useAuth();
  const [items, setItems] = useState<ApprovalRecord[]>([]);
  const [loadErrors, setLoadErrors] = useState<string[]>([]);

  const load = async () => {
    try {
      const all = await repos.approvals.list();
      setItems(all.filter((a) => !user || canRoleViewApproval(user.role, a.action_type)));
      setLoadErrors([]);
    } catch (err) {
      setLoadErrors([extractLoadErrorMessage('hr_approvals', err)]);
    }
  };

  useEffect(() => { load(); }, [user?.role]);

  const sign = async (rec: ApprovalRecord) => {
    if (!user) return;
    if (rec.approved_by.includes(user.emp_id)) {
      await Swal.fire({ icon: 'info', title: 'Already Signed', text: 'Multi-auth requires unique Sub-Admin signatures.', confirmButtonColor: '#1C0F0A' });
      return;
    }

    const required = requiredSignaturesFor(rec.action_type);

    if (!ENV.IS_DEMO_MODE && supabaseClient) {
      const { data, error } = await supabaseClient.rpc('co_sign_approval', { p_approval_id: rec.id });
      if (error) {
        await Swal.fire({ icon: 'error', title: 'Co-sign refused', text: error.message, confirmButtonColor: '#1C0F0A' });
        return;
      }
      const status = (data as { status?: string; signatures?: number; required?: number } | null)?.status ?? 'Pending';
      const signatures = (data as { signatures?: number } | null)?.signatures ?? 0;
      const needed = (data as { required?: number } | null)?.required ?? required;
      await Swal.fire({
        icon: 'success',
        title: status === 'Approved' ? 'Executed!' : 'Signature Recorded',
        text: status === 'Approved'
          ? `${rec.action_type} met ${needed}/${needed} signatures and executed on the server.`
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
      await handler.execute({ ...rec, approved_by: updatedSigs }, { approverEmpId: user.emp_id, approverName: user.displayName });
      await Swal.fire({ icon: 'success', title: 'Executed!', text: `${rec.action_type} met ${required}/${required} signatures and executed.`, confirmButtonColor: '#1C0F0A' });
    } else {
      await repos.approvals.update('id', rec.id, { approved_by: updatedSigs });
      await Swal.fire({ icon: 'success', title: 'Signature Recorded', text: `${updatedSigs.length}/${required} signatures complete.`, confirmButtonColor: '#1C0F0A' });
    }
    await load();
  };

  const reject = async (rec: ApprovalRecord) => {
    if (!ENV.IS_DEMO_MODE && supabaseClient) {
      const { error } = await supabaseClient.rpc('reject_approval', { p_approval_id: rec.id });
      if (error) {
        await Swal.fire({ icon: 'error', title: 'Reject refused', text: error.message, confirmButtonColor: '#1C0F0A' });
        return;
      }
    } else {
      await repos.approvals.update('id', rec.id, { status: 'Rejected' });
    }
    await load();
  };

  return (
    <div className="space-y-4">
      <TableAccessBanner errors={loadErrors} onRetry={load} />
      <div className="coffee-card p-5 flex items-center justify-between gap-4">
        <div>
          <h2 className="font-heading text-lg font-bold flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-caramel" /> Global Multi-Auth Matrix
          </h2>
          <p className="text-sm text-roast/70">Filtered for role: <strong>{user?.role}</strong> · Standard: 2 signatures · Schedule Publish: 3 signatures.</p>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {items.map((rec) => {
          const required = requiredSignaturesFor(rec.action_type);
          const pct = Math.min(100, Math.round((rec.approved_by.length / required) * 100));
          return (
            <div key={rec.id} className="coffee-card p-5 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-xl bg-espresso px-2.5 py-1 text-[11px] font-bold tracking-wider text-caramel">{rec.action_type}</span>
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    rec.status === 'Approved' ? 'bg-emerald-100 text-emerald-700'
                      : rec.status === 'Rejected' ? 'bg-red-100 text-red-700'
                        : 'bg-amber-100 text-amber-800'
                  }`}>{rec.status}</span>
                </div>
                <p className="mt-3 font-heading font-bold text-espresso">{rec.target_info}</p>
                <p className="mt-1 text-xs text-roast/65">Requested by {rec.requested_by_name} · {rec.created_at}</p>

                <div className="mt-4">
                  <div className="flex justify-between text-xs font-semibold mb-1.5">
                    <span>Signatures</span>
                    <span className="tabular-nums">{rec.approved_by.length} / {required}</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-latte">
                    <div className="h-full rounded-full bg-caramel transition-all duration-300" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              </div>

              {rec.status === 'Pending' && (
                <div className="flex gap-2">
                  <button type="button" onClick={() => sign(rec)} className="btn-primary flex-1"><Check className="h-4 w-4" /> Co-Sign</button>
                  <button type="button" onClick={() => reject(rec)} className="btn-ghost text-red-700 hover:bg-red-50"><X className="h-4 w-4" /></button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
