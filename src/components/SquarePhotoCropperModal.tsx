import React, { useEffect, useRef, useState } from 'react';
import { Check, Move, RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';

export interface SquarePhotoCropperModalProps {
  open: boolean;
  sourceDataUrl: string | null;
  title?: string;
  onCancel: () => void;
  onConfirm: (croppedDataUrl: string) => void;
}

const FRAME_SIZE = 280;
const OUTPUT_SIZE = 512;

export const SquarePhotoCropperModal: React.FC<SquarePhotoCropperModalProps> = ({
  open,
  sourceDataUrl,
  title = 'Crop 1×1 Company ID Photo',
  onCancel,
  onConfirm
}) => {
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    if (!open || !sourceDataUrl) {
      setNaturalSize(null);
      setZoom(1);
      setOffset({ x: 0, y: 0 });
      return;
    }
    const img = new Image();
    img.onload = () => {
      imgRef.current = img;
      setNaturalSize({ w: img.naturalWidth || 1, h: img.naturalHeight || 1 });
      setZoom(1);
      setOffset({ x: 0, y: 0 });
    };
    img.src = sourceDataUrl;
  }, [open, sourceDataUrl]);

  if (!open || !sourceDataUrl) return null;

  const baseScale = naturalSize
    ? Math.max(FRAME_SIZE / naturalSize.w, FRAME_SIZE / naturalSize.h)
    : 1;
  const displayScale = baseScale * zoom;
  const displayW = (naturalSize?.w ?? FRAME_SIZE) * displayScale;
  const displayH = (naturalSize?.h ?? FRAME_SIZE) * displayScale;

  const clampOffset = (x: number, y: number, nextZoom = zoom): { x: number; y: number } => {
    if (!naturalSize) return { x: 0, y: 0 };
    const s = baseScale * nextZoom;
    const maxX = Math.max(0, (naturalSize.w * s - FRAME_SIZE) / 2);
    const maxY = Math.max(0, (naturalSize.h * s - FRAME_SIZE) / 2);
    return {
      x: Math.max(-maxX, Math.min(maxX, x)),
      y: Math.max(-maxY, Math.min(maxY, y))
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    dragStartRef.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || !dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    setOffset(clampOffset(dragStartRef.current.ox + dx, dragStartRef.current.oy + dy));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragging) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore release errors
      }
    }
    setDragging(false);
    dragStartRef.current = null;
  };

  const handleZoomChange = (nextZoom: number) => {
    const clamped = Math.max(1, Math.min(3, nextZoom));
    setZoom(clamped);
    setOffset((prev) => clampOffset(prev.x, prev.y, clamped));
  };

  const handleConfirm = () => {
    const img = imgRef.current;
    if (!img || !naturalSize) return;
    const canvas = document.createElement('canvas');
    canvas.width = OUTPUT_SIZE;
    canvas.height = OUTPUT_SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, OUTPUT_SIZE, OUTPUT_SIZE);

    const ratio = OUTPUT_SIZE / FRAME_SIZE;
    const drawW = displayW * ratio;
    const drawH = displayH * ratio;
    const drawX = (OUTPUT_SIZE - drawW) / 2 + offset.x * ratio;
    const drawY = (OUTPUT_SIZE - drawH) / 2 + offset.y * ratio;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, drawX, drawY, drawW, drawH);

    const out = canvas.toDataURL('image/jpeg', 0.86);
    onConfirm(out);
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="w-full max-w-md rounded-3xl bg-white border border-stone-200 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-stone-200 px-5 py-4">
          <div>
            <h3 className="font-heading text-base font-bold text-espresso">{title}</h3>
            <p className="text-xs text-roast/65 mt-0.5">
              Drag to center your face inside the 1×1 ID frame, then zoom to fit.
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancel crop"
            className="rounded-xl p-2 text-roast/60 hover:bg-stone-100 hover:text-espresso"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="flex justify-center">
            <div
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              className="relative overflow-hidden rounded-2xl border-2 border-espresso bg-espresso/95 select-none touch-none shadow-inner"
              style={{ width: FRAME_SIZE, height: FRAME_SIZE, cursor: dragging ? 'grabbing' : 'grab' }}
            >
              {naturalSize && (
                <img
                  src={sourceDataUrl}
                  alt="Crop preview"
                  draggable={false}
                  style={{
                    position: 'absolute',
                    width: `${displayW}px`,
                    height: `${displayH}px`,
                    left: `${(FRAME_SIZE - displayW) / 2 + offset.x}px`,
                    top: `${(FRAME_SIZE - displayH) / 2 + offset.y}px`,
                    maxWidth: 'none',
                    pointerEvents: 'none'
                  }}
                />
              )}

              {/* Crisp 1x1 portrait alignment guide */}
              <div className="pointer-events-none absolute inset-0 border border-white/25">
                <div className="absolute inset-x-0 top-1/3 border-t border-white/20" />
                <div className="absolute inset-x-0 top-2/3 border-t border-white/20" />
                <div className="absolute inset-y-0 left-1/3 border-l border-white/20" />
                <div className="absolute inset-y-0 left-2/3 border-l border-white/20" />
                <div className="absolute inset-4 rounded-xl border border-dashed border-amber-200/60" />
              </div>

              <div className="pointer-events-none absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-lg bg-black/55 px-2 py-0.5 text-[10px] font-semibold text-white">
                <Move className="h-3 w-3" /> 1:1 ID Frame
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 px-1">
            <button
              type="button"
              onClick={() => handleZoomChange(zoom - 0.15)}
              aria-label="Zoom out"
              className="rounded-xl border border-stone-200 p-2 text-roast hover:bg-stone-50"
            >
              <ZoomOut className="h-4 w-4" />
            </button>
            <input
              type="range"
              min={1}
              max={3}
              step={0.02}
              value={zoom}
              onChange={(e) => handleZoomChange(Number(e.target.value))}
              aria-label="Zoom level"
              className="flex-1 accent-caramel"
            />
            <button
              type="button"
              onClick={() => handleZoomChange(zoom + 0.15)}
              aria-label="Zoom in"
              className="rounded-xl border border-stone-200 p-2 text-roast hover:bg-stone-50"
            >
              <ZoomIn className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setZoom(1);
                setOffset({ x: 0, y: 0 });
              }}
              aria-label="Reset framing"
              title="Reset framing"
              className="rounded-xl border border-stone-200 p-2 text-roast hover:bg-stone-50"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-stone-200 bg-stone-50 px-5 py-3.5">
          <button type="button" onClick={onCancel} className="btn-ghost text-xs whitespace-nowrap shrink-0">
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={!naturalSize}
            className="btn-primary text-xs whitespace-nowrap shrink-0"
          >
            <Check className="h-4 w-4" /> Use 1×1 Portrait
          </button>
        </div>
      </div>
    </div>
  );
};
