const MANILA_TIME_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Manila',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true
});

/**
 * Formats legacy UTC ISO timestamps (e.g. "2026-07-23T05:30:50.750Z") into
 * 12-hour Philippine Time ("1:30 PM"), converts plain "HH:mm" / "HH:mm:ss"
 * punch strings directly to 12-hour clock time without shifting timezones,
 * and returns "—" for blank values.
 */
export function formatManilaTime(value?: string | null): string {
  if (!value) return '—';
  const trimmed = value.trim();
  if (!trimmed) return '—';

  // Plain 24-hour clock strings: "08:00", "17:30", "08:00:45"
  const hhmmMatch = trimmed.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (hhmmMatch) {
    const hours = Number(hhmmMatch[1]);
    const minutes = Number(hhmmMatch[2]);
    if (hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59) {
      const period = hours >= 12 ? 'PM' : 'AM';
      const hour12 = hours % 12 === 0 ? 12 : hours % 12;
      return `${hour12}:${String(minutes).padStart(2, '0')} ${period}`;
    }
  }

  // Already formatted 12-hour time string (e.g. "1:30 PM")
  if (/^\d{1,2}:\d{2}\s*[AP]M$/i.test(trimmed)) {
    return trimmed.replace(/\s+/g, ' ').toUpperCase();
  }

  // Full ISO / timestamp strings containing a date and time
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime()) && /[T\s]\d{1,2}:\d{2}/.test(trimmed)) {
    return MANILA_TIME_FORMATTER.format(parsed).replace(/\s+/g, ' ').toUpperCase();
  }

  return trimmed;
}
