import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, Flame, IdCard, Images, Lock, Pencil, Shield, UserPlus, Users, X } from 'lucide-react';
import Swal from 'sweetalert2';
import { useAuth } from '../../context/AuthContext';
import { WEEKDAYS, canManageStoreCollage } from '../../config/constants';
import { auditMirrorWriter, repos } from '../../di/container';
import { PlainName } from '../../core/crypto/PlainName';
import { downloadCsv } from '../../core/adapters/BrowserAdapters';
import { todayManilaIso } from '../../core/utils/deviceInfo';
import { computeTenurePtoProfile } from '../../domain/hr/TenurePtoEngine';
import { evaluateStatutoryCompliance } from '../../domain/hr/EmployeeIdentityEngine';
import {
  countStatutoryIds,
  formatPagIbigInput,
  formatPhilHealthInput,
  formatSssInput,
  formatTinInput,
  isValidPagIbigNumber,
  isValidPhilHealthNumber,
  isValidSssNumber,
  isValidTinNumber,
  sanitizeGovId
} from '../../core/utils/statutoryIds';
import type { Grievance, Holiday, LeaveRequest, Location, Staff, Timesheet } from '../../types/database.types';
import { TableAccessBanner, extractLoadErrorMessage } from '../../components/TableAccessBanner';
import { ActivitySummaryStrip } from '../../components/ActivitySummaryStrip';
import { CompanyIdCardModal } from '../../components/CompanyIdCardModal';
import { HolidayCalendarPanel } from '../../components/HolidayCalendarPanel';
import { LeaveCalendarPanel } from '../../components/LeaveCalendarPanel';
import { OnboardStaffModal } from '../../components/OnboardStaffModal';
import { PayslipReceiptTrackerPanel } from '../../components/PayslipReceiptTrackerPanel';
import { StoreCollageManagerModal } from '../../components/StoreCollageManagerModal';
import { WorkspaceSkeleton } from '../../components/Skeleton';
import { KpiIconBadge } from '../../components/KpiIconBadge';

export const HrHubView: React.FC<{ onOpenMonitor?: () => void }> = ({ onOpenMonitor }) => {
  const { user } = useAuth();
  const [staff, setStaff] = useState<Staff[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [grievances, setGrievances] = useState<Grievance[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [timesheets, setTimesheets] = useState<Timesheet[]>([]);
  const [filter, setFilter] = useState<'All' | 'Active' | 'Suspended'>('All');
  const [onboardModalOpen, setOnboardModalOpen] = useState(false);
  const [collageModalOpen, setCollageModalOpen] = useState(false);

  const [updatingEmpId, setUpdatingEmpId] = useState<string | null>(null);
  const [selectedIdStaff, setSelectedIdStaff] = useState<Staff | null>(null);
  const [editingGovStaff, setEditingGovStaff] = useState<Staff | null>(null);
  const [editSss, setEditSss] = useState('');
  const [editPhilHealth, setEditPhilHealth] = useState('');
  const [editPagIbig, setEditPagIbig] = useState('');
  const [editTin, setEditTin] = useState('');
  const [savingGovIds, setSavingGovIds] = useState(false);
  const [loadErrors, setLoadErrors] = useState<string[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);

  const load = async () => {
    try {
      const [sRes, lRes, lvRes, grRes, holRes, tsRes] = await Promise.allSettled([
        repos.staff.list(),
        repos.locations.list(),
        repos.leaves.list(),
        repos.grievances.list(),
        repos.holidays.list(),
        repos.timesheets.list()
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
      if (holRes.status === 'fulfilled') setHolidays(holRes.value);
      if (tsRes.status === 'fulfilled') setTimesheets(tsRes.value);
      setLoadErrors(errors);
    } finally {
      setInitialLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const updateStaffField = async (empId: string, patch: Partial<Pick<Staff, 'type' | 'restriction'>>) => {
    setUpdatingEmpId(empId);
    try {
      const res = await repos.staff.update('emp_id', empId, patch);
      if (!res.success) {
        await Swal.fire({
          icon: 'error',
          title: 'Could Not Update Staff',
          text: res.error ?? 'Permission denied.',
          confirmButtonColor: '#1C0F0A'
        });
        return;
      }
      setStaff((prev) => prev.map((s) => (s.emp_id === empId ? { ...s, ...patch } : s)));
    } finally {
      setUpdatingEmpId(null);
    }
  };

  const openGovIdEditor = (s: Staff) => {
    setEditingGovStaff(s);
    setEditSss(s.sss_number ?? '');
    setEditPhilHealth(s.philhealth_number ?? '');
    setEditPagIbig(s.pagibig_number ?? '');
    setEditTin(s.tin_number ?? '');
  };

  const saveGovIds = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingGovStaff) return;
    const cleanSss = sanitizeGovId(editSss);
    const cleanPhil = sanitizeGovId(editPhilHealth);
    const cleanPag = sanitizeGovId(editPagIbig);
    const cleanTin = sanitizeGovId(editTin);
    if (cleanSss && !isValidSssNumber(cleanSss)) {
      await Swal.fire({ icon: 'warning', title: 'Invalid SSS No.', text: 'SSS must be 10 digits (XX-XXXXXXX-X).', confirmButtonColor: '#1C0F0A' });
      return;
    }
    if (cleanPhil && !isValidPhilHealthNumber(cleanPhil)) {
      await Swal.fire({ icon: 'warning', title: 'Invalid PhilHealth No.', text: 'PhilHealth must be 12 digits (XX-XXXXXXXXX-X).', confirmButtonColor: '#1C0F0A' });
      return;
    }
    if (cleanPag && !isValidPagIbigNumber(cleanPag)) {
      await Swal.fire({ icon: 'warning', title: 'Invalid Pag-IBIG No.', text: 'Pag-IBIG must be 12 digits (XXXX-XXXX-XXXX).', confirmButtonColor: '#1C0F0A' });
      return;
    }
    if (cleanTin && !isValidTinNumber(cleanTin)) {
      await Swal.fire({ icon: 'warning', title: 'Invalid TIN', text: 'BIR TIN must be 9 or 12 digits (XXX-XXX-XXX or XXX-XXX-XXX-XXX).', confirmButtonColor: '#1C0F0A' });
      return;
    }
    setSavingGovIds(true);
    try {
      const patch = {
        sss_number: cleanSss,
        philhealth_number: cleanPhil,
        pagibig_number: cleanPag,
        tin_number: cleanTin
      };
      let res = await repos.staff.update('emp_id', editingGovStaff.emp_id, patch);
      let appliedPatch: Partial<Staff> = patch;
      if (!res.success && patch.tin_number !== undefined) {
        const { tin_number: _omit, ...corePatch } = patch;
        res = await repos.staff.update('emp_id', editingGovStaff.emp_id, corePatch);
        if (res.success) appliedPatch = corePatch;
      }
      if (!res.success) {
        await Swal.fire({
          icon: 'error',
          title: 'Could Not Save Statutory IDs',
          text: res.error ?? 'Make sure the latest Supabase SQL migration (sss_number, philhealth_number, pagibig_number, tin_number) has been applied.',
          confirmButtonColor: '#1C0F0A'
        });
        return;
      }
      setStaff((prev) => prev.map((s) => (s.emp_id === editingGovStaff.emp_id ? { ...s, ...appliedPatch } : s)));
      setEditingGovStaff(null);
      await Swal.fire({
        icon: 'success',
        title: 'Statutory IDs Updated',
        text: `Saved SSS, PhilHealth, Pag-IBIG, and TIN records for ${editingGovStaff.emp_id}.`,
        confirmButtonColor: '#1C0F0A'
      });
    } finally {
      setSavingGovIds(false);
    }
  };

  const todayIso = todayManilaIso();
  const tenureByEmpId = useMemo(() => {
    const map = new Map<string, ReturnType<typeof computeTenurePtoProfile>>();
    for (const s of staff) {
      map.set(s.emp_id, computeTenurePtoProfile(s, leaves, todayIso));
    }
    return map;
  }, [staff, leaves, todayIso]);

  if (initialLoading) {
    return (
      <WorkspaceSkeleton
        label="Loading HR workforce directory and leave ledger..."
        kpiCount={4}
        tableRows={6}
        tableCols={6}
      />
    );
  }

  const visible = staff.filter((s) => filter === 'All' || s.account_status === filter);
  const suspendedCount = staff.filter((s) => s.account_status === 'Suspended').length;
  const lockedCount = staff.filter((s) => s.is_locked).length;
  const silEligibleCount = staff.filter((s) => tenureByEmpId.get(s.emp_id)?.isSilEligible).length;

  return (
    <div className="space-y-6">
      <TableAccessBanner errors={loadErrors} onRetry={load} />
      <ActivitySummaryStrip onOpenMonitor={onOpenMonitor} title="Today’s Workforce Activity (All Branches)" />
      <div className="grid gap-3 sm:gap-4 min-[360px]:grid-cols-2 xl:grid-cols-4">
        <div className="coffee-card p-3.5 sm:p-5 flex items-center justify-between gap-2.5 sm:gap-3">
          <div className="min-w-0">
            <p className="text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-roast/60 truncate">Total Workforce</p>
            <p className="mt-1 font-heading text-2xl sm:text-3xl font-black tabular-nums">{staff.length}</p>
            <p className="mt-0.5 text-[11px] text-roast/65 tabular-nums truncate">{silEligibleCount} DOLE SIL Eligible (1+ yr)</p>
          </div>
          <KpiIconBadge icon={Users} tone="caramel" motion="lift" />
        </div>
        <div className="coffee-card p-3.5 sm:p-5 flex items-center justify-between gap-2.5 sm:gap-3">
          <div className="min-w-0">
            <p className="text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-roast/60 truncate">Active Staff</p>
            <p className="mt-1 font-heading text-2xl sm:text-3xl font-black text-emerald-700 tabular-nums">{staff.length - suspendedCount}</p>
          </div>
          <KpiIconBadge icon={CheckCircle2} tone="emerald" motion="pop" />
        </div>
        <div className="coffee-card p-3.5 sm:p-5 flex items-center justify-between gap-2.5 sm:gap-3">
          <div className="min-w-0">
            <p className="text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-roast/60 truncate">Suspended (3+ Strikes)</p>
            <p className="mt-1 font-heading text-2xl sm:text-3xl font-black text-red-600 tabular-nums">{suspendedCount}</p>
          </div>
          <KpiIconBadge
            icon={AlertTriangle}
            tone={suspendedCount > 0 ? 'rose' : 'amber'}
            attention={suspendedCount > 0}
            motion={suspendedCount > 0 ? 'wiggle' : 'pop'}
          />
        </div>
        <div className="coffee-card p-3.5 sm:p-5 flex items-center justify-between gap-2.5 sm:gap-3">
          <div className="min-w-0">
            <p className="text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-roast/60 truncate">Locked / Leaves</p>
            <p className="mt-1 font-heading text-2xl sm:text-3xl font-black tabular-nums">{lockedCount} / {leaves.length}</p>
          </div>
          <KpiIconBadge
            icon={Lock}
            tone="amber"
            attention={lockedCount > 0}
            motion="tilt"
          />
        </div>
      </div>

      <section className="coffee-card p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h2 className="font-heading text-lg font-bold flex items-center gap-2"><Users className="h-5 w-5 text-caramel" /> Staff Directory</h2>
          <div className="flex flex-wrap gap-2">
            {(['All', 'Active', 'Suspended'] as const).map((f) => (
              <button key={f} type="button" onClick={() => setFilter(f)} className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${filter === f ? 'bg-espresso text-latte' : 'bg-latte/70 text-roast hover:bg-latte'}`}>{f}</button>
            ))}
            {canManageStoreCollage(user?.role) && (
              <button
                type="button"
                onClick={() => setCollageModalOpen(true)}
                className="btn-ghost text-xs whitespace-nowrap shrink-0"
              >
                <Images className="h-3.5 w-3.5" /> ID Collage
              </button>
            )}
            <button type="button" onClick={() => downloadCsv('calle-cafe-audit.csv', auditMirrorWriter.exportCsv())} className="btn-ghost text-xs whitespace-nowrap shrink-0"><Download className="h-3.5 w-3.5" /> Audit CSV</button>
            <button type="button" onClick={() => setOnboardModalOpen(true)} className="btn-caramel text-xs whitespace-nowrap shrink-0"><UserPlus className="h-3.5 w-3.5" /> Onboard Staff</button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-stone-200 text-xs uppercase tracking-wider text-roast/60">
              <tr>
                <th className="py-2 pr-4">ID</th>
                <th className="py-2 pr-4">Name</th>
                <th className="py-2 pr-4">Role</th>
                <th className="py-2 pr-4">Home Branch</th>
                <th className="py-2 pr-4">Employment</th>
                <th className="py-2 pr-4">Rest Day</th>
                <th className="py-2 pr-4">Rate</th>
                <th className="py-2 pr-4">Tenure / PTO</th>
                <th className="py-2 pr-4">Gov IDs / Photo</th>
                <th className="py-2 pr-4">Status</th>
                <th className="py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((s) => {
                const govCount = countStatutoryIds(s);
                const tenure = tenureByEmpId.get(s.emp_id);
                const compliance = evaluateStatutoryCompliance(s, todayIso);
                return (
                  <tr key={s.emp_id} className="border-b border-stone-100 last:border-none hover:bg-canvasLight/80">
                    <td className="py-3 pr-4 font-mono text-xs font-semibold whitespace-nowrap">{s.emp_id}</td>
                    <td className="py-3 pr-4 font-semibold">
                      <span className="inline-flex items-center gap-1.5">
                        <PlainName value={s.name} />
                        {s.hustle_badges > 0 && (
                          <span className="inline-flex items-center gap-0.5 rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                            <Flame className="h-3 w-3" /> {s.hustle_badges}
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="py-3 pr-4 text-roast/80 whitespace-nowrap">{s.role}</td>
                    <td className="py-3 pr-4 text-roast/80 whitespace-nowrap">{s.branch}</td>
                    <td className="py-3 pr-4">
                      <select
                        aria-label={`Employment type for ${s.emp_id}`}
                        value={s.type === 'Part-Time' ? 'Part-Time' : 'Regular'}
                        disabled={updatingEmpId === s.emp_id}
                        onChange={(e) => updateStaffField(s.emp_id, { type: e.target.value as 'Regular' | 'Part-Time' })}
                        className="rounded-lg border border-stone-200 bg-white px-2 py-1 text-xs font-semibold text-espresso focus:border-caramel focus:outline-none"
                      >
                        <option value="Regular">Regular (6d)</option>
                        <option value="Part-Time">Part-Time (5d)</option>
                      </select>
                    </td>
                    <td className="py-3 pr-4">
                      <select
                        aria-label={`Rest day for ${s.emp_id}`}
                        value={s.restriction || 'None'}
                        disabled={updatingEmpId === s.emp_id}
                        onChange={(e) => updateStaffField(s.emp_id, { restriction: e.target.value })}
                        className="rounded-lg border border-stone-200 bg-white px-2 py-1 text-xs text-roast focus:border-caramel focus:outline-none"
                      >
                        <option value="None">Auto-Stagger</option>
                        {WEEKDAYS.map((day) => <option key={day} value={day}>{day}</option>)}
                      </select>
                    </td>
                    <td className="py-3 pr-4 tabular-nums whitespace-nowrap">₱{s.rate.toFixed(2)}</td>
                    <td className="py-3 pr-4 text-xs whitespace-nowrap tabular-nums">
                      <p className="font-semibold text-espresso">
                        {tenure ? `${tenure.currentBalance}d PTO` : `${s.pto_balance}d PTO`}
                      </p>
                      <p className={`text-[11px] ${tenure?.isSilEligible ? 'text-emerald-700' : 'text-roast/60'}`}>
                        {tenure ? `${tenure.tenureLabel} · ${tenure.isSilEligible ? 'SIL ✓' : 'Accruing'}` : '—'}
                      </p>
                    </td>
                    <td className="py-3 pr-4 text-xs text-roast/75 whitespace-nowrap tabular-nums">
                      <p
                        className={
                          compliance.isOverdueHold
                            ? 'font-bold text-red-700'
                            : compliance.isAllFourComplete
                            ? 'font-semibold text-emerald-700'
                            : 'font-semibold text-amber-700'
                        }
                      >
                        {compliance.isOverdueHold
                          ? compliance.missingHireDate
                            ? `Hold (${govCount}/4 · No Hire Date)`
                            : `Statutory Hold (${govCount}/4)`
                          : compliance.isAllFourComplete
                          ? '4/4 IDs ✓'
                          : compliance.needsLoginReminder
                          ? `${govCount}/4 IDs (Active · Reminder)`
                          : `${govCount}/4 IDs (${compliance.daysRemaining}d left)`}
                      </p>
                      <p className={`text-[11px] ${s.reference_photo ? 'text-emerald-700' : 'text-amber-700'}`}>
                        {s.reference_photo ? '1×1 Photo ✓' : 'Photo Required'}
                      </p>
                    </td>
                    <td className="py-3 pr-4 whitespace-nowrap">
                      <span className={`text-xs font-semibold ${s.account_status === 'Active' ? 'text-emerald-700' : 'text-red-700'}`}>
                        {s.account_status}
                      </span>
                      {s.strikes > 0 && (
                        <span className={`ml-1.5 text-[11px] tabular-nums ${s.strikes >= 3 ? 'text-red-600 font-bold' : 'text-roast/60'}`}>
                          ({s.strikes} str)
                        </span>
                      )}
                    </td>
                    <td className="py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openGovIdEditor(s)}
                          className="inline-flex items-center gap-1 rounded-xl border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-espresso hover:border-caramel hover:text-caramel transition-colors"
                          title="Edit SSS, PhilHealth & Pag-IBIG"
                        >
                          <Pencil className="h-3 w-3" /> IDs
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedIdStaff(s)}
                          className="inline-flex items-center gap-1 rounded-xl bg-latte px-2.5 py-1.5 text-xs font-semibold text-espresso hover:bg-caramel hover:text-white transition-colors"
                          title="Preview & Print Company ID Card"
                        >
                          <IdCard className="h-3.5 w-3.5" /> ID Card
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Payslip Receipt Notices & Employee Acknowledgement Tracker (Finance, HR & Admin) */}
      <PayslipReceiptTrackerPanel staff={staff} timesheets={timesheets} locations={locations} />

      {/* Philippine Holiday Calendar (Auto + HR/Finance Custom Holidays) */}
      <HolidayCalendarPanel holidays={holidays} onRefresh={load} />

      {/* Dedicated HR Leave Requests Calendar (Anti-Scatter Grid + Selected-Day Inspector) */}
      <LeaveCalendarPanel leaves={leaves} staff={staff} locations={locations} onRefresh={load} />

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

      {/* Edit Statutory IDs Modal */}
      {editingGovStaff && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl border border-stone-200">
            <div className="flex items-start justify-between gap-3 mb-4">
              <div>
                <h3 className="font-heading text-lg font-bold text-espresso">Government Statutory IDs</h3>
                <p className="text-xs text-roast/70 mt-0.5">
                  {editingGovStaff.emp_id} · <PlainName value={editingGovStaff.name} />
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingGovStaff(null)}
                className="rounded-xl p-1.5 text-roast/60 hover:bg-stone-100 hover:text-espresso"
                aria-label="Close statutory ID editor"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={saveGovIds} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-roast/75 mb-1">SSS Number</label>
                <input
                  value={editSss}
                  onChange={(e) => setEditSss(formatSssInput(e.target.value))}
                  placeholder="34-1234567-8"
                  className="input-field font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-roast/75 mb-1">PhilHealth Number</label>
                <input
                  value={editPhilHealth}
                  onChange={(e) => setEditPhilHealth(formatPhilHealthInput(e.target.value))}
                  placeholder="12-123456789-0"
                  className="input-field font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-roast/75 mb-1">Pag-IBIG (HDMF) MID Number (12 digits)</label>
                <input
                  value={editPagIbig}
                  onChange={(e) => setEditPagIbig(formatPagIbigInput(e.target.value))}
                  placeholder="1234-5678-9012"
                  className="input-field font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-roast/75 mb-1">BIR TIN (9 or 12 digits)</label>
                <input
                  value={editTin}
                  onChange={(e) => setEditTin(formatTinInput(e.target.value))}
                  placeholder="123-456-789-000"
                  className="input-field font-mono text-sm"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button type="button" onClick={() => setEditingGovStaff(null)} className="btn-ghost text-xs">
                  Cancel
                </button>
                <button type="submit" disabled={savingGovIds} className="btn-caramel text-xs">
                  {savingGovIds ? 'Saving…' : 'Save Statutory IDs'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <OnboardStaffModal
        open={onboardModalOpen}
        locations={locations}
        existingStaff={staff}
        onClose={() => setOnboardModalOpen(false)}
        onSuccess={load}
      />
      <StoreCollageManagerModal open={collageModalOpen} onClose={() => setCollageModalOpen(false)} />
      <CompanyIdCardModal staff={selectedIdStaff} onClose={() => setSelectedIdStaff(null)} />
    </div>
  );
};
