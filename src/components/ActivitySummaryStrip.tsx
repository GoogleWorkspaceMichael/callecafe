import React, { useEffect, useState } from 'react';
import { ArrowRight, RefreshCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { canViewDeviceLogins } from '../config/constants';
import { repos } from '../di/container';
import { todayManilaIso } from '../core/utils/deviceInfo';
import type { LoginEvent, ShiftLog } from '../types/database.types';

interface ActivitySummaryStripProps {
  onOpenMonitor?: () => void;
  title?: string;
}

/**
 * Compact 1-row live activity strip for HR Hub and Finance Hub.
 * Device login counts are visible to Admin only; HR/Finance see shift punch counts.
 */
export const ActivitySummaryStrip: React.FC<ActivitySummaryStripProps> = ({
  onOpenMonitor,
  title = 'Today’s Branch Activity'
}) => {
  const { user } = useAuth();
  const isAdmin = canViewDeviceLogins(user?.role);
  const [loginEvents, setLoginEvents] = useState<LoginEvent[]>([]);
  const [shiftLogs, setShiftLogs] = useState<ShiftLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [loginTableMissing, setLoginTableMissing] = useState(false);

  const load = async () => {
    setLoading(true);
    const [lRes, sRes] = await Promise.allSettled([
      isAdmin ? repos.loginEvents.list() : Promise.resolve([] as LoginEvent[]),
      repos.shiftLogs.list()
    ]);
    if (isAdmin) {
      if (lRes.status === 'fulfilled') {
        setLoginEvents(lRes.value);
        setLoginTableMissing(false);
      } else {
        setLoginTableMissing(true);
      }
    } else {
      setLoginEvents([]);
      setLoginTableMissing(false);
    }
    if (sRes.status === 'fulfilled') {
      setShiftLogs(sRes.value);
    }
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, [isAdmin]);

  const today = todayManilaIso();
  const todayLogins = isAdmin
    ? loginEvents.filter((e) => e.event_date === today && e.event_type === 'LOGIN')
    : [];
  const uniqueLoggedInUsers = new Set(todayLogins.map((e) => e.emp_id)).size;
  const activeBranches = new Set([
    ...todayLogins.map((e) => e.branch),
    ...shiftLogs.filter((s) => s.date === today).map((s) => s.punched_in_branch ?? s.branch)
  ]).size;
  const todayPunches = shiftLogs.filter((s) => s.date === today && !s.is_invalidated);
  const onDutyCount = todayPunches.filter((s) => s.time_in && !s.time_out).length;
  const onBreakCount = todayPunches.filter((s) => s.break_start && !s.break_end && !s.time_out).length;

  return (
    <section className="coffee-card px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
      <div className="min-w-0">
        <p className="text-xs font-semibold text-roast/65">{title}</p>
        {loading ? (
          <div className="mt-1.5 h-5 w-64 rounded bg-latte/70 animate-pulse" />
        ) : (
          <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-espresso tabular-nums">
            {isAdmin && (
              <>
                <span>
                  <strong className="font-heading font-bold">{loginTableMissing ? '—' : uniqueLoggedInUsers}</strong>{' '}
                  <span className="text-roast/70">logged in today</span>
                </span>
                <span className="text-stone-300" aria-hidden="true">·</span>
              </>
            )}
            <span>
              <strong className="font-heading font-bold">{activeBranches}</strong>{' '}
              <span className="text-roast/70">active branches</span>
            </span>
            <span className="text-stone-300" aria-hidden="true">·</span>
            <span>
              <strong className="font-heading font-bold">{onDutyCount}</strong>{' '}
              <span className="text-roast/70">on duty</span>
            </span>
            <span className="text-stone-300" aria-hidden="true">·</span>
            <span>
              <strong className="font-heading font-bold">{onBreakCount}</strong>{' '}
              <span className="text-roast/70">on break</span>
            </span>
          </div>
        )}
        {isAdmin && loginTableMissing && !loading && (
          <p className="mt-1 text-xs text-amber-800">
            Run the Supabase SQL update to start capturing app login events.
          </p>
        )}
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={load}
          aria-label="Refresh activity summary"
          className="btn-ghost min-h-[40px] px-3 text-xs whitespace-nowrap shrink-0"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
        {onOpenMonitor && (
          <button
            type="button"
            onClick={onOpenMonitor}
            className="btn-primary min-h-[40px] px-4 text-xs whitespace-nowrap shrink-0"
          >
            Open Activity Monitor <ArrowRight className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </section>
  );
};
