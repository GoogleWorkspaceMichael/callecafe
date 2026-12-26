import React, { useRef } from 'react';
import { Coffee, Download, X } from 'lucide-react';
import type { Recipe } from '../types/database.types';

export const RecipePdfModal: React.FC<{ recipe: Recipe | null; onClose: () => void }> = ({ recipe, onClose }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  if (!recipe) return null;

  const exportPdf = async () => {
    if (!ref.current) return;
    const html2pdf = (await import('html2pdf.js')).default;
    await html2pdf()
      .set({
        margin: 0,
        filename: `CalleCafe_Recipe_${recipe.name.replace(/\s+/g, '_')}.pdf`,
        image: { type: 'jpeg', quality: 0.98 },
        html2canvas: { scale: 2, useCORS: true },
        jsPDF: { unit: 'px', format: [816, 1056], orientation: 'portrait' }
      })
      .from(ref.current)
      .save();
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-espresso/85 backdrop-blur-md p-4 overflow-y-auto safe-pt safe-pb">
      <div className="mx-auto mb-3 flex w-full max-w-[816px] items-center justify-between text-latte">
        <span className="font-heading text-base font-bold">Confidential Recipe Sheet</span>
        <div className="flex items-center gap-2">
          <button type="button" onClick={exportPdf} className="btn-caramel">
            <Download className="h-4 w-4" /> Export PDF
          </button>
          <button type="button" onClick={onClose} aria-label="Close recipe" className="h-11 w-11 rounded-2xl bg-roast flex items-center justify-center hover:bg-caramel transition-colors">
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      <div className="mx-auto w-full max-w-[816px] overflow-x-auto pb-6">
        <div
          ref={ref}
          style={{
            position: 'relative',
            width: 816,
            minHeight: 1040,
            background: '#fcfaf5',
            border: '2px solid #3e2723',
            overflow: 'hidden',
            color: '#3e2723'
          }}
        >
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transform: 'rotate(-45deg)',
              fontSize: 140,
              fontWeight: 900,
              color: 'rgba(0,0,0,0.05)',
              pointerEvents: 'none',
              userSelect: 'none'
            }}
          >
            CONFIDENTIAL
          </div>

          <div
            style={{
              height: 400,
              width: '100%',
              borderBottom: '4px solid #3e2723',
              background: 'linear-gradient(135deg, #1C0F0A 0%, #3D2516 58%, #C67C4E 100%)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            {recipe.photo_b64 ? (
              <img src={recipe.photo_b64} alt={recipe.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            ) : (
              <div style={{ textAlign: 'center', color: '#F1E9DB' }}>
                <Coffee size={84} strokeWidth={1.3} style={{ margin: '0 auto 12px' }} />
                <div style={{ fontFamily: 'Georgia, serif', letterSpacing: 4, fontSize: 14 }}>CALLE CAFE SIGNATURE ARCHIVE</div>
              </div>
            )}
          </div>

          <div style={{ padding: '36px 48px', position: 'relative', zIndex: 1 }}>
            <div style={{ textAlign: 'center', marginBottom: 32 }}>
              <div style={{ fontSize: 46, fontWeight: 900, textTransform: 'uppercase', letterSpacing: 2, lineHeight: 1.05 }}>{recipe.name}</div>
              <div style={{ fontSize: 16, letterSpacing: 5, marginTop: 8, color: '#C67C4E', fontWeight: 700 }}>{recipe.category}</div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '5%' }}>
              <div style={{ width: '40%', fontFamily: "'Courier New', monospace", fontSize: 14, lineHeight: 1.8, whiteSpace: 'pre-wrap' }}>
                <div style={{ fontWeight: 900, fontSize: 16, borderBottom: '2px solid #3e2723', paddingBottom: 6, marginBottom: 12 }}>INGREDIENTS</div>
                {recipe.ingredients}
              </div>
              <div style={{ width: '55%', fontFamily: "'Courier New', monospace", fontSize: 14, lineHeight: 1.8, whiteSpace: 'pre-wrap' }}>
                <div style={{ fontWeight: 900, fontSize: 16, borderBottom: '2px solid #3e2723', paddingBottom: 6, marginBottom: 12 }}>INSTRUCTIONS</div>
                {recipe.instructions}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
