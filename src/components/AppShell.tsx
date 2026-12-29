import React, { useEffect, useState } from 'react';
import { LogOut, Menu, ShieldAlert, X } from 'lucide-react';
import type { SessionUser } from '../context/AuthContext';
import { ENV } from '../config/env';
import { CalleCafeLogo } from './CalleCafeLogo';

export interface NavItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
}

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
  onCloseDrawer?: () => void;
}

/** Stable top-level sidebar component so React preserves <nav> scrollTop across ticks and state updates. */
const SidebarPanel: React.FC<SidebarPanelProps> = ({
  user,
  navItems,
  activeView,
  onSelectView,
  onLogout,
  onCloseDrawer
}) => (
  <div className="relative flex h-full min-h-0 flex-col overflow-hidden rounded-3xl bg-espresso text-latte border border-roast shadow-roast">
    <div className="pointer-events-none absolute inset-x-0 top-0 h-44 bg-gradient-to-b from-caramel/20 via-caramel/5 to-transparent" />

    <div className="relative shrink-0 p-5 pb-3.5">
      <div className="flex items-center gap-2.5 pr-8 lg:pr-0">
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
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              onSelectView(item.id);
              onCloseDrawer?.();
            }}
            className={`flex w-full min-h-[44px] items-center justify-between rounded-2xl px-3.5 py-2.5 text-sm font-medium transition-colors duration-150 touch-manipulation ${
              active
                ? 'bg-caramel text-white shadow-sm'
                : 'text-latte/80 hover:bg-roast/80 hover:text-latte'
            }`}
          >
            <span className="flex items-center gap-3 min-w-0">
              <Icon className="h-4 w-4 shrink-0" />
              <span className="truncate whitespace-nowrap">{item.label}</span>
            </span>
            {Boolean(item.badge) && (
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums shrink-0 ${active ? 'bg-espresso text-latte' : 'bg-caramel/25 text-caramel'}`}>
                {item.badge}
              </span>
            )}
          </button>
        );
      })}
    </nav>

    <div className="relative shrink-0 border-t border-roast/80 p-4">
      <div className="mb-3 flex items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-roast font-heading font-bold text-caramel">
          {user.displayName.slice(0, 1)}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-latte">{user.displayName}</p>
          <p className="truncate text-xs text-latte/60">{user.role} · {user.branch.replace('Calle ', '')}</p>
        </div>
      </div>
      <button
        type="button"
        onClick={onLogout}
        className="flex w-full min-h-[44px] items-center justify-center gap-2 rounded-2xl bg-roast/70 text-sm font-medium text-latte/90 transition-colors hover:bg-red-900/60 hover:text-white whitespace-nowrap"
      >
        <LogOut className="h-4 w-4" /> Sign Out
      </button>
    </div>
  </div>
);

export const AppShell: React.FC<AppShellProps> = ({
  user, navItems, activeView, onSelectView, onLogout, disciplinaryBanner, pageTitle, pageSubtitle, children
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const mobileTabs = navItems.slice(0, 4);

  return (
    <div className="min-h-[100dvh] bg-canvasLight text-textDark flex">
      {/* Desktop Floating Dark-Roast Sidebar */}
      <aside className="hidden lg:block w-[276px] shrink-0 p-4 sticky top-0 h-[100dvh]">
        <SidebarPanel
          user={user}
          navItems={navItems}
          activeView={activeView}
          onSelectView={onSelectView}
          onLogout={onLogout}
        />
      </aside>

      {/* Mobile Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex h-[100dvh]">
          <div className="fixed inset-0 bg-espresso/60 backdrop-blur-sm" onClick={() => setDrawerOpen(false)} />
          <div className="relative z-10 h-[100dvh] w-[290px] max-w-[85vw] p-3 safe-pt safe-pb">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label="Close menu"
              className="absolute right-6 top-6 z-20 flex h-10 w-10 items-center justify-center rounded-xl bg-roast text-latte"
            >
              <X className="h-5 w-5" />
            </button>
            <SidebarPanel
              user={user}
              navItems={navItems}
              activeView={activeView}
              onSelectView={onSelectView}
              onLogout={onLogout}
              onCloseDrawer={() => setDrawerOpen(false)}
            />
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 safe-pt px-4 pt-4 lg:px-8">
          <div className="glass-panel flex items-center justify-between gap-4 rounded-3xl px-4 py-3.5 lg:px-6">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                aria-label="Open menu"
                className="lg:hidden flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-espresso text-latte"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="min-w-0">
                <h1 className="truncate font-heading text-xl lg:text-2xl font-black tracking-tight text-espresso">{pageTitle}</h1>
                <p className="truncate text-xs lg:text-sm text-roast/70">{pageSubtitle}</p>
              </div>
            </div>
            <div className="hidden sm:flex items-center gap-2 text-xs font-semibold text-roast/80 whitespace-nowrap shrink-0">
              <span className="font-mono text-espresso">{user.emp_id}</span>
              <span className="text-stone-300" aria-hidden="true">·</span>
              <span>{user.branch}</span>
            </div>
          </div>

          {disciplinaryBanner && (
            <div className="mt-3 flex items-center gap-3 rounded-2xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-900">
              <ShieldAlert className="h-5 w-5 shrink-0 text-red-600" />
              <span>
                <strong>Disciplinary Warning:</strong> 3+ strikes recorded this month. Corporate Flexi-Shift perks are revoked until the 1st-of-month reset.
              </span>
            </div>
          )}
        </header>

        <main className="flex-1 px-4 py-5 pb-32 lg:px-8 lg:pb-12">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Nav */}
      <nav aria-label="Mobile quick navigation" className="lg:hidden fixed inset-x-0 bottom-0 z-30 safe-pb px-3 pb-3">
        <div className="flex items-center justify-around rounded-3xl bg-espresso/95 backdrop-blur-xl border border-roast px-2 py-2 shadow-roast">
          {mobileTabs.map((item) => {
            const Icon = item.icon;
            const active = item.id === activeView;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectView(item.id)}
                className={`flex min-h-[44px] min-w-[60px] flex-col items-center justify-center rounded-2xl px-2 py-1 text-[10px] font-semibold transition-colors ${
                  active ? 'bg-caramel text-white' : 'text-latte/75'
                }`}
              >
                <Icon className="h-4 w-4 mb-0.5" />
                <span className="truncate max-w-[64px]">{item.label.split(' ')[0]}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="flex min-h-[44px] min-w-[60px] flex-col items-center justify-center rounded-2xl px-2 py-1 text-[10px] font-semibold text-latte/75"
          >
            <Menu className="h-4 w-4 mb-0.5" />
            More
          </button>
        </div>
      </nav>
    </div>
  );
};
