import React, { useEffect, useMemo, useState } from 'react';
import { Cake, Sparkles } from 'lucide-react';
import { cipherService, photoStorage } from '../di/container';
import { todayManilaIso } from '../core/utils/deviceInfo';
import {
  getEffectiveStoreCollageTiles,
  subscribeStoreCollage,
  type StoreCollagePhoto
} from '../core/storage/StoreCollageStore';
import { resolvePunchPhotoUrl } from '../domain/attendance/ShiftLogHelper';
import {
  formatCompanyIdName,
  getMonthTitle,
  getMonthlyBirthdayCelebrants,
  type BirthdayCelebrant
} from '../domain/hr/EmployeeIdentityEngine';
import type { Staff } from '../types/database.types';
import { CalleCafeLogo } from './CalleCafeLogo';

const CLASSIC_MONO = "'JetBrains Mono', 'Courier New', monospace";
const SCRIPT_FONT = "'Allura', 'Brush Script MT', 'Snell Roundhand', cursive";

export interface BirthdayCelebrantsCardProps {
  staffList: Staff[];
  branchFilter?: string;
  searchQuery?: string;
  onSelectStaff?: (staff: Staff) => void;
}

interface CompanyIdBirthdayBadgeProps {
  celebrant: BirthdayCelebrant;
  displayName: string;
  photoUrl: string | null;
  collageTiles: StoreCollagePhoto[];
  monthTitle: string;
  onSelect?: (staff: Staff) => void;
}

const CompanyIdBirthdayBadge: React.FC<CompanyIdBirthdayBadgeProps> = ({
  celebrant,
  displayName,
  photoUrl,
  collageTiles,
  monthTitle,
  onSelect
}) => {
  const { staff, isToday } = celebrant;
  const initials =
    displayName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? '')
      .join('') || 'CC';

  const clickable = Boolean(onSelect);

  return (
    <div
      onClick={clickable ? () => onSelect?.(staff) : undefined}
      role={clickable ? 'button' : undefined}
      tabIndex={clickable ? 0 : undefined}
      onKeyDown={
        clickable
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelect?.(staff);
              }
            }
          : undefined
      }
      className={`group w-full max-w-[324px] mx-auto rounded-[24px] overflow-hidden border-2 bg-[#FAF8F5] flex flex-col justify-between transition-all ${
        isToday
          ? 'border-[#C67C4E] shadow-lg'
          : 'border-[#3D2516] shadow-sm'
      } ${clickable ? 'cursor-pointer hover:-translate-y-0.5 hover:shadow-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-caramel' : ''}`}
    >
      {/* Espresso Brand Header (matches Official Calle Cafe Company ID) */}
      <div className="bg-[#1C0F0A] text-[#FAF8F5] px-4 pt-3.5 pb-3.5 relative z-10">
        <div className="mx-auto mb-2.5 h-2 w-14 rounded-full bg-[#3D2516] border border-[#C67C4E]/45" />
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <CalleCafeLogo variant="mark" tone="light" static sizeClass="h-10 w-[50px] shrink-0" />
            <div className="min-w-0">
              <div
                className="text-[26px] leading-[0.95] text-[#F5ECE0] select-none truncate"
                style={{ fontFamily: SCRIPT_FONT }}
              >
                Calle Cafe
              </div>
              <div className="text-[7.5px] font-semibold tracking-[0.16em] uppercase text-[#C67C4E] mt-1 truncate">
                by Don Gabriel Corporation
              </div>
            </div>
          </div>
          {isToday && (
            <Sparkles className="h-4 w-4 text-amber-300 shrink-0" aria-label="Celebrating Today" />
          )}
        </div>
        <div className="mt-2.5 h-[2px] w-full bg-gradient-to-r from-[#C67C4E] via-[#F1E9DB]/50 to-transparent" />
      </div>

      {/* Middle Region with Blurred 2x2 Store Collage Backdrop + Frosted Scrim */}
      <div className="relative px-5 py-5 flex-1 flex flex-col items-center justify-center text-center overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 grid grid-cols-2 grid-rows-2 scale-105 blur-[3px] opacity-75"
        >
          {collageTiles.map((tile) => (
            <img
              key={tile.id}
              src={tile.src}
              alt=""
              className="h-full w-full object-cover"
            />
          ))}
        </div>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[#FAF8F5]/78"
        />

        <div className="relative z-10 w-full flex flex-col items-center">
          {/* 1x1 Portrait Frame */}
          <div
            className={`h-28 w-28 aspect-square rounded-2xl overflow-hidden border-[3px] shadow-md flex items-center justify-center ${
              isToday ? 'border-[#C67C4E] bg-[#1C0F0A]' : 'border-[#C67C4E]/85 bg-[#F1E9DB]'
            }`}
          >
            {photoUrl ? (
              <img
                src={photoUrl}
                alt={`1x1 portrait of ${displayName}`}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            ) : (
              <span
                className={`font-heading text-3xl font-black ${
                  isToday ? 'text-amber-200' : 'text-[#3D2516]'
                }`}
              >
                {initials}
              </span>
            )}
          </div>

          <h4 className="mt-3.5 font-heading text-lg font-extrabold text-[#1C0F0A] leading-tight break-words max-w-full drop-shadow-[0_1px_0_rgba(250,248,245,0.9)]">
            {displayName}
          </h4>
          <p className="mt-1 text-[11px] font-bold uppercase tracking-[1.8px] text-[#9A5328] truncate max-w-full">
            {staff.role}
          </p>

          {/* Privacy-First Info Panel: Strictly Employee ID & Home Branch (Zero Birth Dates) */}
          <div className="mt-3.5 w-full rounded-xl border border-[#3D2516]/20 bg-[#FAF8F5]/92 px-3.5 py-2.5 text-xs space-y-1.5 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#3D2516]/70 font-semibold shrink-0">Employee ID</span>
              <span
                className="font-bold text-[#1C0F0A] tabular-nums"
                style={{ fontFamily: CLASSIC_MONO }}
              >
                {staff.emp_id}
              </span>
            </div>
            <div className="border-t border-[#3D2516]/10" />
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#3D2516]/70 font-semibold shrink-0">Home Branch</span>
              <span className="font-bold text-[#1C0F0A] text-right truncate">{staff.branch}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Celebratory Bottom Band (No Birth Date Shown) */}
      <div
        className={`px-4 py-2.5 text-center relative z-10 flex items-center justify-center gap-1.5 ${
          isToday ? 'bg-[#9A5328] text-[#FAF8F5]' : 'bg-[#3D2516] text-[#F1E9DB]'
        }`}
      >
        <Cake className="h-3.5 w-3.5 shrink-0 text-amber-200" />
        <p className="text-[9.5px] font-bold tracking-[2px] uppercase truncate">
          {isToday ? 'Happy Birthday · Today' : `${monthTitle} Birthday Celebrant`}
        </p>
      </div>
    </div>
  );
};

export const BirthdayCelebrantsCard: React.FC<BirthdayCelebrantsCardProps> = ({
  staffList,
  branchFilter,
  searchQuery = '',
  onSelectStaff
}) => {
  const todayIso = todayManilaIso();
  const monthTitle = getMonthTitle(todayIso);

  const [collageTiles, setCollageTiles] = useState<StoreCollagePhoto[]>(() =>
    getEffectiveStoreCollageTiles()
  );
  const [resolvedNames, setResolvedNames] = useState<Record<string, string>>({});
  const [resolvedPhotos, setResolvedPhotos] = useState<Record<string, string | null>>({});

  useEffect(() => {
    setCollageTiles(getEffectiveStoreCollageTiles());
    return subscribeStoreCollage(() => setCollageTiles(getEffectiveStoreCollageTiles()));
  }, []);

  const celebrants = useMemo(
    () => getMonthlyBirthdayCelebrants(staffList, todayIso, branchFilter),
    [staffList, todayIso, branchFilter]
  );

  useEffect(() => {
    let cancelled = false;
    const storage = photoStorage;
    const signPath = storage ? (path: string) => storage.createSignedUrl(path, 180) : undefined;

    const resolveAll = async () => {
      const results = await Promise.all(
        celebrants.map(async ({ staff }) => {
          const [full, first, middle, last, photoUrl] = await Promise.all([
            cipherService.resolvePlain(staff.name),
            staff.first_name ? cipherService.resolvePlain(staff.first_name) : Promise.resolve(''),
            staff.middle_name ? cipherService.resolvePlain(staff.middle_name) : Promise.resolve(''),
            staff.last_name ? cipherService.resolvePlain(staff.last_name) : Promise.resolve(''),
            resolvePunchPhotoUrl(staff.reference_photo, signPath)
          ]);
          const formatted = formatCompanyIdName({
            firstName: first,
            middleName: middle,
            lastName: last,
            fallbackFullName: full
          });
          return {
            empId: staff.emp_id,
            name: formatted || full || staff.emp_id,
            photoUrl
          };
        })
      );
      if (!cancelled) {
        const nextNames: Record<string, string> = {};
        const nextPhotos: Record<string, string | null> = {};
        for (const r of results) {
          nextNames[r.empId] = r.name;
          nextPhotos[r.empId] = r.photoUrl;
        }
        setResolvedNames(nextNames);
        setResolvedPhotos(nextPhotos);
      }
    };
    void resolveAll();
    return () => {
      cancelled = true;
    };
  }, [celebrants]);

  const filteredCelebrants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return celebrants;
    return celebrants.filter(({ staff }) => {
      const name = (resolvedNames[staff.emp_id] ?? cipherService.decryptName(staff.name) ?? '').toLowerCase();
      return (
        name.includes(q) ||
        staff.emp_id.toLowerCase().includes(q) ||
        staff.role.toLowerCase().includes(q) ||
        staff.branch.toLowerCase().includes(q)
      );
    });
  }, [celebrants, resolvedNames, searchQuery]);

  const todayCelebrants = filteredCelebrants.filter((c) => c.isToday);
  const otherMonthCelebrants = filteredCelebrants.filter((c) => !c.isToday);

  if (filteredCelebrants.length === 0) {
    return (
      <div className="coffee-card p-10 text-center space-y-2">
        <div className="mx-auto h-12 w-12 rounded-2xl bg-latte text-caramel flex items-center justify-center">
          <Cake className="h-6 w-6" />
        </div>
        <h3 className="font-heading text-base font-bold text-espresso">
          No {monthTitle} Birthday Celebrants Found
        </h3>
        <p className="text-xs text-roast/65 max-w-md mx-auto">
          {searchQuery.trim()
            ? `No celebrants match "${searchQuery.trim()}". Try clearing your search or switching to All Branches.`
            : `No active employees have a birthday recorded for ${monthTitle}${
                branchFilter && branchFilter !== 'ALL' ? ` at ${branchFilter}` : ''
              }.`}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {todayCelebrants.length > 0 && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-stone-200 pb-3">
            <div>
              <h3 className="font-heading text-lg font-bold text-espresso flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-caramel" />
                Celebrating Today
              </h3>
              <p className="text-xs text-roast/65 mt-0.5">
                {todayCelebrants.length} team {todayCelebrants.length === 1 ? 'member' : 'members'} celebrating today across Calle Cafe
              </p>
            </div>
          </div>
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {todayCelebrants.map((item) => (
              <CompanyIdBirthdayBadge
                key={item.staff.emp_id}
                celebrant={item}
                displayName={
                  resolvedNames[item.staff.emp_id] ??
                  formatCompanyIdName({ fallbackFullName: cipherService.decryptName(item.staff.name) }) ??
                  item.staff.emp_id
                }
                photoUrl={resolvedPhotos[item.staff.emp_id] ?? null}
                collageTiles={collageTiles}
                monthTitle={monthTitle}
                onSelect={onSelectStaff}
              />
            ))}
          </div>
        </section>
      )}

      {otherMonthCelebrants.length > 0 && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-stone-200 pb-3">
            <div>
              <h3 className="font-heading text-lg font-bold text-espresso">
                {todayCelebrants.length > 0
                  ? `More ${monthTitle} Celebrants`
                  : `${monthTitle} Birthday Celebrants`}
              </h3>
              <p className="text-xs text-roast/65 mt-0.5">
                {otherMonthCelebrants.length} team {otherMonthCelebrants.length === 1 ? 'member' : 'members'} · Birth dates kept private
              </p>
            </div>
          </div>
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {otherMonthCelebrants.map((item) => (
              <CompanyIdBirthdayBadge
                key={item.staff.emp_id}
                celebrant={item}
                displayName={
                  resolvedNames[item.staff.emp_id] ??
                  formatCompanyIdName({ fallbackFullName: cipherService.decryptName(item.staff.name) }) ??
                  item.staff.emp_id
                }
                photoUrl={resolvedPhotos[item.staff.emp_id] ?? null}
                collageTiles={collageTiles}
                monthTitle={monthTitle}
                onSelect={onSelectStaff}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
