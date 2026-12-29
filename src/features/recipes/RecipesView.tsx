import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coffee,
  Croissant,
  FileDown,
  List,
  Plus,
  Search,
  Sparkles,
  X
} from 'lucide-react';
import { repos } from '../../di/container';
import type { Recipe } from '../../types/database.types';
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
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [loading, setLoading] = useState(true);
  const [activePdf, setActivePdf] = useState<Recipe | null>(null);
  const [selectedChapter, setSelectedChapter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [pageIndex, setPageIndex] = useState(0);
  const [tocOpen, setTocOpen] = useState(false);
  const [batchScale, setBatchScale] = useState<1 | 2 | 4>(1);
  const [checkedIngredients, setCheckedIngredients] = useState<Record<string, boolean>>({});
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoFeedback, setPhotoFeedback] = useState<string | null>(null);

  // Add Recipe Form state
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

  const load = async () => {
    try {
      const list = await repos.recipes.list();
      setRecipes(list);
      setLoadErrors([]);
    } catch (err) {
      setLoadErrors([extractLoadErrorMessage('recipes', err)]);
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

  // Keyboard arrow navigation for turning pages
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || adding || activePdf) return;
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
  }, [safeIndex, filteredRecipes.length, adding, activePdf]);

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
    if (!name.trim() || !ingredients.trim() || !instructions.trim()) return;
    setSaving(true);
    try {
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
        created_at: new Date().toISOString()
      };
      await repos.recipes.insert(created);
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

  const handleUploadCurrentPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !currentRecipe) return;
    setUploadingPhoto(true);
    setPhotoFeedback(null);
    try {
      const b64 = await compressRecipePhoto(file);
      await repos.recipes.update('id', currentRecipe.id, { photo_b64: b64 });
      setRecipes((prev) =>
        prev.map((r) => (r.id === currentRecipe.id ? { ...r, photo_b64: b64 } : r))
      );
      setPhotoFeedback('Recipe plate photo updated.');
      setTimeout(() => setPhotoFeedback(null), 3000);
    } catch (err) {
      setPhotoFeedback(err instanceof Error ? err.message : 'Unable to upload photo.');
    } finally {
      setUploadingPhoto(false);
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
          <button
            type="button"
            onClick={() => setAdding((v) => !v)}
            className="btn-caramel min-h-[40px] px-4 py-2 text-xs whitespace-nowrap shrink-0"
          >
            {adding ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            {adding ? 'Close Form' : 'Add Recipe'}
          </button>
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
                      <p className="font-editorial font-semibold text-sm truncate">{rec.name}</p>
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
            <button type="button" onClick={() => setAdding(true)} className="btn-caramel text-xs">
              <Plus className="h-4 w-4" /> Add Recipe
            </button>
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
            <div className="grid lg:grid-cols-2 rounded-[20px] overflow-hidden border border-[#DCCFBC] bg-[#FAF6EE]">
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
                        Fig. {String(safeIndex + 1).padStart(2, '0')} — {currentRecipe.name}
                      </span>
                      <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-caramel hover:underline cursor-pointer">
                        <Camera className="h-3.5 w-3.5" />
                        {uploadingPhoto ? 'Uploading…' : currentRecipe.photo_b64 ? 'Change Photo' : 'Add Photo'}
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleUploadCurrentPhoto}
                          disabled={uploadingPhoto}
                          className="sr-only"
                        />
                      </label>
                    </figcaption>
                    {photoFeedback && (
                      <p className="text-xs font-medium text-emerald-700">{photoFeedback}</p>
                    )}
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
                  {/* Editorial Title Header */}
                  <div className="border-b border-[#E2D6C5] pb-5 space-y-2">
                    <p className="text-[11px] font-bold uppercase tracking-[0.24em] text-caramel">
                      {formatChapterLabel(currentRecipe.category)} · {folioStr}
                    </p>
                    <h2 className="font-editorial text-3xl sm:text-4xl font-bold text-espresso leading-tight [text-wrap:balance]">
                      {currentRecipe.name}
                    </h2>
                    <p className="text-xs text-roast/65">
                      Follow exact gram weights and extraction timing for consistent cup quality across all branches.
                    </p>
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

                  {/* Serving & Presentation Editorial Note (hairline top/bottom, no thick left bar) */}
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

                {/* Right Page Footer Controls: Turn Pages & Watermarked PDF */}
                <div className="border-t border-[#E2D6C5] pt-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={goPrev}
                      disabled={safeIndex === 0}
                      className="btn-ghost min-h-[40px] px-3.5 py-2 text-xs whitespace-nowrap shrink-0"
                    >
                      <ChevronLeft className="h-4 w-4" /> Previous Page
                    </button>
                    <button
                      type="button"
                      onClick={goNext}
                      disabled={safeIndex >= filteredRecipes.length - 1}
                      className="btn-ghost min-h-[40px] px-3.5 py-2 text-xs whitespace-nowrap shrink-0"
                    >
                      Next Page <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setActivePdf(currentRecipe)}
                    className="btn-primary min-h-[40px] px-4 py-2 text-xs whitespace-nowrap shrink-0"
                  >
                    <FileDown className="h-4 w-4" /> Preview &amp; Export PDF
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
                    {rec.name}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      <RecipePdfModal recipe={activePdf} onClose={() => setActivePdf(null)} />
    </div>
  );
};
