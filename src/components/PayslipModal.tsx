import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, CheckCircle2, Clock, Download, Gift, Loader2, Printer, X } from 'lucide-react';
import type { Timesheet } from '../types/database.types';
import { cipherService } from '../di/container';
import { formatManilaTime } from '../core/utils/timeFormat';
import {
  buildSingleShiftPayslipSummary,
  type CutoffPayslipSummary
} from '../domain/payroll/CutoffPayslipHelper';
import { CalleCafeLogo } from './CalleCafeLogo';

interface PayslipModalProps {
  timesheet?: Timesheet | null;
  cutoffSlip?: CutoffPayslipSummary | null;
  daysPresent?: number;
  daysAbsent?: number;
  daysLate?: number;
  onClose: () => void;
}

const fmt = (n: number) =>
  `PHP ${n.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const PayslipModal: React.FC<PayslipModalProps> = ({
  timesheet,
  cutoffSlip,
  daysPresent,
  daysAbsent = 0,
  daysLate,
  onClose
}) => {
  const pdfRef = useRef<HTMLDivElement | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const slip = useMemo<CutoffPayslipSummary | null>(() => {
    if (cutoffSlip) return cutoffSlip;
    if (timesheet) {
      return buildSingleShiftPayslipSummary(
        timesheet,
        cipherService.decryptName(timesheet.employee_name)
      );
    }
    return null;
  }, [cutoffSlip, timesheet]);

  useEffect(() => {
    if (!slip) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [slip, onClose]);

  if (!slip) return null;

  const isThirteenth = slip.kind === 'THIRTEENTH_MONTH';
  const isCutoff = slip.kind === 'CUTOFF';
  const displayName = cipherService.decryptName(slip.employeeName) || slip.empId;

  const computedDaysPresent = daysPresent ?? (isThirteenth ? 0 : Math.max(1, slip.shiftCount));
  const computedDaysLate =
    daysLate ?? slip.shifts.filter((s) => Number(s.late_deduct || 0) > 0).length;

  const regularPayReconciled = Math.max(
    0,
    Math.round(
      (slip.grossPay - slip.otPay - slip.ndPay - slip.allowance - slip.deploymentAllowance) * 100
    ) / 100
  );
  const lateTotal = Math.round((slip.lateDeduct + slip.undertimeDeduct) * 100) / 100;
  const totalHours = (slip.regHrs + slip.otHrs).toFixed(2);
  const singleShiftTimeRange =
    slip.shifts.length === 1 && !isThirteenth
      ? `${formatManilaTime(slip.shifts[0].time_in)} – ${formatManilaTime(slip.shifts[0].time_out)}`
      : null;

  const docTitle = isThirteenth
    ? '13TH MONTH PAYSLIP'
    : isCutoff
      ? 'OFFICIAL PAYSLIP'
      : 'OFFICIAL SHIFT PAYSLIP';

  const exportPdf = async () => {
    if (!pdfRef.current || exporting) return;
    setExporting(true);
    setExportError(null);
    try {
      const html2pdf = (await import('html2pdf.js')).default;
      const slug = isThirteenth
        ? `13thMonth_${slip.thirteenthMonthYear ?? slip.sortDate.slice(0, 4)}`
        : `${slip.periodStart}_to_${slip.periodEnd}`;
      const filename = `CalleCafe_Payslip_${slip.empId}_${slug}.pdf`;
      const worker = html2pdf()
        .set({
          margin: 0,
          filename,
          image: { type: 'jpeg', quality: 0.98 },
          html2canvas: { scale: 2, useCORS: true, windowWidth: 816 },
          jsPDF: { unit: 'px', format: [816, 1056], orientation: 'portrait' }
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

  return (
    <div
      className="fixed inset-0 z-50 flex h-[100dvh] flex-col overflow-hidden bg-[#120A07]/85 backdrop-blur-md print:static print:h-auto print:bg-white"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {/* Isolated non-overlapping toolbar */}
      <div className="shrink-0 w-full bg-[#1C0F0A] border-b border-white/10 px-3 sm:px-6 py-3 safe-pt print:hidden">
        <div className="mx-auto flex w-full max-w-4xl items-center justify-between gap-2 text-latte">
          <div className="min-w-0">
            <p className="font-heading text-sm sm:text-base font-bold text-[#FAF8F5] truncate">
              {isThirteenth ? '13th Month Pay Statement' : 'Official Payslip'}
            </p>
            <p className="text-[11px] text-latte/70 truncate">{slip.periodLabel}</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 rounded-xl bg-white/10 text-[#FAF8F5] text-xs font-semibold hover:bg-white/15 transition-colors whitespace-nowrap"
            >
              <Printer className="h-4 w-4" />
              <span className="hidden sm:inline">Print</span>
            </button>
            <button
              type="button"
              onClick={exportPdf}
              disabled={exporting}
              className="btn-caramel min-h-[40px] px-3.5 py-2 text-xs whitespace-nowrap"
            >
              {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              <span>{exporting ? 'Preparing...' : 'Export PDF'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close payslip"
              className="h-10 w-10 shrink-0 rounded-xl bg-white/10 text-[#FAF8F5] flex items-center justify-center hover:bg-caramel transition-colors"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>
        {exportError && (
          <p className="mx-auto mt-2 max-w-4xl text-xs text-amber-200">{exportError}</p>
        )}
      </div>

      {/* Scrollable modern payslip document */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-6 py-4 sm:py-6 safe-pb print:overflow-visible print:p-0">
        <article className="payslip-print-area mx-auto w-full max-w-4xl overflow-hidden rounded-2xl border border-[#E5D9CA] bg-white text-[#1C0F0A] shadow-2xl print:max-w-none print:rounded-none print:border-0 print:shadow-none">
          {/* Branded Espresso Header */}
          <header className="bg-[#1C0F0A] text-[#FAF8F5] px-5 py-5 sm:px-8 sm:py-6 border-b-2 border-[#C67C4E]">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div className="flex items-center gap-3">
                <CalleCafeLogo variant="mark" tone="light" static sizeClass="h-11 w-14 shrink-0" />
                <div>
                  <div
                    className="text-3xl leading-none text-[#F5ECE0]"
                    style={{ fontFamily: "'Allura', 'Brush Script MT', cursive" }}
                  >
                    Calle Cafe
                  </div>
                  <p className="mt-1 text-[10px] font-semibold uppercase tracking-[0.22em] text-[#C67C4E]">
                    By Don Gabriel Corporation
                  </p>
                </div>
              </div>
              <div className="sm:text-right">
                <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.18em] text-[#E9B98A]">
                  {isThirteenth ? <Gift className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                  <span>{docTitle}</span>
                </div>
                <p className="mt-1 text-sm font-semibold text-[#FAF8F5]">{slip.periodLabel}</p>
                <p className="mt-0.5 text-[11px] text-[#F1E9DB]/70 tabular-nums">
                  Ref: {slip.id} · {slip.isPaid ? 'Released & Paid' : 'Pending Cutoff'}
                </p>
              </div>
            </div>
          </header>

          <div className="p-5 sm:p-8 space-y-6">
            {/* Employee & Attendance Summary */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <section className="rounded-xl border border-[#EAE0D4] bg-[#FAF8F5] p-4">
                <h3 className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#8A5A3B] mb-2.5">
                  Employee Details
                </h3>
                <dl className="space-y-1.5 text-xs sm:text-sm">
                  <div className="flex justify-between gap-3">
                    <dt className="text-stone-500">Full Name</dt>
                    <dd className="font-bold text-right text-[#1C0F0A]">{displayName}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-stone-500">Employee ID</dt>
                    <dd className="font-semibold text-right tabular-nums text-[#1C0F0A]">{slip.empId}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-stone-500">Role</dt>
                    <dd className="font-semibold text-right text-[#1C0F0A]">{slip.role}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-stone-500">Branch</dt>
                    <dd className="font-semibold text-right text-[#1C0F0A]">{slip.workedBranch}</dd>
                  </div>
                </dl>
              </section>

              <section className="rounded-xl border border-[#EAE0D4] bg-[#FAF8F5] p-4">
                <h3 className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#8A5A3B] mb-2.5">
                  {isThirteenth ? 'Distribution Details' : 'Period & Attendance Summary'}
                </h3>
                {isThirteenth ? (
                  <dl className="space-y-1.5 text-xs sm:text-sm">
                    <div className="flex justify-between gap-3">
                      <dt className="text-stone-500">Calendar Year</dt>
                      <dd className="font-bold text-right tabular-nums">FY {slip.thirteenthMonthYear ?? slip.sortDate.slice(0, 4)}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-stone-500">Release Date</dt>
                      <dd className="font-semibold text-right tabular-nums">{slip.periodStart}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-stone-500">Release Label</dt>
                      <dd className="font-semibold text-right">{slip.releaseNote || '13th Month Pay Distribution'}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-stone-500">Basis</dt>
                      <dd className="font-semibold text-right text-emerald-700">DOLE PD 851 (Statutory)</dd>
                    </div>
                  </dl>
                ) : (
                  <dl className="space-y-1.5 text-xs sm:text-sm">
                    <div className="flex justify-between gap-3">
                      <dt className="text-stone-500">Cutoff Window</dt>
                      <dd className="font-bold text-right tabular-nums">{slip.shortLabel}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-stone-500">Shifts / Days Present</dt>
                      <dd className="font-semibold text-right tabular-nums">
                        {computedDaysPresent} {computedDaysPresent === 1 ? 'shift' : 'shifts'}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-stone-500">Worked Hours</dt>
                      <dd className="font-semibold text-right tabular-nums">
                        {totalHours} hrs
                        {slip.otHrs > 0 ? ` (${slip.regHrs.toFixed(1)} reg + ${slip.otHrs.toFixed(1)} OT)` : ''}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-stone-500">{singleShiftTimeRange ? 'Shift Time' : 'Late / Absent'}</dt>
                      <dd className="font-semibold text-right tabular-nums">
                        {singleShiftTimeRange ? (
                          singleShiftTimeRange
                        ) : (
                          <span>
                            <span className={computedDaysLate > 0 ? 'text-rose-600' : ''}>{computedDaysLate} late</span>
                            {' · '}
                            <span className={daysAbsent > 0 ? 'text-rose-600' : ''}>{daysAbsent} absent</span>
                          </span>
                        )}
                      </dd>
                    </div>
                  </dl>
                )}
              </section>
            </div>

            {/* Earnings vs Deductions Hairline Ledger */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Earnings */}
              <section className="rounded-xl border border-[#EAE0D4] overflow-hidden">
                <div className="bg-[#FAF8F5] px-4 py-2.5 border-b border-[#EAE0D4] flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#3D2516]">
                    Earnings
                  </span>
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                    Amount (PHP)
                  </span>
                </div>
                <div className="divide-y divide-[#F1E9DB] px-4 text-xs sm:text-sm">
                  {isThirteenth ? (
                    <div className="flex items-center justify-between py-3 gap-2">
                      <div>
                        <p className="font-semibold text-[#1C0F0A]">13th Month Pay (PD 851)</p>
                        <p className="text-[11px] text-stone-500">{slip.releaseNote || 'Approved Finance release'}</p>
                      </div>
                      <span className="font-bold tabular-nums whitespace-nowrap">{fmt(slip.grossPay)}</span>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center justify-between py-2.5 gap-2">
                        <span className="text-stone-700">
                          Basic Shift Pay
                          <span className="ml-1.5 text-[11px] text-stone-400 tabular-nums">
                            ({slip.regHrs.toFixed(2)}h)
                          </span>
                        </span>
                        <span className="font-semibold tabular-nums whitespace-nowrap">
                          {fmt(regularPayReconciled)}
                        </span>
                      </div>
                      {slip.otPay > 0 && (
                        <div className="flex items-center justify-between py-2.5 gap-2">
                          <span className="text-stone-700">
                            Approved Overtime
                            <span className="ml-1.5 text-[11px] text-stone-400 tabular-nums">
                              ({slip.otHrs.toFixed(2)}h)
                            </span>
                          </span>
                          <span className="font-semibold tabular-nums whitespace-nowrap">{fmt(slip.otPay)}</span>
                        </div>
                      )}
                      {slip.ndPay > 0 && (
                        <div className="flex items-center justify-between py-2.5 gap-2">
                          <span className="text-stone-700">Night Differential (10%)</span>
                          <span className="font-semibold tabular-nums whitespace-nowrap">{fmt(slip.ndPay)}</span>
                        </div>
                      )}
                      {slip.allowance > 0 && (
                        <div className="flex items-center justify-between py-2.5 gap-2">
                          <span className="text-stone-700">Shift Allowance</span>
                          <span className="font-semibold tabular-nums whitespace-nowrap">{fmt(slip.allowance)}</span>
                        </div>
                      )}
                      {slip.deploymentAllowance > 0 && (
                        <div className="flex items-center justify-between py-2.5 gap-2">
                          <span className="text-stone-700">Travel Per Diem (Non-Tax)</span>
                          <span className="font-semibold tabular-nums whitespace-nowrap">
                            {fmt(slip.deploymentAllowance)}
                          </span>
                        </div>
                      )}
                    </>
                  )}
                  <div className="flex items-center justify-between py-3 gap-2 font-bold text-[#1C0F0A]">
                    <span>Gross Earnings</span>
                    <span className="tabular-nums whitespace-nowrap">{fmt(slip.grossPay)}</span>
                  </div>
                </div>
              </section>

              {/* Deductions */}
              <section className="rounded-xl border border-[#EAE0D4] overflow-hidden flex flex-col justify-between">
                <div>
                  <div className="bg-[#FAF8F5] px-4 py-2.5 border-b border-[#EAE0D4] flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#3D2516]">
                      Deductions
                    </span>
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                      Amount (PHP)
                    </span>
                  </div>
                  <div className="divide-y divide-[#F1E9DB] px-4 text-xs sm:text-sm">
                    {isThirteenth ? (
                      <div className="flex items-center justify-between py-3 gap-2">
                        <div>
                          <p className="font-medium text-stone-600">Statutory & Tax Withholding</p>
                          <p className="text-[11px] text-stone-400">Exempt up to PHP 90,000/yr under NIRC</p>
                        </div>
                        <span className="font-semibold tabular-nums whitespace-nowrap">{fmt(0)}</span>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center justify-between py-2.5 gap-2">
                          <span className="text-stone-700">SSS Contribution</span>
                          <span className="font-semibold tabular-nums whitespace-nowrap">{fmt(slip.sssDeduct)}</span>
                        </div>
                        <div className="flex items-center justify-between py-2.5 gap-2">
                          <span className="text-stone-700">PhilHealth (PHIC)</span>
                          <span className="font-semibold tabular-nums whitespace-nowrap">{fmt(slip.phicDeduct)}</span>
                        </div>
                        <div className="flex items-center justify-between py-2.5 gap-2">
                          <span className="text-stone-700">Pag-IBIG (HDMF)</span>
                          <span className="font-semibold tabular-nums whitespace-nowrap">{fmt(slip.hdmfDeduct)}</span>
                        </div>
                        <div className={`flex items-center justify-between py-2.5 gap-2 ${lateTotal > 0 ? 'text-rose-600' : 'text-stone-700'}`}>
                          <span>Late / Undertime</span>
                          <span className="font-semibold tabular-nums whitespace-nowrap">{fmt(lateTotal)}</span>
                        </div>
                      </>
                    )}
                    <div className="flex items-center justify-between py-3 gap-2 font-bold text-[#1C0F0A]">
                      <span>Total Deductions</span>
                      <span className="tabular-nums whitespace-nowrap">{fmt(slip.totalDeductions)}</span>
                    </div>
                  </div>
                </div>
              </section>
            </div>

            {/* Highlighted Net Take-Home Pay Banner */}
            <div className="rounded-2xl bg-[#1C0F0A] text-[#FAF8F5] px-5 py-4 sm:px-7 sm:py-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-l-4 border-[#C67C4E]">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#E9B98A]">
                  {isThirteenth ? 'Net 13th Month Payout' : 'Net Take-Home Pay'}
                </p>
                <p className="text-xs text-[#F1E9DB]/70 mt-0.5">
                  {isThirteenth
                    ? 'Dual Finance approved & released'
                    : `Gross ${fmt(slip.grossPay)} less ${fmt(slip.totalDeductions)} deductions`}
                </p>
              </div>
              <p className="font-heading text-2xl sm:text-3xl font-extrabold tracking-tight text-white tabular-nums">
                {fmt(slip.netPay)}
              </p>
            </div>

            {/* Itemized Shift Breakdown (for Cutoff-grouped payslips) */}
            {isCutoff && slip.shifts.length > 0 && (
              <section className="rounded-xl border border-[#EAE0D4] overflow-hidden">
                <div className="bg-[#FAF8F5] px-4 py-2.5 border-b border-[#EAE0D4] flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.15em] text-[#3D2516]">
                    <Calendar className="h-3.5 w-3.5 text-[#C67C4E]" />
                    Itemized Shifts in Cutoff ({slip.shifts.length})
                  </span>
                  <span className="inline-flex items-center gap-1 text-[11px] text-stone-500">
                    <Clock className="h-3 w-3" /> {totalHours} total hrs
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[#EAE0D4] text-left text-[10px] uppercase tracking-wider text-stone-500 bg-white">
                        <th className="py-2 px-3">Date</th>
                        <th className="py-2 px-3">Branch</th>
                        <th className="py-2 px-3">Time</th>
                        <th className="py-2 px-3 text-right">Hrs</th>
                        <th className="py-2 px-3 text-right">Gross</th>
                        <th className="py-2 px-3 text-right">Net</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F4EFE8]">
                      {slip.shifts.map((s) => (
                        <tr key={s.id} className="hover:bg-[#FAF8F5]/70">
                          <td className="py-2 px-3 font-semibold tabular-nums whitespace-nowrap">{s.date}</td>
                          <td className="py-2 px-3 text-stone-700">{s.worked_branch}</td>
                          <td className="py-2 px-3 text-stone-600 tabular-nums whitespace-nowrap">
                            {formatManilaTime(s.time_in)} – {formatManilaTime(s.time_out)}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums whitespace-nowrap">
                            {Number(s.reg_hrs).toFixed(1)}h{s.ot_approved && s.ot_hrs > 0 ? ` +${Number(s.ot_hrs).toFixed(1)}` : ''}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums whitespace-nowrap">{fmt(s.gross_pay)}</td>
                          <td className="py-2 px-3 text-right font-semibold tabular-nums whitespace-nowrap">{fmt(s.net_pay)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {/* Footer */}
            <footer className="border-t border-[#EAE0D4] pt-4 text-center space-y-1">
              <p className="text-[11px] font-semibold text-[#3D2516]">
                System-generated official payroll statement — Calle Cafe by Don Gabriel Corporation.
              </p>
              <p className="text-[10px] text-stone-500">
                No signature is required. Please report any payroll discrepancies to HR or Finance within 3 business days.
              </p>
            </footer>
          </div>
        </article>
      </div>

      {/* Off-screen fixed-width PDF template for crisp Export PDF across mobile & desktop */}
      <div
        aria-hidden="true"
        className="fixed -left-[10000px] top-0 pointer-events-none select-none print:hidden"
      >
        <div
          ref={pdfRef}
          style={{
            width: 816,
            minHeight: 1056,
            background: '#FFFFFF',
            color: '#1C0F0A',
            fontFamily: "Inter, 'Helvetica Neue', Arial, sans-serif",
            boxSizing: 'border-box',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between'
          }}
        >
          <div>
            {/* PDF Header */}
            <div
              style={{
                background: '#1C0F0A',
                color: '#FAF8F5',
                padding: '28px 36px',
                borderBottom: '3px solid #C67C4E',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center'
              }}
            >
              <div>
                <div style={{ fontFamily: "Georgia, 'Times New Roman', serif", fontSize: 30, fontWeight: 700, color: '#F5ECE0', lineHeight: 1.05 }}>
                  Calle Cafe
                </div>
                <div style={{ fontSize: 10, letterSpacing: 3, color: '#C67C4E', fontWeight: 700, marginTop: 4 }}>
                  BY DON GABRIEL CORPORATION
                </div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 2.5, color: '#E9B98A' }}>
                  {docTitle}
                </div>
                <div style={{ fontSize: 14, fontWeight: 700, color: '#FAF8F5', marginTop: 4 }}>
                  {slip.periodLabel}
                </div>
                <div style={{ fontSize: 10, color: 'rgba(241,233,219,0.75)', marginTop: 2 }}>
                  Ref: {slip.id} · {slip.isPaid ? 'Released & Paid' : 'Pending Cutoff'}
                </div>
              </div>
            </div>

            {/* PDF Body */}
            <div style={{ padding: '28px 36px' }}>
              <div style={{ display: 'flex', gap: 16, marginBottom: 22 }}>
                <div style={{ flex: 1, background: '#FAF8F5', border: '1px solid #EAE0D4', borderRadius: 10, padding: 14, fontSize: 12, lineHeight: 1.8 }}>
                  <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: 1.8, color: '#8A5A3B', marginBottom: 6 }}>EMPLOYEE DETAILS</div>
                  <div>Name: <strong>{displayName}</strong></div>
                  <div>Employee ID: <strong>{slip.empId}</strong></div>
                  <div>Role: <strong>{slip.role}</strong></div>
                  <div>Branch: <strong>{slip.workedBranch}</strong></div>
                </div>
                <div style={{ flex: 1, background: '#FAF8F5', border: '1px solid #EAE0D4', borderRadius: 10, padding: 14, fontSize: 12, lineHeight: 1.8 }}>
                  <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: 1.8, color: '#8A5A3B', marginBottom: 6 }}>
                    {isThirteenth ? 'DISTRIBUTION DETAILS' : 'PERIOD & ATTENDANCE'}
                  </div>
                  {isThirteenth ? (
                    <>
                      <div>Calendar Year: <strong>FY {slip.thirteenthMonthYear ?? slip.sortDate.slice(0, 4)}</strong></div>
                      <div>Release Date: <strong>{slip.periodStart}</strong></div>
                      <div>Label: <strong>{slip.releaseNote || '13th Month Pay Distribution'}</strong></div>
                      <div>Basis: <strong style={{ color: '#047857' }}>DOLE PD 851 (Statutory)</strong></div>
                    </>
                  ) : (
                    <>
                      <div>Cutoff Window: <strong>{slip.shortLabel}</strong></div>
                      <div>Shifts Present: <strong>{computedDaysPresent}</strong></div>
                      <div>Total Hours: <strong>{totalHours} hrs</strong></div>
                      <div>{singleShiftTimeRange ? `Time: ${singleShiftTimeRange}` : `Late: ${computedDaysLate} · Absent: ${daysAbsent}`}</div>
                    </>
                  )}
                </div>
              </div>

              {/* PDF Ledger */}
              <div style={{ display: 'flex', gap: 18, marginBottom: 22 }}>
                <div style={{ flex: 1, border: '1px solid #EAE0D4', borderRadius: 10, overflow: 'hidden' }}>
                  <div style={{ background: '#FAF8F5', padding: '9px 14px', borderBottom: '1px solid #EAE0D4', fontSize: 11, fontWeight: 800, letterSpacing: 1.6, color: '#3D2516' }}>
                    EARNINGS
                  </div>
                  <div style={{ padding: '10px 14px', fontSize: 12, lineHeight: 2 }}>
                    {isThirteenth ? (
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span>13th Month Pay (PD 851)</span>
                        <strong>{fmt(slip.grossPay)}</strong>
                      </div>
                    ) : (
                      <>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span>Basic Shift Pay ({slip.regHrs.toFixed(2)}h)</span>
                          <span>{fmt(regularPayReconciled)}</span>
                        </div>
                        {slip.otPay > 0 && (
                          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                            <span>Approved Overtime ({slip.otHrs.toFixed(2)}h)</span>
                            <span>{fmt(slip.otPay)}</span>
                          </div>
                        )}
                        {slip.ndPay > 0 && (
                          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                            <span>Night Differential (10%)</span>
                            <span>{fmt(slip.ndPay)}</span>
                          </div>
                        )}
                        {slip.allowance > 0 && (
                          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                            <span>Shift Allowance</span>
                            <span>{fmt(slip.allowance)}</span>
                          </div>
                        )}
                        {slip.deploymentAllowance > 0 && (
                          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                            <span>Travel Per Diem (Non-Tax)</span>
                            <span>{fmt(slip.deploymentAllowance)}</span>
                          </div>
                        )}
                      </>
                    )}
                    <div style={{ borderTop: '1px solid #EAE0D4', marginTop: 6, paddingTop: 6, display: 'flex', justifyContent: 'space-between', fontWeight: 800 }}>
                      <span>Gross Earnings</span>
                      <span>{fmt(slip.grossPay)}</span>
                    </div>
                  </div>
                </div>

                <div style={{ flex: 1, border: '1px solid #EAE0D4', borderRadius: 10, overflow: 'hidden' }}>
                  <div style={{ background: '#FAF8F5', padding: '9px 14px', borderBottom: '1px solid #EAE0D4', fontSize: 11, fontWeight: 800, letterSpacing: 1.6, color: '#3D2516' }}>
                    DEDUCTIONS
                  </div>
                  <div style={{ padding: '10px 14px', fontSize: 12, lineHeight: 2 }}>
                    {isThirteenth ? (
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span>Statutory / Tax Withholding</span>
                        <span>{fmt(0)}</span>
                      </div>
                    ) : (
                      <>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span>SSS Contribution</span>
                          <span>{fmt(slip.sssDeduct)}</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span>PhilHealth (PHIC)</span>
                          <span>{fmt(slip.phicDeduct)}</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span>Pag-IBIG (HDMF)</span>
                          <span>{fmt(slip.hdmfDeduct)}</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', color: lateTotal > 0 ? '#dc2626' : '#1C0F0A' }}>
                          <span>Late / Undertime</span>
                          <span>{fmt(lateTotal)}</span>
                        </div>
                      </>
                    )}
                    <div style={{ borderTop: '1px solid #EAE0D4', marginTop: 6, paddingTop: 6, display: 'flex', justifyContent: 'space-between', fontWeight: 800 }}>
                      <span>Total Deductions</span>
                      <span>{fmt(slip.totalDeductions)}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* PDF Net Pay Banner */}
              <div
                style={{
                  background: '#1C0F0A',
                  color: '#FAF8F5',
                  borderRadius: 12,
                  borderLeft: '5px solid #C67C4E',
                  padding: '16px 22px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: isCutoff && slip.shifts.length > 0 ? 22 : 0
                }}
              >
                <div>
                  <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: 2, color: '#E9B98A' }}>
                    {isThirteenth ? 'NET 13TH MONTH PAYOUT' : 'NET TAKE-HOME PAY'}
                  </div>
                  <div style={{ fontSize: 11, color: 'rgba(241,233,219,0.75)', marginTop: 2 }}>
                    {isThirteenth ? 'Dual Finance approved & released' : `Gross ${fmt(slip.grossPay)} less ${fmt(slip.totalDeductions)} deductions`}
                  </div>
                </div>
                <div style={{ fontSize: 24, fontWeight: 800, color: '#FFFFFF' }}>{fmt(slip.netPay)}</div>
              </div>

              {/* PDF Shift Breakdown */}
              {isCutoff && slip.shifts.length > 0 && (
                <div style={{ border: '1px solid #EAE0D4', borderRadius: 10, overflow: 'hidden' }}>
                  <div style={{ background: '#FAF8F5', padding: '8px 14px', borderBottom: '1px solid #EAE0D4', fontSize: 10, fontWeight: 800, letterSpacing: 1.5, color: '#3D2516' }}>
                    ITEMIZED SHIFTS IN CUTOFF ({slip.shifts.length})
                  </div>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11 }}>
                    <thead>
                      <tr style={{ borderBottom: '1px solid #EAE0D4', color: '#78716C', textAlign: 'left' }}>
                        <th style={{ padding: '7px 12px' }}>Date</th>
                        <th style={{ padding: '7px 12px' }}>Branch</th>
                        <th style={{ padding: '7px 12px' }}>Time</th>
                        <th style={{ padding: '7px 12px', textAlign: 'right' }}>Hrs</th>
                        <th style={{ padding: '7px 12px', textAlign: 'right' }}>Gross</th>
                        <th style={{ padding: '7px 12px', textAlign: 'right' }}>Net</th>
                      </tr>
                    </thead>
                    <tbody>
                      {slip.shifts.map((s) => (
                        <tr key={s.id} style={{ borderBottom: '1px solid #F4EFE8' }}>
                          <td style={{ padding: '6px 12px', fontWeight: 600 }}>{s.date}</td>
                          <td style={{ padding: '6px 12px' }}>{s.worked_branch}</td>
                          <td style={{ padding: '6px 12px' }}>{formatManilaTime(s.time_in)} – {formatManilaTime(s.time_out)}</td>
                          <td style={{ padding: '6px 12px', textAlign: 'right' }}>{Number(s.reg_hrs).toFixed(1)}h</td>
                          <td style={{ padding: '6px 12px', textAlign: 'right' }}>{fmt(s.gross_pay)}</td>
                          <td style={{ padding: '6px 12px', textAlign: 'right', fontWeight: 700 }}>{fmt(s.net_pay)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          <div style={{ padding: '16px 36px 26px', borderTop: '1px solid #EAE0D4', textAlign: 'center' }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: '#3D2516' }}>
              System-generated official payroll statement — Calle Cafe by Don Gabriel Corporation.
            </div>
            <div style={{ fontSize: 10, color: '#78716C', marginTop: 3 }}>
              No signature is required. Please report any payroll discrepancies to HR or Finance within 3 business days.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
