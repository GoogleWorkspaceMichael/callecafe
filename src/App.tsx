import React, { useMemo, useState } from 'react';
import { Activity, Banknote, BookOpen, CalendarClock, LayoutDashboard, ShieldCheck, Tablet, Truck, Users } from 'lucide-react';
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
import { canManageAndLaunchKiosk } from './config/constants';
import { canAccessSupplyChain } from './domain/logistics/SupplyChainEngine';

const ALL_NAV: Record<string, NavItem> = {
  portal: { id: 'portal', label: 'Staff Portal', icon: LayoutDashboard },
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
  portal: { title: 'Staff Portal', subtitle: 'Timeclock, official payslips, leaves, inbox & anonymous safe space.' },
  manager: { title: 'Manager Command Center', subtitle: 'Dynamic gatekeepers, shift blueprints, auto-scheduling & 4-tier self-healing.' },
  hr: { title: 'HR Hub', subtitle: 'Encrypted workforce directory, onboarding, strikes & safe space reports.' },
  finance: { title: 'Finance & Payroll Hub', subtitle: 'True cost-center P&L by worked branch, DOLE wage protection & cutoffs.' },
  monitor: { title: 'Activity Monitor', subtitle: 'Separate device login sessions and branch shift punch & break tracking.' },
  logistics: { title: 'Supply Chain & Calle Pastry Delivery', subtitle: 'Branch replenishment orders, Calle Pastry dispatch tracking & supply runway monitor.' },
  approvals: { title: 'Approvals Workspace', subtitle: 'Role-separated approval lanes for Scheduling, Finance, HR & Management co-signs.' },
  recipes: { title: 'Recipe Book', subtitle: 'Interactive Calle Cafe standard recipe book & watermarked PDF export.' }
};

const MainRouter: React.FC = () => {
  const { user, logout, isDisciplinaryBannerVisible } = useAuth();
  const [kioskMode, setKioskMode] = useState(false);
  const [activeView, setActiveView] = useState('portal');

  const navItems = useMemo<NavItem[]>(() => {
    if (!user) return [];
    if (['Admin'].includes(user.role)) return Object.values(ALL_NAV);
    if (['HR'].includes(user.role)) return [ALL_NAV.portal, ALL_NAV.hr, ALL_NAV.monitor, ALL_NAV.approvals, ALL_NAV.manager, ALL_NAV.recipes, ALL_NAV.kiosk];
    if (['Finance', 'Head Finance'].includes(user.role)) return [ALL_NAV.portal, ALL_NAV.finance, ALL_NAV.monitor, ALL_NAV.manager, ALL_NAV.approvals, ALL_NAV.recipes, ALL_NAV.kiosk];
    if (['Manager', 'Floor Manager', 'Supervisor'].includes(user.role)) return [ALL_NAV.portal, ALL_NAV.manager, ALL_NAV.monitor, ALL_NAV.approvals, ALL_NAV.logistics, ALL_NAV.recipes, ALL_NAV.kiosk];
    if (canAccessSupplyChain(user)) return [ALL_NAV.portal, ALL_NAV.logistics, ALL_NAV.recipes];
    return [ALL_NAV.portal, ALL_NAV.recipes];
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
      {activeView === 'portal' && <StaffPortalView />}
      {activeView === 'manager' && <ManagerCommandView onOpenApprovals={() => setActiveView('approvals')} />}
      {activeView === 'hr' && <HrHubView onOpenMonitor={() => setActiveView('monitor')} />}
      {activeView === 'finance' && <FinanceHubView onOpenMonitor={() => setActiveView('monitor')} />}
      {activeView === 'monitor' && canAccessKiosk && <ActivityMonitorView onOpenApprovals={() => setActiveView('approvals')} />}
      {activeView === 'logistics' && <LogisticsView />}
      {activeView === 'approvals' && <ApprovalsView />}
      {activeView === 'recipes' && <RecipesView />}
    </AppShell>
  );
};

export const App: React.FC = () => (
  <AuthProvider>
    <MainRouter />
  </AuthProvider>
);

export default App;
