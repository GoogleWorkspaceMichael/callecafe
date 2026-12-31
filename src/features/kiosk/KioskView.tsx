import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Camera, Copy, Download, Lock, MapPin, Maximize2, QrCode, RefreshCw, ShieldCheck, UserCheck, Wifi, X } from 'lucide-react';
import Swal from 'sweetalert2';
import { useAuth } from '../../context/AuthContext';
import { cipherService, geolocationService, repos } from '../../di/container';
import { nowManilaHHMM, todayManilaIso } from '../../core/utils/deviceInfo';
import { syncBranchStoreWifiIp } from '../../core/adapters/NetworkVerificationService';
import {
  buildDailyPunchPlan,
  buildEarlyOutFullPayApprovalRecord,
  checkStorePunchGeofence,
  findActiveOrTodayShiftLog,
  formatKioskHrNote,
  punchRequiresGps,
  punchRequiresPhoto,
  type PunchAction
} from '../../domain/attendance/ShiftLogHelper';
import {
  buildKioskPriorityBoard,
  evaluateEarlyTimeOut,
  evaluateTimeInCutoff,
  prevIsoDate,
  type EarlyTimeOutEvaluation,
  type KioskPriorityStatusKey
} from '../../domain/attendance/DailyFloorStatusHelper';
import {
  BRANCH_QR_ROTATION_SECONDS,
  BRANCH_QR_WINDOW_MS,
  buildBranchQrPayload,
  formatQrCountdown,
  getBranchQrSecondsRemaining,
  getBranchQrWindowIndex,
  verifyEmployeeQrPayload
} from '../../domain/attendance/QrAttendanceHelper';
import { DEFAULT_GEOFENCE_RADIUS_M } from '../../domain/attendance/GeofenceHelper';
import { evaluateStatutoryCompliance } from '../../domain/hr/EmployeeIdentityEngine';
import type { LeaveRequest, Location, Shift, ShiftLog, Staff } from '../../types/database.types';
import { CameraCaptureModal } from '../../components/CameraCaptureModal';
import { EarlyLogoutModal } from '../../components/EarlyLogoutModal';
import { KioskExitModal } from '../../components/KioskExitModal';
import {
  KioskManagerOverrideModal,
  canAuthorizeKioskOverride,
  type ManagerOverrideSelection
} from '../../components/KioskManagerOverrideModal';
import { PunchStatusToast, type PunchToastState } from '../../components/PunchStatusToast';
import { QrCodeImage } from '../../components/QrCodeImage';
import { QrScannerModal, type QrScanOutcome, type QrScannerStatusBanner } from '../../components/QrScannerModal';
import { TableAccessBanner, extractLoadErrorMessage } from '../../components/TableAccessBanner';
import { formatManilaTime } from '../../core/utils/timeFormat';
import { CalleCafeLogo } from '../../components/CalleCafeLogo';

type KioskBoardFilter = 'ALL' | KioskPriorityStatusKey;

interface VerifiedKioskSubject {
  staff: Staff;
  displayName: string;
  method: 'EMPLOYEE_QR' | 'MANAGER_OVERRIDE';
  overrideByName?: string;
  overrideByRole?: string;
}

const KIOSK_FILTER_TABS: ReadonlyArray<{ key: KioskBoardFilter; label: string }> = [
  { key: 'ALL', label: 'All' },
  { key: 'ON_DUTY', label: 'On Duty' },
  { key: 'ON_BREAK', label: 'On Break' },
  { key: 'NO_LOGIN_YET', label: 'No Login Yet' },
  { key: 'LATE', label: 'Late' },
  { key: 'NO_SHOW', label: 'No-Show' },
  { key: 'TIMED_OUT', label: 'Out' },
  { key: 'REST_DAY', label: 'Rest Day' }
];

function kioskStatusAccent(status: KioskPriorityStatusKey): string {
  switch (status) {
    case 'ON_DUTY':
      return 'text-emerald-300';
    case 'ON_BREAK':
    case 'LATE':
      return 'text-amber-300';
    case 'NO_LOGIN_YET':
      return 'text-caramel';
    case 'NO_SHOW':
      return 'text-red-300';
    case 'TIMED_OUT':
      return 'text-sky-300';
    case 'REST_DAY':
      return 'text-latte/60';
  }
}

export const KioskView: React.FC<{ onExit: () => void }> = ({ onExit }) => {
  const { user: sessionUser } = useAuth();
  const [locations, setLocations] = useState<Location[]>([]);
  const [branch, setBranch] = useState('Calle Taft');
  const [verifiedSubject, setVerifiedSubject] = useState<VerifiedKioskSubject | null>(null);
  const [clock, setClock] = useState(() => new Date());
  const [camOpen, setCamOpen] = useState(false);
  const [empQrScanOpen, setEmpQrScanOpen] = useState(false);
  const [continuousQrMode, setContinuousQrMode] = useState(false);
  const [lastQrBanner, setLastQrBanner] = useState<QrScannerStatusBanner | null>(null);
  const [branchQrExpanded, setBranchQrExpanded] = useState(false);
  const [managerOverrideOpen, setManagerOverrideOpen] = useState(false);
  const [exitLockOpen, setExitLockOpen] = useState(false);
  const [wifiSyncBusy, setWifiSyncBusy] = useState(false);
  const [branchQrDataUrl, setBranchQrDataUrl] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<PunchAction | null>(null);
  const [pendingSubject, setPendingSubject] = useState<VerifiedKioskSubject | null>(null);
  const [punchBusy, setPunchBusy] = useState(false);
  const [punchToast, setPunchToast] = useState<PunchToastState | null>(null);
  const [earlyOutPrompt, setEarlyOutPrompt] = useState<{
    subject: VerifiedKioskSubject;
    evalRes: EarlyTimeOutEvaluation;
    scheduledStart: string;
    scheduledEnd: string;
  } | null>(null);
  const [pendingEarlyOut, setPendingEarlyOut] = useState<{
    reason: string;
    remainingMinutes: number;
    scheduledStart: string;
    scheduledEnd: string;
  } | null>(null);
  const [allStaff, setAllStaff] = useState<Staff[]>([]);
  const [allShifts, setAllShifts] = useState<Shift[]>([]);
  const [allLogs, setAllLogs] = useState<ShiftLog[]>([]);
  const [allLeaves, setAllLeaves] = useState<LeaveRequest[]>([]);
  const [boardFilter, setBoardFilter] = useState<KioskBoardFilter>('ALL');
  const [otp, setOtp] = useState('');
  const [loadErrors, setLoadErrors] = useState<string[]>([]);

  const showToast = useCallback((status: PunchToastState['status'], title: string, detail?: string) => {
    setPunchToast({ id: Date.now() + Math.random(), status, title, detail });
  }, []);
  const dismissToast = useCallback(() => setPunchToast(null), []);

  const load = useCallback(async () => {
    const [locsRes, logsRes, staffRes, shiftsRes, leavesRes] = await Promise.allSettled([
      repos.locations.list(),
      repos.shiftLogs.list(),
      repos.staff.list(),
      repos.shifts.list(),
      repos.leaves.list()
    ]);
    const errors: string[] = [];
    if (locsRes.status === 'fulfilled') {
      setLocations(locsRes.value);
      setBranch((prev) => {
        if (locsRes.value.length > 0 && !locsRes.value.some((l) => l.name === prev)) {
          return locsRes.value[0].name;
        }
        return prev;
      });
    } else {
      errors.push(extractLoadErrorMessage('locations', locsRes.reason));
    }

    if (logsRes.status === 'fulfilled') {
      setAllLogs(logsRes.value);
    } else {
      errors.push(extractLoadErrorMessage('shift_logs', logsRes.reason));
    }

    if (staffRes.status === 'fulfilled') setAllStaff(staffRes.value);
    if (shiftsRes.status === 'fulfilled') setAllShifts(shiftsRes.value);
    if (leavesRes.status === 'fulfilled') setAllLeaves(leavesRes.value);

    setLoadErrors(errors);
  }, []);

  useEffect(() => {
    void load();
    const secTimer = window.setInterval(() => setClock(new Date()), 1000);
    const refreshTimer = window.setInterval(() => { void load(); }, 30_000);

    const handleResume = () => {
      if (document.visibilityState === 'visible') {
        setClock(new Date());
        void load();
      }
    };
    const handleOnline = () => {
      void load();
    };
    document.addEventListener('visibilitychange', handleResume);
    window.addEventListener('online', handleOnline);

    return () => {
      window.clearInterval(secTimer);
      window.clearInterval(refreshTimer);
      document.removeEventListener('visibilitychange', handleResume);
      window.removeEventListener('online', handleOnline);
    };
  }, [load]);

  // 24/7 Screen Wake Lock so store tablets stay awake across overnight shifts
  useEffect(() => {
    let sentinel: { release: () => Promise<void> } | null = null;
    const requestWakeLock = async () => {
      try {
        const nav = navigator as Navigator & {
          wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
        };
        if (nav.wakeLock && document.visibilityState === 'visible') {
          sentinel = await nav.wakeLock.request('screen');
        }
      } catch {
        // Ignore on browsers/iframes where wakeLock is unavailable
      }
    };
    void requestWakeLock();
    const onVisible = () => {
      if (document.visibilityState === 'visible') void requestWakeLock();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      void sentinel?.release().catch(() => undefined);
    };
  }, []);

  // Pre-warm device GPS silently when Store Kiosk opens so the very first punch never cold-timeouts indoors
  useEffect(() => {
    return geolocationService.startWarmUp();
  }, []);

  const selectedLocation = locations.find((l) => l.name === branch) ?? null;

  // 60-Second Rotating Branch QR (auto-updates every minute with 15s edge grace; defeats remote QR texting)
  const nowMs = clock.getTime();
  const qrWindowIndex = getBranchQrWindowIndex(nowMs);
  const qrSecondsRemaining = getBranchQrSecondsRemaining(nowMs);
  const branchQrPayload = useMemo(
    () => buildBranchQrPayload(branch, qrWindowIndex * BRANCH_QR_WINDOW_MS),
    [branch, qrWindowIndex]
  );

  // 24/7 Prioritized Kiosk Floor Board: On Duty first, On Break, No Login Yet (1h before shift), Late, No-Show, Out, Rest Day (zero VL/SL)
  const todayIso = todayManilaIso();
  const currentHHMM = nowManilaHHMM();

  const kioskBoardRows = useMemo(() => {
    return buildKioskPriorityBoard({
      date: todayIso,
      nowHHMM: currentHHMM,
      todayIso,
      staff: allStaff,
      shifts: allShifts,
      shiftLogs: allLogs,
      leaves: allLeaves,
      branchFilter: branch
    });
  }, [todayIso, currentHHMM, allStaff, allShifts, allLogs, allLeaves, branch]);

  const kioskCounts = useMemo(() => {
    const counts: Record<KioskBoardFilter, number> = {
      ALL: kioskBoardRows.length,
      ON_DUTY: 0,
      ON_BREAK: 0,
      NO_LOGIN_YET: 0,
      LATE: 0,
      NO_SHOW: 0,
      TIMED_OUT: 0,
      REST_DAY: 0
    };
    for (const r of kioskBoardRows) {
      counts[r.kiosk_status]++;
    }
    return counts;
  }, [kioskBoardRows]);

  const visibleBoardRows = useMemo(() => {
    if (boardFilter === 'ALL') return kioskBoardRows;
    return kioskBoardRows.filter((r) => r.kiosk_status === boardFilter);
  }, [kioskBoardRows, boardFilter]);

  // Verified employee's live shift & log status (supports open overnight shifts across midnight on 24/7 branches)
  const subjectActiveLog = useMemo(() => {
    if (!verifiedSubject) return null;
    return findActiveOrTodayShiftLog(allLogs, verifiedSubject.staff.emp_id, todayIso);
  }, [verifiedSubject, allLogs, todayIso]);

  const subjectActiveShift = useMemo(() => {
    if (!verifiedSubject) return null;
    const targetDate = subjectActiveLog?.date ?? todayIso;
    const direct = allShifts.find(
      (s) => s.emp_id === verifiedSubject.staff.emp_id && s.date === targetDate && !s.is_standby
    );
    if (direct) return direct;
    if (targetDate !== todayIso) {
      return (
        allShifts.find(
          (s) => s.emp_id === verifiedSubject.staff.emp_id && s.date === prevIsoDate(todayIso) && !s.is_standby
        ) ?? null
      );
    }
    return null;
  }, [verifiedSubject, subjectActiveLog?.date, allShifts, todayIso]);

  const subjectCutoff = useMemo(() => {
    if (!subjectActiveShift || subjectActiveLog?.time_in) return null;
    return evaluateTimeInCutoff(subjectActiveShift.start_time, currentHHMM);
  }, [subjectActiveShift, subjectActiveLog?.time_in, currentHHMM]);

  const subjectCompliance = useMemo(() => {
    if (!verifiedSubject) return null;
    return evaluateStatutoryCompliance(verifiedSubject.staff, todayIso);
  }, [verifiedSubject, todayIso]);

  const subjectStatutoryHold = Boolean(subjectCompliance?.isOverdueHold);
  const subjectNoShowBlocked = Boolean(subjectCutoff && !subjectCutoff.allowed);
  const canTimeIn = Boolean(verifiedSubject) && !subjectActiveLog?.time_in && !subjectNoShowBlocked && !subjectStatutoryHold;
  const canBreakStart = Boolean(
    verifiedSubject && !subjectStatutoryHold && subjectActiveLog?.time_in && !subjectActiveLog.time_out && !subjectActiveLog.break_start
  );
  const canBreakEnd = Boolean(
    verifiedSubject &&
      !subjectStatutoryHold &&
      subjectActiveLog?.time_in &&
      !subjectActiveLog.time_out &&
      subjectActiveLog.break_start &&
      !subjectActiveLog.break_end
  );
  const canTimeOut = Boolean(verifiedSubject && !subjectStatutoryHold && subjectActiveLog?.time_in && !subjectActiveLog.time_out);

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

  const handleSyncStoreWifi = async () => {
    if (!canAuthorizeKioskOverride(sessionUser?.role)) {
      showToast('error', 'Manager Session Required', 'Only Manager, OIC, Supervisor, HR, Finance, or Admin can sync Store Wi-Fi IP.');
      return;
    }
    setWifiSyncBusy(true);
    try {
      const existingCount = selectedLocation?.allowed_wifi_ips?.length ?? 0;
      const mode: 'replace' | 'add' = existingCount > 0 ? 'add' : 'replace';
      const res = await syncBranchStoreWifiIp(branch, mode);
      if (!res.ok) {
        showToast('error', 'Wi-Fi Sync Failed', res.error ?? 'Could not register this Store Wi-Fi IP.');
        return;
      }
      showToast(
        'success',
        `Store Wi-Fi Synced — ${branch}`,
        `Registered IP ${res.clientIp ?? 'verified'} (${res.allowed_wifi_ips?.length ?? 1} active router IP${(res.allowed_wifi_ips?.length ?? 1) === 1 ? '' : 's'}).`
      );
      await load();
    } finally {
      setWifiSyncBusy(false);
    }
  };

  const copyBranchQrCode = async () => {
    try {
      await navigator.clipboard.writeText(branchQrPayload);
      showToast('success', 'Branch QR Code Copied', `Valid for ${qrSecondsRemaining}s. Paste in Personal Portal → Scan Branch QR to test ${branch}.`);
    } catch {
      showToast('warning', 'Copy Unavailable', branchQrPayload);
    }
  };

  const downloadBranchQrImage = () => {
    if (!branchQrDataUrl) return;
    const link = document.createElement('a');
    link.href = branchQrDataUrl;
    link.download = `CalleCafe_BranchQR_${branch.replace(/\s+/g, '_')}.png`;
    link.click();
    showToast('success', 'Branch QR Saved', `Valid for ${qrSecondsRemaining}s. Upload in Personal Portal → Scan Branch QR to test.`);
  };

  const findStaffByExactEmpId = (empId: string, pool: Staff[]): Staff | undefined => {
    const normalized = empId.trim().toUpperCase();
    if (!normalized) return undefined;
    return pool.find((s) => s.emp_id.toUpperCase() === normalized);
  };

  const handleEmployeeQrScan = async (decodedText: string): Promise<QrScanOutcome> => {
    const verified = verifyEmployeeQrPayload(decodedText);
    if (!verified.valid || !verified.empId) {
      showToast('error', 'Employee QR Invalid', verified.message);
      return {
        ok: false,
        title: 'Employee QR Invalid',
        message: verified.message,
        keepOpen: true
      };
    }

    let matched = findStaffByExactEmpId(verified.empId, allStaff);
    try {
      const freshStaff = await repos.staff.list();
      setAllStaff(freshStaff);
      matched = findStaffByExactEmpId(verified.empId, freshStaff) ?? matched;
    } catch {
      // Fall back to cached staff list if offline
    }

    if (!matched) {
      const msg = `No staff record matches Company ID ${verified.empId}.`;
      showToast('error', 'Employee Not Found', msg);
      return {
        ok: false,
        title: 'Employee Not Found',
        message: msg,
        keepOpen: true
      };
    }

    const displayName = cipherService.decryptName(matched.name);
    const compliance = evaluateStatutoryCompliance(matched, todayIso);
    if (compliance.isOverdueHold) {
      const holdMsg =
        compliance.blockMessage ??
        'Complete missing SSS, PhilHealth, and Pag-IBIG IDs in Staff Portal to resume punching.';
      showToast('error', `Punch Suspended (Statutory Hold) — ${displayName}`, holdMsg);
      return {
        ok: false,
        title: `Statutory Hold — ${displayName}`,
        message: holdMsg,
        keepOpen: true
      };
    }

    setEmpQrScanOpen(false);
    setLastQrBanner(null);
    setVerifiedSubject({
      staff: matched,
      displayName,
      method: 'EMPLOYEE_QR'
    });
    showToast('success', `ID Verified — ${displayName}`, 'Tap Time In, On Break, Break In, or Time Out below.');
    return { ok: true, keepOpen: false };
  };

  const handleManagerOverrideSelect = (selection: ManagerOverrideSelection) => {
    setManagerOverrideOpen(false);
    const compliance = evaluateStatutoryCompliance(selection.staff, todayIso);
    setVerifiedSubject({
      staff: selection.staff,
      displayName: selection.displayName,
      method: 'MANAGER_OVERRIDE',
      overrideByName: selection.overrideByName,
      overrideByRole: selection.overrideByRole
    });
    if (compliance.isOverdueHold) {
      showToast(
        'error',
        `Punch Suspended (Statutory Hold) — ${selection.displayName}`,
        compliance.blockMessage ?? 'Complete missing Government IDs in Staff Portal or HR Hub first.'
      );
      return;
    }
    showToast(
      'warning',
      `Manager Override — ${selection.displayName}`,
      `Authorized by ${selection.overrideByName}. Select a punch action below.`
    );
  };

  const startPunch = (action: PunchAction) => {
    if (punchBusy) return;
    if (!verifiedSubject) {
      showToast('warning', 'Scan Company ID QR First', 'Scan your Company ID QR badge or use Manager Override Lookup.');
      return;
    }
    const compliance = evaluateStatutoryCompliance(verifiedSubject.staff, todayIso);
    if (compliance.isOverdueHold) {
      showToast(
        'error',
        `Statutory Hold — Punch Blocked`,
        compliance.blockMessage ?? 'Missing Government IDs past 30-day grace period. Complete them in Staff Portal first.'
      );
      return;
    }

    // Check Early Shift Logout (15+ minutes early) before taking Time Out photo
    if (action === 'TIME_OUT' && subjectActiveShift) {
      const earlyCheck = evaluateEarlyTimeOut(subjectActiveShift.start_time, subjectActiveShift.end_time, nowManilaHHMM());
      if (earlyCheck.isEarly) {
        setEarlyOutPrompt({
          subject: verifiedSubject,
          evalRes: earlyCheck,
          scheduledStart: subjectActiveShift.start_time,
          scheduledEnd: subjectActiveShift.end_time
        });
        return;
      }
    }

    setPendingEarlyOut(null);
    if (punchRequiresPhoto(action)) {
      setPendingAction(action);
      setPendingSubject(verifiedSubject);
      setCamOpen(true);
      return;
    }
    void executeKioskPunch(action, null, verifiedSubject, null);
  };

  const handleConfirmEarlyOut = (reason: string) => {
    if (!earlyOutPrompt) return;
    const { subject, evalRes, scheduledStart, scheduledEnd } = earlyOutPrompt;
    setEarlyOutPrompt(null);
    setPendingEarlyOut({
      reason,
      remainingMinutes: evalRes.remainingMinutes,
      scheduledStart,
      scheduledEnd
    });
    setPendingAction('TIME_OUT');
    setPendingSubject(subject);
    setCamOpen(true);
  };

  const completePunch = (photo: string) => {
    const action = pendingAction;
    const targetSubject = pendingSubject ?? verifiedSubject;
    const earlyOut = pendingEarlyOut;
    setCamOpen(false);
    setPendingAction(null);
    setPendingSubject(null);
    setPendingEarlyOut(null);
    if (!action || !targetSubject) return;
    void executeKioskPunch(action, photo, targetSubject, earlyOut);
  };

  const executeKioskPunch = async (
    action: PunchAction,
    photo: string | null,
    subject: VerifiedKioskSubject,
    earlyOut: {
      reason: string;
      remainingMinutes: number;
      scheduledStart: string;
      scheduledEnd: string;
    } | null
  ) => {
    setPunchBusy(true);
    const needsGps = punchRequiresGps(action);
    const { staff, displayName } = subject;
    const actionLabels: Record<PunchAction, string> = {
      TIME_IN: 'Time In',
      BREAK_START: 'On Break',
      BREAK_END: 'Break In',
      TIME_OUT: 'Time Out'
    };

    showToast(
      'processing',
      `Processing ${actionLabels[action]} — ${displayName}`,
      needsGps
        ? `Verifying ${branch} GPS & saving in the background...`
        : 'Saving break instantly (no GPS needed on breaks)...'
    );

    const reopenContinuousQr = (banner: QrScannerStatusBanner) => {
      if (continuousQrMode || subject.method === 'EMPLOYEE_QR') {
        setVerifiedSubject(null);
        setLastQrBanner(banner);
        setEmpQrScanOpen(true);
      }
    };

    try {
      const [geoRes, logs, freshShifts, freshStaffList] = await Promise.all([
        needsGps ? geolocationService.getCurrentPositionDetailed() : Promise.resolve(null),
        repos.shiftLogs.list(),
        action === 'TIME_IN' ? repos.shifts.list() : Promise.resolve(allShifts),
        repos.staff.list().catch(() => allStaff)
      ]);

      const today = todayManilaIso();
      const nowTime = nowManilaHHMM();

      // Re-verify fresh statutory compliance right before committing punch
      const latestStaffRecord = findStaffByExactEmpId(staff.emp_id, freshStaffList) ?? staff;
      const freshCompliance = evaluateStatutoryCompliance(latestStaffRecord, today);
      if (freshCompliance.isOverdueHold) {
        const msg =
          freshCompliance.blockMessage ??
          'Missing or invalid SSS, PhilHealth, or Pag-IBIG IDs past the 30-day deadline.';
        showToast('error', `Statutory Hold — ${displayName}`, msg);
        reopenContinuousQr({ tone: 'error', title: `Statutory Hold — ${displayName}`, detail: msg });
        return;
      }

      let gpsLabel: string | null = null;
      if (needsGps && geoRes) {
        const fence = checkStorePunchGeofence({
          branchName: branch,
          location: selectedLocation,
          coords: geoRes.coords,
          geoError: geoRes.error
        });
        if (!fence.allowed) {
          const title = fence.title ?? 'Outside Store Area';
          showToast('error', title, fence.errorMessage);
          reopenContinuousQr({ tone: 'error', title, detail: fence.errorMessage });
          return;
        }
        const methodTag = subject.method === 'MANAGER_OVERRIDE' ? 'Mgr Override' : 'ID QR';
        gpsLabel = `${fence.gpsLabel ?? 'GPS verified'} · ${methodTag}`;
      }

      const existingLog = findActiveOrTodayShiftLog(logs, staff.emp_id, today);

      let baseHrNote = 'Valid';

      // Enforce 15-min late grace period and 30-min No-Show hard login lockout
      if (action === 'TIME_IN' && !existingLog?.time_in) {
        const todayShift = freshShifts.find(
          (s) => s.emp_id === staff.emp_id && s.date === today && !s.is_standby
        );
        if (todayShift) {
          const cutoff = evaluateTimeInCutoff(todayShift.start_time, nowTime);
          if (!cutoff.allowed) {
            const detail = `Scheduled ${formatManilaTime(todayShift.start_time)} (+${cutoff.lateMinutes}m). Past 30-min No-Show cutoff.`;
            showToast('error', `Time In Blocked — ${displayName}`, detail);
            setVerifiedSubject(null);
            await load();
            reopenContinuousQr({ tone: 'error', title: `Time In Blocked — ${displayName}`, detail });
            return;
          }
          baseHrNote = cutoff.hrNote;
        }
      }

      const hrNote = formatKioskHrNote(
        baseHrNote,
        subject.method === 'MANAGER_OVERRIDE' ? subject.overrideByName : null
      );

      const plan = buildDailyPunchPlan({
        action,
        existingLog,
        empId: staff.emp_id,
        employeeName: staff.name,
        homeBranch: staff.branch,
        workedBranch: branch,
        manilaDate: existingLog?.date ?? today,
        manilaTime: nowTime,
        photo,
        gpsLabel,
        hrNote,
        earlyOutReason: earlyOut?.reason ?? null,
        isInvalidated: false
      });

      if (!plan.ok) {
        showToast('warning', plan.title, plan.message);
        reopenContinuousQr({ tone: 'warning', title: plan.title, detail: plan.message });
        return;
      }

      const writeRes =
        plan.mode === 'insert'
          ? await repos.shiftLogs.insert(plan.record)
          : await repos.shiftLogs.update('id', plan.logId, plan.patch);

      if (!writeRes.success) {
        const errDetail = writeRes.error ?? 'Database rejected the punch. Please retry.';
        showToast('error', 'Could Not Save Punch', errDetail);
        reopenContinuousQr({ tone: 'error', title: 'Could Not Save Punch', detail: errDetail });
        return;
      }

      let outcomeBanner: QrScannerStatusBanner;

      // Auto-queue 0/2 Finance/HR Full-Pay approval when Early Logout was confirmed
      if (action === 'TIME_OUT' && earlyOut && existingLog) {
        const approvalRec = buildEarlyOutFullPayApprovalRecord({
          shiftLogId: existingLog.id,
          empId: staff.emp_id,
          employeeDisplayName: displayName,
          encryptedEmployeeName: staff.name,
          branch,
          date: existingLog.date,
          scheduledStart: earlyOut.scheduledStart,
          scheduledEnd: earlyOut.scheduledEnd,
          actualTimeIn: existingLog.time_in ?? null,
          actualTimeOut: nowTime,
          remainingMinutes: earlyOut.remainingMinutes,
          reason: earlyOut.reason
        });
        await repos.approvals.insert(approvalRec);
        const detail = `${formatManilaTime(nowTime)} · Routed to Finance & HR (0/2). Pay depends on rendered hours unless 2 approvals grant full pay.`;
        showToast('warning', `Early Logout Saved — ${displayName}`, detail);
        outcomeBanner = { tone: 'warning', title: `Early Logout Saved — ${displayName}`, detail };
      } else if (action === 'TIME_IN') {
        const isLate = baseHrNote.startsWith('Late');
        const title = isLate ? `Clocked In (${baseHrNote}) — ${displayName}` : `Clocked In — ${displayName}`;
        const detail = `${branch} · ${formatManilaTime(nowTime)} · ${
          staff.account_status === 'Suspended'
            ? 'Account Suspended (Kiosk Allowed)'
            : subject.method === 'MANAGER_OVERRIDE'
            ? `Manager Override (${subject.overrideByName}) · GPS Verified`
            : 'Company ID QR · GPS Verified'
        }`;
        showToast(isLate ? 'warning' : 'success', title, detail);
        outcomeBanner = { tone: isLate ? 'warning' : 'success', title, detail };
      } else if (action === 'BREAK_START') {
        const title = `On Break — ${displayName}`;
        const detail = `${branch} · ${formatManilaTime(nowTime)} · Instant Break Logged`;
        showToast('success', title, detail);
        outcomeBanner = { tone: 'success', title, detail };
      } else if (action === 'BREAK_END') {
        const title = `Break In — ${displayName}`;
        const detail = `${branch} · ${formatManilaTime(nowTime)} · Back on Floor`;
        showToast('success', title, detail);
        outcomeBanner = { tone: 'success', title, detail };
      } else {
        const title = `Timed Out — ${displayName}`;
        const detail = `${branch} · ${formatManilaTime(nowTime)} · Shift Completed`;
        showToast('success', title, detail);
        outcomeBanner = { tone: 'success', title, detail };
      }

      setVerifiedSubject(null);
      await load();
      reopenContinuousQr(outcomeBanner);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save punch.';
      showToast('error', 'Kiosk Punch Error', msg);
      reopenContinuousQr({ tone: 'error', title: 'Kiosk Punch Error', detail: msg });
    } finally {
      setPunchBusy(false);
    }
  };

  const configuredWifiCount = selectedLocation?.allowed_wifi_ips?.length ?? 0;

  return (
    <div className="min-h-screen bg-beanCore text-latte p-4 lg:p-8 safe-pt safe-pb">
      <div className="mx-auto max-w-6xl space-y-5">
        <TableAccessBanner errors={loadErrors} onRetry={load} />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setExitLockOpen(true)}
            className="inline-flex items-center gap-2 min-h-[44px] rounded-2xl bg-espresso border border-roast px-4 text-sm font-semibold hover:border-caramel hover:text-caramel transition-colors whitespace-nowrap shrink-0"
          >
            <Lock className="h-4 w-4 text-caramel" /> Exit Kiosk
          </button>
          <div className="flex flex-wrap items-center gap-2">
            <MapPin className="h-4 w-4 text-caramel shrink-0" />
            <select
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              className="min-h-[44px] rounded-2xl bg-espresso border border-roast px-4 text-sm font-semibold text-latte"
            >
              {locations.map((l) => <option key={l.id} value={l.name}>{l.name}</option>)}
            </select>
            <button
              type="button"
              onClick={handleSyncStoreWifi}
              disabled={wifiSyncBusy}
              className="inline-flex items-center gap-2 min-h-[44px] rounded-2xl bg-espresso border border-roast px-3.5 text-xs font-semibold text-latte/90 hover:border-caramel hover:text-caramel transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <Wifi className="h-4 w-4 text-caramel" />
              {wifiSyncBusy
                ? 'Syncing Wi-Fi…'
                : configuredWifiCount > 0
                ? `Store Wi-Fi (${configuredWifiCount})`
                : 'Sync Store Wi-Fi'}
            </button>
            <button type="button" onClick={generateOtp} className="btn-caramel whitespace-nowrap shrink-0">
              <ShieldCheck className="h-4 w-4" /> {otp ? `OTP: ${otp}` : 'Generate OTP'}
            </button>
          </div>
        </div>

        <div className="grid gap-5 lg:grid-cols-12 items-start">
          {/* Clock, 60-Second Rotating Branch QR & Pure QR Terminal */}
          <div className="lg:col-span-7 space-y-5">
            {/* Live Clock + 60-Second Rotating Branch QR */}
            <div className="relative overflow-hidden rounded-3xl bg-roast border border-caramel/25 p-5 sm:p-6 shadow-roast">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2.5">
                    <CalleCafeLogo variant="mark" tone="light" />
                    <p className="text-xs font-semibold uppercase tracking-[0.22em] text-caramel">
                      Pure QR Store Kiosk · 24/7 Live
                    </p>
                  </div>
                  <div className="mt-2 font-mono text-4xl sm:text-5xl font-bold tracking-wider tabular-nums">
                    {clock.toLocaleTimeString('en-PH', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                  </div>
                  <p className="mt-1 text-sm text-latte/75">
                    {clock.toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })} · {branch}
                  </p>
                  <p className="mt-2 text-xs text-latte/60 tabular-nums">
                    GPS ({selectedLocation?.geofence_radius_m ?? DEFAULT_GEOFENCE_RADIUS_M}m) &amp; selfie on Time In/Out · 60s anti-spoof QR · Instant breaks · Auto-sync every 30s
                  </p>
                </div>

                {/* Live 60-Second Rotating Branch QR Panel for Logged-In Staff Phones */}
                <div className="shrink-0 rounded-2xl bg-beanCore/90 border border-caramel/35 p-3.5 flex flex-col items-center text-center w-full sm:w-[208px]">
                  <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-caramel">
                    Staff Mobile QR
                  </p>
                  <button
                    type="button"
                    onClick={() => setBranchQrExpanded(true)}
                    title="Click to enlarge live Branch QR"
                    className="group relative mt-2 rounded-xl bg-white p-1.5 shadow-md hover:ring-2 hover:ring-caramel transition-all cursor-pointer"
                  >
                    <QrCodeImage
                      value={branchQrPayload}
                      size={132}
                      alt={`Live 60-second rotating attendance QR for ${branch}`}
                      onDataUrlReady={setBranchQrDataUrl}
                    />
                    <span className="pointer-events-none absolute bottom-1.5 right-1.5 rounded-lg bg-espresso/90 text-latte p-1 opacity-85 group-hover:opacity-100 group-hover:bg-caramel transition-colors">
                      <Maximize2 className="h-3 w-3" />
                    </span>
                  </button>
                  <p className="mt-2 text-[11px] font-mono font-semibold text-latte tabular-nums">
                    Rotates in {formatQrCountdown(qrSecondsRemaining)}
                  </p>
                  <p className="text-[10px] text-latte/55 leading-tight mt-0.5">
                    {BRANCH_QR_ROTATION_SECONDS}s anti-spoof token · Store Wi-Fi required
                  </p>
                  <button
                    type="button"
                    onClick={() => setBranchQrExpanded(true)}
                    className="mt-2 w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-caramel/20 border border-caramel/45 hover:bg-caramel hover:text-white px-2.5 py-1.5 text-[11px] font-semibold text-amber-200 transition-colors whitespace-nowrap"
                  >
                    <Maximize2 className="h-3 w-3" /> Enlarge QR
                  </button>
                  <div className="mt-1.5 flex items-center gap-1.5 w-full">
                    <button
                      type="button"
                      onClick={copyBranchQrCode}
                      className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-espresso border border-roast hover:border-caramel px-2 py-1 text-[10px] font-semibold text-latte/85 transition-colors whitespace-nowrap"
                    >
                      <Copy className="h-3 w-3 text-caramel" /> Copy
                    </button>
                    <button
                      type="button"
                      onClick={downloadBranchQrImage}
                      disabled={!branchQrDataUrl}
                      className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-espresso border border-roast hover:border-caramel px-2 py-1 text-[10px] font-semibold text-latte/85 transition-colors whitespace-nowrap disabled:opacity-45"
                    >
                      <Download className="h-3 w-3 text-caramel" /> PNG
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Pure QR Employee Verification Terminal (Zero PIN Keypad) */}
            <div className="rounded-3xl bg-espresso border border-roast p-6">
              {!verifiedSubject ? (
                <div className="space-y-6">
                  <div className="space-y-1">
                    <h2 className="font-heading text-xl font-bold text-latte">
                      Company ID QR Check-In
                    </h2>
                    <p className="text-sm text-latte/70">
                      Scan the back of your printed or digital Calle Cafe Company ID Card. Continuous camera mode stays ready between employees automatically.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setContinuousQrMode(true);
                      setLastQrBanner(null);
                      setEmpQrScanOpen(true);
                    }}
                    disabled={punchBusy}
                    className="btn-caramel w-full min-h-[60px] text-base font-bold shadow-lg disabled:opacity-45 whitespace-nowrap"
                  >
                    <QrCode className="h-5 w-5" /> Scan Company ID QR
                  </button>

                  <div className="border-t border-roast pt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <p className="text-xs text-latte/65">
                      Forgot your Company ID card today? Ask your on-duty Manager or OIC to unlock Staff Lookup.
                    </p>
                    <button
                      type="button"
                      onClick={() => setManagerOverrideOpen(true)}
                      disabled={punchBusy}
                      className="inline-flex items-center justify-center gap-2 min-h-[44px] rounded-2xl border border-roast bg-beanCore px-4 text-xs font-semibold text-latte/90 hover:border-caramel hover:text-caramel transition-colors whitespace-nowrap shrink-0 disabled:opacity-45"
                    >
                      <ShieldCheck className="h-4 w-4 text-caramel" /> Manager Override
                    </button>
                  </div>
                </div>
              ) : (
                /* Verified Employee Action Card */
                <div className="space-y-5">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0 space-y-1">
                      <p className="text-xs font-semibold text-caramel flex items-center gap-1.5">
                        <UserCheck className="h-3.5 w-3.5 shrink-0" />
                        {verifiedSubject.method === 'MANAGER_OVERRIDE'
                          ? `Manager Override · Authorized by ${verifiedSubject.overrideByName}`
                          : 'Company ID QR Verified'}
                      </p>
                      <h2 className="font-heading text-2xl font-bold text-latte truncate">
                        {verifiedSubject.displayName}
                      </h2>
                      <p className="text-xs text-latte/65 tabular-nums truncate">
                        <span className="font-mono text-latte/90">{verifiedSubject.staff.emp_id}</span>
                        {' · '}
                        {verifiedSubject.staff.role}
                        {' · '}
                        {verifiedSubject.staff.branch}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setVerifiedSubject(null);
                        setContinuousQrMode(true);
                        setLastQrBanner(null);
                        setEmpQrScanOpen(true);
                      }}
                      disabled={punchBusy}
                      className="inline-flex items-center gap-1.5 min-h-[40px] rounded-xl border border-roast bg-beanCore px-3.5 text-xs font-semibold text-latte/80 hover:border-caramel hover:text-caramel transition-colors whitespace-nowrap shrink-0 disabled:opacity-45"
                    >
                      <QrCode className="h-3.5 w-3.5" /> Scan Next
                    </button>
                  </div>

                  {/* Active Shift & Live Punch Trail */}
                  <div className="rounded-2xl border border-roast bg-beanCore px-4 py-3 text-xs text-latte/75 flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
                    <span>
                      Shift:{' '}
                      <strong className="text-latte">
                        {subjectActiveShift
                          ? `${formatManilaTime(subjectActiveShift.start_time)} – ${formatManilaTime(subjectActiveShift.end_time)}`
                          : 'No shift scheduled'}
                      </strong>
                    </span>
                    <span className="text-latte/30" aria-hidden="true">·</span>
                    <span>
                      Time In: <strong className="text-latte">{formatManilaTime(subjectActiveLog?.time_in)}</strong>
                    </span>
                    <span className="text-latte/30" aria-hidden="true">·</span>
                    <span>
                      Break:{' '}
                      <strong className="text-latte">
                        {subjectActiveLog?.break_start
                          ? `${formatManilaTime(subjectActiveLog.break_start)} – ${
                              subjectActiveLog.break_end ? formatManilaTime(subjectActiveLog.break_end) : 'Active'
                            }`
                          : '—'}
                      </strong>
                    </span>
                    <span className="text-latte/30" aria-hidden="true">·</span>
                    <span>
                      Time Out: <strong className="text-latte">{formatManilaTime(subjectActiveLog?.time_out)}</strong>
                    </span>
                  </div>

                  {subjectStatutoryHold && subjectCompliance && (
                    <div className="rounded-2xl border border-red-400/45 bg-red-950/60 px-4 py-3 text-xs font-semibold text-red-100">
                      {subjectCompliance.blockMessage}
                    </div>
                  )}

                  {!subjectStatutoryHold && subjectNoShowBlocked && subjectActiveShift && subjectCutoff && (
                    <div className="rounded-2xl border border-red-400/35 bg-red-950/50 px-4 py-3 text-xs font-semibold text-red-200">
                      Time In locked (No-Show): Scheduled {formatManilaTime(subjectActiveShift.start_time)} (+{subjectCutoff.lateMinutes}m elapsed, past the 30-minute cutoff). Contact Manager or HR.
                    </div>
                  )}

                  {/* Explicit Punch Action Buttons */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <button
                      type="button"
                      disabled={!canTimeIn || punchBusy}
                      onClick={() => startPunch('TIME_IN')}
                      className="btn-caramel min-h-[52px] whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Camera className="h-4 w-4" /> Time In
                    </button>
                    <button
                      type="button"
                      disabled={!canBreakStart || punchBusy}
                      onClick={() => startPunch('BREAK_START')}
                      className="btn-ghost bg-roast border-roast text-latte hover:bg-roast/70 min-h-[52px] whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      On Break
                    </button>
                    <button
                      type="button"
                      disabled={!canBreakEnd || punchBusy}
                      onClick={() => startPunch('BREAK_END')}
                      className="btn-ghost bg-roast border-roast text-latte hover:bg-roast/70 min-h-[52px] whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      Break In
                    </button>
                    <button
                      type="button"
                      disabled={!canTimeOut || punchBusy}
                      onClick={() => startPunch('TIME_OUT')}
                      className="btn-primary bg-latte text-espresso hover:bg-white min-h-[52px] whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Camera className="h-4 w-4" /> Time Out
                    </button>
                  </div>

                  <p className="text-center text-xs text-latte/55">
                    Selfie &amp; {branch} GPS check on Time In/Out only · Breaks save instantly without GPS.
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* 24/7 Priority Branch Floor Board (On Duty first, 1-hour No Login Yet window, zero VL/SL) */}
          <div className="lg:col-span-5 rounded-3xl bg-espresso border border-roast p-6 flex flex-col gap-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-heading text-lg font-bold text-latte">Branch Floor Status</h2>
                <p className="text-xs text-latte/60 mt-0.5 tabular-nums">
                  {branch} · On Duty prioritized · No Login Yet shows 1h before shift
                </p>
              </div>
              <button
                type="button"
                onClick={() => void load()}
                aria-label="Refresh floor board"
                className="inline-flex items-center justify-center rounded-xl border border-roast bg-beanCore h-9 w-9 text-latte/75 hover:border-caramel hover:text-caramel transition-colors shrink-0"
              >
                <RefreshCw className="h-4 w-4" />
              </button>
            </div>

            {/* Filter Strip (On Duty first; VL/SL intentionally excluded) */}
            <div className="flex flex-wrap gap-1.5">
              {KIOSK_FILTER_TABS.map((tab) => {
                const active = boardFilter === tab.key;
                const count = kioskCounts[tab.key];
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setBoardFilter(tab.key)}
                    className={`rounded-xl px-2.5 py-1.5 text-[11px] font-semibold transition-colors tabular-nums whitespace-nowrap ${
                      active
                        ? 'bg-caramel text-white'
                        : 'bg-beanCore border border-roast/80 text-latte/75 hover:text-latte'
                    }`}
                  >
                    {tab.label} ({count})
                  </button>
                );
              })}
            </div>

            {/* Operational Status List */}
            <div className="space-y-2.5 max-h-[560px] overflow-y-auto pr-1">
              {visibleBoardRows.length === 0 ? (
                <div className="rounded-2xl bg-beanCore border border-roast/80 p-6 text-center text-xs text-latte/60">
                  No staff currently in {boardFilter === 'ALL' ? 'active shift categories' : KIOSK_FILTER_TABS.find((t) => t.key === boardFilter)?.label} for {branch}.
                </div>
              ) : (
                visibleBoardRows.map((row) => {
                  const accent = kioskStatusAccent(row.kiosk_status);
                  return (
                    <div
                      key={`${row.emp_id}-${row.is_overnight_carryover ? 'ov' : 'td'}`}
                      className="rounded-2xl bg-beanCore border border-roast/80 px-4 py-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-sm text-latte">
                          {cipherService.decryptName(row.employee_name)}
                        </p>
                        <p className="text-[11px] text-latte/60 tabular-nums truncate">
                          {row.role}
                          {row.scheduled_start && row.scheduled_end
                            ? ` · Sched ${formatManilaTime(row.scheduled_start)}–${formatManilaTime(row.scheduled_end)}`
                            : ''}
                          {row.time_in ? ` · In ${formatManilaTime(row.time_in)}` : ''}
                          {row.break_start
                            ? ` · Brk ${formatManilaTime(row.break_start)}${row.break_end ? `–${formatManilaTime(row.break_end)}` : ''}`
                            : ''}
                          {row.time_out ? ` · Out ${formatManilaTime(row.time_out)}` : ''}
                        </p>
                      </div>
                      <span className={`shrink-0 text-xs font-bold whitespace-nowrap tabular-nums ${accent}`}>
                        {row.kiosk_label}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>

      <QrScannerModal
        open={empQrScanOpen}
        title="Scan Employee Company ID QR"
        subtitle="Hold the back of your Calle Cafe Company ID Card (or phone badge) in front of the Kiosk camera."
        continuousLabel="Continuous Queue Active · Stays open for next employee"
        statusBanner={lastQrBanner}
        preferredFacingMode="user"
        onScan={handleEmployeeQrScan}
        onClose={() => {
          setEmpQrScanOpen(false);
          setContinuousQrMode(false);
          setLastQrBanner(null);
        }}
      />

      {/* Full-Screen Enlarged Live Rotating Branch QR Display */}
      {branchQrExpanded && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-espresso/92 p-4 sm:p-8 backdrop-blur-md"
          onClick={(e) => {
            if (e.target === e.currentTarget) setBranchQrExpanded(false);
          }}
        >
          <div className="w-full max-w-lg rounded-3xl bg-beanCore border border-caramel/40 p-6 sm:p-8 shadow-2xl text-center space-y-5">
            <div className="flex items-start justify-between gap-3 text-left">
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-[0.2em] text-caramel">
                  Live Store Mobile QR · {branch}
                </p>
                <h3 className="mt-1 font-heading text-xl sm:text-2xl font-bold text-latte truncate">
                  Scan with Staff Portal
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setBranchQrExpanded(false)}
                aria-label="Close enlarged branch QR"
                className="h-11 w-11 rounded-2xl bg-roast text-latte hover:bg-caramel flex items-center justify-center transition-colors shrink-0"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mx-auto inline-flex items-center justify-center rounded-3xl bg-white p-5 sm:p-6 shadow-xl">
              <QrCodeImage
                value={branchQrPayload}
                size={310}
                alt={`Enlarged live 60-second rotating attendance QR for ${branch}`}
              />
            </div>

            <div className="space-y-2 max-w-sm mx-auto">
              <div className="flex items-center justify-between text-xs font-mono font-semibold text-latte tabular-nums">
                <span>Rotates every {BRANCH_QR_ROTATION_SECONDS}s</span>
                <span className="text-caramel">{formatQrCountdown(qrSecondsRemaining)}</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-roast">
                <div
                  className="h-full bg-caramel transition-all duration-500"
                  style={{ width: `${Math.max(4, Math.min(100, (qrSecondsRemaining / BRANCH_QR_ROTATION_SECONDS) * 100))}%` }}
                />
              </div>
              <p className="text-xs text-latte/65">
                Connect to {branch} Store Wi-Fi, open Staff Portal, and tap Scan Branch QR.
              </p>
            </div>

            <div className="flex items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={copyBranchQrCode}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] rounded-2xl bg-espresso border border-roast hover:border-caramel px-4 text-xs font-semibold text-latte transition-colors whitespace-nowrap"
              >
                <Copy className="h-4 w-4 text-caramel" /> Copy Code
              </button>
              <button
                type="button"
                onClick={downloadBranchQrImage}
                disabled={!branchQrDataUrl}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] rounded-2xl bg-espresso border border-roast hover:border-caramel px-4 text-xs font-semibold text-latte transition-colors whitespace-nowrap disabled:opacity-45"
              >
                <Download className="h-4 w-4 text-caramel" /> Save PNG
              </button>
              <button
                type="button"
                onClick={() => setBranchQrExpanded(false)}
                className="btn-caramel min-h-[44px] px-5 text-xs whitespace-nowrap"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      <KioskManagerOverrideModal
        open={managerOverrideOpen}
        branch={branch}
        staffList={allStaff}
        currentSessionUser={
          sessionUser
            ? {
                emp_id: sessionUser.emp_id,
                displayName: sessionUser.displayName,
                role: sessionUser.role
              }
            : null
        }
        onSelect={handleManagerOverrideSelect}
        onClose={() => setManagerOverrideOpen(false)}
      />

      <KioskExitModal
        open={exitLockOpen}
        defaultEmpId={sessionUser?.emp_id ?? ''}
        staffList={allStaff}
        onUnlockExit={() => {
          setExitLockOpen(false);
          onExit();
        }}
        onClose={() => setExitLockOpen(false)}
      />

      <EarlyLogoutModal
        open={Boolean(earlyOutPrompt)}
        employeeName={earlyOutPrompt?.subject.displayName ?? ''}
        scheduledEndHHMM={earlyOutPrompt?.scheduledEnd ?? ''}
        formattedRemaining={earlyOutPrompt?.evalRes.formattedRemaining ?? ''}
        onCancel={() => setEarlyOutPrompt(null)}
        onConfirm={handleConfirmEarlyOut}
      />

      <CameraCaptureModal
        open={camOpen}
        title={`Kiosk Verification — ${pendingAction?.replace('_', ' ') ?? ''}`}
        onCapture={completePunch}
        onClose={() => {
          setCamOpen(false);
          setPendingAction(null);
          setPendingSubject(null);
          setPendingEarlyOut(null);
        }}
      />

      <PunchStatusToast toast={punchToast} onDismiss={dismissToast} />
    </div>
  );
};
