import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LayoutGrid, LogOut, UserCircle2, X } from 'lucide-react';
import type { NavItem } from './AppShell';

export interface MobileRadialNavProps {
  navItems: NavItem[];
  activeView: string;
  userDisplayName: string;
  userRole: string;
  onSelectView: (id: string) => void;
  onLogout: () => void;
}

interface NavNode {
  id: string;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface DockPos {
  side: 'left' | 'right';
  yRatio: number; // 0.16 .. 0.88 of viewport height
}

const STORAGE_KEY = 'calle_mobile_radial_dock_v1';
const BUTTON_SIZE = 54;
const EDGE_MARGIN = 14;
const IDLE_DELAY_MS = 2600;

function loadSavedDock(): DockPos {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DockPos>;
      const side = parsed.side === 'left' ? 'left' : 'right';
      const yRatio =
        typeof parsed.yRatio === 'number' && Number.isFinite(parsed.yRatio)
          ? Math.min(0.88, Math.max(0.16, parsed.yRatio))
          : 0.84;
      return { side, yRatio };
    }
  } catch {
    // Ignore storage issues
  }
  return { side: 'right', yRatio: 0.84 };
}

function saveDock(pos: DockPos): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(pos));
  } catch {
    // Ignore storage issues
  }
}

function shortenNavLabel(label: string): string {
  const map: Record<string, string> = {
    'Owner Overview': 'Owner',
    'Staff Portal': 'Portal',
    'Command Center': 'Command',
    'Finance P&L': 'Finance',
    'Supply Chain': 'Supply',
    'Recipe Book': 'Recipes',
    'Activity Monitor': 'Monitor',
    'Store Kiosk': 'Kiosk',
    'My Profile': 'Profile'
  };
  return map[label] ?? label;
}

export const MobileRadialNav: React.FC<MobileRadialNavProps> = ({
  navItems,
  activeView,
  userDisplayName,
  userRole,
  onSelectView,
  onLogout
}) => {
  const [open, setOpen] = useState(false);
  const [dock, setDock] = useState<DockPos>(() =>
    typeof window !== 'undefined' ? loadSavedDock() : { side: 'right', yRatio: 0.84 }
  );
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 390,
    h: typeof window !== 'undefined' ? window.innerHeight : 844
  }));
  const [dragCoords, setDragCoords] = useState<{ x: number; y: number } | null>(null);
  const [dimmed, setDimmed] = useState(false);
  const [scrollingDown, setScrollingDown] = useState(false);

  const idleTimerRef = useRef<number | null>(null);
  const lastScrollYRef = useRef(0);
  const pointerStartRef = useRef<{ x: number; y: number; btnX: number; btnY: number; moved: boolean } | null>(null);

  const resetIdleTimer = useCallback(() => {
    setDimmed(false);
    if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    idleTimerRef.current = window.setTimeout(() => {
      setDimmed(true);
    }, IDLE_DELAY_MS);
  }, []);

  useEffect(() => {
    resetIdleTimer();
    const onResize = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
    };
    const onScroll = () => {
      const y = window.scrollY;
      if (y > lastScrollYRef.current + 12) {
        setScrollingDown(true);
      } else if (y < lastScrollYRef.current - 12) {
        setScrollingDown(false);
        resetIdleTimer();
      }
      lastScrollYRef.current = y;
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll);
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    };
  }, [resetIdleTimer]);

  useEffect(() => {
    if (!open) return;
    setDimmed(false);
    setScrollingDown(false);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  // Combine role navigation items + My Profile cleanly (Sign Out gets its own dedicated footer pill)
  const navNodes = useMemo<NavNode[]>(() => {
    const base: NavNode[] = navItems.map((item) => ({
      id: item.id,
      label: item.label,
      shortLabel: shortenNavLabel(item.label),
      icon: item.icon
    }));
    return [
      {
        id: 'profile',
        label: 'My Profile',
        shortLabel: 'Profile',
        icon: UserCircle2
      },
      ...base
    ];
  }, [navItems]);

  // Compute docked center coordinates of the single floating trigger button
  const dockedCenter = useMemo(() => {
    const half = BUTTON_SIZE / 2;
    const x = dock.side === 'right' ? viewport.w - EDGE_MARGIN - half : EDGE_MARGIN + half;
    const rawY = viewport.h * dock.yRatio;
    const y = Math.min(viewport.h - 68, Math.max(78, rawY));
    return { x, y };
  }, [dock, viewport]);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (open) return;
    resetIdleTimer();
    e.currentTarget.setPointerCapture(e.pointerId);
    pointerStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      btnX: dockedCenter.x,
      btnY: dockedCenter.y,
      moved: false
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const start = pointerStartRef.current;
    if (!start || open) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (!start.moved && Math.hypot(dx, dy) > 8) {
      start.moved = true;
    }
    if (start.moved) {
      const half = BUTTON_SIZE / 2;
      const nextX = Math.max(half + 6, Math.min(viewport.w - half - 6, start.btnX + dx));
      const nextY = Math.max(72, Math.min(viewport.h - 62, start.btnY + dy));
      setDragCoords({ x: nextX, y: nextY });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const start = pointerStartRef.current;
    pointerStartRef.current = null;
    if (!start) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if not captured
    }

    if (start.moved && dragCoords) {
      const nextSide: 'left' | 'right' = dragCoords.x < viewport.w / 2 ? 'left' : 'right';
      const nextYRatio = Math.min(0.88, Math.max(0.16, dragCoords.y / Math.max(1, viewport.h)));
      const nextDock: DockPos = { side: nextSide, yRatio: nextYRatio };
      setDock(nextDock);
      saveDock(nextDock);
      setDragCoords(null);
      resetIdleTimer();
    } else {
      setDragCoords(null);
      setOpen(true);
    }
  };

  const handleSelectNode = (id: string) => {
    setOpen(false);
    resetIdleTimer();
    onSelectView(id);
  };

  const handleLogoutClick = () => {
    setOpen(false);
    resetIdleTimer();
    onLogout();
  };

  const activeCenter = dragCoords ?? dockedCenter;
  const isSoftTucked = !open && !dragCoords && (dimmed || scrollingDown);
  const tuckShiftX = isSoftTucked ? (dock.side === 'right' ? 12 : -12) : 0;
  const gridColsClass = navNodes.length <= 4 ? 'grid-cols-2 max-w-[240px]' : 'grid-cols-3 max-w-[336px]';

  return (
    <div className="lg:hidden print:hidden">
      {/* Full-Viewport Aligned Navigation Overlay */}
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Calle Cafe mobile navigation"
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-40 flex h-[100dvh] flex-col bg-[#120A07]/85 backdrop-blur-md"
        >
          {/* Top Identity Header */}
          <div className="safe-pt shrink-0 px-5 pt-5 pb-3 text-center pointer-events-none">
            <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-caramel">
              Calle Cafe Navigation
            </p>
            <p className="mt-0.5 font-heading text-sm font-bold text-[#FAF8F5] truncate">
              {userDisplayName} · <span className="text-caramel">{userRole}</span>
            </p>
          </div>

          {/* Centered Aligned Circular Launcher Grid */}
          <div className="flex-1 min-h-0 flex items-center justify-center px-5 py-2">
            <nav
              aria-label="Mobile quick navigation"
              onClick={(e) => e.stopPropagation()}
              className={`w-full ${gridColsClass} max-h-full overflow-y-auto overscroll-contain rounded-[28px] border border-white/15 bg-[#1C0F0A]/95 px-5 py-6 shadow-[0_24px_60px_rgba(0,0,0,0.65)]`}
            >
              <div className={`grid ${navNodes.length <= 4 ? 'grid-cols-2 gap-x-6 gap-y-6' : 'grid-cols-3 gap-x-3 gap-y-5'}`}>
                {navNodes.map((node, idx) => {
                  const Icon = node.icon;
                  const isActive = activeView === node.id;
                  return (
                    <button
                      key={node.id}
                      type="button"
                      onClick={() => handleSelectNode(node.id)}
                      aria-label={node.label}
                      aria-current={isActive ? 'page' : undefined}
                      style={{ transitionDelay: `${Math.min(idx * 16, 160)}ms` }}
                      className="group flex flex-col items-center justify-start gap-2 rounded-2xl py-1 transition-all duration-150 active:scale-95 focus:outline-none"
                    >
                      <span
                        className={`flex h-12 w-12 items-center justify-center rounded-full shadow-lg transition-all ${
                          isActive
                            ? 'bg-[#FAF8F5] text-espresso ring-[3px] ring-caramel ring-offset-2 ring-offset-[#1C0F0A] shadow-[0_0_22px_rgba(198,124,78,0.6)] scale-105'
                            : 'bg-[#FAF8F5] text-espresso border border-stone-200/90 group-hover:border-caramel group-hover:scale-105'
                        }`}
                      >
                        <Icon className="h-5 w-5" />
                      </span>
                      <span
                        className={`max-w-full truncate rounded-full px-2.5 py-0.5 text-[11px] font-bold leading-tight tracking-tight ${
                          isActive
                            ? 'bg-caramel text-white shadow-sm'
                            : 'bg-white/10 text-[#FAF8F5]'
                        }`}
                      >
                        {node.shortLabel}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Cleanly Separated Sign Out Action (prevents accidental taps) */}
              <div className="mt-5 flex justify-center border-t border-white/10 pt-4">
                <button
                  type="button"
                  onClick={handleLogoutClick}
                  className="inline-flex items-center gap-2 rounded-full border border-red-400/35 bg-[#3A1616]/90 px-4 py-2 text-xs font-semibold text-red-100 shadow-sm transition-transform active:scale-95 hover:bg-red-900/90"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign Out
                </button>
              </div>
            </nav>
          </div>

          {/* Dedicated Bottom Close Button (never collides with grid items) */}
          <div className="safe-pb shrink-0 flex flex-col items-center justify-center pt-3 pb-6">
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close navigation menu"
              className="flex h-[54px] w-[54px] items-center justify-center rounded-full border-2 border-[#FAF8F5]/80 bg-gradient-to-br from-[#D9915B] to-[#B86839] text-espresso shadow-[0_0_28px_rgba(198,124,78,0.55)] transition-transform active:scale-95"
            >
              <X className="h-6 w-6 stroke-[2.5]" />
            </button>
          </div>
        </div>
      )}

      {/* Single Rounded Draggable Floating Action Trigger (shown when menu is closed) */}
      {!open && (
        <button
          type="button"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          aria-label="Open navigation menu (drag to move)"
          aria-expanded={false}
          style={{
            left: `${activeCenter.x}px`,
            top: `${activeCenter.y}px`,
            width: `${BUTTON_SIZE}px`,
            height: `${BUTTON_SIZE}px`,
            transform: `translate(calc(-50% + ${tuckShiftX}px), -50%)`
          }}
          className={`fixed z-40 flex items-center justify-center rounded-full touch-none select-none shadow-[0_10px_28px_rgba(28,15,10,0.42)] transition-all ${
            dragCoords ? 'duration-0 scale-105 opacity-100' : 'duration-300 ease-out'
          } ${
            isSoftTucked
              ? 'bg-espresso/90 text-caramel border-2 border-caramel/50 opacity-55 hover:opacity-100'
              : 'bg-espresso text-latte border-2 border-caramel/85 opacity-95 hover:opacity-100'
          }`}
        >
          <LayoutGrid className="h-5 w-5 text-caramel" />
        </button>
      )}
    </div>
  );
};
