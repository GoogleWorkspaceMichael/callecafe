import React, { useEffect, useState } from 'react';
import { AlertTriangle, Clock, X } from 'lucide-react';
import { formatManilaTime } from '../core/utils/timeFormat';

export interface EarlyLogoutModalProps {
  open: boolean;
  employeeName: string;
  scheduledEndHHMM: string;
  formattedRemaining: string;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}

export const EarlyLogoutModal: React.FC<EarlyLogoutModalProps> = ({
  open,
  employeeName,
  scheduledEndHHMM,
  formattedRemaining,
  onCancel,
  onConfirm
}) => {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setReason('');
      setError(null);
    }
  }, [open]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = reason.trim();
    if (trimmed.length < 4) {
      setError('Please enter a brief reason before confirming early logout.');
      return;
    }
    onConfirm(trimmed);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-espresso/75 p-4 backdrop-blur-md"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="w-full max-w-md rounded-3xl bg-canvasLight text-espresso border border-stone-200 p-6 shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-2xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-heading text-base font-bold text-espresso">
                Early Shift Logout Confirmation
              </h3>
              <p className="text-xs text-roast/70 mt-0.5">{employeeName}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancel early logout"
            className="h-9 w-9 rounded-xl border border-stone-200 flex items-center justify-center text-roast/70 hover:text-espresso transition-colors shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="rounded-2xl border border-amber-200 bg-amber-50/80 px-4 py-3 space-y-1.5">
          <p className="text-sm font-bold text-espresso flex items-center gap-1.5 tabular-nums">
            <Clock className="h-4 w-4 text-caramel shrink-0" />
            You still have {formattedRemaining} remaining on your shift
          </p>
          <p className="text-xs text-roast/80 leading-relaxed tabular-nums">
            Scheduled shift ends at <strong className="text-espresso">{formatManilaTime(scheduledEndHHMM)}</strong>. Are you sure you want to log out early?
          </p>
        </div>

        <p className="text-xs text-roast/75 leading-relaxed">
          Your pay for today will be based strictly on the <strong className="text-espresso">actual hours rendered</strong> unless <strong className="text-espresso">2 approvals from Finance and/or HR</strong> grant full-day payment.
        </p>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label htmlFor="early-out-reason" className="block text-xs font-bold text-espresso mb-1">
              Reason for Early Logout <span className="text-red-600">*</span>
            </label>
            <textarea
              id="early-out-reason"
              rows={3}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (error) setError(null);
              }}
              placeholder="e.g., Medical emergency, manager cleared low traffic, family matter..."
              className="input-field py-2.5 text-sm"
              required
              autoFocus
            />
            {error && <p className="mt-1 text-xs font-semibold text-red-700">{error}</p>}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onCancel}
              className="btn-ghost text-xs min-h-[42px] px-4 whitespace-nowrap shrink-0"
            >
              Stay On Shift
            </button>
            <button
              type="submit"
              className="btn-caramel text-xs min-h-[42px] px-4 whitespace-nowrap shrink-0"
            >
              Confirm Early Logout
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
