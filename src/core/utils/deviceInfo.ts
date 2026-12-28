export interface ParsedDeviceInfo {
  deviceLabel: string;
  os: string;
  browser: string;
  deviceType: 'Mobile' | 'Tablet' | 'Desktop';
  rawUserAgent: string;
}

/**
 * Parses a browser User-Agent string into a clean plain-text label
 * such as "Android · Chrome" or "Chromebook · Chrome".
 */
export function parseDeviceInfo(userAgent?: string | null): ParsedDeviceInfo {
  const ua = (userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '')).trim();
  if (!ua) {
    return {
      deviceLabel: 'Unknown Device',
      os: 'Unknown',
      browser: 'Browser',
      deviceType: 'Desktop',
      rawUserAgent: ''
    };
  }

  let os = 'Desktop';
  let deviceType: 'Mobile' | 'Tablet' | 'Desktop' = 'Desktop';

  if (/Android/i.test(ua)) {
    os = 'Android';
    deviceType = /Mobile/i.test(ua) ? 'Mobile' : 'Tablet';
  } else if (/iPhone/i.test(ua)) {
    os = 'iPhone';
    deviceType = 'Mobile';
  } else if (/iPad/i.test(ua)) {
    os = 'iPad';
    deviceType = 'Tablet';
  } else if (/CrOS/i.test(ua)) {
    os = 'Chromebook';
    deviceType = 'Desktop';
  } else if (/Windows/i.test(ua)) {
    os = 'Windows';
  } else if (/Mac OS X|Macintosh/i.test(ua)) {
    os = 'macOS';
  } else if (/Linux/i.test(ua)) {
    os = 'Linux';
  }

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/SamsungBrowser/i.test(ua)) browser = 'Samsung Internet';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = 'Chrome';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';

  return {
    deviceLabel: `${os} · ${browser}`,
    os,
    browser,
    deviceType,
    rawUserAgent: ua.slice(0, 220)
  };
}

/**
 * Computes YYYY-MM-DD in Asia/Manila time so login events match Philippine store dates.
 */
export function todayManilaIso(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(now);
  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

/**
 * Computes HH:mm (24-hour) in Asia/Manila time so punch timestamps stay consistent
 * regardless of the device's system timezone.
 */
export function nowManilaHHMM(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Manila',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(now);
  const rawHour = parts.find((p) => p.type === 'hour')?.value ?? '00';
  const hour = rawHour === '24' ? '00' : rawHour.padStart(2, '0');
  const minute = (parts.find((p) => p.type === 'minute')?.value ?? '00').padStart(2, '0');
  return `${hour}:${minute}`;
}

/**
 * Generates an RFC 4122 v4 UUID compatible with PostgreSQL UUID primary keys.
 */
export function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
