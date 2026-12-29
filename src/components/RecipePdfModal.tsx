import React, { useRef } from 'react';
import { Coffee, Download, X } from 'lucide-react';
import type { Recipe } from '../types/database.types';

function splitLines(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:[•\-*]|\d+[.)])\s*/, '').trim())
    .filter(Boolean);
}

export const RecipePdfModal: React.FC<{ recipe: Recipe | null; onClose: () => void }> = ({ recipe, onClose }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  if (!recipe) return null;

  const ingredients = splitLines(recipe.ingredients);
  const steps = splitLines(recipe.instructions);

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
        <span className="font-editorial text-lg font-bold">Confidential Recipe Folio</span>
        <div className="flex items-center gap-2">
          <button type="button" onClick={exportPdf} className="btn-caramel">
            <Download className="h-4 w-4" /> Export PDF
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close recipe"
            className="h-11 w-11 rounded-2xl bg-roast flex items-center justify-center hover:bg-caramel transition-colors"
          >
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
            background: '#FBF8F2',
            border: '2px solid #3D2516',
            overflow: 'hidden',
            color: '#1C0F0A'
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
              fontSize: 132,
              fontWeight: 900,
              color: 'rgba(61,37,22,0.045)',
              pointerEvents: 'none',
              userSelect: 'none',
              letterSpacing: 8
            }}
          >
            CONFIDENTIAL
          </div>

          <div
            style={{
              height: 360,
              width: '100%',
              borderBottom: '3px solid #3D2516',
              background: 'linear-gradient(135deg, #1C0F0A 0%, #3D2516 58%, #6B4027 100%)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            {recipe.photo_b64 ? (
              <img
                src={recipe.photo_b64}
                alt={recipe.name}
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              />
            ) : (
              <div style={{ textAlign: 'center', color: '#F1E9DB' }}>
                <Coffee size={76} strokeWidth={1.3} style={{ margin: '0 auto 12px', color: '#DFC4A2' }} />
                <div style={{ fontFamily: "'Playfair Display', Georgia, serif", letterSpacing: 4, fontSize: 14 }}>
                  CALLE CAFE HOUSE RECIPE ARCHIVE
                </div>
              </div>
            )}
          </div>

          <div style={{ padding: '36px 48px', position: 'relative', zIndex: 1 }}>
            <div style={{ textAlign: 'center', marginBottom: 28, borderBottom: '1px solid #D9CCB8', paddingBottom: 20 }}>
              <div style={{ fontSize: 12, letterSpacing: 4, color: '#C67C4E', fontWeight: 700, textTransform: 'uppercase' }}>
                {recipe.category}
              </div>
              <div
                style={{
                  fontFamily: "'Playfair Display', Georgia, serif",
                  fontSize: 42,
                  fontWeight: 700,
                  marginTop: 6,
                  lineHeight: 1.1
                }}
              >
                {recipe.name}
              </div>
              <div style={{ fontSize: 12, color: '#6B5242', marginTop: 10 }}>
                Yield: {recipe.yield_note || '1 Standard Serving'} · Prep: {recipe.prep_time || '3–4 mins'} · Calle Cafe Confidential
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '6%' }}>
              <div style={{ width: '40%', fontSize: 13.5, lineHeight: 1.75 }}>
                <div
                  style={{
                    fontWeight: 800,
                    fontSize: 12,
                    letterSpacing: 2.5,
                    borderBottom: '1.5px solid #3D2516',
                    paddingBottom: 6,
                    marginBottom: 14
                  }}
                >
                  INGREDIENTS LEDGER
                </div>
                {ingredients.map((item, i) => (
                  <div
                    key={i}
                    style={{
                      padding: '6px 0',
                      borderBottom: '1px solid #EAE0D2',
                      fontVariantNumeric: 'tabular-nums'
                    }}
                  >
                    • {item}
                  </div>
                ))}
              </div>
              <div style={{ width: '54%', fontSize: 14, lineHeight: 1.75 }}>
                <div
                  style={{
                    fontWeight: 800,
                    fontSize: 12,
                    letterSpacing: 2.5,
                    borderBottom: '1.5px solid #3D2516',
                    paddingBottom: 6,
                    marginBottom: 14
                  }}
                >
                  PREPARATION METHOD
                </div>
                {steps.map((step, i) => (
                  <div key={i} style={{ display: 'flex', gap: 10, marginBottom: 12 }}>
                    <span
                      style={{
                        fontFamily: "'Playfair Display', Georgia, serif",
                        fontWeight: 700,
                        color: '#C67C4E',
                        minWidth: 26
                      }}
                    >
                      {String(i + 1).padStart(2, '0')}.
                    </span>
                    <span>{step}</span>
                  </div>
                ))}

                {recipe.serving_note && (
                  <div
                    style={{
                      marginTop: 20,
                      padding: '12px 0',
                      borderTop: '1px solid #D9CCB8',
                      borderBottom: '1px solid #D9CCB8',
                      fontFamily: "'Playfair Display', Georgia, serif",
                      fontStyle: 'italic',
                      fontSize: 13.5,
                      color: '#5A3E2E'
                    }}
                  >
                    Serving Note: {recipe.serving_note}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
