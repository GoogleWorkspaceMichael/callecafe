import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, KeyRound, Lock, QrCode, ShieldCheck, X } from 'lucide-react';
import { canAuthorizeRecipePdfDownload } from '../config/constants';
import { cipherService, repos } from '../di/container';
import { verifyEmployeeQrPayload } from '../domain/attendance/QrAttendanceHelper';
import { verifyRecipeDownloadPassword } from '../core/adapters/NetworkVerificationService';
import { QrScannerModal } from './QrScannerModal';

export interface VerifiedRecipeDownloadAuthority {
  verifierEmpId: string;
  verifierName: string;
  verifierRole: string;
}

export interface RecipeDownloadAuthModalProps {
  open: boolean;
  recipeName: string;
  recipeVersion: string;
  onClose: () => void;
  onAuthorized: (authority: VerifiedRecipeDownloadAuthority) => void;
}

export const RecipeDownloadAuthModal: React.FC<RecipeDownloadAuthModalProps> = ({
  open,
  recipeName,
  recipeVersion,
  onClose,
  onAuthorized
}) => {
  const [mode, setMode] = useState<'QR' | 'PASSWORD'>('QR');
  const [empId, setEmpId] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [qrOpen, setQrOpen] = useState(false);

  useEffect(() => {
    if (!open) {
      setMode('QR');
      setEmpId('');
      setPassword('');
      setShowPass(false);
      setError(null);
      setBusy(false);
      setQrOpen(false);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy && !qrOpen) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, qrOpen, onClose]);

  if (!open) return null;

  const handleAuthorizerQr = async (decodedText: string) => {
    setQrOpen(false);
    setError(null);

    const verified = verifyEmployeeQrPayload(decodedText);
    if (!verified.valid || !verified.empId) {
      setError(verified.message);
      return;
    }

    setBusy(true);
    try {
      const staffList = await repos.staff.list();
      const matched = staffList.find(
        (s) => s.emp_id.toUpperCase() === verified.empId!.toUpperCase()
      );
      if (!matched) {
        setError(`No staff profile found for ID ${verified.empId}.`);
        return;
      }

      const plainName =
        (await cipherService.resolvePlain(matched.name).catch(() => '')) ||
        cipherService.decryptName(matched.name) ||
        matched.emp_id;

      if (matched.is_locked || matched.account_status === 'Suspended') {
        setError(`${plainName}'s account is locked or suspended and cannot authorize downloads.`);
        return;
      }

      if (!canAuthorizeRecipePdfDownload(matched.role)) {
        setError(
          `${plainName} (${matched.role}) cannot authorize Official Copy PDFs. Scan an HR, Finance, Head Finance, Admin, or Owner Company ID QR.`
        );
        return;
      }

      onAuthorized({
        verifierEmpId: matched.emp_id,
        verifierName: plainName,
        verifierRole: matched.role
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify Company ID QR.');
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      const res = await verifyRecipeDownloadPassword(empId, password);
      if (!res.ok || !res.verifierName || !res.verifierRole || !res.verifierEmpId) {
        setError(res.error || 'Verification failed. Enter valid HR, Finance, Admin, or Owner credentials.');
        return;
      }
      onAuthorized({
        verifierEmpId: res.verifierEmpId,
        verifierName: res.verifierName,
        verifierRole: res.verifierRole
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div
        className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        role="dialog"
        aria-modal="true"
        aria-labelledby="recipe-pdf-auth-title"
        onClick={(e) => {
          if (e.target === e.currentTarget && !busy && !qrOpen) onClose();
        }}
      >
        <div className="w-full max-w-md max-h-[92dvh] flex flex-col rounded-3xl bg-espresso border border-roast text-latte shadow-2xl overflow-hidden">
          {/* Header */}
          <div className="flex items-start justify-between gap-3 border-b border-roast px-5 sm:px-6 py-4 sm:py-5 shrink-0">
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-wider text-caramel">
                Official Copy Verification
              </p>
              <h3
                id="recipe-pdf-auth-title"
                className="mt-0.5 font-heading text-base sm:text-lg font-bold text-latte flex items-center gap-2"
              >
                <Lock className="h-4 w-4 text-caramel shrink-0" />
                <span className="truncate">Authorize Recipe PDF</span>
              </h3>
              <p className="mt-1 text-xs text-latte/65 truncate">
                {recipeName} · <span className="font-mono font-bold text-latte/90">{recipeVersion}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              aria-label="Cancel verification"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-roast bg-beanCore text-latte/75 hover:border-caramel hover:text-caramel transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Body */}
          <div className="p-5 sm:p-6 space-y-4 overflow-y-auto overscroll-contain">
            <div className="rounded-2xl border border-roast bg-beanCore/70 px-3.5 py-3 text-xs text-latte/80 flex items-start gap-2.5 leading-relaxed">
              <ShieldCheck className="h-4 w-4 text-caramel shrink-0 mt-0.5" />
              <span>
                Live verification by an active <strong className="text-latte">HR, Finance, Head Finance, Admin, or Owner</strong> is required. The authorizer&apos;s name and role will be stamped onto the PDF.
              </span>
            </div>

            {/* Mode Switch — matches Unlock & Exit Store Kiosk */}
            <div className="grid grid-cols-2 gap-1 rounded-2xl bg-beanCore border border-roast p-1">
              <button
                type="button"
                onClick={() => { setMode('QR'); setError(null); }}
                className={`min-h-[40px] rounded-xl px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  mode === 'QR' ? 'bg-caramel text-white' : 'text-latte/70 hover:text-latte'
                }`}
              >
                Authorizer ID QR
              </button>
              <button
                type="button"
                onClick={() => { setMode('PASSWORD'); setError(null); }}
                className={`min-h-[40px] rounded-xl px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  mode === 'PASSWORD' ? 'bg-caramel text-white' : 'text-latte/70 hover:text-latte'
                }`}
              >
                ID &amp; Password
              </button>
            </div>

            {error && (
              <div className="rounded-2xl border border-red-400/35 bg-red-950/50 px-4 py-3 text-xs text-red-200">
                {error}
              </div>
            )}

            {mode === 'QR' ? (
              <div className="space-y-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => { setError(null); setQrOpen(true); }}
                  className="btn-caramel w-full min-h-[50px] text-sm disabled:opacity-50"
                >
                  <QrCode className="h-4 w-4 shrink-0" />
                  <span>{busy ? 'Verifying QR…' : 'Scan Authorizer Company ID QR'}</span>
                </button>
                <p className="text-center text-[11px] text-latte/55 leading-relaxed">
                  Scan an authorized HR, Finance, Admin, or Owner Company ID QR badge to download the Official Copy PDF.
                </p>
                <button
                  type="button"
                  onClick={onClose}
                  disabled={busy}
                  className="w-full min-h-[42px] rounded-2xl border border-roast bg-beanCore px-4 text-xs font-semibold text-latte/80 hover:border-caramel/60 hover:text-latte transition-colors"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <form onSubmit={handlePasswordSubmit} className="space-y-3">
                <div>
                  <label htmlFor="recipe-auth-emp-id" className="block text-xs font-semibold text-latte/75 mb-1">
                    Authorizer Employee ID
                  </label>
                  <input
                    id="recipe-auth-emp-id"
                    type="text"
                    value={empId}
                    onChange={(e) => setEmpId(e.target.value.toUpperCase())}
                    placeholder="e.g. CC-002 (HR) or CC-003 (Finance)"
                    autoComplete="username"
                    autoFocus
                    required
                    className="w-full min-h-[44px] rounded-xl border border-roast bg-beanCore px-3.5 font-mono text-sm uppercase text-latte placeholder:text-latte/40 focus:border-caramel focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="recipe-auth-password" className="block text-xs font-semibold text-latte/75 mb-1">
                    Password (or Owner 6-Digit PIN)
                  </label>
                  <div className="relative">
                    <input
                      id="recipe-auth-password"
                      type={showPass ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter password"
                      autoComplete="current-password"
                      required
                      className="w-full min-h-[44px] rounded-xl border border-roast bg-beanCore pl-3.5 pr-11 text-sm text-latte placeholder:text-latte/40 focus:border-caramel focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((v) => !v)}
                      aria-label={showPass ? 'Hide password' : 'Show password'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded-lg text-latte/55 hover:text-latte"
                    >
                      {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div className="flex flex-col gap-2 pt-1">
                  <button
                    type="submit"
                    disabled={busy || !empId.trim() || !password}
                    className="btn-caramel w-full min-h-[48px] text-sm disabled:opacity-50"
                  >
                    <KeyRound className="h-4 w-4 shrink-0" />
                    <span>{busy ? 'Verifying…' : 'Verify & Download Official PDF'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    disabled={busy}
                    className="w-full min-h-[42px] rounded-2xl border border-roast bg-beanCore px-4 text-xs font-semibold text-latte/80 hover:border-caramel/60 hover:text-latte transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>

      <QrScannerModal
        open={qrOpen}
        title="Scan Authorizer Company ID QR"
        subtitle="Verify HR, Finance, Head Finance, Admin, or Owner ID to authorize Official Copy PDF."
        preferredFacingMode="environment"
        onScan={(text) => { void handleAuthorizerQr(text); }}
        onClose={() => setQrOpen(false)}
      />
    </>
  );
};
