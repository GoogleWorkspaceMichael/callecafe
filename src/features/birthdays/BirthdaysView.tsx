import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Cake, RefreshCw, Search } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { repos } from '../../di/container';
import { todayManilaIso } from '../../core/utils/deviceInfo';
import { getMonthTitle, getMonthlyBirthdayCelebrants } from '../../domain/hr/EmployeeIdentityEngine';
import type { Location, Staff } from '../../types/database.types';
import { BirthdayCelebrantsCard } from '../../components/BirthdayCelebrantsCard';
import { CompanyIdCardModal } from '../../components/CompanyIdCardModal';
import { WorkspaceSkeleton } from '../../components/Skeleton';
import { TableAccessBanner, extractLoadErrorMessage } from '../../components/TableAccessBanner';

const CAN_INSPECT_FULL_ID_ROLES = new Set(['Owner', 'Admin', 'HR']);

export const BirthdaysView: React.FC = () => {
  const { user } = useAuth();
  const [staff, setStaff] = useState<Staff[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadErrors, setLoadErrors] = useState<string[]>([]);
  const [branchFilter, setBranchFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIdStaff, setSelectedIdStaff] = useState<Staff | null>(null);

  const todayIso = todayManilaIso();
  const monthTitle = getMonthTitle(todayIso);
  const canInspectFullId = Boolean(user && CAN_INSPECT_FULL_ID_ROLES.has(user.role));

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);

    const [staffRes, locRes] = await Promise.allSettled([
      repos.staff.list(),
      repos.locations.list()
    ]);

    const errors: string[] = [];
    if (staffRes.status === 'fulfilled') setStaff(staffRes.value);
    else errors.push(extractLoadErrorMessage('staff', staffRes.reason));

    if (locRes.status === 'fulfilled') setLocations(locRes.value);
    else errors.push(extractLoadErrorMessage('locations', locRes.reason));

    setLoadErrors(errors);
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const monthCelebrants = useMemo(
    () => getMonthlyBirthdayCelebrants(staff, todayIso, branchFilter),
    [staff, todayIso, branchFilter]
  );

  const todayCount = monthCelebrants.filter((c) => c.isToday).length;

  const branchOptions = useMemo(() => {
    const names = new Set<string>();
    locations.forEach((l) => names.add(l.name));
    staff.forEach((s) => {
      if (s.branch) names.add(s.branch);
    });
    return Array.from(names).sort();
  }, [locations, staff]);

  if (loading) {
    return <WorkspaceSkeleton />;
  }

  return (
    <div className="space-y-6">
      <TableAccessBanner errors={loadErrors} onRetry={() => void load(true)} />

      {/* Header & Filter Bar */}
      <section className="coffee-card p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-11 w-11 rounded-2xl bg-espresso text-amber-300 flex items-center justify-center shrink-0">
              <Cake className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-heading text-xl font-bold text-espresso truncate">
                {monthTitle} Birthday Celebrants
              </h2>
              <p className="text-xs text-roast/70 mt-0.5 tabular-nums">
                {monthCelebrants.length} team {monthCelebrants.length === 1 ? 'member' : 'members'} in {monthTitle}
                {todayCount > 0 ? ` · ${todayCount} celebrating today` : ''}
                {' · '}
                {canInspectFullId
                  ? 'Click any ID card to inspect full Company ID'
                  : 'Birth dates are kept private'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 sm:flex-none sm:w-60">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-roast/45" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search name, role, or ID..."
                className="input-field pl-9 min-h-[42px] text-xs"
              />
            </div>
            <select
              aria-label="Filter celebrants by branch"
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="input-field w-auto min-h-[42px] text-xs"
            >
              <option value="ALL">All Branches</option>
              {branchOptions.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => void load(true)}
              disabled={refreshing}
              className="btn-ghost min-h-[42px] px-3.5 text-xs whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>
      </section>

      {/* Company-ID-Style Celebrant Gallery */}
      <BirthdayCelebrantsCard
        staffList={staff}
        branchFilter={branchFilter}
        searchQuery={searchQuery}
        onSelectStaff={canInspectFullId ? (s) => setSelectedIdStaff(s) : undefined}
      />

      {canInspectFullId && (
        <CompanyIdCardModal staff={selectedIdStaff} onClose={() => setSelectedIdStaff(null)} />
      )}
    </div>
  );
};
