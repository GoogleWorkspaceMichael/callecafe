import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Cake,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  FileText,
  Gift,
  HeartPulse,
  IdCard,
  Mail,
  Maximize2,
  Pencil,
  Phone,
  QrCode,
  ShieldCheck,
  Upload,
  UserCircle2,
  X
} from 'lucide-react';
import Swal from 'sweetalert2';
import { useAuth } from '../../context/AuthContext';
import { cipherService, photoStorage, repos } from '../../di/container';
import { todayManilaIso } from '../../core/utils/deviceInfo';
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
import { excludeInvalidatedTimesheets, resolvePunchPhotoUrl } from '../../domain/attendance/ShiftLogHelper';
import { buildEmployeeQrPayload } from '../../domain/attendance/QrAttendanceHelper';
import { evaluateStatutoryCompliance } from '../../domain/hr/EmployeeIdentityEngine';
import { computeThirteenthMonthReport } from '../../domain/payroll/ThirteenthMonthEngine';
import {
  groupPaidTimesheetsIntoCutoffPayslips,
  type CutoffPayslipSummary
} from '../../domain/payroll/CutoffPayslipHelper';
import {
  getPayslipPeriodKey,
  type PayslipNoticeRecord
} from '../../domain/payroll/PayslipNoticeEngine';
import { listPayslipNotices, respondToPayslipNotice } from '../../core/adapters/PayslipNoticeService';
import type { ApprovalRecord, ShiftLog, Staff, Timesheet } from '../../types/database.types';
import { CameraCaptureModal } from '../../components/CameraCaptureModal';
import { CompanyIdCardModal } from '../../components/CompanyIdCardModal';
import { PayslipModal } from '../../components/PayslipModal';
import { QrCodeImage } from '../../components/QrCodeImage';
import { SquarePhotoCropperModal } from '../../components/SquarePhotoCropperModal';

const fmtPeso = (value: number): string =>
  `₱${Number(value || 0).toLocaleString('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;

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

export interface MyProfileViewProps {
  /** Incrementing signal from App shell (e.g. Every-Login Reminder CTA) to open the Government IDs editor. */
  openGovIdsSignal?: number;
}

export const MyProfileView: React.FC<MyProfileViewProps> = ({ openGovIdsSignal = 0 }) => {
  const { user, updateReferencePhoto, updateStatutoryIds, updatePersonalProfile } = useAuth();
  const [liveStaffProfile, setLiveStaffProfile] = useState<Staff | null>(null);
  const [timesheets, setTimesheets] = useState<Timesheet[]>([]);
  const [shiftLogs, setShiftLogs] = useState<ShiftLog[]>([]);
  const [approvals, setApprovals] = useState<ApprovalRecord[]>([]);
  const [payslipNotices, setPayslipNotices] = useState<PayslipNoticeRecord[]>([]);
  const [busyNoticeId, setBusyNoticeId] = useState<string | null>(null);
  const [selectedSlip, setSelectedSlip] = useState<CutoffPayslipSummary | null>(null);
  const [refPhotoUrl, setRefPhotoUrl] = useState<string | null>(null);
  const [refCamOpen, setRefCamOpen] = useState(false);
  const [rawRefCropSource, setRawRefCropSource] = useState<string | null>(null);
  const [uploadingRefPhoto, setUploadingRefPhoto] = useState(false);
  const [companyIdOpen, setCompanyIdOpen] = useState(false);
  const [qrEnlargedOpen, setQrEnlargedOpen] = useState(false);
  const [copiedQr, setCopiedQr] = useState(false);

  // Decrypted display values for encrypted personal & ICE contact fields
  const [resolvedContact, setResolvedContact] = useState('');
  const [resolvedEmail, setResolvedEmail] = useState('');
  const [resolvedIcePhone, setResolvedIcePhone] = useState('');

  // Personal & ICE Edit Modal state
  const [personalModalOpen, setPersonalModalOpen] = useState(false);
  const [birthdateDraft, setBirthdateDraft] = useState('');
  const [contactDraft, setContactDraft] = useState('');
  const [emailDraft, setEmailDraft] = useState('');
  const [iceNameDraft, setIceNameDraft] = useState('');
  const [iceRelDraft, setIceRelDraft] = useState('');
  const [icePhoneDraft, setIcePhoneDraft] = useState('');
  const [savingPersonal, setSavingPersonal] = useState(false);
  const [personalError, setPersonalError] = useState<string | null>(null);

  // Statutory IDs modal state
  const [govModalOpen, setGovModalOpen] = useState(false);
  const [sssDraft, setSssDraft] = useState('');
  const [philDraft, setPhilDraft] = useState('');
  const [pagDraft, setPagDraft] = useState('');
  const [tinDraft, setTinDraft] = useState('');
  const [savingGovIds, setSavingGovIds] = useState(false);
  const [govError, setGovError] = useState<string | null>(null);

  const loadProfile = useCallback(async () => {
    if (!user) return;
    const [staffRes, tsRes, logRes, aprRes, pnRes] = await Promise.allSettled([
      repos.staff.list(),
      repos.timesheets.list(),
      repos.shiftLogs.list(),
      repos.approvals.list(),
      listPayslipNotices({ scope: 'self', empId: user.emp_id })
    ]);
    if (staffRes.status === 'fulfilled') {
      const found = staffRes.value.find((s) => s.emp_id === user.emp_id) ?? null;
      if (found) setLiveStaffProfile(found);
    }
    if (tsRes.status === 'fulfilled') {
      setTimesheets(tsRes.value.filter((t) => t.emp_id === user.emp_id));
    }
    if (logRes.status === 'fulfilled') {
      setShiftLogs(logRes.value.filter((l) => l.emp_id === user.emp_id));
    }
    if (aprRes.status === 'fulfilled') {
      setApprovals(aprRes.value);
    }
    if (pnRes.status === 'fulfilled') {
      setPayslipNotices(pnRes.value);
    }
  }, [user]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  const effectiveStaff = liveStaffProfile ?? user;
  const today = todayManilaIso();
  const currentYear = Number(today.slice(0, 4)) || new Date().getFullYear();

  useEffect(() => {
    let active = true;
    const resolveRef = async () => {
      const photoPath = effectiveStaff?.reference_photo ?? null;
      if (!photoPath) {
        setRefPhotoUrl(null);
        return;
      }
      const storage = photoStorage;
      const signPath = storage ? (p: string) => storage.createSignedUrl(p, 180) : undefined;
      const url = await resolvePunchPhotoUrl(photoPath, signPath);
      if (active) setRefPhotoUrl(url);
    };
    void resolveRef();
    return () => {
      active = false;
    };
  }, [effectiveStaff?.reference_photo]);

  useEffect(() => {
    let active = true;
    const resolveContacts = async () => {
      if (!effectiveStaff) return;
      try {
        const [phone, email, icePhone] = await Promise.all([
          effectiveStaff.contact_number
            ? cipherService.resolvePlain(effectiveStaff.contact_number).catch(() => '')
            : Promise.resolve(''),
          effectiveStaff.personal_email
            ? cipherService.resolvePlain(effectiveStaff.personal_email).catch(() => '')
            : Promise.resolve(''),
          effectiveStaff.emergency_contact_phone
            ? cipherService.resolvePlain(effectiveStaff.emergency_contact_phone).catch(() => '')
            : Promise.resolve('')
        ]);
        if (!active) return;
        setResolvedContact(phone && phone !== '[Protected Name]' ? phone : '');
        setResolvedEmail(email && email !== '[Protected Name]' ? email : '');
        setResolvedIcePhone(icePhone && icePhone !== '[Protected Name]' ? icePhone : '');
      } catch {
        // Keep last resolved values
      }
    };
    void resolveContacts();
    return () => {
      active = false;
    };
  }, [
    effectiveStaff?.contact_number,
    effectiveStaff?.personal_email,
    effectiveStaff?.emergency_contact_phone
  ]);

  const statutoryCompliance = useMemo(
    () => (effectiveStaff ? evaluateStatutoryCompliance(effectiveStaff, today) : null),
    [effectiveStaff, today]
  );

  const employeeQrPayload = useMemo(
    () => (user ? buildEmployeeQrPayload(user.emp_id) : ''),
    [user?.emp_id]
  );

  const eligibleTimesheets = useMemo(
    () => excludeInvalidatedTimesheets(timesheets, shiftLogs).eligible,
    [timesheets, shiftLogs]
  );

  const cutoffPayslips = useMemo(
    () =>
      user
        ? groupPaidTimesheetsIntoCutoffPayslips(eligibleTimesheets, {
            empId: user.emp_id,
            resolveName: (raw) => cipherService.decryptName(raw) || user.displayName
          })
        : [],
    [eligibleTimesheets, user]
  );

  const personalThirteenth = useMemo(() => {
    if (!effectiveStaff) return null;
    const report = computeThirteenthMonthReport({
      year: currentYear,
      staff: [effectiveStaff],
      timesheets: eligibleTimesheets,
      approvals,
      includeUnprocessedPreview: false,
      decryptName: (raw) => cipherService.decryptName(raw),
      referenceDateIso: today
    });
    return report.rows[0] ?? null;
  }, [effectiveStaff, eligibleTimesheets, approvals, currentYear, today]);

  const openGovIdsModal = useCallback(() => {
    const source = liveStaffProfile ?? user;
    setSssDraft(source?.sss_number ?? '');
    setPhilDraft(source?.philhealth_number ?? '');
    setPagDraft(source?.pagibig_number ?? '');
    setTinDraft(source?.tin_number ?? '');
    setGovError(null);
    setGovModalOpen(true);
  }, [liveStaffProfile, user]);

  const openPersonalModal = useCallback(() => {
    const source = liveStaffProfile ?? user;
    setBirthdateDraft(source?.birthdate ?? '');
    setContactDraft(resolvedContact);
    setEmailDraft(resolvedEmail);
    setIceNameDraft(source?.emergency_contact_name ?? '');
    setIceRelDraft(source?.emergency_contact_relation ?? '');
    setIcePhoneDraft(resolvedIcePhone);
    setPersonalError(null);
    setPersonalModalOpen(true);
  }, [liveStaffProfile, user, resolvedContact, resolvedEmail, resolvedIcePhone]);

  useEffect(() => {
    if (openGovIdsSignal > 0) {
      openGovIdsModal();
    }
  }, [openGovIdsSignal, openGovIdsModal]);

  useEffect(() => {
    if (!qrEnlargedOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setQrEnlargedOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [qrEnlargedOpen]);

  if (!user || !effectiveStaff) return null;

  const initials =
    user.displayName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? '')
      .join('') || 'CC';

  const handleSaveReferencePhoto = async (photoDataUrl: string) => {
    setRawRefCropSource(null);
    setUploadingRefPhoto(true);
    try {
      await updateReferencePhoto(photoDataUrl);
      await loadProfile();
      await Swal.fire({
        icon: 'success',
        title: '1×1 Company ID Photo Saved',
        text: 'Your 1×1 portrait is now active on your Calle Cafe Company ID Card and for HR punch verification.',
        confirmButtonColor: '#1C0F0A'
      });
    } catch (err) {
      await Swal.fire({
        icon: 'error',
        title: 'Photo Upload Failed',
        text: err instanceof Error ? err.message : 'Unable to save portrait photo.',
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

  const handleCopyQr = async () => {
    try {
      await navigator.clipboard.writeText(employeeQrPayload);
      setCopiedQr(true);
      window.setTimeout(() => setCopiedQr(false), 2500);
    } catch {
      await Swal.fire({
        icon: 'info',
        title: 'Personal Kiosk QR Code',
        text: employeeQrPayload,
        confirmButtonColor: '#1C0F0A'
      });
    }
  };

  const handleSavePersonalDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    setPersonalError(null);
    const cleanBday = birthdateDraft.trim();
    const cleanEmail = emailDraft.trim();
    if (cleanBday && !/^\d{4}-\d{2}-\d{2}$/.test(cleanBday)) {
      setPersonalError('Please enter a valid birthday date.');
      return;
    }
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setPersonalError('Please enter a valid personal email address.');
      return;
    }
    setSavingPersonal(true);
    try {
      const res = await updatePersonalProfile({
        birthdate: cleanBday || null,
        contact_number: contactDraft.trim() || null,
        personal_email: cleanEmail || null,
        emergency_contact_name: iceNameDraft.trim() || null,
        emergency_contact_relation: iceRelDraft.trim() || null,
        emergency_contact_phone: icePhoneDraft.trim() || null
      });
      if (!res.ok) {
        setPersonalError(res.message ?? 'Could not save personal details.');
        return;
      }
      setPersonalModalOpen(false);
      await loadProfile();
      await Swal.fire({
        icon: 'success',
        title: 'Personal & ICE Details Updated',
        text: 'Your birthday, contact details, and emergency contact (ICE) are now reflected on your profile and Company ID Card.',
        confirmButtonColor: '#1C0F0A'
      });
    } finally {
      setSavingPersonal(false);
    }
  };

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
      await loadProfile();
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
          ? 'All 4 valid statutory numbers (SSS, PhilHealth, Pag-IBIG, TIN) are recorded on your profile and Company ID.'
          : unlocked
          ? `${validSavedCount} valid government IDs recorded. Time-clock punching is active — we will remind you on login to submit any remaining ID(s).`
          : 'Saved your progress. Submit at least 2 valid government IDs (SSS, PhilHealth, Pag-IBIG, or TIN) to keep punching unlocked past 30 days.',
        confirmButtonColor: '#1C0F0A'
      });
    } finally {
      setSavingGovIds(false);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Identity Hero Card */}
      <section className="coffee-card p-4 sm:p-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="flex items-center gap-4 sm:gap-5 min-w-0">
            <div className="h-20 w-20 sm:h-24 sm:w-24 shrink-0 overflow-hidden rounded-2xl border-2 border-caramel/60 bg-latte/70 flex items-center justify-center shadow-sm">
              {refPhotoUrl ? (
                <img
                  src={refPhotoUrl}
                  alt={user.displayName}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className="font-heading text-2xl font-black text-roast/60">{initials}</span>
              )}
            </div>
            <div className="min-w-0 space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-caramel">
                Official Calle Cafe Profile
              </p>
              <h2 className="font-heading text-xl sm:text-2xl font-extrabold text-espresso truncate">
                {user.displayName}
              </h2>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-roast/75">
                <span className="font-mono font-bold text-espresso">{user.emp_id}</span>
                <span>·</span>
                <span className="font-semibold text-espresso">{user.role}</span>
                <span>·</span>
                <span className="inline-flex items-center gap-1">
                  <Building2 className="h-3.5 w-3.5 text-caramel" /> {user.branch}
                </span>
                {effectiveStaff.hire_date && (
                  <>
                    <span>·</span>
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Calendar className="h-3.5 w-3.5 text-caramel" /> Hired {effectiveStaff.hire_date}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setRefCamOpen(true)}
              disabled={uploadingRefPhoto}
              className="btn-caramel min-h-[42px] px-3.5 text-xs whitespace-nowrap shrink-0"
            >
              <Camera className="h-4 w-4" /> {uploadingRefPhoto ? 'Saving…' : refPhotoUrl ? 'Retake 1×1 Photo' : 'Take 1×1 Photo'}
            </button>
            <label className="btn-ghost min-h-[42px] px-3.5 text-xs whitespace-nowrap shrink-0 cursor-pointer">
              <Upload className="h-4 w-4" /> Upload Photo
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
      </section>

      {/* Core Identity Pair: Personal Kiosk QR + Official Company ID Card */}
      <div className="grid gap-4 sm:gap-6 md:grid-cols-2">
        {/* Personal Employee Kiosk QR */}
        <section className="coffee-card p-4 sm:p-6 flex flex-col justify-between gap-4 sm:gap-5">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-caramel flex items-center gap-1.5">
                  <QrCode className="h-3.5 w-3.5" /> Personal Kiosk QR
                </p>
                <h3 className="mt-0.5 font-heading text-lg font-bold text-espresso">
                  Employee Attendance QR Code
                </h3>
                <p className="mt-1 text-xs text-roast/70">
                  Show this QR code to the Store Kiosk tablet camera for instant Time In, Break, and Time Out.
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-center gap-5 rounded-2xl border border-stone-200 bg-latte/35 p-4">
              <button
                type="button"
                onClick={() => setQrEnlargedOpen(true)}
                aria-label="Enlarge employee QR code"
                className="group relative rounded-2xl border-2 border-stone-200 bg-white p-3 shadow-sm hover:border-caramel transition-colors shrink-0"
              >
                <QrCodeImage
                  value={employeeQrPayload}
                  size={156}
                  alt={`Personal Kiosk QR for ${user.displayName}`}
                />
                <span className="mt-1.5 flex items-center justify-center gap-1 text-[10px] font-semibold text-caramel">
                  <Maximize2 className="h-3 w-3" /> Tap to Enlarge
                </span>
              </button>

              <div className="space-y-2.5 text-center sm:text-left min-w-0">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-roast/60">Assigned Holder</p>
                  <p className="font-heading text-base font-bold text-espresso truncate">{user.displayName}</p>
                  <p className="font-mono text-xs font-semibold text-caramel tabular-nums">{user.emp_id}</p>
                </div>
                <p className="text-xs text-roast/75 leading-relaxed">
                  Signed specifically to your employee record. Increase phone brightness or tap <strong>Enlarge QR</strong> before scanning at the store counter.
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => setQrEnlargedOpen(true)}
              className="btn-primary flex-1 sm:flex-none min-h-[42px] px-4 text-xs whitespace-nowrap"
            >
              <Maximize2 className="h-4 w-4" /> Enlarge QR for Kiosk
            </button>
            <button
              type="button"
              onClick={handleCopyQr}
              className="btn-ghost flex-1 sm:flex-none min-h-[42px] px-4 text-xs whitespace-nowrap"
            >
              {copiedQr ? <Check className="h-4 w-4 text-emerald-700" /> : <Copy className="h-4 w-4 text-caramel" />}
              {copiedQr ? 'QR Copied' : 'Copy QR Code'}
            </button>
          </div>
        </section>

        {/* Official Calle Cafe Company ID Card */}
        <section className="coffee-card p-4 sm:p-6 flex flex-col justify-between gap-4 sm:gap-5">
          <div className="space-y-4">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-caramel flex items-center gap-1.5">
                <IdCard className="h-3.5 w-3.5" /> Official Identification
              </p>
              <h3 className="mt-0.5 font-heading text-lg font-bold text-espresso">
                Calle Cafe Company ID Card
              </h3>
              <p className="mt-1 text-xs text-roast/70">
                Front &amp; Back printable employee badge featuring your 1×1 portrait, Kiosk QR, Emergency Contact (ICE), and statutory details.
              </p>
            </div>

            <div className="rounded-2xl border border-stone-200 bg-[#FAF8F5] p-4 space-y-3">
              <div className="flex items-center gap-3.5">
                <div className="h-14 w-14 shrink-0 rounded-xl overflow-hidden border-2 border-caramel bg-latte flex items-center justify-center">
                  {refPhotoUrl ? (
                    <img
                      src={refPhotoUrl}
                      alt={user.displayName}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <UserCircle2 className="h-7 w-7 text-roast/50" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-heading text-sm font-bold text-espresso truncate">{user.displayName}</p>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-caramel truncate">
                    {user.role} · {user.branch}
                  </p>
                  <p className="text-[11px] text-roast/70 mt-0.5">
                    {effectiveStaff.type === 'Part-Time' ? 'Part-Time' : 'Regular'}
                  </p>
                </div>
              </div>

              {!refPhotoUrl && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 flex items-start gap-2 text-xs text-amber-900">
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    A 1×1 portrait photo is required before printing or exporting your official Company ID PDF.
                  </span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5 text-xs pt-1 border-t border-stone-200/80">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-roast/55">Emergency Contact</p>
                  <p className="font-semibold text-espresso truncate mt-0.5">
                    {effectiveStaff.emergency_contact_name || 'Not yet set'}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-roast/55">ID Badge Readiness</p>
                  <p className={`font-semibold mt-0.5 ${refPhotoUrl ? 'text-emerald-700' : 'text-amber-700'}`}>
                    {refPhotoUrl ? 'Ready to Print / PDF' : 'Needs 1×1 Portrait'}
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => setCompanyIdOpen(true)}
              className="btn-caramel flex-1 sm:flex-none min-h-[42px] px-4 text-xs whitespace-nowrap"
            >
              <IdCard className="h-4 w-4" /> View / Print Company ID
            </button>
          </div>
        </section>
      </div>

      {/* Personal & Emergency Contact (ICE) Self-Service Card */}
      <section className="coffee-card p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-caramel flex items-center gap-1.5">
              <HeartPulse className="h-3.5 w-3.5" /> Personal &amp; Emergency Details
            </p>
            <h3 className="mt-0.5 font-heading text-lg font-bold text-espresso">
              Personal Information &amp; In Case of Emergency (ICE)
            </h3>
            <p className="mt-0.5 text-xs text-roast/70">
              Update your birthday, contact details, and ICE contact anytime. Legal name, Employee ID, role, branch, and hire date remain HR-managed.
            </p>
          </div>
          <button
            type="button"
            onClick={openPersonalModal}
            className="btn-primary inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 rounded-2xl text-xs font-semibold whitespace-nowrap shrink-0"
          >
            <Pencil className="h-3.5 w-3.5 text-caramel" /> Edit Personal &amp; ICE
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Personal Contact & Birthday */}
          <div className="rounded-2xl border border-stone-200 bg-latte/30 p-4 space-y-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-roast/60">
              Personal Contact &amp; Birthday
            </p>
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-roast/70">
                  <Cake className="h-3.5 w-3.5 text-caramel" /> Birthday
                </span>
                <span className="font-semibold text-espresso tabular-nums">
                  {effectiveStaff.birthdate || 'Not yet set'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-roast/70">
                  <Phone className="h-3.5 w-3.5 text-caramel" /> Mobile Number
                </span>
                <span className="font-semibold text-espresso tabular-nums">
                  {resolvedContact || 'Not yet set'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-roast/70">
                  <Mail className="h-3.5 w-3.5 text-caramel" /> Personal Email
                </span>
                <span className="font-semibold text-espresso truncate max-w-[160px] sm:max-w-[220px]">
                  {resolvedEmail || 'Not yet set'}
                </span>
              </div>
            </div>
          </div>

          {/* Emergency Contact (ICE) */}
          <div className="rounded-2xl border border-stone-200 bg-latte/30 p-4 space-y-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-roast/60">
              In Case of Emergency (Printed on Company ID)
            </p>
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-roast/70">Contact Name</span>
                <span className="font-semibold text-espresso">
                  {effectiveStaff.emergency_contact_name || 'Not yet set'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-roast/70">Relationship</span>
                <span className="font-semibold text-espresso">
                  {effectiveStaff.emergency_contact_relation || 'Not yet set'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-roast/70">Emergency Phone</span>
                <span className="font-semibold text-espresso tabular-nums">
                  {resolvedIcePhone || 'Not yet set'}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Official Payslips (Cutoff-Grouped) & YTD 13th Month Pay */}
      <section className="coffee-card p-4 sm:p-6 space-y-4 sm:space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-caramel flex items-center gap-1.5">
              <FileText className="h-3.5 w-3.5" /> Payroll &amp; Benefits
            </p>
            <h3 className="mt-0.5 font-heading text-lg font-bold text-espresso">
              Official Payslips &amp; {currentYear} 13th Month Pay
            </h3>
            <p className="mt-0.5 text-xs text-roast/70">
              Paid shifts are grouped into Calle Cafe’s semi-monthly cutoffs (24th–8th and 9th–23rd), alongside approved 13th Month Pay releases.
            </p>
          </div>
        </div>

        {/* YTD 13th Month Pay Summary */}
        {personalThirteenth && (
          <div className="rounded-2xl border border-stone-200 bg-[#FAF8F5] p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Gift className="h-4 w-4 text-caramel" />
                <span className="font-heading text-sm font-bold text-espresso">
                  {currentYear} YTD 13th Month Pay (DOLE PD 851)
                </span>
              </div>
              <span
                className={`text-xs font-bold ${
                  personalThirteenth.distributionStatus === 'DISTRIBUTED'
                    ? 'text-emerald-700'
                    : personalThirteenth.distributionStatus === 'PENDING'
                    ? 'text-amber-700'
                    : personalThirteenth.isEligible
                    ? 'text-emerald-700'
                    : 'text-roast/70'
                }`}
              >
                {personalThirteenth.distributionStatus === 'DISTRIBUTED'
                  ? 'Distributed'
                  : personalThirteenth.distributionStatus === 'PENDING'
                  ? 'Pending Finance Release'
                  : personalThirteenth.distributionStatus === 'PARTIAL'
                  ? 'Partially Distributed'
                  : personalThirteenth.isEligible
                  ? 'PD 851 Eligible'
                  : 'Accruing'}
              </span>
            </div>

            <div className="grid grid-cols-1 min-[360px]:grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5 text-xs">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
                <p className="text-[10px] font-semibold uppercase text-emerald-800">Accrued (÷ 12)</p>
                <p className="mt-0.5 font-heading text-base sm:text-lg font-black text-emerald-800 tabular-nums">
                  {fmtPeso(personalThirteenth.accruedThirteenthMonth)}
                </p>
              </div>
              <div className="rounded-xl border border-stone-200 bg-white p-3">
                <p className="text-[10px] font-semibold uppercase text-roast/60">Distributed</p>
                <p className="mt-0.5 font-heading text-base font-bold text-espresso tabular-nums">
                  {fmtPeso(personalThirteenth.distributedAmount)}
                </p>
              </div>
              <div className="rounded-xl border border-stone-200 bg-white p-3">
                <p className="text-[10px] font-semibold uppercase text-roast/60">Basic Pay YTD</p>
                <p className="mt-0.5 font-heading text-base font-bold text-espresso tabular-nums">
                  {fmtPeso(personalThirteenth.totalBasicPayYtd)}
                </p>
              </div>
              <div className="rounded-xl border border-stone-200 bg-white p-3">
                <p className="text-[10px] font-semibold uppercase text-roast/60">Excluded</p>
                <p className="mt-0.5 font-heading text-base font-bold text-roast tabular-nums">
                  {fmtPeso(personalThirteenth.excludedEarningsYtd)}
                </p>
              </div>
            </div>

            <p className="text-[11px] text-roast/70">
              {personalThirteenth.eligibilityReason}. Based strictly on finalized basic salary earned in {currentYear} (OT, Night Differential, holiday premiums &amp; per diem excluded).
            </p>
          </div>
        )}

        {/* Unmatched Open Payslip Notices (e.g. Custom / Manual Payout Notices) */}
        {(() => {
          const slipPeriodKeys = new Set(cutoffPayslips.map((s) => getPayslipPeriodKey(s)));
          const unmatchedOpen = payslipNotices.filter(
            (n) => n.responseState !== 'ACKNOWLEDGED' && !slipPeriodKeys.has(n.periodKey)
          );
          if (unmatchedOpen.length === 0) return null;
          return (
            <div className="space-y-2.5">
              {unmatchedOpen.map((notice) => {
                const isIssue = notice.responseState === 'ISSUE_REPORTED';
                const isBusy = busyNoticeId === notice.memoId;
                return (
                  <div
                    key={notice.memoId}
                    className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      isIssue ? 'border-rose-200 bg-rose-50/40' : 'border-amber-200 bg-[#FAF8F5]'
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="text-xs font-bold text-espresso">
                        {notice.periodLabel}
                        {notice.netPay > 0 ? ` · ${fmtPeso(notice.netPay)}` : ''}
                      </p>
                      <p className="text-xs text-roast/80">{notice.memoText}</p>
                      {notice.resolutionNote && (
                        <p className="text-xs font-medium text-emerald-800">
                          Finance / HR Update: {notice.resolutionNote}
                        </p>
                      )}
                      {isIssue && notice.issueNote && (
                        <p className="text-xs font-medium text-rose-800">
                          Issue Reported: “{notice.issueNote}”
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={async () => {
                          setBusyNoticeId(notice.memoId);
                          try {
                            const res = await respondToPayslipNotice({
                              memoId: notice.memoId,
                              empId: user.emp_id,
                              action: 'ACKNOWLEDGE'
                            });
                            if (!res.ok) {
                              await Swal.fire({ icon: 'error', title: 'Could Not Confirm', text: res.error, confirmButtonColor: '#1C0F0A' });
                              return;
                            }
                            await loadProfile();
                            await Swal.fire({
                              icon: 'success',
                              title: 'Payslip Receipt Confirmed',
                              timer: 2000,
                              showConfirmButton: false
                            });
                          } finally {
                            setBusyNoticeId(null);
                          }
                        }}
                        className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Confirm Received
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={async () => {
                          const prompt = await Swal.fire({
                            title: 'Report Payslip Issue / Not Received',
                            text: `Describe why you have not received or need a review of ${notice.periodLabel}.`,
                            input: 'textarea',
                            inputPlaceholder: 'e.g., Payout has not arrived in my account yet.',
                            inputAttributes: { maxlength: '500' },
                            showCancelButton: true,
                            confirmButtonText: 'Submit to Finance & HR',
                            confirmButtonColor: '#1C0F0A',
                            inputValidator: (val) => (!val || !val.trim() ? 'Please describe the issue.' : null)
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
                              await Swal.fire({ icon: 'error', title: 'Could Not Submit', text: res.error, confirmButtonColor: '#1C0F0A' });
                              return;
                            }
                            await loadProfile();
                          } finally {
                            setBusyNoticeId(null);
                          }
                        }}
                        className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3.5 rounded-xl border border-rose-200 bg-white hover:bg-rose-50 text-rose-700 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                      >
                        <AlertTriangle className="h-3.5 w-3.5" />
                        Report Issue
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })()}

        {/* Cutoff-Grouped & 13th Month Payslips List */}
        {cutoffPayslips.length === 0 ? (
          <div className="rounded-2xl border border-stone-200 bg-latte/25 p-6 text-center">
            <p className="text-sm font-semibold text-espresso">No released payslips yet</p>
            <p className="mt-1 text-xs text-roast/65">
              Once Finance finalizes a semi-monthly cutoff or releases 13th Month Pay, your official statements will appear here.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {cutoffPayslips.map((slip) => {
              const isThirteenth = slip.kind === 'THIRTEENTH_MONTH';
              const periodKey = getPayslipPeriodKey(slip);
              const notice = payslipNotices.find((n) => n.periodKey === periodKey) ?? null;
              const isBusy = Boolean(notice && busyNoticeId === notice.memoId);
              return (
                <div
                  key={slip.id}
                  className={`rounded-2xl border p-4 space-y-3 transition-colors ${
                    isThirteenth
                      ? 'border-emerald-200 bg-emerald-50/40'
                      : 'border-stone-200/90 bg-latte/40'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-caramel">
                          {isThirteenth ? '13th Month Pay' : `Cutoff ${slip.cutoffNumber ?? ''}`}
                        </span>
                        <span className="text-xs font-bold text-espresso">{slip.shortLabel}</span>
                      </div>
                      <p className="text-xs text-roast/75 tabular-nums">
                        {isThirteenth
                          ? `${slip.releaseNote || 'DOLE PD 851 Release'} · Released ${slip.periodStart}`
                          : `${slip.shiftCount} shift${slip.shiftCount === 1 ? '' : 's'} · ${(slip.regHrs + slip.otHrs).toFixed(1)} hrs · ${slip.workedBranch}`}
                      </p>
                    </div>
                    <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                      <div className="sm:text-right">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-roast/55">
                          Net Pay
                        </p>
                        <p className="font-heading text-base font-extrabold text-espresso tabular-nums">
                          {fmtPeso(slip.netPay)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedSlip(slip)}
                        className="btn-primary text-xs min-h-[40px] px-4 whitespace-nowrap shrink-0"
                      >
                        View Payslip
                      </button>
                    </div>
                  </div>

                  {notice && (
                    <div className="border-t border-stone-200/80 pt-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                      <div className="min-w-0 space-y-0.5">
                        {notice.responseState === 'ACKNOWLEDGED' ? (
                          <p className="font-semibold text-emerald-700 inline-flex items-center gap-1.5 tabular-nums">
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                            Confirmed Received
                            {notice.acknowledgedAt
                              ? ` · ${new Date(notice.acknowledgedAt).toLocaleString('en-PH', {
                                  month: 'short',
                                  day: 'numeric',
                                  hour: 'numeric',
                                  minute: '2-digit'
                                })}`
                              : ''}
                          </p>
                        ) : notice.responseState === 'ISSUE_REPORTED' ? (
                          <div className="space-y-0.5">
                            <p className="font-semibold text-rose-700 inline-flex items-center gap-1.5">
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                              Issue Reported — Pending Finance &amp; HR Review
                            </p>
                            {notice.issueNote && (
                              <p className="text-[11px] text-rose-800">“{notice.issueNote}”</p>
                            )}
                          </div>
                        ) : (
                          <div className="space-y-0.5">
                            <p className="font-semibold text-amber-800">
                              Not Yet Received — Please confirm once you have received this payslip
                              {notice.reminderCount > 0 ? ` · Reminder #${notice.reminderCount}` : ''}
                            </p>
                            {notice.resolutionNote && (
                              <p className="text-[11px] text-emerald-800">
                                Finance / HR Update: {notice.resolutionNote}
                              </p>
                            )}
                          </div>
                        )}
                      </div>

                      {notice.responseState !== 'ACKNOWLEDGED' && (
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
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
                                    text: res.error,
                                    confirmButtonColor: '#1C0F0A'
                                  });
                                  return;
                                }
                                await loadProfile();
                                await Swal.fire({
                                  icon: 'success',
                                  title: 'Payslip Receipt Confirmed',
                                  text: `Recorded your acknowledgement for ${notice.periodLabel}.`,
                                  timer: 2000,
                                  showConfirmButton: false
                                });
                              } finally {
                                setBusyNoticeId(null);
                              }
                            }}
                            className="inline-flex items-center justify-center gap-1.5 min-h-[36px] px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            {isBusy ? 'Saving…' : 'Confirm Received'}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              const prompt = await Swal.fire({
                                title: 'Report Payslip Issue / Not Received',
                                text: `Let Finance and HR know what is missing or why you did not receive ${notice.periodLabel}.`,
                                input: 'textarea',
                                inputPlaceholder: 'e.g., Bank transfer has not arrived or shift hours look incorrect.',
                                inputAttributes: { maxlength: '500' },
                                showCancelButton: true,
                                confirmButtonText: 'Submit to Finance & HR',
                                confirmButtonColor: '#1C0F0A',
                                inputValidator: (val) =>
                                  !val || !val.trim() ? 'Please describe the issue before submitting.' : null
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
                                    text: res.error,
                                    confirmButtonColor: '#1C0F0A'
                                  });
                                  return;
                                }
                                await loadProfile();
                                await Swal.fire({
                                  icon: 'info',
                                  title: 'Issue Flagged for Finance & HR',
                                  text: 'Your payslip is marked as Issue Reported until Finance or HR resolves it.',
                                  confirmButtonColor: '#1C0F0A'
                                });
                              } finally {
                                setBusyNoticeId(null);
                              }
                            }}
                            className="inline-flex items-center justify-center gap-1.5 min-h-[36px] px-3 rounded-xl border border-rose-200 bg-white hover:bg-rose-50 text-rose-700 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                          >
                            <AlertTriangle className="h-3.5 w-3.5" />
                            {notice.responseState === 'ISSUE_REPORTED' ? 'Update Issue' : 'Report Issue'}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Government Statutory IDs Card */}
      <section className="coffee-card p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-caramel flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5" /> Statutory Records
            </p>
            <h3 className="mt-0.5 font-heading text-lg font-bold text-espresso">
              Government Statutory IDs
            </h3>
            <p className="mt-0.5 text-xs text-roast/70">
              {statutoryCompliance?.isAllFourComplete
                ? 'All 4 Philippine statutory IDs (SSS, PhilHealth, Pag-IBIG, TIN) are verified and on file.'
                : statutoryCompliance?.isOverdueHold
                ? 'Submit at least 2 valid government IDs to unlock Store Kiosk and Branch QR punching.'
                : statutoryCompliance?.needsLoginReminder
                ? `${statutoryCompliance.validCount}/4 IDs verified (time-clock active). Submit remaining ID(s) when issued.`
                : 'Keep your SSS, PhilHealth, Pag-IBIG, and TIN up to date for payroll and Company ID records.'}
            </p>
          </div>
          <button
            type="button"
            onClick={openGovIdsModal}
            className={`${statutoryCompliance?.isOverdueHold ? 'bg-red-700 hover:bg-red-800 text-white' : 'btn-primary'} inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 rounded-2xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0`}
          >
            <CheckCircle2 className="h-4 w-4" />
            {statutoryCompliance?.isAllFourComplete ? 'Update Government IDs' : 'Submit / Update IDs'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-2xl border border-stone-200 bg-latte/35 px-4 py-3">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-roast/60">SSS No.</p>
            <p className="mt-1 font-mono text-sm font-bold text-espresso tabular-nums">
              {effectiveStaff.sss_number || 'Pending'}
            </p>
          </div>
          <div className="rounded-2xl border border-stone-200 bg-latte/35 px-4 py-3">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-roast/60">PhilHealth No.</p>
            <p className="mt-1 font-mono text-sm font-bold text-espresso tabular-nums">
              {effectiveStaff.philhealth_number || 'Pending'}
            </p>
          </div>
          <div className="rounded-2xl border border-stone-200 bg-latte/35 px-4 py-3">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-roast/60">Pag-IBIG No.</p>
            <p className="mt-1 font-mono text-sm font-bold text-espresso tabular-nums">
              {effectiveStaff.pagibig_number || 'Pending'}
            </p>
          </div>
          <div className="rounded-2xl border border-stone-200 bg-latte/35 px-4 py-3">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-roast/60">BIR TIN</p>
            <p className="mt-1 font-mono text-sm font-bold text-espresso tabular-nums">
              {effectiveStaff.tin_number || 'Pending BIR'}
            </p>
          </div>
        </div>
      </section>

      {/* Self-Service Personal & ICE Modal */}
      {personalModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Edit personal and emergency contact details"
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingPersonal) setPersonalModalOpen(false);
          }}
        >
          <div className="w-full max-w-lg rounded-3xl border border-stone-200 bg-white p-6 shadow-2xl space-y-4 max-h-[92dvh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-caramel">
                  My Profile · Self-Service
                </p>
                <h3 className="mt-0.5 font-heading text-lg font-bold text-espresso">
                  Edit Personal &amp; Emergency Contact (ICE)
                </h3>
                <p className="mt-0.5 text-xs text-roast/70">
                  Phone numbers and personal email are encrypted automatically before saving.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPersonalModalOpen(false)}
                disabled={savingPersonal}
                aria-label="Close personal details modal"
                className="rounded-xl p-1.5 text-roast/60 hover:bg-stone-100 hover:text-espresso"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSavePersonalDetails} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-espresso mb-1">Birthday</label>
                  <input
                    type="date"
                    value={birthdateDraft}
                    onChange={(e) => setBirthdateDraft(e.target.value)}
                    className="input-field text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-espresso mb-1">Mobile Number</label>
                  <input
                    type="tel"
                    value={contactDraft}
                    onChange={(e) => setContactDraft(e.target.value)}
                    placeholder="0917 123 4567"
                    className="input-field text-sm tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-espresso mb-1">Personal Email</label>
                <input
                  type="email"
                  value={emailDraft}
                  onChange={(e) => setEmailDraft(e.target.value)}
                  placeholder="name@example.com"
                  className="input-field text-sm"
                />
              </div>

              <div className="border-t border-stone-200 pt-3 space-y-3">
                <p className="text-[11px] font-bold uppercase tracking-wider text-caramel">
                  In Case of Emergency (ICE)
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-espresso mb-1">Contact Name</label>
                    <input
                      type="text"
                      value={iceNameDraft}
                      onChange={(e) => setIceNameDraft(e.target.value)}
                      placeholder="Full name"
                      className="input-field text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-espresso mb-1">Relationship</label>
                    <input
                      type="text"
                      value={iceRelDraft}
                      onChange={(e) => setIceRelDraft(e.target.value)}
                      placeholder="Parent, Spouse, Sibling"
                      className="input-field text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-espresso mb-1">Emergency Phone Number</label>
                  <input
                    type="tel"
                    value={icePhoneDraft}
                    onChange={(e) => setIcePhoneDraft(e.target.value)}
                    placeholder="0918 765 4321"
                    className="input-field text-sm tabular-nums"
                  />
                </div>
              </div>

              {personalError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
                  {personalError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPersonalModalOpen(false)}
                  disabled={savingPersonal}
                  className="btn-ghost min-h-[42px] px-4 text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingPersonal}
                  className="btn-primary min-h-[42px] px-5 text-xs"
                >
                  {savingPersonal ? 'Saving…' : 'Save Personal Details'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Enlarged Full-Screen Employee QR Modal */}
      {qrEnlargedOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-espresso/90 p-4 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          aria-label="Enlarged employee Kiosk QR code"
          onClick={(e) => {
            if (e.target === e.currentTarget) setQrEnlargedOpen(false);
          }}
        >
          <div className="w-full max-w-sm rounded-3xl border border-stone-200 bg-white p-6 shadow-2xl text-center space-y-4">
            <div className="flex items-start justify-between gap-2 text-left">
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-wider text-caramel">
                  Personal Kiosk QR
                </p>
                <h3 className="font-heading text-lg font-extrabold text-espresso truncate">
                  {user.displayName}
                </h3>
                <p className="font-mono text-xs font-semibold text-roast/70">
                  {user.emp_id} · {user.role}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQrEnlargedOpen(false)}
                aria-label="Close enlarged QR"
                className="h-10 w-10 shrink-0 rounded-xl border border-stone-200 flex items-center justify-center text-roast hover:bg-latte"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex justify-center rounded-2xl border-2 border-stone-200 bg-white p-4">
              <QrCodeImage
                value={employeeQrPayload}
                size={260}
                alt={`Enlarged Kiosk QR for ${user.displayName}`}
              />
            </div>

            <p className="text-xs text-roast/75">
              Hold your phone steady in front of the Store Kiosk camera to Time In, Break, or Time Out.
            </p>
          </div>
        </div>
      )}

      {/* Self-Service Government Statutory IDs Modal */}
      {govModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Update government statutory IDs"
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingGovIds) setGovModalOpen(false);
          }}
        >
          <div className="w-full max-w-md rounded-3xl border border-stone-200 bg-white p-6 shadow-2xl space-y-4 max-h-[92dvh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-caramel">
                  Statutory Compliance · My Profile
                </p>
                <h3 className="mt-0.5 font-heading text-lg font-bold text-espresso">
                  Update Government IDs
                </h3>
                <p className="mt-0.5 text-xs text-roast/70">
                  Submit at least 2 valid IDs to unlock punching; submit all 4 when issued to clear login reminders.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGovModalOpen(false)}
                disabled={savingGovIds}
                aria-label="Close modal"
                className="rounded-xl p-1.5 text-roast/60 hover:bg-stone-100 hover:text-espresso"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveOwnGovIds} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-espresso mb-1">SSS Number (10 digits)</label>
                <input
                  value={sssDraft}
                  onChange={(e) => setSssDraft(formatSssInput(e.target.value))}
                  placeholder="34-1234567-8"
                  className="input-field font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-espresso mb-1">PhilHealth Number (12 digits)</label>
                <input
                  value={philDraft}
                  onChange={(e) => setPhilDraft(formatPhilHealthInput(e.target.value))}
                  placeholder="12-123456789-0"
                  className="input-field font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-espresso mb-1">Pag-IBIG / HDMF Number (12 digits)</label>
                <input
                  value={pagDraft}
                  onChange={(e) => setPagDraft(formatPagIbigInput(e.target.value))}
                  placeholder="1234-5678-9012"
                  className="input-field font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-espresso mb-1">BIR TIN (9 or 12 digits — optional for punching)</label>
                <input
                  value={tinDraft}
                  onChange={(e) => setTinDraft(formatTinInput(e.target.value))}
                  placeholder="123-456-789-000"
                  className="input-field font-mono text-sm"
                />
              </div>

              {govError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
                  {govError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setGovModalOpen(false)}
                  disabled={savingGovIds}
                  className="btn-ghost min-h-[42px] px-4 text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingGovIds}
                  className="btn-primary min-h-[42px] px-5 text-xs"
                >
                  {savingGovIds ? 'Saving…' : 'Save Government IDs'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modern Cutoff-Grouped & 13th Month Payslip Modal */}
      <PayslipModal cutoffSlip={selectedSlip} onClose={() => setSelectedSlip(null)} />

      {/* Branded Company ID Modal (Front & Back) */}
      <CompanyIdCardModal
        staff={companyIdOpen ? effectiveStaff : null}
        onClose={() => setCompanyIdOpen(false)}
      />

      {/* Camera Capture & 1x1 Cropper for Portrait */}
      <CameraCaptureModal
        open={refCamOpen}
        title="Capture 1×1 Company ID Portrait"
        onClose={() => setRefCamOpen(false)}
        onCapture={(photo) => {
          setRefCamOpen(false);
          setRawRefCropSource(photo);
        }}
      />
      <SquarePhotoCropperModal
        open={Boolean(rawRefCropSource)}
        sourceDataUrl={rawRefCropSource}
        title="Frame Your 1×1 Company ID Portrait"
        onCancel={() => setRawRefCropSource(null)}
        onConfirm={handleSaveReferencePhoto}
      />
    </div>
  );
};
