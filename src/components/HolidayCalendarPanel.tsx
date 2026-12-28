import React, { useMemo, useState } from 'react';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  List,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X
} from 'lucide-react';
import Swal from 'sweetalert2';
import { useAuth } from '../context/AuthContext';
import { canManageHolidays } from '../config/constants';
import { repos } from '../di/container';
import { generateUuid, todayManilaIso } from '../core/utils/deviceInfo';
import { buildCalendarMonthGrid } from '../domain/attendance/DailyFloorStatusHelper';
import {
  getPhilippineHolidaysForYear,
  mergeWithPhilippineHolidays,
  type CalendarHoliday
} from '../domain/payroll/PhilippineHolidayCalendar';
import type { Holiday } from '../types/database.types';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
] as const;

const DAY_HEADERS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export interface HolidayCalendarPanelProps {
  holidays: Holiday[];
  onRefresh: () => Promise<void> | void;
}

export const HolidayCalendarPanel: React.FC<HolidayCalendarPanelProps> = ({
  holidays,
  onRefresh
}) => {
  const { user } = useAuth();
  const canEdit = canManageHolidays(user?.role);

  const todayIso = todayManilaIso();
  const [todayYear, todayMonthNum] = todayIso.split('-').map(Number);
  const defaultYear = todayYear >= 2024 && todayYear <= 2030 ? todayYear : 2026;
  const defaultMonth0 = (todayMonthNum ?? 1) - 1;

  const [viewMode, setViewMode] = useState<'calendar' | 'list'>('calendar');
  const [selectedYear, setSelectedYear] = useState<number>(defaultYear);
  const [calendarMonth, setCalendarMonth] = useState<number>(defaultMonth0);
  const [listMonthFilter, setListMonthFilter] = useState<number | 'ALL'>('ALL');
  const [selectedDate, setSelectedDate] = useState<string>(todayIso);
  const [showAddForm, setShowAddForm] = useState(false);

  const [customDate, setCustomDate] = useState(todayIso);
  const [customName, setCustomName] = useState('');
  const [customType, setCustomType] = useState<'Regular' | 'Special'>('Special');
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const mergedHolidays: CalendarHoliday[] = useMemo(
    () => mergeWithPhilippineHolidays(holidays, [selectedYear - 1, selectedYear, selectedYear + 1]),
    [holidays, selectedYear]
  );

  const holidayByDate = useMemo(() => {
    const map = new Map<string, CalendarHoliday>();
    for (const h of mergedHolidays) {
      map.set(h.date, h);
    }
    return map;
  }, [mergedHolidays]);

  const yearHolidays: CalendarHoliday[] = useMemo(
    () => mergedHolidays.filter((h) => h.date.startsWith(`${selectedYear}-`)),
    [mergedHolidays, selectedYear]
  );

  const visibleListHolidays = useMemo(() => {
    if (listMonthFilter === 'ALL') return yearHolidays;
    const mm = String(listMonthFilter + 1).padStart(2, '0');
    return yearHolidays.filter((h) => h.date.startsWith(`${selectedYear}-${mm}-`));
  }, [yearHolidays, selectedYear, listMonthFilter]);

  const calendarCells = useMemo(
    () => buildCalendarMonthGrid(selectedYear, calendarMonth),
    [selectedYear, calendarMonth]
  );

  const monthHolidays = useMemo(() => {
    const prefix = `${selectedYear}-${String(calendarMonth + 1).padStart(2, '0')}-`;
    return yearHolidays.filter((h) => h.date.startsWith(prefix));
  }, [yearHolidays, selectedYear, calendarMonth]);

  const counts = useMemo(() => {
    const regular = yearHolidays.filter((h) => h.type === 'Regular').length;
    const special = yearHolidays.filter((h) => h.type === 'Special').length;
    const custom = yearHolidays.filter((h) => h.source === 'CUSTOM').length;
    return { regular, special, custom };
  }, [yearHolidays]);

  const selectedDayHoliday = holidayByDate.get(selectedDate) ?? null;

  const shiftMonth = (delta: number) => {
    const next = new Date(Date.UTC(selectedYear, calendarMonth + delta, 1));
    const nextYear = Math.min(2028, Math.max(2025, next.getUTCFullYear()));
    const nextMonth = next.getUTCMonth();
    setSelectedYear(nextYear);
    setCalendarMonth(nextMonth);
  };

  const jumpToToday = () => {
    const clampedYear = Math.min(2028, Math.max(2025, todayYear));
    setSelectedYear(clampedYear);
    setCalendarMonth(defaultMonth0);
    setSelectedDate(todayIso);
  };

  const openEditorForDate = (isoDate: string, existing?: CalendarHoliday | null) => {
    setSelectedDate(isoDate);
    if (!canEdit) return;
    setCustomDate(isoDate);
    setCustomName(existing?.name ?? '');
    setCustomType(existing?.type ?? 'Special');
    setShowAddForm(true);
  };

  const saveCustomHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !customName.trim() || !customDate) return;
    setSaving(true);
    try {
      const existing = holidays.find((h) => h.date === customDate);
      const res = existing
        ? await repos.holidays.update('id', existing.id, {
            name: customName.trim(),
            type: customType
          })
        : await repos.holidays.insert({
            id: generateUuid(),
            date: customDate,
            name: customName.trim(),
            type: customType
          });

      if (!res.success) {
        await Swal.fire({
          icon: 'error',
          title: 'Could Not Save Custom Holiday',
          text: `${res.error ?? 'Permission denied.'} Make sure HR & Finance holiday RLS policy is updated in Supabase.`,
          confirmButtonColor: '#1C0F0A'
        });
        return;
      }

      setSelectedDate(customDate);
      const [yStr, mStr] = customDate.split('-');
      const yr = Number(yStr);
      const mo = Number(mStr) - 1;
      if (yr >= 2025 && yr <= 2028) {
        setSelectedYear(yr);
        setCalendarMonth(mo);
      }
      setCustomName('');
      setShowAddForm(false);
      await onRefresh();
      await Swal.fire({
        icon: 'success',
        title: existing ? 'Holiday Updated' : 'Custom Holiday Added',
        text: `${customDate} · ${customName.trim()} (${customType === 'Regular' ? 'Regular 200%' : 'Special 130%'}) is now live for scheduling and payroll.`,
        confirmButtonColor: '#1C0F0A'
      });
    } finally {
      setSaving(false);
    }
  };

  const syncOfficialPhHolidays = async () => {
    if (!canEdit) return;
    setSyncing(true);
    try {
      const autoList = getPhilippineHolidaysForYear(selectedYear);
      const savedDates = new Set(holidays.map((h) => h.date));
      const missing = autoList.filter((h) => !savedDates.has(h.date));
      if (missing.length === 0) {
        await Swal.fire({
          icon: 'info',
          title: `${selectedYear} PH Holidays Already Synced`,
          text: 'All official Philippine holidays for this year are already saved in the database.',
          confirmButtonColor: '#1C0F0A'
        });
        return;
      }

      let added = 0;
      let lastError = '';
      for (const h of missing) {
        const res = await repos.holidays.insert({
          id: generateUuid(),
          date: h.date,
          name: h.name,
          type: h.type
        });
        if (res.success) added++;
        else lastError = res.error ?? 'Insert blocked';
      }

      await onRefresh();
      await Swal.fire({
        icon: added > 0 ? 'success' : 'error',
        title: added > 0 ? `Synced ${added} Philippine Holidays` : 'Could Not Sync Holidays',
        text:
          added > 0
            ? `Saved ${added} official ${selectedYear} Philippine holidays to the database.`
            : `${lastError}. Verify HR/Finance holiday RLS policies in Supabase.`,
        confirmButtonColor: '#1C0F0A'
      });
    } finally {
      setSyncing(false);
    }
  };

  const deleteSavedHoliday = async (h: CalendarHoliday) => {
    if (!canEdit || h.source !== 'CUSTOM') return;
    const confirm = await Swal.fire({
      icon: 'question',
      title: `Remove "${h.name}"?`,
      text: `${h.date} (${h.type}). If this date is an official Philippine holiday, it will revert to the automatic PH calendar entry.`,
      showCancelButton: true,
      confirmButtonText: 'Remove',
      confirmButtonColor: '#B91C1C'
    });
    if (!confirm.isConfirmed) return;

    setDeletingId(h.id);
    try {
      const res = await repos.holidays.remove('id', h.id);
      if (!res.success) {
        await Swal.fire({
          icon: 'error',
          title: 'Could Not Remove Holiday',
          text: res.error ?? 'Permission denied.',
          confirmButtonColor: '#1C0F0A'
        });
        return;
      }
      await onRefresh();
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <section className="coffee-card p-6 space-y-4">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-heading text-lg font-bold flex items-center gap-2 text-espresso">
            <Calendar className="h-5 w-5 text-caramel" /> Philippine Holiday Calendar &amp; DOLE Rules
          </h2>
          <p className="text-xs text-roast/70 mt-0.5 tabular-nums">
            Auto-provided official Philippine holidays ({selectedYear}: {counts.regular} Regular 200% · {counts.special} Special 130% · {counts.custom} saved/custom).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Calendar | List Toggle */}
          <div className="inline-flex rounded-xl border border-stone-200 bg-latte/60 p-0.5" role="tablist" aria-label="Holiday view mode">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'calendar'}
              onClick={() => setViewMode('calendar')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 min-h-[34px] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'calendar' ? 'bg-espresso text-canvasLight shadow-sm' : 'text-roast hover:bg-white/70'
              }`}
            >
              <Calendar className="h-3.5 w-3.5" /> Calendar
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'list'}
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 min-h-[34px] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'list' ? 'bg-espresso text-canvasLight shadow-sm' : 'text-roast hover:bg-white/70'
              }`}
            >
              <List className="h-3.5 w-3.5" /> List
            </button>
          </div>

          <select
            aria-label="Holiday calendar year"
            value={selectedYear}
            onChange={(e) => {
              const yr = Number(e.target.value);
              setSelectedYear(yr);
              setCustomDate(`${yr}-${String(calendarMonth + 1).padStart(2, '0')}-01`);
            }}
            className="input-field w-auto min-h-[38px] text-xs font-bold tabular-nums"
          >
            {[2025, 2026, 2027, 2028].map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>

          {viewMode === 'list' && (
            <select
              aria-label="Filter month"
              value={listMonthFilter}
              onChange={(e) => setListMonthFilter(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value))}
              className="input-field w-auto min-h-[38px] text-xs"
            >
              <option value="ALL">All Months</option>
              {MONTHS.map((m, idx) => (
                <option key={m} value={idx}>
                  {m}
                </option>
              ))}
            </select>
          )}

          {canEdit && (
            <>
              <button
                type="button"
                onClick={syncOfficialPhHolidays}
                disabled={syncing}
                className="btn-ghost text-xs min-h-[38px] whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
                {syncing ? 'Syncing...' : 'Sync PH to DB'}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!showAddForm) {
                    const existing = holidayByDate.get(selectedDate);
                    setCustomDate(selectedDate);
                    setCustomName(existing?.name ?? '');
                    setCustomType(existing?.type ?? 'Special');
                  }
                  setShowAddForm((v) => !v);
                }}
                className="btn-caramel text-xs min-h-[38px] whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" /> Custom Holiday
              </button>
            </>
          )}
        </div>
      </div>

      {/* DOLE Payroll & Preceding-Workday Entitlement Summary */}
      <div className="rounded-2xl border border-stone-200 bg-latte/45 p-4 text-xs text-roast/85 space-y-1.5">
        <p className="font-heading font-bold text-espresso flex items-center gap-1.5">
          <ShieldCheck className="h-4 w-4 text-caramel shrink-0" />
          Active DOLE Holiday &amp; Graveyard (GY) Payroll Rules
        </p>
        <p>
          <strong>Preceding-Workday Rule (with Rest-Day Lookback):</strong> To qualify for Regular Holiday pay (200%), an employee scheduled on the holiday must have been <strong>present</strong> (or on approved paid leave) on their scheduled shift the day before. If the day before was their <strong>Rest Day</strong> (or another holiday), the engine checks their last scheduled shift immediately before the rest day. Absent or HR-invalidated preceding shifts forfeit the Regular Holiday premium.
        </p>
        <p>
          <strong>Holiday OT &amp; GY Night Diff (10:00 PM – 6:00 AM):</strong> Ordinary OT 125% · Special Holiday 130% (OT 169%, GY ND +13%) · Regular Holiday 200% (OT 260%, GY ND +20%). Unpaid breaks taken between 10:00 PM and 6:00 AM are deducted from GY Night Diff hours, and overnight shifts crossing midnight split holiday vs. ordinary minutes accurately.
        </p>
      </div>

      {/* HR & Finance Custom / Edit Holiday Form */}
      {canEdit && showAddForm && (
        <form
          onSubmit={saveCustomHoliday}
          className="grid gap-3 sm:grid-cols-4 items-end rounded-2xl border border-caramel/40 bg-white p-4"
        >
          <label className="text-xs font-semibold text-roast/80">
            Holiday Date
            <input
              type="date"
              value={customDate}
              onChange={(e) => setCustomDate(e.target.value)}
              className="input-field mt-1 min-h-[40px] tabular-nums"
              required
            />
          </label>
          <label className="text-xs font-semibold text-roast/80 sm:col-span-2">
            Holiday Name (Local / Proclamation)
            <input
              type="text"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder="e.g. Manila Day / Baguio Day / Special Non-Working Proclamation"
              className="input-field mt-1 min-h-[40px]"
              required
            />
          </label>
          <div className="flex items-end gap-2">
            <label className="text-xs font-semibold text-roast/80 flex-1">
              Type
              <select
                value={customType}
                onChange={(e) => setCustomType(e.target.value as 'Regular' | 'Special')}
                className="input-field mt-1 min-h-[40px]"
              >
                <option value="Special">Special (130%)</option>
                <option value="Regular">Regular (200%)</option>
              </select>
            </label>
            <button type="submit" disabled={saving} className="btn-primary text-xs min-h-[40px] shrink-0">
              {saving ? 'Saving...' : 'Save'}
            </button>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              aria-label="Close holiday form"
              className="rounded-xl border border-stone-200 p-2 min-h-[40px] text-roast/70 hover:bg-stone-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </form>
      )}

      {viewMode === 'calendar' ? (
        <div className="space-y-4">
          {/* Month Navigation & Legend */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => shiftMonth(-1)}
                aria-label="Previous month"
                className="inline-flex items-center justify-center rounded-xl border border-stone-200 bg-white h-9 w-9 text-roast hover:border-caramel hover:text-caramel transition-colors"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <select
                aria-label="Holiday calendar month"
                value={calendarMonth}
                onChange={(e) => setCalendarMonth(Number(e.target.value))}
                className="input-field w-auto min-h-[36px] text-sm font-heading font-bold text-espresso"
              >
                {MONTHS.map((m, idx) => (
                  <option key={m} value={idx}>
                    {m} {selectedYear}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => shiftMonth(1)}
                aria-label="Next month"
                className="inline-flex items-center justify-center rounded-xl border border-stone-200 bg-white h-9 w-9 text-roast hover:border-caramel hover:text-caramel transition-colors"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={jumpToToday}
                className="btn-ghost text-xs min-h-[36px] px-3 whitespace-nowrap shrink-0"
              >
                Today
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-roast/75">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-red-600" aria-hidden="true" />
                Regular (200%)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-600" aria-hidden="true" />
                Special (130%)
              </span>
              <span className="text-roast/55">
                {canEdit ? 'Click any date to add or edit' : 'Click any date to inspect'}
              </span>
            </div>
          </div>

          {/* Sun–Sat Monthly Calendar Grid */}
          <div className="overflow-x-auto">
            <div className="min-w-[600px] rounded-2xl border border-stone-200 overflow-hidden bg-stone-200">
              <div className="grid grid-cols-7 gap-px bg-stone-200">
                {DAY_HEADERS.map((day) => (
                  <div
                    key={day}
                    className="bg-latte/60 py-2 px-2.5 text-center text-[11px] font-bold uppercase tracking-wider text-roast/70"
                  >
                    {day}
                  </div>
                ))}

                {calendarCells.map((cell) => {
                  const holiday = holidayByDate.get(cell.date);
                  const isToday = cell.date === todayIso;
                  const isSelected = cell.date === selectedDate;
                  const cellBg = !cell.inMonth
                    ? 'bg-stone-50/75 text-roast/35'
                    : holiday?.type === 'Regular'
                      ? 'bg-red-50/55 hover:bg-red-50'
                      : holiday?.type === 'Special'
                        ? 'bg-amber-50/60 hover:bg-amber-50'
                        : 'bg-white hover:bg-latte/25';

                  return (
                    <button
                      key={cell.date}
                      type="button"
                      onClick={() => setSelectedDate(cell.date)}
                      className={`group relative min-h-[82px] p-2 text-left flex flex-col justify-between transition-colors ${cellBg} ${
                        isSelected ? 'ring-2 ring-inset ring-caramel' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span
                          className={`inline-flex h-6 w-6 items-center justify-center rounded-full font-mono text-xs font-bold tabular-nums ${
                            isToday
                              ? 'bg-espresso text-canvasLight'
                              : cell.inMonth
                                ? 'text-espresso'
                                : 'text-roast/40'
                          }`}
                        >
                          {cell.day}
                        </span>
                        {holiday && (
                          <span
                            className={`font-mono text-[10px] font-bold tabular-nums ${
                              holiday.type === 'Regular' ? 'text-red-700' : 'text-amber-800'
                            }`}
                          >
                            {holiday.type === 'Regular' ? '200%' : '130%'}
                          </span>
                        )}
                      </div>

                      {holiday ? (
                        <div className="mt-1 space-y-0.5 min-w-0">
                          <p
                            className={`text-[11px] font-semibold leading-tight line-clamp-2 ${
                              holiday.type === 'Regular' ? 'text-red-900' : 'text-amber-950'
                            }`}
                          >
                            {holiday.name}
                          </p>
                          <p className="text-[10px] text-roast/60 truncate">
                            {holiday.source === 'CUSTOM' ? 'Custom' : 'PH Official'}
                          </p>
                        </div>
                      ) : (
                        <span className="text-[10px] text-roast/0 group-hover:text-roast/45 transition-colors">
                          {canEdit && cell.inMonth ? '+ Add' : ''}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Selected Date Action Bar + Month Summary */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-latte/35 px-4 py-3">
            <div className="min-w-0">
              <p className="text-xs font-mono font-bold text-espresso tabular-nums">
                {selectedDate}
                {selectedDayHoliday ? (
                  <>
                    <span className="mx-1.5 text-stone-300">·</span>
                    <span className="font-sans">{selectedDayHoliday.name}</span>
                  </>
                ) : (
                  <span className="font-sans font-normal text-roast/65 ml-2">Regular Workday (No Holiday)</span>
                )}
              </p>
              {selectedDayHoliday ? (
                <p className="text-xs text-roast/75 mt-0.5">
                  <span className={selectedDayHoliday.type === 'Regular' ? 'font-semibold text-red-700' : 'font-semibold text-amber-800'}>
                    {selectedDayHoliday.type === 'Regular' ? 'Regular Holiday · 200%' : 'Special Non-Working · 130%'}
                  </span>
                  <span className="mx-1.5 text-stone-300">·</span>
                  <span>{selectedDayHoliday.source === 'CUSTOM' ? 'Saved / Custom Override' : 'PH Calendar (Auto)'}</span>
                </p>
              ) : (
                <p className="text-xs text-roast/65 mt-0.5 tabular-nums">
                  {MONTHS[calendarMonth]} {selectedYear}: {monthHolidays.length} holiday{monthHolidays.length === 1 ? '' : 's'}
                </p>
              )}
            </div>

            {canEdit && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => openEditorForDate(selectedDate, selectedDayHoliday)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-espresso hover:border-caramel hover:text-caramel transition-colors whitespace-nowrap"
                >
                  {selectedDayHoliday ? <Pencil className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                  {selectedDayHoliday
                    ? selectedDayHoliday.source === 'CUSTOM'
                      ? 'Edit Holiday'
                      : 'Customize Holiday'
                    : 'Add Holiday on Date'}
                </button>
                {selectedDayHoliday?.source === 'CUSTOM' && (
                  <button
                    type="button"
                    onClick={() => deleteSavedHoliday(selectedDayHoliday)}
                    disabled={deletingId === selectedDayHoliday.id}
                    className="inline-flex items-center gap-1 rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:border-red-300 hover:bg-red-50 transition-colors whitespace-nowrap"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Remove
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Holiday List View */
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-stone-200 text-xs uppercase tracking-wider text-roast/60">
              <tr>
                <th className="py-2 pr-4">Date</th>
                <th className="py-2 pr-4">Holiday</th>
                <th className="py-2 pr-4">Category &amp; Rate</th>
                <th className="py-2 pr-4">Source</th>
                {canEdit && <th className="py-2 text-right">Action</th>}
              </tr>
            </thead>
            <tbody>
              {visibleListHolidays.length === 0 ? (
                <tr>
                  <td colSpan={canEdit ? 5 : 4} className="py-6 text-center text-xs text-roast/60">
                    No holidays scheduled for this month. Use Custom Holiday to add one.
                  </td>
                </tr>
              ) : (
                visibleListHolidays.map((h) => {
                  const weekday = new Date(`${h.date}T00:00:00Z`).toLocaleDateString('en-US', {
                    weekday: 'short',
                    timeZone: 'UTC'
                  });
                  return (
                    <tr key={h.date} className="border-b border-stone-100 last:border-none hover:bg-canvasLight/80">
                      <td className="py-2.5 pr-4 font-mono text-xs font-semibold tabular-nums whitespace-nowrap">
                        {h.date} <span className="text-roast/55 font-sans">({weekday})</span>
                      </td>
                      <td className="py-2.5 pr-4 font-semibold text-espresso">{h.name}</td>
                      <td className="py-2.5 pr-4 text-xs font-semibold whitespace-nowrap">
                        <span className={h.type === 'Regular' ? 'text-red-700' : 'text-amber-800'}>
                          {h.type === 'Regular' ? 'Regular Holiday · 200%' : 'Special Non-Working · 130%'}
                        </span>
                      </td>
                      <td className="py-2.5 pr-4 text-xs text-roast/70 whitespace-nowrap">
                        {h.source === 'CUSTOM' ? 'Saved / Custom' : 'PH Calendar (Auto)'}
                      </td>
                      {canEdit && (
                        <td className="py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => openEditorForDate(h.date, h)}
                              className="text-xs font-semibold text-caramel hover:underline"
                            >
                              {h.source === 'CUSTOM' ? 'Edit' : 'Customize'}
                            </button>
                            {h.source === 'CUSTOM' && (
                              <button
                                type="button"
                                onClick={() => deleteSavedHoliday(h)}
                                disabled={deletingId === h.id}
                                aria-label={`Remove ${h.name}`}
                                className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1 text-xs font-semibold text-roast hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                              >
                                <Trash2 className="h-3.5 w-3.5" /> Remove
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
