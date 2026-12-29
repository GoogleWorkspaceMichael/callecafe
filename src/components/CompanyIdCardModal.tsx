import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, Loader2, Printer, X } from 'lucide-react';
import { cipherService, photoStorage } from '../di/container';
import { resolvePunchPhotoUrl } from '../domain/attendance/ShiftLogHelper';
import { buildEmployeeQrPayload } from '../domain/attendance/QrAttendanceHelper';
import type { Staff } from '../types/database.types';
import { CalleCafeLogo } from './CalleCafeLogo';
import { QrCodeImage } from './QrCodeImage';

export interface CompanyIdCardModalProps {
  staff: Staff | null;
  onClose: () => void;
}

const CLASSIC_SERIF = "Georgia, 'Times New Roman', serif";
const CLASSIC_MONO = "'JetBrains Mono', 'Courier New', monospace";
const SCRIPT_FONT = "'Allura', 'Brush Script MT', 'Snell Roundhand', cursive";

export const CompanyIdCardModal: React.FC<CompanyIdCardModalProps> = ({ staff, onClose }) => {
  const [displayName, setDisplayName] = useState('');
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [copiedQr, setCopiedQr] = useState(false);
  const [mobileSide, setMobileSide] = useState<'both' | 'front' | 'back'>('both');
  const exportRef = useRef<HTMLDivElement | null>(null);

  const employeeQrPayload = useMemo(
    () => (staff ? buildEmployeeQrPayload(staff.emp_id) : ''),
    [staff?.emp_id]
  );

  useEffect(() => {
    if (!staff) {
      setDisplayName('');
      setPhotoUrl(null);
      return;
    }

    let cancelled = false;
    setExportError(null);
    setCopiedQr(false);
    setMobileSide('both');

    cipherService.resolvePlain(staff.name).then((plain) => {
      if (!cancelled) setDisplayName(plain);
    });

    const storage = photoStorage;
    const signPath = storage ? (path: string) => storage.createSignedUrl(path, 180) : undefined;
    resolvePunchPhotoUrl(staff.reference_photo, signPath).then((url) => {
      if (!cancelled) setPhotoUrl(url);
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      cancelled = true;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [staff?.emp_id, staff?.name, staff?.reference_photo, onClose]);

  if (!staff) return null;

  const shownName = displayName || cipherService.decryptName(staff.name) || staff.emp_id;
  const initials = shownName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('') || 'CC';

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
    if (!exportRef.current || exporting) return;
    setMobileSide('both');
    setExporting(true);
    setExportError(null);
    try {
      // Allow DOM to show both cards if user was focused on Front or Back on mobile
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
      className="fixed inset-0 z-50 flex flex-col bg-espresso/85 backdrop-blur-md overflow-y-auto safe-pt safe-pb"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {/* Top Toolbar */}
      <div className="sticky top-0 z-10 w-full bg-espresso/95 backdrop-blur-md border-b border-roast/60 px-3 sm:px-6 py-3 print:hidden">
        <div className="mx-auto flex w-full max-w-4xl flex-wrap items-center justify-between gap-2 text-latte">
          <div className="min-w-0 flex-1">
            <span className="font-heading text-sm sm:text-base font-bold truncate block">
              Official Calle Cafe Company ID Card
            </span>
            <span className="text-[11px] text-latte/70 block truncate">
              {shownName} · {staff.emp_id} · Front &amp; Back with Kiosk Identity QR
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={copyEmployeeQr}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 sm:px-3.5 rounded-2xl bg-roast text-latte text-xs font-semibold hover:bg-roast/80 transition-colors whitespace-nowrap shrink-0"
            >
              {copiedQr ? <Check className="h-4 w-4 text-emerald-300" /> : <Copy className="h-4 w-4 text-caramel" />}
              <span>{copiedQr ? 'QR Copied' : 'Copy QR'}</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 sm:px-3.5 rounded-2xl bg-roast text-latte text-xs font-semibold hover:bg-roast/80 transition-colors whitespace-nowrap shrink-0"
            >
              <Printer className="h-4 w-4" /> Print
            </button>
            <button
              type="button"
              onClick={exportPdf}
              disabled={exporting}
              className="btn-caramel min-h-[44px] px-3.5 sm:px-4 py-2 text-xs whitespace-nowrap shrink-0"
            >
              {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              <span>{exporting ? 'Exporting...' : 'PDF'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close company ID"
              className="h-11 w-11 shrink-0 rounded-2xl bg-roast flex items-center justify-center hover:bg-caramel transition-colors"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Mobile Quick Side Focus (Front / Back / Both) for easy Kiosk QR scanning */}
        <div className="mx-auto mt-2.5 flex w-full max-w-4xl items-center gap-1.5 md:hidden">
          {(['both', 'front', 'back'] as const).map((side) => (
            <button
              key={side}
              type="button"
              onClick={() => setMobileSide(side)}
              className={`flex-1 min-h-[38px] rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                mobileSide === side
                  ? 'bg-caramel text-white'
                  : 'bg-roast/80 text-latte/80 hover:text-latte'
              }`}
            >
              {side === 'both' ? 'Front & Back' : side === 'front' ? 'Front Only' : 'Back (QR)'}
            </button>
          ))}
        </div>

        {exportError && (
          <p className="mx-auto mt-2 max-w-4xl text-xs text-amber-200">{exportError}</p>
        )}
      </div>

      {/* Front + Back Printable Card Pair */}
      <div className="flex-1 flex items-start md:items-center justify-center p-2.5 sm:p-8 print:p-0">
        <div
          ref={exportRef}
          className="payslip-print-area w-full max-w-[356px] md:max-w-none md:w-auto grid gap-5 sm:gap-6 md:grid-cols-2 items-stretch justify-items-center bg-[#FAF8F5] p-3 sm:p-7 rounded-3xl border border-stone-200 shadow-2xl print:shadow-none print:border-none print:grid-cols-2 print:max-w-none print:w-auto print:p-4"
        >
          {/* FRONT OF ID CARD */}
          <div
            className={`${frontVisibilityClass} w-full max-w-[324px] sm:w-[324px] min-h-[488px] sm:h-[504px] print:w-[324px] print:h-[504px] rounded-[24px] overflow-hidden border-2 border-[#3D2516] bg-[#FAF8F5] flex-col justify-between shadow-lg`}
          >
            {/* Espresso Brand Header — matches Login Page Logo (Static for Print/PDF) */}
            <div className="bg-[#1C0F0A] text-[#FAF8F5] px-4 sm:px-5 pt-4 pb-4 relative">
              {/* Lanyard punch slot visual */}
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

            {/* Portrait + Employee Identity */}
            <div className="px-5 sm:px-6 py-4 flex-1 flex flex-col items-center justify-center text-center">
              <div className="h-28 w-28 sm:h-32 sm:w-32 rounded-2xl overflow-hidden border-[3px] border-[#C67C4E] bg-[#F1E9DB] shadow-md flex items-center justify-center">
                {photoUrl ? (
                  <img
                    src={photoUrl}
                    alt={`ID portrait of ${shownName}`}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="text-center">
                    <span className="font-heading text-3xl font-black text-[#3D2516]">{initials}</span>
                    <p className="text-[9px] font-semibold text-[#3D2516]/60 mt-0.5">No Photo Yet</p>
                  </div>
                )}
              </div>

              <h4 className="mt-3.5 sm:mt-4 font-heading text-lg sm:text-xl font-extrabold text-[#1C0F0A] leading-tight break-words max-w-full">
                {shownName}
              </h4>
              <p className="mt-1 text-xs font-bold uppercase tracking-[2px] text-[#C67C4E]">
                {staff.role}
              </p>

              <div className="mt-3.5 sm:mt-4 w-full rounded-xl border border-[#3D2516]/15 bg-[#F1E9DB]/65 px-3.5 py-2.5 text-xs space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#3D2516]/65 font-semibold shrink-0">Employee ID</span>
                  <span className="font-bold text-[#1C0F0A] tabular-nums" style={{ fontFamily: CLASSIC_MONO }}>
                    {staff.emp_id}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#3D2516]/65 font-semibold shrink-0">Home Branch</span>
                  <span className="font-bold text-[#1C0F0A] text-right truncate">{staff.branch}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#3D2516]/65 font-semibold shrink-0">Status</span>
                  <span className="font-bold text-[#1C0F0A] text-right">
                    {staff.type} · {staff.account_status}
                  </span>
                </div>
              </div>
            </div>

            {/* Bottom Caramel / Espresso Band */}
            <div className="bg-[#3D2516] text-[#F1E9DB] px-5 py-2.5 text-center">
              <p className="text-[9px] font-bold tracking-[2.5px] uppercase text-[#F1E9DB]/90">
                Official Employee Identification
              </p>
            </div>
          </div>

          {/* BACK OF ID CARD — Responsive non-clipping mobile layout + exact CR80 desktop/print size */}
          <div
            className={`${backVisibilityClass} w-full max-w-[324px] sm:w-[324px] min-h-[504px] sm:h-[504px] print:w-[324px] print:h-[504px] rounded-[24px] overflow-hidden border-2 border-[#3D2516] bg-[#FAF8F5] flex-col justify-between shadow-lg`}
          >
            {/* Back Top Accent */}
            <div className="bg-[#3D2516] text-[#FAF8F5] px-4 sm:px-5 pt-3 pb-2.5 shrink-0">
              <div className="mx-auto mb-2 h-2 w-14 rounded-full bg-[#1C0F0A] border border-[#C67C4E]/40" />
              <div className="flex items-center justify-between gap-2">
                <span className="text-[9.5px] sm:text-[10px] font-bold uppercase tracking-[1.6px] sm:tracking-[2px] text-[#C67C4E] truncate">
                  Kiosk QR &amp; Statutory Record
                </span>
                <span className="text-[10px] font-mono text-[#F1E9DB]/80 tabular-nums shrink-0">
                  {staff.emp_id}
                </span>
              </div>
            </div>

            {/* Personal Kiosk Identity QR + Statutory Numbers */}
            <div className="px-4 sm:px-5 py-3 flex-1 flex flex-col justify-between gap-2.5 text-xs text-[#1C0F0A]">
              <div className="space-y-2">
                {/* Signed Employee Identity QR Badge for Store Kiosk */}
                <div className="rounded-xl border border-[#3D2516]/15 bg-white p-2.5 flex items-center gap-2.5 sm:gap-3">
                  <div className="rounded-lg border border-stone-200 p-1 bg-white shrink-0">
                    <QrCodeImage
                      value={employeeQrPayload}
                      size={74}
                      alt={`Kiosk attendance QR for ${shownName}`}
                    />
                  </div>
                  <div className="min-w-0 flex-1 text-left space-y-0.5">
                    <p className="text-[9.5px] font-bold uppercase tracking-wider text-[#C67C4E]">
                      Personal Kiosk QR
                    </p>
                    <p className="text-[11px] font-bold text-[#1C0F0A] leading-tight line-clamp-1">
                      {shownName}
                    </p>
                    <p className="text-[9.5px] sm:text-[10px] text-[#3D2516]/75 leading-snug">
                      Scan at the Store Kiosk camera for fast Time In, Break, and Time Out.
                    </p>
                  </div>
                </div>

                {/* Statutory Numbers */}
                <div className="rounded-xl border border-[#3D2516]/15 bg-white px-3 py-2 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10.5px] font-semibold text-[#3D2516]/65 shrink-0">SSS No.</span>
                    <span
                      className="font-bold tabular-nums text-[10.5px] text-right truncate"
                      style={{ fontFamily: CLASSIC_MONO }}
                    >
                      {staff.sss_number || '—'}
                    </span>
                  </div>
                  <div className="border-t border-stone-100" />
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10.5px] font-semibold text-[#3D2516]/65 shrink-0">PhilHealth</span>
                    <span
                      className="font-bold tabular-nums text-[10.5px] text-right truncate"
                      style={{ fontFamily: CLASSIC_MONO }}
                    >
                      {staff.philhealth_number || '—'}
                    </span>
                  </div>
                  <div className="border-t border-stone-100" />
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10.5px] font-semibold text-[#3D2516]/65 shrink-0">Pag-IBIG</span>
                    <span
                      className="font-bold tabular-nums text-[10.5px] text-right truncate"
                      style={{ fontFamily: CLASSIC_MONO }}
                    >
                      {staff.pagibig_number || '—'}
                    </span>
                  </div>
                </div>

                {/* Hired & Branch — wraps safely on mobile without colliding */}
                <div className="rounded-xl border border-[#3D2516]/15 bg-[#F1E9DB]/50 px-3 py-2 flex items-start justify-between gap-2 text-[10.5px]">
                  <span className="text-[#3D2516]/65 font-semibold shrink-0">Hired · Branch</span>
                  <span className="font-bold tabular-nums text-right leading-tight break-words min-w-0">
                    {staff.hire_date || '—'} · {staff.branch}
                  </span>
                </div>
              </div>

              <div className="space-y-1.5 pt-1">
                <p className="text-[9px] leading-snug text-[#3D2516]/80 text-center">
                  Official property of <strong>Calle Cafe by Don Gabriel Corporation</strong>. Must be worn visibly while on duty. Non-transferable.
                </p>

                <div className="pt-1.5 border-t border-dashed border-[#3D2516]/30 text-center">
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

            {/* Bottom Verification Strip */}
            <div className="bg-[#1C0F0A] text-[#C67C4E] px-4 sm:px-5 py-2.5 flex items-center justify-between gap-2 text-[9px] font-mono tracking-wider shrink-0">
              <span>CALLE CAFE ERP</span>
              <span className="text-[#F1E9DB]/80 truncate">VERIFIED · {staff.emp_id}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
