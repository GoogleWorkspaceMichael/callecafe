import React, { useEffect } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, X, XCircle } from 'lucide-react';

export type PunchToastStatus = 'processing' | 'success' | 'warning' | 'error';

export interface PunchToastState {
  id: number;
  status: PunchToastStatus;
  title: string;
  detail?: string;
}

export interface PunchStatusToastProps {
  toast: PunchToastState | null;
  onDismiss: () => void;
}

export const PunchStatusToast: React.FC<PunchStatusToastProps> = ({ toast, onDismiss }) => {
  useEffect(() => {
    if (!toast || toast.status === 'processing') return;
    const ms = toast.status === 'success' ? 4500 : toast.status === 'warning' ? 6500 : 8500;
    const timer = window.setTimeout(onDismiss, ms);
    return () => window.clearTimeout(timer);
  }, [toast?.id, toast?.status, onDismiss]);

  if (!toast) return null;

  const tone =
    toast.status === 'processing'
      ? 'bg-espresso text-latte border-caramel/50'
      : toast.status === 'success'
      ? 'bg-emerald-950 text-emerald-50 border-emerald-500/40'
      : toast.status === 'warning'
      ? 'bg-amber-950 text-amber-50 border-amber-500/50'
      : 'bg-red-950 text-red-50 border-red-500/50';

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 right-4 left-4 sm:left-auto sm:right-6 z-50 sm:w-[390px] pointer-events-auto"
    >
      <div className={`rounded-2xl border px-4 py-3.5 shadow-2xl flex items-start gap-3 ${tone}`}>
        <div className="mt-0.5 shrink-0">
          {toast.status === 'processing' ? (
            <Loader2 className="h-5 w-5 text-caramel animate-spin" />
          ) : toast.status === 'success' ? (
            <CheckCircle2 className="h-5 w-5 text-emerald-400" />
          ) : toast.status === 'warning' ? (
            <AlertTriangle className="h-5 w-5 text-amber-400" />
          ) : (
            <XCircle className="h-5 w-5 text-red-400" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold leading-snug">{toast.title}</p>
          {toast.detail && (
            <p className="mt-0.5 text-xs opacity-80 leading-relaxed">{toast.detail}</p>
          )}
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="h-7 w-7 rounded-lg flex items-center justify-center opacity-70 hover:opacity-100 transition-opacity shrink-0"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
};
