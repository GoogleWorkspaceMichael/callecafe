import React, { useEffect, useState } from 'react';
import { AlertTriangle, ArrowRight, Ban, Camera, Maximize2, ShieldCheck, UserCheck, X } from 'lucide-react';
import { photoStorage, repos } from '../di/container';
import { PlainName } from '../core/crypto/PlainName';
import { formatManilaTime } from '../core/utils/timeFormat';
import { resolvePunchPhotoUrl } from '../domain/attendance/ShiftLogHelper';
import type { ApprovalRecord, ShiftLog } from '../types/database.types';

const QUICK_REASONS = [
  'Photo mismatch / Buddy punching',
  'Unverified or obscured punch photo',
  'Left post / Unauthorized absence',
  'Wrong branch or invalid clock-in'
] as const;

export interface PunchPhotoAuditModalProps {
  log: ShiftLog | null;
  referencePhoto?: string | null;
  canTagInvalid?: boolean;
  pendingInvalidation?: ApprovalRecord | null;
  submittingInvalidation?: boolean;
  onSubmitInvalidation?: (log: ShiftLog, reason: string) => Promise<void> | void;
  onOpenApprovals?: () => void;
  onClose: () => void;
}

export const PunchPhotoAuditModal: React.FC<PunchPhotoAuditModalProps> = ({
  log,
  referencePhoto,
  canTagInvalid = false,
  pendingInvalidation = null,
  submittingInvalidation = false,
  onSubmitInvalidation,
  onOpenApprovals,
  onClose
}) => {
  const [referenceUrl, setReferenceUrl] = useState<string | null>(null);
  const [hasRawReference, setHasRawReference] = useState(false);
  const [timeInUrl, setTimeInUrl] = useState<string | null>(null);
  const [timeOutUrl, setTimeOutUrl] = useState<string | null>(null);
  const [loadingPhotos, setLoadingPhotos] = useState(false);
  const [zoomed, setZoomed] = useState<{ label: string; url: string } | null>(null);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);

  useEffect(() => {
    if (!log) {
      setReferenceUrl(null);
      setHasRawReference(false);
      setTimeInUrl(null);
      setTimeOutUrl(null);
      setZoomed(null);
      setReason('');
      setReasonError(null);
      return;
    }

    let cancelled = false;
    setLoadingPhotos(true);
    setReason('');
    setReasonError(null);
    setZoomed(null);

    const storage = photoStorage;
    const signPath = storage
      ? (path: string) => storage.createSignedUrl(path, 120)
      : undefined;

    const loadAllPhotos = async () => {
      let rawRef: string | null = referencePhoto ?? null;
      if (referencePhoto === undefined) {
        try {
          const allStaff = await repos.staff.list();
          const matched = allStaff.find((s) => s.emp_id === log.emp_id);
          rawRef = matched?.reference_photo ?? null;
        } catch {
          rawRef = null;
        }
      }

      if (!cancelled) setHasRawReference(Boolean(rawRef));

      const [refUrl, inUrl, outUrl] = await Promise.all([
        resolvePunchPhotoUrl(rawRef, signPath),
        resolvePunchPhotoUrl(log.time_in_photo, signPath),
        resolvePunchPhotoUrl(log.time_out_photo, signPath)
      ]);

      if (cancelled) return;
      setReferenceUrl(refUrl);
      setTimeInUrl(inUrl);
      setTimeOutUrl(outUrl);
    };

    loadAllPhotos().finally(() => {
      if (!cancelled) setLoadingPhotos(false);
    });

    return () => {
      cancelled = true;
    };
  }, [log?.id, log?.emp_id, log?.time_in_photo, log?.time_out_photo, referencePhoto]);

  if (!log) return null;

  const workedBranch = log.punched_in_branch ?? log.branch;
  const outBranch = log.punched_out_branch ?? workedBranch;
  const breakLabel = log.break_start
    ? `${formatManilaTime(log.break_start)} – ${log.break_end ? formatManilaTime(log.break_end) : 'Active'}`
    : 'No break logged';

  const handleInvalidateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSubmitInvalidation) return;
    const trimmed = reason.trim();
    if (trimmed.length < 4) {
      setReasonError('Enter a clear audit reason (at least 4 characters) before submitting.');
      return;
    }
    setReasonError(null);
    await onSubmitInvalidation(log, trimmed);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-espresso/75 backdrop-blur-sm p-4 safe-pt safe-pb"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-5xl rounded-3xl bg-canvasLight border border-stone-200 text-espresso shadow-2xl max-h-[92dvh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 p-5 sm:p-6 border-b border-stone-200">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-caramel">
              Side-by-Side Face Verification &amp; Attendance Audit
            </p>
            <h3 className="mt-1 font-heading text-lg sm:text-xl font-bold text-espresso flex flex-wrap items-center gap-2">
              <PlainName value={log.employee_name} />
              <span className="font-mono text-xs font-semibold text-roast/60 tabular-nums">
                {log.emp_id}
              </span>
            </h3>
            <p className="mt-1 text-xs text-roast/75 tabular-nums">
              {log.date} · {workedBranch}
              {workedBranch !== log.branch ? ` (home: ${log.branch})` : ''}
              {' · '}
              GPS: {log.gps_data ?? '—'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close photo audit"
            className="h-10 w-10 shrink-0 rounded-xl border border-stone-200 bg-white flex items-center justify-center text-roast hover:bg-latte transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-5">
          {/* Shift Summary Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-stone-200 text-xs tabular-nums text-roast/80">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span>Time In: <strong className="text-espresso">{formatManilaTime(log.time_in)}</strong></span>
              <span>Break: <strong className="text-espresso">{breakLabel}</strong></span>
              <span>Time Out: <strong className="text-espresso">{formatManilaTime(log.time_out)}</strong></span>
            </div>
            <span
              className={`font-bold ${
                log.is_invalidated
                  ? 'text-red-700'
                  : pendingInvalidation
                  ? 'text-amber-800'
                  : log.time_out
                  ? 'text-roast'
                  : 'text-emerald-700'
              }`}
            >
              {log.is_invalidated
                ? 'Invalidated · Excluded from Payroll'
                : pendingInvalidation
                ? `Pending HR Invalidation (${pendingInvalidation.approved_by.length}/2)`
                : log.time_out
                ? 'Clocked Out'
                : 'Active Shift'}
            </span>
          </div>

          {/* 3-Column Side-by-Side Comparison: Master Reference Photo vs Time In vs Time Out */}
          <div className="grid gap-4 md:grid-cols-3">
            {[
              {
                key: 'reference',
                title: 'Master Reference Photo',
                meta: 'Employee Profile Baseline',
                url: referenceUrl,
                hasRaw: hasRawReference,
                isBaseline: true,
                emptyLabel: 'No reference photo uploaded yet'
              },
              {
                key: 'in',
                title: 'Time In Photo',
                meta: `${formatManilaTime(log.time_in)}${workedBranch ? ` · ${workedBranch}` : ''}`,
                url: timeInUrl,
                hasRaw: Boolean(log.time_in_photo),
                isBaseline: false,
                emptyLabel: 'No Time In photo captured'
              },
              {
                key: 'out',
                title: 'Time Out Photo',
                meta: log.time_out ? `${formatManilaTime(log.time_out)} · ${outBranch}` : 'Not clocked out',
                url: timeOutUrl,
                hasRaw: Boolean(log.time_out_photo),
                isBaseline: false,
                emptyLabel: 'No Time Out photo captured'
              }
            ].map((slot) => (
              <div key={slot.key} className="space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-heading font-bold text-espresso flex items-center gap-1.5">
                    {slot.isBaseline && <UserCheck className="h-3.5 w-3.5 text-caramel shrink-0" />}
                    {slot.title}
                  </span>
                </div>
                <p className="text-[11px] font-mono text-roast/70 tabular-nums truncate">{slot.meta}</p>
                <div
                  className={`relative aspect-[4/3] w-full overflow-hidden rounded-2xl border flex items-center justify-center ${
                    slot.isBaseline
                      ? 'border-caramel/60 bg-amber-50/40'
                      : 'border-stone-200 bg-latte/50'
                  }`}
                >
                  {loadingPhotos ? (
                    <span className="text-xs text-roast/60">Loading verification photo...</span>
                  ) : slot.url ? (
                    <>
                      <img
                        src={slot.url}
                        alt={`${slot.title} for ${log.emp_id} on ${log.date}`}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => setZoomed({ label: `${slot.title} (${slot.meta})`, url: slot.url! })}
                        className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 rounded-xl bg-espresso/85 px-2.5 py-1.5 text-[11px] font-semibold text-canvasLight hover:bg-espresso transition-colors"
                      >
                        <Maximize2 className="h-3.5 w-3.5" /> Zoom
                      </button>
                    </>
                  ) : (
                    <div className="text-center px-4 space-y-1.5 text-roast/55">
                      <Camera className="h-6 w-6 mx-auto opacity-50" />
                      <p className="text-xs font-medium">
                        {slot.hasRaw ? 'Photo unavailable or expired' : slot.emptyLabel}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>

          <p className="text-[11px] text-roast/60">
            Compare the employee’s Master Reference Photo (uploaded on first login or Staff Portal) side-by-side against Time In and Time Out punches. Break punches do not capture photos.
          </p>

          {/* HR Invalidation Status / Action */}
          {log.is_invalidated ? (
            <div className="rounded-2xl border border-red-200 bg-red-50 p-4 flex items-start gap-3">
              <Ban className="h-5 w-5 text-red-700 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-sm font-bold text-red-900">
                  Day Tagged Invalid — Excluded from Payroll
                </p>
                <p className="text-xs text-red-800/90 mt-0.5">
                  {log.hr_note && log.hr_note !== 'Valid'
                    ? log.hr_note
                    : 'This attendance record was invalidated and will not be included in payroll.'}
                </p>
              </div>
            </div>
          ) : pendingInvalidation ? (
            <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-bold text-amber-950 flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-amber-800 shrink-0" />
                  Pending HR Invalidation ({pendingInvalidation.approved_by.length} / 2 signatures)
                </p>
                <p className="text-xs text-amber-900/85 mt-0.5">
                  Submitted by <strong>{pendingInvalidation.requested_by_name}</strong>
                  {typeof pendingInvalidation.payload?.reason === 'string'
                    ? ` · Reason: ${pendingInvalidation.payload.reason}`
                    : ''}
                  . Awaiting 1 more HR co-signature to exclude this day from payroll.
                </p>
              </div>
              {onOpenApprovals && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenApprovals();
                  }}
                  className="btn-primary text-xs min-h-[40px] whitespace-nowrap shrink-0"
                >
                  Open HR Approvals <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ) : canTagInvalid && onSubmitInvalidation ? (
            <form onSubmit={handleInvalidateSubmit} className="pt-4 border-t border-stone-200 space-y-3">
              <div>
                <p className="text-sm font-heading font-bold text-espresso flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 text-red-700 shrink-0" />
                  Tag Day as Invalid (Exclude from Payroll)
                </p>
                <p className="text-xs text-roast/70 mt-0.5">
                  Requires <strong>2 unique HR signatures</strong>. Submitting records your 1st HR signature (1/2); once a 2nd HR approver co-signs in Approvals → HR, this shift is marked invalid and excluded from payroll.
                </p>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {QUICK_REASONS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setReason(preset);
                      setReasonError(null);
                    }}
                    className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                      reason === preset
                        ? 'border-espresso bg-espresso text-canvasLight'
                        : 'border-stone-200 bg-white text-roast hover:border-caramel'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>

              <label className="block text-xs font-semibold text-roast/80">
                HR Audit Reason
                <input
                  type="text"
                  value={reason}
                  onChange={(e) => {
                    setReason(e.target.value);
                    if (reasonError) setReasonError(null);
                  }}
                  placeholder="Describe why this login day should be tagged invalid..."
                  maxLength={240}
                  className="input-field mt-1 min-h-[44px]"
                />
              </label>

              {reasonError && <p className="text-xs font-semibold text-red-700">{reasonError}</p>}

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="btn-ghost text-xs min-h-[42px]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingInvalidation}
                  className="inline-flex items-center justify-center gap-2 rounded-2xl bg-red-700 px-4 min-h-[42px] text-xs font-bold text-white hover:bg-red-800 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Ban className="h-4 w-4" />
                  {submittingInvalidation ? 'Submitting...' : 'Submit Invalidation (1/2 HR)'}
                </button>
              </div>
            </form>
          ) : null}
        </div>
      </div>

      {/* Inline Full-Size Zoom Lightbox */}
      {zoomed && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/90 p-4"
          onClick={() => setZoomed(null)}
        >
          <div className="relative max-w-4xl w-full space-y-2" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between text-xs text-canvasLight">
              <span className="font-semibold">{zoomed.label}</span>
              <button
                type="button"
                onClick={() => setZoomed(null)}
                className="inline-flex items-center gap-1 rounded-xl bg-white/15 px-3 py-1.5 text-xs font-semibold hover:bg-white/25"
              >
                <X className="h-4 w-4" /> Close
              </button>
            </div>
            <img
              src={zoomed.url}
              alt={zoomed.label}
              referrerPolicy="no-referrer"
              className="max-h-[82dvh] w-full object-contain rounded-2xl bg-black"
            />
          </div>
        </div>
      )}
    </div>
  );
};
