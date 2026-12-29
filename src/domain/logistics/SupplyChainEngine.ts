import type { Staff, SupplyCategory, SupplyLineItem, SupplyRequest } from '../../types/database.types';

export const PASTRY_FLAVOR_PRESETS = [
  'Plain Butter',
  'Almond',
  'Pain au Chocolat',
  'Matcha Cream',
  'Ham & Cheese',
  'Biscoff',
  'Ube Cheese'
] as const;

export const SURGE_REASON_PRESETS = [
  'Weekend / Holiday Rush',
  'Catering / Bulk Event',
  'Stock Buffer / Pre-Holiday',
  'New Menu Launch'
] as const;

export const SUPPLY_CATEGORIES: SupplyCategory[] = [
  'Pastry',
  'Dairy',
  'Syrup',
  'Beans',
  'Packaging',
  'Cleaning',
  'Equipment'
];

export const CATEGORY_UNIT_PRESETS: Record<SupplyCategory, string[]> = {
  Pastry: ['pcs', 'trays', 'boxes'],
  Dairy: ['L', 'cartons', 'gallons'],
  Syrup: ['L', 'bottles', 'jugs'],
  Beans: ['kg', 'bags'],
  Packaging: ['packs', 'sleeves', 'boxes'],
  Cleaning: ['L', 'bottles', 'packs'],
  Equipment: ['pcs', 'sets']
};

export const DEFAULT_CATEGORY_EST_DAYS: Record<SupplyCategory, number> = {
  Pastry: 2,
  Dairy: 4,
  Syrup: 10,
  Beans: 6,
  Packaging: 10,
  Cleaning: 14,
  Equipment: 30
};

/**
 * Maximum freshness shelf life (days) for perishable cafe items.
 * Used to cap early-restock carryover and warn of spoilage risk on 2x over-orders.
 */
export const MAX_FRESHNESS_DAYS: Partial<Record<SupplyCategory, number>> = {
  Pastry: 2,
  Dairy: 7
};

export type SupplyStageTab = 'monitor' | 'to_ship' | 'to_receive' | 'to_confirm' | 'completed';

export type OrderSurgeLevel = 'NORMAL' | 'ELEVATED' | 'OVER_CAPACITY';

export type RunwayAlertStatus = 'CRITICAL' | 'LOW' | 'HEALTHY' | 'RESTORING' | 'IGNORED';

export interface BranchSupplyPref {
  estimatedDaysOverride?: number | null;
  maxCapacityCap?: number | null;
  dismissedForDeliveryId?: string | null;
}

export interface LineItemVariance {
  itemId: string;
  label: string;
  unit: string;
  requestedQty: number;
  receivedQty: number;
  diff: number;
}

export interface OrderDiscrepancySummary {
  totalRequested: number;
  totalReceived: number;
  isExactMatch: boolean;
  hasShortage: boolean;
  hasOverage: boolean;
  lineVariances: LineItemVariance[];
}

export interface ProposedLineEvaluation {
  key: string;
  normalOrderQty: number | null;
  orderRatio: number;
  surgeLevel: OrderSurgeLevel;
  exceedsCapacityCap: boolean;
  maxCapacityCap: number | null;
  projectedUsageDays: number;
  maxFreshnessDays: number | null;
  hasSpoilageRisk: boolean;
  projectedSurplusQty: number;
  summaryNote: string | null;
}

export interface BranchSupplyRunwayRow {
  key: string;
  branch: string;
  itemName: string;
  flavor: string | null;
  displayLabel: string;
  category: SupplyCategory;
  unit: string;
  deliveryCount: number;
  latestDeliveryId: string;
  latestDeliveryDate: string;
  latestVerifiedQty: number;
  normalOrderQty: number;
  orderRatio: number;
  surgeLevel: OrderSurgeLevel;
  exceedsCapacityCap: boolean;
  maxCapacityCap: number | null;
  learnedDailyRate: number;
  rateBasis: 'learned' | 'override' | 'default';
  batchUsageDays: number;
  carryoverDays: number;
  isEarlyRestock: boolean;
  totalRunwayDays: number;
  daysElapsed: number;
  estimatedDaysRemaining: number;
  maxFreshnessDays: number | null;
  hasSpoilageRisk: boolean;
  projectedSurplusQty: number;
  hasActiveRestockOrder: boolean;
  isDismissed: boolean;
  status: RunwayAlertStatus;
  estimatedDaysOverride: number | null;
  latestSurgeReason: string | null;
}

const round1 = (n: number): number => Math.round(n * 10) / 10;
const round2 = (n: number): number => Math.round(n * 100) / 100;

function parseDateUtc(raw?: string | null): Date | null {
  if (!raw || typeof raw !== 'string') return null;
  const iso = raw.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return Number.isNaN(dt.getTime()) ? null : dt;
}

function diffCalendarDays(fromIso: string, toIso: string): number {
  const a = parseDateUtc(fromIso);
  const b = parseDateUtc(toIso);
  if (!a || !b) return 0;
  return Math.max(0, Math.round((b.getTime() - a.getTime()) / 86_400_000));
}

function computeMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return round2((sorted[mid - 1] + sorted[mid]) / 2);
}

/**
 * Role & Branch access checks:
 * - Calle Pastry branch staff or Pastry role (primary or secondary), plus Logistics & Admin can fulfill & deliver.
 * - Branch Managers, Floor Managers, Supervisors, OICs, Logistics, Admin & Calle Pastry can access Supply Chain.
 */
export function isCallePastryMember(
  user: Pick<Staff, 'role' | 'branch' | 'secondary_roles'> | null | undefined
): boolean {
  if (!user) return false;
  const branchNorm = (user.branch ?? '').trim().toLowerCase();
  const roleNorm = (user.role ?? '').trim().toLowerCase();
  const secondary = (user.secondary_roles ?? []).map((r) => r.trim().toLowerCase());
  return branchNorm === 'calle pastry' || roleNorm === 'pastry' || secondary.includes('pastry');
}

export function canAccessSupplyChain(
  user: Pick<Staff, 'role' | 'branch' | 'secondary_roles'> | null | undefined
): boolean {
  if (!user) return false;
  if (isCallePastryMember(user)) return true;
  return ['Admin', 'Logistics', 'Manager', 'Floor Manager', 'Supervisor', 'OIC'].includes(user.role);
}

export function canDispatchSupply(
  user: Pick<Staff, 'role' | 'branch' | 'secondary_roles'> | null | undefined
): boolean {
  if (!user) return false;
  if (isCallePastryMember(user)) return true;
  return ['Admin', 'Logistics'].includes(user.role);
}

export function canConfirmBranchReceipt(
  user: Pick<Staff, 'role' | 'branch' | 'secondary_roles'> | null | undefined,
  targetBranch: string
): boolean {
  if (!user) return false;
  if (user.role === 'Admin' || user.role === 'Supervisor') return true;
  if (['Manager', 'Floor Manager', 'OIC'].includes(user.role)) {
    return (user.branch ?? '').trim().toLowerCase() === targetBranch.trim().toLowerCase();
  }
  return false;
}

export function computePastryPieces(trays: number, pcsPerTray: number): number {
  const t = Math.max(0, Number.isFinite(trays) ? trays : 0);
  const p = Math.max(0, Number.isFinite(pcsPerTray) ? pcsPerTray : 0);
  return Math.round(t * p);
}

export function buildSupplyItemKey(branch: string, itemName: string, flavor?: string | null): string {
  const b = branch.trim().toLowerCase();
  const n = itemName.trim().toLowerCase();
  const f = (flavor ?? '').trim().toLowerCase();
  return `${b}::${n}::${f}`;
}

export function formatLineItemLabel(item: Pick<SupplyLineItem, 'name' | 'flavor'>): string {
  const base = item.name.trim();
  const flav = item.flavor?.trim();
  return flav ? `${base} · ${flav}` : base;
}

/**
 * Normalizes any SupplyRequest (including legacy single-item records) into structured SupplyLineItem[].
 */
export function normalizeSupplyItems(req: SupplyRequest): SupplyLineItem[] {
  if (Array.isArray(req.items) && req.items.length > 0) {
    return req.items.map((it, idx) => ({
      id: it.id || `${req.id}-L${idx + 1}`,
      name: it.name?.trim() || req.item || 'Supply Item',
      flavor: it.flavor?.trim() || null,
      category: it.category || req.req_type || 'Pastry',
      unit: it.unit?.trim() || req.unit || 'pcs',
      requested_qty: Math.max(0, Number(it.requested_qty) || 0),
      received_qty:
        it.received_qty === null || it.received_qty === undefined
          ? null
          : Math.max(0, Number(it.received_qty) || 0),
      tray_count: it.tray_count ?? null,
      pcs_per_tray: it.pcs_per_tray ?? null,
      item_note: it.item_note ?? null
    }));
  }

  return [
    {
      id: `${req.id}-L1`,
      name: req.item || 'Supply Item',
      flavor: null,
      category: req.req_type || 'Pastry',
      unit: req.unit || 'pcs',
      requested_qty: Math.max(0, Number(req.qty) || 0),
      received_qty:
        req.verified_qty === null || req.verified_qty === undefined
          ? null
          : Math.max(0, Number(req.verified_qty) || 0),
      tray_count: null,
      pcs_per_tray: null,
      item_note: null
    }
  ];
}

export function summarizeSupplyOrder(items: SupplyLineItem[]): {
  headline: string;
  totalRequested: number;
  primaryCategory: SupplyCategory;
  primaryUnit: string;
  pastryTotalPieces: number;
  pastryFlavorCount: number;
} {
  if (items.length === 0) {
    return {
      headline: 'Empty Supply Request',
      totalRequested: 0,
      primaryCategory: 'Pastry',
      primaryUnit: 'pcs',
      pastryTotalPieces: 0,
      pastryFlavorCount: 0
    };
  }

  const totalRequested = round2(items.reduce((sum, it) => sum + (Number(it.requested_qty) || 0), 0));
  const pastryLines = items.filter((it) => it.category === 'Pastry');
  const pastryTotalPieces = round2(
    pastryLines.reduce((sum, it) => sum + (Number(it.requested_qty) || 0), 0)
  );
  const pastryFlavorCount = new Set(
    pastryLines.map((it) => `${it.name.toLowerCase()}::${(it.flavor ?? '').toLowerCase()}`)
  ).size;

  const first = items[0];
  let headline: string;
  if (items.length === 1) {
    headline = `${formatLineItemLabel(first)} (${first.requested_qty} ${first.unit})`;
  } else if (pastryLines.length === items.length && pastryFlavorCount > 1) {
    headline = `${first.name} (${pastryFlavorCount} flavors · ${pastryTotalPieces} ${first.unit})`;
  } else {
    headline = `${formatLineItemLabel(first)} + ${items.length - 1} more item${items.length - 1 === 1 ? '' : 's'}`;
  }

  return {
    headline,
    totalRequested,
    primaryCategory: first.category,
    primaryUnit: first.unit,
    pastryTotalPieces,
    pastryFlavorCount
  };
}

export function calculateOrderDiscrepancies(items: SupplyLineItem[]): OrderDiscrepancySummary {
  const lineVariances: LineItemVariance[] = items.map((it) => {
    const reqQty = Math.max(0, Number(it.requested_qty) || 0);
    const recQty =
      it.received_qty === null || it.received_qty === undefined
        ? reqQty
        : Math.max(0, Number(it.received_qty) || 0);
    return {
      itemId: it.id,
      label: formatLineItemLabel(it),
      unit: it.unit,
      requestedQty: reqQty,
      receivedQty: recQty,
      diff: round2(recQty - reqQty)
    };
  });

  const totalRequested = round2(lineVariances.reduce((s, v) => s + v.requestedQty, 0));
  const totalReceived = round2(lineVariances.reduce((s, v) => s + v.receivedQty, 0));
  const hasShortage = lineVariances.some((v) => v.diff < 0);
  const hasOverage = lineVariances.some((v) => v.diff > 0);

  return {
    totalRequested,
    totalReceived,
    isExactMatch: !hasShortage && !hasOverage,
    hasShortage,
    hasOverage,
    lineVariances
  };
}

export function mapStatusToStageTab(status: SupplyRequest['status']): Exclude<SupplyStageTab, 'monitor'> {
  if (status === 'Pending') return 'to_ship';
  if (status === 'In Transit') return 'to_receive';
  if (status === 'Delivered') return 'to_confirm';
  return 'completed';
}

interface VerifiedDeliveryEvent {
  deliveryId: string;
  dateIso: string;
  qty: number;
  surgeReason: string | null;
}

/**
 * Computes per-branch × item+flavor depletion runway, early-restock carryover,
 * median outlier-resistant normal order size, 1.5x/2x over-capacity flags,
 * perishable freshness/spoilage risk, active-order suppression, and per-cycle dismissal.
 */
export function computeBranchSupplyAnalytics(input: {
  requests: SupplyRequest[];
  prefs?: Record<string, BranchSupplyPref>;
  referenceDateIso: string;
}): BranchSupplyRunwayRow[] {
  const prefs = input.prefs ?? {};
  const activeRestockKeys = new Set<string>();

  interface Bucket {
    key: string;
    branch: string;
    itemName: string;
    flavor: string | null;
    category: SupplyCategory;
    unit: string;
    events: VerifiedDeliveryEvent[];
  }

  const buckets = new Map<string, Bucket>();

  for (const req of input.requests) {
    const items = normalizeSupplyItems(req);
    const isActiveRestock =
      req.status === 'Pending' || req.status === 'In Transit' || req.status === 'Delivered';

    for (const item of items) {
      const key = buildSupplyItemKey(req.branch, item.name, item.flavor);
      if (isActiveRestock) {
        activeRestockKeys.add(key);
        continue;
      }
      if (req.status !== 'Verified') continue;

      const verifiedQty =
        item.received_qty !== null && item.received_qty !== undefined
          ? item.received_qty
          : item.requested_qty;
      if (verifiedQty <= 0) continue;

      const dateIso = (req.verified_at || req.delivered_at || req.created_at || input.referenceDateIso).slice(0, 10);

      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = {
          key,
          branch: req.branch,
          itemName: item.name,
          flavor: item.flavor?.trim() || null,
          category: item.category,
          unit: item.unit,
          events: []
        };
        buckets.set(key, bucket);
      }

      bucket.events.push({
        deliveryId: req.id,
        dateIso,
        qty: verifiedQty,
        surgeReason: req.surge_reason ?? null
      });
    }
  }

  const rows: BranchSupplyRunwayRow[] = [];

  for (const bucket of buckets.values()) {
    // Sort deliveries chronologically (oldest -> newest)
    bucket.events.sort((a, b) => a.dateIso.localeCompare(b.dateIso) || a.deliveryId.localeCompare(b.deliveryId));

    const pref = prefs[bucket.key] ?? {};
    const defaultDays = DEFAULT_CATEGORY_EST_DAYS[bucket.category] ?? 5;
    const maxFreshnessDays = MAX_FRESHNESS_DAYS[bucket.category] ?? null;

    const latest = bucket.events[bucket.events.length - 1];
    const priorEvents = bucket.events.slice(0, -1);

    // Outlier-resistant normal order size:
    // Use median of prior deliveries when 2+ prior exist; otherwise median across all deliveries
    const baselinePool = priorEvents.length >= 2 ? priorEvents.map((e) => e.qty) : bucket.events.map((e) => e.qty);
    const normalOrderQty = computeMedian(baselinePool);

    // Quantity-proportional daily usage rate
    let learnedDailyRate: number;
    let rateBasis: 'learned' | 'override' | 'default';

    if (pref.estimatedDaysOverride && pref.estimatedDaysOverride > 0) {
      learnedDailyRate = round2(normalOrderQty / pref.estimatedDaysOverride);
      rateBasis = 'override';
    } else if (bucket.events.length >= 2) {
      const firstDate = bucket.events[0].dateIso;
      const totalSpanDays = diffCalendarDays(firstDate, latest.dateIso);
      const consumedPriorQty = priorEvents.reduce((sum, e) => sum + e.qty, 0);
      if (totalSpanDays >= 1 && consumedPriorQty > 0) {
        learnedDailyRate = round2(consumedPriorQty / totalSpanDays);
        rateBasis = 'learned';
      } else {
        learnedDailyRate = round2(normalOrderQty / defaultDays);
        rateBasis = 'default';
      }
    } else {
      learnedDailyRate = round2(latest.qty / defaultDays);
      rateBasis = 'default';
    }

    const safeRate = Math.max(0.05, learnedDailyRate);

    // Walk chronologically to calculate early-restock carryover on the latest delivery
    let runningRunway = 0;
    let carryoverDays = 0;
    let isEarlyRestock = false;

    for (let i = 0; i < bucket.events.length; i++) {
      const ev = bucket.events[i];
      const evBatchDays = ev.qty / safeRate;
      if (i === 0) {
        runningRunway = maxFreshnessDays ? Math.min(evBatchDays, maxFreshnessDays) : evBatchDays;
      } else {
        const gap = diffCalendarDays(bucket.events[i - 1].dateIso, ev.dateIso);
        const leftover = Math.max(0, runningRunway - gap);
        let appliedCarry = leftover;

        // Freshness cap on carryover for perishable items
        if (bucket.category === 'Pastry') {
          appliedCarry = Math.min(leftover, 0.5);
        } else if (maxFreshnessDays !== null) {
          appliedCarry = Math.max(0, Math.min(leftover, maxFreshnessDays - evBatchDays));
        }

        if (i === bucket.events.length - 1) {
          carryoverDays = round1(appliedCarry);
          isEarlyRestock = leftover >= 0.4;
        }
        runningRunway = evBatchDays + appliedCarry;
      }
    }

    const batchUsageDays = round1(latest.qty / safeRate);
    const totalRunwayDays = round1(batchUsageDays + carryoverDays);
    const daysElapsed = diffCalendarDays(latest.dateIso, input.referenceDateIso);

    // Effective remaining days (for perishables, remaining usable days cannot exceed freshness window from latest delivery)
    const usageRemaining = Math.max(0, round1(totalRunwayDays - daysElapsed));
    const estimatedDaysRemaining =
      maxFreshnessDays !== null
        ? Math.max(0, round1(Math.min(usageRemaining, maxFreshnessDays + carryoverDays - daysElapsed)))
        : usageRemaining;

    // Over-capacity / 2x surge analytics
    const orderRatio = normalOrderQty > 0 ? round2(latest.qty / normalOrderQty) : 1;
    const maxCapacityCap =
      pref.maxCapacityCap && pref.maxCapacityCap > 0 ? pref.maxCapacityCap : null;
    const exceedsCapacityCap = maxCapacityCap !== null && latest.qty > maxCapacityCap;
    const surgeLevel: OrderSurgeLevel =
      orderRatio >= 2.0 || exceedsCapacityCap
        ? 'OVER_CAPACITY'
        : orderRatio >= 1.5
          ? 'ELEVATED'
          : 'NORMAL';

    // Perishable spoilage risk check
    const hasSpoilageRisk = maxFreshnessDays !== null && batchUsageDays > maxFreshnessDays;
    const projectedSurplusQty = hasSpoilageRisk && maxFreshnessDays !== null
      ? Math.max(1, Math.round(latest.qty - safeRate * maxFreshnessDays))
      : 0;

    const hasActiveRestockOrder = activeRestockKeys.has(bucket.key);
    const isDismissed = pref.dismissedForDeliveryId === latest.deliveryId;

    let status: RunwayAlertStatus;
    if (hasActiveRestockOrder) {
      status = 'RESTORING';
    } else if (isDismissed) {
      status = 'IGNORED';
    } else if (estimatedDaysRemaining <= 1) {
      status = 'CRITICAL';
    } else if (estimatedDaysRemaining <= 2) {
      status = 'LOW';
    } else {
      status = 'HEALTHY';
    }

    rows.push({
      key: bucket.key,
      branch: bucket.branch,
      itemName: bucket.itemName,
      flavor: bucket.flavor,
      displayLabel: formatLineItemLabel({ name: bucket.itemName, flavor: bucket.flavor }),
      category: bucket.category,
      unit: bucket.unit,
      deliveryCount: bucket.events.length,
      latestDeliveryId: latest.deliveryId,
      latestDeliveryDate: latest.dateIso,
      latestVerifiedQty: latest.qty,
      normalOrderQty,
      orderRatio,
      surgeLevel,
      exceedsCapacityCap,
      maxCapacityCap,
      learnedDailyRate: safeRate,
      rateBasis,
      batchUsageDays,
      carryoverDays,
      isEarlyRestock,
      totalRunwayDays,
      daysElapsed,
      estimatedDaysRemaining,
      maxFreshnessDays,
      hasSpoilageRisk,
      projectedSurplusQty,
      hasActiveRestockOrder,
      isDismissed,
      status,
      estimatedDaysOverride: pref.estimatedDaysOverride ?? null,
      latestSurgeReason: latest.surgeReason
    });
  }

  const rank: Record<RunwayAlertStatus, number> = {
    CRITICAL: 0,
    LOW: 1,
    RESTORING: 2,
    HEALTHY: 3,
    IGNORED: 4
  };

  return rows.sort(
    (a, b) =>
      rank[a.status] - rank[b.status] ||
      (b.hasSpoilageRisk ? 1 : 0) - (a.hasSpoilageRisk ? 1 : 0) ||
      a.estimatedDaysRemaining - b.estimatedDaysRemaining ||
      a.branch.localeCompare(b.branch) ||
      a.displayLabel.localeCompare(b.displayLabel)
  );
}

/**
 * Evaluates a proposed order line item BEFORE submission (and on To Ship cards for Calle Pastry)
 * to warn on 1.5x/2x surges, branch max capacity exceedance, and perishable spoilage risk.
 */
export function evaluateProposedLineItem(input: {
  branch: string;
  item: Pick<SupplyLineItem, 'name' | 'flavor' | 'category' | 'unit' | 'requested_qty'>;
  monitorRows: BranchSupplyRunwayRow[];
  prefs?: Record<string, BranchSupplyPref>;
}): ProposedLineEvaluation {
  const key = buildSupplyItemKey(input.branch, input.item.name, input.item.flavor);
  const existing = input.monitorRows.find((r) => r.key === key);
  const pref = input.prefs?.[key];
  const qty = Math.max(0, Number(input.item.requested_qty) || 0);
  const defaultDays = DEFAULT_CATEGORY_EST_DAYS[input.item.category] ?? 5;
  const maxFreshnessDays = MAX_FRESHNESS_DAYS[input.item.category] ?? null;

  const normalOrderQty = existing ? existing.normalOrderQty : null;
  const maxCapacityCap =
    pref?.maxCapacityCap && pref.maxCapacityCap > 0
      ? pref.maxCapacityCap
      : existing?.maxCapacityCap ?? null;

  const orderRatio = normalOrderQty && normalOrderQty > 0 ? round2(qty / normalOrderQty) : 1;
  const exceedsCapacityCap = maxCapacityCap !== null && qty > maxCapacityCap;

  const surgeLevel: OrderSurgeLevel =
    orderRatio >= 2.0 || exceedsCapacityCap
      ? 'OVER_CAPACITY'
      : orderRatio >= 1.5
        ? 'ELEVATED'
        : 'NORMAL';

  const dailyRate = existing
    ? existing.learnedDailyRate
    : qty > 0
      ? qty / (pref?.estimatedDaysOverride ?? defaultDays)
      : 1;
  const projectedUsageDays = dailyRate > 0 ? round1(qty / dailyRate) : defaultDays;
  const hasSpoilageRisk =
    maxFreshnessDays !== null && existing !== undefined && projectedUsageDays > maxFreshnessDays;
  const projectedSurplusQty =
    hasSpoilageRisk && maxFreshnessDays !== null
      ? Math.max(1, Math.round(qty - dailyRate * maxFreshnessDays))
      : 0;

  let summaryNote: string | null = null;
  if (hasSpoilageRisk && maxFreshnessDays !== null) {
    summaryNote = `Spoilage risk: ${qty} ${input.item.unit} (~${projectedUsageDays}d usage) exceeds ${maxFreshnessDays}-day ${input.item.category.toLowerCase()} freshness limit (~${projectedSurplusQty} ${input.item.unit} surplus risk).`;
  } else if (exceedsCapacityCap && maxCapacityCap !== null) {
    summaryNote = `Exceeds branch capacity cap (${qty} ${input.item.unit} vs max ${maxCapacityCap} ${input.item.unit}).`;
  } else if (surgeLevel === 'OVER_CAPACITY' && normalOrderQty !== null) {
    summaryNote = `${orderRatio}× normal order for ${input.branch} (avg ${normalOrderQty} ${input.item.unit} · est. ~${projectedUsageDays}d supply).`;
  } else if (surgeLevel === 'ELEVATED' && normalOrderQty !== null) {
    summaryNote = `Elevated order (${orderRatio}× normal avg of ${normalOrderQty} ${input.item.unit}).`;
  }

  return {
    key,
    normalOrderQty,
    orderRatio,
    surgeLevel,
    exceedsCapacityCap,
    maxCapacityCap,
    projectedUsageDays,
    maxFreshnessDays,
    hasSpoilageRisk,
    projectedSurplusQty,
    summaryNote
  };
}
