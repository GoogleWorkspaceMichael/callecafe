import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, AlertTriangle, Banknote, BookOpen, Cake, CalendarClock, Crown, IdCard, LayoutDashboard, ShieldCheck, Tablet, Truck, Users, X } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AppShell, type NavItem } from './components/AppShell';
import { AuthScreen } from './features/auth/AuthScreen';
import { KioskView } from './features/kiosk/KioskView';
import { StaffPortalView } from './features/portal/StaffPortalView';
import { HrHubView } from './features/hr/HrHubView';
import { FinanceHubView } from './features/finance/FinanceHubView';
import { ManagerCommandView } from './features/manager/ManagerCommandView';
import { LogisticsView } from './features/logistics/LogisticsView';
import { ApprovalsView } from './features/approvals/ApprovalsView';
import { RecipesView } from './features/recipes/RecipesView';
import { ActivityMonitorView } from './features/monitor/ActivityMonitorView';
import { OwnerOverviewView } from './features/owner/OwnerOverviewView';
import { BirthdaysView } from './features/birthdays/BirthdaysView';
import { MyProfileView } from './features/profile/MyProfileView';
import { canManageAndLaunchKiosk } from './config/constants';
import { canAccessSupplyChain } from './domain/logistics/SupplyChainEngine';
import { todayManilaIso } from './core/utils/deviceInfo';
import { evaluateStatutoryCompliance } from './domain/hr/EmployeeIdentityEngine';

const ALL_NAV: Record<string, NavItem> = {
  owner: { id: 'owner', label: 'Owner Overview', icon: Crown },
  portal: { id: 'portal', label: 'Staff Portal', icon: LayoutDashboard },
  birthdays: { id: 'birthdays', label: 'Birthdays', icon: Cake },
  manager: { id: 'manager', label: 'Command Center', icon: CalendarClock },
  hr: { id: 'hr', label: 'HR Hub', icon: Users },
  finance: { id: 'finance', label: 'Finance P&L', icon: Banknote },
  logistics: { id: 'logistics', label: 'Supply Chain', icon: Truck },
  approvals: { id: 'approvals', label: 'Approvals', icon: ShieldCheck },
  recipes: { id: 'recipes', label: 'Recipe Book', icon: BookOpen },
  monitor: { id: 'monitor', label: 'Activity Monitor', icon: Activity },
  kiosk: { id: 'kiosk', label: 'Store Kiosk', icon: Tablet }
};

const PAGE_META: Record<string, { title: string; subtitle: string }> = {
  owner: { title: 'Owner Executive Overview', subtitle: 'Cross-branch payroll, live floor & logins, branch leaders, ID directory & leaves.' },
  portal: { title: 'Staff Portal', subtitle: 'Timeclock, official payslips, leaves, inbox & anonymous safe space.' },
  birthdays: { title: 'Monthly Birthday Celebrants', subtitle: 'Celebrate Calle Cafe teammates with privacy-safe Company ID birthday cards.' },
  manager: { title: 'Manager Command Center', subtitle: 'Dynamic gatekeepers, shift blueprints, auto-scheduling & 4-tier self-healing.' },
  hr: { title: 'HR Hub', subtitle: 'Encrypted workforce directory, onboarding, strikes & safe space reports.' },
  finance: { title: 'Finance & Payroll Hub', subtitle: 'True cost-center P&L by worked branch, DOLE wage protection & cutoffs.' },
  monitor: { title: 'Activity Monitor', subtitle: 'Separate device login sessions and branch shift punch & break tracking.' },
  logistics: { title: 'Supply Chain & Calle Pastry Delivery', subtitle: 'Branch replenishment orders, Calle Pastry dispatch tracking & supply runway monitor.' },
  approvals: { title: 'Approvals Workspace', subtitle: 'Role-separated approval lanes for Scheduling, Finance, HR & Management co-signs.' },
  recipes: { title: 'Recipe Book', subtitle: 'Versioned Calle Cafe standard recipe book & HR/Finance-verified PDF export.' },
  profile: { title: 'My Profile', subtitle: 'Personal Kiosk QR code, Official Calle Cafe Company ID card, 1×1 portrait & statutory IDs.' }
};

const MainRouter: React.FC = () => {
  const { user, logout, loginSessionNonce, isDisciplinaryBannerVisible } = useAuth();
  const [kioskMode, setKioskMode] = useState(false);
  const [activeView, setActiveView] = useState('portal');
  const [openGovIdsSignal, setOpenGovIdsSignal] = useState(0);
  const [loginReminderOpen, setLoginReminderOpen] = useState(false);
  const lastRemindedSessionKey = useRef<string | null>(null);

  const userCompliance = useMemo(
    () => (user ? evaluateStatutoryCompliance(user, todayManilaIso()) : null),
    [user]
  );

  useEffect(() => {
    if (!user) {
      setLoginReminderOpen(false);
      lastRemindedSessionKey.current = null;
      return;
    }
    if (user.role === 'Owner') {
      setActiveView('owner');
    } else if (activeView === 'owner') {
      setActiveView('portal');
    }
    // Only reset default landing tab when signed-in account changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.emp_id, user?.role]);

  // Every-login reminder once an employee has logged at least 2 government details yet still has missing ID(s)
  useEffect(() => {
    if (!user || !userCompliance) return;
    const sessionKey = `${user.emp_id}::${loginSessionNonce}`;
    if (!userCompliance.needsLoginReminder) {
      setLoginReminderOpen(false);
      return;
    }
    if (lastRemindedSessionKey.current !== sessionKey) {
      lastRemindedSessionKey.current = sessionKey;
      setLoginReminderOpen(true);
    }
  }, [user, userCompliance, loginSessionNonce]);

  const navItems = useMemo<NavItem[]>(() => {
    if (!user) return [];
    if (user.role === 'Owner') return Object.values(ALL_NAV);
    if (['Admin'].includes(user.role)) return Object.values(ALL_NAV).filter((item) => item.id !== 'owner');
    if (['HR'].includes(user.role)) return [ALL_NAV.portal, ALL_NAV.birthdays, ALL_NAV.hr, ALL_NAV.monitor, ALL_NAV.approvals, ALL_NAV.manager, ALL_NAV.recipes, ALL_NAV.kiosk];
    if (['Finance', 'Head Finance'].includes(user.role)) return [ALL_NAV.portal, ALL_NAV.birthdays, ALL_NAV.finance, ALL_NAV.monitor, ALL_NAV.manager, ALL_NAV.approvals, ALL_NAV.recipes, ALL_NAV.kiosk];
    if (['Manager', 'Floor Manager', 'Supervisor'].includes(user.role)) return [ALL_NAV.portal, ALL_NAV.birthdays, ALL_NAV.manager, ALL_NAV.monitor, ALL_NAV.approvals, ALL_NAV.logistics, ALL_NAV.recipes, ALL_NAV.kiosk];
    if (canAccessSupplyChain(user)) return [ALL_NAV.portal, ALL_NAV.birthdays, ALL_NAV.logistics, ALL_NAV.recipes];
    return [ALL_NAV.portal, ALL_NAV.birthdays, ALL_NAV.recipes];
  }, [user]);

  const canAccessKiosk = Boolean(user && canManageAndLaunchKiosk(user.role));

  if (!user) return <AuthScreen />;
  if (kioskMode && canAccessKiosk) return <KioskView onExit={() => setKioskMode(false)} />;

  const handleSelect = (id: string) => {
    if (id === 'kiosk') {
      if (canAccessKiosk) setKioskMode(true);
    } else {
      setActiveView(id);
    }
  };

  const handleLogout = () => {
    setKioskMode(false);
    setActiveView('portal');
    void logout();
  };

  const meta = PAGE_META[activeView] ?? PAGE_META.portal;

  return (
    <AppShell
      user={user}
      navItems={navItems}
      activeView={activeView}
      onSelectView={handleSelect}
      onLogout={handleLogout}
      disciplinaryBanner={isDisciplinaryBannerVisible}
      pageTitle={meta.title}
      pageSubtitle={meta.subtitle}
    >
      {activeView === 'owner' && user.role === 'Owner' && (
        <OwnerOverviewView
          onOpenFinance={() => setActiveView('finance')}
          onOpenMonitor={() => setActiveView('monitor')}
        />
      )}
      {activeView === 'portal' && <StaffPortalView openGovIdsSignal={openGovIdsSignal} />}
      {activeView === 'profile' && <MyProfileView openGovIdsSignal={openGovIdsSignal} />}
      {activeView === 'birthdays' && <BirthdaysView />}
      {activeView === 'manager' && <ManagerCommandView onOpenApprovals={() => setActiveView('approvals')} />}
      {activeView === 'hr' && <HrHubView onOpenMonitor={() => setActiveView('monitor')} />}
      {activeView === 'finance' && <FinanceHubView onOpenMonitor={() => setActiveView('monitor')} />}
      {activeView === 'monitor' && canAccessKiosk && <ActivityMonitorView onOpenApprovals={() => setActiveView('approvals')} />}
      {activeView === 'logistics' && <LogisticsView />}
      {activeView === 'approvals' && <ApprovalsView />}
      {activeView === 'recipes' && <RecipesView />}

      {/* Every-Login Government IDs Reminder (triggered on each sign-in once >=2 IDs are on file but 1+ remain) */}
      {loginReminderOpen && userCompliance?.needsLoginReminder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Government IDs reminder"
          onClick={(e) => {
            if (e.target === e.currentTarget) setLoginReminderOpen(false);
          }}
        >
          <div className="w-full max-w-md rounded-3xl border border-amber-200 bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-100 text-amber-800">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-amber-700 tabular-nums">
                    Login Reminder · {userCompliance.validCount}/4 Government IDs Verified
                  </p>
                  <h3 className="mt-0.5 font-heading text-lg font-bold text-espresso">
                    Complete Your Remaining Government ID{userCompliance.missingIds.length === 1 ? '' : 's'}
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLoginReminderOpen(false)}
                aria-label="Dismiss reminder"
                className="rounded-xl p-1.5 text-roast/60 hover:bg-stone-100 hover:text-espresso"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-2xl border border-stone-200 bg-stone-50 px-4 py-3 text-xs text-roast/85 space-y-1.5">
              <p>
                Your time-clock access is <strong className="text-emerald-700">active</strong> because you have at least 2 valid government IDs on file.
              </p>
              <p>
                Still pending for HR records:{' '}
                <strong className="text-espresso">{userCompliance.missingIds.join(', ')}</strong>.
              </p>
              <p className="text-[11px] text-roast/65">
                This reminder appears each time you sign in until all remaining government details (SSS, PhilHealth, Pag-IBIG, and TIN) are submitted.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setLoginReminderOpen(false)}
                className="btn-ghost min-h-[42px] px-3.5 text-xs whitespace-nowrap shrink-0"
              >
                Remind Me Next Login
              </button>
              <button
                type="button"
                onClick={() => {
                  setLoginReminderOpen(false);
                  setActiveView('profile');
                  setOpenGovIdsSignal((n) => n + 1);
                }}
                className="btn-caramel min-h-[42px] px-4 text-xs whitespace-nowrap shrink-0"
              >
                <IdCard className="h-4 w-4" /> Update IDs Now
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
};

export const App: React.FC = () => (
  <AuthProvider>
    <MainRouter />
  </AuthProvider>
);

export default App;
