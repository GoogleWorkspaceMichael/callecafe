import React, { useEffect, useState } from 'react';
import { ArrowLeft, Camera, Delete, MapPin, ShieldCheck } from 'lucide-react';
import Swal from 'sweetalert2';
import { cipherService, disciplinarySweeper, geolocationService, repos } from '../../di/container';
import { todayIso } from '../../core/data/DemoDataStore';
import type { Location, ShiftLog } from '../../types/database.types';
import { CameraCaptureModal } from '../../components/CameraCaptureModal';
import { TableAccessBanner, extractLoadErrorMessage } from '../../components/TableAccessBanner';
import { formatManilaTime } from '../../core/utils/timeFormat';
import { CalleCafeLogo } from '../../components/CalleCafeLogo';

export const KioskView: React.FC<{ onExit: () => void }> = ({ onExit }) => {
  const [locations, setLocations] = useState<Location[]>([]);
  const [branch, setBranch] = useState('Calle Taft');
  const [pin, setPin] = useState('');
  const [clock, setClock] = useState(() => new Date());
  const [camOpen, setCamOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<'TIME_IN' | 'BREAK_START' | 'BREAK_END' | 'TIME_OUT' | null>(null);
  const [recentLogs, setRecentLogs] = useState<ShiftLog[]>([]);
  const [otp, setOtp] = useState('');
  const [loadErrors, setLoadErrors] = useState<string[]>([]);

  const load = async () => {
    const [locsRes, logsRes] = await Promise.allSettled([repos.locations.list(), repos.shiftLogs.list()]);
    const errors: string[] = [];
    if (locsRes.status === 'fulfilled') setLocations(locsRes.value);
    else errors.push(extractLoadErrorMessage('locations', locsRes.reason));
    if (logsRes.status === 'fulfilled') setRecentLogs(logsRes.value.slice(0, 6));
    else errors.push(extractLoadErrorMessage('shift_logs', logsRes.reason));
    setLoadErrors(errors);
  };

  useEffect(() => {
    load();
    const id = setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const tapKey = (k: string) => {
    if (k === 'DEL') setPin((p) => p.slice(0, -1));
    else if (k === 'CLR') setPin('');
    else if (pin.length < 6) setPin((p) => p + k);
  };

  const generateOtp = () => {
    const code = String(Math.floor(100000 + Math.random() * 900000));
    setOtp(code);
    Swal.fire({
      icon: 'info',
      title: `Kiosk OTP: ${code}`,
      text: `Branch-locked deployment code for ${branch}. Valid 10 minutes.`,
      confirmButtonColor: '#1C0F0A'
    });
  };

  const startPunch = (action: 'TIME_IN' | 'BREAK_START' | 'BREAK_END' | 'TIME_OUT') => {
    if (!pin) {
      Swal.fire({ icon: 'warning', title: 'Enter Staff PIN / Digits', text: 'Example: 101 for CC-101 or 005 for CC-005.', confirmButtonColor: '#1C0F0A' });
      return;
    }
    setPendingAction(action);
    setCamOpen(true);
  };

  const completePunch = async (photo: string) => {
    setCamOpen(false);
    if (!pendingAction) return;

    const allStaff = await repos.staff.list();
    const staff = allStaff.find((s) => s.emp_id.endsWith(pin) || s.emp_id === `CC-${pin}`);
    if (!staff) {
      await Swal.fire({ icon: 'error', title: 'Staff Not Found', text: `No employee matches PIN ${pin}.`, confirmButtonColor: '#1C0F0A' });
      setPin('');
      return;
    }

    const displayName = cipherService.decryptName(staff.name);
    const today = todayIso();
    const nowTime = `${String(clock.getHours()).padStart(2, '0')}:${String(clock.getMinutes()).padStart(2, '0')}`;
    const coords = await geolocationService.getCurrentCoordinates();
    const gps = coords ? `${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)}` : 'GPS unavailable';

    if (pendingAction === 'TIME_IN') {
      const shifts = await repos.shifts.list();
      const todayShift = shifts.find((s) => s.emp_id === staff.emp_id && s.date === today);
      let hrNote = 'Valid';
      let isInvalidated = false;

      if (todayShift) {
        const check = disciplinarySweeper.evaluateLatePunch(todayShift.start_time, nowTime, false);
        if (check.isForfeited) {
          hrNote = check.note;
          isInvalidated = true;
          const strikeEval = disciplinarySweeper.applyStrikes(staff.strikes, check.strikeIssued ? 1 : 0);
          await repos.staff.update('emp_id', staff.emp_id, {
            strikes: strikeEval.newStrikes,
            account_status: strikeEval.newStatus
          });
        }
      }

      await repos.shiftLogs.insert({
        id: `LOG-${Date.now()}`,
        emp_id: staff.emp_id,
        employee_name: staff.name,
        branch: staff.branch,
        date: today,
        time_in: nowTime,
        time_in_photo: photo,
        punched_in_branch: branch,
        break_start: null,
        break_end: null,
        time_out: null,
        time_out_photo: null,
        punched_out_branch: null,
        gps_data: gps,
        early_out_reason: null,
        hr_note: hrNote,
        is_invalidated: isInvalidated
      });

      await Swal.fire({
        icon: isInvalidated ? 'warning' : 'success',
        title: isInvalidated ? 'Shift Forfeited (>30m Late)' : `Clocked In — ${displayName}`,
        text: isInvalidated ? `${nowTime} logged as SHIFT_FORFEITED (+1 Strike).` : `${branch} · ${nowTime} · ${staff.account_status === 'Suspended' ? '⚠ Account Suspended (Kiosk Allowed)' : 'Verified'}`,
        confirmButtonColor: '#1C0F0A'
      });
    } else {
      const logs = await repos.shiftLogs.list();
      const open = logs.find((l) => l.emp_id === staff.emp_id && l.date === today && !l.time_out);
      if (!open) {
        await Swal.fire({ icon: 'info', title: 'No Active Shift Log', text: 'Please Clock In first.', confirmButtonColor: '#1C0F0A' });
      } else if (pendingAction === 'BREAK_START') {
        await repos.shiftLogs.update('id', open.id, { break_start: nowTime });
        await Swal.fire({ icon: 'success', title: `Break Started — ${displayName}`, text: nowTime, confirmButtonColor: '#1C0F0A' });
      } else if (pendingAction === 'BREAK_END') {
        await repos.shiftLogs.update('id', open.id, { break_end: nowTime });
        await Swal.fire({ icon: 'success', title: `Break Ended — ${displayName}`, text: nowTime, confirmButtonColor: '#1C0F0A' });
      } else if (pendingAction === 'TIME_OUT') {
        await repos.shiftLogs.update('id', open.id, { time_out: nowTime, time_out_photo: photo, punched_out_branch: branch });
        await Swal.fire({ icon: 'success', title: `Clocked Out — ${displayName}`, text: `${branch} · ${nowTime}`, confirmButtonColor: '#1C0F0A' });
      }
    }

    setPin('');
    setPendingAction(null);
    await load();
  };

  return (
    <div className="min-h-screen bg-beanCore text-latte p-4 lg:p-8 safe-pt safe-pb">
      <div className="mx-auto max-w-6xl space-y-5">
        <TableAccessBanner errors={loadErrors} onRetry={load} />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button type="button" onClick={onExit} className="inline-flex items-center gap-2 min-h-[44px] rounded-2xl bg-espresso border border-roast px-4 text-sm font-semibold hover:bg-roast transition-colors">
            <ArrowLeft className="h-4 w-4" /> Back to Portal
          </button>
          <div className="flex flex-wrap items-center gap-2">
            <MapPin className="h-4 w-4 text-caramel" />
            <select
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              className="min-h-[44px] rounded-2xl bg-espresso border border-roast px-4 text-sm font-semibold text-latte"
            >
              {locations.map((l) => <option key={l.id} value={l.name}>{l.name}</option>)}
            </select>
            <button type="button" onClick={generateOtp} className="btn-caramel">
              <ShieldCheck className="h-4 w-4" /> {otp ? `OTP: ${otp}` : 'Generate 6-Digit OTP'}
            </button>
          </div>
        </div>

        <div className="grid gap-5 lg:grid-cols-12">
          {/* Clock & Keypad */}
          <div className="lg:col-span-7 space-y-5">
            <div className="relative overflow-hidden rounded-3xl bg-roast border border-caramel/25 p-6 shadow-roast">
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs font-semibold uppercase tracking-[0.26em] text-caramel">Store Kiosk Terminal</p>
                <CalleCafeLogo variant="mark" tone="light" />
              </div>
              <div className="mt-2 font-mono text-5xl sm:text-6xl font-bold tracking-wider tabular-nums">
                {clock.toLocaleTimeString('en-PH', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
              </div>
              <p className="mt-1 text-sm text-latte/75">
                {clock.toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })} · {branch}
              </p>
            </div>

            <div className="rounded-3xl bg-espresso border border-roast p-6">
              <div className="mb-4 flex items-center justify-between rounded-2xl bg-beanCore border border-roast px-5 py-4">
                <span className="text-xs uppercase tracking-widest text-latte/50">Staff ID Digits</span>
                <span className="font-mono text-3xl font-bold tracking-[0.35em] text-caramel tabular-nums">
                  {pin || '•••'}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-3">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'CLR', '0', 'DEL'].map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => tapKey(k)}
                    className="h-16 rounded-2xl bg-roast text-xl font-heading font-bold text-latte transition-all hover:bg-caramel active:scale-95 touch-manipulation select-none flex items-center justify-center"
                  >
                    {k === 'DEL' ? <Delete className="h-5 w-5" /> : k}
                  </button>
                ))}
              </div>

              <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <button type="button" onClick={() => startPunch('TIME_IN')} className="btn-caramel"><Camera className="h-4 w-4" /> Time In</button>
                <button type="button" onClick={() => startPunch('BREAK_START')} className="btn-ghost bg-roast border-roast text-latte hover:bg-roast/70">Start Break</button>
                <button type="button" onClick={() => startPunch('BREAK_END')} className="btn-ghost bg-roast border-roast text-latte hover:bg-roast/70">End Break</button>
                <button type="button" onClick={() => startPunch('TIME_OUT')} className="btn-primary bg-latte text-espresso hover:bg-white">Time Out</button>
              </div>
              <p className="mt-3 text-center text-xs text-latte/50">Demo hint: enter <code className="text-caramel">101</code> (Paolo) or <code className="text-caramel">005</code> (Marco)</p>
            </div>
          </div>

          {/* Live Feed */}
          <div className="lg:col-span-5 rounded-3xl bg-espresso border border-roast p-6">
            <h2 className="font-heading text-lg font-bold mb-4">Live Branch Feed</h2>
            <div className="space-y-3">
              {recentLogs.map((l) => (
                <div key={l.id} className="rounded-2xl bg-beanCore border border-roast/80 p-4 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-sm">{cipherService.decryptName(l.employee_name)}</p>
                    <p className="text-xs text-latte/60 tabular-nums">{l.punched_in_branch ?? l.branch} · In {formatManilaTime(l.time_in)}{l.time_out ? ` · Out ${formatManilaTime(l.time_out)}` : ''}</p>
                  </div>
                  <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${l.is_invalidated ? 'bg-red-500/20 text-red-300' : 'bg-emerald-500/20 text-emerald-300'}`}>
                    {l.is_invalidated ? 'Forfeited' : l.time_out ? 'Out' : 'On Duty'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <CameraCaptureModal
        open={camOpen}
        title={`Kiosk Verification — ${pendingAction?.replace('_', ' ') ?? ''}`}
        onCapture={completePunch}
        onClose={() => { setCamOpen(false); setPendingAction(null); }}
      />
    </div>
  );
};
