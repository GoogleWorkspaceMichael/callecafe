import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Camera,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coffee,
  Croissant,
  FileDown,
  GitBranch,
  History,
  List,
  PencilLine,
  Plus,
  Search,
  Sparkles,
  X
} from 'lucide-react';
import Swal from 'sweetalert2';
import { useAuth } from '../../context/AuthContext';
import { canProposeRecipeUpdate } from '../../config/constants';
import { repos } from '../../di/container';
import {
  buildInitialRecipeVersionEntry,
  buildRecipeUpdateApprovalRecord,
  bumpRecipeVersion,
  computeRecipeDiff,
  extractRecipeSnapshot,
  normalizeRecipeVersion,
  parseRecipeUpdatePayload,
  resolveEffectiveRecipeVersioning,
  type RecipeBumpKind
} from '../../domain/recipes/RecipeVersionEngine';
import type { ApprovalRecord, Recipe } from '../../types/database.types';
import { RecipePdfModal } from '../../components/RecipePdfModal';
import { TableAccessBanner, extractLoadErrorMessage } from '../../components/TableAccessBanner';
import { SkeletonBlock } from '../../components/Skeleton';

const DEFAULT_CHAPTERS = [
  'SIGNATURE ESPRESSO',
  'SLOW-STEEP RESERVE',
  'ARTISAN PASTRY',
  'SEASONAL & NON-COFFEE'
];

function parseLines(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[•\-*]|\d+[.)])\s*/, '').trim())
    .filter(Boolean);
}

/**
 * Scales leading numeric quantities inside an ingredient line (e.g. "18g Espresso" -> "36g Espresso").
 */
function scaleIngredientLine(line: string, multiplier: number): string {
  if (multiplier === 1) return line;
  return line.replace(/^(\d+(?:\.\d+)?)(\s*[a-zA-Z%]*)/, (_m, numStr: string, unitPart: string) => {
    const val = Number(numStr) * multiplier;
    const formatted = Number.isInteger(val) ? String(val) : String(Math.round(val * 10) / 10);
    return `${formatted}${unitPart}`;
  });
}

function formatChapterLabel(cat: string): string {
  return cat
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

async function compressRecipePhoto(file: File): Promise<string> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Please select a JPG, PNG, or WebP photo.');
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read photo file.'));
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
  return canvas.toDataURL('image/jpeg', 0.84);
}

const ArchivalRecipePlate: React.FC<{ recipe: Recipe; folioLabel: string }> = ({ recipe, folioLabel }) => {
  const isPastry = /pastry|bakery|croissant|cake|bread|cookie/i.test(`${recipe.category} ${recipe.name}`);
  return (
    <div className="relative h-full w-full overflow-hidden bg-gradient-to-br from-[#23130D] via-[#3A2216] to-[#56331F] text-[#F4ECDF] flex flex-col items-center justify-center p-6 select-none">
      {/* Subtle archival border frame */}
      <div className="pointer-events-none absolute inset-3 rounded-xl border border-[#DFC4A2]/25" />
      <div className="pointer-events-none absolute inset-4 rounded-lg border border-[#DFC4A2]/10" />

      {/* Botanical / Espresso line engraving */}
      <svg
        viewBox="0 0 240 96"
        className="w-40 h-16 text-[#DFC4A2]/80 mb-3"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
        aria-hidden="true"
      >
        <path d="M24 48 H84 M156 48 H216" strokeOpacity="0.4" />
        <circle cx="120" cy="48" r="28" strokeOpacity="0.35" strokeDasharray="3 4" />
        <circle cx="120" cy="48" r="21" strokeOpacity="0.65" />
      </svg>
      <div className="absolute flex items-center justify-center -mt-9">
        {isPastry ? (
          <Croissant className="h-7 w-7 text-[#DFC4A2]" strokeWidth={1.5} />
        ) : (
          <Coffee className="h-7 w-7 text-[#DFC4A2]" strokeWidth={1.5} />
        )}
      </div>

      <p className="text-[10px] font-semibold uppercase tracking-[0.28em] text-[#DFC4A2]/85">
        Calle Cafe House Archive · {folioLabel}
      </p>
      <p className="mt-1.5 font-editorial text-xl sm:text-2xl font-semibold text-center text-[#FCF8F1] leading-snug max-w-[85%]">
        {recipe.name}
      </p>
      <p className="mt-1 text-[11px] italic font-editorial text-[#DFC4A2]/75">
        Standardized Bar &amp; Commissary Formula
      </p>
    </div>
  );
};

export const RecipesView: React.FC = () => {
  const { user } = useAuth();
  const canPropose = canProposeRecipeUpdate(user?.role);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [approvals, setApprovals] = useState<ApprovalRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [activePdf, setActivePdf] = useState<Recipe | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [selectedChapter, setSelectedChapter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [pageIndex, setPageIndex] = useState(0);
  const [tocOpen, setTocOpen] = useState(false);
  const [batchScale, setBatchScale] = useState<1 | 2 | 4>(1);
  const [checkedIngredients, setCheckedIngredients] = useState<Record<string, boolean>>({});

  // Add New Recipe Form state (starts at v1.0)
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('SIGNATURE ESPRESSO');
  const [yieldNote, setYieldNote] = useState('16 oz Serving');
  const [prepTime, setPrepTime] = useState('3 mins');
  const [servingNote, setServingNote] = useState('');
  const [ingredients, setIngredients] = useState('');
  const [instructions, setInstructions] = useState('');
  const [newPhotoB64, setNewPhotoB64] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [loadErrors, setLoadErrors] = useState<string[]>([]);

  // Propose Recipe Update Modal state (routed to HR + Finance)
  const [proposeTarget, setProposeTarget] = useState<Recipe | null>(null);
  const [propName, setPropName] = useState('');
  const [propCategory, setPropCategory] = useState('');
  const [propYield, setPropYield] = useState('');
  const [propPrep, setPropPrep] = useState('');
  const [propServing, setPropServing] = useState('');
  const [propIngredients, setPropIngredients] = useState('');
  const [propInstructions, setPropInstructions] = useState('');
  const [propPhotoB64, setPropPhotoB64] = useState<string | null>(null);
  const [propBumpKind, setPropBumpKind] = useState<RecipeBumpKind>('minor');
  const [propWhatChanged, setPropWhatChanged] = useState('');
  const [propWhyChanged, setPropWhyChanged] = useState('');
  const [propSubmitting, setPropSubmitting] = useState(false);
  const [propError, setPropError] = useState<string | null>(null);

  const load = async () => {
    try {
      const [recRes, aprRes] = await Promise.allSettled([
        repos.recipes.list(),
        repos.approvals.list()
      ]);
      const errors: string[] = [];
      if (recRes.status === 'fulfilled') {
        setRecipes(recRes.value);
      } else {
        errors.push(extractLoadErrorMessage('recipes', recRes.reason));
      }
      if (aprRes.status === 'fulfilled') {
        setApprovals(aprRes.value.filter((a) => a.action_type === 'RECIPE_UPDATE'));
      }
      setLoadErrors(errors);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const chapters = useMemo(() => {
    const unique = new Set<string>();
    recipes.forEach((r) => {
      if (r.category?.trim()) unique.add(r.category.trim().toUpperCase());
    });
    return [...unique];
  }, [recipes]);

  const filteredRecipes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return recipes.filter((r) => {
      const matchesChapter =
        selectedChapter === 'ALL' || r.category.trim().toUpperCase() === selectedChapter;
      if (!matchesChapter) return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q) ||
        r.ingredients.toLowerCase().includes(q) ||
        r.instructions.toLowerCase().includes(q)
      );
    });
  }, [recipes, selectedChapter, searchQuery]);

  // Keep pageIndex safely in bounds when filters change
  useEffect(() => {
    setPageIndex(0);
    setCheckedIngredients({});
    setBatchScale(1);
  }, [selectedChapter, searchQuery]);

  const safeIndex = filteredRecipes.length > 0 ? Math.min(pageIndex, filteredRecipes.length - 1) : 0;
  const currentRecipe = filteredRecipes[safeIndex] ?? null;

  const versioningByRecipeId = useMemo(() => {
    const map = new Map<string, ReturnType<typeof resolveEffectiveRecipeVersioning>>();
    for (const r of recipes) {
      map.set(r.id, resolveEffectiveRecipeVersioning(r, approvals));
    }
    return map;
  }, [recipes, approvals]);

  const currentVersioning = currentRecipe
    ? versioningByRecipeId.get(currentRecipe.id) ?? resolveEffectiveRecipeVersioning(currentRecipe, approvals)
    : null;

  const pendingUpdateForCurrent = useMemo(() => {
    if (!currentRecipe) return null;
    for (const rec of approvals) {
      if (rec.status !== 'Pending') continue;
      const payload = parseRecipeUpdatePayload(rec.payload);
      if (payload && payload.recipe_id === currentRecipe.id) {
        return { record: rec, payload };
      }
    }
    return null;
  }, [currentRecipe, approvals]);

  // Keyboard arrow navigation for turning pages
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || adding || activePdf || proposeTarget || historyOpen) {
        return;
      }
      if (e.key === 'ArrowRight' && safeIndex < filteredRecipes.length - 1) {
        setPageIndex((i) => Math.min(filteredRecipes.length - 1, i + 1));
        setCheckedIngredients({});
      } else if (e.key === 'ArrowLeft' && safeIndex > 0) {
        setPageIndex((i) => Math.max(0, i - 1));
        setCheckedIngredients({});
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [safeIndex, filteredRecipes.length, adding, activePdf, proposeTarget, historyOpen]);

  const goPrev = () => {
    if (safeIndex <= 0) return;
    setPageIndex(safeIndex - 1);
    setCheckedIngredients({});
    setBatchScale(1);
  };

  const goNext = () => {
    if (safeIndex >= filteredRecipes.length - 1) return;
    setPageIndex(safeIndex + 1);
    setCheckedIngredients({});
    setBatchScale(1);
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !ingredients.trim() || !instructions.trim() || !user) return;
    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const initialEntry = buildInitialRecipeVersionEntry({
        createdByEmpId: user.emp_id,
        createdByName: user.displayName,
        createdAt: nowIso
      });
      const created: Recipe = {
        id: `REC-${Date.now()}`,
        name: name.trim(),
        category: category.trim().toUpperCase() || 'SIGNATURE ESPRESSO',
        ingredients: ingredients.trim(),
        instructions: instructions.trim(),
        photo_b64: newPhotoB64,
        yield_note: yieldNote.trim() || null,
        prep_time: prepTime.trim() || null,
        serving_note: servingNote.trim() || null,
        version: 'v1.0',
        version_history: [initialEntry],
        created_at: nowIso
      };
      const res = await repos.recipes.insert(created);
      if (!res.success) {
        // Fallback for older live schemas without version/yield columns
        await repos.recipes.insert({
          id: created.id,
          name: created.name,
          category: created.category,
          ingredients: created.ingredients,
          instructions: created.instructions,
          photo_b64: created.photo_b64,
          created_at: nowIso
        });
      }
      setAdding(false);
      setName('');
      setIngredients('');
      setInstructions('');
      setServingNote('');
      setNewPhotoB64(null);
      setSelectedChapter('ALL');
      setSearchQuery('');
      await load();
      setPageIndex(recipes.length);
    } finally {
      setSaving(false);
    }
  };

  const openProposeModal = (recipe: Recipe) => {
    setProposeTarget(recipe);
    setPropName(recipe.name);
    setPropCategory(recipe.category);
    setPropYield(recipe.yield_note ?? '');
    setPropPrep(recipe.prep_time ?? '');
    setPropServing(recipe.serving_note ?? '');
    setPropIngredients(recipe.ingredients);
    setPropInstructions(recipe.instructions);
    setPropPhotoB64(recipe.photo_b64 ?? null);
    setPropBumpKind('minor');
    setPropWhatChanged('');
    setPropWhyChanged('');
    setPropError(null);
  };

  const liveProposedDiff = useMemo(() => {
    if (!proposeTarget) return [];
    const before = extractRecipeSnapshot(proposeTarget);
    const after = extractRecipeSnapshot({
      name: propName,
      category: propCategory,
      ingredients: propIngredients,
      instructions: propInstructions,
      yield_note: propYield || null,
      prep_time: propPrep || null,
      serving_note: propServing || null,
      photo_b64: propPhotoB64
    });
    return computeRecipeDiff(before, after);
  }, [
    proposeTarget,
    propName,
    propCategory,
    propIngredients,
    propInstructions,
    propYield,
    propPrep,
    propServing,
    propPhotoB64
  ]);

  const handleProposePhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      setPropPhotoB64(await compressRecipePhoto(file));
    } catch (err) {
      setPropError(err instanceof Error ? err.message : 'Unable to attach photo.');
    }
  };

  const submitProposedUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!proposeTarget || !user) return;
    setPropError(null);
    if (liveProposedDiff.length === 0) {
      setPropError('Make at least one change to the recipe before submitting an update proposal.');
      return;
    }
    if (!propWhatChanged.trim()) {
      setPropError('Describe what changed (e.g., "Reduced sugar from 35g to 30g").');
      return;
    }
    if (!propWhyChanged.trim()) {
      setPropError('Explain why this recipe is changing so HR and Finance have full context.');
      return;
    }

    setPropSubmitting(true);
    try {
      const effectiveCurrentVersion =
        versioningByRecipeId.get(proposeTarget.id)?.version ?? normalizeRecipeVersion(proposeTarget.version);
      const approvalRecord = buildRecipeUpdateApprovalRecord({
        recipe: { ...proposeTarget, version: effectiveCurrentVersion },
        proposedFields: extractRecipeSnapshot({
          name: propName,
          category: propCategory,
          ingredients: propIngredients,
          instructions: propInstructions,
          yield_note: propYield || null,
          prep_time: propPrep || null,
          serving_note: propServing || null,
          photo_b64: propPhotoB64
        }),
        changeType: propBumpKind,
        whatChanged: propWhatChanged,
        whyChanged: propWhyChanged,
        proposedByEmpId: user.emp_id,
        proposedByName: user.displayName,
        createdAtIso: new Date().toISOString()
      });

      const res = await repos.approvals.insert(approvalRecord);
      if (!res.success) {
        setPropError(res.error ?? 'Could not queue recipe update approval.');
        return;
      }

      const nextVer = bumpRecipeVersion(effectiveCurrentVersion, propBumpKind);
      setProposeTarget(null);
      await load();
      await Swal.fire({
        icon: 'success',
        title: `Update ${nextVer} Sent to HR & Finance`,
        text: `${propName.trim()} (${effectiveCurrentVersion} → ${nextVer}) is now queued in both HR and Finance Approvals. The live recipe will update automatically once both departments co-sign.`,
        confirmButtonColor: '#1C0F0A'
      });
    } finally {
      setPropSubmitting(false);
    }
  };

  const handleNewRecipePhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      setNewPhotoB64(await compressRecipePhoto(file));
    } catch {
      // Ignore invalid photo silently
    }
  };

  const ingredientLines = currentRecipe ? parseLines(currentRecipe.ingredients) : [];
  const instructionSteps = currentRecipe ? parseLines(currentRecipe.instructions) : [];
  const folioStr = `No. ${String(safeIndex + 1).padStart(2, '0')}`;

  if (loading) {
    return (
      <div className="space-y-5" role="status" aria-live="polite" aria-busy="true">
        <span className="sr-only">Loading Calle Cafe Recipe Book…</span>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-2">
            <SkeletonBlock className="h-10 w-28 rounded-xl" />
            <SkeletonBlock className="h-10 w-36 rounded-xl" />
            <SkeletonBlock className="h-10 w-32 rounded-xl" />
          </div>
          <SkeletonBlock className="h-11 w-32 rounded-2xl" />
        </div>
        <div className="rounded-[28px] bg-espresso/90 p-3.5">
          <div className="grid lg:grid-cols-2 rounded-[20px] overflow-hidden bg-[#FAF6EE]">
            <div className="p-8 space-y-5 border-b lg:border-b-0 lg:border-r border-stone-200/80">
              <SkeletonBlock className="h-4 w-40 rounded-lg" />
              <SkeletonBlock className="h-52 w-full rounded-2xl" />
              <div className="space-y-2.5">
                <SkeletonBlock className="h-4 w-32 rounded-lg" />
                <SkeletonBlock className="h-4 w-full rounded-lg" />
                <SkeletonBlock className="h-4 w-5/6 rounded-lg" />
                <SkeletonBlock className="h-4 w-3/4 rounded-lg" />
              </div>
            </div>
            <div className="p-8 space-y-5">
              <SkeletonBlock className="h-9 w-2/3 rounded-xl" />
              <SkeletonBlock className="h-4 w-1/2 rounded-lg" />
              <div className="space-y-3 pt-2">
                <SkeletonBlock className="h-14 w-full rounded-xl" />
                <SkeletonBlock className="h-14 w-full rounded-xl" />
                <SkeletonBlock className="h-14 w-5/6 rounded-xl" />
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <TableAccessBanner errors={loadErrors} onRetry={load} />

      {/* Chapter Bookmark Tabs + Utility Bar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div
          role="tablist"
          aria-label="Recipe Book Chapters"
          className="flex items-center gap-1.5 overflow-x-auto pb-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={selectedChapter === 'ALL'}
            onClick={() => setSelectedChapter('ALL')}
            className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              selectedChapter === 'ALL'
                ? 'bg-espresso text-latte shadow-sm'
                : 'bg-white border border-stone-200/80 text-roast hover:border-caramel/60'
            }`}
          >
            All Chapters ({recipes.length})
          </button>
          {chapters.map((ch) => {
            const count = recipes.filter((r) => r.category.trim().toUpperCase() === ch).length;
            const isActive = selectedChapter === ch;
            return (
              <button
                key={ch}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setSelectedChapter(ch)}
                className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-espresso text-latte shadow-sm'
                    : 'bg-white border border-stone-200/80 text-roast hover:border-caramel/60'
                }`}
              >
                {formatChapterLabel(ch)} ({count})
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="relative flex-1 sm:flex-initial">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-roast/45" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Find recipe or ingredient…"
              aria-label="Search recipes"
              className="input-field pl-9 py-2 min-h-[40px] sm:w-56 text-xs"
            />
          </div>
          <button
            type="button"
            onClick={() => setTocOpen((v) => !v)}
            className="btn-ghost min-h-[40px] px-3.5 py-2 text-xs whitespace-nowrap shrink-0"
          >
            <List className="h-4 w-4 text-caramel" />
            Contents ({filteredRecipes.length})
          </button>
          {canPropose && (
            <button
              type="button"
              onClick={() => setAdding((v) => !v)}
              className="btn-caramel min-h-[40px] px-4 py-2 text-xs whitespace-nowrap shrink-0"
            >
              {adding ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
              {adding ? 'Close Form' : 'Add Recipe (v1.0)'}
            </button>
          )}
        </div>
      </div>

      {/* Interactive Table of Contents Drawer */}
      {tocOpen && (
        <section className="rounded-2xl border border-stone-200/90 bg-[#FBF8F2] p-5 shadow-sm">
          <div className="flex items-center justify-between border-b border-stone-200/90 pb-3 mb-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-caramel">
                Table of Contents
              </p>
              <h2 className="font-editorial text-xl font-bold text-espresso">
                Calle Cafe Standard Recipe Index
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setTocOpen(false)}
              aria-label="Close table of contents"
              className="h-9 w-9 rounded-xl border border-stone-200 bg-white flex items-center justify-center text-roast hover:border-caramel"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {filteredRecipes.length === 0 ? (
            <p className="text-sm text-roast/65 py-4 text-center">No matching recipes in this chapter.</p>
          ) : (
            <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
              {filteredRecipes.map((rec, idx) => {
                const active = idx === safeIndex;
                return (
                  <button
                    key={rec.id}
                    type="button"
                    onClick={() => {
                      setPageIndex(idx);
                      setCheckedIngredients({});
                      setBatchScale(1);
                      setTocOpen(false);
                    }}
                    className={`flex items-baseline justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left transition-colors ${
                      active
                        ? 'bg-espresso text-latte'
                        : 'hover:bg-latte/70 text-espresso'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="font-editorial font-semibold text-sm truncate">
                        {rec.name}{' '}
                        <span className={`font-mono text-[11px] font-bold ${active ? 'text-caramel' : 'text-roast/55'}`}>
                          {versioningByRecipeId.get(rec.id)?.version ?? 'v1.0'}
                        </span>
                      </p>
                      <p className={`text-[11px] truncate ${active ? 'text-latte/70' : 'text-roast/60'}`}>
                        {formatChapterLabel(rec.category)}
                      </p>
                    </div>
                    <span className={`text-xs font-mono tabular-nums shrink-0 ${active ? 'text-caramel' : 'text-roast/50'}`}>
                      p.{String(idx + 1).padStart(2, '0')}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Add New Recipe Form */}
      {adding && (
        <form onSubmit={create} className="coffee-card p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-stone-200/80 pb-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-caramel">
                New Folio Entry
              </p>
              <h2 className="font-editorial text-xl font-bold text-espresso">
                Add to Calle Cafe Recipe Book
              </h2>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-roast/75 mb-1">Recipe Title</label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Almond Butter Croissant or Dirty Horchata"
                className="input-field"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-roast/75 mb-1">Chapter / Category</label>
              <input
                list="recipe-chapters-list"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="SIGNATURE ESPRESSO"
                className="input-field"
                required
              />
              <datalist id="recipe-chapters-list">
                {DEFAULT_CHAPTERS.map((ch) => (
                  <option key={ch} value={ch} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="block text-xs font-semibold text-roast/75 mb-1">Yield &amp; Prep Time</label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={yieldNote}
                  onChange={(e) => setYieldNote(e.target.value)}
                  placeholder="16 oz"
                  className="input-field px-3"
                />
                <input
                  value={prepTime}
                  onChange={(e) => setPrepTime(e.target.value)}
                  placeholder="3 mins"
                  className="input-field px-3"
                />
              </div>
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-roast/75 mb-1">
                Ingredients Ledger (one ingredient per line)
              </label>
              <textarea
                value={ingredients}
                onChange={(e) => setIngredients(e.target.value)}
                rows={5}
                placeholder={'18g Don Gabriel Espresso Blend\n30g Sweetened Condensed Milk\n140ml Whole Barista Milk'}
                className="input-field py-3"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-roast/75 mb-1">
                Barista / Bake Method (one step per line)
              </label>
              <textarea
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                rows={5}
                placeholder={'Pull 38g double espresso over 27-29 seconds.\nSwirl with condensed milk until glossy.\nPour gently over clear cube ice.'}
                className="input-field py-3"
                required
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4 items-end">
            <div>
              <label className="block text-xs font-semibold text-roast/75 mb-1">
                Barista Serving &amp; Quality Note (optional)
              </label>
              <input
                value={servingNote}
                onChange={(e) => setServingNote(e.target.value)}
                placeholder="Serve immediately with chilled glass and tasting card."
                className="input-field"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="btn-ghost cursor-pointer text-xs min-h-[44px]">
                <Camera className="h-4 w-4 text-caramel" />
                {newPhotoB64 ? 'Photo Ready (Change)' : 'Attach Recipe Photo'}
                <input type="file" accept="image/*" onChange={handleNewRecipePhoto} className="sr-only" />
              </label>
              <button type="submit" disabled={saving} className="btn-primary">
                <BookOpen className="h-4 w-4" />
                {saving ? 'Binding Page…' : 'Save to Recipe Book'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Main Stage: Open Two-Page Hardcover Recipe Book Spread */}
      {!currentRecipe ? (
        <div className="coffee-card p-10 text-center space-y-3">
          <BookOpen className="h-10 w-10 text-caramel/70 mx-auto" strokeWidth={1.5} />
          <h3 className="font-editorial text-2xl font-bold text-espresso">No recipes match this view</h3>
          <p className="text-sm text-roast/65 max-w-md mx-auto">
            Try switching to All Chapters, clearing your search, or adding a new beverage or pastry standard to the book.
          </p>
          <div className="flex justify-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setSelectedChapter('ALL');
                setSearchQuery('');
              }}
              className="btn-ghost text-xs"
            >
              Show All Chapters
            </button>
            {canPropose && (
              <button type="button" onClick={() => setAdding(true)} className="btn-caramel text-xs">
                <Plus className="h-4 w-4" /> Add Recipe
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Mobile Quick Page Bar */}
          <div className="flex lg:hidden items-center justify-between rounded-2xl bg-white border border-stone-200/80 px-4 py-2.5">
            <button
              type="button"
              onClick={goPrev}
              disabled={safeIndex === 0}
              className="inline-flex items-center gap-1 min-h-[38px] px-2.5 rounded-xl text-xs font-semibold text-espresso hover:bg-latte/70 disabled:opacity-35"
            >
              <ChevronLeft className="h-4 w-4" /> Prev
            </button>
            <span className="text-xs font-medium text-roast/75 tabular-nums">
              Page {safeIndex + 1} of {filteredRecipes.length}
            </span>
            <button
              type="button"
              onClick={goNext}
              disabled={safeIndex >= filteredRecipes.length - 1}
              className="inline-flex items-center gap-1 min-h-[38px] px-2.5 rounded-xl text-xs font-semibold text-espresso hover:bg-latte/70 disabled:opacity-35"
            >
              Next <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          {/* Hardcover Leather Outer Frame */}
          <div className="relative rounded-[28px] bg-[#21120C] p-2 sm:p-3.5 shadow-[0_20px_54px_rgba(28,15,10,0.2)] border border-[#3E271C]">
            {/* Subtle top ribbon bookmark */}
            <div
              aria-hidden="true"
              className="hidden lg:block pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 w-5 h-9 bg-caramel rounded-b-sm shadow-md z-10"
              style={{ clipPath: 'polygon(0 0, 100% 0, 100% 100%, 50% 78%, 0 100%)' }}
            />

            {/* Two-Page Parchment Spread */}
            <div className="relative grid lg:grid-cols-2 rounded-[20px] overflow-hidden border border-[#DCCFBC] bg-[#FAF6EE]">
              {/* Screen-Viewing Watermark: Always UNOFFICIAL COPY while viewing in browser */}
              <div
                aria-hidden="true"
                className="pointer-events-none select-none absolute inset-0 z-20 flex items-center justify-center overflow-hidden"
              >
                <span className="-rotate-24 text-center font-heading text-4xl sm:text-6xl lg:text-7xl font-black tracking-[0.22em] text-[#3D2516]/[0.065] whitespace-nowrap">
                  UNOFFICIAL COPY
                </span>
              </div>

              {/* LEFT PAGE: Archival Plate & Ingredients Ledger */}
              <div className="recipe-book-page lg:recipe-spine-left p-6 sm:p-8 lg:p-10 flex flex-col justify-between gap-6 border-b lg:border-b-0 lg:border-r border-[#E2D6C5]">
                <div className="space-y-6">
                  {/* Running Folio Header */}
                  <div className="flex items-center justify-between border-b border-[#E2D6C5] pb-3 text-[11px] uppercase tracking-[0.22em] text-roast/60">
                    <span className="truncate">{currentRecipe.category}</span>
                    <span className="font-mono tabular-nums shrink-0">
                      Page {String(safeIndex + 1).padStart(2, '0')} / {String(filteredRecipes.length).padStart(2, '0')}
                    </span>
                  </div>

                  {/* Framed Visual Plate + Caption */}
                  <figure className="space-y-2">
                    <div className="aspect-[16/10] w-full overflow-hidden rounded-2xl border border-[#D8CBB8] shadow-sm bg-[#23130D]">
                      {currentRecipe.photo_b64 ? (
                        <img
                          src={currentRecipe.photo_b64}
                          alt={currentRecipe.name}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <ArchivalRecipePlate recipe={currentRecipe} folioLabel={folioStr} />
                      )}
                    </div>
                    <figcaption className="flex flex-wrap items-center justify-between gap-2 text-xs text-roast/65">
                      <span className="font-editorial italic">
                        Fig. {String(safeIndex + 1).padStart(2, '0')} — {currentRecipe.name}{' '}
                        <span className="font-mono not-italic font-semibold text-caramel">
                          {currentVersioning?.version ?? 'v1.0'}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setHistoryOpen(true)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-caramel hover:underline"
                      >
                        <History className="h-3.5 w-3.5" />
                        Version Log ({currentVersioning?.history.length ?? 1})
                      </button>
                    </figcaption>
                  </figure>

                  {/* Clean Editorial Metadata Strip (zero pills) */}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-y border-[#E2D6C5] py-2.5 text-xs text-roast/75">
                    <span className="font-semibold text-espresso">
                      Yield: {currentRecipe.yield_note || '1 Standard Serving'}
                    </span>
                    <span aria-hidden="true" className="text-roast/35">·</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5 text-caramel" />
                      {currentRecipe.prep_time || '3–4 mins'}
                    </span>
                    <span aria-hidden="true" className="text-roast/35">·</span>
                    <span className="text-roast/60">Calle Cafe Confidential Standard</span>
                  </div>

                  {/* Ingredients Ledger with Batch Multiplier & Barista Check-off */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs font-bold uppercase tracking-[0.2em] text-espresso">
                        Ingredients Ledger
                      </h3>
                      <div className="inline-flex items-center gap-1 rounded-lg bg-[#EFE7DA] p-0.5">
                        {([1, 2, 4] as const).map((mult) => (
                          <button
                            key={mult}
                            type="button"
                            onClick={() => setBatchScale(mult)}
                            className={`px-2 py-1 rounded-md text-[11px] font-bold tabular-nums transition-colors ${
                              batchScale === mult
                                ? 'bg-espresso text-latte'
                                : 'text-roast/70 hover:text-espresso'
                            }`}
                          >
                            {mult}×
                          </button>
                        ))}
                      </div>
                    </div>

                    <ul className="divide-y divide-[#E7DDCE] border-y border-[#E7DDCE]">
                      {ingredientLines.map((line, i) => {
                        const key = `${currentRecipe.id}-${i}`;
                        const checked = Boolean(checkedIngredients[key]);
                        return (
                          <li key={key}>
                            <button
                              type="button"
                              onClick={() =>
                                setCheckedIngredients((prev) => ({ ...prev, [key]: !prev[key] }))
                              }
                              className="w-full py-2.5 flex items-start gap-3 text-left group"
                            >
                              <span
                                className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                                  checked
                                    ? 'bg-emerald-700 border-emerald-700 text-white'
                                    : 'border-stone-400/70 bg-white group-hover:border-caramel'
                                }`}
                              >
                                {checked && <Check className="h-3 w-3" strokeWidth={2.5} />}
                              </span>
                              <span
                                className={`text-sm leading-snug tabular-nums transition-colors ${
                                  checked ? 'line-through text-roast/40' : 'text-espresso'
                                }`}
                              >
                                {scaleIngredientLine(line, batchScale)}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </div>

                {/* Left Page Folio Footer */}
                <div className="flex items-center justify-between pt-2 text-[11px] text-roast/50 font-editorial italic">
                  <span>Calle Cafe Beverage &amp; Commissary Manual</span>
                  <span className="font-mono not-italic tabular-nums">{folioStr}</span>
                </div>
              </div>

              {/* RIGHT PAGE: Editorial Title, Numbered Barista Method & Actions */}
              <div className="recipe-book-page lg:recipe-spine-right p-6 sm:p-8 lg:p-10 flex flex-col justify-between gap-6">
                <div className="space-y-6">
                  {/* Editorial Title Header with Active Version Tag & Actions */}
                  <div className="border-b border-[#E2D6C5] pb-5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[11px] font-bold uppercase tracking-[0.24em] text-caramel">
                        {formatChapterLabel(currentRecipe.category)} · {folioStr}
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setHistoryOpen(true)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#D8CBB8] bg-white px-2.5 py-1 text-[11px] font-mono font-bold text-espresso hover:border-caramel transition-colors"
                        >
                          <GitBranch className="h-3 w-3 text-caramel" />
                          {currentVersioning?.version ?? 'v1.0'}
                        </button>
                        {canPropose && (
                          <button
                            type="button"
                            onClick={() => openProposeModal(currentRecipe)}
                            disabled={Boolean(pendingUpdateForCurrent)}
                            title={
                              pendingUpdateForCurrent
                                ? 'An update for this recipe is already awaiting HR & Finance approval'
                                : 'Propose a versioned recipe update for HR & Finance review'
                            }
                            className="inline-flex items-center gap-1 rounded-lg bg-espresso text-latte px-2.5 py-1 text-[11px] font-semibold hover:bg-roast transition-colors disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
                          >
                            <PencilLine className="h-3 w-3 text-caramel" />
                            Propose Update
                          </button>
                        )}
                      </div>
                    </div>

                    <h2 className="font-editorial text-3xl sm:text-4xl font-bold text-espresso leading-tight [text-wrap:balance]">
                      {currentRecipe.name}
                    </h2>

                    {currentVersioning?.latestEntry && (
                      <p className="text-xs text-roast/75 leading-relaxed">
                        <strong className="font-mono text-espresso">{currentVersioning.version}</strong>:{' '}
                        {currentVersioning.latestEntry.what_changed}
                        {currentVersioning.latestEntry.why_changed ? (
                          <span className="text-roast/60"> — {currentVersioning.latestEntry.why_changed}</span>
                        ) : null}
                      </p>
                    )}

                    {/* Pending HR & Finance Update Banner */}
                    {pendingUpdateForCurrent && (
                      <div className="rounded-xl border border-amber-300 bg-amber-50/90 px-3.5 py-2.5 text-xs text-amber-950 space-y-1">
                        <p className="font-bold flex items-center gap-1.5 text-amber-900">
                          <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                          Pending HR &amp; Finance Approval: {pendingUpdateForCurrent.payload.current_version} →{' '}
                          <span className="font-mono">{pendingUpdateForCurrent.payload.proposed_version}</span>
                        </p>
                        <p className="text-[11px] text-amber-900/90">
                          <strong>Changes:</strong> {pendingUpdateForCurrent.payload.what_changed}
                        </p>
                        <p className="text-[11px] text-amber-900/75">
                          HR: {pendingUpdateForCurrent.payload.hr_signoff ? `Approved (${pendingUpdateForCurrent.payload.hr_signoff.name})` : 'Pending'} ·{' '}
                          Finance: {pendingUpdateForCurrent.payload.finance_signoff ? `Approved (${pendingUpdateForCurrent.payload.finance_signoff.name})` : 'Pending'}
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Numbered Barista Preparation Method */}
                  <div className="space-y-3">
                    <h3 className="text-xs font-bold uppercase tracking-[0.2em] text-espresso">
                      Preparation Method
                    </h3>
                    <ol className="space-y-4">
                      {instructionSteps.map((step, i) => (
                        <li key={`${currentRecipe.id}-step-${i}`} className="flex items-start gap-4">
                          <span className="font-editorial text-lg font-bold text-caramel tabular-nums leading-6 shrink-0 w-7">
                            {String(i + 1).padStart(2, '0')}.
                          </span>
                          <p className="text-[15px] leading-relaxed text-espresso/90 max-w-prose">
                            {step}
                          </p>
                        </li>
                      ))}
                    </ol>
                  </div>

                  {/* Serving & Presentation Editorial Note */}
                  <div className="border-y border-[#DFD2BE] py-4 space-y-1">
                    <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-roast/60 flex items-center gap-1.5">
                      <Sparkles className="h-3.5 w-3.5 text-caramel" />
                      Barista Presentation Standard
                    </p>
                    <p className="font-editorial italic text-[15px] text-roast/85 leading-relaxed">
                      {currentRecipe.serving_note ||
                        'Inspect vessel cleanliness, verify temperature or crema layering, and present immediately to guest.'}
                    </p>
                  </div>
                </div>

                {/* Right Page Footer Controls: Turn Pages, Version Log & Password-Verified Official PDF */}
                <div className="border-t border-[#E2D6C5] pt-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={goPrev}
                      disabled={safeIndex === 0}
                      className="btn-ghost min-h-[40px] px-3.5 py-2 text-xs whitespace-nowrap shrink-0"
                    >
                      <ChevronLeft className="h-4 w-4" /> Previous
                    </button>
                    <button
                      type="button"
                      onClick={goNext}
                      disabled={safeIndex >= filteredRecipes.length - 1}
                      className="btn-ghost min-h-[40px] px-3.5 py-2 text-xs whitespace-nowrap shrink-0"
                    >
                      Next <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setActivePdf(currentRecipe)}
                    className="btn-primary min-h-[40px] px-4 py-2 text-xs whitespace-nowrap shrink-0"
                  >
                    <FileDown className="h-4 w-4" /> Official Copy PDF
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Bottom Quick Page Index Strip */}
          {filteredRecipes.length > 1 && (
            <div className="flex items-center justify-center gap-1.5 flex-wrap pt-1">
              {filteredRecipes.map((rec, idx) => {
                const isActive = idx === safeIndex;
                const ver = versioningByRecipeId.get(rec.id)?.version ?? 'v1.0';
                return (
                  <button
                    key={rec.id}
                    type="button"
                    onClick={() => {
                      setPageIndex(idx);
                      setCheckedIngredients({});
                      setBatchScale(1);
                    }}
                    className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      isActive
                        ? 'bg-espresso text-latte'
                        : 'bg-white border border-stone-200/80 text-roast/75 hover:border-caramel/60'
                    }`}
                  >
                    <span className="font-mono text-[10px] mr-1.5 opacity-70 tabular-nums">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    {rec.name}{' '}
                    <span className={`font-mono text-[10px] ml-1 ${isActive ? 'text-caramel' : 'text-roast/50'}`}>
                      {ver}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Propose Recipe Update Modal (Manager / Admin -> Dual HR + Finance Approval) */}
      {proposeTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-espresso/80 p-3 sm:p-4 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          aria-label="Propose versioned recipe update"
          onClick={(e) => {
            if (e.target === e.currentTarget && !propSubmitting) setProposeTarget(null);
          }}
        >
          <div className="w-full max-w-2xl max-h-[92dvh] overflow-y-auto rounded-3xl border border-stone-200 bg-white p-5 sm:p-6 shadow-2xl space-y-5">
            <div className="flex items-start justify-between gap-3 border-b border-stone-200 pb-3.5">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-caramel">
                  Versioned Recipe Proposal · HR &amp; Finance Approval Required
                </p>
                <h3 className="mt-0.5 font-heading text-xl font-extrabold text-espresso">
                  Propose Update — {proposeTarget.name}
                </h3>
                <p className="text-xs text-roast/70 mt-0.5">
                  Current live version:{' '}
                  <strong className="font-mono text-espresso">
                    {versioningByRecipeId.get(proposeTarget.id)?.version ?? 'v1.0'}
                  </strong>
                  . Live bar/kitchen recipes remain unchanged until both HR and Finance sign off.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setProposeTarget(null)}
                disabled={propSubmitting}
                aria-label="Close update proposal"
                className="h-9 w-9 shrink-0 rounded-xl border border-stone-200 flex items-center justify-center text-roast hover:bg-latte"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={submitProposedUpdate} className="space-y-4">
              {/* Version Bump Selector */}
              <div className="rounded-2xl border border-stone-200 bg-latte/35 p-3.5 space-y-2">
                <p className="text-xs font-bold text-espresso">Select Version Bump</p>
                <div className="grid sm:grid-cols-2 gap-2.5">
                  {(['minor', 'major'] as const).map((kind) => {
                    const currentVer = versioningByRecipeId.get(proposeTarget.id)?.version ?? 'v1.0';
                    const nextVer = bumpRecipeVersion(currentVer, kind);
                    const selected = propBumpKind === kind;
                    return (
                      <button
                        key={kind}
                        type="button"
                        onClick={() => setPropBumpKind(kind)}
                        className={`rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                          selected
                            ? 'border-caramel bg-espresso text-latte shadow-sm'
                            : 'border-stone-200 bg-white text-espresso hover:border-caramel/60'
                        }`}
                      >
                        <p className="text-xs font-bold flex items-center justify-between">
                          <span>{kind === 'minor' ? 'Minor Update (Default)' : 'Major Reformulation'}</span>
                          <span className={`font-mono ${selected ? 'text-caramel' : 'text-caramel'}`}>
                            {currentVer} → {nextVer}
                          </span>
                        </p>
                        <p className={`mt-0.5 text-[11px] ${selected ? 'text-latte/75' : 'text-roast/65'}`}>
                          {kind === 'minor'
                            ? 'Gram tweaks, syrup/sugar adjustments, or step clarifications.'
                            : 'Complete formula overhaul or major ingredient swap.'}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Required Change Documentation */}
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-espresso mb-1">
                    What Changed? <span className="text-red-600">*</span>
                  </label>
                  <input
                    value={propWhatChanged}
                    onChange={(e) => setPropWhatChanged(e.target.value)}
                    placeholder="e.g., Reduced sugar / condensed milk from 30g to 25g"
                    className="input-field text-xs"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-espresso mb-1">
                    Why Did It Change? <span className="text-red-600">*</span>
                  </label>
                  <input
                    value={propWhyChanged}
                    onChange={(e) => setPropWhyChanged(e.target.value)}
                    placeholder="e.g., Less sweet per guest feedback & aligns syrup cost"
                    className="input-field text-xs"
                    required
                  />
                </div>
              </div>

              {/* Editable Recipe Fields */}
              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-roast/75 mb-1">Recipe Title</label>
                  <input value={propName} onChange={(e) => setPropName(e.target.value)} className="input-field text-sm" required />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-roast/75 mb-1">Category</label>
                  <input value={propCategory} onChange={(e) => setPropCategory(e.target.value)} className="input-field text-xs" required />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-roast/75 mb-1">Yield / Prep</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <input value={propYield} onChange={(e) => setPropYield(e.target.value)} placeholder="16 oz" className="input-field px-2.5 text-xs" />
                    <input value={propPrep} onChange={(e) => setPropPrep(e.target.value)} placeholder="3 mins" className="input-field px-2.5 text-xs" />
                  </div>
                </div>
              </div>

              <div className="grid md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-roast/75 mb-1">Ingredients (one per line)</label>
                  <textarea
                    value={propIngredients}
                    onChange={(e) => setPropIngredients(e.target.value)}
                    rows={5}
                    className="input-field py-2.5 text-xs"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-roast/75 mb-1">Preparation Steps (one per line)</label>
                  <textarea
                    value={propInstructions}
                    onChange={(e) => setPropInstructions(e.target.value)}
                    rows={5}
                    className="input-field py-2.5 text-xs"
                    required
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3 items-end">
                <div>
                  <label className="block text-xs font-semibold text-roast/75 mb-1">Presentation Note</label>
                  <input value={propServing} onChange={(e) => setPropServing(e.target.value)} className="input-field text-xs" />
                </div>
                <label className="btn-ghost cursor-pointer text-xs min-h-[42px] justify-center">
                  <Camera className="h-4 w-4 text-caramel" />
                  {propPhotoB64 ? 'Change Recipe Photo' : 'Attach Recipe Photo'}
                  <input type="file" accept="image/*" onChange={handleProposePhoto} className="sr-only" />
                </label>
              </div>

              {/* Automatic Live Diff Preview */}
              <div className="rounded-2xl border border-stone-200 bg-stone-50 px-4 py-3 space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-roast/70">
                  Detected Formula Changes ({liveProposedDiff.length})
                </p>
                {liveProposedDiff.length === 0 ? (
                  <p className="text-xs text-roast/60">Edit any ingredient, step, or detail above to preview changes.</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {liveProposedDiff.map((d) => (
                      <span
                        key={d.field}
                        className="rounded-lg bg-amber-100 border border-amber-200 px-2 py-0.5 text-[11px] font-semibold text-amber-900"
                      >
                        {d.field}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {propError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700">
                  {propError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setProposeTarget(null)}
                  disabled={propSubmitting}
                  className="btn-ghost min-h-[42px] px-4 text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={propSubmitting || liveProposedDiff.length === 0}
                  className="btn-caramel min-h-[42px] px-5 text-xs whitespace-nowrap disabled:opacity-45"
                >
                  <GitBranch className="h-4 w-4" />
                  {propSubmitting
                    ? 'Submitting…'
                    : `Submit ${bumpRecipeVersion(versioningByRecipeId.get(proposeTarget.id)?.version ?? 'v1.0', propBumpKind)} for HR & Finance`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Recipe Version History Modal */}
      {historyOpen && currentRecipe && currentVersioning && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-espresso/80 p-3 sm:p-4 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          aria-label={`Version history for ${currentRecipe.name}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) setHistoryOpen(false);
          }}
        >
          <div className="w-full max-w-xl max-h-[88dvh] overflow-y-auto rounded-3xl border border-stone-200 bg-white p-5 sm:p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-stone-200 pb-3.5">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-caramel flex items-center gap-1.5">
                  <History className="h-3.5 w-3.5" /> Recipe Revision Ledger
                </p>
                <h3 className="mt-0.5 font-heading text-xl font-extrabold text-espresso">
                  {currentRecipe.name} · <span className="font-mono text-caramel">{currentVersioning.version}</span>
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                aria-label="Close version history"
                className="h-9 w-9 shrink-0 rounded-xl border border-stone-200 flex items-center justify-center text-roast hover:bg-latte"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              {[...currentVersioning.history].reverse().map((entry, idx) => (
                <div
                  key={`${entry.version}-${idx}`}
                  className={`rounded-2xl border p-4 space-y-2 ${
                    idx === 0 ? 'border-caramel/50 bg-latte/35' : 'border-stone-200 bg-stone-50/70'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-black text-espresso">{entry.version}</span>
                      {entry.previous_version && (
                        <span className="text-[11px] text-roast/60 font-mono">
                          from {entry.previous_version}
                        </span>
                      )}
                      <span className="rounded-md bg-white border border-stone-200 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-caramel">
                        {entry.change_type === 'initial'
                          ? 'Baseline'
                          : entry.change_type === 'major'
                          ? 'Major'
                          : 'Minor'}
                      </span>
                    </div>
                    <span className="text-[11px] text-roast/60 tabular-nums">
                      {entry.approved_at ? entry.approved_at.slice(0, 10) : '—'}
                    </span>
                  </div>

                  <div className="text-xs space-y-1 text-roast/85">
                    <p>
                      <strong className="text-espresso">What Changed:</strong> {entry.what_changed}
                    </p>
                    <p>
                      <strong className="text-espresso">Why It Changed:</strong> {entry.why_changed}
                    </p>
                  </div>

                  <div className="pt-1.5 border-t border-stone-200/80 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-roast/70">
                    <span>
                      Proposed by: <strong className="text-espresso">{entry.proposed_by_name}</strong>
                    </span>
                    {entry.hr_approved_by && (
                      <span className="inline-flex items-center gap-1 text-emerald-800 font-medium">
                        <CheckCircle2 className="h-3 w-3" /> HR: {entry.hr_approved_by}
                      </span>
                    )}
                    {entry.finance_approved_by && (
                      <span className="inline-flex items-center gap-1 text-emerald-800 font-medium">
                        <CheckCircle2 className="h-3 w-3" /> Finance: {entry.finance_approved_by}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <RecipePdfModal
        recipe={activePdf}
        versionLabel={activePdf ? versioningByRecipeId.get(activePdf.id)?.version : undefined}
        latestEntry={activePdf ? versioningByRecipeId.get(activePdf.id)?.latestEntry : null}
        onClose={() => setActivePdf(null)}
      />
    </div>
  );
};
