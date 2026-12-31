import React, { useEffect, useRef, useState } from 'react';
import { ChevronRight, LogOut, ShieldAlert, UserCircle2 } from 'lucide-react';
import type { SessionUser } from '../context/AuthContext';
import { ENV } from '../config/env';
import { CalleCafeLogo } from './CalleCafeLogo';
import { MobileRadialNav } from './MobileRadialNav';

export interface NavItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
}

const NAV_MOTION_MAP: Record<string, string> = {
  owner: 'crown',
  portal: 'pop',
  birthdays: 'wiggle',
  manager: 'tilt',
  hr: 'lift',
  finance: 'tilt',
  logistics: 'drive',
  approvals: 'pop',
  recipes: 'tilt',
  monitor: 'blip',
  kiosk: 'pop'
};

interface AppShellProps {
  user: SessionUser;
  navItems: NavItem[];
  activeView: string;
  onSelectView: (id: string) => void;
  onLogout: () => void;
  disciplinaryBanner: boolean;
  pageTitle: string;
  pageSubtitle: string;
  children: React.ReactNode;
}

/** Isolated 1-second Manila clock so ticking never re-renders or resets the scrollable sidebar nav. */
const SidebarClock: React.FC = React.memo(() => {
  const [clock, setClock] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setClock(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const timeStr = clock.toLocaleTimeString('en-PH', {
    timeZone: 'Asia/Manila',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
  const dateStr = clock.toLocaleDateString('en-PH', {
    timeZone: 'Asia/Manila',
    weekday: 'short',
    month: 'short',
    day: 'numeric'
  });

  return (
    <div className="mt-4 rounded-2xl bg-beanCore border border-roast/80 px-4 py-3 shadow-inner">
      <div className="font-mono text-xl font-bold tracking-wider text-latte tabular-nums">{timeStr}</div>
      <div className="mt-0.5 flex items-center justify-between text-[11px] text-latte/65">
        <span>{dateStr}</span>
        <span className="font-semibold text-emerald-300/90">
          {ENV.IS_DEMO_MODE ? 'DEMO' : 'LIVE'}
        </span>
      </div>
    </div>
  );
});
SidebarClock.displayName = 'SidebarClock';

interface SidebarPanelProps {
  user: SessionUser;
  navItems: NavItem[];
  activeView: string;
  onSelectView: (id: string) => void;
  onLogout: () => void;
}

/** Stable top-level sidebar component so React preserves <nav> scrollTop across ticks and state updates. */
const SidebarPanel: React.FC<SidebarPanelProps> = ({
  user,
  navItems,
  activeView,
  onSelectView,
  onLogout
}) => {
  const isProfileActive = activeView === 'profile';

  return (
    <div className="relative flex h-full min-h-0 flex-col overflow-hidden rounded-3xl bg-espresso text-latte border border-white/10 shadow-lg">
      <div className="relative shrink-0 p-5 pb-3.5">
        <div className="flex items-center gap-2.5">
          <CalleCafeLogo variant="mark" tone="light" />
          <div className="min-w-0">
            <p className="font-heading text-lg font-black leading-none text-latte whitespace-nowrap">Calle Cafe</p>
            <p className="mt-1 text-[10px] font-semibold tracking-[0.22em] text-caramel whitespace-nowrap">BY DON GABRIEL</p>
          </div>
        </div>

        <SidebarClock />
      </div>

      <nav
        aria-label="Primary navigation"
        className="relative flex-1 min-h-0 space-y-1 overflow-y-auto overscroll-contain px-3 pt-1 pb-8"
        style={{ WebkitOverflowScrolling: 'touch' }}
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = item.id === activeView;
          const motionKey = NAV_MOTION_MAP[item.id] ?? 'pop';
          const isLiveMonitor = item.id === 'monitor';
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectView(item.id)}
              className={`group flex w-full min-h-[44px] items-center justify-between rounded-2xl px-3.5 py-2.5 text-sm font-medium transition-colors duration-150 touch-manipulation ${
                active
                  ? 'bg-caramel text-white shadow-sm'
                  : 'text-latte/80 hover:bg-roast/80 hover:text-latte'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon
                  className={`h-4 w-4 shrink-0 nav-icon-motion nav-motion-${motionKey} ${
                    active ? `nav-active-${motionKey}` : ''
                  }`}
                />
                <span className="truncate whitespace-nowrap">{item.label}</span>
              </span>
              <span className="flex items-center gap-1.5 shrink-0">
                {isLiveMonitor && !item.badge && (
                  <span className="relative flex h-2 w-2" aria-label="Live monitoring">
                    <span
                      className={`calle-live-ping absolute inline-flex h-full w-full rounded-full ${
                        active ? 'bg-white' : 'bg-emerald-400'
                      }`}
                    />
                    <span
                      className={`relative inline-flex h-2 w-2 rounded-full ${
                        active ? 'bg-white' : 'bg-emerald-400'
                      }`}
                    />
                  </span>
                )}
                {Boolean(item.badge) && (
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums shrink-0 ${active ? 'bg-espresso text-latte' : 'bg-caramel/25 text-caramel'}`}>
                    {item.badge}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </nav>

      <div className="relative shrink-0 border-t border-roast/80 p-4 space-y-2.5">
        <button
          type="button"
          onClick={() => onSelectView('profile')}
          aria-label="Open My Profile, Company ID, and Kiosk QR"
          aria-current={isProfileActive ? 'page' : undefined}
          className={`group flex w-full items-center gap-3 rounded-2xl p-2 text-left transition-colors ${
            isProfileActive
              ? 'bg-caramel/20 ring-1 ring-caramel text-latte'
              : 'hover:bg-roast/80 text-latte'
          }`}
        >
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl font-heading font-bold transition-transform duration-200 group-hover:scale-105 ${
              isProfileActive ? 'bg-caramel text-white' : 'bg-roast text-caramel'
            }`}
          >
            {user.displayName.slice(0, 1)}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-latte">{user.displayName}</p>
            <p className="truncate text-xs text-latte/65">
              {user.role} · My Profile &amp; ID
            </p>
          </div>
          <ChevronRight className={`h-4 w-4 shrink-0 transition-transform duration-200 group-hover:translate-x-0.5 ${isProfileActive ? 'text-caramel' : 'text-latte/45'}`} />
        </button>
        <button
          type="button"
          onClick={onLogout}
          className="group flex w-full min-h-[44px] items-center justify-center gap-2 rounded-2xl bg-roast/70 text-sm font-medium text-latte/90 transition-colors hover:bg-red-900/60 hover:text-white whitespace-nowrap"
        >
          <LogOut className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" /> Sign Out
        </button>
      </div>
    </div>
  );
};

export const AppShell: React.FC<AppShellProps> = ({
  user, navItems, activeView, onSelectView, onLogout, disciplinaryBanner, pageTitle, pageSubtitle, children
}) => {
  const isProfileActive = activeView === 'profile';
  const mainScrollRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTop = 0;
    }
  }, [activeView]);

  return (
    <div className="h-[100dvh] w-full overflow-hidden bg-canvasLight text-textDark flex print:h-auto print:overflow-visible">
      {/* Desktop Floating Dark-Roast Sidebar */}
      <aside className="hidden lg:block lg:w-[248px] xl:w-[276px] shrink-0 p-4 h-full print:hidden">
        <SidebarPanel
          user={user}
          navItems={navItems}
          activeView={activeView}
          onSelectView={onSelectView}
          onLogout={onLogout}
        />
      </aside>

      {/* Main Column — Fixed Floating Header Cap + Dedicated Scroll Viewport */}
      <div className="flex-1 min-w-0 flex flex-col h-full overflow-hidden print:h-auto print:overflow-visible">
        <header className="shrink-0 z-30 bg-canvasLight safe-pt px-3 pt-3 pb-2 sm:px-4 sm:pt-3.5 sm:pb-2.5 lg:px-8 lg:pt-4 lg:pb-3 print:hidden">
          <div className="flex items-center justify-between gap-2.5 sm:gap-3 rounded-3xl bg-white border border-stone-200/85 shadow-glass px-3.5 py-2.5 sm:px-4 sm:py-3 lg:px-6 lg:py-3.5">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
              <div className="lg:hidden shrink-0">
                <CalleCafeLogo variant="mark" tone="dark" static sizeClass="h-8 w-10 sm:h-9 sm:w-11" />
              </div>
              <div className="min-w-0">
                <h1 className="truncate font-heading text-base sm:text-xl lg:text-2xl font-black tracking-tight text-espresso">
                  {pageTitle}
                </h1>
                <p className="truncate text-[11px] sm:text-xs lg:text-sm text-roast/70">{pageSubtitle}</p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onSelectView('profile')}
              aria-label="Open My Profile, Company ID, and Kiosk QR"
              className={`inline-flex items-center gap-2 rounded-2xl px-2.5 sm:px-3.5 min-h-[40px] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                isProfileActive
                  ? 'bg-espresso text-latte'
                  : 'bg-latte/60 text-roast hover:bg-latte border border-stone-200/80'
              }`}
            >
              <UserCircle2 className="h-4 w-4 shrink-0 text-caramel" />
              <span className="hidden sm:inline font-mono">{user.emp_id}</span>
              <span className="hidden md:inline opacity-40" aria-hidden="true">·</span>
              <span className="hidden md:inline">{user.branch}</span>
              <span className="sm:hidden">Profile</span>
            </button>
          </div>

          {disciplinaryBanner && (
            <div className="mt-2.5 flex items-center gap-3 rounded-2xl bg-red-50 border border-red-200 px-3.5 py-2.5 sm:px-4 sm:py-3 text-xs sm:text-sm text-red-900">
              <ShieldAlert className="h-5 w-5 shrink-0 text-red-600" />
              <span>
                <strong>Disciplinary Warning:</strong> 3+ strikes recorded this month. Corporate Flexi-Shift perks are revoked until the 1st-of-month reset.
              </span>
            </div>
          )}
        </header>

        <main
          ref={mainScrollRef}
          className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain px-3 pt-2 pb-24 sm:px-4 sm:pt-2.5 lg:px-8 lg:pt-3 lg:pb-12 print:overflow-visible print:p-0"
          style={{ WebkitOverflowScrolling: 'touch' }}
        >
          {children}
        </main>
      </div>

      {/* Mobile Single-Button Draggable Radial Menu (auto-dims & edge-tucks when idle) */}
      <MobileRadialNav
        navItems={navItems}
        activeView={activeView}
        userDisplayName={user.displayName}
        userRole={user.role}
        onSelectView={onSelectView}
        onLogout={onLogout}
      />
    </div>
  );
};
