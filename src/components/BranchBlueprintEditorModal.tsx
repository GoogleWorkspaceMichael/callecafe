import React, { useEffect, useMemo, useState } from 'react';
import { Clock, Edit3, Plus, Save, Trash2, X } from 'lucide-react';
import Swal from 'sweetalert2';
import { STORE_ROLES, type DayMode } from '../config/constants';
import { repos } from '../di/container';
import { generateUuid } from '../core/utils/deviceInfo';
import { formatManilaTime } from '../core/utils/timeFormat';
import {
  classifyShiftBand,
  formatShiftBandLabel,
  type BranchHoursContext
} from '../domain/scheduling/ShiftRuleValidator';
import type { BranchShiftTemplate, Location } from '../types/database.types';

const SHIFT_PRESETS: Array<{ label: string; start: string; end: string }> = [
  { label: '8AM–5PM', start: '08:00', end: '17:00' },
  { label: '9AM–6PM', start: '09:00', end: '18:00' },
  { label: '10AM–7PM', start: '10:00', end: '19:00' },
  { label: '11AM–8PM', start: '11:00', end: '20:00' },
  { label: '12NN–9PM', start: '12:00', end: '21:00' },
  { label: '1PM–10PM', start: '13:00', end: '22:00' },
  { label: '2PM–11PM', start: '14:00', end: '23:00' },
  { label: '3PM–12MN', start: '15:00', end: '00:00' },
  { label: '5PM–2AM', start: '17:00', end: '02:00' },
  { label: '6PM–3AM', start: '18:00', end: '03:00' },
  { label: '9PM–6AM', start: '21:00', end: '06:00' },
  { label: '11PM–8AM', start: '23:00', end: '08:00' }
];

const ROLE_CHOICES = [...STORE_ROLES, 'HR', 'Finance', 'Logistics', 'Any'] as const;

export interface BranchBlueprintEditorModalProps {
  open: boolean;
  location: Location | null;
  savedTemplates: BranchShiftTemplate[];
  effectiveTemplates: BranchShiftTemplate[];
  onSaved: () => Promise<void> | void;
  onClose: () => void;
}

export const BranchBlueprintEditorModal: React.FC<BranchBlueprintEditorModalProps> = ({
  open,
  location,
  savedTemplates,
  effectiveTemplates,
  onSaved,
  onClose
}) => {
  const [is24Hours, setIs24Hours] = useState(false);
  const [openTime, setOpenTime] = useState('08:00');
  const [closeTime, setCloseTime] = useState('02:00');
  const [savingHours, setSavingHours] = useState(false);

  const [activeMode, setActiveMode] = useState<DayMode>('REGULAR');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [shiftName, setShiftName] = useState('');
  const [startTime, setStartTime] = useState('08:00');
  const [endTime, setEndTime] = useState('17:00');
  const [criticalRoles, setCriticalRoles] = useState<Record<string, number>>({ Barista: 1, Kitchen: 1 });
  const [bufferRoles, setBufferRoles] = useState<Record<string, number>>({});
  const [pickRole, setPickRole] = useState<string>('Manager');
  const [pickQty, setPickQty] = useState<number>(1);
  const [pickBucket, setPickBucket] = useState<'critical' | 'buffer'>('critical');
  const [savingSlot, setSavingSlot] = useState(false);
  const [busyDeleteId, setBusyDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !location) return;
    setIs24Hours(Boolean(location.is_24_hours));
    setOpenTime(location.open_time || '08:00');
    setCloseTime(location.close_time || '02:00');
    setEditingId(null);
    setShiftName('');
    setStartTime(location.is_24_hours ? '08:00' : location.open_time || '08:00');
    setEndTime('17:00');
    setCriticalRoles({ Manager: 1, Barista: 1, Kitchen: 1 });
    setBufferRoles({});
  }, [open, location?.id]);

  const branchHoursPreview: BranchHoursContext = useMemo(
    () => ({
      is_24_hours: is24Hours,
      open_time: is24Hours ? null : openTime,
      close_time: is24Hours ? null : closeTime
    }),
    [is24Hours, openTime, closeTime]
  );

  const dbBranchTemplates = useMemo(
    () => (location ? savedTemplates.filter((t) => t.branch === location.name && t.is_active) : []),
    [savedTemplates, location?.name]
  );

  const usingFallbackDefaults = dbBranchTemplates.length === 0;

  const modeTemplates = useMemo(() => {
    if (!location) return [];
    const list = effectiveTemplates.filter(
      (t) => t.branch === location.name && t.is_active && t.day_mode === activeMode
    );
    return [...list].sort((a, b) => a.start_time.localeCompare(b.start_time));
  }, [effectiveTemplates, location?.name, activeMode]);

  if (!open || !location) return null;

  const previewBand = classifyShiftBand(startTime, endTime, branchHoursPreview);
  const previewBandLabel = formatShiftBandLabel(previewBand, branchHoursPreview);

  const saveBranchHours = async () => {
    setSavingHours(true);
    try {
      const patch: Partial<Location> = {
        is_24_hours: is24Hours,
        open_time: is24Hours ? null : openTime,
        close_time: is24Hours ? null : closeTime,
        location_type: is24Hours ? '24_7' : location.location_type === '24_7' ? 'Store' : location.location_type
      };
      const res = await repos.locations.update('id', location.id, patch);
      if (!res.success) {
        await Swal.fire({
          icon: 'error',
          title: 'Could Not Save Branch Hours',
          text: res.error ?? 'Permission denied.',
          confirmButtonColor: '#1C0F0A'
        });
        return;
      }
      await onSaved();
      await Swal.fire({
        icon: 'success',
        title: 'Branch Hours Updated',
        text: is24Hours
          ? `${location.name} now uses the continuous 24-Hour 4-band cycle (Morning · Mid · Evening · Graveyard).`
          : `${location.name} set to ${formatManilaTime(openTime)} – ${formatManilaTime(closeTime)} (dynamic Opening / Mid Shift / Closing).`,
        confirmButtonColor: '#1C0F0A'
      });
    } finally {
      setSavingHours(false);
    }
  };

  /**
   * If this branch has no persisted rows in branch_shift_templates yet, materialize its built-in
   * defaults into the database before editing/deleting so other slots stay intact.
   */
  const ensureMaterializedDefaults = async (): Promise<BranchShiftTemplate[]> => {
    if (!usingFallbackDefaults) return dbBranchTemplates;
    const builtIn = effectiveTemplates.filter((t) => t.branch === location.name && t.is_active);
    const created: BranchShiftTemplate[] = [];
    for (const t of builtIn) {
      const row: BranchShiftTemplate = {
        ...t,
        id: generateUuid(),
        branch: location.name
      };
      const res = await repos.templates.insert(row);
      if (res.success) created.push(row);
    }
    return created;
  };

  const resetSlotForm = () => {
    setEditingId(null);
    setShiftName('');
    setStartTime('08:00');
    setEndTime('17:00');
    setCriticalRoles({ Barista: 1, Kitchen: 1 });
    setBufferRoles({});
  };

  const startEditSlot = (tpl: BranchShiftTemplate) => {
    setEditingId(tpl.id);
    setActiveMode(tpl.day_mode);
    setShiftName(tpl.shift_name);
    setStartTime(tpl.start_time);
    setEndTime(tpl.end_time);
    setCriticalRoles({ ...(tpl.critical_roles ?? {}) });
    setBufferRoles({ ...(tpl.buffer_roles ?? {}) });
  };

  const applyPreset = (preset: { label: string; start: string; end: string }) => {
    setStartTime(preset.start);
    setEndTime(preset.end);
    const nextBand = formatShiftBandLabel(
      classifyShiftBand(preset.start, preset.end, branchHoursPreview),
      branchHoursPreview
    );
    if (!editingId) {
      setShiftName(`${nextBand} (${preset.label})`);
    }
  };

  const addRoleRequirement = () => {
    const qty = Math.max(1, Math.min(20, Math.floor(Number(pickQty) || 1)));
    if (pickBucket === 'critical') {
      setCriticalRoles((prev) => ({ ...prev, [pickRole]: qty }));
    } else {
      setBufferRoles((prev) => ({ ...prev, [pickRole]: qty }));
    }
  };

  const removeRoleRequirement = (bucket: 'critical' | 'buffer', role: string) => {
    if (bucket === 'critical') {
      setCriticalRoles((prev) => {
        const next = { ...prev };
        delete next[role];
        return next;
      });
    } else {
      setBufferRoles((prev) => {
        const next = { ...prev };
        delete next[role];
        return next;
      });
    }
  };

  const saveSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    const totalRoles =
      Object.values(criticalRoles).reduce((a, b) => a + b, 0) +
      Object.values(bufferRoles).reduce((a, b) => a + b, 0);
    if (totalRoles === 0) {
      await Swal.fire({
        icon: 'warning',
        title: 'Add At Least One Role',
        text: 'Every shift slot needs at least 1 required or buffer role.',
        confirmButtonColor: '#1C0F0A'
      });
      return;
    }

    const finalName =
      shiftName.trim() || `${previewBandLabel} (${formatManilaTime(startTime)}–${formatManilaTime(endTime)})`;

    setSavingSlot(true);
    try {
      let targetEditId = editingId;
      if (usingFallbackDefaults) {
        const materialized = await ensureMaterializedDefaults();
        if (editingId) {
          const orig = effectiveTemplates.find((t) => t.id === editingId);
          const match = orig
            ? materialized.find(
                (m) =>
                  m.day_mode === orig.day_mode &&
                  m.start_time === orig.start_time &&
                  m.end_time === orig.end_time &&
                  m.shift_name === orig.shift_name
              )
            : null;
          targetEditId = match?.id ?? null;
        }
      }

      if (targetEditId) {
        const res = await repos.templates.update('id', targetEditId, {
          shift_name: finalName,
          start_time: startTime,
          end_time: endTime,
          day_mode: activeMode,
          critical_roles: criticalRoles,
          buffer_roles: bufferRoles,
          is_active: true
        });
        if (!res.success) {
          await Swal.fire({
            icon: 'error',
            title: 'Could Not Update Shift Slot',
            text: `${res.error ?? 'Permission denied.'} Run the latest Supabase SQL policy update if needed.`,
            confirmButtonColor: '#1C0F0A'
          });
          return;
        }
      } else {
        const res = await repos.templates.insert({
          id: generateUuid(),
          branch: location.name,
          shift_name: finalName,
          start_time: startTime,
          end_time: endTime,
          day_mode: activeMode,
          critical_roles: criticalRoles,
          buffer_roles: bufferRoles,
          is_active: true
        });
        if (!res.success) {
          await Swal.fire({
            icon: 'error',
            title: 'Could Not Add Shift Slot',
            text: `${res.error ?? 'Permission denied.'} Run the latest Supabase SQL policy update if needed.`,
            confirmButtonColor: '#1C0F0A'
          });
          return;
        }
      }

      resetSlotForm();
      await onSaved();
    } finally {
      setSavingSlot(false);
    }
  };

  const deleteSlot = async (tpl: BranchShiftTemplate) => {
    const confirm = await Swal.fire({
      icon: 'warning',
      title: `Remove "${tpl.shift_name}"?`,
      text: `${formatManilaTime(tpl.start_time)} – ${formatManilaTime(tpl.end_time)} (${tpl.day_mode})`,
      showCancelButton: true,
      confirmButtonText: 'Remove Slot',
      confirmButtonColor: '#B91C1C'
    });
    if (!confirm.isConfirmed) return;

    setBusyDeleteId(tpl.id);
    try {
      let targetId = tpl.id;
      if (usingFallbackDefaults) {
        const materialized = await ensureMaterializedDefaults();
        const match = materialized.find(
          (m) =>
            m.day_mode === tpl.day_mode &&
            m.start_time === tpl.start_time &&
            m.end_time === tpl.end_time &&
            m.shift_name === tpl.shift_name
        );
        if (!match) return;
        targetId = match.id;
      }

      const res = await repos.templates.remove('id', targetId);
      if (!res.success) {
        await Swal.fire({
          icon: 'error',
          title: 'Could Not Remove Slot',
          text: res.error ?? 'Permission denied.',
          confirmButtonColor: '#1C0F0A'
        });
        return;
      }
      if (editingId === tpl.id) resetSlotForm();
      await onSaved();
    } finally {
      setBusyDeleteId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-espresso/75 backdrop-blur-sm p-4 safe-pt safe-pb"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-4xl rounded-3xl bg-canvasLight border border-stone-200 text-espresso shadow-2xl max-h-[92dvh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3 p-5 sm:p-6 border-b border-stone-200">
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-wider text-caramel">
              Branch Schedule Blueprint & Operating Hours
            </p>
            <h3 className="mt-1 font-heading text-lg sm:text-xl font-bold text-espresso">
              {location.name}
            </h3>
            <p className="text-xs text-roast/70 mt-0.5">
              Configure Standard vs. 24-Hour operation and customize staggered shift slots. Band labels update automatically.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close blueprint editor"
            className="h-10 w-10 shrink-0 rounded-xl border border-stone-200 bg-white flex items-center justify-center text-roast hover:bg-latte transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-6">
          {/* Section 1: Operating Hours (Standard vs 24-Hour) */}
          <section className="rounded-2xl border border-stone-200 bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-heading text-sm font-bold text-espresso flex items-center gap-1.5">
                <Clock className="h-4 w-4 text-caramel" /> Store Operating Hours & Band Mode
              </h4>
              <div className="inline-flex rounded-xl border border-stone-200 bg-latte/50 p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setIs24Hours(false)}
                  className={`px-3 py-1.5 rounded-lg font-semibold transition ${
                    !is24Hours ? 'bg-espresso text-canvasLight' : 'text-roast'
                  }`}
                >
                  Standard Hours
                </button>
                <button
                  type="button"
                  onClick={() => setIs24Hours(true)}
                  className={`px-3 py-1.5 rounded-lg font-semibold transition ${
                    is24Hours ? 'bg-espresso text-canvasLight' : 'text-roast'
                  }`}
                >
                  24-Hour Store
                </button>
              </div>
            </div>

            {is24Hours ? (
              <p className="text-xs text-roast/80 leading-relaxed">
                Continuous <strong>4-Band 24-Hour Cycle</strong> active: Morning (4AM–10AM) · Mid (10AM–3PM) · Evening (3PM–9PM) · Graveyard (9PM–4AM, e.g. 9PM–6AM &amp; 11PM–8AM).
              </p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-3 items-end">
                <label className="text-xs font-semibold text-roast/80">
                  Store Open Time
                  <input
                    type="time"
                    value={openTime}
                    onChange={(e) => setOpenTime(e.target.value)}
                    className="input-field mt-1 min-h-[42px] tabular-nums"
                  />
                </label>
                <label className="text-xs font-semibold text-roast/80">
                  Store Close Time
                  <input
                    type="time"
                    value={closeTime}
                    onChange={(e) => setCloseTime(e.target.value)}
                    className="input-field mt-1 min-h-[42px] tabular-nums"
                  />
                </label>
                <p className="text-xs text-roast/75">
                  Starts near <strong>{formatManilaTime(openTime)}</strong> = Opening · Ends near{' '}
                  <strong>{formatManilaTime(closeTime)}</strong> = Closing · In-between = Mid Shift.
                </p>
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                onClick={saveBranchHours}
                disabled={savingHours}
                className="btn-primary text-xs min-h-[40px] whitespace-nowrap shrink-0"
              >
                <Save className="h-3.5 w-3.5" /> {savingHours ? 'Saving Hours...' : 'Save Operating Hours'}
              </button>
            </div>
          </section>

          {/* Section 2: Day Mode Tabs + Existing Slots */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-xl border border-stone-200 bg-latte/50 p-1 text-xs">
                {(['REGULAR', 'PEAK', 'LOW_TRAFFIC'] as DayMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => {
                      setActiveMode(mode);
                      resetSlotForm();
                    }}
                    className={`px-3 py-1.5 rounded-lg font-bold transition ${
                      activeMode === mode ? 'bg-espresso text-canvasLight' : 'text-roast'
                    }`}
                  >
                    {mode === 'LOW_TRAFFIC' ? 'Low Traffic' : mode === 'PEAK' ? 'Peak' : 'Regular'}
                  </button>
                ))}
              </div>
              <span className="text-xs text-roast/70 tabular-nums">
                {modeTemplates.length} shift slot{modeTemplates.length === 1 ? '' : 's'} in {activeMode.replace('_', ' ')}
                {usingFallbackDefaults ? ' · Built-in template (first edit saves branch copy)' : ''}
              </span>
            </div>

            {modeTemplates.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-stone-300 bg-white/60 p-4 text-xs text-roast/70">
                No shift slots configured for {activeMode.replace('_', ' ')} yet. Use the form below to add one.
              </p>
            ) : (
              <div className="space-y-2">
                {modeTemplates.map((tpl) => {
                  const bandLabel = formatShiftBandLabel(
                    classifyShiftBand(tpl.start_time, tpl.end_time, branchHoursPreview),
                    branchHoursPreview
                  );
                  const isSelected = editingId === tpl.id;
                  return (
                    <div
                      key={tpl.id}
                      className={`rounded-2xl border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 transition ${
                        isSelected ? 'border-caramel bg-amber-50/60' : 'border-stone-200 bg-white'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-sm">
                          <span className="font-heading font-bold text-espresso">{tpl.shift_name}</span>
                          <span className="text-xs text-caramel font-semibold">· {bandLabel}</span>
                          <span className="font-mono text-xs font-semibold text-roast/75 tabular-nums">
                            {formatManilaTime(tpl.start_time)} – {formatManilaTime(tpl.end_time)}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-roast/75">
                          Required:{' '}
                          {Object.entries(tpl.critical_roles ?? {})
                            .filter(([, q]) => q > 0)
                            .map(([r, q]) => `${q} ${r}`)
                            .join(', ') || 'None'}
                          {Object.keys(tpl.buffer_roles ?? {}).length > 0
                            ? ` · Buffer: ${Object.entries(tpl.buffer_roles)
                                .filter(([, q]) => q > 0)
                                .map(([r, q]) => `${q} ${r}`)
                                .join(', ')}`
                            : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => startEditSlot(tpl)}
                          className="btn-ghost text-xs px-3 min-h-[36px]"
                        >
                          <Edit3 className="h-3.5 w-3.5" /> Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteSlot(tpl)}
                          disabled={busyDeleteId === tpl.id}
                          aria-label={`Delete ${tpl.shift_name}`}
                          className="inline-flex items-center justify-center rounded-xl border border-stone-200 text-roast/70 hover:text-red-700 hover:border-red-200 hover:bg-red-50 min-h-[36px] min-w-[36px]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Section 3: Add / Edit Slot Form */}
          <form onSubmit={saveSlot} className="rounded-2xl border border-stone-200 bg-latte/45 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-heading text-sm font-bold text-espresso">
                {editingId ? 'Edit Shift Slot' : `Add Shift Slot (${activeMode.replace('_', ' ')})`}
              </h4>
              <span className="text-xs font-semibold text-caramel">
                Auto Band: {previewBandLabel}
              </span>
            </div>

            {/* Quick 9-Hour Shift Presets */}
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold text-roast/70">Quick 9-hour shift presets:</p>
              <div className="flex flex-wrap gap-1.5">
                {SHIFT_PRESETS.map((preset) => {
                  const active = startTime === preset.start && endTime === preset.end;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => applyPreset(preset)}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold tabular-nums transition ${
                        active
                          ? 'border-espresso bg-espresso text-canvasLight'
                          : 'border-stone-200 bg-white text-roast hover:border-caramel'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <label className="text-xs font-semibold text-roast/80">
                Shift Label
                <input
                  type="text"
                  value={shiftName}
                  onChange={(e) => setShiftName(e.target.value)}
                  placeholder={`${previewBandLabel} (${formatManilaTime(startTime)}–${formatManilaTime(endTime)})`}
                  className="input-field mt-1 min-h-[42px]"
                />
              </label>
              <label className="text-xs font-semibold text-roast/80">
                Start Time
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="input-field mt-1 min-h-[42px] tabular-nums"
                  required
                />
              </label>
              <label className="text-xs font-semibold text-roast/80">
                End Time
                <input
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  className="input-field mt-1 min-h-[42px] tabular-nums"
                  required
                />
              </label>
            </div>

            {/* Role Headcount Builder */}
            <div className="space-y-2.5 pt-2 border-t border-stone-200">
              <p className="text-xs font-semibold text-roast/80">Role Headcount for This Slot</p>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Role"
                  value={pickRole}
                  onChange={(e) => setPickRole(e.target.value)}
                  className="input-field w-auto min-h-[40px]"
                >
                  {ROLE_CHOICES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
                <input
                  aria-label="Role count"
                  type="number"
                  min={1}
                  max={20}
                  value={pickQty}
                  onChange={(e) => setPickQty(Number(e.target.value))}
                  className="input-field w-20 min-h-[40px] tabular-nums"
                />
                <select
                  aria-label="Role priority"
                  value={pickBucket}
                  onChange={(e) => setPickBucket(e.target.value as 'critical' | 'buffer')}
                  className="input-field w-auto min-h-[40px]"
                >
                  <option value="critical">Required</option>
                  <option value="buffer">Buffer</option>
                </select>
                <button
                  type="button"
                  onClick={addRoleRequirement}
                  className="btn-ghost text-xs min-h-[40px]"
                >
                  <Plus className="h-3.5 w-3.5" /> Add Role
                </button>
              </div>

              <div className="flex flex-wrap gap-2">
                {Object.entries(criticalRoles).map(([role, qty]) => (
                  <span
                    key={`c-${role}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs font-semibold text-espresso tabular-nums"
                  >
                    {qty} {role}
                    <button
                      type="button"
                      onClick={() => removeRoleRequirement('critical', role)}
                      aria-label={`Remove ${role}`}
                      className="text-roast/50 hover:text-red-700"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
                {Object.entries(bufferRoles).map(([role, qty]) => (
                  <span
                    key={`b-${role}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-stone-300 bg-stone-100 px-2.5 py-1 text-xs font-medium text-roast tabular-nums"
                  >
                    +{qty} {role} (Buffer)
                    <button
                      type="button"
                      onClick={() => removeRoleRequirement('buffer', role)}
                      aria-label={`Remove buffer ${role}`}
                      className="text-roast/50 hover:text-red-700"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              {editingId && (
                <button type="button" onClick={resetSlotForm} className="btn-ghost text-xs min-h-[40px]">
                  Cancel Edit
                </button>
              )}
              <button type="submit" disabled={savingSlot} className="btn-caramel text-xs min-h-[42px]">
                <Save className="h-3.5 w-3.5" />
                {savingSlot ? 'Saving...' : editingId ? 'Update Shift Slot' : 'Add Shift Slot'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
