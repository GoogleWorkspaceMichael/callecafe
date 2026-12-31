import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, Copy, Download, Images, Loader2, Printer, ShieldAlert, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { canManageStoreCollage } from '../config/constants';
import { cipherService, photoStorage } from '../di/container';
import { todayManilaIso } from '../core/utils/deviceInfo';
import {
  getEffectiveStoreCollageTiles,
  subscribeStoreCollage,
  type StoreCollagePhoto
} from '../core/storage/StoreCollageStore';
import { resolvePunchPhotoUrl } from '../domain/attendance/ShiftLogHelper';
import { buildEmployeeQrPayload } from '../domain/attendance/QrAttendanceHelper';
import {
  evaluateStatutoryCompliance,
  formatCompanyIdName
} from '../domain/hr/EmployeeIdentityEngine';
import type { Staff } from '../types/database.types';
import { CalleCafeLogo } from './CalleCafeLogo';
import { QrCodeImage } from './QrCodeImage';
import { StoreCollageManagerModal } from './StoreCollageManagerModal';

export interface CompanyIdCardModalProps {
  staff: Staff | null;
  onClose: () => void;
}

const CLASSIC_SERIF = "Georgia, 'Times New Roman', serif";
const CLASSIC_MONO = "'JetBrains Mono', 'Courier New', monospace";
const SCRIPT_FONT = "'Allura', 'Brush Script MT', 'Snell Roundhand', cursive";

export const CompanyIdCardModal: React.FC<CompanyIdCardModalProps> = ({ staff, onClose }) => {
  const { user } = useAuth();
  const [idDisplayName, setIdDisplayName] = useState('');
  const [icePhone, setIcePhone] = useState('');
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [collageTiles, setCollageTiles] = useState<StoreCollagePhoto[]>(() => getEffectiveStoreCollageTiles());
  const [collageManagerOpen, setCollageManagerOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [copiedQr, setCopiedQr] = useState(false);
  const [mobileSide, setMobileSide] = useState<'both' | 'front' | 'back'>('both');
  const exportRef = useRef<HTMLDivElement | null>(null);

  const canEditCollage = canManageStoreCollage(user?.role);

  const employeeQrPayload = useMemo(
    () => (staff ? buildEmployeeQrPayload(staff.emp_id) : ''),
    [staff?.emp_id]
  );

  useEffect(() => {
    setCollageTiles(getEffectiveStoreCollageTiles());
    return subscribeStoreCollage(() => setCollageTiles(getEffectiveStoreCollageTiles()));
  }, []);

  useEffect(() => {
    if (!staff) {
      setIdDisplayName('');
      setIcePhone('');
      setPhotoUrl(null);
      return;
    }

    let cancelled = false;
    setExportError(null);
    setCopiedQr(false);
    setMobileSide('both');

    Promise.all([
      cipherService.resolvePlain(staff.name),
      staff.first_name ? cipherService.resolvePlain(staff.first_name) : Promise.resolve(''),
      staff.middle_name ? cipherService.resolvePlain(staff.middle_name) : Promise.resolve(''),
      staff.last_name ? cipherService.resolvePlain(staff.last_name) : Promise.resolve(''),
      staff.emergency_contact_phone ? cipherService.resolvePlain(staff.emergency_contact_phone) : Promise.resolve('')
    ]).then(([plainFull, first, middle, last, plainIcePhone]) => {
      if (cancelled) return;
      const formatted = formatCompanyIdName({
        firstName: first,
        middleName: middle,
        lastName: last,
        fallbackFullName: plainFull
      });
      setIdDisplayName(formatted || plainFull || staff.emp_id);
      setIcePhone(plainIcePhone || '');
    });

    const storage = photoStorage;
    const signPath = storage ? (path: string) => storage.createSignedUrl(path, 180) : undefined;
    resolvePunchPhotoUrl(staff.reference_photo, signPath).then((url) => {
      if (!cancelled) setPhotoUrl(url);
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !collageManagerOpen) onClose();
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      cancelled = true;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [
    staff?.emp_id,
    staff?.name,
    staff?.first_name,
    staff?.middle_name,
    staff?.last_name,
    staff?.emergency_contact_phone,
    staff?.reference_photo,
    collageManagerOpen,
    onClose
  ]);

  if (!staff) return null;

  const shownName = idDisplayName || formatCompanyIdName({ fallbackFullName: cipherService.decryptName(staff.name) }) || staff.emp_id;
  const initials = shownName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('') || 'CC';

  const hasRequiredPortrait = Boolean(photoUrl);
  const compliance = evaluateStatutoryCompliance(staff, todayManilaIso());
  const formatGovValue = (val: string | null | undefined): string => {
    if (val && val.trim()) return val;
    if (compliance.isOverdueHold) return 'Hold — Overdue';
    if (compliance.isWithinGrace) return `Pending (${compliance.daysRemaining}d left)`;
    return '—';
  };

  const copyEmployeeQr = async () => {
    try {
      await navigator.clipboard.writeText(employeeQrPayload);
      setCopiedQr(true);
      window.setTimeout(() => setCopiedQr(false), 2500);
    } catch {
      setExportError(`Employee QR payload: ${employeeQrPayload}`);
    }
  };

  const exportPdf = async () => {
    if (!exportRef.current || exporting || !hasRequiredPortrait) return;
    setMobileSide('both');
    setExporting(true);
    setExportError(null);
    try {
      await new Promise((resolve) => window.requestAnimationFrame(() => resolve(undefined)));
      const html2pdf = (await import('html2pdf.js')).default;
      const filename = `CalleCafe_CompanyID_${staff.emp_id}.pdf`;
      await html2pdf()
        .set({
          margin: 12,
          filename,
          image: { type: 'jpeg', quality: 0.98 },
          html2canvas: { scale: 2, useCORS: true, backgroundColor: '#FAF8F5' },
          jsPDF: { unit: 'px', format: [740, 560], orientation: 'landscape' }
        })
        .from(exportRef.current)
        .save();
    } catch {
      setExportError('Could not export PDF on this browser. Use Print / Save as PDF instead.');
    } finally {
      setExporting(false);
    }
  };

  const frontVisibilityClass =
    mobileSide === 'back' ? 'hidden md:flex print:flex' : 'flex';
  const backVisibilityClass =
    mobileSide === 'front' ? 'hidden md:flex print:flex' : 'flex';

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col h-[100dvh] w-full overflow-hidden bg-espresso/90 backdrop-blur-md print:static print:h-auto print:overflow-visible print:bg-white"
      role="dialog"
      aria-modal="true"
      aria-label="Official Calle Cafe Company ID Card"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {/* Non-Overlapping Fixed Top Toolbar (stays strictly above the scroll area) */}
      <div className="relative z-30 shrink-0 w-full bg-espresso border-b border-roast/60 px-3 sm:px-6 pt-3 pb-3 safe-pt shadow-lg print:hidden">
        <div className="mx-auto w-full max-w-4xl space-y-2.5 text-latte">
          {/* Row 1: Title + Pinned Close Button */}
          <div className="flex items-start justify-between gap-2.5">
            <div className="min-w-0 flex-1">
              <span className="font-heading text-sm sm:text-base font-bold truncate block">
                Official Calle Cafe Company ID Card
              </span>
              <span className="text-[11px] text-latte/70 block truncate">
                {shownName} · {staff.emp_id} · Front &amp; Back with Kiosk QR &amp; ICE
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close company ID"
              className="h-10 w-10 sm:h-11 sm:w-11 shrink-0 rounded-2xl bg-roast flex items-center justify-center text-latte hover:bg-caramel transition-colors"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Row 2: Compact Action Strip (clean horizontal wrap on mobile, zero collisions) */}
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            {canEditCollage && (
              <button
                type="button"
                onClick={() => setCollageManagerOpen(true)}
                className="inline-flex items-center justify-center gap-1.5 min-h-[40px] sm:min-h-[42px] px-3 sm:px-3.5 rounded-xl bg-roast text-latte text-xs font-semibold hover:bg-roast/80 transition-colors whitespace-nowrap shrink-0"
              >
                <Images className="h-3.5 w-3.5 text-caramel" />
                <span>Collage</span>
              </button>
            )}
            <button
              type="button"
              onClick={copyEmployeeQr}
              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] sm:min-h-[42px] px-3 sm:px-3.5 rounded-xl bg-roast text-latte text-xs font-semibold hover:bg-roast/80 transition-colors whitespace-nowrap shrink-0"
            >
              {copiedQr ? <Check className="h-3.5 w-3.5 text-emerald-300" /> : <Copy className="h-3.5 w-3.5 text-caramel" />}
              <span>{copiedQr ? 'QR Copied' : 'Copy QR'}</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              disabled={!hasRequiredPortrait}
              title={!hasRequiredPortrait ? 'Upload a 1×1 portrait photo before printing official ID' : 'Print Company ID'}
              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] sm:min-h-[42px] px-3 sm:px-3.5 rounded-xl bg-roast text-latte text-xs font-semibold hover:bg-roast/80 transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Printer className="h-3.5 w-3.5" /> Print
            </button>
            <button
              type="button"
              onClick={exportPdf}
              disabled={exporting || !hasRequiredPortrait}
              title={!hasRequiredPortrait ? 'Upload a 1×1 portrait photo before exporting official ID' : 'Export Company ID PDF'}
              className="btn-caramel min-h-[40px] sm:min-h-[42px] px-3.5 sm:px-4 py-1.5 rounded-xl text-xs whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
              <span>{exporting ? 'Exporting...' : 'PDF'}</span>
            </button>
          </div>

          {!hasRequiredPortrait && (
            <div className="rounded-xl border border-amber-400/40 bg-amber-950/60 px-3 py-2 flex items-center gap-2 text-[11px] sm:text-xs text-amber-100">
              <AlertTriangle className="h-4 w-4 text-amber-300 shrink-0" />
              <span>
                <strong>1×1 Photo Required:</strong> Upload or capture a 1×1 portrait in My Profile or Account Activation before printing or exporting.
              </span>
            </div>
          )}

          {/* Mobile Quick Side Focus */}
          <div className="flex w-full items-center gap-1.5 md:hidden">
            {(['both', 'front', 'back'] as const).map((side) => (
              <button
                key={side}
                type="button"
                onClick={() => setMobileSide(side)}
                className={`flex-1 min-h-[36px] rounded-xl text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  mobileSide === side
                    ? 'bg-caramel text-white'
                    : 'bg-roast/80 text-latte/80 hover:text-latte'
                }`}
              >
                {side === 'both' ? 'Front & Back' : side === 'front' ? 'Front Only' : 'Back (QR & ICE)'}
              </button>
            ))}
          </div>

          {exportError && (
            <p className="text-xs text-amber-200">{exportError}</p>
          )}
        </div>
      </div>

      {/* Isolated Scrollable Card Viewport (strictly below the toolbar — impossible to overlap header) */}
      <div className="relative z-10 flex-1 min-h-0 w-full overflow-y-auto overscroll-contain safe-pb print:overflow-visible">
        <div className="min-h-full w-full flex items-start md:items-center justify-center px-3 py-4 sm:p-8 print:p-0">
          <div
            ref={exportRef}
            className="payslip-print-area w-full max-w-[348px] md:max-w-none md:w-auto grid gap-5 sm:gap-6 md:grid-cols-2 items-stretch justify-items-center bg-[#FAF8F5] p-3 sm:p-7 rounded-3xl border border-stone-200 shadow-2xl print:shadow-none print:border-none print:grid-cols-2 print:max-w-none print:w-auto print:p-4"
          >
            {/* FRONT OF ID CARD */}
            <div
              className={`${frontVisibilityClass} isolate w-full max-w-[324px] sm:w-[324px] min-h-[488px] sm:h-[504px] print:w-[324px] print:h-[504px] rounded-[24px] overflow-hidden border-2 border-[#3D2516] bg-[#FAF8F5] flex-col justify-between shadow-lg`}
            >
              {/* Espresso Brand Header */}
              <div className="bg-[#1C0F0A] text-[#FAF8F5] px-4 sm:px-5 pt-4 pb-4 relative">
              <div className="mx-auto mb-2.5 h-2 w-14 rounded-full bg-[#3D2516] border border-[#C67C4E]/40" />
              <div className="flex items-center gap-2.5">
                <CalleCafeLogo variant="mark" tone="light" static sizeClass="h-12 w-[60px] shrink-0" />
                <div className="min-w-0">
                  <div
                    className="text-[29px] sm:text-[31px] leading-[0.95] text-[#F5ECE0] select-none"
                    style={{ fontFamily: SCRIPT_FONT }}
                  >
                    Calle Cafe
                  </div>
                  <div className="text-[8px] font-semibold tracking-[0.18em] uppercase text-[#C67C4E] mt-1">
                    by Don Gabriel Corporation
                  </div>
                </div>
              </div>
              <div className="mt-3 h-[2px] w-full bg-gradient-to-r from-[#C67C4E] via-[#F1E9DB]/50 to-transparent" />
            </div>

            {/* Front Middle Region: Blurred 2x2 Store Collage smoothly fading into solid Warm Cream */}
            <div className="relative px-5 sm:px-6 py-4 flex-1 flex flex-col items-center justify-center text-center overflow-hidden bg-[#FAF8F5]">
              {/* 2x2 Blurred Calle Cafe Store Photo Collage anchored to upper portrait half */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-[58%] grid grid-cols-2 grid-rows-2 scale-105 blur-[3px] opacity-80"
              >
                {collageTiles.map((tile) => (
                  <img
                    key={tile.id}
                    src={tile.src}
                    alt=""
                    className="h-full w-full object-cover"
                  />
                ))}
              </div>
              {/* Smooth Multi-Stop Cream Gradient Dissolve (zero patchy photo bleed behind name or details) */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  background:
                    'linear-gradient(180deg, rgba(250,248,245,0.22) 0%, rgba(250,248,245,0.68) 38%, rgba(250,248,245,0.97) 54%, #FAF8F5 62%, #FAF8F5 100%)'
                }}
              />

              <div className="relative z-10 w-full flex flex-col items-center">
                <div className="h-28 w-28 sm:h-32 sm:w-32 aspect-square rounded-2xl overflow-hidden border-[3px] border-[#C67C4E] ring-2 ring-[#FAF8F5] bg-[#F1E9DB] shadow-[0_10px_24px_rgba(28,15,10,0.18)] flex items-center justify-center">
                  {photoUrl ? (
                    <img
                      src={photoUrl}
                      alt={`1x1 ID portrait of ${shownName}`}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="text-center px-2">
                      <span className="font-heading text-3xl font-black text-[#3D2516]">{initials}</span>
                      <p className="text-[9px] font-bold uppercase tracking-wider text-amber-800 mt-1">
                        1×1 Required
                      </p>
                    </div>
                  )}
                </div>

                <h4 className="mt-3.5 font-heading text-lg sm:text-xl font-extrabold text-[#1C0F0A] leading-tight break-words max-w-full">
                  {shownName}
                </h4>
                <p className="mt-1 text-[11px] font-bold uppercase tracking-[2.2px] text-[#9A5328]">
                  {staff.role}
                </p>

                <div className="mt-3.5 w-full rounded-xl border border-[#3D2516]/15 bg-white px-3.5 py-2.5 text-xs divide-y divide-[#3D2516]/10 shadow-[0_2px_10px_rgba(28,15,10,0.05)]">
                  <div className="flex items-center justify-between gap-2 pb-1.5">
                    <span className="text-[#3D2516]/65 font-semibold shrink-0">Employee ID</span>
                    <span className="font-bold text-[#1C0F0A] tabular-nums" style={{ fontFamily: CLASSIC_MONO }}>
                      {staff.emp_id}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 py-1.5">
                    <span className="text-[#3D2516]/65 font-semibold shrink-0">Home Branch</span>
                    <span className="font-bold text-[#1C0F0A] text-right truncate">{staff.branch}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1.5">
                    <span className="text-[#3D2516]/65 font-semibold shrink-0">Status</span>
                    <span className="font-bold text-[#1C0F0A] text-right">
                      {staff.type === 'Part-Time' ? 'Part-Time' : 'Regular'}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Bottom Band */}
            <div className="bg-[#3D2516] text-[#F1E9DB] px-5 py-2.5 text-center relative z-10">
              <p className="text-[9px] font-bold tracking-[2.5px] uppercase text-[#F1E9DB]/90">
                Official Employee Identification
              </p>
            </div>
          </div>

          {/* BACK OF ID CARD */}
          <div
            className={`${backVisibilityClass} isolate w-full max-w-[324px] sm:w-[324px] min-h-[504px] sm:h-[504px] print:w-[324px] print:h-[504px] rounded-[24px] overflow-hidden border-2 border-[#3D2516] bg-[#FAF8F5] flex-col justify-between shadow-lg`}
          >
            {/* Clean Solid Espresso Top Strip (Lanyard Slot Only — zero text or Employee ID) */}
            <div className="bg-[#1C0F0A] px-5 pt-3.5 pb-3 shrink-0">
              <div className="mx-auto h-2 w-14 rounded-full bg-[#3D2516] border border-[#C67C4E]/45" />
              <div className="mt-2.5 h-[2px] w-full bg-gradient-to-r from-transparent via-[#C67C4E]/75 to-transparent" />
            </div>

            {/* Personal Kiosk QR + ICE + Statutory Numbers */}
            <div className="px-4 sm:px-5 py-3 flex-1 flex flex-col justify-between gap-2.5 text-xs text-[#1C0F0A]">
              <div className="space-y-2.5">
                {/* Signed Employee Identity QR */}
                <div className="rounded-xl border border-[#3D2516]/15 bg-white p-2.5 flex items-center gap-2.5">
                  <div className="rounded-lg border border-stone-200 p-1 bg-white shrink-0">
                    <QrCodeImage
                      value={employeeQrPayload}
                      size={68}
                      alt={`Kiosk attendance QR for ${shownName}`}
                    />
                  </div>
                  <div className="min-w-0 flex-1 text-left space-y-0.5">
                    <p className="text-[9px] font-bold uppercase tracking-wider text-[#C67C4E]">
                      Personal Kiosk QR
                    </p>
                    <p className="text-[11px] font-bold text-[#1C0F0A] leading-tight line-clamp-1">
                      {shownName}
                    </p>
                    <p className="text-[9px] text-[#3D2516]/75 leading-snug">
                      Scan at the Store Kiosk for Time In, Break, and Time Out.
                    </p>
                  </div>
                </div>

                {/* In Case of Emergency (ICE) */}
                <div className="rounded-xl border border-[#9A5328]/30 bg-amber-50/70 px-3 py-2 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-wider text-[#9A5328]">
                      <ShieldAlert className="h-3 w-3" /> In Case of Emergency (ICE)
                    </span>
                    {staff.emergency_contact_relation && (
                      <span className="text-[9.5px] font-semibold text-[#3D2516]/70">
                        {staff.emergency_contact_relation}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[10.5px]">
                    <span className="font-bold text-[#1C0F0A] truncate">
                      {staff.emergency_contact_name || 'Not yet provided'}
                    </span>
                    <span className="font-bold text-[#1C0F0A] tabular-nums shrink-0" style={{ fontFamily: CLASSIC_MONO }}>
                      {icePhone || '—'}
                    </span>
                  </div>
                </div>

                {/* Statutory Numbers */}
                <div className="rounded-xl border border-[#3D2516]/15 bg-white px-3 py-2 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold text-[#3D2516]/65 shrink-0">SSS No.</span>
                    <span
                      className={`font-bold tabular-nums text-[10px] text-right truncate ${
                        !staff.sss_number && compliance.isOverdueHold ? 'text-red-700' : ''
                      }`}
                      style={{ fontFamily: CLASSIC_MONO }}
                    >
                      {formatGovValue(staff.sss_number)}
                    </span>
                  </div>
                  <div className="border-t border-stone-100" />
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold text-[#3D2516]/65 shrink-0">PhilHealth</span>
                    <span
                      className={`font-bold tabular-nums text-[10px] text-right truncate ${
                        !staff.philhealth_number && compliance.isOverdueHold ? 'text-red-700' : ''
                      }`}
                      style={{ fontFamily: CLASSIC_MONO }}
                    >
                      {formatGovValue(staff.philhealth_number)}
                    </span>
                  </div>
                  <div className="border-t border-stone-100" />
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold text-[#3D2516]/65 shrink-0">Pag-IBIG</span>
                    <span
                      className={`font-bold tabular-nums text-[10px] text-right truncate ${
                        !staff.pagibig_number && compliance.isOverdueHold ? 'text-red-700' : ''
                      }`}
                      style={{ fontFamily: CLASSIC_MONO }}
                    >
                      {formatGovValue(staff.pagibig_number)}
                    </span>
                  </div>
                  <div className="border-t border-stone-100" />
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold text-[#3D2516]/65 shrink-0">TIN</span>
                    <span
                      className="font-bold tabular-nums text-[10px] text-right truncate"
                      style={{ fontFamily: CLASSIC_MONO }}
                    >
                      {staff.tin_number?.trim() ? staff.tin_number : 'Pending BIR'}
                    </span>
                  </div>
                </div>

                {/* Hired & Branch */}
                <div className="rounded-xl border border-[#3D2516]/15 bg-[#F1E9DB]/55 px-3 py-1.5 flex items-start justify-between gap-2 text-[10px]">
                  <span className="text-[#3D2516]/65 font-semibold shrink-0">Hired · Branch</span>
                  <span className="font-bold tabular-nums text-right leading-tight break-words min-w-0">
                    {staff.hire_date || '—'} · {staff.branch}
                  </span>
                </div>
              </div>

              <div className="space-y-1 pt-0.5">
                <p className="text-[8.5px] leading-snug text-[#3D2516]/80 text-center">
                  Official property of <strong>Calle Cafe by Don Gabriel Corporation</strong>. Must be worn visibly while on duty.
                </p>

                <div className="pt-1 border-t border-dashed border-[#3D2516]/30 text-center">
                  <div
                    className="text-sm italic font-bold text-[#3D2516] leading-tight"
                    style={{ fontFamily: CLASSIC_SERIF }}
                  >
                    Don Gabriel
                  </div>
                  <p className="text-[8px] uppercase tracking-[1.8px] font-bold text-[#3D2516]/60 mt-0.5">
                    Authorized Signatory · Calle Cafe HR
                  </p>
                </div>
              </div>
            </div>

            {/* Clean Solid Espresso Bottom Finishing Strip (zero ERP/Verified/Employee ID clutter) */}
            <div className="bg-[#1C0F0A] h-4 w-full shrink-0" aria-hidden="true" />
          </div>
          </div>
        </div>
      </div>

      <StoreCollageManagerModal open={collageManagerOpen} onClose={() => setCollageManagerOpen(false)} />
    </div>
  );
};
