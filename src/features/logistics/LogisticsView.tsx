import React, { useEffect, useState } from 'react';
import { PackageCheck, Truck, Wrench } from 'lucide-react';
import { repos } from '../../di/container';
import type { JobOrder, SupplyRequest } from '../../types/database.types';
import { TableAccessBanner, extractLoadErrorMessage } from '../../components/TableAccessBanner';

export const LogisticsView: React.FC = () => {
  const [supplies, setSupplies] = useState<SupplyRequest[]>([]);
  const [jobs, setJobs] = useState<JobOrder[]>([]);
  const [loadErrors, setLoadErrors] = useState<string[]>([]);

  const load = async () => {
    const [spRes, joRes] = await Promise.allSettled([repos.supplies.list(), repos.jobOrders.list()]);
    const errors: string[] = [];
    if (spRes.status === 'fulfilled') setSupplies(spRes.value);
    else errors.push(extractLoadErrorMessage('supply_requests', spRes.reason));
    if (joRes.status === 'fulfilled') setJobs(joRes.value);
    else errors.push(extractLoadErrorMessage('job_orders', joRes.reason));
    setLoadErrors(errors);
  };

  useEffect(() => { load(); }, []);

  const verifySupply = async (id: string) => {
    await repos.supplies.update('id', id, { status: 'Verified' });
    await load();
  };

  const resolveJob = async (id: string) => {
    await repos.jobOrders.update('id', id, { status: 'Resolved' });
    await load();
  };

  return (
    <div className="space-y-5">
      <TableAccessBanner errors={loadErrors} onRetry={load} />
      <div className="grid gap-6 lg:grid-cols-2">
      <section className="coffee-card p-6">
        <h2 className="font-heading text-lg font-bold mb-4 flex items-center gap-2"><Truck className="h-5 w-5 text-caramel" /> Supply Chain Requests</h2>
        <div className="space-y-3">
          {supplies.map((s) => (
            <div key={s.id} className="rounded-2xl bg-latte/50 border border-stone-200 p-4 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-sm">{s.item}</span>
                <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold text-roast">{s.status}</span>
              </div>
              <p className="text-xs text-roast/70">{s.qty} {s.unit} · {s.branch} · {s.req_type}</p>
              {s.status !== 'Verified' && (
                <button type="button" onClick={() => verifySupply(s.id)} className="btn-primary text-xs self-start px-3 py-1.5 min-h-[36px]">
                  <PackageCheck className="h-3.5 w-3.5" /> Mark Verified
                </button>
              )}
            </div>
          ))}
        </div>
      </section>

      <section className="coffee-card p-6">
        <h2 className="font-heading text-lg font-bold mb-4 flex items-center gap-2"><Wrench className="h-5 w-5 text-caramel" /> Maintenance Job Orders</h2>
        <div className="space-y-3">
          {jobs.map((j) => (
            <div key={j.id} className="rounded-2xl border border-stone-200 p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-sm">{j.issue_type} — {j.branch}</span>
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${j.priority === 'High' || j.priority === 'Critical' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800'}`}>{j.priority}</span>
              </div>
              <p className="text-xs text-roast/75">{j.description}</p>
              <div className="flex items-center justify-between text-xs">
                <span className="text-roast/60">Status: <strong>{j.status}</strong></span>
                {j.status !== 'Resolved' && (
                  <button type="button" onClick={() => resolveJob(j.id)} className="font-semibold text-caramel hover:underline">Mark Resolved</button>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>
      </div>
    </div>
  );
};
