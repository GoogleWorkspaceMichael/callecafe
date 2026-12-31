import espressoBarImg from '../../assets/images/calle_store_espresso_bar_1798554356089.jpg';
import pastryCounterImg from '../../assets/images/calle_store_pastry_counter_1798554355881.jpg';
import sunlitLoungeImg from '../../assets/images/calle_store_sunlit_lounge_1798554358020.jpg';
import storefrontDuskImg from '../../assets/images/calle_store_facade_dusk_1798554357297.jpg';

/**
 * Manages the store photo collage used as the blurred front-middle backdrop
 * on Calle Cafe Company ID Cards. Combines 4 curated Calle Cafe store photos
 * with custom branch photo uploads managed by Owner / Admin / HR.
 */

export interface StoreCollagePhoto {
  id: string;
  label: string;
  src: string;
  isDefault: boolean;
  addedAt?: string;
}

const STORAGE_KEY = 'calle_store_collage_photos_v1';
const CHANGE_EVENT = 'calle-store-collage-updated';
const MAX_CUSTOM_PHOTOS = 8;

export const DEFAULT_STORE_COLLAGE_PHOTOS: ReadonlyArray<StoreCollagePhoto> = [
  {
    id: 'default-espresso-bar',
    label: 'Calle Cafe Espresso Bar',
    src: espressoBarImg,
    isDefault: true
  },
  {
    id: 'default-pastry-counter',
    label: 'Calle Pastry Display',
    src: pastryCounterImg,
    isDefault: true
  },
  {
    id: 'default-sunlit-lounge',
    label: 'Calle Cafe Sunlit Lounge',
    src: sunlitLoungeImg,
    isDefault: true
  },
  {
    id: 'default-storefront-dusk',
    label: 'Calle Cafe Storefront',
    src: storefrontDuskImg,
    isDefault: true
  }
];

function notifyChange(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
  }
}

export function subscribeStoreCollage(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  window.addEventListener(CHANGE_EVENT, listener);
  window.addEventListener('storage', listener);
  return () => {
    window.removeEventListener(CHANGE_EVENT, listener);
    window.removeEventListener('storage', listener);
  };
}

export function listCustomStoreCollagePhotos(): StoreCollagePhoto[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is StoreCollagePhoto =>
        Boolean(item && typeof item.id === 'string' && typeof item.src === 'string' && item.src.startsWith('data:image/'))
    );
  } catch {
    return [];
  }
}

/**
 * Returns the 4 tiles rendered in the Company ID 2x2 blurred collage backdrop.
 * Custom branch uploads take priority and fill remaining slots with curated cafe photography.
 */
export function getEffectiveStoreCollageTiles(): StoreCollagePhoto[] {
  const custom = listCustomStoreCollagePhotos();
  if (custom.length >= 4) return custom.slice(0, 4);
  const needed = 4 - custom.length;
  return [...custom, ...DEFAULT_STORE_COLLAGE_PHOTOS.slice(0, needed)];
}

export function addCustomStoreCollagePhoto(label: string, dataUrl: string): StoreCollagePhoto[] {
  if (!dataUrl.startsWith('data:image/')) {
    throw new Error('Please upload a valid image file.');
  }
  const existing = listCustomStoreCollagePhotos();
  const next: StoreCollagePhoto[] = [
    {
      id: `STORE-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: label.trim() || 'Branch Store Photo',
      src: dataUrl,
      isDefault: false,
      addedAt: new Date().toISOString().slice(0, 10)
    },
    ...existing
  ].slice(0, MAX_CUSTOM_PHOTOS);

  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  }
  notifyChange();
  return next;
}

export function removeCustomStoreCollagePhoto(id: string): StoreCollagePhoto[] {
  const next = listCustomStoreCollagePhotos().filter((p) => p.id !== id);
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  }
  notifyChange();
  return next;
}

export function resetCustomStoreCollagePhotos(): void {
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem(STORAGE_KEY);
  }
  notifyChange();
}

export async function compressStorePhotoFile(file: File): Promise<string> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Please select a JPG, PNG, or WebP photo.');
  }
  if (file.size > 8 * 1024 * 1024) {
    throw new Error('Store photo must be smaller than 8 MB.');
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Could not read store photo file.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Could not decode store image.'));
    el.src = dataUrl;
  });

  const maxDim = 480;
  const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.78);
}
