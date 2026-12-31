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

export function formatTinInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 12);
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)}-${digits.slice(3)}`;
  if (digits.length <= 9) return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6, 9)}-${digits.slice(9)}`;
}

export function isValidSssNumber(raw: string | null | undefined): boolean {
  if (!raw) return false;
  return raw.replace(/\D/g, '').length === 10;
}

export function isValidPhilHealthNumber(raw: string | null | undefined): boolean {
  if (!raw) return false;
  return raw.replace(/\D/g, '').length === 12;
}

export function isValidPagIbigNumber(raw: string | null | undefined): boolean {
  if (!raw) return false;
  return raw.replace(/\D/g, '').length === 12;
}

/**
 * Philippine BIR TIN is 9 digits (XXX-XXX-XXX) or 12 digits with 3-digit branch code (XXX-XXX-XXX-XXX).
 */
export function isValidTinNumber(raw: string | null | undefined): boolean {
  if (!raw) return false;
  const len = raw.replace(/\D/g, '').length;
  return len === 9 || len === 12;
}

export function countStatutoryIds(staff: {
  sss_number?: string | null;
  philhealth_number?: string | null;
  pagibig_number?: string | null;
  tin_number?: string | null;
}): number {
  let count = 0;
  if (isValidSssNumber(staff.sss_number)) count++;
  if (isValidPhilHealthNumber(staff.philhealth_number)) count++;
  if (isValidPagIbigNumber(staff.pagibig_number)) count++;
  if (isValidTinNumber(staff.tin_number)) count++;
  return count;
}
