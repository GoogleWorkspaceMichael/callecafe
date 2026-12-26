import React, { useEffect, useState } from 'react';
import { CalendarClock, Radio, ShieldCheck, Sparkles, UserCheck } from 'lucide-react';
import Swal from 'sweetalert2';
import {
  autoScheduleEngine, cipherService, contingencySolver, demandForecaster, gatekeeperService, repos
} from '../../di/container';
import { todayIso } from '../../core/data/DemoDataStore';
import type { BranchShiftTemplate, Location, Shift, Staff } from '../../types/database.types';
import type { ReplacementRecommendation } from '../../domain/scheduling/ContingencySolver';
import type { DayMode } from '../../config/constants';

export const ManagerCommandView: React.FC = () => {
  const [locations, setLocations] = useState<Location[]>([]);
  const [templates, setTemplates] = useState<BranchShiftTemplate[]>([]);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [branch, setBranch] = useState('Calle Taft');
  const [date, setDate] = useState(todayIso());
  const [dayMode, setDayMode] = useState<DayMode>('REGULAR');
  const [recs, setRecs] = useState<ReplacementRecommendation[] | null>(null);

  const load = async () => {
    const [locs, tpls, st, sh] = await Promise.all([
      repos.locations.list(), repos.templates.list(), repos.staff.list(), repos.shifts.list()
    ]);
    setLocations(locs); setTemplates(tpls); setStaff(st); setShifts(sh);
  };

  useEffect(() => { load(); }, []);

  const loc = locations.find((l) => l.name === branch);
  const branchTemplates = templates.filter((t) => t.branch === branch && t.day_mode === dayMode);
  const branchShifts = shifts.filter((s) => s.branch === branch);
  const forecast = loc ? demandForecaster.forecast(loc, date, [], dayMode) : null;

  const runAutoSchedule = async () => {
    const leaves = await repos.leaves.list();
    const result = autoScheduleEngine.generateDay({
      branch, date, dayMode, templates, staffPool: staff, existingShifts: shifts, approvedLeaves: leaves
    });
    for (const s of result.shifts) await repos.shifts.insert(s);
    await Swal.fire({
      icon: 'success',
      title: `Generated ${result.shifts.length} shifts`,
      text: `${branch} (${dayMode}) · ${result.unfilledSlots.length} unfilled slots · ${result.standbyEmpIds.length} standby alternates`,
      confirmButtonColor: '#1C0F0A'
    });
    await load();
  };

  const openCoverageSolver = () => {
    if (!loc) return;
    const onFloorBuffer = staff
      .filter((s) => s.branch === branch && s.secondary_roles.includes('Barista') && s.role !== 'Barista')
      .map((s) => ({ emp_id: s.emp_id, name: cipherService.decryptName(s.name), secondary_roles: s.secondary_roles }));
    const offDuty = staff
      .filter((s) => s.branch === branch && !branchShifts.some((sh) => sh.emp_id === s.emp_id))
      .map((s) => ({ emp_id: s.emp_id, name: cipherService.decryptName(s.name), role: s.role, is_part_time: s.type === 'Part-Time' }));
    const floaters = staff
      .filter((s) => s.branch !== branch && locations.find((l) => l.name === s.branch)?.cluster_zone === loc.cluster_zone)
      .map((s) => ({ emp_id: s.emp_id, name: cipherService.decryptName(s.name), branch: s.branch, role: s.role }));
    const managers = staff
      .filter((s) => s.branch === branch && s.role === 'Manager')
      .map((s) => ({ emp_id: s.emp_id, name: cipherService.decryptName(s.name) }));

    setRecs(contingencySolver.solveGap({
      date, missingRole: 'Barista', shiftStart: '17:00', shiftEnd: '02:00',
      branch, clusterZone: loc.cluster_zone,
      onFloorBufferStaff: onFloorBuffer, eligibleOffDutySameBranch: offDuty,
      eligibleClusterFloaters: floaters, shiftManagers: managers
    }));
  };

  const executeReplacement = async (rec: ReplacementRecommendation) => {
    await repos.memos.insert({
      id: `MEM-${Date.now()}`,
      emp_id: rec.candidateEmpId,
      type: 'Shift Coverage',
      message: `Coverage assigned for ${branch} on ${date}: ${rec.actionSummary}.`,
      issued_by: 'Manager Command Center',
      status: 'Unread',
      created_at: todayIso()
    });
    setRecs(null);
    await Swal.fire({ icon: 'success', title: 'Replacement Dispatched', text: `Memo sent to ${rec.candidateName}.`, confirmButtonColor: '#1C0F0A' });
  };

  return (
    <div className="space-y-6">
      <div className="coffee-card p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <select value={branch} onChange={(e) => setBranch(e.target.value)} className="input-field w-auto">
            {locations.map((l) => <option key={l.id} value={l.name}>{l.name}</option>)}
          </select>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="input-field w-auto" />
          <select value={dayMode} onChange={(e) => setDayMode(e.target.value as DayMode)} className="input-field w-auto">
            <option value="REGULAR">REGULAR</option>
            <option value="PEAK">PEAK</option>
            <option value="LOW_TRAFFIC">LOW_TRAFFIC</option>
          </select>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={openCoverageSolver} className="btn-ghost"><UserCheck className="h-4 w-4" /> Self-Heal Coverage</button>
          <button type="button" onClick={runAutoSchedule} className="btn-caramel"><Sparkles className="h-4 w-4" /> Auto-Schedule Day</button>
        </div>
      </div>

      {loc && forecast && (
        <div className="grid gap-4 md:grid-cols-3">
          <div className="coffee-card p-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-roast/60">Branch Hours & Region</p>
            <p className="mt-1 font-heading text-xl font-black">{loc.is_24_hours ? '24/7 Operations' : `${loc.open_time} – ${loc.close_time}`}</p>
            <p className="text-xs text-caramel font-semibold mt-1">{loc.region_code} · {loc.cluster_zone} · ₱{loc.base_rate.toFixed(2)}/hr</p>
          </div>
          <div className="coffee-card p-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-roast/60">Demand Forecast</p>
            <p className="mt-1 font-heading text-xl font-black tabular-nums">{forecast.targetHeadcount} staff target</p>
            <p className="text-xs text-roast/70 mt-1">{forecast.reason}</p>
          </div>
          <div className="coffee-card p-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-roast/60">Dynamic Gatekeeper</p>
            <p className="mt-1 text-sm font-semibold text-espresso flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-caramel shrink-0" />
              {gatekeeperService.evaluate(loc, loc.open_time ?? '06:00', loc.close_time ?? '15:00').reason}
            </p>
          </div>
        </div>
      )}

      {/* Self-Healing 4-Tier Cascade */}
      {recs && (
        <section className="rounded-3xl bg-espresso text-latte border border-roast p-6 shadow-roast">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-heading text-lg font-bold text-caramel">4-Tier Self-Healing Coverage Options (Barista Gap)</h2>
            <button type="button" onClick={() => setRecs(null)} className="text-xs text-latte/70 hover:text-white">Close</button>
          </div>
          <div className="space-y-2.5">
            {recs.map((r, i) => (
              <div key={`${r.tier}-${i}`} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl bg-beanCore border border-roast p-4">
                <div>
                  <span className="text-[10px] font-bold tracking-widest text-caramel">{r.tier.replace(/_/g, ' ')}</span>
                  <p className="text-sm font-semibold mt-0.5">{r.actionSummary}</p>
                  <p className="text-xs text-latte/60">Cost: {r.estimatedExtraCost === 0 ? '₱0 Extra' : 'Standard Shift'} · {r.requiresApproval ? 'Approval Required' : 'Instant Dispatch'}</p>
                </div>
                <button type="button" onClick={() => executeReplacement(r)} className="btn-caramel text-xs shrink-0">Assign & Notify</button>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="coffee-card p-6">
          <h2 className="font-heading text-lg font-bold mb-4 flex items-center gap-2"><CalendarClock className="h-5 w-5 text-caramel" /> Branch Shift Blueprints</h2>
          {branchTemplates.length === 0 ? (
            <p className="text-sm text-roast/60">No templates for {branch} ({dayMode}). Switch day mode to view active slots.</p>
          ) : (
            <div className="space-y-3">
              {branchTemplates.map((t) => (
                <div key={t.id} className="rounded-2xl bg-latte/50 border border-stone-200 p-4">
                  <div className="flex items-center justify-between">
                    <span className="font-heading font-bold">{t.shift_name}</span>
                    <span className="font-mono text-xs font-semibold text-caramel">{t.start_time} – {t.end_time}</span>
                  </div>
                  <p className="mt-1.5 text-xs text-roast/80">
                    Critical: {Object.entries(t.critical_roles).map(([k, v]) => `${v} ${k}`).join(', ') || 'None'}
                  </p>
                  {Object.keys(t.buffer_roles).length > 0 && (
                    <p className="text-xs text-roast/60">
                      Buffer: {Object.entries(t.buffer_roles).map(([k, v]) => `${v} ${k}`).join(', ')}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="coffee-card p-6">
          <h2 className="font-heading text-lg font-bold mb-4 flex items-center gap-2"><Radio className="h-5 w-5 text-caramel" /> Live Shift Radar ({branchShifts.length})</h2>
          <div className="space-y-2.5">
            {branchShifts.map((s) => (
              <div key={s.id} className="flex items-center justify-between rounded-2xl border border-stone-200 p-3.5">
                <div>
                  <p className="font-semibold text-sm">{cipherService.decryptName(s.barista)}</p>
                  <p className="text-xs text-roast/65">{s.role} · {s.start_time} – {s.end_time}</p>
                </div>
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${s.is_standby ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-700'}`}>
                  {s.is_standby ? 'Standby' : 'Scheduled'}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
