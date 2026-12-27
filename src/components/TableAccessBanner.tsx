import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface TableAccessBannerProps {
  errors: string[];
  onRetry?: () => void;
}

export function extractLoadErrorMessage(table: string, reason: unknown): string {
  const raw = reason instanceof Error ? reason.message : String(reason);
  if (/permission denied/i.test(raw)) {
    return `${table}: permission denied`;
  }
  return `${table}: ${raw}`;
}

export const TableAccessBanner: React.FC<TableAccessBannerProps> = ({ errors, onRetry }) => {
  if (errors.length === 0) return null;
  const hasPermissionError = errors.some((e) => /permission denied/i.test(e));

  return (
    <div
      role="alert"
      className="rounded-2xl border border-amber-300 bg-amber-50/90 px-4 py-3 text-sm text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
        <div className="space-y-0.5">
          <p className="font-semibold">
            {hasPermissionError
              ? 'Database table access is missing for your signed-in account.'
              : 'Some records could not be loaded.'}
          </p>
          <p className="text-xs text-amber-900/80">
            {errors.join(' · ')}
            {hasPermissionError
              ? ' — Run the table GRANT snippet in Supabase SQL Editor, then click Retry.'
              : ''}
          </p>
        </div>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 transition-colors shrink-0 self-start sm:self-center"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Retry
        </button>
      )}
    </div>
  );
};
