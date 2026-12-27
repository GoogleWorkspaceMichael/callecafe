import React, { useEffect, useState } from 'react';
import { Coffee, FileDown, Plus } from 'lucide-react';
import { repos } from '../../di/container';
import type { Recipe } from '../../types/database.types';
import { RecipePdfModal } from '../../components/RecipePdfModal';
import { TableAccessBanner, extractLoadErrorMessage } from '../../components/TableAccessBanner';

export const RecipesView: React.FC = () => {
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [active, setActive] = useState<Recipe | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('SIGNATURE ESPRESSO');
  const [ingredients, setIngredients] = useState('');
  const [instructions, setInstructions] = useState('');
  const [loadErrors, setLoadErrors] = useState<string[]>([]);

  const load = async () => {
    try {
      setRecipes(await repos.recipes.list());
      setLoadErrors([]);
    } catch (err) {
      setLoadErrors([extractLoadErrorMessage('recipes', err)]);
    }
  };
  useEffect(() => { load(); }, []);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    await repos.recipes.insert({
      id: `REC-${Date.now()}`, name, category, ingredients, instructions, photo_b64: null
    });
    setAdding(false);
    setName(''); setIngredients(''); setInstructions('');
    await load();
  };

  return (
    <div className="space-y-5">
      <TableAccessBanner errors={loadErrors} onRetry={load} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-roast/75">Confidential parchment recipe archive with watermarked PDF export.</p>
        <button type="button" onClick={() => setAdding((v) => !v)} className="btn-caramel">
          <Plus className="h-4 w-4" /> Add Recipe
        </button>
      </div>

      {adding && (
        <form onSubmit={create} className="coffee-card p-6 space-y-3">
          <div className="grid sm:grid-cols-2 gap-3">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Recipe Name" className="input-field" required />
            <input value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Category" className="input-field" required />
          </div>
          <textarea value={ingredients} onChange={(e) => setIngredients(e.target.value)} rows={3} placeholder="Ingredients (one per line)..." className="input-field py-3" required />
          <textarea value={instructions} onChange={(e) => setInstructions(e.target.value)} rows={3} placeholder="Step-by-step instructions..." className="input-field py-3" required />
          <button type="submit" className="btn-primary">Save to Archive</button>
        </form>
      )}

      <div className="grid gap-5 md:grid-cols-2">
        {recipes.map((r) => (
          <article key={r.id} className="coffee-card overflow-hidden flex flex-col">
            <div className="h-44 bg-gradient-to-br from-espresso via-roast to-caramel/90 flex items-center justify-center text-latte relative">
              <Coffee className="h-14 w-14 text-latte/85" strokeWidth={1.3} />
              <span className="absolute right-4 top-4 rounded-full bg-espresso/60 backdrop-blur px-3 py-1 text-[10px] font-bold tracking-[0.2em] text-caramel">
                CONFIDENTIAL
              </span>
            </div>
            <div className="p-6 flex-1 flex flex-col justify-between gap-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-caramel">{r.category}</p>
                <h3 className="mt-1 font-heading text-2xl font-black text-espresso">{r.name}</h3>
                <p className="mt-2 text-xs text-roast/70 line-clamp-3 whitespace-pre-line">{r.ingredients}</p>
              </div>
              <button type="button" onClick={() => setActive(r)} className="btn-primary w-full">
                <FileDown className="h-4 w-4" /> Preview & Export PDF
              </button>
            </div>
          </article>
        ))}
      </div>

      <RecipePdfModal recipe={active} onClose={() => setActive(null)} />
    </div>
  );
};
