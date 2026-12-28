import React, { useCallback, useEffect, useState } from 'react';
import { Bell, CalendarPlus, Camera, CheckCircle2, Clock, FileText, Flame, IdCard, MapPin, QrCode, Shield, Upload } from 'lucide-react';
import Swal from 'sweetalert2';
import { useAuth } from '../../context/AuthContext';
import { ANIMAL_ALIASES, CORPORATE_ROLES, PAYROLL_CONSTANTS } from '../../config/constants';
import { cipherService, geolocationService, photoStorage, repos } from '../../di/container';
import { generateUuid, nowManilaHHMM, todayManilaIso } from '../../core/utils/deviceInfo';
import {
  buildDailyPunchPlan,
  buildEarlyOutFullPayApprovalRecord,
  checkStorePunchGeofence,
  findDailyShiftLog,
  punchRequiresGps,
  punchRequiresPhoto,
  resolvePunchPhotoUrl,
  type PunchAction
} from '../../domain/attendance/ShiftLogHelper';
import { DEFAULT_GEOFENCE_RADIUS_M } from '../../domain/attendance/GeofenceHelper';
import {
  evaluateEarlyTimeOut,
  evaluateTimeInCutoff,
  type EarlyTimeOutEvaluation
} from '../../domain/attendance/DailyFloorStatusHelper';
import { verifyBranchQrPayload } from '../../domain/attendance/QrAttendanceHelper';
import type { LeaveRequest, Location, Memo, Shift, ShiftLog, Timesheet } from '../../types/database.types';
import { PayslipModal } from '../../components/PayslipModal';
import { CameraCaptureModal } from '../../components/CameraCaptureModal';
import { CompanyIdCardModal } from '../../components/CompanyIdCardModal';
import { EarlyLogoutModal } from '../../components/EarlyLogoutModal';
import { PunchStatusToast, type PunchToastState } from '../../components/PunchStatusToast';
import { QrScannerModal } from '../../components/QrScannerModal';
import { TableAccessBanner, extractLoadErrorMessage } from '../../components/TableAccessBanner';
import { formatManilaTime } from '../../core/utils/timeFormat';

async function compressImageFileToJpeg(file: File): Promise<string> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Please choose a JPG, PNG, or WebP photo.');
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('Image file is too large (max 10 MB).');
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Failed to read selected image file.'));
    reader.readAsDataURL(file);
  });

  return new Promise<string>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 640;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => reject(new Error('Could not decode selected image.'));
    img.src = dataUrl;
  });
}

export const StaffPortalView: React.FC = () => {
  const { user, updateReferencePhoto } = useAuth();
  const [locations, setLocations] = useState<Location[]>([]);
  const [punchBranch, setPunchBranch] = useState('');
  const [logs, setLogs] = useState<ShiftLog[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [timesheets, setTimesheets] = useState<Timesheet[]>([]);
  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [memos, setMemos] = useState<Memo[]>([]);
  const [selectedSlip, setSelectedSlip] = useState<Timesheet | null>(null);
  const [camOpen, setCamOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<PunchAction | null>(null);
  const [pendingBranchOverride, setPendingBranchOverride] = useState<string | null>(null);
  const [pendingQrVerified, setPendingQrVerified] = useState(false);
  const [punchBusy, setPunchBusy] = useState(false);
  const [punchToast, setPunchToast] = useState<PunchToastState | null>(null);
  const [qrScanOpen, setQrScanOpen] = useState(false);
  const [verifiedQrBranch, setVerifiedQrBranch] = useState<string | null>(null);
  const [earlyOutPrompt, setEarlyOutPrompt] = useState<{
    evalRes: EarlyTimeOutEvaluation;
    scheduledStart: string;
    scheduledEnd: string;
    branchOverride: string | null;
    viaQr: boolean;
  } | null>(null);
  const [pendingEarlyOut, setPendingEarlyOut] = useState<{
    reason: string;
    remainingMinutes: number;
    scheduledStart: string;
    scheduledEnd: string;
  } | null>(null);
  const [loadErrors, setLoadErrors] = useState<string[]>([]);

  const showToast = useCallback((status: PunchToastState['status'], title: string, detail?: string) => {
    setPunchToast({ id: Date.now() + Math.random(), status, title, detail });
  }, []);
  const dismissToast = useCallback(() => setPunchToast(null), []);

  // Reference photo & Company ID Card
  const [refCamOpen, setRefCamOpen] = useState(false);
  const [uploadingRefPhoto, setUploadingRefPhoto] = useState(false);
  const [refPhotoUrl, setRefPhotoUrl] = useState<string | null>(null);
  const [companyIdOpen, setCompanyIdOpen] = useState(false);

  // Forms
  const [leaveType, setLeaveType] = useState<LeaveRequest['type']>('Schedule Request');
  const [schedulePref, setSchedulePref] = useState<'Morning' | 'Mid' | 'Closing' | 'Overnight' | 'Rest Day'>('Morning');
  const [leaveDate, setLeaveDate] = useState(todayManilaIso());
  const [leaveReason, setLeaveReason] = useState('');
  const [safeCategory, setSafeCategory] = useState('Workload');
  const [safeMessage, setSafeMessage] = useState('');

  const load = async () => {
    if (!user) return;
    const [locRes, lgRes, sftRes, tsRes, lvRes, mmRes] = await Promise.allSettled([
      repos.locations.list(),
      repos.shiftLogs.list(),
      repos.shifts.list(),
      repos.timesheets.list(),
      repos.leaves.list(),
      repos.memos.list()
    ]);
    const errors: string[] = [];
    if (locRes.status === 'fulfilled') {
      setLocations(locRes.value);
      setPunchBranch((prev) => {
        if (prev && locRes.value.some((l) => l.name === prev)) return prev;
        if (locRes.value.some((l) => l.name === user.branch)) return user.branch;
        return locRes.value[0]?.name ?? user.branch;
      });
    } else {
      errors.push(extractLoadErrorMessage('locations', locRes.reason));
    }

    if (lgRes.status === 'fulfilled') {
      const own = lgRes.value
        .filter((l) => l.emp_id === user.emp_id)
        .sort((a, b) => b.date.localeCompare(a.date) || (b.time_in ?? '').localeCompare(a.time_in ?? ''));
      setLogs(own);
    } else {
      errors.push(extractLoadErrorMessage('shift_logs', lgRes.reason));
    }

    if (sftRes.status === 'fulfilled') {
      setShifts(sftRes.value.filter((s) => s.emp_id === user.emp_id && !s.is_standby));
    }

    if (tsRes.status === 'fulfilled') setTimesheets(tsRes.value.filter((t) => t.emp_id === user.emp_id));
    else errors.push(extractLoadErrorMessage('timesheets', tsRes.reason));
    if (lvRes.status === 'fulfilled') setLeaves(lvRes.value.filter((l) => l.emp_id === user.emp_id));
    else errors.push(extractLoadErrorMessage('leaves', lvRes.reason));
    if (mmRes.status === 'fulfilled') setMemos(mmRes.value.filter((m) => m.emp_id === user.emp_id));
    else errors.push(extractLoadErrorMessage('memos', mmRes.reason));
    setLoadErrors(errors);
  };

  useEffect(() => { load(); }, [user?.emp_id]);

  // Pre-warm device GPS silently on portal load so the very first Time In/Out does not cold-timeout indoors
  useEffect(() => {
    return geolocationService.startWarmUp();
  }, []);

  useEffect(() => {
    let active = true;
    const resolveRef = async () => {
      if (!user?.reference_photo) {
        setRefPhotoUrl(null);
        return;
      }
      const storage = photoStorage;
      const signPath = storage ? (p: string) => storage.createSignedUrl(p, 180) : undefined;
      const url = await resolvePunchPhotoUrl(user.reference_photo, signPath);
      if (active) setRefPhotoUrl(url);
    };
    void resolveRef();
    return () => { active = false; };
  }, [user?.reference_photo]);

  const handleSaveReferencePhoto = async (photoDataUrl: string) => {
    setRefCamOpen(false);
    setUploadingRefPhoto(true);
    try {
      await updateReferencePhoto(photoDataUrl);
      await Swal.fire({
        icon: 'success',
        title: 'Reference Photo Saved',
        text: 'Your Master Reference Photo is now active for HR punch verification and your Calle Cafe Company ID Card.',
        confirmButtonColor: '#1C0F0A'
      });
    } catch (err) {
      await Swal.fire({
        icon: 'error',
        title: 'Photo Upload Failed',
        text: err instanceof Error ? err.message : 'Unable to save reference photo.',
        confirmButtonColor: '#1C0F0A'
      });
    } finally {
      setUploadingRefPhoto(false);
    }
  };

  const handleRefFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingRefPhoto(true);
    try {
      const compressed = await compressImageFileToJpeg(file);
      await updateReferencePhoto(compressed);
      await Swal.fire({
        icon: 'success',
        title: 'Reference Photo Saved',
        text: 'Your Master Reference Photo has been updated for HR face verification and your Company ID Card.',
        confirmButtonColor: '#1C0F0A'
      });
    } catch (err) {
      await Swal.fire({
        icon: 'error',
        title: 'Upload Failed',
        text: err instanceof Error ? err.message : 'Unable to process image file.',
        confirmButtonColor: '#1C0F0A'
      });
    } finally {
      setUploadingRefPhoto(false);
    }
  };

  if (!user) return null;
  const isCorporate = (CORPORATE_ROLES as readonly string[]).includes(user.role);
  const unreadMemos = memos.filter((m) => m.status === 'Unread').length;

  const today = todayManilaIso();
  const todayLog = findDailyShiftLog(logs, user.emp_id, today);
  const todayShift = shifts.find((s) => s.date === today) ?? null;
  const liveCutoff =
    todayShift && !todayLog?.time_in
      ? evaluateTimeInCutoff(todayShift.start_time, nowManilaHHMM())
      : null;
  const activeBranchName = punchBranch || user.branch;
  const activeLocation = locations.find((l) => l.name === activeBranchName) ?? null;

  const submitLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (leaveType === 'Flexi-Shift') {
      const diffDays = (Date.parse(leaveDate) - Date.parse(todayManilaIso())) / 86_400_000;
      if (user.account_status === 'Suspended') {
        await Swal.fire({ icon: 'error', title: 'Flexi-Shift Revoked', text: 'Suspended accounts cannot request Flexi-Shifts.', confirmButtonColor: '#1C0F0A' });
        return;
      }
      if (diffDays < PAYROLL_CONSTANTS.FLEXI_ADVANCE_DAYS) {
        await Swal.fire({ icon: 'warning', title: '7-Day Notice Required', text: 'Corporate Flexi-Shifts must be requested at least 7 days in advance.', confirmButtonColor: '#1C0F0A' });
        return;
      }
    }

    const isScheduleReq = leaveType === 'Schedule Request';
    const res = await repos.leaves.insert({
      id: generateUuid(),
      emp_id: user.emp_id,
      type: leaveType,
      start_date: leaveDate,
      end_date: leaveDate,
      duration: isScheduleReq ? schedulePref : 'Full',
      reason: leaveReason || (isScheduleReq ? `Requested ${schedulePref} shift` : 'Submitted via Portal'),
      status: leaveType === 'Sick' ? 'Pending Med Cert' : 'Pending',
      hr_note: null,
      is_paid: leaveType === 'Vacation' || leaveType === 'Flexi-Shift',
      med_cert_url: null,
      created_at: todayManilaIso()
    });
    if (!res.success) {
      await Swal.fire({ icon: 'error', title: 'Could Not Submit Request', text: res.error ?? 'Database error.', confirmButtonColor: '#1C0F0A' });
      return;
    }
    setLeaveReason('');
    await Swal.fire({
      icon: 'success',
      title: isScheduleReq ? 'Schedule Request Sent' : 'Request Submitted',
      text: isScheduleReq
        ? `Requested ${schedulePref} for ${leaveDate}. Once your Manager approves it, the Auto-Scheduler will follow it automatically.`
        : leaveType === 'Sick'
        ? 'Remember to upload your Medical Certificate.'
        : 'Routed to HR Approvals.',
      confirmButtonColor: '#1C0F0A'
    });
    await load();
  };

  const submitSafeSpace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!safeMessage.trim()) return;
    const alias = ANIMAL_ALIASES[Math.floor(Math.random() * ANIMAL_ALIASES.length)];
    const res = await repos.grievances.insert({
      id: generateUuid(),
      encrypted_emp_id: await cipherService.protectId(user.emp_id),
      alias,
      category: safeCategory,
      message: safeMessage.trim(),
      branch: user.branch,
      status: 'Unread',
      created_at: todayManilaIso()
    });
    if (!res.success) {
      await Swal.fire({ icon: 'error', title: 'Could Not Send Message', text: res.error ?? 'Database error.', confirmButtonColor: '#1C0F0A' });
      return;
    }
    setSafeMessage('');
    await Swal.fire({ icon: 'success', title: 'Sent Anonymously', text: `Submitted under alias "${alias}" with double-encrypted ID.`, confirmButtonColor: '#1C0F0A' });
  };

  const acknowledgeMemo = async (memoId: string) => {
    const res = await repos.memos.update('id', memoId, { status: 'Acknowledged' });
    if (!res.success) {
      await Swal.fire({ icon: 'error', title: 'Could Not Acknowledge', text: res.error ?? 'Database error.', confirmButtonColor: '#1C0F0A' });
      return;
    }
    await load();
  };

  const startWebPunch = (action: PunchAction, branchOverride: string | null = null, viaQr = false) => {
    if (punchBusy) return;

    // Early Shift Logout Check (15+ minutes before scheduled shift end)
    if (action === 'TIME_OUT' && todayShift) {
      const earlyCheck = evaluateEarlyTimeOut(todayShift.start_time, todayShift.end_time, nowManilaHHMM());
      if (earlyCheck.isEarly) {
        setEarlyOutPrompt({
          evalRes: earlyCheck,
          scheduledStart: todayShift.start_time,
          scheduledEnd: todayShift.end_time,
          branchOverride,
          viaQr
        });
        return;
      }
    }

    setPendingEarlyOut(null);
    if (punchRequiresPhoto(action)) {
      setPendingAction(action);
      setPendingBranchOverride(branchOverride);
      setPendingQrVerified(viaQr);
      setCamOpen(true);
      return;
    }
    void executeWebPunch(action, null, { branchOverride, viaQr, earlyOut: null });
  };

  const handleConfirmEarlyOut = (reason: string) => {
    if (!earlyOutPrompt) return;
    const { evalRes, scheduledStart, scheduledEnd, branchOverride, viaQr } = earlyOutPrompt;
    setEarlyOutPrompt(null);
    setPendingEarlyOut({
      reason,
      remainingMinutes: evalRes.remainingMinutes,
      scheduledStart,
      scheduledEnd
    });
    setPendingAction('TIME_OUT');
    setPendingBranchOverride(branchOverride);
    setPendingQrVerified(viaQr);
    setCamOpen(true);
  };

  const handleBranchQrScan = (decodedText: string) => {
    setQrScanOpen(false);
    const verified = verifyBranchQrPayload(decodedText);
    if (!verified.valid || !verified.branch) {
      showToast('error', 'QR Verification Failed', verified.message);
      return;
    }

    const scannedBranch = verified.branch;
    setPunchBranch(scannedBranch);
    setVerifiedQrBranch(scannedBranch);

    if (!todayLog?.time_in) {
      if (timeInBlockedNoShow && todayShift && liveCutoff) {
        showToast(
          'error',
          'Time In Blocked — No-Show (>30m)',
          `Shift started at ${formatManilaTime(todayShift.start_time)} (+${liveCutoff.lateMinutes}m elapsed). Contact your Manager or HR.`
        );
        return;
      }
      showToast('success', `${scannedBranch} QR Verified`, 'Take your verification selfie to complete Time In.');
      startWebPunch('TIME_IN', scannedBranch, true);
    } else if (!todayLog.time_out) {
      showToast('success', `${scannedBranch} QR Verified`, 'Proceeding to Time Out verification.');
      startWebPunch('TIME_OUT', scannedBranch, true);
    } else {
      showToast('success', `${scannedBranch} QR Verified`, 'Today’s shift is already completed.');
    }
  };

  const handleWebPunch = async (photo: string) => {
    const action = pendingAction;
    const branchOverride = pendingBranchOverride;
    const viaQr = pendingQrVerified;
    const earlyOut = pendingEarlyOut;
    setCamOpen(false);
    setPendingAction(null);
    setPendingBranchOverride(null);
    setPendingQrVerified(false);
    setPendingEarlyOut(null);
    if (!action) return;
    // Fire background punch without blocking UI
    void executeWebPunch(action, photo, { branchOverride, viaQr, earlyOut });
  };

  const executeWebPunch = async (
    action: PunchAction,
    photo: string | null,
    opts?: {
      branchOverride?: string | null;
      viaQr?: boolean;
      earlyOut?: {
        reason: string;
        remainingMinutes: number;
        scheduledStart: string;
        scheduledEnd: string;
      } | null;
    }
  ) => {
    setPunchBusy(true);
    const targetBranch = opts?.branchOverride || activeBranchName;
    const targetLocation = locations.find((l) => l.name === targetBranch) ?? activeLocation;
    const needsGps = punchRequiresGps(action);
    const actionNameMap: Record<PunchAction, string> = {
      TIME_IN: 'Time In',
      BREAK_START: 'Start Break',
      BREAK_END: 'End Break',
      TIME_OUT: 'Time Out'
    };

    showToast(
      'processing',
      `Processing ${actionNameMap[action]}...`,
      needsGps
        ? `${opts?.viaQr ? 'Branch QR verified · ' : ''}Verifying ${targetBranch} GPS & saving in the background.`
        : `Saving ${actionNameMap[action].toLowerCase()} in the background (no GPS needed on breaks).`
    );

    try {
      const manilaDate = todayManilaIso();
      const manilaTime = nowManilaHHMM();

      // Parallelize GPS (only for Time In / Time Out) + shiftLogs + shifts lookups for fast response
      const [geoRes, latestLogs, latestShifts] = await Promise.all([
        needsGps ? geolocationService.getCurrentPositionDetailed() : Promise.resolve(null),
        repos.shiftLogs.list(),
        action === 'TIME_IN' ? repos.shifts.list() : Promise.resolve(shifts)
      ]);

      let gpsLabel: string | null = null;
      if (needsGps && geoRes) {
        const fence = checkStorePunchGeofence({
          branchName: targetBranch,
          location: targetLocation,
          coords: geoRes.coords,
          geoError: geoRes.error
        });
        if (!fence.allowed) {
          showToast('error', fence.title ?? 'Outside Store Area', fence.errorMessage);
          return;
        }
        gpsLabel = opts?.viaQr ? `${fence.gpsLabel ?? 'GPS verified'} · QR` : (fence.gpsLabel ?? 'GPS verified');
      }

      const existingLog = findDailyShiftLog(latestLogs, user.emp_id, manilaDate);

      let hrNote = 'Valid';
      if (action === 'TIME_IN' && !existingLog?.time_in) {
        const scheduledToday = latestShifts.find(
          (s) => s.emp_id === user.emp_id && s.date === manilaDate && !s.is_standby
        );
        if (scheduledToday) {
          const cutoff = evaluateTimeInCutoff(scheduledToday.start_time, manilaTime);
          if (!cutoff.allowed) {
            showToast(
              'error',
              'Time In Blocked — No-Show (>30m)',
              `Your shift started at ${formatManilaTime(scheduledToday.start_time)} (+${cutoff.lateMinutes}m elapsed). Login is blocked after the 30-minute cutoff. Contact your Manager or HR.`
            );
            return;
          }
          hrNote = cutoff.hrNote;
        }
      }

      const plan = buildDailyPunchPlan({
        action,
        existingLog,
        empId: user.emp_id,
        employeeName: user.name,
        homeBranch: user.branch,
        workedBranch: targetBranch,
        manilaDate,
        manilaTime,
        photo,
        gpsLabel,
        hrNote,
        earlyOutReason: opts?.earlyOut?.reason ?? null
      });

      if (!plan.ok) {
        showToast('warning', plan.title, plan.message);
        return;
      }

      const writeRes =
        plan.mode === 'insert'
          ? await repos.shiftLogs.insert(plan.record)
          : await repos.shiftLogs.update('id', plan.logId, plan.patch);

      if (!writeRes.success) {
        showToast(
          'error',
          'Could Not Save Punch',
          `${writeRes.error ?? 'Database rejected the punch.'} Please retry or check your connection.`
        );
        return;
      }

      // If Early Shift Logout was confirmed (15+ min early), submit a 0/2 Finance/HR Full-Pay approval request
      if (action === 'TIME_OUT' && opts?.earlyOut && existingLog) {
        const approvalRec = buildEarlyOutFullPayApprovalRecord({
          shiftLogId: existingLog.id,
          empId: user.emp_id,
          employeeDisplayName: user.displayName,
          encryptedEmployeeName: user.name,
          branch: targetBranch,
          date: manilaDate,
          scheduledStart: opts.earlyOut.scheduledStart,
          scheduledEnd: opts.earlyOut.scheduledEnd,
          actualTimeIn: existingLog.time_in ?? null,
          actualTimeOut: manilaTime,
          remainingMinutes: opts.earlyOut.remainingMinutes,
          reason: opts.earlyOut.reason
        });
        const aprRes = await repos.approvals.insert(approvalRec);
        if (aprRes.success) {
          showToast(
            'warning',
            `Early Logout Saved — ${formatManilaTime(manilaTime)}`,
            `Routed to Finance & HR (0/2 approvals). Pay follows rendered hours unless 2 approvals grant full-day pay.`
          );
        } else {
          showToast(
            'warning',
            `Early Logout Saved — ${formatManilaTime(manilaTime)}`,
            `Punch saved, but full-pay approval request could not be queued (${aprRes.error ?? 'check Supabase SQL'}).`
          );
        }
        await load();
        return;
      }

      const labelMap: Record<PunchAction, string> = {
        TIME_IN: hrNote.startsWith('Late') ? `Timed In (${hrNote})` : 'Timed In ✓',
        BREAK_START: 'Break Started ✓',
        BREAK_END: 'Break In — Back on Floor ✓',
        TIME_OUT: 'Timed Out ✓'
      };
      showToast(
        action === 'TIME_IN' && hrNote.startsWith('Late') ? 'warning' : 'success',
        labelMap[action],
        `${targetBranch} · ${formatManilaTime(manilaTime)}${opts?.viaQr ? ' · QR + GPS Verified' : needsGps ? ' · GPS Verified' : ' · Instant Break Logged'}`
      );
      await load();
    } catch (err) {
      showToast(
        'error',
        'Punch Error',
        err instanceof Error ? err.message : 'Unable to complete punch. Please try again.'
      );
    } finally {
      setPunchBusy(false);
    }
  };

  const timeInBlockedNoShow = Boolean(liveCutoff && !liveCutoff.allowed);
  const canTimeIn = !todayLog?.time_in && !timeInBlockedNoShow;
  const canBreakStart = Boolean(todayLog?.time_in && !todayLog.time_out && !todayLog.break_start);
  const canBreakEnd = Boolean(todayLog?.time_in && !todayLog.time_out && todayLog.break_start && !todayLog.break_end);
  const canTimeOut = Boolean(todayLog?.time_in && !todayLog.time_out);

  return (
    <div className="space-y-6">
      <TableAccessBanner errors={loadErrors} onRetry={load} />

      {/* Existing Staff Prompt: Upload or Capture Master Reference Photo */}
      {!user.reference_photo && (
        <section className="rounded-3xl border border-caramel/40 bg-amber-50/80 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-caramel">Action Needed · Face Audit &amp; Company ID</p>
            <h2 className="mt-1 font-heading text-base font-bold text-espresso">
              Upload or Capture Your Master Reference Photo
            </h2>
            <p className="mt-0.5 text-xs text-roast/75">
              HR compares your Master Reference Photo side-by-side against Time In and Time Out punches, and uses it on your official Calle Cafe Company ID Card.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setRefCamOpen(true)}
              disabled={uploadingRefPhoto}
              className="btn-caramel text-xs whitespace-nowrap shrink-0"
            >
              <Camera className="h-3.5 w-3.5" /> {uploadingRefPhoto ? 'Saving…' : 'Take Photo'}
            </button>
            <label className="btn-ghost text-xs whitespace-nowrap shrink-0 cursor-pointer">
              <Upload className="h-3.5 w-3.5" /> Upload Image
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleRefFileChange}
                disabled={uploadingRefPhoto}
                className="sr-only"
              />
            </label>
          </div>
        </section>
      )}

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

      {/* Personal Web Timeclock (Single Daily Row + Strict 20m Geofence) */}
      <section className="coffee-card p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="font-heading text-lg font-bold">Personal Web Timeclock</h2>
            <p className="text-sm text-roast/70">
              GPS &amp; selfie required for Time In &amp; Time Out (within{' '}
              <span className="font-semibold text-espresso">{activeLocation?.geofence_radius_m ?? DEFAULT_GEOFENCE_RADIUS_M}m</span> of {activeBranchName}) — breaks save instantly without GPS.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setQrScanOpen(true)}
              disabled={punchBusy}
              className="btn-primary min-h-[44px] px-3.5 text-xs whitespace-nowrap shrink-0 disabled:opacity-45"
            >
              <QrCode className="h-4 w-4 text-caramel" /> Scan Branch QR
            </button>
            {locations.length > 0 && (
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-roast/75 shrink-0">
                <MapPin className="h-4 w-4 text-caramel" />
                <select
                  aria-label="Punch branch"
                  value={activeBranchName}
                  onChange={(e) => setPunchBranch(e.target.value)}
                  className="input-field w-auto min-h-[44px]"
                >
                  {locations.map((l) => (
                    <option key={l.id} value={l.name}>{l.name}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
        </div>

        {verifiedQrBranch && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/75 px-3.5 py-2 text-xs font-semibold text-emerald-800 flex items-center justify-between gap-2">
            <span>Live Branch QR verified for {verifiedQrBranch} (20-min rotating token)</span>
            <button type="button" onClick={() => setVerifiedQrBranch(null)} className="text-emerald-700 hover:underline text-[11px]">
              Clear
            </button>
          </div>
        )}

        {/* Today's Single-Row Live Status */}
        <div className="rounded-2xl border border-stone-200 bg-latte/40 px-4 py-3 text-xs text-roast/80 flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums">
          <span className="font-semibold text-espresso">Today ({today})</span>
          {todayShift && (
            <>
              <span className="text-stone-300" aria-hidden="true">·</span>
              <span>Shift: <strong className="text-espresso">{formatManilaTime(todayShift.start_time)} – {formatManilaTime(todayShift.end_time)}</strong></span>
            </>
          )}
          <span className="text-stone-300" aria-hidden="true">·</span>
          <span>Time In: <strong className="text-espresso">{formatManilaTime(todayLog?.time_in)}</strong></span>
          <span className="text-stone-300" aria-hidden="true">·</span>
          <span>Break: <strong className="text-espresso">
            {todayLog?.break_start
              ? `${formatManilaTime(todayLog.break_start)} – ${todayLog.break_end ? formatManilaTime(todayLog.break_end) : 'Active'}`
              : '—'}
          </strong></span>
          <span className="text-stone-300" aria-hidden="true">·</span>
          <span>Time Out: <strong className="text-espresso">{formatManilaTime(todayLog?.time_out)}</strong></span>
        </div>

        {timeInBlockedNoShow && todayShift && liveCutoff && (
          <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-800">
            Time In locked (No-Show): Your shift started at {formatManilaTime(todayShift.start_time)} (+{liveCutoff.lateMinutes}m elapsed, past the 30-minute cutoff). Contact your Manager or HR.
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <button
            type="button"
            onClick={() => startWebPunch('TIME_IN')}
            disabled={!canTimeIn || punchBusy}
            className="btn-caramel min-h-[44px] disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <Camera className="h-4 w-4" /> Time In
          </button>
          <button
            type="button"
            onClick={() => startWebPunch('BREAK_START')}
            disabled={!canBreakStart || punchBusy}
            className="btn-ghost min-h-[44px] disabled:opacity-45 disabled:cursor-not-allowed"
          >
            Start Break
          </button>
          <button
            type="button"
            onClick={() => startWebPunch('BREAK_END')}
            disabled={!canBreakEnd || punchBusy}
            className="btn-ghost min-h-[44px] disabled:opacity-45 disabled:cursor-not-allowed"
          >
            End Break
          </button>
          <button
            type="button"
            onClick={() => startWebPunch('TIME_OUT')}
            disabled={!canTimeOut || punchBusy}
            className="btn-primary min-h-[44px] disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <Camera className="h-4 w-4" /> Time Out
          </button>
        </div>
      </section>

      {/* My Employee Profile, Statutory IDs & Branded Company ID Card */}
      <section className="coffee-card p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="flex items-center gap-4 min-w-0">
            <div className="h-16 w-16 shrink-0 overflow-hidden rounded-2xl border border-stone-200 bg-latte/70 flex items-center justify-center">
              {refPhotoUrl ? (
                <img
                  src={refPhotoUrl}
                  alt={user.displayName}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className="font-heading text-lg font-black text-roast/60">
                  {user.displayName
                    .split(/\s+/)
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((p) => p[0]?.toUpperCase() ?? '')
                    .join('')}
                </span>
              )}
            </div>
            <div className="min-w-0">
              <h2 className="font-heading text-base font-bold text-espresso truncate">{user.displayName}</h2>
              <p className="text-xs text-roast/70 truncate">
                <span className="font-mono font-semibold text-espresso">{user.emp_id}</span> · {user.role} · {user.branch}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCompanyIdOpen(true)}
                  className="btn-primary text-xs px-3 py-1.5 min-h-[36px] whitespace-nowrap shrink-0"
                >
                  <IdCard className="h-3.5 w-3.5" /> View / Print Company ID
                </button>
                <button
                  type="button"
                  onClick={() => setRefCamOpen(true)}
                  disabled={uploadingRefPhoto}
                  className="btn-ghost text-xs px-3 py-1.5 min-h-[36px] whitespace-nowrap shrink-0"
                >
                  <Camera className="h-3.5 w-3.5" /> {user.reference_photo ? 'Retake Photo' : 'Take Photo'}
                </button>
                <label className="btn-ghost text-xs px-3 py-1.5 min-h-[36px] whitespace-nowrap shrink-0 cursor-pointer">
                  <Upload className="h-3.5 w-3.5" /> Upload
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleRefFileChange}
                    disabled={uploadingRefPhoto}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 lg:min-w-[420px]">
            <div className="rounded-2xl border border-stone-200 bg-latte/35 px-3.5 py-2.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-roast/60">SSS No.</p>
              <p className="mt-0.5 font-mono text-xs font-semibold text-espresso tabular-nums">
                {user.sss_number || 'Pending HR'}
              </p>
            </div>
            <div className="rounded-2xl border border-stone-200 bg-latte/35 px-3.5 py-2.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-roast/60">PhilHealth No.</p>
              <p className="mt-0.5 font-mono text-xs font-semibold text-espresso tabular-nums">
                {user.philhealth_number || 'Pending HR'}
              </p>
            </div>
            <div className="rounded-2xl border border-stone-200 bg-latte/35 px-3.5 py-2.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-roast/60">Pag-IBIG No.</p>
              <p className="mt-0.5 font-mono text-xs font-semibold text-espresso tabular-nums">
                {user.pagibig_number || 'Pending HR'}
              </p>
            </div>
          </div>
        </div>
      </section>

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

        {/* Leave / Schedule Request */}
        <section className="coffee-card p-6">
          <h2 className="font-heading text-lg font-bold mb-1">Request Schedule / Leave{isCorporate ? ' / Flexi-Shift' : ''}</h2>
          <p className="text-xs text-roast/65 mb-4">
            Schedule requests approved by your manager are prioritized first by the Auto-Scheduler.
          </p>
          <form onSubmit={submitLeave} className="space-y-3">
            <div className="grid sm:grid-cols-2 gap-3">
              <select
                aria-label="Request type"
                value={leaveType}
                onChange={(e) => setLeaveType(e.target.value as LeaveRequest['type'])}
                className="input-field"
              >
                <option value="Schedule Request">Schedule Request (Shift / Day Off)</option>
                <option value="Sick">Sick Leave (Med Cert)</option>
                <option value="Vacation">Vacation Leave</option>
                <option value="Unplanned">Unplanned Leave (+1 Strike)</option>
                {isCorporate && <option value="Flexi-Shift">Flexi-Shift (7d advance)</option>}
              </select>
              <input aria-label="Request date" type="date" value={leaveDate} onChange={(e) => setLeaveDate(e.target.value)} className="input-field" required />
            </div>
            {leaveType === 'Schedule Request' && (
              <select
                aria-label="Preferred schedule"
                value={schedulePref}
                onChange={(e) => setSchedulePref(e.target.value as 'Morning' | 'Mid' | 'Closing' | 'Overnight' | 'Rest Day')}
                className="input-field"
              >
                <option value="Morning">Preferred: Morning Shift (Opening)</option>
                <option value="Mid">Preferred: Mid Shift</option>
                <option value="Closing">Preferred: Closing Shift</option>
                <option value="Overnight">Preferred: Graveyard / Overnight Shift (24h)</option>
                <option value="Rest Day">Preferred: Requested Day Off</option>
              </select>
            )}
            <input value={leaveReason} onChange={(e) => setLeaveReason(e.target.value)} placeholder="Brief reason..." className="input-field" required />
            <button type="submit" className="btn-primary w-full">Submit Request</button>
          </form>
          {leaves.length > 0 && (
            <div className="mt-4 space-y-2 border-t border-stone-200 pt-3">
              {leaves.map((l) => (
                <div key={l.id} className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate">
                    <strong className="text-espresso">{l.type}</strong>
                    {l.type === 'Schedule Request' ? ` (${l.duration})` : ''} · {l.start_date}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 font-semibold shrink-0 ${
                      l.status === 'Approved'
                        ? 'bg-emerald-100 text-emerald-700'
                        : l.status === 'Rejected'
                        ? 'bg-red-100 text-red-700'
                        : 'bg-latte text-roast'
                    }`}
                  >
                    {l.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Anonymous Safe Space Portal */}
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
                  <th className="py-2 pr-4">Date</th>
                  <th className="py-2 pr-4">Worked Branch</th>
                  <th className="py-2 pr-4">In</th>
                  <th className="py-2 pr-4">Break</th>
                  <th className="py-2 pr-4">Out</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((l) => (
                  <tr key={l.id} className="border-b border-stone-100 last:border-none">
                    <td className="py-2.5 pr-4 tabular-nums">{l.date}</td>
                    <td className="py-2.5 pr-4">{l.punched_in_branch ?? l.branch}</td>
                    <td className="py-2.5 pr-4 tabular-nums whitespace-nowrap">{formatManilaTime(l.time_in)}</td>
                    <td className="py-2.5 pr-4 tabular-nums whitespace-nowrap">
                      {l.break_start
                        ? `${formatManilaTime(l.break_start)} – ${l.break_end ? formatManilaTime(l.break_end) : 'Active'}`
                        : '—'}
                    </td>
                    <td className="py-2.5 pr-4 tabular-nums whitespace-nowrap">{formatManilaTime(l.time_out)}</td>
                    <td className="py-2.5">
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${l.is_invalidated ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'}`}>
                        {l.hr_note}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <PayslipModal timesheet={selectedSlip} onClose={() => setSelectedSlip(null)} />
      <CompanyIdCardModal staff={companyIdOpen ? user : null} onClose={() => setCompanyIdOpen(false)} />
      <QrScannerModal
        open={qrScanOpen}
        title="Scan Store Kiosk Branch QR"
        subtitle="Point your camera at the live 20-minute rotating QR displayed on the branch Kiosk."
        preferredFacingMode="environment"
        onScan={handleBranchQrScan}
        onClose={() => setQrScanOpen(false)}
      />
      <EarlyLogoutModal
        open={Boolean(earlyOutPrompt)}
        employeeName={user.displayName}
        scheduledEndHHMM={earlyOutPrompt?.scheduledEnd ?? ''}
        formattedRemaining={earlyOutPrompt?.evalRes.formattedRemaining ?? ''}
        onCancel={() => setEarlyOutPrompt(null)}
        onConfirm={handleConfirmEarlyOut}
      />
      <CameraCaptureModal
        open={camOpen}
        title={`Web Timeclock — ${pendingAction?.replace('_', ' ') ?? 'Verification'}`}
        onCapture={handleWebPunch}
        onClose={() => {
          setCamOpen(false);
          setPendingAction(null);
          setPendingBranchOverride(null);
          setPendingQrVerified(false);
          setPendingEarlyOut(null);
        }}
      />
      <CameraCaptureModal
        open={refCamOpen}
        title="Master Reference Photo — Face Audit & Company ID"
        onCapture={handleSaveReferencePhoto}
        onClose={() => setRefCamOpen(false)}
      />
      <PunchStatusToast toast={punchToast} onDismiss={dismissToast} />
    </div>
  );
};
