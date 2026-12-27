import React, { useEffect, useRef, useState } from 'react';
import { Download, Loader2, Printer, X } from 'lucide-react';
import type { Timesheet } from '../types/database.types';
import { cipherService } from '../di/container';
import { formatManilaTime } from '../core/utils/timeFormat';

interface PayslipModalProps {
  timesheet: Timesheet | null;
  daysPresent?: number;
  daysAbsent?: number;
  daysLate?: number;
  onClose: () => void;
}

const fmt = (n: number) => `PHP ${n.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const CLASSIC_SERIF = "Georgia, 'Times New Roman', serif";
const CLASSIC_MONO = "'Courier New', Courier, monospace";
const CLASSIC_SANS = "Arial, Helvetica, sans-serif";

export const PayslipModal: React.FC<PayslipModalProps> = ({
  timesheet,
  daysPresent = 1,
  daysAbsent = 0,
  daysLate = 0,
  onClose
}) => {
  const pdfRef = useRef<HTMLDivElement | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  useEffect(() => {
    if (!timesheet) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [timesheet, onClose]);

  if (!timesheet) return null;

  const displayName = cipherService.decryptName(timesheet.employee_name);
  const basePlusOt = Math.max(0, timesheet.gross_pay - timesheet.nd_pay - timesheet.allowance - timesheet.deployment_allowance);
  const totalDeduct = timesheet.sss_deduct + timesheet.phic_deduct + timesheet.hdmf_deduct + timesheet.late_deduct + timesheet.undertime_deduct;
  const totalHours = (timesheet.reg_hrs + timesheet.ot_hrs).toFixed(2);
  const lateTotal = timesheet.late_deduct + timesheet.undertime_deduct;
  const timeRange = `${formatManilaTime(timesheet.time_in)} – ${formatManilaTime(timesheet.time_out)}`;

  const exportPdf = async () => {
    if (!pdfRef.current || exporting) return;
    setExporting(true);
    setExportError(null);
    try {
      const html2pdf = (await import('html2pdf.js')).default;
      const filename = `CalleCafe_Payslip_${timesheet.emp_id}_${timesheet.date}.pdf`;
      const worker = html2pdf()
        .set({
          margin: 0,
          filename,
          image: { type: 'jpeg', quality: 0.98 },
          html2canvas: { scale: 2, useCORS: true, windowWidth: 1056 },
          jsPDF: { unit: 'px', format: [1056, 816], orientation: 'landscape' }
        })
        .from(pdfRef.current);

      try {
        const blob: Blob = await worker.outputPdf('blob');
        const file = new File([blob], filename, { type: 'application/pdf' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: filename });
          return;
        }
        await worker.save();
      } catch {
        await worker.save();
      }
    } catch {
      setExportError('Could not generate PDF on this browser. Try Print / Save PDF instead.');
    } finally {
      setExporting(false);
    }
  };

  const printSlip = () => {
    window.print();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-espresso/85 backdrop-blur-md overflow-y-auto safe-pt safe-pb"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {/* Sticky touch-friendly controls bar across phone, tablet, and computer */}
      <div className="sticky top-0 z-10 w-full bg-espresso/95 backdrop-blur-md border-b border-roast/60 px-3 sm:px-6 py-3 print:hidden">
        <div className="mx-auto flex w-full max-w-[1056px] flex-wrap items-center justify-between gap-2 text-latte">
          <span className="font-heading text-sm sm:text-base font-bold truncate">Official Payslip Preview</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={printSlip}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 rounded-2xl bg-roast text-latte text-xs sm:text-sm font-semibold hover:bg-roast/80 transition-colors whitespace-nowrap shrink-0"
            >
              <Printer className="h-4 w-4" />
              <span className="hidden sm:inline">Print</span>
            </button>
            <button
              type="button"
              onClick={exportPdf}
              disabled={exporting}
              className="btn-caramel min-h-[44px] px-4 py-2 text-xs sm:text-sm whitespace-nowrap shrink-0"
            >
              {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              <span>{exporting ? 'Preparing...' : 'Export PDF'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close payslip"
              className="h-11 w-11 shrink-0 rounded-2xl bg-roast flex items-center justify-center hover:bg-caramel transition-colors"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>
        {exportError && (
          <p className="mx-auto mt-2 max-w-[1056px] text-xs text-amber-200">{exportError}</p>
        )}
      </div>

      {/* Responsive classic Calle Cafe payslip — fits phone, tablet, and desktop with zero sideways scrolling */}
      <div className="flex-1 w-full px-3 sm:px-6 py-4 sm:py-6 print:p-0">
        <article
          className="payslip-print-area mx-auto w-full max-w-[1056px] rounded-xl border-[8px] sm:border-[12px] border-[#3D2516] bg-[#FAF8F5] text-[#3D2516] px-4 py-6 sm:px-9 sm:py-8 md:px-[50px] md:py-[40px] shadow-roast space-y-6 md:space-y-7 print:border-[12px] print:shadow-none print:max-w-none print:rounded-none"
          style={{ fontFamily: CLASSIC_MONO }}
        >
          {/* Header */}
          <header className="text-center">
            <h2
              className="text-[32px] sm:text-[38px] font-bold text-[#C67C4E] leading-[1.05]"
              style={{ fontFamily: CLASSIC_SERIF }}
            >
              Calle Cafe
            </h2>
            <p
              className="text-[10px] sm:text-[11px] tracking-[6px] text-[#3D2516] mt-1"
              style={{ fontFamily: CLASSIC_SANS }}
            >
              BY DON GABRIEL
            </p>
            <p className="text-[16px] sm:text-[18px] font-black tracking-[3px] mt-3.5">
              OFFICIAL PAYSLIP
            </p>
          </header>

          {/* Info Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 sm:gap-5 text-[12px] sm:text-[13px] leading-[1.7]">
            <div className="rounded-lg border border-[#3D2516] p-3.5 break-words">
              <div className="font-bold tracking-[1px] mb-1">EMPLOYEE INFO</div>
              <div>ID: <strong className="tabular-nums">{timesheet.emp_id}</strong></div>
              <div>Name: <strong>{displayName}</strong></div>
              <div>Role: <strong>{timesheet.role}</strong></div>
              <div>Worked Branch: <strong>{timesheet.worked_branch}</strong></div>
              <div>Period: <strong className="tabular-nums">{timesheet.date}</strong></div>
            </div>
            <div className="rounded-lg border border-[#3D2516] p-3.5 break-words">
              <div className="font-bold tracking-[1px] mb-1">METRICS</div>
              <div>Days Present: <strong className="tabular-nums">{daysPresent}</strong></div>
              <div>Days Absent: <strong className={`tabular-nums ${daysAbsent > 0 ? 'text-red-600' : ''}`}>{daysAbsent}</strong></div>
              <div>Days Late: <strong className={`tabular-nums ${daysLate > 0 ? 'text-red-600' : ''}`}>{daysLate}</strong></div>
              <div>Total Hours: <strong className="tabular-nums">{totalHours} hrs</strong></div>
              <div>Time: <strong className="tabular-nums">{timeRange}</strong></div>
            </div>
          </div>

          {/* Ledger */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 md:gap-9 text-[13px] sm:text-[14px] leading-[2]">
            <section>
              <div className="font-black tracking-[2px] mb-1.5">EARNINGS</div>
              <div className="flex justify-between gap-2"><span>☕ Base + OT</span><span className="tabular-nums text-right whitespace-nowrap">{fmt(basePlusOt)}</span></div>
              {timesheet.nd_pay > 0 && (
                <div className="flex justify-between gap-2"><span>☕ Night Diff</span><span className="tabular-nums text-right whitespace-nowrap">{fmt(timesheet.nd_pay)}</span></div>
              )}
              <div className="flex justify-between gap-2"><span>☕ Allowances</span><span className="tabular-nums text-right whitespace-nowrap">{fmt(timesheet.allowance)}</span></div>
              {timesheet.deployment_allowance > 0 && (
                <div className="flex justify-between gap-2"><span>☕ Travel / Per Diem</span><span className="tabular-nums text-right whitespace-nowrap">{fmt(timesheet.deployment_allowance)}</span></div>
              )}
              <div className="border-t border-dashed border-[#3D2516] my-2" />
              <div className="flex justify-between gap-2 font-black"><span>☕ Gross Earn</span><span className="tabular-nums text-right whitespace-nowrap">{fmt(timesheet.gross_pay)}</span></div>
            </section>

            <section>
              <div className="font-black tracking-[2px] mb-1.5">DEDUCTIONS</div>
              <div className="flex justify-between gap-2"><span>☕ SSS</span><span className="tabular-nums text-right whitespace-nowrap">{fmt(timesheet.sss_deduct)}</span></div>
              <div className="flex justify-between gap-2"><span>☕ PhilHealth</span><span className="tabular-nums text-right whitespace-nowrap">{fmt(timesheet.phic_deduct)}</span></div>
              <div className="flex justify-between gap-2"><span>☕ Pag-IBIG</span><span className="tabular-nums text-right whitespace-nowrap">{fmt(timesheet.hdmf_deduct)}</span></div>
              <div className={`flex justify-between gap-2 ${lateTotal > 0 ? 'text-red-600' : ''}`}>
                <span>☕ Lates/Under</span>
                <span className="tabular-nums text-right whitespace-nowrap">{fmt(lateTotal)}</span>
              </div>
              <div className="border-t border-dashed border-[#3D2516] my-2" />
              <div className="flex justify-between gap-2 font-black"><span>☕ Total Deduct</span><span className="tabular-nums text-right whitespace-nowrap">{fmt(totalDeduct)}</span></div>
            </section>
          </div>

          {/* Net Pay Banner */}
          <div className="border-y-2 border-[#3D2516] py-[18px] text-center text-[22px] sm:text-[26px] md:text-[28px] font-black tabular-nums break-words">
            NET PAY: {fmt(timesheet.net_pay)}
          </div>

          {/* Footer */}
          <footer className="text-center leading-[1.7]" style={{ fontFamily: CLASSIC_SANS }}>
            <div className="text-[12px] sm:text-[13px] font-bold text-[#C67C4E]">☕ Brewed with hard work and dedication!</div>
            <div className="text-[10px] font-bold text-[#1C0F0A]">This is a system-generated official payslip. No signature is required.</div>
            <div className="text-[9px] italic text-stone-500">Report any discrepancies to HR/Finance within 3 business days.</div>
          </footer>
        </article>
      </div>

      {/* Off-screen fixed landscape template so Export PDF is identical from phone, tablet, or computer */}
      <div
        aria-hidden="true"
        className="fixed -left-[10000px] top-0 pointer-events-none select-none print:hidden"
      >
        <div
          ref={pdfRef}
          style={{
            width: 1056,
            height: 816,
            background: '#FAF8F5',
            border: '12px solid #3D2516',
            borderRadius: 12,
            padding: '40px 50px',
            fontFamily: CLASSIC_MONO,
            color: '#3D2516',
            boxSizing: 'border-box',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between'
          }}
        >
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontFamily: CLASSIC_SERIF, fontSize: 38, fontWeight: 700, color: '#C67C4E', lineHeight: 1.05 }}>Calle Cafe</div>
            <div style={{ fontFamily: CLASSIC_SANS, fontSize: 11, letterSpacing: 6, color: '#3D2516', marginTop: 4 }}>BY DON GABRIEL</div>
            <div style={{ fontSize: 18, fontWeight: 900, letterSpacing: 3, marginTop: 14 }}>OFFICIAL PAYSLIP</div>
          </div>

          <div style={{ display: 'flex', gap: 20 }}>
            <div style={{ flex: 1, border: '1px solid #3D2516', borderRadius: 8, padding: 14, fontSize: 13, lineHeight: 1.7 }}>
              <div style={{ fontWeight: 700, marginBottom: 4, letterSpacing: 1 }}>EMPLOYEE INFO</div>
              <div>ID: <strong>{timesheet.emp_id}</strong></div>
              <div>Name: <strong>{displayName}</strong></div>
              <div>Role: <strong>{timesheet.role}</strong></div>
              <div>Worked Branch: <strong>{timesheet.worked_branch}</strong></div>
              <div>Period: <strong>{timesheet.date}</strong></div>
            </div>
            <div style={{ flex: 1, border: '1px solid #3D2516', borderRadius: 8, padding: 14, fontSize: 13, lineHeight: 1.7 }}>
              <div style={{ fontWeight: 700, marginBottom: 4, letterSpacing: 1 }}>METRICS</div>
              <div>Days Present: <strong>{daysPresent}</strong></div>
              <div>Days Absent: <strong style={{ color: daysAbsent > 0 ? '#dc2626' : '#3D2516' }}>{daysAbsent}</strong></div>
              <div>Days Late: <strong style={{ color: daysLate > 0 ? '#dc2626' : '#3D2516' }}>{daysLate}</strong></div>
              <div>Total Hours: <strong>{totalHours} hrs</strong></div>
              <div>Time: <strong>{timeRange}</strong></div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 36, fontSize: 14, lineHeight: 2 }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 900, letterSpacing: 2, marginBottom: 6 }}>EARNINGS</div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>☕ Base + OT</span><span>{fmt(basePlusOt)}</span></div>
              {timesheet.nd_pay > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>☕ Night Diff</span><span>{fmt(timesheet.nd_pay)}</span></div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>☕ Allowances</span><span>{fmt(timesheet.allowance)}</span></div>
              {timesheet.deployment_allowance > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>☕ Travel / Per Diem</span><span>{fmt(timesheet.deployment_allowance)}</span></div>
              )}
              <div style={{ borderTop: '1px dashed #3D2516', margin: '8px 0' }} />
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 900 }}><span>☕ Gross Earn</span><span>{fmt(timesheet.gross_pay)}</span></div>
            </div>

            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 900, letterSpacing: 2, marginBottom: 6 }}>DEDUCTIONS</div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>☕ SSS</span><span>{fmt(timesheet.sss_deduct)}</span></div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>☕ PhilHealth</span><span>{fmt(timesheet.phic_deduct)}</span></div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>☕ Pag-IBIG</span><span>{fmt(timesheet.hdmf_deduct)}</span></div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: lateTotal > 0 ? '#dc2626' : '#3D2516' }}>
                <span>☕ Lates/Under</span>
                <span>{fmt(lateTotal)}</span>
              </div>
              <div style={{ borderTop: '1px dashed #3D2516', margin: '8px 0' }} />
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 900 }}><span>☕ Total Deduct</span><span>{fmt(totalDeduct)}</span></div>
            </div>
          </div>

          <div style={{ borderTop: '2px solid #3D2516', borderBottom: '2px solid #3D2516', padding: '18px 0', textAlign: 'center', fontSize: 28, fontWeight: 900 }}>
            NET PAY: {fmt(timesheet.net_pay)}
          </div>

          <div style={{ fontFamily: CLASSIC_SANS, textAlign: 'center', lineHeight: 1.7 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: '#C67C4E' }}>☕ Brewed with hard work and dedication!</div>
            <div style={{ fontSize: 10, fontWeight: 700, color: '#1C0F0A' }}>This is a system-generated official payslip. No signature is required.</div>
            <div style={{ fontSize: 9, fontStyle: 'italic', color: '#666' }}>Report any discrepancies to HR/Finance within 3 business days.</div>
          </div>
        </div>
      </div>
    </div>
  );
};
