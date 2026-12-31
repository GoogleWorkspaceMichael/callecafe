import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BellOff,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Croissant,
  Eye,
  Package,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings2,
  Trash2,
  TrendingUp,
  Truck,
  X
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { cipherService, repos } from '../../di/container';
import { todayManilaIso } from '../../core/utils/deviceInfo';
import {
  CATEGORY_UNIT_PRESETS,
  PASTRY_FLAVOR_PRESETS,
  SUPPLY_CATEGORIES,
  SURGE_REASON_PRESETS,
  calculateOrderDiscrepancies,
  canConfirmBranchReceipt,
  canDispatchSupply,
  computeBranchSupplyAnalytics,
  computePastryPieces,
  evaluateProposedLineItem,
  formatLineItemLabel,
  isCallePastryMember,
  mapStatusToStageTab,
  normalizeSupplyItems,
  summarizeSupplyOrder,
  type BranchSupplyPref,
  type BranchSupplyRunwayRow,
  type SupplyStageTab
} from '../../domain/logistics/SupplyChainEngine';
import type { Location, SupplyCategory, SupplyLineItem, SupplyRequest } from '../../types/database.types';
import { KpiIconBadge } from '../../components/KpiIconBadge';
import { WorkspaceSkeleton } from '../../components/Skeleton';
import { TableAccessBanner, extractLoadErrorMessage } from '../../components/TableAccessBanner';

const PREFS_STORAGE_KEY = 'calle_supply_monitor_prefs_v1';

function loadSupplyPrefs(): Record<string, BranchSupplyPref> {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveSupplyPrefs(prefs: Record<string, BranchSupplyPref>): void {
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota issues in restricted browsers
  }
}

async function compressDeliveryPhoto(file: File): Promise<string> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Please choose a JPG, PNG, or WebP photo.');
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read delivery photo.'));
    reader.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid image file.'));
    el.src = dataUrl;
  });
  const maxWidth = 960;
  const scale = img.width > maxWidth ? maxWidth / img.width : 1;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.8);
}

interface DraftLineItem {
  id: string;
  category: SupplyCategory;
  name: string;
  flavor: string;
  unit: string;
  requested_qty: string;
  useTrayCalc: boolean;
  tray_count: string;
  pcs_per_tray: string;
}

const makeDraftLine = (preset?: Partial<DraftLineItem>): DraftLineItem => {
  const cat = preset?.category ?? 'Pastry';
  return {
    id: `DL-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    category: cat,
    name: preset?.name ?? (cat === 'Pastry' ? 'Croissant' : cat === 'Dairy' ? 'Fresh Barista Milk' : cat === 'Syrup' ? 'Vanilla Syrup' : ''),
    flavor: preset?.flavor ?? (cat === 'Pastry' ? 'Plain Butter' : ''),
    unit: preset?.unit ?? CATEGORY_UNIT_PRESETS[cat][0],
    requested_qty: preset?.requested_qty ?? (cat === 'Pastry' ? '15' : '12'),
    useTrayCalc: false,
    tray_count: '2',
    pcs_per_tray: '12'
  };
};

const STATUS_STEPS: Array<{ key: SupplyRequest['status']; label: string }> = [
  { key: 'Pending', label: 'To Ship' },
  { key: 'In Transit', label: 'To Receive' },
  { key: 'Delivered', label: 'Arrived' },
  { key: 'Verified', label: 'Completed' }
];

const OrderStepTrack: React.FC<{ status: SupplyRequest['status'] }> = ({ status }) => {
  const activeIdx = STATUS_STEPS.findIndex((s) => s.key === status);
  return (
    <div className="flex items-center gap-1.5 text-[11px]" aria-label={`Order stage: ${status}`}>
      {STATUS_STEPS.map((st, idx) => {
        const done = idx <= activeIdx;
        const current = idx === activeIdx;
        return (
          <React.Fragment key={st.key}>
            <span
              className={`whitespace-nowrap font-semibold ${
                current
                  ? 'text-caramel'
                  : done
                    ? 'text-emerald-700'
                    : 'text-roast/35'
              }`}
            >
              {st.label}
            </span>
            {idx < STATUS_STEPS.length - 1 && (
              <span
                aria-hidden="true"
                className={`h-0.5 flex-1 min-w-[14px] rounded-full ${
                  idx < activeIdx ? 'bg-emerald-600' : 'bg-stone-200'
                }`}
              />
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
};

export const LogisticsView: React.FC = () => {
  const { user } = useAuth();
  const [supplies, setSupplies] = useState<SupplyRequest[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadErrors, setLoadErrors] = useState<string[]>([]);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);

  const isDispatcher = canDispatchSupply(user);
  const isCallePastry = isCallePastryMember(user);
  const canViewAllBranches = Boolean(
    user && (user.role === 'Admin' || user.role === 'Supervisor' || user.role === 'Logistics' || isCallePastry)
  );

  const [activeTab, setActiveTab] = useState<SupplyStageTab>(isCallePastry ? 'to_ship' : 'monitor');
  const [branchFilter, setBranchFilter] = useState<string>(
    canViewAllBranches ? 'ALL' : (user?.branch ?? 'ALL')
  );
  const [monitorFilter, setMonitorFilter] = useState<'ALL' | 'CRITICAL' | 'SURGE' | 'LOW' | 'HEALTHY' | 'IGNORED'>('ALL');
  const [prefs, setPrefs] = useState<Record<string, BranchSupplyPref>>(() => loadSupplyPrefs());

  // New Multi-Item Order Modal state
  const [creatingOrder, setCreatingOrder] = useState(false);
  const [orderBranch, setOrderBranch] = useState<string>(user?.branch || 'Calle Taft');
  const [orderReason, setOrderReason] = useState('');
  const [orderSurgeReason, setOrderSurgeReason] = useState('');
  const [draftLines, setDraftLines] = useState<DraftLineItem[]>([makeDraftLine()]);
  const [submittingOrder, setSubmittingOrder] = useState(false);

  // Calle Pastry Dispatch state (To Ship -> To Receive)
  const [dispatchingId, setDispatchingId] = useState<string | null>(null);
  const [driverNameInput, setDriverNameInput] = useState('');

  // Calle Pastry Arrival Photo state (To Receive -> Delivered)
  const [deliveringId, setDeliveringId] = useState<string | null>(null);
  const [deliveryPhotoB64, setDeliveryPhotoB64] = useState<string | null>(null);
  const [deliveryNoteInput, setDeliveryNoteInput] = useState('');
  const [uploadingDeliveryPhoto, setUploadingDeliveryPhoto] = useState(false);

  // Manager Receiving Checklist state (Delivered -> Verified)
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [receivedDrafts, setReceivedDrafts] = useState<Record<string, string>>({});
  const [verificationNoteInput, setVerificationNoteInput] = useState('');

  // Supply Monitor inline edit state (Edit Est. Days / Max Capacity Cap)
  const [editingPrefKey, setEditingPrefKey] = useState<string | null>(null);
  const [editDaysValue, setEditDaysValue] = useState('');
  const [editCapValue, setEditCapValue] = useState('');

  // Lightbox for viewing arrival photo
  const [previewPhoto, setPreviewPhoto] = useState<{ url: string; title: string } | null>(null);

  const actorName = user ? cipherService.decryptName(user.name) || user.emp_id : 'Staff';
  const todayIso = todayManilaIso();

  const flashBanner = (msg: string) => {
    setBannerMessage(msg);
    setTimeout(() => setBannerMessage((curr) => (curr === msg ? null : curr)), 4000);
  };

  const load = async () => {
    const [spRes, locRes] = await Promise.allSettled([
      repos.supplies.list(),
      repos.locations.list()
    ]);
    const errors: string[] = [];
    if (spRes.status === 'fulfilled') setSupplies(spRes.value);
    else errors.push(extractLoadErrorMessage('supply_requests', spRes.reason));
    if (locRes.status === 'fulfilled') setLocations(locRes.value);
    else errors.push(extractLoadErrorMessage('locations', locRes.reason));
    setLoadErrors(errors);
    setLoading(false);
  };

  useEffect(() => {
    void load();
  }, []);

  const updatePref = (key: string, patch: Partial<BranchSupplyPref>) => {
    setPrefs((prev) => {
      const next = {
        ...prev,
        [key]: { ...(prev[key] ?? {}), ...patch }
      };
      saveSupplyPrefs(next);
      return next;
    });
  };

  const storeBranches = useMemo(() => {
    const set = new Set<string>();
    locations
      .filter((l) => l.location_type !== 'HQ' && l.name !== 'Calle Pastry')
      .forEach((l) => set.add(l.name));
    supplies.forEach((s) => {
      if (s.branch) set.add(s.branch);
    });
    if (user?.branch && user.branch !== 'Calle Pastry' && user.branch !== 'Calle Admin') {
      set.add(user.branch);
    }
    return [...set].sort();
  }, [locations, supplies, user]);

  // All-branch analytics (for pre-submit checks & monitor)
  const allMonitorRows = useMemo(
    () =>
      computeBranchSupplyAnalytics({
        requests: supplies,
        prefs,
        referenceDateIso: todayIso
      }),
    [supplies, prefs, todayIso]
  );

  // Scoped supplies & monitor rows according to selected branch
  const scopedSupplies = useMemo(() => {
    const list =
      branchFilter === 'ALL'
        ? supplies
        : supplies.filter((s) => s.branch.toLowerCase() === branchFilter.toLowerCase());
    return [...list].sort((a, b) =>
      (b.created_at || '').localeCompare(a.created_at || '') || b.id.localeCompare(a.id)
    );
  }, [supplies, branchFilter]);

  const scopedMonitorRows = useMemo(
    () =>
      branchFilter === 'ALL'
        ? allMonitorRows
        : allMonitorRows.filter((r) => r.branch.toLowerCase() === branchFilter.toLowerCase()),
    [allMonitorRows, branchFilter]
  );

  const stageCounts = useMemo(() => {
    const counts = { to_ship: 0, to_receive: 0, to_confirm: 0, completed: 0 };
    scopedSupplies.forEach((s) => {
      counts[mapStatusToStageTab(s.status)] += 1;
    });
    return counts;
  }, [scopedSupplies]);

  const criticalAlerts = useMemo(
    () => scopedMonitorRows.filter((r) => r.status === 'CRITICAL'),
    [scopedMonitorRows]
  );

  const surgeOrSpoilageCount = useMemo(
    () =>
      scopedMonitorRows.filter(
        (r) => r.surgeLevel === 'OVER_CAPACITY' || r.hasSpoilageRisk
      ).length,
    [scopedMonitorRows]
  );

  const visibleOrders = useMemo(() => {
    if (activeTab === 'monitor') return [];
    return scopedSupplies.filter((s) => mapStatusToStageTab(s.status) === activeTab);
  }, [scopedSupplies, activeTab]);

  const visibleMonitorRows = useMemo(() => {
    return scopedMonitorRows.filter((r) => {
      if (monitorFilter === 'ALL') return r.status !== 'IGNORED';
      if (monitorFilter === 'CRITICAL') return r.status === 'CRITICAL';
      if (monitorFilter === 'SURGE') return r.surgeLevel !== 'NORMAL' || r.hasSpoilageRisk;
      if (monitorFilter === 'LOW') return r.status === 'LOW';
      if (monitorFilter === 'HEALTHY') return r.status === 'HEALTHY' || r.status === 'RESTORING';
      if (monitorFilter === 'IGNORED') return r.status === 'IGNORED';
      return true;
    });
  }, [scopedMonitorRows, monitorFilter]);

  // Live pre-submit evaluation of draft order lines
  const draftEvaluations = useMemo(() => {
    return draftLines.map((line) => {
      const qty = line.useTrayCalc
        ? computePastryPieces(Number(line.tray_count), Number(line.pcs_per_tray))
        : Number(line.requested_qty) || 0;
      return evaluateProposedLineItem({
        branch: orderBranch,
        item: {
          name: line.name,
          flavor: line.category === 'Pastry' ? line.flavor : null,
          category: line.category,
          unit: line.unit,
          requested_qty: qty
        },
        monitorRows: allMonitorRows,
        prefs
      });
    });
  }, [draftLines, orderBranch, allMonitorRows, prefs]);

  const draftHasSurgeOrSpoilage = draftEvaluations.some(
    (ev) => ev.surgeLevel !== 'NORMAL' || ev.hasSpoilageRisk
  );

  const openReorderFromMonitor = (row: BranchSupplyRunwayRow) => {
    setOrderBranch(row.branch);
    setOrderReason(`Restock — est. ${row.estimatedDaysRemaining}d remaining`);
    setOrderSurgeReason('');
    setDraftLines([
      makeDraftLine({
        category: row.category,
        name: row.itemName,
        flavor: row.flavor ?? '',
        unit: row.unit,
        requested_qty: String(row.normalOrderQty || row.latestVerifiedQty)
      })
    ]);
    setCreatingOrder(true);
  };

  const openFreshOrder = () => {
    setOrderBranch(
      branchFilter !== 'ALL'
        ? branchFilter
        : user?.branch && user.branch !== 'Calle Pastry' && user.branch !== 'Calle Admin'
          ? user.branch
          : storeBranches[0] || 'Calle Taft'
    );
    setOrderReason('');
    setOrderSurgeReason('');
    setDraftLines([makeDraftLine({ category: 'Pastry', name: 'Croissant', flavor: 'Plain Butter', unit: 'pcs', requested_qty: '15' })]);
    setCreatingOrder(true);
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedItems: SupplyLineItem[] = draftLines
      .map((dl, idx) => {
        const trayCount = dl.useTrayCalc ? Math.max(1, Number(dl.tray_count) || 0) : null;
        const pcsPerTray = dl.useTrayCalc ? Math.max(1, Number(dl.pcs_per_tray) || 0) : null;
        const qty =
          dl.useTrayCalc && trayCount && pcsPerTray
            ? computePastryPieces(trayCount, pcsPerTray)
            : Math.max(0, Number(dl.requested_qty) || 0);
        return {
          id: `ITEM-${Date.now()}-${idx + 1}`,
          name: dl.name.trim(),
          flavor: dl.category === 'Pastry' && dl.flavor.trim() ? dl.flavor.trim() : null,
          category: dl.category,
          unit: dl.useTrayCalc ? 'pcs' : dl.unit.trim() || 'pcs',
          requested_qty: qty,
          received_qty: null,
          tray_count: trayCount,
          pcs_per_tray: pcsPerTray,
          item_note: null
        };
      })
      .filter((it) => it.name && it.requested_qty > 0);

    if (cleanedItems.length === 0) return;

    setSubmittingOrder(true);
    try {
      const summary = summarizeSupplyOrder(cleanedItems);
      const record: SupplyRequest = {
        id: `SUP-${Date.now().toString().slice(-6)}`,
        item: summary.headline,
        qty: summary.totalRequested,
        unit: summary.primaryUnit,
        reason: orderReason.trim() || 'Scheduled branch replenishment',
        requested_by: actorName,
        branch: orderBranch,
        req_type: summary.primaryCategory,
        status: 'Pending',
        assigned_driver: null,
        verified_qty: null,
        verification_note: null,
        verified_by: null,
        items: cleanedItems,
        surge_reason: draftHasSurgeOrSpoilage ? (orderSurgeReason.trim() || 'Branch surge order') : null,
        delivery_photo: null,
        dispatched_at: null,
        dispatched_by: null,
        delivered_at: null,
        delivered_by: null,
        delivery_note: null,
        verified_at: null,
        created_at: todayIso
      };
      await repos.supplies.insert(record);
      setCreatingOrder(false);
      setActiveTab('to_ship');
      flashBanner(`Supply request ${record.id} submitted to Calle Pastry (To Ship).`);
      await load();
    } finally {
      setSubmittingOrder(false);
    }
  };

  // Calle Pastry Action 1: Accept & Dispatch (To Ship -> To Receive)
  const handleAcceptAndDispatch = async (req: SupplyRequest) => {
    const driver = driverNameInput.trim() || `${actorName} (Calle Pastry)`;
    await repos.supplies.update('id', req.id, {
      status: 'In Transit',
      assigned_driver: driver,
      dispatched_at: todayIso,
      dispatched_by: actorName
    });
    setDispatchingId(null);
    setDriverNameInput('');
    setActiveTab('to_receive');
    flashBanner(`Order ${req.id} accepted & dispatched — moved to To Receive.`);
    await load();
  };

  // Calle Pastry Action 2: Photo Proof & Confirm Delivered (To Receive -> To Confirm)
  const handlePickDeliveryPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingDeliveryPhoto(true);
    try {
      const b64 = await compressDeliveryPhoto(file);
      setDeliveryPhotoB64(b64);
    } catch (err) {
      flashBanner(err instanceof Error ? err.message : 'Unable to read photo.');
    } finally {
      setUploadingDeliveryPhoto(false);
    }
  };

  const handleConfirmDelivered = async (req: SupplyRequest) => {
    if (!deliveryPhotoB64) return;
    await repos.supplies.update('id', req.id, {
      status: 'Delivered',
      delivery_photo: deliveryPhotoB64,
      delivered_at: todayIso,
      delivered_by: actorName,
      delivery_note: deliveryNoteInput.trim() || null
    });
    setDeliveringId(null);
    setDeliveryPhotoB64(null);
    setDeliveryNoteInput('');
    setActiveTab('to_confirm');
    flashBanner(`Delivery photo uploaded for ${req.id} — Branch Manager can now confirm receipt.`);
    await load();
  };

  // Branch Manager Action: Verify Per-Item Received Quantities (To Confirm -> Completed)
  const startConfirmingReceipt = (req: SupplyRequest) => {
    const items = normalizeSupplyItems(req);
    const initial: Record<string, string> = {};
    items.forEach((it) => {
      initial[it.id] = String(it.received_qty ?? it.requested_qty);
    });
    setReceivedDrafts(initial);
    setVerificationNoteInput('');
    setConfirmingId(req.id);
  };

  const handleConfirmReceipt = async (req: SupplyRequest) => {
    const items = normalizeSupplyItems(req).map((it) => {
      const parsed = Number(receivedDrafts[it.id]);
      return {
        ...it,
        received_qty: Number.isFinite(parsed) && parsed >= 0 ? parsed : it.requested_qty
      };
    });
    const disc = calculateOrderDiscrepancies(items);
    await repos.supplies.update('id', req.id, {
      status: 'Verified',
      items,
      verified_qty: disc.totalReceived,
      verified_by: actorName,
      verified_at: todayIso,
      verification_note:
        verificationNoteInput.trim() ||
        (disc.isExactMatch ? 'All quantities matched.' : 'Verified with quantity variance.')
    });
    setConfirmingId(null);
    setActiveTab('completed');
    flashBanner(`Receipt confirmed for ${req.id} — Supply Monitor updated.`);
    await load();
  };

  if (loading) {
    return (
      <WorkspaceSkeleton
        label="Loading Calle Cafe Supply Chain & Branch Monitor"
        kpiCount={4}
        tableRows={5}
        tableCols={5}
      />
    );
  }

  return (
    <div className="space-y-6">
      <TableAccessBanner errors={loadErrors} onRetry={load} />

      {bannerMessage && (
        <div
          role="status"
          className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900 flex items-center justify-between gap-3"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
            {bannerMessage}
          </span>
          <button
            type="button"
            onClick={() => setBannerMessage(null)}
            aria-label="Dismiss notification"
            className="text-emerald-700 hover:text-emerald-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Uniform KPI Strip using KpiIconBadge */}
      <div className="grid gap-3 sm:gap-4 min-[360px]:grid-cols-2 xl:grid-cols-4">
        <div className="coffee-card p-3.5 sm:p-5 flex items-center justify-between gap-2.5 sm:gap-3">
          <div className="min-w-0">
            <p className="text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-roast/60 truncate">Needs Reorder (≤1d)</p>
            <p className={`mt-1 font-heading text-2xl sm:text-3xl font-black tabular-nums ${criticalAlerts.length > 0 ? 'text-rose-600' : 'text-espresso'}`}>
              {criticalAlerts.length}
            </p>
            <p className="mt-0.5 text-[11px] text-roast/65 truncate">
              {criticalAlerts.length === 0 ? 'All tracked supplies healthy' : 'Estimated 1 day or less left'}
            </p>
          </div>
          <KpiIconBadge
            icon={AlertTriangle}
            tone={criticalAlerts.length > 0 ? 'rose' : 'emerald'}
            attention={criticalAlerts.length > 0}
            motion={criticalAlerts.length > 0 ? 'wiggle' : 'pop'}
          />
        </div>

        <div className="coffee-card p-3.5 sm:p-5 flex items-center justify-between gap-2.5 sm:gap-3">
          <div className="min-w-0">
            <p className="text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-roast/60 truncate">To Ship (Calle Pastry)</p>
            <p className="mt-1 font-heading text-2xl sm:text-3xl font-black tabular-nums text-amber-800">{stageCounts.to_ship}</p>
            <p className="mt-0.5 text-[11px] text-roast/65 truncate">Waiting for dispatch</p>
          </div>
          <KpiIconBadge
            icon={Package}
            tone="amber"
            attention={stageCounts.to_ship > 0}
            motion="lift"
          />
        </div>

        <div className="coffee-card p-3.5 sm:p-5 flex items-center justify-between gap-2.5 sm:gap-3">
          <div className="min-w-0">
            <p className="text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-roast/60 truncate">In Transit / To Confirm</p>
            <p className="mt-1 font-heading text-2xl sm:text-3xl font-black tabular-nums text-espresso">
              {stageCounts.to_receive} <span className="text-sm sm:text-base font-semibold text-roast/50">/ {stageCounts.to_confirm}</span>
            </p>
            <p className="mt-0.5 text-[11px] text-roast/65 truncate">En route &amp; awaiting receipt check</p>
          </div>
          <KpiIconBadge
            icon={Truck}
            tone="blue"
            live={stageCounts.to_receive > 0}
            motion="drive"
          />
        </div>

        <div className="coffee-card p-3.5 sm:p-5 flex items-center justify-between gap-2.5 sm:gap-3">
          <div className="min-w-0">
            <p className="text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-roast/60 truncate">Over-Capacity / Spoilage</p>
            <p className={`mt-1 font-heading text-2xl sm:text-3xl font-black tabular-nums ${surgeOrSpoilageCount > 0 ? 'text-orange-600' : 'text-espresso'}`}>
              {surgeOrSpoilageCount}
            </p>
            <p className="mt-0.5 text-[11px] text-roast/65 truncate">2× surge or freshness watch</p>
          </div>
          <KpiIconBadge
            icon={TrendingUp}
            tone="orange"
            attention={surgeOrSpoilageCount > 0}
            motion="lift"
          />
        </div>
      </div>

      {/* Actionable & Dismissible 1-Day-Left Restock Reminder Banner */}
      {criticalAlerts.length > 0 && (
        <section className="rounded-3xl border border-rose-200 bg-rose-50/75 p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-rose-900">
              <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0" />
              <h2 className="font-heading text-sm font-bold">
                Restock Reminder — {criticalAlerts.length} branch item{criticalAlerts.length === 1 ? '' : 's'} estimated at ≤ 1 day remaining
              </h2>
            </div>
            {criticalAlerts.length > 3 && (
              <button
                type="button"
                onClick={() => {
                  setActiveTab('monitor');
                  setMonitorFilter('CRITICAL');
                }}
                className="text-xs font-semibold text-rose-700 hover:underline"
              >
                View all {criticalAlerts.length} alerts →
              </button>
            )}
          </div>

          <div className="grid gap-2.5 md:grid-cols-2 lg:grid-cols-3">
            {criticalAlerts.slice(0, 3).map((alert) => (
              <div
                key={alert.key}
                className="rounded-2xl bg-white border border-rose-200/80 p-3.5 flex flex-col justify-between gap-2.5"
              >
                <div>
                  <p className="text-sm font-bold text-espresso">{alert.displayLabel}</p>
                  <p className="text-xs text-roast/75 mt-0.5 tabular-nums">
                    {alert.branch} · Est.{' '}
                    <strong className="text-rose-600">
                      {alert.estimatedDaysRemaining === 0 ? '0 days (out today)' : `${alert.estimatedDaysRemaining} day left`}
                    </strong>{' '}
                    (last {alert.latestVerifiedQty} {alert.unit}, usually ~{alert.totalRunwayDays}d)
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openReorderFromMonitor(alert)}
                    className="btn-caramel min-h-[36px] px-3 py-1.5 text-xs flex-1"
                  >
                    <Plus className="h-3.5 w-3.5" /> Reorder Now
                  </button>
                  <button
                    type="button"
                    onClick={() => updatePref(alert.key, { dismissedForDeliveryId: alert.latestDeliveryId })}
                    className="btn-ghost min-h-[36px] px-3 py-1.5 text-xs"
                    title="Ignore if already stocked or mistake"
                  >
                    <BellOff className="h-3.5 w-3.5" /> Ignore
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Workspace Controls: Shopee-Style Stage Tabs + Branch Filter + New Request */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between border-b border-stone-200 pb-3">
        <div
          role="tablist"
          aria-label="Supply Chain stages"
          className="flex items-center gap-1.5 overflow-x-auto pb-1"
        >
          {(
            [
              { id: 'monitor', label: 'Supply Monitor', count: criticalAlerts.length, icon: TrendingUp },
              { id: 'to_ship', label: 'To Ship', count: stageCounts.to_ship, icon: Package },
              { id: 'to_receive', label: 'To Receive', count: stageCounts.to_receive, icon: Truck },
              { id: 'to_confirm', label: 'To Confirm', count: stageCounts.to_confirm, icon: ClipboardCheck },
              { id: 'completed', label: 'Completed', count: stageCounts.completed, icon: CheckCircle2 }
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 min-h-[42px] px-3.5 py-2 rounded-xl text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-espresso text-latte shadow-sm'
                    : 'bg-white border border-stone-200/80 text-roast hover:border-caramel/60'
                }`}
              >
                <Icon className={`h-4 w-4 ${active ? 'text-caramel' : 'text-roast/60'}`} />
                <span>{tab.label}</span>
                <span
                  className={`font-mono text-[11px] tabular-nums ${
                    active ? 'text-caramel' : tab.id === 'monitor' && tab.count > 0 ? 'text-rose-600' : 'text-roast/55'
                  }`}
                >
                  ({tab.count})
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canViewAllBranches && (
            <select
              aria-label="Filter by branch"
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="input-field min-h-[42px] py-2 w-auto text-xs font-semibold"
            >
              <option value="ALL">All Branches</option>
              {storeBranches.map((br) => (
                <option key={br} value={br}>
                  {br}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => void load()}
            aria-label="Refresh supply orders"
            className="btn-ghost min-h-[42px] px-3 py-2 text-xs"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={openFreshOrder}
            className="btn-caramel min-h-[42px] px-4 py-2 text-xs whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" /> New Supply Request
          </button>
        </div>
      </div>

      {/* Multi-Item New Supply Request Composer (Pastry Flavors + Liters + Over-Capacity / Spoilage Guardrail) */}
      {creatingOrder && (
        <form onSubmit={handleSubmitOrder} className="coffee-card p-6 space-y-5 border-caramel/40">
          <div className="flex items-start justify-between gap-3 border-b border-stone-200/80 pb-3">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-widest text-caramel">
                Multi-Item Replenishment Order
              </p>
              <h2 className="font-heading text-lg font-bold text-espresso">
                Request Supplies from Calle Pastry &amp; Logistics
              </h2>
              <p className="text-xs text-roast/65 mt-0.5">
                Add flavored pastries by piece or tray, plus milk, syrups, and beans in liters or kilograms.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCreatingOrder(false)}
              aria-label="Close supply request form"
              className="h-9 w-9 rounded-xl border border-stone-200 flex items-center justify-center text-roast hover:border-caramel"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-roast/75 mb-1">Destination Branch</label>
              <select
                value={orderBranch}
                onChange={(e) => setOrderBranch(e.target.value)}
                disabled={!canViewAllBranches}
                className="input-field"
              >
                {storeBranches.map((br) => (
                  <option key={br} value={br}>
                    {br}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-roast/75 mb-1">Order Note / Delivery Window</label>
              <input
                value={orderReason}
                onChange={(e) => setOrderReason(e.target.value)}
                placeholder="e.g., Morning bake & weekend espresso bar prep"
                className="input-field"
              />
            </div>
          </div>

          {/* Line Items Builder */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-roast/70">
                Order Line Items ({draftLines.length})
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {(['Pastry', 'Dairy', 'Syrup', 'Beans'] as SupplyCategory[]).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setDraftLines((prev) => [...prev, makeDraftLine({ category: cat })])}
                    className="btn-ghost min-h-[34px] px-2.5 py-1 text-[11px]"
                  >
                    + Add {cat}
                  </button>
                ))}
              </div>
            </div>

            {draftLines.map((line, idx) => {
              const evalResult = draftEvaluations[idx];
              const computedPcs = line.useTrayCalc
                ? computePastryPieces(Number(line.tray_count), Number(line.pcs_per_tray))
                : Number(line.requested_qty) || 0;

              return (
                <div
                  key={line.id}
                  className="rounded-2xl border border-stone-200/90 bg-latte/30 p-4 space-y-3"
                >
                  <div className="grid gap-3 sm:grid-cols-12 items-end">
                    <div className="sm:col-span-3">
                      <label className="block text-[11px] font-semibold text-roast/70 mb-1">Category</label>
                      <select
                        value={line.category}
                        onChange={(e) => {
                          const nextCat = e.target.value as SupplyCategory;
                          setDraftLines((prev) =>
                            prev.map((l) =>
                              l.id === line.id
                                ? {
                                    ...l,
                                    category: nextCat,
                                    unit: CATEGORY_UNIT_PRESETS[nextCat][0],
                                    flavor: nextCat === 'Pastry' ? (l.flavor || 'Plain Butter') : '',
                                    useTrayCalc: nextCat === 'Pastry' ? l.useTrayCalc : false
                                  }
                                : l
                            )
                          );
                        }}
                        className="input-field min-h-[40px] py-2 text-xs"
                      >
                        {SUPPLY_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="sm:col-span-4">
                      <label className="block text-[11px] font-semibold text-roast/70 mb-1">Item Name</label>
                      <input
                        value={line.name}
                        onChange={(e) =>
                          setDraftLines((prev) =>
                            prev.map((l) => (l.id === line.id ? { ...l, name: e.target.value } : l))
                          )
                        }
                        placeholder={line.category === 'Pastry' ? 'e.g., Croissant' : 'e.g., Fresh Barista Milk'}
                        className="input-field min-h-[40px] py-2 text-xs"
                        required
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-semibold text-roast/70 mb-1">
                        {line.useTrayCalc ? 'Total Pcs' : 'Quantity'}
                      </label>
                      {line.useTrayCalc ? (
                        <div className="min-h-[40px] px-3 py-2 rounded-2xl bg-white border border-stone-200 text-xs font-bold tabular-nums flex items-center text-espresso">
                          {computedPcs} pcs
                        </div>
                      ) : (
                        <input
                          type="number"
                          min="0.5"
                          step="0.5"
                          value={line.requested_qty}
                          onChange={(e) =>
                            setDraftLines((prev) =>
                              prev.map((l) => (l.id === line.id ? { ...l, requested_qty: e.target.value } : l))
                            )
                          }
                          className="input-field min-h-[40px] py-2 text-xs tabular-nums"
                          required
                        />
                      )}
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-semibold text-roast/70 mb-1">Unit</label>
                      <select
                        value={line.useTrayCalc ? 'pcs' : line.unit}
                        disabled={line.useTrayCalc}
                        onChange={(e) =>
                          setDraftLines((prev) =>
                            prev.map((l) => (l.id === line.id ? { ...l, unit: e.target.value } : l))
                          )
                        }
                        className="input-field min-h-[40px] py-2 text-xs"
                      >
                        {CATEGORY_UNIT_PRESETS[line.category].map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="sm:col-span-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() =>
                          setDraftLines((prev) => (prev.length > 1 ? prev.filter((l) => l.id !== line.id) : prev))
                        }
                        disabled={draftLines.length <= 1}
                        aria-label="Remove line item"
                        className="h-10 w-10 rounded-xl border border-stone-200 bg-white flex items-center justify-center text-roast/60 hover:text-rose-600 hover:border-rose-200 disabled:opacity-35"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {/* Flavored Pastry Quantification Controls */}
                  {line.category === 'Pastry' && (
                    <div className="pt-2 border-t border-stone-200/70 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-1 min-w-0 w-full sm:min-w-[200px]">
                          <Croissant className="h-4 w-4 text-caramel shrink-0" />
                          <input
                            value={line.flavor}
                            onChange={(e) =>
                              setDraftLines((prev) =>
                                prev.map((l) => (l.id === line.id ? { ...l, flavor: e.target.value } : l))
                              )
                            }
                            placeholder="Flavor / Variant (e.g., Almond, Plain Butter)"
                            className="input-field min-h-[36px] py-1.5 text-xs"
                          />
                        </div>
                        <label className="inline-flex items-center gap-1.5 text-xs font-medium text-roast cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={line.useTrayCalc}
                            onChange={(e) =>
                              setDraftLines((prev) =>
                                prev.map((l) =>
                                  l.id === line.id
                                    ? { ...l, useTrayCalc: e.target.checked, unit: 'pcs' }
                                    : l
                                )
                              )
                            }
                            className="rounded border-stone-300 text-caramel focus:ring-caramel"
                          />
                          Calculate from Trays × Pcs/Tray
                        </label>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {PASTRY_FLAVOR_PRESETS.map((flav) => {
                          const active = line.flavor.toLowerCase() === flav.toLowerCase();
                          return (
                            <button
                              key={flav}
                              type="button"
                              onClick={() =>
                                setDraftLines((prev) =>
                                  prev.map((l) => (l.id === line.id ? { ...l, flavor: flav } : l))
                                )
                              }
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                                active
                                  ? 'bg-espresso text-latte'
                                  : 'bg-white border border-stone-200 text-roast/75 hover:border-caramel'
                              }`}
                            >
                              {flav}
                            </button>
                          );
                        })}
                      </div>

                      {line.useTrayCalc && (
                        <div className="flex flex-wrap items-center gap-2 text-xs text-roast">
                          <input
                            type="number"
                            min="1"
                            value={line.tray_count}
                            onChange={(e) =>
                              setDraftLines((prev) =>
                                prev.map((l) => (l.id === line.id ? { ...l, tray_count: e.target.value } : l))
                              )
                            }
                            className="input-field min-h-[36px] py-1 w-20 text-xs tabular-nums"
                          />
                          <span>trays ×</span>
                          <input
                            type="number"
                            min="1"
                            value={line.pcs_per_tray}
                            onChange={(e) =>
                              setDraftLines((prev) =>
                                prev.map((l) => (l.id === line.id ? { ...l, pcs_per_tray: e.target.value } : l))
                              )
                            }
                            className="input-field min-h-[36px] py-1 w-20 text-xs tabular-nums"
                          />
                          <span>pcs/tray = <strong className="text-espresso tabular-nums">{computedPcs} pcs</strong></span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Inline Pre-Submit Over-Capacity / 2x Surge & Spoilage Guardrail */}
                  {evalResult?.summaryNote && (
                    <div
                      className={`rounded-xl px-3.5 py-2.5 text-xs flex items-start gap-2 ${
                        evalResult.hasSpoilageRisk || evalResult.surgeLevel === 'OVER_CAPACITY'
                          ? 'bg-rose-50 border border-rose-200 text-rose-900'
                          : 'bg-amber-50 border border-amber-200 text-amber-900'
                      }`}
                    >
                      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" />
                      <span>{evalResult.summaryNote}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Surge Reason Tags when any item is >=1.5x or has Spoilage Risk */}
          {draftHasSurgeOrSpoilage && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 space-y-2.5">
              <p className="text-xs font-bold text-amber-950">
                Higher-than-normal order detected — let Calle Pastry know why (prevents typo &amp; waste):
              </p>
              <div className="flex flex-wrap gap-1.5">
                {SURGE_REASON_PRESETS.map((rsn) => (
                  <button
                    key={rsn}
                    type="button"
                    onClick={() => setOrderSurgeReason(rsn)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                      orderSurgeReason === rsn
                        ? 'bg-espresso text-latte'
                        : 'bg-white border border-amber-200 text-amber-900 hover:border-caramel'
                    }`}
                  >
                    {rsn}
                  </button>
                ))}
              </div>
              <input
                value={orderSurgeReason}
                onChange={(e) => setOrderSurgeReason(e.target.value)}
                placeholder="Or enter custom surge reason…"
                className="input-field min-h-[38px] py-1.5 text-xs"
              />
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-stone-200/80">
            <button type="button" onClick={() => setCreatingOrder(false)} className="btn-ghost text-xs">
              Cancel
            </button>
            <button type="submit" disabled={submittingOrder} className="btn-primary text-xs">
              <Package className="h-4 w-4" />
              {submittingOrder ? 'Sending Order…' : 'Submit to Calle Pastry (To Ship)'}
            </button>
          </div>
        </form>
      )}

      {/* TAB 1: BRANCH SUPPLY MONITOR (DAYS-LEFT FORECAST, EARLY CARRYOVER & 2X CAPACITY ANALYTICS) */}
      {activeTab === 'monitor' && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-heading text-lg font-bold text-espresso">
                Branch Supply Runway &amp; Order Capacity Analytics
              </h2>
              <p className="text-xs text-roast/70">
                Tracks verified deliveries per branch &amp; flavor, carries over early restocks, and flags 2× surges or perishable spoilage risk.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'ALL', label: 'Active' },
                  { id: 'CRITICAL', label: 'Needs Order (≤1d)' },
                  { id: 'SURGE', label: 'Over-Capacity / Spoilage' },
                  { id: 'LOW', label: 'Low (2d)' },
                  { id: 'HEALTHY', label: 'Healthy' },
                  { id: 'IGNORED', label: 'Ignored' }
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setMonitorFilter(f.id)}
                  className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    monitorFilter === f.id
                      ? 'bg-espresso text-latte'
                      : 'bg-white border border-stone-200 text-roast hover:border-caramel'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {visibleMonitorRows.length === 0 ? (
            <div className="coffee-card p-10 text-center space-y-2">
              <TrendingUp className="h-9 w-9 text-caramel/65 mx-auto" strokeWidth={1.5} />
              <p className="font-heading text-base font-bold text-espresso">No items in this monitor filter</p>
              <p className="text-xs text-roast/65 max-w-md mx-auto">
                Verified deliveries automatically build each branch&apos;s daily usage rate, carryover runway, and over-capacity benchmarks.
              </p>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {visibleMonitorRows.map((row) => {
                const pctLeft =
                  row.totalRunwayDays > 0
                    ? Math.min(100, Math.max(0, Math.round((row.estimatedDaysRemaining / row.totalRunwayDays) * 100)))
                    : 0;
                const barColor =
                  row.status === 'RESTORING'
                    ? 'bg-sky-600'
                    : row.status === 'CRITICAL'
                      ? 'bg-rose-600'
                      : row.status === 'LOW'
                        ? 'bg-amber-500'
                        : 'bg-emerald-600';
                const statusText =
                  row.status === 'RESTORING'
                    ? 'Restock order in progress'
                    : row.status === 'IGNORED'
                      ? 'Alert ignored for this cycle'
                      : row.status === 'CRITICAL'
                        ? row.estimatedDaysRemaining === 0
                          ? '0d left — Reorder Today'
                          : `${row.estimatedDaysRemaining}d left — Order Now`
                        : row.status === 'LOW'
                          ? `${row.estimatedDaysRemaining}d left — Plan Order`
                          : `${row.estimatedDaysRemaining}d left — Healthy`;
                const isEditing = editingPrefKey === row.key;

                return (
                  <article key={row.key} className="coffee-card p-5 space-y-3.5 flex flex-col justify-between">
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-roast/65">
                            {row.branch} <span aria-hidden="true">·</span> {row.category}
                          </p>
                          <h3 className="font-heading text-base font-bold text-espresso truncate">
                            {row.displayLabel}
                          </h3>
                        </div>
                        <span
                          className={`text-xs font-bold tabular-nums whitespace-nowrap shrink-0 ${
                            row.status === 'CRITICAL'
                              ? 'text-rose-600'
                              : row.status === 'LOW'
                                ? 'text-amber-700'
                                : row.status === 'RESTORING'
                                  ? 'text-sky-700'
                                  : row.status === 'IGNORED'
                                    ? 'text-roast/50'
                                    : 'text-emerald-700'
                          }`}
                        >
                          {statusText}
                        </span>
                      </div>

                      {/* Runway Progress Bar */}
                      <div className="space-y-1">
                        <div className="h-2 w-full rounded-full bg-stone-200/80 overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                            style={{ width: `${row.status === 'RESTORING' ? 100 : pctLeft}%` }}
                          />
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-roast/70 tabular-nums">
                          <span>
                            Last verified: <strong className="text-espresso">{row.latestVerifiedQty} {row.unit}</strong> ({row.daysElapsed}d ago)
                          </span>
                          <span>
                            Rate: ~{row.learnedDailyRate} {row.unit}/day ({row.rateBasis === 'learned' ? `${row.deliveryCount} deliveries` : row.rateBasis === 'override' ? 'custom est.' : 'default est.'})
                          </span>
                        </div>
                      </div>

                      {/* Normal vs Latest Order Capacity & Early Carryover Metadata */}
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-roast/75 border-y border-stone-100 py-2 tabular-nums">
                        <span>
                          Normal median: <strong className="text-espresso">{row.normalOrderQty} {row.unit}</strong>
                        </span>
                        {row.orderRatio >= 1.5 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold text-orange-700">
                              Latest {row.orderRatio}× normal
                              {row.latestSurgeReason ? ` (${row.latestSurgeReason})` : ''}
                            </span>
                          </>
                        )}
                        {row.isEarlyRestock && row.carryoverDays > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold text-sky-700">
                              Early restock (+{row.carryoverDays}d carryover)
                            </span>
                          </>
                        )}
                        {row.maxCapacityCap !== null && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className={row.exceedsCapacityCap ? 'font-semibold text-rose-600' : ''}>
                              Cap: {row.maxCapacityCap} {row.unit}
                            </span>
                          </>
                        )}
                      </div>

                      {/* Perishable Spoilage Risk Callout */}
                      {row.hasSpoilageRisk && row.maxFreshnessDays !== null && (
                        <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-900 flex items-start gap-2">
                          <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                          <span className="tabular-nums">
                            <strong>Spoilage risk:</strong> Usage runway (~{row.batchUsageDays}d) exceeds{' '}
                            {row.maxFreshnessDays}-day {row.category.toLowerCase()} freshness limit — est. ~{row.projectedSurplusQty}{' '}
                            {row.unit} surplus risk.
                          </span>
                        </div>
                      )}

                      {/* Inline Edit Est. Days & Branch Max Capacity Cap */}
                      {isEditing && (
                        <div className="rounded-2xl bg-latte/50 border border-stone-200 p-3 space-y-2.5">
                          <div className="grid grid-cols-2 gap-2.5">
                            <div>
                              <label className="block text-[11px] font-semibold text-roast/75 mb-1">
                                Normal Batch Lasts (days)
                              </label>
                              <input
                                type="number"
                                min="1"
                                max="60"
                                step="0.5"
                                value={editDaysValue}
                                onChange={(e) => setEditDaysValue(e.target.value)}
                                placeholder={String(row.batchUsageDays)}
                                className="input-field min-h-[36px] py-1 text-xs tabular-nums"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-roast/75 mb-1">
                                Branch Max Cap ({row.unit})
                              </label>
                              <input
                                type="number"
                                min="1"
                                step="1"
                                value={editCapValue}
                                onChange={(e) => setEditCapValue(e.target.value)}
                                placeholder="Optional cap"
                                className="input-field min-h-[36px] py-1 text-xs tabular-nums"
                              />
                            </div>
                          </div>
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingPrefKey(null)}
                              className="btn-ghost min-h-[34px] px-3 py-1 text-xs"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const parsedDays = Number(editDaysValue);
                                const parsedCap = Number(editCapValue);
                                updatePref(row.key, {
                                  estimatedDaysOverride:
                                    editDaysValue.trim() && Number.isFinite(parsedDays) && parsedDays > 0
                                      ? parsedDays
                                      : null,
                                  maxCapacityCap:
                                    editCapValue.trim() && Number.isFinite(parsedCap) && parsedCap > 0
                                      ? parsedCap
                                      : null
                                });
                                setEditingPrefKey(null);
                                flashBanner(`Updated forecast settings for ${row.displayLabel} (${row.branch}).`);
                              }}
                              className="btn-primary min-h-[34px] px-3 py-1 text-xs"
                            >
                              Save Settings
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Card Action Row */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          if (isEditing) {
                            setEditingPrefKey(null);
                          } else {
                            setEditingPrefKey(row.key);
                            setEditDaysValue(row.estimatedDaysOverride ? String(row.estimatedDaysOverride) : '');
                            setEditCapValue(row.maxCapacityCap ? String(row.maxCapacityCap) : '');
                          }
                        }}
                        className="text-xs font-semibold text-roast/70 hover:text-espresso inline-flex items-center gap-1.5 min-h-[36px]"
                      >
                        <Settings2 className="h-3.5 w-3.5 text-caramel" />
                        Tune Days / Cap
                      </button>

                      <div className="flex items-center gap-2">
                        {row.isDismissed ? (
                          <button
                            type="button"
                            onClick={() => updatePref(row.key, { dismissedForDeliveryId: null })}
                            className="btn-ghost min-h-[36px] px-3 py-1.5 text-xs"
                          >
                            <RotateCcw className="h-3.5 w-3.5" /> Restore Alert
                          </button>
                        ) : (
                          row.status === 'CRITICAL' && (
                            <button
                              type="button"
                              onClick={() =>
                                updatePref(row.key, { dismissedForDeliveryId: row.latestDeliveryId })
                              }
                              className="btn-ghost min-h-[36px] px-3 py-1.5 text-xs"
                            >
                              <BellOff className="h-3.5 w-3.5" /> Ignore
                            </button>
                          )
                        )}
                        <button
                          type="button"
                          onClick={() => openReorderFromMonitor(row)}
                          className="btn-caramel min-h-[36px] px-3.5 py-1.5 text-xs"
                        >
                          <Plus className="h-3.5 w-3.5" /> Reorder
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TABS 2–5: SHOPEE-STYLE FULFILLMENT ORDERS (TO SHIP, TO RECEIVE, TO CONFIRM, COMPLETED) */}
      {activeTab !== 'monitor' && (
        <section className="space-y-4">
          {visibleOrders.length === 0 ? (
            <div className="coffee-card p-10 text-center space-y-3">
              <Truck className="h-10 w-10 text-caramel/65 mx-auto" strokeWidth={1.5} />
              <h3 className="font-heading text-lg font-bold text-espresso">
                No orders in{' '}
                {activeTab === 'to_ship'
                  ? 'To Ship'
                  : activeTab === 'to_receive'
                    ? 'To Receive'
                    : activeTab === 'to_confirm'
                      ? 'To Confirm'
                      : 'Completed'}
              </h3>
              <p className="text-xs text-roast/65 max-w-md mx-auto">
                {activeTab === 'to_ship'
                  ? 'Branch supply requests waiting for Calle Pastry dispatch will appear here.'
                  : activeTab === 'to_receive'
                    ? 'Accepted deliveries currently en route from Calle Pastry appear here.'
                    : activeTab === 'to_confirm'
                      ? 'Once Calle Pastry submits an arrival photo, the branch Manager verifies quantities here.'
                      : 'Completed and Manager-verified deliveries appear here and update the Supply Monitor.'}
              </p>
              {activeTab === 'to_ship' && (
                <button type="button" onClick={openFreshOrder} className="btn-caramel text-xs">
                  <Plus className="h-4 w-4" /> New Supply Request
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {visibleOrders.map((req) => {
                const items = normalizeSupplyItems(req);
                const summary = summarizeSupplyOrder(items);
                const disc = req.status === 'Verified' ? calculateOrderDiscrepancies(items) : null;
                const canConfirmThisBranch = canConfirmBranchReceipt(user, req.branch);

                // Check surge/spoilage flags for Calle Pastry awareness on To Ship orders
                const orderAnomalies =
                  req.status === 'Pending'
                    ? items
                        .map((it) =>
                          evaluateProposedLineItem({
                            branch: req.branch,
                            item: it,
                            monitorRows: allMonitorRows,
                            prefs
                          })
                        )
                        .filter((ev) => ev.summaryNote !== null)
                    : [];

                return (
                  <article key={req.id} className="coffee-card p-5 sm:p-6 space-y-4">
                    {/* Order Header + Shopee Progress Stepper */}
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between border-b border-stone-100 pb-4">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-roast/65">
                          <span className="font-mono font-bold text-espresso">{req.id}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-caramel">{req.branch}</span>
                          <span aria-hidden="true">·</span>
                          <span>Requested by {req.requested_by}</span>
                          {req.created_at && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">{req.created_at.slice(0, 10)}</span>
                            </>
                          )}
                        </div>
                        <h3 className="font-heading text-lg font-bold text-espresso">
                          {summary.headline}
                        </h3>
                        {req.reason && (
                          <p className="text-xs text-roast/70">{req.reason}</p>
                        )}
                      </div>

                      <div className="sm:w-72 shrink-0 pt-1">
                        <OrderStepTrack status={req.status} />
                        {req.assigned_driver && (
                          <p className="mt-1.5 text-[11px] text-roast/70 sm:text-right">
                            Driver / Rider: <strong className="text-espresso">{req.assigned_driver}</strong>
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Over-Capacity / Spoilage Analytics Alert for Calle Pastry on To Ship */}
                    {(orderAnomalies.length > 0 || req.surge_reason) && (
                      <div className="rounded-2xl bg-amber-50 border border-amber-200/90 px-4 py-3 text-xs text-amber-950 space-y-1">
                        <p className="font-bold flex items-center gap-1.5">
                          <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" />
                          Order Capacity Check
                          {req.surge_reason ? ` — Reason: ${req.surge_reason}` : ''}
                        </p>
                        {orderAnomalies.map((an, idx) => (
                          <p key={idx} className="text-amber-900/90">
                            • {an.summaryNote}
                          </p>
                        ))}
                      </div>
                    )}

                    {/* Itemized Materials & Flavored Pastry Table */}
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-stone-200 text-[11px] uppercase tracking-wider text-roast/60">
                          <tr>
                            <th className="py-2 pr-3">Item &amp; Flavor</th>
                            <th className="py-2 pr-3">Category</th>
                            <th className="py-2 pr-3 text-right">Requested</th>
                            {(req.status === 'Verified' || confirmingId === req.id) && (
                              <th className="py-2 pl-3 text-right">Received</th>
                            )}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-100">
                          {items.map((it) => {
                            const recQty = it.received_qty;
                            const diff =
                              recQty !== null && recQty !== undefined
                                ? Math.round((recQty - it.requested_qty) * 100) / 100
                                : 0;
                            return (
                              <tr key={it.id}>
                                <td className="py-2.5 pr-3 font-semibold text-espresso">
                                  {formatLineItemLabel(it)}
                                  {it.tray_count && it.pcs_per_tray && (
                                    <span className="ml-1.5 text-[11px] font-normal text-roast/60 tabular-nums">
                                      ({it.tray_count} trays × {it.pcs_per_tray} pcs)
                                    </span>
                                  )}
                                </td>
                                <td className="py-2.5 pr-3 text-roast/70">{it.category}</td>
                                <td className="py-2.5 pr-3 text-right font-semibold tabular-nums">
                                  {it.requested_qty} {it.unit}
                                </td>
                                {confirmingId === req.id ? (
                                  <td className="py-2 pl-3 text-right">
                                    <div className="inline-flex items-center justify-end gap-1.5">
                                      <input
                                        type="number"
                                        min="0"
                                        step="0.5"
                                        aria-label={`Received quantity for ${formatLineItemLabel(it)}`}
                                        value={receivedDrafts[it.id] ?? String(it.requested_qty)}
                                        onChange={(e) =>
                                          setReceivedDrafts((prev) => ({
                                            ...prev,
                                            [it.id]: e.target.value
                                          }))
                                        }
                                        className="input-field min-h-[36px] py-1 px-2.5 w-24 text-right text-xs font-bold tabular-nums"
                                      />
                                      <span className="text-roast/65 w-10 text-left">{it.unit}</span>
                                    </div>
                                  </td>
                                ) : (
                                  req.status === 'Verified' && (
                                    <td className="py-2.5 pl-3 text-right font-semibold tabular-nums">
                                      <span className={diff < 0 ? 'text-rose-600' : diff > 0 ? 'text-amber-700' : 'text-emerald-700'}>
                                        {recQty ?? it.requested_qty} {it.unit}
                                        {diff !== 0 && ` (${diff > 0 ? '+' : ''}${diff})`}
                                      </span>
                                    </td>
                                  )
                                )}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {/* Arrival Proof Photo & Delivery Metadata (Shown in To Confirm & Completed) */}
                    {req.delivery_photo && (
                      <div className="rounded-2xl bg-latte/40 border border-stone-200/80 p-3.5 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewPhoto({
                                url: req.delivery_photo!,
                                title: `Proof of Delivery — ${req.id} (${req.branch})`
                              })
                            }
                            className="h-16 w-20 rounded-xl overflow-hidden border border-stone-300 shrink-0 hover:opacity-90 transition-opacity"
                          >
                            <img
                              src={req.delivery_photo}
                              alt={`Delivery proof for ${req.id}`}
                              className="h-full w-full object-cover"
                            />
                          </button>
                          <div className="min-w-0 text-xs">
                            <p className="font-bold text-espresso">Calle Pastry Arrival Photo Attached</p>
                            <p className="text-roast/70 mt-0.5">
                              Delivered by <strong>{req.delivered_by || req.assigned_driver || 'Calle Pastry'}</strong>
                              {req.delivered_at ? ` · ${req.delivered_at.slice(0, 10)}` : ''}
                            </p>
                            {req.delivery_note && (
                              <p className="text-roast/75 italic mt-0.5">&ldquo;{req.delivery_note}&rdquo;</p>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewPhoto({
                              url: req.delivery_photo!,
                              title: `Proof of Delivery — ${req.id} (${req.branch})`
                            })
                          }
                          className="btn-ghost min-h-[36px] px-3 py-1.5 text-xs"
                        >
                          <Eye className="h-3.5 w-3.5" /> View Full Photo
                        </button>
                      </div>
                    )}

                    {/* STAGE ACTION 1: TO SHIP — Calle Pastry Accepts & Dispatches */}
                    {req.status === 'Pending' && (
                      <div className="pt-2 border-t border-stone-100">
                        {isDispatcher ? (
                          dispatchingId === req.id ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                value={driverNameInput}
                                onChange={(e) => setDriverNameInput(e.target.value)}
                                placeholder={`Rider / Van (default: ${actorName})`}
                                className="input-field min-h-[40px] py-2 text-xs flex-1 min-w-0 w-full sm:min-w-[200px]"
                              />
                              <button
                                type="button"
                                onClick={() => void handleAcceptAndDispatch(req)}
                                className="btn-caramel min-h-[40px] px-4 py-2 text-xs"
                              >
                                <Truck className="h-4 w-4" /> Confirm Dispatch
                              </button>
                              <button
                                type="button"
                                onClick={() => setDispatchingId(null)}
                                className="btn-ghost min-h-[40px] px-3 py-2 text-xs"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setDispatchingId(req.id);
                                setDriverNameInput(`${actorName} (Calle Pastry)`);
                              }}
                              className="btn-caramel min-h-[40px] px-4 py-2 text-xs"
                            >
                              <Truck className="h-4 w-4" /> Accept &amp; Dispatch (Calle Pastry)
                            </button>
                          )
                        ) : (
                          <p className="text-xs text-roast/65 flex items-center gap-1.5">
                            <Clock className="h-3.5 w-3.5 text-amber-600" />
                            Waiting for Calle Pastry commissary to accept and dispatch this order.
                          </p>
                        )}
                      </div>
                    )}

                    {/* STAGE ACTION 2: TO RECEIVE — Calle Pastry Rider Snaps Photo & Confirms Arrival */}
                    {req.status === 'In Transit' && (
                      <div className="pt-2 border-t border-stone-100">
                        {isDispatcher ? (
                          deliveringId === req.id ? (
                            <div className="rounded-2xl bg-latte/45 border border-stone-200 p-4 space-y-3">
                              <p className="text-xs font-bold text-espresso">
                                Arrived at {req.branch}? Take a quick photo proof to notify the Branch Manager:
                              </p>
                              <div className="flex flex-wrap items-center gap-3">
                                <label className="btn-ghost min-h-[40px] px-3.5 py-2 text-xs cursor-pointer">
                                  <Camera className="h-4 w-4 text-caramel" />
                                  {uploadingDeliveryPhoto
                                    ? 'Processing Photo…'
                                    : deliveryPhotoB64
                                      ? 'Retake / Change Photo'
                                      : 'Take / Upload Delivery Photo'}
                                  <input
                                    type="file"
                                    accept="image/*"
                                    capture="environment"
                                    onChange={handlePickDeliveryPhoto}
                                    disabled={uploadingDeliveryPhoto}
                                    className="sr-only"
                                  />
                                </label>
                                {deliveryPhotoB64 && (
                                  <img
                                    src={deliveryPhotoB64}
                                    alt="Delivery preview"
                                    className="h-14 w-18 rounded-xl object-cover border border-stone-300"
                                  />
                                )}
                              </div>
                              <input
                                value={deliveryNoteInput}
                                onChange={(e) => setDeliveryNoteInput(e.target.value)}
                                placeholder="Optional drop-off note (e.g., Left at back counter with OIC)"
                                className="input-field min-h-[38px] py-1.5 text-xs"
                              />
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  disabled={!deliveryPhotoB64}
                                  onClick={() => void handleConfirmDelivered(req)}
                                  className="btn-primary min-h-[40px] px-4 py-2 text-xs"
                                >
                                  <CheckCircle2 className="h-4 w-4" /> Confirm Delivered to {req.branch}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDeliveringId(null);
                                    setDeliveryPhotoB64(null);
                                  }}
                                  className="btn-ghost min-h-[40px] px-3 py-2 text-xs"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setDeliveringId(req.id);
                                setDeliveryPhotoB64(null);
                                setDeliveryNoteInput('');
                              }}
                              className="btn-primary min-h-[40px] px-4 py-2 text-xs"
                            >
                              <Camera className="h-4 w-4" /> Take Delivery Photo &amp; Confirm Arrival
                            </button>
                          )
                        ) : (
                          <p className="text-xs text-sky-800 flex items-center gap-1.5 font-medium">
                            <Truck className="h-3.5 w-3.5" />
                            On the way from Calle Pastry ({req.assigned_driver || 'Assigned Rider'}). You will be able to confirm received quantities once the rider uploads arrival photo.
                          </p>
                        )}
                      </div>
                    )}

                    {/* STAGE ACTION 3: TO CONFIRM — Branch Manager Verifies Actual Received Quantities */}
                    {req.status === 'Delivered' && (
                      <div className="pt-2 border-t border-stone-100">
                        {canConfirmThisBranch ? (
                          confirmingId === req.id ? (
                            <div className="space-y-3">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="text-xs font-semibold text-espresso">
                                  Enter actual received liters, bottles, or pastry pieces above, then confirm:
                                </p>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const matched: Record<string, string> = {};
                                    items.forEach((it) => {
                                      matched[it.id] = String(it.requested_qty);
                                    });
                                    setReceivedDrafts(matched);
                                  }}
                                  className="text-xs font-semibold text-caramel hover:underline"
                                >
                                  Match All Requested
                                </button>
                              </div>
                              <input
                                value={verificationNoteInput}
                                onChange={(e) => setVerificationNoteInput(e.target.value)}
                                placeholder="Receiving note (e.g., 1 crushed almond croissant, milk cold & sealed)"
                                className="input-field min-h-[38px] py-1.5 text-xs"
                              />
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => void handleConfirmReceipt(req)}
                                  className="btn-caramel min-h-[40px] px-4 py-2 text-xs"
                                >
                                  <CheckCircle2 className="h-4 w-4" /> Confirm Received Quantities
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmingId(null)}
                                  className="btn-ghost min-h-[40px] px-3 py-2 text-xs"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => startConfirmingReceipt(req)}
                              className="btn-caramel min-h-[40px] px-4 py-2 text-xs"
                            >
                              <ClipboardCheck className="h-4 w-4" /> Review &amp; Confirm Received Quantities
                            </button>
                          )
                        ) : (
                          <p className="text-xs text-roast/70 flex items-center gap-1.5">
                            <ClipboardCheck className="h-3.5 w-3.5 text-caramel" />
                            Delivered — awaiting {req.branch} Manager to verify received quantities.
                          </p>
                        )}
                      </div>
                    )}

                    {/* STAGE FOOTER 4: COMPLETED — Permanent Receiving Audit */}
                    {req.status === 'Verified' && disc && (
                      <div className="pt-2 border-t border-stone-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="text-roast/75">
                          Confirmed by <strong className="text-espresso">{req.verified_by || 'Manager'}</strong>
                          {req.verified_at ? ` · ${req.verified_at.slice(0, 10)}` : ''}
                          {req.verification_note ? ` — ${req.verification_note}` : ''}
                        </span>
                        <span
                          className={`font-bold ${
                            disc.isExactMatch ? 'text-emerald-700' : 'text-amber-800'
                          }`}
                        >
                          {disc.isExactMatch ? 'Exact Match Verified' : 'Verified with Variance'}
                        </span>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Full-Size Arrival Photo Lightbox */}
      {previewPhoto && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-espresso/85 backdrop-blur-sm p-4"
          onClick={() => setPreviewPhoto(null)}
        >
          <div
            className="max-w-2xl w-full rounded-3xl bg-white overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-stone-200">
              <p className="font-heading text-sm font-bold text-espresso">{previewPhoto.title}</p>
              <button
                type="button"
                onClick={() => setPreviewPhoto(null)}
                aria-label="Close photo preview"
                className="h-9 w-9 rounded-xl border border-stone-200 flex items-center justify-center text-roast hover:border-caramel"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="bg-stone-950 flex items-center justify-center max-h-[75vh] overflow-hidden">
              <img
                src={previewPhoto.url}
                alt={previewPhoto.title}
                className="max-h-[75vh] w-auto object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
