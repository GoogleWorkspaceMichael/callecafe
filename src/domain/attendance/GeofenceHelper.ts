export const DEFAULT_GEOFENCE_RADIUS_M = 20;
export const MAX_ACCURACY_BUFFER_M = 30;

export interface GeofenceCheckResult {
  distanceMeters: number;
  accuracyMeters: number;
  effectiveRadiusMeters: number;
  inside: boolean;
  summary: string;
}

export function validateCoordinates(
  lat: number | null | undefined,
  lng: number | null | undefined,
  radiusMeters: number = DEFAULT_GEOFENCE_RADIUS_M
): { valid: boolean; error?: string } {
  if (lat === null || lat === undefined || !Number.isFinite(lat) || lat < -90 || lat > 90) {
    return { valid: false, error: 'Latitude must be a number between -90 and 90.' };
  }
  if (lng === null || lng === undefined || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    return { valid: false, error: 'Longitude must be a number between -180 and 180.' };
  }
  if (!Number.isFinite(radiusMeters) || radiusMeters < 5 || radiusMeters > 500) {
    return { valid: false, error: 'Geofence radius must be between 5 and 500 meters.' };
  }
  return { valid: true };
}

/**
 * Great-circle Haversine distance in meters between two WGS84 coordinates.
 */
export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6_371_000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function evaluateGeofence(params: {
  branchLat: number;
  branchLng: number;
  baseRadiusMeters?: number | null;
  userLat: number;
  userLng: number;
  accuracyMeters?: number;
}): GeofenceCheckResult {
  const baseRadius = Math.max(5, Number(params.baseRadiusMeters ?? DEFAULT_GEOFENCE_RADIUS_M));
  const accuracy = Math.max(0, Number(params.accuracyMeters ?? 0));
  const accuracyBuffer = Math.min(accuracy, MAX_ACCURACY_BUFFER_M);
  const effectiveRadiusMeters = Math.round((baseRadius + accuracyBuffer) * 10) / 10;
  const distanceMeters = Math.round(
    haversineDistanceMeters(params.branchLat, params.branchLng, params.userLat, params.userLng) * 10
  ) / 10;
  const inside = distanceMeters <= effectiveRadiusMeters;
  const summary = inside
    ? `Inside geofence (${distanceMeters.toFixed(1)}m away · limit ${effectiveRadiusMeters.toFixed(1)}m)`
    : `Outside geofence (${distanceMeters.toFixed(1)}m away · limit ${effectiveRadiusMeters.toFixed(1)}m)`;

  return {
    distanceMeters,
    accuracyMeters: Math.round(accuracy * 10) / 10,
    effectiveRadiusMeters,
    inside,
    summary
  };
}
