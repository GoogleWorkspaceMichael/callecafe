import type { IGeolocationService } from '../interfaces/IDataIO';

export interface GeoCoordinates {
  lat: number;
  lng: number;
  accuracy: number;
}

export interface GeoPositionResult {
  coords: GeoCoordinates | null;
  error: string | null;
}

export class BrowserGeolocationService implements IGeolocationService {
  private cachedCoords: GeoCoordinates | null = null;
  private cachedAtMs = 0;
  private watchId: number | null = null;
  private watchRefCount = 0;
  private inFlightRequest: Promise<GeoPositionResult> | null = null;

  private static readonly CACHE_TTL_MS = 60_000;
  private static readonly STALE_FALLBACK_TTL_MS = 180_000;
  private static readonly ACCURACY_PROTECT_WINDOW_MS = 12_000;
  private static readonly HIGH_ACCURACY_TIMEOUT_MS = 6_500;
  private static readonly INDOOR_FALLBACK_TIMEOUT_MS = 10_000;

  public async getCurrentCoordinates(): Promise<GeoCoordinates | null> {
    const res = await this.getCurrentPositionDetailed();
    return res.coords;
  }

  /**
   * Silently pre-warms device geolocation when Store Kiosk or Personal Portal opens.
   * Reference-counted so multiple mounted views share a single watcher and tear it down cleanly.
   */
  public startWarmUp(): () => void {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      return () => undefined;
    }

    this.watchRefCount += 1;

    if (this.watchRefCount === 1) {
      // 1. Immediate low-accuracy indoor prime so Wi-Fi/cell lock lands fast (~1-2s)
      if (!this.getFreshCachedCoords()) {
        try {
          navigator.geolocation.getCurrentPosition(
            (pos) => this.storeFix(pos),
            () => undefined,
            {
              enableHighAccuracy: false,
              timeout: BrowserGeolocationService.INDOOR_FALLBACK_TIMEOUT_MS,
              maximumAge: BrowserGeolocationService.CACHE_TTL_MS
            }
          );
        } catch {
          // Ignore cold-prime errors; explicit punch will surface permission/GPS issues
        }
      }

      // 2. Continuous background high-accuracy watcher that refines the fix silently
      if (typeof navigator.geolocation.watchPosition === 'function') {
        try {
          this.watchId = navigator.geolocation.watchPosition(
            (pos) => this.storeFix(pos),
            () => undefined,
            {
              enableHighAccuracy: true,
              timeout: 15_000,
              maximumAge: 30_000
            }
          );
        } catch {
          this.watchId = null;
        }
      }
    }

    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.watchRefCount = Math.max(0, this.watchRefCount - 1);
      if (this.watchRefCount === 0 && this.watchId !== null) {
        try {
          navigator.geolocation.clearWatch(this.watchId);
        } catch {
          // Ignore clearWatch cleanup errors
        }
        this.watchId = null;
      }
    };
  }

  private storeFix(pos: GeolocationPosition): void {
    const next: GeoCoordinates = {
      lat: pos.coords.latitude,
      lng: pos.coords.longitude,
      accuracy: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : 50
    };
    const now = Date.now();

    if (this.cachedCoords) {
      const age = now - this.cachedAtMs;
      // Preserve a very recent tighter GPS fix against a noisier Wi-Fi update
      if (
        age < BrowserGeolocationService.ACCURACY_PROTECT_WINDOW_MS &&
        next.accuracy > this.cachedCoords.accuracy + 5
      ) {
        return;
      }
    }

    this.cachedCoords = next;
    this.cachedAtMs = now;
  }

  private getFreshCachedCoords(maxAgeMs = BrowserGeolocationService.CACHE_TTL_MS): GeoCoordinates | null {
    if (!this.cachedCoords) return null;
    return Date.now() - this.cachedAtMs < maxAgeMs ? this.cachedCoords : null;
  }

  private requestPosition(options: PositionOptions): Promise<{
    coords: GeoCoordinates | null;
    code?: number;
    error: string | null;
  }> {
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          this.storeFix(pos);
          resolve({
            coords: {
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              accuracy: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : 50
            },
            error: null
          });
        },
        (err) => {
          let message = 'Unable to read your device location.';
          if (err.code === 1) {
            message = 'Location permission was denied. Allow Location access in your browser settings and try again.';
          } else if (err.code === 2) {
            message = 'Unable to determine your GPS position. Turn on device Location services and try again.';
          } else if (err.code === 3) {
            message = 'Location check timed out. Ensure Location services are enabled and retry.';
          }
          resolve({ coords: null, code: err.code, error: message });
        },
        options
      );
    });
  }

  public async getCurrentPositionDetailed(opts?: { bypassCache?: boolean }): Promise<GeoPositionResult> {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      return { coords: null, error: 'GPS location is not supported on this device or browser.' };
    }

    if (!opts?.bypassCache) {
      const warm = this.getFreshCachedCoords();
      if (warm) {
        return { coords: warm, error: null };
      }
    }

    if (!opts?.bypassCache && this.inFlightRequest) {
      return this.inFlightRequest;
    }

    const fetchPromise = this.resolveFreshPosition(Boolean(opts?.bypassCache));
    if (!opts?.bypassCache) {
      this.inFlightRequest = fetchPromise;
    }
    try {
      return await fetchPromise;
    } finally {
      if (this.inFlightRequest === fetchPromise) {
        this.inFlightRequest = null;
      }
    }
  }

  private async resolveFreshPosition(bypassCache: boolean): Promise<GeoPositionResult> {
    // 1. High-accuracy request (accepting recent OS fix up to 45s old)
    const fastHigh = await this.requestPosition({
      enableHighAccuracy: true,
      timeout: BrowserGeolocationService.HIGH_ACCURACY_TIMEOUT_MS,
      maximumAge: bypassCache ? 0 : 45_000
    });
    if (fastHigh.coords) {
      return { coords: fastHigh.coords, error: null };
    }

    // If background watcher landed a fresh fix while high-accuracy was waiting, use it immediately
    if (!bypassCache) {
      const arrivedWhileWaiting = this.getFreshCachedCoords();
      if (arrivedWhileWaiting) {
        return { coords: arrivedWhileWaiting, error: null };
      }
    }

    // Never retry if the user explicitly blocked browser location permission
    if (fastHigh.code === 1) {
      return { coords: null, error: fastHigh.error };
    }

    // 2. Generous indoor standard-accuracy fallback (10s for cold-start café Wi-Fi/desktop lock)
    const fallback = await this.requestPosition({
      enableHighAccuracy: false,
      timeout: BrowserGeolocationService.INDOOR_FALLBACK_TIMEOUT_MS,
      maximumAge: bypassCache ? 0 : BrowserGeolocationService.CACHE_TTL_MS
    });
    if (fallback.coords) {
      return { coords: fallback.coords, error: null };
    }

    // 3. Final grace fallback: if we already captured a valid session fix within the last 3 minutes, prefer it over a transient indoor timeout
    if (!bypassCache && fallback.code === 3) {
      const recentSessionFix = this.getFreshCachedCoords(BrowserGeolocationService.STALE_FALLBACK_TTL_MS);
      if (recentSessionFix) {
        return { coords: recentSessionFix, error: null };
      }
    }

    return { coords: null, error: fallback.error ?? fastHigh.error };
  }
}

export function downloadCsv(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
