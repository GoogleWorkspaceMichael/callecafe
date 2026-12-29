import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Bell, CalendarPlus, Camera, CheckCircle2, Clock, FileText, Flame, Gift, IdCard, MapPin, QrCode, Shield, Upload, Wifi } from 'lucide-react';
import Swal from 'sweetalert2';
import { useAuth } from '../../context/AuthContext';
import { ANIMAL_ALIASES, CORPORATE_ROLES, PAYROLL_CONSTANTS } from '../../config/constants';
import { cipherService, geolocationService, photoStorage, repos } from '../../di/container';
import { generateUuid, nowManilaHHMM, todayManilaIso } from '../../core/utils/deviceInfo';
import {
  buildDailyPunchPlan,
  buildEarlyOutFullPayApprovalRecord,
  checkStorePunchGeofence,
  findActiveOrTodayShiftLog,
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
import { verifyBranchStoreWifi } from '../../core/adapters/NetworkVerificationService';
import {
  computeTenurePtoProfile,
  previewLeavePtoImpact
} from '../../domain/hr/TenurePtoEngine';
import { computeThirteenthMonthReport } from '../../domain/payroll/ThirteenthMonthEngine';
import type { LeaveRequest, Location, Memo, Shift, ShiftLog, Staff, Timesheet } from '../../types/database.types';
import { PayslipModal } from '../../components/PayslipModal';
import { CameraCaptureModal } from '../../components/CameraCaptureModal';
import { CompanyIdCardModal } from '../../components/CompanyIdCardModal';
import { EarlyLogoutModal } from '../../components/EarlyLogoutModal';
import { PunchStatusToast, type PunchToastState } from '../../components/PunchStatusToast';
import { QrScannerModal } from '../../components/QrScannerModal';
import { PortalHeroSkeleton } from '../../components/Skeleton';
import { KpiIconBadge } from '../../components/KpiIconBadge';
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
  const [pendingQrPayload, setPendingQrPayload] = useState<string | null>(null);
  const [punchBusy, setPunchBusy] = useState(false);
  const [punchToast, setPunchToast] = useState<PunchToastState | null>(null);
  const [qrScanOpen, setQrScanOpen] = useState(false);
  const [queuedQrAction, setQueuedQrAction] = useState<PunchAction | null>(null);
  const [verifiedQr, setVerifiedQr] = useState<{ branch: string; rawPayload: string } | null>(null);
  const [earlyOutPrompt, setEarlyOutPrompt] = useState<{
    evalRes: EarlyTimeOutEvaluation;
    scheduledStart: string;
    scheduledEnd: string;
    branchOverride: string | null;
    qrPayload: string | null;
  } | null>(null);
  const [pendingEarlyOut, setPendingEarlyOut] = useState<{
    reason: string;
    remainingMinutes: number;
    scheduledStart: string;
    scheduledEnd: string;
  } | null>(null);
  const [loadErrors, setLoadErrors] = useState<string[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [liveStaffProfile, setLiveStaffProfile] = useState<Staff | null>(null);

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
  const [leaveDuration, setLeaveDuration] = useState<'Full' | 'Half'>('Full');
  const [leaveDate, setLeaveDate] = useState(todayManilaIso());
  const [leaveEndDate, setLeaveEndDate] = useState(todayManilaIso());
  const [leaveReason, setLeaveReason] = useState('');
  const [safeCategory, setSafeCategory] = useState('Workload');
  const [safeMessage, setSafeMessage] = useState('');

  const load = async () => {
    if (!user) return;
    try {
      const [locRes, lgRes, sftRes, tsRes, lvRes, mmRes, stRes] = await Promise.allSettled([
        repos.locations.list(),
        repos.shiftLogs.list(),
        repos.shifts.list(),
        repos.timesheets.list(),
        repos.leaves.list(),
        repos.memos.list(),
        repos.staff.list()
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
      if (stRes.status === 'fulfilled') {
        const fresh = stRes.value.find((s) => s.emp_id === user.emp_id) ?? null;
        if (fresh) setLiveStaffProfile(fresh);
      }
      setLoadErrors(errors);
    } finally {
      setInitialLoading(false);
    }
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

  const effectiveStaff = liveStaffProfile ?? user;
  const today = todayManilaIso();
  const currentYear = Number(today.slice(0, 4)) || new Date().getFullYear();

  const tenureProfile = useMemo(
    () => (effectiveStaff ? computeTenurePtoProfile(effectiveStaff, leaves, today) : null),
    [effectiveStaff, leaves, today]
  );

  const personalThirteenth = useMemo(() => {
    if (!effectiveStaff) return null;
    const report = computeThirteenthMonthReport({
      year: currentYear,
      staff: [effectiveStaff],
      timesheets,
      includeUnprocessedPreview: false,
      decryptName: (raw) => cipherService.decryptName(raw),
      referenceDateIso: today
    });
    return report.rows[0] ?? null;
  }, [effectiveStaff, timesheets, currentYear, today]);

  const isScheduleReqDraft = leaveType === 'Schedule Request';
  const effectiveDraftEnd = isScheduleReqDraft ? leaveDate : (leaveEndDate >= leaveDate ? leaveEndDate : leaveDate);
  const draftIsPaid = leaveType === 'Vacation' || leaveType === 'Flexi-Shift' || leaveType === 'Sick';
  const draftPtoImpact = useMemo(
    () =>
      previewLeavePtoImpact(tenureProfile?.currentBalance ?? user?.pto_balance ?? 0, {
        type: leaveType,
        is_paid: draftIsPaid && !isScheduleReqDraft,
        start_date: leaveDate,
        end_date: effectiveDraftEnd,
        duration: isScheduleReqDraft ? schedulePref : leaveDuration
      }),
    [tenureProfile?.currentBalance, user?.pto_balance, leaveType, draftIsPaid, isScheduleReqDraft, leaveDate, effectiveDraftEnd, schedulePref, leaveDuration]
  );

  if (!user) return null;
  if (initialLoading) return <PortalHeroSkeleton />;

  const isCorporate = (CORPORATE_ROLES as readonly string[]).includes(user.role);
  const unreadMemos = memos.filter((m) => m.status === 'Unread').length;

  const todayLog = findActiveOrTodayShiftLog(logs, user.emp_id, today);
  const activeShiftDate = todayLog?.date ?? today;
  const todayShift = shifts.find((s) => s.date === activeShiftDate) ?? null;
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
    const finalEndDate = isScheduleReq ? leaveDate : (leaveEndDate >= leaveDate ? leaveEndDate : leaveDate);
    const finalDuration = isScheduleReq ? schedulePref : leaveDuration;
    const isPaidLeave = !isScheduleReq && (leaveType === 'Vacation' || leaveType === 'Flexi-Shift' || leaveType === 'Sick') && !draftPtoImpact.wouldOverdraft;

    if (!isScheduleReq && draftPtoImpact.wouldOverdraft) {
      const proceedUnpaid = await Swal.fire({
        icon: 'warning',
        title: 'Insufficient PTO Balance',
        text: `This request needs ${draftPtoImpact.deductDays} day(s) but you currently have ${draftPtoImpact.currentBalance} PTO credit(s). Submit as Unpaid Leave instead?`,
        showCancelButton: true,
        confirmButtonText: 'Submit as Unpaid',
        confirmButtonColor: '#1C0F0A'
      });
      if (!proceedUnpaid.isConfirmed) return;
    }

    const res = await repos.leaves.insert({
      id: generateUuid(),
      emp_id: user.emp_id,
      type: leaveType,
      start_date: leaveDate,
      end_date: finalEndDate,
      duration: finalDuration,
      reason: leaveReason || (isScheduleReq ? `Requested ${schedulePref} shift` : 'Submitted via Portal'),
      status: leaveType === 'Sick' ? 'Pending Med Cert' : 'Pending',
      hr_note: null,
      is_paid: isPaidLeave,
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

  const startWebPunch = (
    action: PunchAction,
    branchOverride: string | null = null,
    qrPayloadOverride: string | null = null
  ) => {
    if (punchBusy) return;

    const targetBranch = branchOverride || activeBranchName;
    const needsStoreVerification = punchRequiresGps(action);
    let activeQrPayload = qrPayloadOverride ?? (verifiedQr?.branch === targetBranch ? verifiedQr.rawPayload : null);

    // Personal Portal Time In & Time Out ALWAYS require a fresh live 60-second Store Kiosk QR scan
    if (needsStoreVerification) {
      const qrCheck = activeQrPayload
        ? verifyBranchQrPayload(activeQrPayload, { expectedBranch: targetBranch })
        : null;
      if (!qrCheck?.valid) {
        setVerifiedQr(null);
        setQueuedQrAction(action);
        setQrScanOpen(true);
        showToast(
          'warning',
          'Scan 60-Second Store Kiosk QR',
          `${action === 'TIME_IN' ? 'Time In' : 'Time Out'} requires scanning the live counter QR at ${targetBranch} while connected to Store Wi-Fi.`
        );
        return;
      }
    }

    // Early Shift Logout Check (15+ minutes before scheduled shift end)
    if (action === 'TIME_OUT' && todayShift) {
      const earlyCheck = evaluateEarlyTimeOut(todayShift.start_time, todayShift.end_time, nowManilaHHMM());
      if (earlyCheck.isEarly) {
        setEarlyOutPrompt({
          evalRes: earlyCheck,
          scheduledStart: todayShift.start_time,
          scheduledEnd: todayShift.end_time,
          branchOverride,
          qrPayload: activeQrPayload
        });
        return;
      }
    }

    setPendingEarlyOut(null);
    if (punchRequiresPhoto(action)) {
      setPendingAction(action);
      setPendingBranchOverride(branchOverride);
      setPendingQrPayload(activeQrPayload);
      setCamOpen(true);
      return;
    }
    void executeWebPunch(action, null, { branchOverride, qrPayload: activeQrPayload, earlyOut: null });
  };

  const handleConfirmEarlyOut = (reason: string) => {
    if (!earlyOutPrompt) return;
    const { evalRes, scheduledStart, scheduledEnd, branchOverride, qrPayload } = earlyOutPrompt;
    setEarlyOutPrompt(null);
    setPendingEarlyOut({
      reason,
      remainingMinutes: evalRes.remainingMinutes,
      scheduledStart,
      scheduledEnd
    });
    setPendingAction('TIME_OUT');
    setPendingBranchOverride(branchOverride);
    setPendingQrPayload(qrPayload);
    setCamOpen(true);
  };

  const handleBranchQrScan = (decodedText: string) => {
    setQrScanOpen(false);
    const verified = verifyBranchQrPayload(decodedText);
    if (!verified.valid || !verified.branch) {
      setQueuedQrAction(null);
      showToast('error', 'QR Verification Failed', verified.message);
      return;
    }

    const scannedBranch = verified.branch;
    const desiredAction = queuedQrAction;
    setQueuedQrAction(null);
    setPunchBranch(scannedBranch);
    setVerifiedQr({ branch: scannedBranch, rawPayload: decodedText });

    if (desiredAction === 'TIME_IN' || (!desiredAction && !todayLog?.time_in)) {
      if (timeInBlockedNoShow && todayShift && liveCutoff) {
        showToast(
          'error',
          'Time In Blocked — No-Show (>30m)',
          `Shift started at ${formatManilaTime(todayShift.start_time)} (+${liveCutoff.lateMinutes}m elapsed). Contact your Manager or HR.`
        );
        return;
      }
      showToast('success', `${scannedBranch} 60s QR Verified`, 'Take your verification selfie to complete Time In on Store Wi-Fi.');
      startWebPunch('TIME_IN', scannedBranch, decodedText);
    } else if (desiredAction === 'TIME_OUT' || (!desiredAction && !todayLog?.time_out)) {
      showToast('success', `${scannedBranch} 60s QR Verified`, 'Proceeding to Store Wi-Fi & Time Out verification.');
      startWebPunch('TIME_OUT', scannedBranch, decodedText);
    } else {
      showToast('success', `${scannedBranch} 60s QR Verified`, 'Today’s shift is already completed.');
    }
  };

  const handleWebPunch = async (photo: string) => {
    const action = pendingAction;
    const branchOverride = pendingBranchOverride;
    const qrPayload = pendingQrPayload;
    const earlyOut = pendingEarlyOut;
    setCamOpen(false);
    setPendingAction(null);
    setPendingBranchOverride(null);
    setPendingQrPayload(null);
    setPendingEarlyOut(null);
    if (!action) return;
    // Fire background punch without blocking UI
    void executeWebPunch(action, photo, { branchOverride, qrPayload, earlyOut });
  };

  const executeWebPunch = async (
    action: PunchAction,
    photo: string | null,
    opts?: {
      branchOverride?: string | null;
      qrPayload?: string | null;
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
    const needsStoreChecks = punchRequiresGps(action);
    const actionNameMap: Record<PunchAction, string> = {
      TIME_IN: 'Time In',
      BREAK_START: 'Start Break',
      BREAK_END: 'End Break',
      TIME_OUT: 'Time Out'
    };

    showToast(
      'processing',
      `Processing ${actionNameMap[action]}...`,
      needsStoreChecks
        ? `Verifying 60s Branch QR, ${targetBranch} Store Wi-Fi & GPS in the background.`
        : `Saving ${actionNameMap[action].toLowerCase()} in the background (no QR/Wi-Fi/GPS needed on breaks).`
    );

    try {
      const manilaDate = todayManilaIso();
      const manilaTime = nowManilaHHMM();

      // Re-verify 60-second rotating Branch QR right before committing Time In / Time Out
      if (needsStoreChecks) {
        const qrReCheck = opts?.qrPayload
          ? verifyBranchQrPayload(opts.qrPayload, { expectedBranch: targetBranch })
          : { valid: false, message: 'Scan the live 60-second Store Kiosk QR code before punching.' };
        if (!qrReCheck.valid) {
          setVerifiedQr(null);
          showToast('error', 'Live Store QR Required', qrReCheck.message);
          return;
        }
      }

      // Parallelize Store Wi-Fi IP check + GPS + shiftLogs + shifts lookups for fast response
      const [wifiRes, geoRes, latestLogs, latestShifts] = await Promise.all([
        needsStoreChecks ? verifyBranchStoreWifi(targetBranch, targetLocation) : Promise.resolve(null),
        needsStoreChecks ? geolocationService.getCurrentPositionDetailed() : Promise.resolve(null),
        repos.shiftLogs.list(),
        action === 'TIME_IN' ? repos.shifts.list() : Promise.resolve(shifts)
      ]);

      let gpsLabel: string | null = null;
      if (needsStoreChecks) {
        if (!wifiRes?.allowed) {
          showToast(
            'error',
            'Store Wi-Fi Required',
            wifiRes?.message ?? `Connect to ${targetBranch} Store Wi-Fi to punch from your phone.`
          );
          return;
        }
        if (geoRes) {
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
          gpsLabel = `${fence.gpsLabel ?? 'GPS verified'} · QR · Wi-Fi`;
        }
      }

      const existingLog = findActiveOrTodayShiftLog(latestLogs, user.emp_id, manilaDate);
      const effectivePunchDate = existingLog?.date ?? manilaDate;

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
        manilaDate: effectivePunchDate,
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

      // Consume the 60s QR token after a successful Time In / Time Out so each punch uses a fresh scan
      if (needsStoreChecks) {
        setVerifiedQr(null);
      }

      // If Early Shift Logout was confirmed (15+ min early), submit a 0/2 Finance/HR Full-Pay approval request
      if (action === 'TIME_OUT' && opts?.earlyOut && existingLog) {
        const approvalRec = buildEarlyOutFullPayApprovalRecord({
          shiftLogId: existingLog.id,
          empId: user.emp_id,
          employeeDisplayName: user.displayName,
          encryptedEmployeeName: user.name,
          branch: targetBranch,
          date: effectivePunchDate,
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
        `${targetBranch} · ${formatManilaTime(manilaTime)}${needsStoreChecks ? ' · 60s QR + Store Wi-Fi + GPS Verified' : ' · Instant Break Logged'}`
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
        <div className="coffee-card p-5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-roast/60">PTO Balance</p>
            <p className="mt-1 font-heading text-3xl font-black tabular-nums">
              {tenureProfile ? tenureProfile.currentBalance : user.pto_balance}
              <span className="ml-1 text-xs font-semibold text-roast/60">days</span>
            </p>
            {tenureProfile && (
              <p className="mt-0.5 text-[11px] font-medium text-roast/70 truncate">
                {tenureProfile.tenureLabel} · {tenureProfile.isSilEligible ? tenureProfile.tierLabel : `${tenureProfile.monthsUntilSilUnlock}m to SIL`}
              </p>
            )}
          </div>
          <KpiIconBadge icon={CalendarPlus} tone="emerald" />
        </div>
        <div className="coffee-card p-5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-roast/60">Monthly Strikes</p>
            <p className={`mt-1 font-heading text-3xl font-black tabular-nums ${user.strikes >= 2 ? 'text-red-600' : 'text-espresso'}`}>{user.strikes} / 3</p>
          </div>
          <KpiIconBadge icon={Clock} tone={user.strikes >= 1 ? 'rose' : 'amber'} />
        </div>
        <div className="coffee-card p-5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-roast/60">Hustle Badges</p>
            <p className="mt-1 font-heading text-3xl font-black tabular-nums">{user.hustle_badges}</p>
          </div>
          <KpiIconBadge icon={Flame} tone="orange" />
        </div>
        <div className="coffee-card p-5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-roast/60">Unread Memos</p>
            <p className="mt-1 font-heading text-3xl font-black tabular-nums">{unreadMemos}</p>
          </div>
          <KpiIconBadge icon={Bell} tone="caramel" />
        </div>
      </div>

      {/* Personal Web Timeclock (Single Daily Row + Strict 20m Geofence) */}
      <section className="coffee-card p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="font-heading text-lg font-bold">Personal Web Timeclock</h2>
            <p className="text-sm text-roast/70 flex flex-wrap items-center gap-x-1.5">
              <span>
                Live 60-sec Store Kiosk QR,{' '}
                <span className="inline-flex items-center gap-0.5 font-semibold text-espresso">
                  <Wifi className="h-3.5 w-3.5 text-caramel" /> Store Wi-Fi
                </span>
                , GPS ({activeLocation?.geofence_radius_m ?? DEFAULT_GEOFENCE_RADIUS_M}m) &amp; selfie required for Time In &amp; Time Out — breaks save instantly.
              </span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setQueuedQrAction(null);
                setQrScanOpen(true);
              }}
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
                  onChange={(e) => {
                    setPunchBranch(e.target.value);
                    setVerifiedQr(null);
                  }}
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

        {verifiedQr && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/75 px-3.5 py-2 text-xs font-semibold text-emerald-800 flex items-center justify-between gap-2">
            <span>Live 60-sec Branch QR verified for {verifiedQr.branch}</span>
            <button type="button" onClick={() => setVerifiedQr(null)} className="text-emerald-700 hover:underline text-[11px]">
              Clear
            </button>
          </div>
        )}

        {/* Today's Single-Row Live Status */}
        <div className="rounded-2xl border border-stone-200 bg-latte/40 px-4 py-3 text-xs text-roast/80 flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums">
          <span className="font-semibold text-espresso">
            {todayLog && todayLog.date !== today ? `Overnight Shift (${todayLog.date})` : `Today (${today})`}
          </span>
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

      {/* Personal Benefits: Tenure PTO & YTD 13th Month Pay (DOLE PD 851) */}
      {(tenureProfile || personalThirteenth) && (
        <section className="grid gap-4 lg:grid-cols-2">
          {tenureProfile && (
            <div className="coffee-card p-5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-caramel">
                    DOLE Tenure &amp; Service Incentive Leave
                  </p>
                  <h2 className="mt-0.5 font-heading text-base font-bold text-espresso">
                    Tenure PTO Credits
                  </h2>
                </div>
                <span
                  className={`text-xs font-bold whitespace-nowrap shrink-0 ${
                    tenureProfile.isSilEligible ? 'text-emerald-700' : 'text-amber-800'
                  }`}
                >
                  {tenureProfile.isSilEligible ? 'SIL Eligible' : 'Accruing (< 1 yr)'}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2.5 text-xs">
                <div className="rounded-xl border border-stone-200 bg-latte/35 p-3">
                  <p className="text-[10px] font-semibold uppercase text-roast/60">Remaining</p>
                  <p className="mt-0.5 font-heading text-lg font-black text-espresso tabular-nums">
                    {tenureProfile.currentBalance}d
                  </p>
                </div>
                <div className="rounded-xl border border-stone-200 bg-latte/35 p-3">
                  <p className="text-[10px] font-semibold uppercase text-roast/60">Annual Tier</p>
                  <p className="mt-0.5 font-heading text-lg font-black text-espresso tabular-nums">
                    {tenureProfile.annualEntitlementDays}d
                  </p>
                </div>
                <div className="rounded-xl border border-stone-200 bg-latte/35 p-3">
                  <p className="text-[10px] font-semibold uppercase text-roast/60">Used YTD</p>
                  <p className="mt-0.5 font-heading text-lg font-black text-espresso tabular-nums">
                    {tenureProfile.usedPaidLeaveDaysYtd}d
                  </p>
                </div>
              </div>

              <p className="text-xs text-roast/75 tabular-nums">
                Service: <strong className="text-espresso">{tenureProfile.tenureLabel}</strong>
                {tenureProfile.hireDate ? ` (Hired ${tenureProfile.hireDate})` : ''}
                {tenureProfile.isSilEligible && tenureProfile.nextAnniversaryDate
                  ? ` · Next anniversary: ${tenureProfile.nextAnniversaryDate}`
                  : tenureProfile.silUnlockDate
                  ? ` · Unlocks 5 DOLE SIL days on ${tenureProfile.silUnlockDate}`
                  : ''}
              </p>
            </div>
          )}

          {personalThirteenth && (
            <div className="coffee-card p-5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-caramel flex items-center gap-1">
                    <Gift className="h-3.5 w-3.5" /> Philippine DOLE PD 851
                  </p>
                  <h2 className="mt-0.5 font-heading text-base font-bold text-espresso">
                    {currentYear} YTD 13th Month Pay
                  </h2>
                </div>
                <span
                  className={`text-xs font-bold whitespace-nowrap shrink-0 ${
                    personalThirteenth.isEligible ? 'text-emerald-700' : 'text-amber-800'
                  }`}
                >
                  {personalThirteenth.isEligible ? 'Eligible' : 'Accruing'}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2.5 text-xs">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/55 p-3">
                  <p className="text-[10px] font-semibold uppercase text-emerald-800">Accrued (÷ 12)</p>
                  <p className="mt-0.5 font-heading text-lg font-black text-emerald-800 tabular-nums">
                    ₱{personalThirteenth.accruedThirteenthMonth.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </p>
                </div>
                <div className="rounded-xl border border-stone-200 bg-latte/35 p-3">
                  <p className="text-[10px] font-semibold uppercase text-roast/60">Basic YTD</p>
                  <p className="mt-0.5 font-heading text-base font-bold text-espresso tabular-nums">
                    ₱{personalThirteenth.totalBasicPayYtd.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </p>
                </div>
                <div className="rounded-xl border border-stone-200 bg-latte/35 p-3">
                  <p className="text-[10px] font-semibold uppercase text-roast/60">Excluded</p>
                  <p className="mt-0.5 font-heading text-base font-bold text-roast tabular-nums">
                    ₱{personalThirteenth.excludedEarningsYtd.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </p>
                </div>
              </div>

              <p className="text-xs text-roast/75">
                {personalThirteenth.eligibilityReason}. Based strictly on finalized basic pay earned in {currentYear} (OT, ND, holiday premiums &amp; per diem excluded).
              </p>
            </div>
          )}
        </section>
      )}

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
                <option value="Vacation">Vacation Leave (Paid PTO)</option>
                <option value="Unplanned">Unplanned Leave (+1 Strike)</option>
                {isCorporate && <option value="Flexi-Shift">Flexi-Shift (7d advance)</option>}
              </select>
              <input
                aria-label="Start date"
                type="date"
                value={leaveDate}
                onChange={(e) => {
                  setLeaveDate(e.target.value);
                  if (leaveEndDate < e.target.value) setLeaveEndDate(e.target.value);
                }}
                className="input-field tabular-nums"
                required
              />
            </div>

            {leaveType === 'Schedule Request' ? (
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
            ) : (
              <div className="grid sm:grid-cols-2 gap-3">
                <label className="text-xs font-semibold text-roast/70">
                  End Date
                  <input
                    aria-label="End date"
                    type="date"
                    min={leaveDate}
                    value={leaveEndDate}
                    onChange={(e) => setLeaveEndDate(e.target.value)}
                    className="input-field mt-1 tabular-nums"
                    required
                  />
                </label>
                <label className="text-xs font-semibold text-roast/70">
                  Duration
                  <select
                    aria-label="Leave duration"
                    value={leaveDuration}
                    onChange={(e) => setLeaveDuration(e.target.value as 'Full' | 'Half')}
                    className="input-field mt-1"
                  >
                    <option value="Full">Full Day (1.0 credit/day)</option>
                    <option value="Half">Half Day (0.5 credit/day)</option>
                  </select>
                </label>
              </div>
            )}

            {/* Live PTO Deduction & Overdraft Preview */}
            {!isScheduleReqDraft && draftPtoImpact.deductDays > 0 && (
              <div
                className={`rounded-xl border px-3.5 py-2.5 text-xs tabular-nums ${
                  draftPtoImpact.wouldOverdraft
                    ? 'border-red-200 bg-red-50/80 text-red-800'
                    : 'border-stone-200 bg-latte/40 text-roast'
                }`}
              >
                {draftPtoImpact.wouldOverdraft ? (
                  <span>
                    <strong>Overdraft warning:</strong> Needs {draftPtoImpact.deductDays}d, available {draftPtoImpact.currentBalance}d (short by {draftPtoImpact.shortfallDays}d — will prompt to submit unpaid).
                  </span>
                ) : (
                  <span>
                    <strong>PTO deduction on approval:</strong> -{draftPtoImpact.deductDays}d (Balance {draftPtoImpact.currentBalance}d → <strong>{draftPtoImpact.projectedBalance}d</strong>)
                  </span>
                )}
              </div>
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
        subtitle="Point your camera at the live 60-second rotating QR displayed on the branch Kiosk."
        preferredFacingMode="environment"
        onScan={handleBranchQrScan}
        onClose={() => {
          setQrScanOpen(false);
          setQueuedQrAction(null);
        }}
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
          setPendingQrPayload(null);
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
