/**
 * Signed Hybrid QR Attendance Engine — pure, zero-DOM, deterministic across Kiosk & Mobile.
 *
 * Supports two complementary QR payloads:
 * 1. Branch Rotating QR (every 20 minutes, displayed on Store Kiosk tablet/laptop,
 *    scanned by logged-in staff phones in Personal Portal).
 *    Format: CALLE-BRANCH-QR|v1|<encodedBranch>|<windowIndex>|<signature>
 * 2. Personal Employee Identity QR (printed/displayed on each employee's Company ID Card,
 *    scanned by the Store Kiosk camera as an instant alternative to keypad entry).
 *    Format: CALLE-EMP-QR|v1|<empId>|<signature>
 */

export const BRANCH_QR_ROTATION_SECONDS = 60;
export const BRANCH_QR_ROTATION_MINUTES = 1;
export const BRANCH_QR_WINDOW_MS = BRANCH_QR_ROTATION_SECONDS * 1000;
/** 15-second overlap grace at the start of a new 60-second window so edge-of-minute scans succeed reliably while texted screenshots expire quickly. */
export const BRANCH_QR_GRACE_MS = 15 * 1000;

const QR_SIGNING_SALT = 'CALLE-CAFE-DONGABRIEL-QR-SIGNING-V1-2026';

/**
 * Deterministic 64-bit keyed digest (dual FNV-1a + Murmur avalanche rounds) formatted as 16 uppercase hex chars.
 * Works identically offline across iOS Safari, Android Chrome, Desktop, and Node/Vitest without WebCrypto async hops.
 */
function fnvRound(input: string, seed: number): number {
  let h = seed >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

export function computeQrSignature(message: string): string {
  const a = fnvRound(`${QR_SIGNING_SALT}::A::${message}`, 0x811c9dc5);
  const b = fnvRound(`${message}::B::${QR_SIGNING_SALT}`, 0x9e3779b9 ^ a);
  return `${a.toString(16).padStart(8, '0')}${b.toString(16).padStart(8, '0')}`.toUpperCase();
}

export function getBranchQrWindowIndex(nowMs: number = Date.now()): number {
  return Math.floor(nowMs / BRANCH_QR_WINDOW_MS);
}

export function getBranchQrSecondsRemaining(nowMs: number = Date.now()): number {
  const elapsedMs = ((nowMs % BRANCH_QR_WINDOW_MS) + BRANCH_QR_WINDOW_MS) % BRANCH_QR_WINDOW_MS;
  const remainingMs = BRANCH_QR_WINDOW_MS - elapsedMs;
  return Math.max(1, Math.ceil(remainingMs / 1000));
}

export function formatQrCountdown(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function buildBranchQrPayload(branchName: string, nowMs: number = Date.now()): string {
  const cleanBranch = branchName.trim();
  const windowIndex = getBranchQrWindowIndex(nowMs);
  const encodedBranch = encodeURIComponent(cleanBranch);
  const sig = computeQrSignature(`BRANCH|v1|${cleanBranch}|${windowIndex}`);
  return `CALLE-BRANCH-QR|v1|${encodedBranch}|${windowIndex}|${sig}`;
}

export interface BranchQrVerificationResult {
  valid: boolean;
  code: 'OK' | 'OK_GRACE' | 'INVALID_FORMAT' | 'BAD_SIGNATURE' | 'EXPIRED' | 'BRANCH_MISMATCH';
  branch?: string;
  windowIndex?: number;
  message: string;
}

export function verifyBranchQrPayload(
  raw: string,
  opts?: { expectedBranch?: string | null; nowMs?: number }
): BranchQrVerificationResult {
  const trimmed = raw.trim();
  const parts = trimmed.split('|');
  if (parts.length !== 5 || parts[0] !== 'CALLE-BRANCH-QR' || parts[1] !== 'v1') {
    return {
      valid: false,
      code: 'INVALID_FORMAT',
      message: 'Unrecognized QR code. Please scan the live Branch Attendance QR displayed on the Store Kiosk.'
    };
  }

  let branch = '';
  try {
    branch = decodeURIComponent(parts[2]).trim();
  } catch {
    return {
      valid: false,
      code: 'INVALID_FORMAT',
      message: 'Corrupted Branch QR payload. Please scan again.'
    };
  }

  const windowIndex = Number(parts[3]);
  const providedSig = parts[4].trim().toUpperCase();
  if (!branch || !Number.isInteger(windowIndex) || windowIndex < 0) {
    return {
      valid: false,
      code: 'INVALID_FORMAT',
      message: 'Invalid Branch QR data. Please scan the live Store Kiosk QR.'
    };
  }

  const expectedSig = computeQrSignature(`BRANCH|v1|${branch}|${windowIndex}`);
  if (providedSig !== expectedSig) {
    return {
      valid: false,
      code: 'BAD_SIGNATURE',
      message: 'Invalid or tampered Branch QR code. Please scan the official Store Kiosk screen.'
    };
  }

  const nowMs = opts?.nowMs ?? Date.now();
  const currentWindow = getBranchQrWindowIndex(nowMs);
  const msIntoCurrentWindow = ((nowMs % BRANCH_QR_WINDOW_MS) + BRANCH_QR_WINDOW_MS) % BRANCH_QR_WINDOW_MS;

  let slotCode: 'OK' | 'OK_GRACE' | null = null;
  if (windowIndex === currentWindow) {
    slotCode = 'OK';
  } else if (windowIndex === currentWindow - 1 && msIntoCurrentWindow <= BRANCH_QR_GRACE_MS) {
    slotCode = 'OK_GRACE';
  }

  if (!slotCode) {
    return {
      valid: false,
      code: 'EXPIRED',
      branch,
      windowIndex,
      message: `This ${branch} QR code has expired (rotates every ${BRANCH_QR_ROTATION_SECONDS} seconds). Please scan the live QR on the Store Kiosk.`
    };
  }

  if (opts?.expectedBranch && opts.expectedBranch.trim().toLowerCase() !== branch.toLowerCase()) {
    return {
      valid: false,
      code: 'BRANCH_MISMATCH',
      branch,
      windowIndex,
      message: `Scanned QR belongs to ${branch}, not ${opts.expectedBranch}. Switch your branch or scan the ${opts.expectedBranch} Kiosk QR.`
    };
  }

  return {
    valid: true,
    code: slotCode,
    branch,
    windowIndex,
    message: `Verified ${branch} Kiosk QR.`
  };
}

export function buildEmployeeQrPayload(empId: string): string {
  const cleanId = empId.trim().toUpperCase();
  const sig = computeQrSignature(`EMP|v1|${cleanId}`);
  return `CALLE-EMP-QR|v1|${cleanId}|${sig}`;
}

export interface EmployeeQrVerificationResult {
  valid: boolean;
  empId?: string;
  message: string;
}

export function verifyEmployeeQrPayload(raw: string): EmployeeQrVerificationResult {
  const trimmed = raw.trim();
  const parts = trimmed.split('|');
  if (parts.length !== 4 || parts[0] !== 'CALLE-EMP-QR' || parts[1] !== 'v1') {
    return {
      valid: false,
      message: 'Unrecognized QR code. Please scan an official Calle Cafe Employee Company ID QR badge.'
    };
  }

  const empId = parts[2].trim().toUpperCase();
  const providedSig = parts[3].trim().toUpperCase();
  if (!empId) {
    return {
      valid: false,
      message: 'Employee ID missing from QR code.'
    };
  }

  const expectedSig = computeQrSignature(`EMP|v1|${empId}`);
  if (providedSig !== expectedSig) {
    return {
      valid: false,
      message: 'Invalid or tampered Employee ID QR badge.'
    };
  }

  return {
    valid: true,
    empId,
    message: `Verified Employee ID ${empId}.`
  };
}
