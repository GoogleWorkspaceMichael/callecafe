import React, { useRef, useState } from 'react';
import { Download, Lock, X } from 'lucide-react';
import type { Recipe, RecipeVersionEntry } from '../types/database.types';
import { normalizeRecipeVersion } from '../domain/recipes/RecipeVersionEngine';
import {
  RecipeDownloadAuthModal,
  type VerifiedRecipeDownloadAuthority
} from './RecipeDownloadAuthModal';

interface RecipePdfModalProps {
  recipe: Recipe | null;
  versionLabel?: string;
  latestEntry?: RecipeVersionEntry | null;
  onClose: () => void;
}

export const RecipePdfModal: React.FC<RecipePdfModalProps> = ({
  recipe,
  versionLabel,
  latestEntry,
  onClose
}) => {
  const sheetRef = useRef<HTMLDivElement>(null);
  const [downloading, setDownloading] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [activeExportAuth, setActiveExportAuth] = useState<VerifiedRecipeDownloadAuthority | null>(null);

  if (!recipe) return null;

  const resolvedVersion = normalizeRecipeVersion(versionLabel ?? recipe.version);
  const isOfficialExporting = Boolean(activeExportAuth && downloading);

  const runVerifiedDownload = async (authority: VerifiedRecipeDownloadAuthority) => {
    setAuthModalOpen(false);
    if (!sheetRef.current) return;
    setActiveExportAuth(authority);
    setDownloading(true);
    try {
      // Wait two animation frames so OFFICIAL COPY watermark & authorizer stamp paint before capture
      await new Promise<void>((resolve) =>
        window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve()))
      );
      const html2pdf = (await import('html2pdf.js')).default;
      const safeName = recipe.name.replace(/[^a-zA-Z0-9_-]+/g, '_');
      await html2pdf()
        .set({
          margin: 10,
          filename: `CalleCafe_Official_${safeName}_${resolvedVersion}.pdf`,
          image: { type: 'jpeg', quality: 0.98 },
          html2canvas: { scale: 2, useCORS: true },
          jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
        })
        .from(sheetRef.current)
        .save();
    } finally {
      setDownloading(false);
      setActiveExportAuth(null);
    }
  };

  const issuedStamp = new Date().toLocaleString('en-PH', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col h-[100dvh] w-full overflow-hidden bg-espresso/85 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label={`Recipe PDF Preview — ${recipe.name}`}
      onClick={(e) => {
        if (e.target === e.currentTarget && !downloading && !authModalOpen) onClose();
      }}
    >
      {/* Non-Overlapping Fixed Top Toolbar */}
      <div className="relative z-30 shrink-0 w-full bg-espresso border-b border-roast/60 px-3 sm:px-6 py-3 safe-pt shadow-lg">
        <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-2 text-latte">
          <div className="min-w-0">
            <span className="font-heading text-sm sm:text-base font-bold truncate block">
              {recipe.name} · <span className="font-mono text-caramel">{resolvedVersion}</span>
            </span>
            <span className="text-[11px] text-latte/70 block truncate">
              Screen Preview (Unofficial Copy) · Password required for Official PDF
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              disabled={downloading}
              className="btn-caramel min-h-[42px] px-3.5 sm:px-4 py-2 text-xs whitespace-nowrap shrink-0"
            >
              {downloading ? <Download className="h-4 w-4 animate-bounce" /> : <Lock className="h-4 w-4" />}
              <span>{downloading ? 'Exporting Official…' : 'Download Official PDF'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={downloading}
              aria-label="Close recipe preview"
              className="h-10 w-10 sm:h-11 sm:w-11 shrink-0 rounded-2xl bg-roast flex items-center justify-center hover:bg-caramel transition-colors"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>
      </div>

      {/* Isolated Scrollable Sheet Container */}
      <div className="relative z-10 flex-1 min-h-0 w-full overflow-y-auto overscroll-contain safe-pb px-3 py-5 sm:p-8">
        <div className="mx-auto w-full max-w-3xl">
          <div
            ref={sheetRef}
            className="relative overflow-hidden rounded-3xl bg-white p-6 sm:p-10 shadow-2xl border border-stone-200 text-espresso"
          >
            {/* Watermark: UNOFFICIAL COPY on screen; switches to OFFICIAL COPY only during verified PDF export */}
            <div
              aria-hidden="true"
              className="pointer-events-none select-none absolute inset-0 flex items-center justify-center overflow-hidden"
            >
              <span
                className={`-rotate-30 text-center font-heading text-4xl sm:text-6xl font-black tracking-[0.22em] whitespace-nowrap ${
                  isOfficialExporting ? 'text-emerald-900/[0.08]' : 'text-caramel/[0.09]'
                }`}
              >
                {isOfficialExporting ? 'OFFICIAL COPY' : 'UNOFFICIAL COPY'}
              </span>
            </div>

            <div className="relative z-10 space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-espresso pb-4">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-caramel">
                    Calle Cafe · Standard Recipe Card · {resolvedVersion}
                  </p>
                  <h2 className="mt-1 font-heading text-2xl sm:text-3xl font-black text-espresso">
                    {recipe.name}
                  </h2>
                  <p className="text-xs text-roast/70 mt-0.5">
                    {recipe.category}
                    {recipe.yield_note ? ` · Yield: ${recipe.yield_note}` : ''}
                    {recipe.prep_time ? ` · Prep: ${recipe.prep_time}` : ''}
                  </p>
                </div>
                <div className="text-right">
                  <span
                    className={`inline-block rounded-lg px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-widest ${
                      isOfficialExporting
                        ? 'bg-emerald-900 text-white'
                        : 'bg-amber-100 text-amber-900 border border-amber-300'
                    }`}
                  >
                    {isOfficialExporting ? 'OFFICIAL COPY' : 'UNOFFICIAL PREVIEW'}
                  </span>
                  <p className="mt-1 text-[10px] font-mono text-roast/60">
                    Version {resolvedVersion}
                  </p>
                </div>
              </div>

              {recipe.photo_b64 && (
                <img
                  src={recipe.photo_b64}
                  alt={recipe.name}
                  referrerPolicy="no-referrer"
                  className="h-56 w-full rounded-2xl object-cover border border-stone-200"
                />
              )}

              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-caramel mb-2">
                  Standard Ingredients
                </h3>
                <div className="whitespace-pre-line rounded-2xl bg-latte/50 p-4 text-sm leading-relaxed border border-stone-200/80">
                  {recipe.ingredients}
                </div>
              </div>

              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-caramel mb-2">
                  Barista / Kitchen Preparation Method
                </h3>
                <div className="whitespace-pre-line rounded-2xl bg-stone-50 p-4 text-sm leading-relaxed border border-stone-200">
                  {recipe.instructions}
                </div>
              </div>

              {recipe.serving_note && (
                <div className="rounded-2xl border border-stone-200 bg-latte/30 px-4 py-3 text-xs text-roast/85">
                  <strong className="text-espresso uppercase tracking-wider text-[10px] block mb-0.5">
                    Presentation Standard
                  </strong>
                  {recipe.serving_note}
                </div>
              )}

              {latestEntry && (
                <div className="rounded-2xl border border-stone-200 bg-stone-50/90 px-4 py-3 text-xs text-roast/80 space-y-1">
                  <p className="font-bold text-espresso">
                    Revision {latestEntry.version} — What Changed:{' '}
                    <span className="font-normal">{latestEntry.what_changed}</span>
                  </p>
                  <p>
                    <strong className="text-espresso">Reason:</strong> {latestEntry.why_changed}
                  </p>
                  {(latestEntry.hr_approved_by || latestEntry.finance_approved_by) && (
                    <p className="text-[11px] text-roast/65">
                      {latestEntry.hr_approved_by ? `HR Approved: ${latestEntry.hr_approved_by}` : ''}
                      {latestEntry.hr_approved_by && latestEntry.finance_approved_by ? ' · ' : ''}
                      {latestEntry.finance_approved_by ? `Finance Approved: ${latestEntry.finance_approved_by}` : ''}
                    </p>
                  )}
                </div>
              )}

              <div className="border-t border-stone-200 pt-3 flex flex-wrap items-center justify-between gap-2 text-[10px] text-roast/65">
                <span>
                  {activeExportAuth
                    ? `OFFICIAL COPY · Authorized by ${activeExportAuth.verifierName} (${activeExportAuth.verifierRole}) · ${issuedStamp}`
                    : 'UNOFFICIAL COPY — Screen preview only. Verify with HR, Finance, Admin, or Owner to export an Official Copy PDF.'}
                </span>
                <span className="font-mono font-bold text-espresso">{resolvedVersion}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <RecipeDownloadAuthModal
        open={authModalOpen}
        recipeName={recipe.name}
        recipeVersion={resolvedVersion}
        onClose={() => setAuthModalOpen(false)}
        onAuthorized={runVerifiedDownload}
      />
    </div>
  );
};
