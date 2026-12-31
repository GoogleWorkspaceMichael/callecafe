import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Bell, CalendarPlus, Camera, CheckCircle2, Clock, Flame, MapPin, QrCode, Shield, Upload, Wifi, X } from 'lucide-react';
import Swal from 'sweetalert2';
import { useAuth } from '../../context/AuthContext';
import { ANIMAL_ALIASES, CORPORATE_ROLES, PAYROLL_CONSTANTS } from '../../config/constants';
import { cipherService, geolocationService, repos } from '../../di/container';
import { generateUuid, nowManilaHHMM, todayManilaIso } from '../../core/utils/deviceInfo';
import {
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
import {
  buildDailyPunchPlan,
  buildEarlyOutFullPayApprovalRecord,
  checkStorePunchGeofence,
  findActiveOrTodayShiftLog,
  punchRequiresGps,
  punchRequiresPhoto,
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
import { evaluateStatutoryCompliance } from '../../domain/hr/EmployeeIdentityEngine';
import type { LeaveRequest, Location, Memo, Shift, ShiftLog, Staff, Timesheet } from '../../types/database.types';
import { CameraCaptureModal } from '../../components/CameraCaptureModal';
import { EarlyLogoutModal } from '../../components/EarlyLogoutModal';
import { PayslipModal } from '../../components/PayslipModal';
import { PunchStatusToast, type PunchToastState } from '../../components/PunchStatusToast';
import { QrScannerModal, type QrScanOutcome } from '../../components/QrScannerModal';
import { SquarePhotoCropperModal } from '../../components/SquarePhotoCropperModal';
import { PortalHeroSkeleton } from '../../components/Skeleton';
import { KpiIconBadge } from '../../components/KpiIconBadge';
import { TableAccessBanner, extractLoadErrorMessage } from '../../components/TableAccessBanner';
import { formatManilaTime } from '../../core/utils/timeFormat';
import { excludeInvalidatedTimesheets } from '../../domain/attendance/ShiftLogHelper';
import {
  groupPaidTimesheetsIntoCutoffPayslips,
  type CutoffPayslipSummary
} from '../../domain/payroll/CutoffPayslipHelper';
import {
  getPayslipPeriodKey,
  isPayslipReceiptMemo,
  type PayslipNoticeRecord
} from '../../domain/payroll/PayslipNoticeEngine';
import { listPayslipNotices, respondToPayslipNotice } from '../../core/adapters/PayslipNoticeService';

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

export interface StaffPortalViewProps {
  /** Incrementing signal from App shell (e.g. Every-Login Reminder CTA) to open the Government IDs modal. */
  openGovIdsSignal?: number;
}

export const StaffPortalView: React.FC<StaffPortalViewProps> = ({ openGovIdsSignal = 0 }) => {
  const { user, updateReferencePhoto, updateStatutoryIds } = useAuth();
  const [locations, setLocations] = useState<Location[]>([]);
  const [punchBranch, setPunchBranch] = useState('');
  const [logs, setLogs] = useState<ShiftLog[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [memos, setMemos] = useState<Memo[]>([]);
  const [payslipNotices, setPayslipNotices] = useState<PayslipNoticeRecord[]>([]);
  const [ownTimesheets, setOwnTimesheets] = useState<Timesheet[]>([]);
  const [selectedPortalSlip, setSelectedPortalSlip] = useState<CutoffPayslipSummary | null>(null);
  const [busyNoticeId, setBusyNoticeId] = useState<string | null>(null);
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

  // Reference photo (with 1x1 cropper) & Statutory IDs self-service modal (for punch hold wall)
  const [refCamOpen, setRefCamOpen] = useState(false);
  const [rawRefCropSource, setRawRefCropSource] = useState<string | null>(null);
  const [uploadingRefPhoto, setUploadingRefPhoto] = useState(false);
  const [govModalOpen, setGovModalOpen] = useState(false);
  const [sssDraft, setSssDraft] = useState('');
  const [philDraft, setPhilDraft] = useState('');
  const [pagDraft, setPagDraft] = useState('');
  const [tinDraft, setTinDraft] = useState('');
  const [savingGovIds, setSavingGovIds] = useState(false);
  const [govError, setGovError] = useState<string | null>(null);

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
      const [locRes, lgRes, sftRes, lvRes, mmRes, stRes, tsRes, pnRes] = await Promise.allSettled([
        repos.locations.list(),
        repos.shiftLogs.list(),
        repos.shifts.list(),
        repos.leaves.list(),
        repos.memos.list(),
        repos.staff.list(),
        repos.timesheets.list(),
        listPayslipNotices({ scope: 'self', empId: user.emp_id })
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

      if (lvRes.status === 'fulfilled') setLeaves(lvRes.value.filter((l) => l.emp_id === user.emp_id));
      else errors.push(extractLoadErrorMessage('leaves', lvRes.reason));
      if (mmRes.status === 'fulfilled') setMemos(mmRes.value.filter((m) => m.emp_id === user.emp_id));
      else errors.push(extractLoadErrorMessage('memos', mmRes.reason));
      if (stRes.status === 'fulfilled') {
        const fresh = stRes.value.find((s) => s.emp_id === user.emp_id) ?? null;
        if (fresh) setLiveStaffProfile(fresh);
      }
      if (tsRes.status === 'fulfilled') {
        setOwnTimesheets(tsRes.value.filter((t) => t.emp_id === user.emp_id));
      }
      if (pnRes.status === 'fulfilled') {
        setPayslipNotices(pnRes.value);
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

  const handleSaveReferencePhoto = async (photoDataUrl: string) => {
    setRawRefCropSource(null);
    setUploadingRefPhoto(true);
    try {
      await updateReferencePhoto(photoDataUrl);
      await load();
      await Swal.fire({
        icon: 'success',
        title: '1×1 Company ID Photo Saved',
        text: 'Your 1×1 portrait is now active for HR punch verification and your Calle Cafe Company ID Card.',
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
    try {
      const compressed = await compressImageFileToJpeg(file);
      setRawRefCropSource(compressed);
    } catch (err) {
      await Swal.fire({
        icon: 'error',
        title: 'Upload Failed',
        text: err instanceof Error ? err.message : 'Unable to process image file.',
        confirmButtonColor: '#1C0F0A'
      });
    }
  };

  const openGovIdsModal = useCallback(() => {
    const source = liveStaffProfile ?? user;
    setSssDraft(source?.sss_number ?? '');
    setPhilDraft(source?.philhealth_number ?? '');
    setPagDraft(source?.pagibig_number ?? '');
    setTinDraft(source?.tin_number ?? '');
    setGovError(null);
    setGovModalOpen(true);
  }, [liveStaffProfile, user]);

  useEffect(() => {
    if (openGovIdsSignal > 0 && !initialLoading) {
      openGovIdsModal();
    }
  }, [openGovIdsSignal, initialLoading, openGovIdsModal]);

  const handleSaveOwnGovIds = async (e: React.FormEvent) => {
    e.preventDefault();
    setGovError(null);
    const cleanSss = sanitizeGovId(sssDraft);
    const cleanPhil = sanitizeGovId(philDraft);
    const cleanPag = sanitizeGovId(pagDraft);
    const cleanTin = sanitizeGovId(tinDraft);
    if (!cleanSss && !cleanPhil && !cleanPag && !cleanTin) {
      setGovError('Please enter at least one valid statutory ID number to save.');
      return;
    }
    if (cleanSss && !isValidSssNumber(cleanSss)) {
      setGovError('SSS No. must be a valid 10-digit number (XX-XXXXXXX-X).');
      return;
    }
    if (cleanPhil && !isValidPhilHealthNumber(cleanPhil)) {
      setGovError('PhilHealth No. must be a valid 12-digit number (XX-XXXXXXXXX-X).');
      return;
    }
    if (cleanPag && !isValidPagIbigNumber(cleanPag)) {
      setGovError('Pag-IBIG / HDMF No. must be a valid 12-digit number (XXXX-XXXX-XXXX).');
      return;
    }
    if (cleanTin && !isValidTinNumber(cleanTin)) {
      setGovError('TIN must be a valid 9- or 12-digit BIR number (XXX-XXX-XXX or XXX-XXX-XXX-XXX).');
      return;
    }
    setSavingGovIds(true);
    try {
      const res = await updateStatutoryIds({
        sss_number: cleanSss,
        philhealth_number: cleanPhil,
        pagibig_number: cleanPag,
        tin_number: cleanTin
      });
      if (!res.ok) {
        setGovError(res.message ?? 'Could not save Government IDs.');
        return;
      }
      setGovModalOpen(false);
      await load();
      const validSavedCount =
        (isValidSssNumber(cleanSss) ? 1 : 0) +
        (isValidPhilHealthNumber(cleanPhil) ? 1 : 0) +
        (isValidPagIbigNumber(cleanPag) ? 1 : 0) +
        (isValidTinNumber(cleanTin) ? 1 : 0);
      const allFourDone = validSavedCount === 4;
      const unlocked = validSavedCount >= 2;
      await Swal.fire({
        icon: 'success',
        title: allFourDone
          ? 'All Government IDs Complete'
          : unlocked
          ? 'Time-Clock Active (2+ IDs Verified)'
          : 'Government IDs Saved',
        text: allFourDone
          ? 'All 4 valid statutory numbers (SSS, PhilHealth, Pag-IBIG, TIN) are recorded. Your time-clock and Company ID are fully active.'
          : unlocked
          ? `${validSavedCount} valid government IDs recorded. Time-clock punching is active — we will remind you on login to submit any remaining ID(s).`
          : 'Saved your progress. Submit at least 2 valid government IDs (SSS, PhilHealth, Pag-IBIG, or TIN) to keep punching unlocked past 30 days.',
        confirmButtonColor: '#1C0F0A'
      });
    } finally {
      setSavingGovIds(false);
    }
  };

  const effectiveStaff = liveStaffProfile ?? user;
  const today = todayManilaIso();

  const statutoryCompliance = useMemo(
    () => (effectiveStaff ? evaluateStatutoryCompliance(effectiveStaff, today) : null),
    [effectiveStaff, today]
  );

  const tenureProfile = useMemo(
    () => (effectiveStaff ? computeTenurePtoProfile(effectiveStaff, leaves, today) : null),
    [effectiveStaff, leaves, today]
  );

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

  const portalCutoffSlips = useMemo(() => {
    if (!user) return [] as CutoffPayslipSummary[];
    const { eligible } = excludeInvalidatedTimesheets(ownTimesheets, logs);
    return groupPaidTimesheetsIntoCutoffPayslips(eligible, {
      empId: user.emp_id,
      resolveName: (raw) => cipherService.decryptName(raw) || user.displayName
    });
  }, [ownTimesheets, logs, user]);

  const portalSlipByPeriodKey = useMemo(() => {
    const map = new Map<string, CutoffPayslipSummary>();
    for (const slip of portalCutoffSlips) {
      const key = getPayslipPeriodKey(slip);
      if (!map.has(key)) map.set(key, slip);
    }
    return map;
  }, [portalCutoffSlips]);

  if (!user) return null;
  if (initialLoading) return <PortalHeroSkeleton />;

  const isCorporate = (CORPORATE_ROLES as readonly string[]).includes(user.role);
  const generalMemos = memos.filter((m) => !isPayslipReceiptMemo(m));
  const openPayslipNotices = payslipNotices.filter((n) => n.responseState !== 'ACKNOWLEDGED');
  const unreadMemos =
    generalMemos.filter((m) => m.status === 'Unread').length + openPayslipNotices.length;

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

  const handleConfirmPayslipReceipt = async (notice: PayslipNoticeRecord) => {
    setBusyNoticeId(notice.memoId);
    try {
      const res = await respondToPayslipNotice({
        memoId: notice.memoId,
        empId: user.emp_id,
        action: 'ACKNOWLEDGE'
      });
      if (!res.ok) {
        await Swal.fire({
          icon: 'error',
          title: 'Could Not Confirm Receipt',
          text: res.error ?? 'Please try again.',
          confirmButtonColor: '#1C0F0A'
        });
        return;
      }
      await load();
      await Swal.fire({
        icon: 'success',
        title: 'Payslip Receipt Confirmed',
        text: `Recorded your confirmation for ${notice.periodLabel}.`,
        timer: 2200,
        showConfirmButton: false
      });
    } finally {
      setBusyNoticeId(null);
    }
  };

  const handleReportPayslipIssue = async (notice: PayslipNoticeRecord) => {
    const prompt = await Swal.fire({
      title: 'Report Payslip Issue / Not Received',
      text: `Let Finance and HR know why you have not received or need a review of your ${notice.periodLabel} payslip.`,
      input: 'textarea',
      inputPlaceholder: 'e.g., Bank transfer has not arrived yet, or overtime hours look missing.',
      inputAttributes: { maxlength: '500' },
      showCancelButton: true,
      confirmButtonText: 'Submit Report to Finance & HR',
      confirmButtonColor: '#1C0F0A',
      inputValidator: (val) => {
        if (!val || !val.trim()) return 'Please provide a brief description of the issue.';
        return null;
      }
    });
    if (!prompt.isConfirmed || !prompt.value) return;

    setBusyNoticeId(notice.memoId);
    try {
      const res = await respondToPayslipNotice({
        memoId: notice.memoId,
        empId: user.emp_id,
        action: 'REPORT_ISSUE',
        issueNote: String(prompt.value).trim()
      });
      if (!res.ok) {
        await Swal.fire({
          icon: 'error',
          title: 'Could Not Submit Report',
          text: res.error ?? 'Please try again.',
          confirmButtonColor: '#1C0F0A'
        });
        return;
      }
      await load();
      await Swal.fire({
        icon: 'info',
        title: 'Flagged for Finance & HR',
        text: 'Your payslip remains marked as Issue Reported until Finance or HR resolves it and you confirm receipt.',
        confirmButtonColor: '#1C0F0A'
      });
    } finally {
      setBusyNoticeId(null);
    }
  };

  const startWebPunch = (
    action: PunchAction,
    branchOverride: string | null = null,
    qrPayloadOverride: string | null = null,
    skipLocalHoldCheck = false
  ) => {
    if (punchBusy) return;

    const targetBranch = branchOverride || activeBranchName;
    const needsStoreVerification = punchRequiresGps(action);
    const activeQrPayload = qrPayloadOverride ?? (verifiedQr?.branch === targetBranch ? verifiedQr.rawPayload : null);

    // Personal Portal Time In & Time Out ALWAYS scan the live 60-second Store Kiosk QR FIRST,
    // then immediately verify Statutory Compliance before selfie / Store Wi-Fi / GPS.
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
          `${action === 'TIME_IN' ? 'Time In' : 'Time Out'} requires scanning the live counter QR at ${targetBranch}.`
        );
        return;
      }
    }

    // After QR is verified (or for Break punches), enforce Statutory Hold BEFORE selfie / Store Wi-Fi / GPS
    if (!skipLocalHoldCheck && statutoryCompliance?.isOverdueHold) {
      setVerifiedQr(null);
      showToast(
        'error',
        'Time-Clock Suspended (Statutory Hold)',
        statutoryCompliance.blockMessage ??
          'Submit at least 2 valid government IDs (SSS, PhilHealth, Pag-IBIG, or TIN) to unlock punching.'
      );
      openGovIdsModal();
      return;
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

  const handleBranchQrScan = async (decodedText: string): Promise<QrScanOutcome> => {
    // 1. Validate 60-second Store Branch QR FIRST (invalid/expired QR keeps camera continuously open)
    const verified = verifyBranchQrPayload(decodedText);
    if (!verified.valid || !verified.branch) {
      showToast('error', 'QR Verification Failed', verified.message);
      return {
        ok: false,
        title: 'Branch QR Invalid or Expired',
        message: verified.message,
        keepOpen: true
      };
    }

    // 2. IMMEDIATELY verify fresh Statutory Compliance BEFORE selfie, Store Wi-Fi, or GPS
    const manilaDate = todayManilaIso();
    let freshProfile: Staff | null = liveStaffProfile ?? user;
    try {
      const freshList = await repos.staff.list();
      const foundSelf = freshList.find((s) => s.emp_id === user.emp_id);
      if (foundSelf) {
        freshProfile = foundSelf;
        setLiveStaffProfile(foundSelf);
      }
    } catch {
      // Fall back to current profile if offline
    }

    if (freshProfile) {
      const freshCompliance = evaluateStatutoryCompliance(freshProfile, manilaDate);
      if (freshCompliance.isOverdueHold) {
        setQrScanOpen(false);
        setQueuedQrAction(null);
        setVerifiedQr(null);
        showToast(
          'error',
          'Time-Clock Suspended (Statutory Hold)',
          freshCompliance.blockMessage ??
            'Submit at least 2 valid government IDs (SSS, PhilHealth, Pag-IBIG, or TIN) in the Staff Portal before punching.'
        );
        openGovIdsModal();
        return { ok: false, keepOpen: false };
      }
    }

    // 3. Government details verified (3/3 complete, 2-ID exception, or verified new hire <=30d) -> push into punch flow
    setQrScanOpen(false);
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
        return { ok: true, keepOpen: false };
      }
      showToast('success', `${scannedBranch} 60s QR Verified`, 'Government IDs verified. Take your selfie to complete Time In on Store Wi-Fi.');
      startWebPunch('TIME_IN', scannedBranch, decodedText, true);
    } else if (desiredAction === 'TIME_OUT' || (!desiredAction && !todayLog?.time_out)) {
      showToast('success', `${scannedBranch} 60s QR Verified`, 'Government IDs verified. Proceeding to Store Wi-Fi & Time Out verification.');
      startWebPunch('TIME_OUT', scannedBranch, decodedText, true);
    } else {
      showToast('success', `${scannedBranch} 60s QR Verified`, 'Today’s shift is already completed.');
    }
    return { ok: true, keepOpen: false };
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
        ? `Verifying Statutory IDs, 60s Branch QR, ${targetBranch} Store Wi-Fi & GPS...`
        : `Saving ${actionNameMap[action].toLowerCase()} in the background (no QR/Wi-Fi/GPS needed on breaks).`
    );

    try {
      const manilaDate = todayManilaIso();
      const manilaTime = nowManilaHHMM();

      // Re-verify fresh statutory compliance right before committing punch (closes any stale-state or QR bypass)
      let freshSelf: Staff | null = liveStaffProfile ?? user;
      try {
        const freshStaffList = await repos.staff.list();
        const foundSelf = freshStaffList.find((s) => s.emp_id === user.emp_id);
        if (foundSelf) {
          freshSelf = foundSelf;
          setLiveStaffProfile(foundSelf);
        }
      } catch {
        // Use cached profile if list fails
      }
      if (freshSelf) {
        const commitCompliance = evaluateStatutoryCompliance(freshSelf, manilaDate);
        if (commitCompliance.isOverdueHold) {
          setVerifiedQr(null);
          showToast(
            'error',
            'Time-Clock Suspended (Statutory Hold)',
            commitCompliance.blockMessage ?? 'Complete your valid SSS, PhilHealth, and Pag-IBIG numbers to unlock punching.'
          );
          openGovIdsModal();
          return;
        }
      }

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

  const isStatutoryHoldBlocked = Boolean(statutoryCompliance?.isOverdueHold);
  const timeInBlockedNoShow = Boolean(liveCutoff && !liveCutoff.allowed);
  // Time In & Time Out stay clickable so staff scan Branch QR first, then hit the Statutory Hold wall before Wi-Fi/GPS
  const canTimeIn = !todayLog?.time_in && !timeInBlockedNoShow;
  const canBreakStart = Boolean(!isStatutoryHoldBlocked && todayLog?.time_in && !todayLog.time_out && !todayLog.break_start);
  const canBreakEnd = Boolean(!isStatutoryHoldBlocked && todayLog?.time_in && !todayLog.time_out && todayLog.break_start && !todayLog.break_end);
  const canTimeOut = Boolean(todayLog?.time_in && !todayLog.time_out);

  return (
    <div className="space-y-6">
      <TableAccessBanner errors={loadErrors} onRetry={load} />

      {/* Statutory Compliance Banner: Hold (<2 IDs tenured/undated), 2-ID Exception Reminder, or Verified New-Hire Grace */}
      {statutoryCompliance && !statutoryCompliance.isAllFourComplete && (
        <section
          className={`rounded-3xl border p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
            statutoryCompliance.isOverdueHold
              ? 'border-red-300 bg-red-50/90 text-red-950'
              : 'border-amber-300 bg-amber-50/85 text-amber-950'
          }`}
        >
          <div className="flex items-start gap-3">
            <AlertTriangle
              className={`h-5 w-5 shrink-0 mt-0.5 ${
                statutoryCompliance.isOverdueHold ? 'text-red-600' : 'text-caramel'
              }`}
            />
            <div>
              <p
                className={`text-xs font-bold uppercase tracking-wider tabular-nums ${
                  statutoryCompliance.isOverdueHold ? 'text-red-700' : 'text-caramel'
                }`}
              >
                {statutoryCompliance.isOverdueHold
                  ? 'Account On Statutory Hold · Time-Clock Paused'
                  : statutoryCompliance.needsLoginReminder
                  ? `${statutoryCompliance.validCount}/4 Government IDs Verified · Punching Active`
                  : `First-Time Hire Grace Period · ${statutoryCompliance.daysRemaining} Day${statutoryCompliance.daysRemaining === 1 ? '' : 's'} Left`}
              </p>
              <h2 className="mt-0.5 font-heading text-base font-bold text-espresso">
                {statutoryCompliance.isOverdueHold
                  ? statutoryCompliance.missingHireDate
                    ? `Missing ${statutoryCompliance.coreMissingIds.join(', ')} (No Verified Hire Date)`
                    : `Missing ${statutoryCompliance.coreMissingIds.join(', ')} (Past 30-Day Hire Window)`
                  : `Complete Your Remaining ${statutoryCompliance.missingIds.join(', ')} Number${statutoryCompliance.missingIds.length === 1 ? '' : 's'}`}
              </h2>
              <p className="mt-0.5 text-xs opacity-85">
                {statutoryCompliance.isOverdueHold
                  ? 'Submit at least 2 valid Philippine government IDs (SSS, PhilHealth, Pag-IBIG, or TIN) to unlock Store Kiosk and Branch QR punching. TIN alone never blocks punching.'
                  : statutoryCompliance.needsLoginReminder
                  ? 'You meet the 2-ID minimum so time-clock punching is active. Please submit your remaining government ID(s) when issued to complete your HR profile.'
                  : `Submit at least 2 valid government IDs by ${statutoryCompliance.deadlineDate ?? 'the 30-day mark'} to avoid automatic time-clock suspension (TIN does not block punching).`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={openGovIdsModal}
            className={`${
              statutoryCompliance.isOverdueHold ? 'bg-red-700 hover:bg-red-800 text-white' : 'btn-caramel'
            } inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-2xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0`}
          >
            Complete Government IDs
          </button>
        </section>
      )}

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

      {/* Payslip Receipt Notice Banner (Pending or Issue Reported) */}
      {openPayslipNotices.length > 0 && (
        <section className="bg-white border border-[#E2D9CE] rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFE8DF] pb-3">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-caramel">
                Action Required · Payslip Acknowledgement
              </p>
              <h2 className="mt-0.5 font-heading text-base sm:text-lg font-bold text-espresso">
                Confirm Receipt of Your Payslip ({openPayslipNotices.length})
              </h2>
            </div>
            <p className="text-xs text-roast/70">
              Unacknowledged notices stay flagged as Not Yet Received in Finance &amp; HR.
            </p>
          </div>

          <div className="space-y-3">
            {openPayslipNotices.map((notice) => {
              const matchingSlip = portalSlipByPeriodKey.get(notice.periodKey) ?? null;
              const isIssue = notice.responseState === 'ISSUE_REPORTED';
              const isBusy = busyNoticeId === notice.memoId;
              return (
                <div
                  key={notice.memoId}
                  className={`rounded-2xl border p-4 space-y-3 ${
                    isIssue
                      ? 'border-rose-200 bg-rose-50/40'
                      : 'border-amber-200/90 bg-[#FAF8F5]'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-espresso">
                        {notice.periodLabel}
                        {notice.netPay > 0 && (
                          <span className="ml-2 font-mono text-caramel tabular-nums">
                            ₱{notice.netPay.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        )}
                      </p>
                      <p className="mt-1 text-xs text-roast/80 leading-relaxed">{notice.memoText}</p>
                      {notice.resolutionNote && (
                        <p className="mt-1.5 text-xs font-medium text-emerald-800">
                          Finance / HR Update ({notice.resolvedByName || 'Payroll'}): {notice.resolutionNote}
                        </p>
                      )}
                      {isIssue && notice.issueNote && (
                        <p className="mt-1.5 text-xs font-medium text-rose-800">
                          Your reported issue: “{notice.issueNote}” — Pending Finance/HR review.
                        </p>
                      )}
                      <p className="mt-1.5 text-[11px] text-roast/60 tabular-nums">
                        Sent by {notice.issuedByName} ({notice.issuedByRole})
                        {notice.reminderCount > 0 ? ` · Reminder #${notice.reminderCount}` : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {matchingSlip && (
                        <button
                          type="button"
                          onClick={() => setSelectedPortalSlip(matchingSlip)}
                          className="btn-ghost min-h-[40px] px-3.5 text-xs whitespace-nowrap shrink-0"
                        >
                          View Payslip
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleConfirmPayslipReceipt(notice)}
                        className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {isBusy ? 'Saving…' : 'Confirm Received'}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleReportPayslipIssue(notice)}
                        className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 rounded-xl border border-rose-200 bg-white hover:bg-rose-50 text-rose-700 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                      >
                        <AlertTriangle className="h-3.5 w-3.5" />
                        {isIssue ? 'Update Issue' : 'Report Issue'}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* KPI Strip */}
      <div className="grid gap-3 sm:gap-4 min-[360px]:grid-cols-2 xl:grid-cols-4">
        <div className="coffee-card p-3.5 sm:p-5 flex items-center justify-between gap-2.5 sm:gap-3">
          <div className="min-w-0">
            <p className="text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-roast/60 truncate">PTO Balance</p>
            <p className="mt-1 font-heading text-2xl sm:text-3xl font-black tabular-nums">
              {tenureProfile ? tenureProfile.currentBalance : user.pto_balance}
              <span className="ml-1 text-xs font-semibold text-roast/60">days</span>
            </p>
            {tenureProfile && (
              <p className="mt-0.5 text-[11px] font-medium text-roast/70 truncate">
                {tenureProfile.tenureLabel} · {tenureProfile.isSilEligible ? tenureProfile.tierLabel : `${tenureProfile.monthsUntilSilUnlock}m to SIL`}
              </p>
            )}
          </div>
          <KpiIconBadge icon={CalendarPlus} tone="emerald" motion="pop" />
        </div>
        <div className="coffee-card p-3.5 sm:p-5 flex items-center justify-between gap-2.5 sm:gap-3">
          <div className="min-w-0">
            <p className="text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-roast/60 truncate">Monthly Strikes</p>
            <p className={`mt-1 font-heading text-2xl sm:text-3xl font-black tabular-nums ${user.strikes >= 2 ? 'text-red-600' : 'text-espresso'}`}>{user.strikes} / 3</p>
          </div>
          <KpiIconBadge
            icon={Clock}
            tone={user.strikes >= 1 ? 'rose' : 'amber'}
            attention={user.strikes >= 2}
            motion={user.strikes >= 2 ? 'wiggle' : 'tilt'}
          />
        </div>
        <div className="coffee-card p-3.5 sm:p-5 flex items-center justify-between gap-2.5 sm:gap-3">
          <div className="min-w-0">
            <p className="text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-roast/60 truncate">Hustle Badges</p>
            <p className="mt-1 font-heading text-2xl sm:text-3xl font-black tabular-nums">{user.hustle_badges}</p>
          </div>
          <KpiIconBadge icon={Flame} tone="orange" motion="lift" />
        </div>
        <div className="coffee-card p-3.5 sm:p-5 flex items-center justify-between gap-2.5 sm:gap-3">
          <div className="min-w-0">
            <p className="text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-roast/60 truncate">Unread Memos</p>
            <p className="mt-1 font-heading text-2xl sm:text-3xl font-black tabular-nums">{unreadMemos}</p>
          </div>
          <KpiIconBadge
            icon={Bell}
            tone="caramel"
            attention={unreadMemos > 0}
            motion="wiggle"
          />
        </div>
      </div>

      {/* Personal Web Timeclock (Single Daily Row + Strict 20m Geofence) */}
      <section className="coffee-card p-4 sm:p-6 space-y-4">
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
          <div className="flex flex-wrap items-center gap-2 shrink-0 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => {
                setQueuedQrAction(null);
                setQrScanOpen(true);
              }}
              disabled={punchBusy}
              className="btn-primary flex-1 sm:flex-none min-h-[44px] px-3.5 text-xs whitespace-nowrap shrink-0 disabled:opacity-45"
            >
              <QrCode className="h-4 w-4 text-caramel" /> Scan Branch QR
            </button>
            {locations.length > 0 && (
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-roast/75 flex-1 sm:flex-none min-w-0">
                <MapPin className="h-4 w-4 text-caramel shrink-0" />
                <select
                  aria-label="Punch branch"
                  value={activeBranchName}
                  onChange={(e) => {
                    setPunchBranch(e.target.value);
                    setVerifiedQr(null);
                  }}
                  className="input-field w-full sm:w-auto min-h-[44px]"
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

      {/* Tenure PTO Credits (Payslips & 13th Month Pay now live in My Profile) */}
      {tenureProfile && (
        <section className="coffee-card p-5 space-y-3">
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

          <div className="grid grid-cols-1 min-[360px]:grid-cols-3 gap-2 sm:gap-2.5 text-xs">
            <div className="rounded-xl border border-stone-200 bg-latte/35 p-2.5 sm:p-3">
              <p className="text-[10px] font-semibold uppercase text-roast/60">Remaining</p>
              <p className="mt-0.5 font-heading text-lg font-black text-espresso tabular-nums">
                {tenureProfile.currentBalance}d
              </p>
            </div>
            <div className="rounded-xl border border-stone-200 bg-latte/35 p-2.5 sm:p-3">
              <p className="text-[10px] font-semibold uppercase text-roast/60">Annual Tier</p>
              <p className="mt-0.5 font-heading text-lg font-black text-espresso tabular-nums">
                {tenureProfile.annualEntitlementDays}d
              </p>
            </div>
            <div className="rounded-xl border border-stone-200 bg-latte/35 p-2.5 sm:p-3">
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
        </section>
      )}

      <div className="grid gap-4 sm:gap-6 md:grid-cols-2">
        {/* My Inbox Memos */}
        <section className="coffee-card p-4 sm:p-6">
          <h2 className="font-heading text-lg font-bold mb-4 flex items-center gap-2"><Bell className="h-5 w-5 text-caramel" /> My Inbox (HR Memos)</h2>
          {generalMemos.length === 0 ? (
            <p className="text-sm text-roast/60">All caught up — no memos issued.</p>
          ) : (
            <div className="space-y-3">
              {generalMemos.map((m) => (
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
        title="Capture 1×1 Company ID Photo"
        onCapture={(d) => {
          setRefCamOpen(false);
          setRawRefCropSource(d);
        }}
        onClose={() => setRefCamOpen(false)}
      />
      <SquarePhotoCropperModal
        open={Boolean(rawRefCropSource)}
        sourceDataUrl={rawRefCropSource}
        title="Frame Your 1×1 Company ID Photo"
        onCancel={() => setRawRefCropSource(null)}
        onConfirm={handleSaveReferencePhoto}
      />

      {/* Self-Service Government Statutory IDs Modal */}
      {govModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingGovIds) setGovModalOpen(false);
          }}
        >
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl border border-stone-200">
            <div className="flex items-start justify-between gap-3 mb-4">
              <div>
                <h3 className="font-heading text-lg font-bold text-espresso">Complete Government Statutory IDs</h3>
                <p className="text-xs text-roast/70 mt-0.5">
                  Save at least 2 valid IDs (SSS, PhilHealth, Pag-IBIG, or TIN) to clear any Statutory Hold immediately. TIN is optional for punching while waiting on BIR.
                </p>
              </div>
              <button
                type="button"
                disabled={savingGovIds}
                onClick={() => setGovModalOpen(false)}
                aria-label="Close Government IDs modal"
                className="rounded-xl p-1.5 text-roast/60 hover:bg-stone-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveOwnGovIds} className="space-y-3">
              {govError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                  {govError}
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-roast/75 mb-1">SSS Number (10 digits)</label>
                <input
                  value={sssDraft}
                  onChange={(e) => setSssDraft(formatSssInput(e.target.value))}
                  placeholder="34-1234567-8"
                  className="input-field font-mono text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-roast/75 mb-1">PhilHealth Number (12 digits)</label>
                <input
                  value={philDraft}
                  onChange={(e) => setPhilDraft(formatPhilHealthInput(e.target.value))}
                  placeholder="12-123456789-0"
                  className="input-field font-mono text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-roast/75 mb-1">Pag-IBIG (HDMF) MID Number (12 digits)</label>
                <input
                  value={pagDraft}
                  onChange={(e) => setPagDraft(formatPagIbigInput(e.target.value))}
                  placeholder="1234-5678-9012"
                  className="input-field font-mono text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-roast/75 mb-1">
                  BIR TIN (9 or 12 digits · Optional for punching)
                </label>
                <input
                  value={tinDraft}
                  onChange={(e) => setTinDraft(formatTinInput(e.target.value))}
                  placeholder="123-456-789-000"
                  className="input-field font-mono text-sm tabular-nums"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button type="button" onClick={() => setGovModalOpen(false)} className="btn-ghost text-xs">
                  Cancel
                </button>
                <button type="submit" disabled={savingGovIds} className="btn-caramel text-xs">
                  {savingGovIds ? 'Saving…' : 'Save Government IDs'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <PayslipModal cutoffSlip={selectedPortalSlip} onClose={() => setSelectedPortalSlip(null)} />
      <PunchStatusToast toast={punchToast} onDismiss={dismissToast} />
    </div>
  );
};
