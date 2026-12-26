import React, { useRef } from 'react';
import { Download, X } from 'lucide-react';
import type { Timesheet } from '../types/database.types';
import { cipherService } from '../di/container';

interface PayslipModalProps {
  timesheet: Timesheet | null;
  daysPresent?: number;
  daysAbsent?: number;
  daysLate?: number;
  onClose: () => void;
}

const fmt = (n: number) => `PHP ${n.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const PayslipModal: React.FC<PayslipModalProps> = ({
  timesheet,
  daysPresent = 1,
  daysAbsent = 0,
  daysLate = 0,
  onClose
}) => {
  const slipRef = useRef<HTMLDivElement | null>(null);
  if (!timesheet) return null;

  const displayName = cipherService.decryptName(timesheet.employee_name);
  const basePlusOt = Math.max(0, timesheet.gross_pay - timesheet.nd_pay - timesheet.allowance - timesheet.deployment_allowance);
  const totalDeduct = timesheet.sss_deduct + timesheet.phic_deduct + timesheet.hdmf_deduct + timesheet.late_deduct + timesheet.undertime_deduct;

  const exportPdf = async () => {
    if (!slipRef.current) return;
    const html2pdf = (await import('html2pdf.js')).default;
    const filename = `CalleCafe_Payslip_${timesheet.emp_id}_${timesheet.date}.pdf`;
    const worker = html2pdf()
      .set({
        margin: 0,
        filename,
        image: { type: 'jpeg', quality: 0.98 },
        html2canvas: { scale: 2, useCORS: true },
        jsPDF: { unit: 'px', format: [1056, 816], orientation: 'landscape' }
      })
      .from(slipRef.current);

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
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-espresso/85 backdrop-blur-md p-4 overflow-y-auto safe-pt safe-pb">
      <div className="mx-auto mb-3 flex w-full max-w-[1056px] items-center justify-between gap-2 text-latte">
        <span className="font-heading text-base font-bold">Official Payslip Preview</span>
        <div className="flex items-center gap-2">
          <button type="button" onClick={exportPdf} className="btn-caramel">
            <Download className="h-4 w-4" /> Export PDF
          </button>
          <button type="button" onClick={onClose} aria-label="Close payslip" className="h-11 w-11 rounded-2xl bg-roast flex items-center justify-center hover:bg-caramel transition-colors">
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      <div className="mx-auto w-full max-w-[1056px] overflow-x-auto pb-6">
        <div
          ref={slipRef}
          style={{
            width: 1056,
            height: 816,
            background: '#FAF8F5',
            border: '12px solid #3D2516',
            borderRadius: 12,
            padding: '40px 50px',
            fontFamily: "'Courier New', monospace",
            color: '#3D2516',
            boxSizing: 'border-box',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between'
          }}
        >
          {/* Header */}
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontFamily: 'Georgia, serif', fontSize: 38, fontWeight: 700, color: '#C67C4E', lineHeight: 1.05 }}>Calle Cafe</div>
            <div style={{ fontFamily: 'Arial, sans-serif', fontSize: 11, letterSpacing: 6, color: '#3D2516', marginTop: 4 }}>BY DON GABRIEL</div>
            <div style={{ fontSize: 18, fontWeight: 900, letterSpacing: 3, marginTop: 14 }}>OFFICIAL PAYSLIP</div>
          </div>

          {/* Info cards */}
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
              <div>Total Hours: <strong>{(timesheet.reg_hrs + timesheet.ot_hrs).toFixed(2)} hrs</strong></div>
              <div>Time: <strong>{timesheet.time_in} – {timesheet.time_out}</strong></div>
            </div>
          </div>

          {/* Ledger */}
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
              <div style={{ display: 'flex', justifyContent: 'space-between', color: timesheet.late_deduct + timesheet.undertime_deduct > 0 ? '#dc2626' : '#3D2516' }}>
                <span>☕ Lates/Under</span>
                <span>{fmt(timesheet.late_deduct + timesheet.undertime_deduct)}</span>
              </div>
              <div style={{ borderTop: '1px dashed #3D2516', margin: '8px 0' }} />
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 900 }}><span>☕ Total Deduct</span><span>{fmt(totalDeduct)}</span></div>
            </div>
          </div>

          {/* Net Pay Banner */}
          <div style={{ borderTop: '2px solid #3D2516', borderBottom: '2px solid #3D2516', padding: '18px 0', textAlign: 'center', fontSize: 28, fontWeight: 900 }}>
            NET PAY: {fmt(timesheet.net_pay)}
          </div>

          {/* Footer */}
          <div style={{ fontFamily: 'Arial, sans-serif', textAlign: 'center', lineHeight: 1.7 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: '#C67C4E' }}>☕ Brewed with hard work and dedication!</div>
            <div style={{ fontSize: 10, fontWeight: 700, color: '#1C0F0A' }}>This is a system-generated official payslip. No signature is required.</div>
            <div style={{ fontSize: 9, fontStyle: 'italic', color: '#666' }}>Report any discrepancies to HR/Finance within 3 business days.</div>
          </div>
        </div>
      </div>
    </div>
  );
};
