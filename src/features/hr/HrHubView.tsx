import React, { useEffect, useState } from 'react';
import { Download, Flame, Shield, UserPlus, Users } from 'lucide-react';
import Swal from 'sweetalert2';
import { ALL_ROLES } from '../../config/constants';
import { ENV } from '../../config/env';
import { auditMirrorWriter, cipherService, repos } from '../../di/container';
import { PlainName } from '../../core/crypto/PlainName';
import { downloadCsv } from '../../core/adapters/BrowserAdapters';
import type { Grievance, LeaveRequest, Location, Staff } from '../../types/database.types';
import { TableAccessBanner, extractLoadErrorMessage } from '../../components/TableAccessBanner';
import { ActivitySummaryStrip } from '../../components/ActivitySummaryStrip';

export const HrHubView: React.FC<{ onOpenMonitor?: () => void }> = ({ onOpenMonitor }) => {
  const [staff, setStaff] = useState<Staff[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [grievances, setGrievances] = useState<Grievance[]>([]);
  const [filter, setFilter] = useState<'All' | 'Active' | 'Suspended'>('All');
  const [showAdd, setShowAdd] = useState(false);

  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState('Barista');
  const [newBranch, setNewBranch] = useState('Calle Taft');
  const [newRate, setNewRate] = useState('80.63');
  const [loadErrors, setLoadErrors] = useState<string[]>([]);

  const load = async () => {
    const [sRes, lRes, lvRes, grRes] = await Promise.allSettled([
      repos.staff.list(), repos.locations.list(), repos.leaves.list(), repos.grievances.list()
    ]);
    const errors: string[] = [];
    if (sRes.status === 'fulfilled') setStaff(sRes.value);
    else errors.push(extractLoadErrorMessage('staff', sRes.reason));
    if (lRes.status === 'fulfilled') setLocations(lRes.value);
    else errors.push(extractLoadErrorMessage('locations', lRes.reason));
    if (lvRes.status === 'fulfilled') setLeaves(lvRes.value);
    else errors.push(extractLoadErrorMessage('leaves', lvRes.reason));
    if (grRes.status === 'fulfilled') setGrievances(grRes.value);
    else errors.push(extractLoadErrorMessage('grievances', grRes.reason));
    setLoadErrors(errors);
  };

  useEffect(() => { load(); }, []);

  const onboard = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = `CC-${Math.floor(200 + Math.random() * 799)}`;
    if (!ENV.IS_DEMO_MODE) {
      const created = await cipherService.provisionStaff({
        emp_id: id,
        name: newName,
        role: newRole,
        branch: newBranch,
        rate: Number(newRate) || 80.63
      });
      setNewName('');
      setShowAdd(false);
      await Swal.fire({
        icon: 'success',
        title: 'Staff Onboarded',
        text: `${id} can sign in at ${created.email} with one-time password ${created.temporary_password}. It is not stored in the staff table.`,
        confirmButtonColor: '#1C0F0A'
      });
      await load();
      return;
    }
    await repos.staff.insert({
      emp_id: id,
      name: await cipherService.encryptForStorage(newName),
      role: newRole,
      secondary_roles: [],
      branch: newBranch,
      pay_type: 'Hourly',
      rate: Number(newRate) || 80.63,
      allowance: 0,
      type: 'Regular',
      availability: {},
      pto_balance: 5,
      manager_id: 'CC-001',
      restriction: 'None',
      hire_date: new Date().toISOString().slice(0, 10),
      password_hash: '',
      reference_photo: null,
      security_question: null,
      security_answer_hash: null,
      trusted_devices: [],
      is_setup_complete: false,
      is_locked: false,
      strikes: 0,
      hustle_badges: 0,
      account_status: 'Active'
    });
    setNewName('');
    setShowAdd(false);
    await Swal.fire({ icon: 'success', title: 'Staff Onboarded', text: `${id} created with ENC- encrypted name. Setup required on first login.`, confirmButtonColor: '#1C0F0A' });
    await load();
  };

  const visible = staff.filter((s) => filter === 'All' || s.account_status === filter);
  const suspendedCount = staff.filter((s) => s.account_status === 'Suspended').length;
  const lockedCount = staff.filter((s) => s.is_locked).length;

  return (
    <div className="space-y-6">
      <TableAccessBanner errors={loadErrors} onRetry={load} />
      <ActivitySummaryStrip onOpenMonitor={onOpenMonitor} title="Today’s Workforce Activity (All Branches)" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="coffee-card p-5"><p className="text-xs font-semibold uppercase tracking-wider text-roast/60">Total Workforce</p><p className="mt-1 font-heading text-3xl font-black tabular-nums">{staff.length}</p></div>
        <div className="coffee-card p-5"><p className="text-xs font-semibold uppercase tracking-wider text-roast/60">Active Staff</p><p className="mt-1 font-heading text-3xl font-black text-emerald-700 tabular-nums">{staff.length - suspendedCount}</p></div>
        <div className="coffee-card p-5"><p className="text-xs font-semibold uppercase tracking-wider text-roast/60">Suspended (3+ Strikes)</p><p className="mt-1 font-heading text-3xl font-black text-red-600 tabular-nums">{suspendedCount}</p></div>
        <div className="coffee-card p-5"><p className="text-xs font-semibold uppercase tracking-wider text-roast/60">Locked / Leaves</p><p className="mt-1 font-heading text-3xl font-black tabular-nums">{lockedCount} / {leaves.length}</p></div>
      </div>

      <section className="coffee-card p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h2 className="font-heading text-lg font-bold flex items-center gap-2"><Users className="h-5 w-5 text-caramel" /> Staff Directory</h2>
          <div className="flex flex-wrap gap-2">
            {(['All', 'Active', 'Suspended'] as const).map((f) => (
              <button key={f} type="button" onClick={() => setFilter(f)} className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors ${filter === f ? 'bg-espresso text-latte' : 'bg-latte/70 text-roast hover:bg-latte'}`}>{f}</button>
            ))}
            <button type="button" onClick={() => downloadCsv('calle-cafe-audit.csv', auditMirrorWriter.exportCsv())} className="btn-ghost text-xs"><Download className="h-3.5 w-3.5" /> Audit CSV</button>
            <button type="button" onClick={() => setShowAdd((v) => !v)} className="btn-caramel text-xs"><UserPlus className="h-3.5 w-3.5" /> Onboard Staff</button>
          </div>
        </div>

        {showAdd && (
          <form onSubmit={onboard} className="mb-5 grid gap-3 sm:grid-cols-4 rounded-2xl bg-latte/50 p-4 border border-stone-200">
            <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Full Name" className="input-field" required />
            <select value={newRole} onChange={(e) => setNewRole(e.target.value)} className="input-field">
              {ALL_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
            <select value={newBranch} onChange={(e) => setNewBranch(e.target.value)} className="input-field">
              {locations.map((l) => <option key={l.id} value={l.name}>{l.name}</option>)}
            </select>
            <div className="flex gap-2">
              <input type="number" step="0.01" value={newRate} onChange={(e) => setNewRate(e.target.value)} className="input-field" placeholder="Rate" required />
              <button type="submit" className="btn-primary shrink-0">Save</button>
            </div>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-stone-200 text-xs uppercase tracking-wider text-roast/60">
              <tr>
                <th className="py-2 pr-4">ID</th><th className="py-2 pr-4">Name (Decrypted)</th>
                <th className="py-2 pr-4">Role</th><th className="py-2 pr-4">Home Branch</th>
                <th className="py-2 pr-4">Rate</th><th className="py-2 pr-4">Strikes</th><th className="py-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((s) => (
                <tr key={s.emp_id} className="border-b border-stone-100 last:border-none hover:bg-canvasLight/80">
                  <td className="py-3 pr-4 font-mono text-xs font-semibold">{s.emp_id}</td>
                  <td className="py-3 pr-4 font-semibold flex items-center gap-2">
                    <PlainName value={s.name} />
                    {s.hustle_badges > 0 && (
                      <span className="inline-flex items-center gap-0.5 -rotate-3 rounded-lg bg-gradient-to-br from-amber-300 to-orange-500 px-1.5 py-0.5 text-[10px] font-bold text-white shadow-sm">
                        <Flame className="h-3 w-3" /> {s.hustle_badges}
                      </span>
                    )}
                  </td>
                  <td className="py-3 pr-4 text-roast/80">{s.role}</td>
                  <td className="py-3 pr-4 text-roast/80">{s.branch}</td>
                  <td className="py-3 pr-4 tabular-nums">₱{s.rate.toFixed(2)}</td>
                  <td className={`py-3 pr-4 font-bold tabular-nums ${s.strikes >= 3 ? 'text-red-600' : 'text-espresso'}`}>{s.strikes}</td>
                  <td className="py-3">
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${s.account_status === 'Active' ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>{s.account_status}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-3xl bg-purple-50 border border-purple-200 p-6">
        <h2 className="font-heading text-lg font-bold text-purple-950 mb-3 flex items-center gap-2"><Shield className="h-5 w-5 text-purple-600" /> Safe Space Grievances (Encrypted IDs)</h2>
        <div className="space-y-3">
          {grievances.map((g) => (
            <div key={g.id} className="rounded-2xl bg-white border border-purple-200/80 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-purple-800">{g.alias} · {g.category}</span>
                <span className="text-purple-600">{g.branch} · {g.created_at}</span>
              </div>
              <p className="mt-1.5 text-sm text-espresso">{g.message}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
