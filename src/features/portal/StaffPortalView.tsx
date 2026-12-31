import React, { useEffect, useState } from 'react';
import { Bell, CalendarPlus, Camera, CheckCircle2, Clock, FileText, Flame, Shield } from 'lucide-react';
import Swal from 'sweetalert2';
import { useAuth } from '../../context/AuthContext';
import { ANIMAL_ALIASES, CORPORATE_ROLES, PAYROLL_CONSTANTS } from '../../config/constants';
import { cipherService, repos } from '../../di/container';
import { todayIso } from '../../core/data/DemoDataStore';
import type { LeaveRequest, Memo, ShiftLog, Timesheet } from '../../types/database.types';
import { PayslipModal } from '../../components/PayslipModal';
import { CameraCaptureModal } from '../../components/CameraCaptureModal';
import { TableAccessBanner, extractLoadErrorMessage } from '../../components/TableAccessBanner';
import { formatManilaTime } from '../../core/utils/timeFormat';

export const StaffPortalView: React.FC = () => {
  const { user } = useAuth();
  const [logs, setLogs] = useState<ShiftLog[]>([]);
  const [timesheets, setTimesheets] = useState<Timesheet[]>([]);
  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [memos, setMemos] = useState<Memo[]>([]);
  const [selectedSlip, setSelectedSlip] = useState<Timesheet | null>(null);
  const [camOpen, setCamOpen] = useState(false);
  const [loadErrors, setLoadErrors] = useState<string[]>([]);

  // Forms
  const [leaveType, setLeaveType] = useState<LeaveRequest['type']>('Sick');
  const [leaveDate, setLeaveDate] = useState(todayIso());
  const [leaveReason, setLeaveReason] = useState('');
  const [safeCategory, setSafeCategory] = useState('Workload');
  const [safeMessage, setSafeMessage] = useState('');

  const load = async () => {
    if (!user) return;
    const [lgRes, tsRes, lvRes, mmRes] = await Promise.allSettled([
      repos.shiftLogs.list(), repos.timesheets.list(), repos.leaves.list(), repos.memos.list()
    ]);
    const errors: string[] = [];
    if (lgRes.status === 'fulfilled') setLogs(lgRes.value.filter((l) => l.emp_id === user.emp_id));
    else errors.push(extractLoadErrorMessage('shift_logs', lgRes.reason));
    if (tsRes.status === 'fulfilled') setTimesheets(tsRes.value.filter((t) => t.emp_id === user.emp_id));
    else errors.push(extractLoadErrorMessage('timesheets', tsRes.reason));
    if (lvRes.status === 'fulfilled') setLeaves(lvRes.value.filter((l) => l.emp_id === user.emp_id));
    else errors.push(extractLoadErrorMessage('leaves', lvRes.reason));
    if (mmRes.status === 'fulfilled') setMemos(mmRes.value.filter((m) => m.emp_id === user.emp_id));
    else errors.push(extractLoadErrorMessage('memos', mmRes.reason));
    setLoadErrors(errors);
  };

  useEffect(() => { load(); }, [user?.emp_id]);

  if (!user) return null;
  const isCorporate = (CORPORATE_ROLES as readonly string[]).includes(user.role);
  const unreadMemos = memos.filter((m) => m.status === 'Unread').length;

  const submitLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (leaveType === 'Flexi-Shift') {
      const diffDays = (Date.parse(leaveDate) - Date.parse(todayIso())) / 86_400_000;
      if (user.account_status === 'Suspended') {
        await Swal.fire({ icon: 'error', title: 'Flexi-Shift Revoked', text: 'Suspended accounts cannot request Flexi-Shifts.', confirmButtonColor: '#1C0F0A' });
        return;
      }
      if (diffDays < PAYROLL_CONSTANTS.FLEXI_ADVANCE_DAYS) {
        await Swal.fire({ icon: 'warning', title: '7-Day Notice Required', text: 'Corporate Flexi-Shifts must be requested at least 7 days in advance.', confirmButtonColor: '#1C0F0A' });
        return;
      }
    }

    await repos.leaves.insert({
      id: `LV-${Date.now()}`,
      emp_id: user.emp_id,
      type: leaveType,
      start_date: leaveDate,
      end_date: leaveDate,
      duration: 'Full',
      reason: leaveReason || 'Submitted via Portal',
      status: leaveType === 'Sick' ? 'Pending Med Cert' : 'Pending',
      hr_note: null,
      is_paid: leaveType === 'Vacation' || leaveType === 'Flexi-Shift',
      med_cert_url: null,
      created_at: todayIso()
    });
    setLeaveReason('');
    await Swal.fire({ icon: 'success', title: 'Request Submitted', text: leaveType === 'Sick' ? 'Remember to upload your Medical Certificate.' : 'Routed to HR Approvals.', confirmButtonColor: '#1C0F0A' });
    await load();
  };

  const submitSafeSpace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!safeMessage.trim()) return;
    const alias = ANIMAL_ALIASES[Math.floor(Math.random() * ANIMAL_ALIASES.length)];
    await repos.grievances.insert({
      id: `GR-${Date.now()}`,
      encrypted_emp_id: await cipherService.protectId(user.emp_id),
      alias,
      category: safeCategory,
      message: safeMessage.trim(),
      branch: user.branch,
      status: 'Unread',
      created_at: todayIso()
    });
    setSafeMessage('');
    await Swal.fire({ icon: 'success', title: 'Sent Anonymously', text: `Submitted under alias "${alias}" with double-encrypted ID.`, confirmButtonColor: '#1C0F0A' });
  };

  const acknowledgeMemo = async (memoId: string) => {
    await repos.memos.update('id', memoId, { status: 'Acknowledged' });
    await load();
  };

  const handleWebPunch = async (photo: string) => {
    setCamOpen(false);
    const now = new Date();
    const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    await repos.shiftLogs.insert({
      id: `LOG-${Date.now()}`,
      emp_id: user.emp_id,
      employee_name: user.name,
      branch: user.branch,
      date: todayIso(),
      time_in: hhmm,
      time_in_photo: photo,
      punched_in_branch: user.branch,
      break_start: null, break_end: null, time_out: null, time_out_photo: null, punched_out_branch: null,
      gps_data: 'Web Timeclock', early_out_reason: null, hr_note: 'Valid', is_invalidated: false
    });
    await Swal.fire({ icon: 'success', title: 'Web Punch Recorded', text: `${user.branch} · ${hhmm}`, confirmButtonColor: '#1C0F0A' });
    await load();
  };

  return (
    <div className="space-y-6">
      <TableAccessBanner errors={loadErrors} onRetry={load} />
      {/* KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="coffee-card p-5 flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-roast/60">PTO Balance</p>
            <p className="mt-1 font-heading text-3xl font-black tabular-nums">{user.pto_balance}</p>
          </div>
          <CalendarPlus className="h-7 w-7 text-caramel" />
        </div>
        <div className="coffee-card p-5 flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-roast/60">Monthly Strikes</p>
            <p className={`mt-1 font-heading text-3xl font-black tabular-nums ${user.strikes >= 2 ? 'text-red-600' : 'text-espresso'}`}>{user.strikes} / 3</p>
          </div>
          <Clock className="h-7 w-7 text-caramel" />
        </div>
        <div className="coffee-card p-5 flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-roast/60">Hustle Badges</p>
            <p className="mt-1 font-heading text-3xl font-black tabular-nums">{user.hustle_badges}</p>
          </div>
          <div className="flex h-12 w-12 -rotate-6 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-300 to-orange-500 text-white shadow-md">
            <Flame className="h-6 w-6" />
          </div>
        </div>
        <div className="coffee-card p-5 flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-roast/60">Unread Memos</p>
            <p className="mt-1 font-heading text-3xl font-black tabular-nums">{unreadMemos}</p>
          </div>
          <Bell className="h-7 w-7 text-caramel" />
        </div>
      </div>

      {/* Quick Web Timeclock */}
      <div className="coffee-card p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-heading text-lg font-bold">Personal Web Timeclock</h2>
          <p className="text-sm text-roast/70">Record a verified selfie punch directly from your device without leaving the PWA.</p>
        </div>
        <button type="button" onClick={() => setCamOpen(true)} className="btn-caramel shrink-0">
          <Camera className="h-4 w-4" /> Punch In Now
        </button>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Payslips */}
        <section className="coffee-card p-6">
          <h2 className="font-heading text-lg font-bold mb-4 flex items-center gap-2"><FileText className="h-5 w-5 text-caramel" /> Official Payslips</h2>
          {timesheets.length === 0 ? (
            <p className="text-sm text-roast/60">No processed payslips yet for {user.emp_id}.</p>
          ) : (
            <div className="space-y-3">
              {timesheets.map((ts) => (
                <div key={ts.id} className="flex items-center justify-between rounded-2xl bg-latte/50 border border-stone-200/80 p-4">
                  <div>
                    <p className="font-semibold text-sm">{ts.date} · {ts.worked_branch}</p>
                    <p className="text-xs text-roast/70 tabular-nums">Net: ₱{ts.net_pay.toFixed(2)} · {ts.reg_hrs + ts.ot_hrs} hrs</p>
                  </div>
                  <button type="button" onClick={() => setSelectedSlip(ts)} className="btn-primary text-xs px-3.5 py-2 shrink-0">View Payslip</button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* My Inbox Memos */}
        <section className="coffee-card p-6">
          <h2 className="font-heading text-lg font-bold mb-4 flex items-center gap-2"><Bell className="h-5 w-5 text-caramel" /> My Inbox (HR Memos)</h2>
          {memos.length === 0 ? (
            <p className="text-sm text-roast/60">All caught up — no memos issued.</p>
          ) : (
            <div className="space-y-3">
              {memos.map((m) => (
                <div key={m.id} className={`rounded-2xl border p-4 ${m.status === 'Unread' ? 'bg-amber-50/70 border-caramel/40' : 'bg-stone-50 border-stone-200'}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-caramel">{m.type}</span>
                    <span className="text-[11px] text-roast/60">{m.created_at}</span>
                  </div>
                  <p className="mt-1.5 text-sm text-espresso">{m.message}</p>
                  <div className="mt-2.5 flex items-center justify-between text-xs">
                    <span className="text-roast/60">Issued by {m.issued_by}</span>
                    {m.status === 'Unread' ? (
                      <button type="button" onClick={() => acknowledgeMemo(m.id)} className="inline-flex items-center gap-1 font-semibold text-caramel hover:underline">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Acknowledge
                      </button>
                    ) : (
                      <span className="text-emerald-700 font-semibold">Acknowledged ✓</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Leave / Flexi-Shift */}
        <section className="coffee-card p-6">
          <h2 className="font-heading text-lg font-bold mb-4">Request Leave{isCorporate ? ' / Flexi-Shift' : ''}</h2>
          <form onSubmit={submitLeave} className="space-y-3">
            <div className="grid sm:grid-cols-2 gap-3">
              <select value={leaveType} onChange={(e) => setLeaveType(e.target.value as LeaveRequest['type'])} className="input-field">
                <option value="Sick">Sick Leave (Med Cert)</option>
                <option value="Vacation">Vacation Leave</option>
                <option value="Unplanned">Unplanned Leave (+1 Strike)</option>
                {isCorporate && <option value="Flexi-Shift">Flexi-Shift (7d advance)</option>}
              </select>
              <input type="date" value={leaveDate} onChange={(e) => setLeaveDate(e.target.value)} className="input-field" required />
            </div>
            <input value={leaveReason} onChange={(e) => setLeaveReason(e.target.value)} placeholder="Brief reason..." className="input-field" required />
            <button type="submit" className="btn-primary w-full">Submit Request</button>
          </form>
          {leaves.length > 0 && (
            <div className="mt-4 space-y-2 border-t border-stone-200 pt-3">
              {leaves.map((l) => (
                <div key={l.id} className="flex items-center justify-between text-xs">
                  <span>{l.type} · {l.start_date}</span>
                  <span className="rounded-full bg-latte px-2.5 py-0.5 font-semibold text-roast">{l.status}</span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Anonymous Safe Space Portal (Lavender accent per spec) */}
        <section className="rounded-3xl bg-purple-50 border border-purple-200 p-6 shadow-glass">
          <h2 className="font-heading text-lg font-bold text-purple-950 flex items-center gap-2">
            <Shield className="h-5 w-5 text-purple-600" /> Anonymous Safe Space
          </h2>
          <p className="mt-1 text-xs text-purple-800/80">Your Employee ID is double-encrypted and paired with a random animal alias.</p>
          <form onSubmit={submitSafeSpace} className="mt-4 space-y-3">
            <select value={safeCategory} onChange={(e) => setSafeCategory(e.target.value)} className="input-field border-purple-200 bg-white">
              <option value="Workload">Workload & Staffing</option>
              <option value="Safety">Store Safety</option>
              <option value="Culture">Team Culture</option>
              <option value="Suggestion">General Suggestion</option>
            </select>
            <textarea value={safeMessage} onChange={(e) => setSafeMessage(e.target.value)} rows={3} placeholder="Share openly..." className="input-field border-purple-200 bg-white py-3" required />
            <button type="submit" className="inline-flex w-full min-h-[44px] items-center justify-center rounded-2xl bg-purple-700 text-white text-sm font-semibold hover:bg-purple-800 transition-colors">
              Send Anonymously
            </button>
          </form>
        </section>
      </div>

      {/* Punch Trail */}
      {logs.length > 0 && (
        <section className="coffee-card p-6">
          <h2 className="font-heading text-lg font-bold mb-3">Recent Punch Trail</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase tracking-wider text-roast/60 border-b border-stone-200">
                <tr>
                  <th className="py-2 pr-4">Date</th><th className="py-2 pr-4">Worked Branch</th>
                  <th className="py-2 pr-4">In</th><th className="py-2 pr-4">Out</th><th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((l) => (
                  <tr key={l.id} className="border-b border-stone-100 last:border-none">
                    <td className="py-2.5 pr-4 tabular-nums">{l.date}</td>
                    <td className="py-2.5 pr-4">{l.punched_in_branch ?? l.branch}</td>
                    <td className="py-2.5 pr-4 tabular-nums whitespace-nowrap">{formatManilaTime(l.time_in)}</td>
                    <td className="py-2.5 pr-4 tabular-nums whitespace-nowrap">{formatManilaTime(l.time_out)}</td>
                    <td className="py-2.5"><span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${l.is_invalidated ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'}`}>{l.hr_note}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <PayslipModal timesheet={selectedSlip} onClose={() => setSelectedSlip(null)} />
      <CameraCaptureModal open={camOpen} title="Web Timeclock Selfie" onCapture={handleWebPunch} onClose={() => setCamOpen(false)} />
    </div>
  );
};
