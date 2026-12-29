import React, { useEffect, useState } from 'react';
import { KeyRound, Lock, QrCode, X } from 'lucide-react';
import { cipherService } from '../di/container';
import { verifyEmployeeQrPayload } from '../domain/attendance/QrAttendanceHelper';
import { verifyKioskExitPassword } from '../core/adapters/NetworkVerificationService';
import type { Staff } from '../types/database.types';
import { canAuthorizeKioskOverride } from './KioskManagerOverrideModal';
import { QrScannerModal } from './QrScannerModal';

interface KioskExitModalProps {
  open: boolean;
  defaultEmpId?: string;
  staffList: Staff[];
  onUnlockExit: () => void;
  onClose: () => void;
}

export const KioskExitModal: React.FC<KioskExitModalProps> = ({
  open,
  defaultEmpId = '',
  staffList,
  onUnlockExit,
  onClose
}) => {
  const [mode, setMode] = useState<'QR' | 'PASSWORD'>('QR');
  const [empId, setEmpId] = useState(defaultEmpId);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [qrOpen, setQrOpen] = useState(false);

  useEffect(() => {
    if (open) {
      setMode('QR');
      setEmpId(defaultEmpId);
      setPassword('');
      setBusy(false);
      setError(null);
      setQrOpen(false);
    }
  }, [open, defaultEmpId]);

  if (!open) return null;

  const handleManagerQr = (decodedText: string) => {
    setQrOpen(false);
    setError(null);

    const verified = verifyEmployeeQrPayload(decodedText);
    if (!verified.valid || !verified.empId) {
      setError(verified.message);
      return;
    }

    const matched = staffList.find(
      (s) => s.emp_id.toUpperCase() === verified.empId!.toUpperCase()
    );
    if (!matched) {
      setError(`No staff profile found for ID ${verified.empId}.`);
      return;
    }

    const mgrName = cipherService.decryptName(matched.name);
    if (matched.is_locked || matched.account_status === 'Suspended') {
      setError(`${mgrName}'s account is locked or suspended and cannot exit Kiosk mode.`);
      return;
    }
    if (!canAuthorizeKioskOverride(matched.role)) {
      setError(
        `${mgrName} (${matched.role}) cannot exit Store Kiosk. Scan a Manager, OIC, Supervisor, HR, Finance, or Admin ID QR.`
      );
      return;
    }

    onUnlockExit();
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      const res = await verifyKioskExitPassword(empId, password);
      if (!res.ok) {
        setError(res.error ?? 'Invalid Manager credentials.');
        return;
      }
      onUnlockExit();
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        role="dialog"
        aria-modal="true"
        aria-labelledby="kiosk-exit-title"
      >
        <div className="w-full max-w-md rounded-3xl bg-espresso border border-roast text-latte shadow-2xl overflow-hidden">
          <div className="flex items-start justify-between gap-4 border-b border-roast px-6 py-5">
            <div>
              <h3 id="kiosk-exit-title" className="font-heading text-lg font-bold text-latte flex items-center gap-2">
                <Lock className="h-4 w-4 text-caramel" /> Unlock &amp; Exit Store Kiosk
              </h3>
              <p className="mt-1 text-xs text-latte/65">
                Manager, OIC, Supervisor, HR, Finance, or Admin verification is required before returning to the portal.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cancel exit"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-roast bg-beanCore text-latte/75 hover:border-caramel hover:text-caramel transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="p-6 space-y-4">
            {/* Mode Switch */}
            <div className="grid grid-cols-2 gap-1 rounded-2xl bg-beanCore border border-roast p-1">
              <button
                type="button"
                onClick={() => { setMode('QR'); setError(null); }}
                className={`min-h-[40px] rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                  mode === 'QR' ? 'bg-caramel text-white' : 'text-latte/70 hover:text-latte'
                }`}
              >
                Manager ID QR
              </button>
              <button
                type="button"
                onClick={() => { setMode('PASSWORD'); setError(null); }}
                className={`min-h-[40px] rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                  mode === 'PASSWORD' ? 'bg-caramel text-white' : 'text-latte/70 hover:text-latte'
                }`}
              >
                Manager Password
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
                  onClick={() => { setError(null); setQrOpen(true); }}
                  className="btn-caramel w-full min-h-[50px] text-sm whitespace-nowrap"
                >
                  <QrCode className="h-4 w-4" /> Scan Manager Company ID QR
                </button>
                <p className="text-center text-[11px] text-latte/55">
                  Hold an authorized Manager or Admin Company ID QR badge up to the Kiosk camera to unlock.
                </p>
              </div>
            ) : (
              <form onSubmit={handlePasswordSubmit} className="space-y-3">
                <div>
                  <label htmlFor="kiosk-exit-empid" className="block text-xs font-semibold text-latte/75 mb-1">
                    Manager Employee ID
                  </label>
                  <input
                    id="kiosk-exit-empid"
                    type="text"
                    value={empId}
                    onChange={(e) => setEmpId(e.target.value)}
                    placeholder="e.g. CC-001 or 0720260001"
                    required
                    className="w-full min-h-[44px] rounded-xl border border-roast bg-beanCore px-3.5 text-sm text-latte placeholder:text-latte/40 focus:border-caramel focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="kiosk-exit-password" className="block text-xs font-semibold text-latte/75 mb-1">
                    Password
                  </label>
                  <input
                    id="kiosk-exit-password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter manager password"
                    autoFocus
                    required
                    className="w-full min-h-[44px] rounded-xl border border-roast bg-beanCore px-3.5 text-sm text-latte placeholder:text-latte/40 focus:border-caramel focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="btn-caramel w-full min-h-[48px] text-sm whitespace-nowrap disabled:opacity-50"
                >
                  <KeyRound className="h-4 w-4" /> {busy ? 'Verifying…' : 'Verify & Exit Kiosk'}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>

      <QrScannerModal
        open={qrOpen}
        title="Scan Manager Company ID QR"
        subtitle="Verify Manager, OIC, Supervisor, HR, Finance, or Admin ID to exit Store Kiosk."
        preferredFacingMode="user"
        onScan={handleManagerQr}
        onClose={() => setQrOpen(false)}
      />
    </>
  );
};
