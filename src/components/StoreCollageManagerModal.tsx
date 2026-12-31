import React, { useEffect, useState } from 'react';
import { ImagePlus, RotateCcw, Trash2, X } from 'lucide-react';
import {
  addCustomStoreCollagePhoto,
  compressStorePhotoFile,
  DEFAULT_STORE_COLLAGE_PHOTOS,
  getEffectiveStoreCollageTiles,
  listCustomStoreCollagePhotos,
  removeCustomStoreCollagePhoto,
  resetCustomStoreCollagePhotos,
  subscribeStoreCollage,
  type StoreCollagePhoto
} from '../core/storage/StoreCollageStore';

export interface StoreCollageManagerModalProps {
  open: boolean;
  onClose: () => void;
}

export const StoreCollageManagerModal: React.FC<StoreCollageManagerModalProps> = ({ open, onClose }) => {
  const [customPhotos, setCustomPhotos] = useState<StoreCollagePhoto[]>([]);
  const [activeTiles, setActiveTiles] = useState<StoreCollagePhoto[]>([]);
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sync = () => {
    setCustomPhotos(listCustomStoreCollagePhotos());
    setActiveTiles(getEffectiveStoreCollageTiles());
  };

  useEffect(() => {
    if (!open) return;
    sync();
    return subscribeStoreCollage(sync);
  }, [open]);

  if (!open) return null;

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      const compressed = await compressStorePhotoFile(file);
      addCustomStoreCollagePhoto(label.trim() || file.name.replace(/\.[^.]+$/, ''), compressed);
      setLabel('');
      sync();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not upload store photo.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[65] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Manage Company ID Store Collage"
        className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-3xl bg-white border border-stone-200 shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between border-b border-stone-200 px-6 py-4">
          <div>
            <h3 className="font-heading text-lg font-bold text-espresso">Company ID Store Photo Collage</h3>
            <p className="text-xs text-roast/70 mt-0.5">
              Displayed as the soft blurred backdrop in the front middle of every Calle Cafe Company ID.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close store collage manager"
            className="rounded-xl p-2 text-roast/60 hover:bg-stone-100 hover:text-espresso"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {error && (
            <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">
              {error}
            </div>
          )}

          {/* Live Blurred Backdrop Preview */}
          <div className="grid gap-4 sm:grid-cols-2 items-center rounded-2xl border border-stone-200 bg-latte/35 p-4">
            <div className="relative h-44 rounded-2xl overflow-hidden border border-stone-300 bg-[#FAF8F5]">
              <div className="absolute inset-0 grid grid-cols-2 grid-rows-2 scale-105 blur-[3px] opacity-75">
                {activeTiles.map((tile) => (
                  <img
                    key={tile.id}
                    src={tile.src}
                    alt={tile.label}
                    className="h-full w-full object-cover"
                  />
                ))}
              </div>
              <div className="absolute inset-0 bg-[#FAF8F5]/72 flex flex-col items-center justify-center p-4 text-center">
                <div className="h-14 w-14 rounded-xl border-2 border-[#C67C4E] bg-[#1C0F0A]/90 text-[#F1E9DB] flex items-center justify-center font-heading text-sm font-bold shadow-sm">
                  1×1
                </div>
                <p className="mt-2 font-heading text-sm font-extrabold text-[#1C0F0A]">Juan D. Dela Cruz</p>
                <p className="text-[10px] font-bold uppercase tracking-[1.8px] text-[#C67C4E]">Preview Backdrop</p>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-roast/70">Upload Branch Store Photo</p>
                <p className="text-xs text-roast/70 mt-1">
                  Custom branch uploads take the first 4 slots automatically and fall back to Calle Cafe’s 4 curated cafe photographs.
                </p>
              </div>
              <input
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Branch label (e.g. Calle Taft Espresso Bar)"
                className="input-field text-xs"
              />
              <div className="flex flex-wrap items-center gap-2">
                <label className="btn-caramel text-xs cursor-pointer whitespace-nowrap shrink-0">
                  <ImagePlus className="h-4 w-4" /> {busy ? 'Compressing…' : 'Upload Store Photo'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleUpload}
                    disabled={busy}
                    className="sr-only"
                  />
                </label>
                {customPhotos.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      resetCustomStoreCollagePhotos();
                      sync();
                    }}
                    className="btn-ghost text-xs whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Reset Defaults
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Custom Uploaded Store Photos */}
          {customPhotos.length > 0 && (
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-roast/65 mb-2">
                Custom Branch Uploads ({customPhotos.length})
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {customPhotos.map((photo) => (
                  <div key={photo.id} className="group relative rounded-xl overflow-hidden border border-stone-200 bg-stone-50">
                    <img src={photo.src} alt={photo.label} className="h-24 w-full object-cover" />
                    <div className="px-2 py-1.5 text-[11px] font-semibold text-espresso truncate">
                      {photo.label}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        removeCustomStoreCollagePhoto(photo.id);
                        sync();
                      }}
                      aria-label={`Remove ${photo.label}`}
                      className="absolute top-1.5 right-1.5 h-7 w-7 rounded-lg bg-black/65 text-white flex items-center justify-center hover:bg-red-600 transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Built-in Curated Calle Cafe Defaults */}
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-roast/65 mb-2">
              Curated Calle Cafe Default Collage ({DEFAULT_STORE_COLLAGE_PHOTOS.length})
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {DEFAULT_STORE_COLLAGE_PHOTOS.map((photo) => (
                <div key={photo.id} className="rounded-xl overflow-hidden border border-stone-200 bg-stone-50">
                  <img src={photo.src} alt={photo.label} className="h-24 w-full object-cover" />
                  <div className="px-2 py-1.5 text-[11px] font-semibold text-roast/80 truncate">
                    {photo.label}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end border-t border-stone-200 bg-stone-50 px-6 py-3.5">
          <button type="button" onClick={onClose} className="btn-primary text-xs">
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
