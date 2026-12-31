import type { ApprovalRecord, Recipe, RecipeVersionEntry } from '../../types/database.types';

export type RecipeBumpKind = 'minor' | 'major';
export type RecipeApprovalSlot = 'hr' | 'finance';

export interface RecipeFieldSnapshot {
  name: string;
  category: string;
  ingredients: string;
  instructions: string;
  yield_note: string | null;
  prep_time: string | null;
  serving_note: string | null;
  photo_b64: string | null;
}

export interface RecipeDepartmentSignoff {
  emp_id: string;
  name: string;
  role: string;
  signed_at: string;
}

export interface RecipeDiffItem {
  field: string;
  before: string;
  after: string;
}

export interface RecipeUpdatePayload {
  recipe_id: string;
  recipe_name: string;
  current_version: string;
  proposed_version: string;
  change_type: RecipeBumpKind;
  what_changed: string;
  why_changed: string;
  before: RecipeFieldSnapshot;
  after: RecipeFieldSnapshot;
  diff_lines: RecipeDiffItem[];
  hr_signoff: RecipeDepartmentSignoff | null;
  finance_signoff: RecipeDepartmentSignoff | null;
}

export interface SignoffEligibilityResult {
  allowed: boolean;
  slot: RecipeApprovalSlot | null;
  reason?: string;
}

/** Normalizes any stored version string to semantic v<major>.<minor> (defaults to v1.0). */
export function normalizeRecipeVersion(raw: string | null | undefined): string {
  const cleaned = (raw ?? '').trim().replace(/^v/i, '');
  const match = cleaned.match(/^(\d+)(?:\.(\d+))?$/);
  if (!match) return 'v1.0';
  const major = Math.max(1, Number(match[1]));
  const minor = Math.max(0, Number(match[2] ?? 0));
  return `v${major}.${minor}`;
}

/** Computes the next recipe version: minor bumps v1.0 -> v1.1; major bumps v1.x -> v2.0. */
export function bumpRecipeVersion(currentVersion: string | null | undefined, kind: RecipeBumpKind): string {
  const norm = normalizeRecipeVersion(currentVersion);
  const [majStr, minStr] = norm.slice(1).split('.');
  const major = Number(majStr) || 1;
  const minor = Number(minStr) || 0;
  if (kind === 'major') {
    return `v${major + 1}.0`;
  }
  return `v${major}.${minor + 1}`;
}

export function extractRecipeSnapshot(recipe: Partial<Recipe>): RecipeFieldSnapshot {
  return {
    name: (recipe.name ?? '').trim(),
    category: (recipe.category ?? '').trim().toUpperCase(),
    ingredients: (recipe.ingredients ?? '').trim(),
    instructions: (recipe.instructions ?? '').trim(),
    yield_note: recipe.yield_note?.trim() || null,
    prep_time: recipe.prep_time?.trim() || null,
    serving_note: recipe.serving_note?.trim() || null,
    photo_b64: recipe.photo_b64 ?? null
  };
}

/** Computes a human-readable structured diff between the live recipe and proposed fields. */
export function computeRecipeDiff(before: RecipeFieldSnapshot, after: RecipeFieldSnapshot): RecipeDiffItem[] {
  const diffs: RecipeDiffItem[] = [];
  const checkField = (label: string, oldVal: string | null | undefined, newVal: string | null | undefined) => {
    const a = (oldVal ?? '').trim();
    const b = (newVal ?? '').trim();
    if (a !== b) {
      diffs.push({
        field: label,
        before: a || '—',
        after: b || '—'
      });
    }
  };

  checkField('Recipe Title', before.name, after.name);
  checkField('Category', before.category, after.category);
  checkField('Yield', before.yield_note, after.yield_note);
  checkField('Prep Time', before.prep_time, after.prep_time);
  checkField('Ingredients', before.ingredients, after.ingredients);
  checkField('Preparation Method', before.instructions, after.instructions);
  checkField('Presentation Note', before.serving_note, after.serving_note);
  if ((before.photo_b64 ?? null) !== (after.photo_b64 ?? null)) {
    diffs.push({
      field: 'Recipe Photo',
      before: before.photo_b64 ? 'Previous plate photo' : 'No custom photo',
      after: after.photo_b64 ? 'Updated plate photo' : 'Removed custom photo'
    });
  }
  return diffs;
}

/** Creates an initial v1.0 version history entry for newly created recipes. */
export function buildInitialRecipeVersionEntry(params: {
  createdByEmpId: string;
  createdByName: string;
  createdAt: string;
}): RecipeVersionEntry {
  return {
    version: 'v1.0',
    previous_version: null,
    change_type: 'initial',
    what_changed: 'Initial Calle Cafe standard recipe published.',
    why_changed: 'Baseline branch production specification.',
    diff_summary: ['Published baseline ingredients & preparation standard'],
    proposed_by: params.createdByEmpId,
    proposed_by_name: params.createdByName,
    hr_approved_by: null,
    finance_approved_by: null,
    approved_at: params.createdAt
  };
}

/** Builds a pending RECIPE_UPDATE approval record routed to BOTH HR and Finance lanes. */
export function buildRecipeUpdateApprovalRecord(params: {
  recipe: Recipe;
  proposedFields: RecipeFieldSnapshot;
  changeType: RecipeBumpKind;
  whatChanged: string;
  whyChanged: string;
  proposedByEmpId: string;
  proposedByName: string;
  createdAtIso: string;
}): ApprovalRecord {
  const currentVersion = normalizeRecipeVersion(params.recipe.version);
  const proposedVersion = bumpRecipeVersion(currentVersion, params.changeType);
  const before = extractRecipeSnapshot(params.recipe);
  const after = extractRecipeSnapshot(params.proposedFields);
  const diffLines = computeRecipeDiff(before, after);

  const payload: RecipeUpdatePayload = {
    recipe_id: params.recipe.id,
    recipe_name: after.name || before.name,
    current_version: currentVersion,
    proposed_version: proposedVersion,
    change_type: params.changeType,
    what_changed: params.whatChanged.trim(),
    why_changed: params.whyChanged.trim(),
    before,
    after,
    diff_lines: diffLines,
    hr_signoff: null,
    finance_signoff: null
  };

  return {
    id: `APR-REC-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
    action_type: 'RECIPE_UPDATE',
    target_info: `${payload.recipe_name} (${currentVersion} → ${proposedVersion}) — ${payload.what_changed.slice(0, 72)}`,
    payload: payload as unknown as Record<string, unknown>,
    requested_by: params.proposedByEmpId,
    requested_by_name: params.proposedByName,
    approved_by: [],
    status: 'Pending',
    created_at: params.createdAtIso
  };
}

/** Safely parses a RECIPE_UPDATE payload from an ApprovalRecord. */
export function parseRecipeUpdatePayload(raw: Record<string, unknown> | null | undefined): RecipeUpdatePayload | null {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.recipe_id !== 'string' || typeof raw.proposed_version !== 'string') return null;
  if (!raw.after || typeof raw.after !== 'object') return null;

  const parseSignoff = (val: unknown): RecipeDepartmentSignoff | null => {
    if (!val || typeof val !== 'object') return null;
    const obj = val as Record<string, unknown>;
    if (typeof obj.emp_id !== 'string' || typeof obj.name !== 'string') return null;
    return {
      emp_id: obj.emp_id,
      name: obj.name,
      role: typeof obj.role === 'string' ? obj.role : '',
      signed_at: typeof obj.signed_at === 'string' ? obj.signed_at : ''
    };
  };

  const beforeObj = (raw.before && typeof raw.before === 'object' ? raw.before : {}) as Partial<Recipe>;
  const afterObj = raw.after as Partial<Recipe>;

  return {
    recipe_id: raw.recipe_id,
    recipe_name: typeof raw.recipe_name === 'string' ? raw.recipe_name : String(afterObj.name ?? 'Recipe'),
    current_version: normalizeRecipeVersion(typeof raw.current_version === 'string' ? raw.current_version : 'v1.0'),
    proposed_version: normalizeRecipeVersion(raw.proposed_version),
    change_type: raw.change_type === 'major' ? 'major' : 'minor',
    what_changed: typeof raw.what_changed === 'string' ? raw.what_changed : '',
    why_changed: typeof raw.why_changed === 'string' ? raw.why_changed : '',
    before: extractRecipeSnapshot(beforeObj),
    after: extractRecipeSnapshot(afterObj),
    diff_lines: Array.isArray(raw.diff_lines)
      ? (raw.diff_lines as RecipeDiffItem[]).filter(
          (d) => d && typeof d.field === 'string' && typeof d.before === 'string' && typeof d.after === 'string'
        )
      : [],
    hr_signoff: parseSignoff(raw.hr_signoff),
    finance_signoff: parseSignoff(raw.finance_signoff)
  };
}

/**
 * Enforces strict cross-department HR + Finance co-sign rules for RECIPE_UPDATE:
 * - Requires 1 HR sign-off AND 1 Finance sign-off from 2 distinct accounts.
 * - Proposer cannot self-approve their own recipe edit.
 * - Two HR staff alone cannot bypass Finance, and two Finance staff alone cannot bypass HR.
 * - Admin / Owner may countersign whichever open slot remains (HR or Finance), never both.
 */
export function evaluateRecipeUpdateSignoff(params: {
  record: ApprovalRecord;
  payload: RecipeUpdatePayload;
  signerEmpId: string;
  signerRole: string;
  preferredSlot?: RecipeApprovalSlot;
}): SignoffEligibilityResult {
  const { record, payload, signerEmpId, signerRole, preferredSlot } = params;

  if (record.status !== 'Pending') {
    return { allowed: false, slot: null, reason: 'This recipe update is no longer pending.' };
  }
  if (record.requested_by.toUpperCase() === signerEmpId.toUpperCase()) {
    return {
      allowed: false,
      slot: null,
      reason: 'The proposer cannot approve their own recipe update. Independent HR and Finance sign-offs are required.'
    };
  }
  if (
    record.approved_by.some((id) => id.toUpperCase() === signerEmpId.toUpperCase()) ||
    payload.hr_signoff?.emp_id.toUpperCase() === signerEmpId.toUpperCase() ||
    payload.finance_signoff?.emp_id.toUpperCase() === signerEmpId.toUpperCase()
  ) {
    return {
      allowed: false,
      slot: null,
      reason: 'You have already signed this recipe update. A distinct approver from the other department must co-sign.'
    };
  }

  const hrOpen = !payload.hr_signoff;
  const finOpen = !payload.finance_signoff;

  if (!hrOpen && !finOpen) {
    return { allowed: false, slot: null, reason: 'Both HR and Finance have already approved this update.' };
  }

  if (signerRole === 'HR') {
    if (!hrOpen) {
      return {
        allowed: false,
        slot: null,
        reason: `HR already signed (${payload.hr_signoff?.name}). Waiting for Finance sign-off so Finance is aware of the recipe change.`
      };
    }
    return { allowed: true, slot: 'hr' };
  }

  if (signerRole === 'Finance' || signerRole === 'Head Finance') {
    if (!finOpen) {
      return {
        allowed: false,
        slot: null,
        reason: `Finance already signed (${payload.finance_signoff?.name}). Waiting for HR sign-off so HR is aware of the recipe change.`
      };
    }
    return { allowed: true, slot: 'finance' };
  }

  if (signerRole === 'Admin' || signerRole === 'Owner') {
    if (preferredSlot === 'hr' && hrOpen) return { allowed: true, slot: 'hr' };
    if (preferredSlot === 'finance' && finOpen) return { allowed: true, slot: 'finance' };
    if (hrOpen) return { allowed: true, slot: 'hr' };
    if (finOpen) return { allowed: true, slot: 'finance' };
  }

  return {
    allowed: false,
    slot: null,
    reason: 'Only HR, Finance, Head Finance, Admin, or Owner may approve recipe updates.'
  };
}

/** Records a department sign-off on a RECIPE_UPDATE payload and reports whether both HR & Finance are complete. */
export function applyRecipeUpdateSignoff(params: {
  payload: RecipeUpdatePayload;
  slot: RecipeApprovalSlot;
  empId: string;
  name: string;
  role: string;
  signedAtIso: string;
}): { nextPayload: RecipeUpdatePayload; isFullyApproved: boolean } {
  const signoff: RecipeDepartmentSignoff = {
    emp_id: params.empId,
    name: params.name,
    role: params.role,
    signed_at: params.signedAtIso
  };
  const nextPayload: RecipeUpdatePayload = {
    ...params.payload,
    hr_signoff: params.slot === 'hr' ? signoff : params.payload.hr_signoff,
    finance_signoff: params.slot === 'finance' ? signoff : params.payload.finance_signoff
  };
  const isFullyApproved = Boolean(
    nextPayload.hr_signoff &&
      nextPayload.finance_signoff &&
      nextPayload.hr_signoff.emp_id.toUpperCase() !== nextPayload.finance_signoff.emp_id.toUpperCase()
  );
  return { nextPayload, isFullyApproved };
}

/** Builds the live recipe patch + immutable version history entry once HR & Finance both approve. */
export function buildApprovedRecipePatch(params: {
  currentRecipe: Recipe | null;
  record: ApprovalRecord;
  payload: RecipeUpdatePayload;
  approvedAtIso: string;
}): {
  corePatch: Partial<Recipe>;
  versionedPatch: Partial<Recipe>;
  newEntry: RecipeVersionEntry;
} {
  const { currentRecipe, record, payload, approvedAtIso } = params;
  const existingHistory = Array.isArray(currentRecipe?.version_history)
    ? [...currentRecipe.version_history]
    : [];

  if (existingHistory.length === 0) {
    existingHistory.push({
      version: payload.current_version,
      previous_version: null,
      change_type: 'initial',
      what_changed: 'Baseline Calle Cafe recipe standard.',
      why_changed: 'Original published specification prior to tracked revision.',
      diff_summary: ['Original baseline formula'],
      proposed_by: 'SYSTEM',
      proposed_by_name: 'Calle Cafe Standards',
      hr_approved_by: null,
      finance_approved_by: null,
      approved_at: currentRecipe?.created_at ?? approvedAtIso
    });
  }

  const newEntry: RecipeVersionEntry = {
    version: payload.proposed_version,
    previous_version: payload.current_version,
    change_type: payload.change_type,
    what_changed: payload.what_changed,
    why_changed: payload.why_changed,
    diff_summary: payload.diff_lines.map((d) => d.field),
    proposed_by: record.requested_by,
    proposed_by_name: record.requested_by_name,
    hr_approved_by: payload.hr_signoff ? `${payload.hr_signoff.name} (${payload.hr_signoff.role})` : null,
    finance_approved_by: payload.finance_signoff
      ? `${payload.finance_signoff.name} (${payload.finance_signoff.role})`
      : null,
    approved_at: approvedAtIso
  };

  const nextHistory = [
    ...existingHistory.filter((entry) => entry.version !== newEntry.version),
    newEntry
  ];

  const corePatch: Partial<Recipe> = {
    name: payload.after.name,
    category: payload.after.category,
    ingredients: payload.after.ingredients,
    instructions: payload.after.instructions,
    photo_b64: payload.after.photo_b64
  };

  const versionedPatch: Partial<Recipe> = {
    ...corePatch,
    yield_note: payload.after.yield_note,
    prep_time: payload.after.prep_time,
    serving_note: payload.after.serving_note,
    version: payload.proposed_version,
    version_history: nextHistory
  };

  return { corePatch, versionedPatch, newEntry };
}

/**
 * Resolves the effective version & version history of a recipe, seamlessly merging approved
 * RECIPE_UPDATE records as a read-through fallback if a live Supabase DB hasn't added the new
 * `version` / `version_history` columns yet.
 */
export function resolveEffectiveRecipeVersioning(
  recipe: Recipe,
  approvals: ApprovalRecord[]
): { version: string; history: RecipeVersionEntry[]; latestEntry: RecipeVersionEntry | null } {
  const map = new Map<string, RecipeVersionEntry>();

  if (Array.isArray(recipe.version_history)) {
    for (const entry of recipe.version_history) {
      if (entry && typeof entry.version === 'string') {
        map.set(normalizeRecipeVersion(entry.version), {
          ...entry,
          version: normalizeRecipeVersion(entry.version)
        });
      }
    }
  }

  const approvedForRecipe = approvals
    .filter((a) => a.action_type === 'RECIPE_UPDATE' && a.status === 'Approved')
    .map((a) => ({ rec: a, payload: parseRecipeUpdatePayload(a.payload) }))
    .filter((item): item is { rec: ApprovalRecord; payload: RecipeUpdatePayload } =>
      Boolean(item.payload && item.payload.recipe_id === recipe.id)
    )
    .sort((a, b) => (a.rec.created_at ?? '').localeCompare(b.rec.created_at ?? ''));

  for (const { rec, payload } of approvedForRecipe) {
    const ver = normalizeRecipeVersion(payload.proposed_version);
    if (!map.has(ver)) {
      map.set(ver, {
        version: ver,
        previous_version: payload.current_version,
        change_type: payload.change_type,
        what_changed: payload.what_changed,
        why_changed: payload.why_changed,
        diff_summary: payload.diff_lines.map((d) => d.field),
        proposed_by: rec.requested_by,
        proposed_by_name: rec.requested_by_name,
        hr_approved_by: payload.hr_signoff ? `${payload.hr_signoff.name} (${payload.hr_signoff.role})` : null,
        finance_approved_by: payload.finance_signoff
          ? `${payload.finance_signoff.name} (${payload.finance_signoff.role})`
          : null,
        approved_at: payload.finance_signoff?.signed_at || payload.hr_signoff?.signed_at || rec.created_at || ''
      });
    }
  }

  if (map.size === 0) {
    const baseVersion = normalizeRecipeVersion(recipe.version);
    map.set(baseVersion, {
      version: baseVersion,
      previous_version: null,
      change_type: 'initial',
      what_changed: 'Initial Calle Cafe standard recipe published.',
      why_changed: 'Baseline branch production specification.',
      diff_summary: ['Baseline recipe formula'],
      proposed_by: 'SYSTEM',
      proposed_by_name: 'Calle Cafe Standards',
      hr_approved_by: null,
      finance_approved_by: null,
      approved_at: recipe.created_at ?? ''
    });
  }

  const parseSemver = (v: string): [number, number] => {
    const [maj, min] = normalizeRecipeVersion(v).slice(1).split('.').map(Number);
    return [maj || 1, min || 0];
  };

  const sorted = Array.from(map.values()).sort((a, b) => {
    const [aMaj, aMin] = parseSemver(a.version);
    const [bMaj, bMin] = parseSemver(b.version);
    return aMaj - bMaj || aMin - bMin;
  });

  const highestFromHistory = sorted[sorted.length - 1]?.version ?? 'v1.0';
  const storedVersion = recipe.version ? normalizeRecipeVersion(recipe.version) : null;
  let effectiveVersion = highestFromHistory;
  if (storedVersion) {
    const [sMaj, sMin] = parseSemver(storedVersion);
    const [hMaj, hMin] = parseSemver(highestFromHistory);
    if (sMaj > hMaj || (sMaj === hMaj && sMin > hMin)) {
      effectiveVersion = storedVersion;
    }
  }

  return {
    version: effectiveVersion,
    history: sorted,
    latestEntry: sorted[sorted.length - 1] ?? null
  };
}
