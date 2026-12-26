import React, { useEffect, useState } from 'react';
import { BarElement, CategoryScale, Chart as ChartJS, Legend, LinearScale, Tooltip } from 'chart.js';
import { Bar } from 'react-chartjs-2';
import { Banknote, CheckCircle2, FileText } from 'lucide-react';
import Swal from 'sweetalert2';
import { cipherService, repos } from '../../di/container';
import type { SalesRecord, Timesheet } from '../../types/database.types';
import { PayslipModal } from '../../components/PayslipModal';

ChartJS.register(CategoryScale, LinearScale, BarElement, Tooltip, Legend);

export const FinanceHubView: React.FC = () => {
  const [timesheets, setTimesheets] = useState<Timesheet[]>([]);
  const [sales, setSales] = useState<SalesRecord[]>([]);
  const [selectedSlip, setSelectedSlip] = useState<Timesheet | null>(null);

  const load = async () => {
    const [ts, s] = await Promise.all([repos.timesheets.list(), repos.sales.list()]);
    setTimesheets(ts);
    setSales(s);
  };

  useEffect(() => { load(); }, []);

  const totalRevenue = sales.reduce((a, b) => a + b.revenue, 0);
  const totalPayroll = timesheets.reduce((a, b) => a + b.gross_pay, 0);
  const totalPerDiem = timesheets.reduce((a, b) => a + b.deployment_allowance, 0);
  const pendingCount = timesheets.filter((t) => !t.is_paid).length;

  // True Cost-Center P&L grouped by worked_branch
  const branchSet = Array.from(new Set([...sales.map((s) => s.branch), ...timesheets.map((t) => t.worked_branch)]));
  const salesByBranch = branchSet.map((b) => sales.filter((s) => s.branch === b).reduce((a, x) => a + x.revenue, 0));
  const laborByBranch = branchSet.map((b) => timesheets.filter((t) => t.worked_branch === b).reduce((a, x) => a + x.gross_pay, 0));

  const requestCutoff = async () => {
    await repos.approvals.insert({
      id: `APR-${Date.now()}`,
      action_type: 'PAYROLL_CUTOFF',
      target_info: `Payroll Cutoff Request (${pendingCount} pending timesheets)`,
      payload: { pendingCount },
      requested_by: 'CC-003',
      requested_by_name: 'Finance Hub',
      approved_by: ['CC-003'],
      status: 'Pending',
      created_at: new Date().toISOString().slice(0, 10)
    });
    await Swal.fire({ icon: 'success', title: 'Routed to Multi-Auth', text: 'Requires 2 unique Sub-Admin signatures in Approvals Inbox.', confirmButtonColor: '#1C0F0A' });
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="coffee-card p-5"><p className="text-xs font-semibold uppercase tracking-wider text-roast/60">POS Revenue</p><p className="mt-1 font-heading text-2xl font-black tabular-nums">₱{totalRevenue.toLocaleString('en-PH')}</p></div>
        <div className="coffee-card p-5"><p className="text-xs font-semibold uppercase tracking-wider text-roast/60">Labor Cost (worked_branch)</p><p className="mt-1 font-heading text-2xl font-black tabular-nums">₱{totalPayroll.toLocaleString('en-PH', { minimumFractionDigits: 2 })}</p></div>
        <div className="coffee-card p-5"><p className="text-xs font-semibold uppercase tracking-wider text-roast/60">Travel Per Diem (Non-Tax)</p><p className="mt-1 font-heading text-2xl font-black text-caramel tabular-nums">₱{totalPerDiem.toLocaleString('en-PH')}</p></div>
        <div className="coffee-card p-5 flex items-center justify-between gap-2">
          <div><p className="text-xs font-semibold uppercase tracking-wider text-roast/60">Pending Cutoff</p><p className="mt-1 font-heading text-2xl font-black tabular-nums">{pendingCount}</p></div>
          <button type="button" onClick={requestCutoff} className="btn-caramel text-xs px-3 py-2"><CheckCircle2 className="h-3.5 w-3.5" /> Cutoff</button>
        </div>
      </div>

      <section className="coffee-card p-6">
        <h2 className="font-heading text-lg font-bold mb-4">True Cost-Center P&L: Sales vs Labor Burn by Worked Branch</h2>
        <div className="h-72">
          <Bar
            data={{
              labels: branchSet.map((b) => b.replace('Calle ', '')),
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

      <section className="coffee-card p-6">
        <h2 className="font-heading text-lg font-bold mb-4 flex items-center gap-2"><Banknote className="h-5 w-5 text-caramel" /> Timesheets & Official Payslips</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-stone-200 text-xs uppercase tracking-wider text-roast/60">
              <tr>
                <th className="py-2 pr-4">Date</th><th className="py-2 pr-4">Employee</th><th className="py-2 pr-4">Worked Branch</th>
                <th className="py-2 pr-4">Eff. Rate</th><th className="py-2 pr-4">Per Diem</th><th className="py-2 pr-4">Net Pay</th><th className="py-2">Payslip</th>
              </tr>
            </thead>
            <tbody>
              {timesheets.map((ts) => (
                <tr key={ts.id} className="border-b border-stone-100 last:border-none">
                  <td className="py-3 pr-4 tabular-nums">{ts.date}</td>
                  <td className="py-3 pr-4 font-semibold">{cipherService.decryptName(ts.employee_name)}</td>
                  <td className="py-3 pr-4">{ts.worked_branch}</td>
                  <td className="py-3 pr-4 tabular-nums">₱{ts.base_rate.toFixed(2)}</td>
                  <td className="py-3 pr-4 tabular-nums text-caramel font-semibold">₱{ts.deployment_allowance.toFixed(2)}</td>
                  <td className="py-3 pr-4 font-bold tabular-nums">₱{ts.net_pay.toFixed(2)}</td>
                  <td className="py-3">
                    <button type="button" onClick={() => setSelectedSlip(ts)} className="inline-flex items-center gap-1 rounded-xl bg-latte px-3 py-1.5 text-xs font-semibold text-espresso hover:bg-caramel hover:text-white transition-colors">
                      <FileText className="h-3.5 w-3.5" /> PDF
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <PayslipModal timesheet={selectedSlip} onClose={() => setSelectedSlip(null)} />
    </div>
  );
};
