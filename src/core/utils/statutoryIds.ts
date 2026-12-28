/**
 * Philippine Government Statutory ID formatting & sanitization helpers
 * (SSS, PhilHealth, Pag-IBIG / HDMF).
 */

export function sanitizeGovId(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/[^0-9A-Za-z-\s]/g, '').slice(0, 32);
  return cleaned.length > 0 ? cleaned : null;
}

export function formatSssInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 10);
  if (digits.length <= 2) return digits;
  if (digits.length <= 9) return `${digits.slice(0, 2)}-${digits.slice(2)}`;
  return `${digits.slice(0, 2)}-${digits.slice(2, 9)}-${digits.slice(9)}`;
}

export function formatPhilHealthInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 12);
  if (digits.length <= 2) return digits;
  if (digits.length <= 11) return `${digits.slice(0, 2)}-${digits.slice(2)}`;
  return `${digits.slice(0, 2)}-${digits.slice(2, 11)}-${digits.slice(11)}`;
}

export function formatPagIbigInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 12);
  if (digits.length <= 4) return digits;
  if (digits.length <= 8) return `${digits.slice(0, 4)}-${digits.slice(4)}`;
  return `${digits.slice(0, 4)}-${digits.slice(4, 8)}-${digits.slice(8)}`;
}

export function countStatutoryIds(staff: {
  sss_number?: string | null;
  philhealth_number?: string | null;
  pagibig_number?: string | null;
}): number {
  let count = 0;
  if (staff.sss_number?.trim()) count++;
  if (staff.philhealth_number?.trim()) count++;
  if (staff.pagibig_number?.trim()) count++;
  return count;
}
