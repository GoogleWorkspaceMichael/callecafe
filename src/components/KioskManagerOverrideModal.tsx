import React, { useEffect, useMemo, useState } from 'react';
import { QrCode, Search, ShieldCheck, UserCheck, X } from 'lucide-react';
import { canManageAndLaunchKiosk } from '../config/constants';
import { cipherService } from '../di/container';
import { verifyEmployeeQrPayload } from '../domain/attendance/QrAttendanceHelper';
import type { Staff } from '../types/database.types';
import { QrScannerModal } from './QrScannerModal';

export interface ManagerOverrideSelection {
  staff: Staff;
  displayName: string;
  overrideByName: string;
  overrideByRole: string;
}

interface KioskManagerOverrideModalProps {
  open: boolean;
  branch: string;
  staffList: Staff[];
  currentSessionUser: {
    emp_id: string;
    displayName: string;
    role: string;
  } | null;
  onSelect: (selection: ManagerOverrideSelection) => void;
  onClose: () => void;
}

export function canAuthorizeKioskOverride(role: string | null | undefined): boolean {
  if (!role) return false;
  return canManageAndLaunchKiosk(role) || role === 'OIC';
}

export const KioskManagerOverrideModal: React.FC<KioskManagerOverrideModalProps> = ({
  open,
  branch,
  staffList,
  currentSessionUser,
  onSelect,
  onClose
}) => {
  const [authorizedBy, setAuthorizedBy] = useState<{ name: string; role: string } | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [managerQrOpen, setManagerQrOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [branchScope, setBranchScope] = useState<'CURRENT' | 'ALL'>('CURRENT');

  useEffect(() => {
    if (!open) {
      setAuthorizedBy(null);
      setAuthError(null);
      setManagerQrOpen(false);
      setSearchQuery('');
      setBranchScope('CURRENT');
    }
  }, [open]);

  const sessionCanAuthorize = canAuthorizeKioskOverride(currentSessionUser?.role);

  const decryptedStaff = useMemo(() => {
    return staffList
      .map((staff) => ({
        staff,
        displayName: cipherService.decryptName(staff.name)
      }))
      .sort((a, b) => {
        const aLocal = a.staff.branch === branch ? 0 : 1;
        const bLocal = b.staff.branch === branch ? 0 : 1;
        if (aLocal !== bLocal) return aLocal - bLocal;
        return a.displayName.localeCompare(b.displayName);
      });
  }, [staffList, branch]);

  const filteredStaff = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return decryptedStaff.filter(({ staff, displayName }) => {
      if (!q && branchScope === 'CURRENT' && staff.branch !== branch) {
        return false;
      }
      if (!q) return true;
      return (
        displayName.toLowerCase().includes(q) ||
        staff.emp_id.toLowerCase().includes(q) ||
        staff.role.toLowerCase().includes(q) ||
        staff.branch.toLowerCase().includes(q)
      );
    });
  }, [decryptedStaff, searchQuery, branchScope, branch]);

  if (!open) return null;

  const handleManagerQrDecoded = (decodedText: string) => {
    setManagerQrOpen(false);
    setAuthError(null);

    const verified = verifyEmployeeQrPayload(decodedText);
    if (!verified.valid || !verified.empId) {
      setAuthError(verified.message);
      return;
    }

    const matched = staffList.find(
      (s) => s.emp_id.toUpperCase() === verified.empId!.toUpperCase()
    );
    if (!matched) {
      setAuthError(`No staff profile found for ID ${verified.empId}.`);
      return;
    }

    const mgrName = cipherService.decryptName(matched.name);
    if (matched.account_status === 'Suspended') {
      setAuthError(`${mgrName}'s account is suspended and cannot authorize a Manager Override.`);
      return;
    }
    if (!canAuthorizeKioskOverride(matched.role)) {
      setAuthError(
        `${mgrName} (${matched.role}) is not authorized for Manager Override. Scan a Manager, OIC, Supervisor, HR, or Admin Company ID QR.`
      );
      return;
    }

    setAuthorizedBy({ name: mgrName, role: matched.role });
  };

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        role="dialog"
        aria-modal="true"
        aria-labelledby="kiosk-mgr-override-title"
      >
        <div className="w-full max-w-lg rounded-3xl bg-espresso border border-roast text-latte shadow-2xl overflow-hidden">
          {/* Header */}
          <div className="flex items-start justify-between gap-4 border-b border-roast px-6 py-5">
            <div>
              <h3 id="kiosk-mgr-override-title" className="font-heading text-lg font-bold text-latte">
                Manager Override Lookup
              </h3>
              <p className="mt-1 text-xs text-latte/65">
                {authorizedBy
                  ? 'Select the employee who forgot their Company ID. A verification selfie is still required on Time In and Time Out.'
                  : 'Authorized Manager, OIC, Supervisor, HR, or Admin approval is required before looking up an employee.'}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close manager override modal"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-roast bg-beanCore text-latte/75 hover:border-caramel hover:text-caramel transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Step 1: Manager Authorization */}
          {!authorizedBy ? (
            <div className="p-6 space-y-4">
              {authError && (
                <div className="rounded-2xl border border-red-400/35 bg-red-950/50 px-4 py-3 text-xs text-red-200">
                  {authError}
                </div>
              )}

              {sessionCanAuthorize && currentSessionUser && (
                <div className="rounded-2xl border border-roast bg-beanCore p-4 space-y-3">
                  <div className="text-xs text-latte/70">
                    Active Kiosk Session · <strong className="text-latte">{currentSessionUser.displayName}</strong> · {currentSessionUser.role}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthError(null);
                      setAuthorizedBy({
                        name: currentSessionUser.displayName,
                        role: currentSessionUser.role
                      });
                    }}
                    className="btn-caramel w-full min-h-[46px] text-sm whitespace-nowrap"
                  >
                    <ShieldCheck className="h-4 w-4" /> Authorize as {currentSessionUser.displayName}
                  </button>
                </div>
              )}

              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setAuthError(null);
                    setManagerQrOpen(true);
                  }}
                  className={`w-full min-h-[46px] text-sm whitespace-nowrap ${
                    sessionCanAuthorize
                      ? 'btn-ghost bg-roast border-roast text-latte hover:bg-roast/75'
                      : 'btn-caramel'
                  }`}
                >
                  <QrCode className="h-4 w-4" />
                  {sessionCanAuthorize ? 'Scan Another Manager ID QR' : 'Scan Manager Company ID QR'}
                </button>
                <p className="text-center text-[11px] text-latte/55">
                  Every Manager Override punch is recorded in the daily shift audit trail.
                </p>
              </div>
            </div>
          ) : (
            /* Step 2: Search & Pick Employee */
            <div className="p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-latte/70">
                <span>
                  Authorized by <strong className="text-caramel">{authorizedBy.name}</strong> · {authorizedBy.role}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setAuthorizedBy(null);
                    setSearchQuery('');
                  }}
                  className="text-latte/75 hover:text-caramel underline underline-offset-2 whitespace-nowrap shrink-0"
                >
                  Switch Manager
                </button>
              </div>

              {/* Search + Scope Controls */}
              <div className="flex flex-col sm:flex-row gap-2.5">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-latte/45" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search employee name, ID, or role..."
                    autoFocus
                    className="w-full min-h-[44px] rounded-xl border border-roast bg-beanCore pl-10 pr-3.5 text-sm text-latte placeholder:text-latte/40 focus:border-caramel focus:outline-none"
                  />
                </div>
                <div className="inline-flex rounded-xl bg-beanCore border border-roast p-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setBranchScope('CURRENT')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      branchScope === 'CURRENT'
                        ? 'bg-caramel text-white'
                        : 'text-latte/70 hover:text-latte'
                    }`}
                  >
                    This Branch
                  </button>
                  <button
                    type="button"
                    onClick={() => setBranchScope('ALL')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      branchScope === 'ALL'
                        ? 'bg-caramel text-white'
                        : 'text-latte/70 hover:text-latte'
                    }`}
                  >
                    All Branches
                  </button>
                </div>
              </div>

              {/* Results List */}
              <div className="max-h-[320px] overflow-y-auto divide-y divide-roast/70 rounded-2xl border border-roast bg-beanCore">
                {filteredStaff.length === 0 ? (
                  <div className="px-4 py-8 text-center text-xs text-latte/60">
                    No active employees match "{searchQuery || branch}". Try switching to All Branches.
                  </div>
                ) : (
                  filteredStaff.map(({ staff, displayName }) => (
                    <div
                      key={staff.emp_id}
                      className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-roast/40 transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-latte">{displayName}</p>
                        <p className="truncate text-xs text-latte/60 tabular-nums">
                          <span className="font-mono text-caramel/90">{staff.emp_id}</span>
                          {' · '}
                          {staff.role}
                          {' · '}
                          {staff.branch}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          onSelect({
                            staff,
                            displayName,
                            overrideByName: authorizedBy.name,
                            overrideByRole: authorizedBy.role
                          })
                        }
                        className="inline-flex items-center gap-1.5 min-h-[40px] rounded-xl bg-roast border border-caramel/35 px-3.5 text-xs font-semibold text-latte hover:bg-caramel hover:text-white transition-colors whitespace-nowrap shrink-0"
                      >
                        <UserCheck className="h-3.5 w-3.5" /> Select
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      <QrScannerModal
        open={managerQrOpen}
        title="Scan Manager Company ID QR"
        subtitle="Scan an authorized Manager, OIC, Supervisor, HR, or Admin Company ID QR to unlock Staff Lookup."
        preferredFacingMode="user"
        onScan={handleManagerQrDecoded}
        onClose={() => setManagerQrOpen(false)}
      />
    </>
  );
};
