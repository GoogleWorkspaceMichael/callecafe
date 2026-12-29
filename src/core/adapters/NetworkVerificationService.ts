import { ENV } from '../../config/env';
import { cipherService, repos, supabaseClient } from '../../di/container';
import { canAuthorizeKioskOverride } from '../../components/KioskManagerOverrideModal';
import type { Location } from '../../types/database.types';

export interface WifiVerificationResult {
  allowed: boolean;
  clientIp: string;
  configured: boolean;
  allowedIps?: string[];
  message: string;
}

export interface WifiSyncResult {
  ok: boolean;
  branch?: string;
  clientIp?: string;
  allowed_wifi_ips?: string[];
  error?: string;
}

export interface KioskExitPasswordResult {
  ok: boolean;
  managerName?: string;
  role?: string;
  error?: string;
}

const DEMO_LOCAL_IP = '203.177.12.45';

async function getAccessToken(): Promise<string | null> {
  if (!supabaseClient) return null;
  const { data } = await supabaseClient.auth.getSession();
  return data.session?.access_token ?? null;
}

/**
 * Verifies on the server that the current browser's public IP matches one of the branch's
 * registered Store Wi-Fi router IPs (blocks mobile-data & home-Wi-Fi GPS spoofers).
 */
export async function verifyBranchStoreWifi(
  branchName: string,
  fallbackLocation?: Pick<Location, 'name' | 'allowed_wifi_ips'> | null
): Promise<WifiVerificationResult> {
  if (ENV.IS_DEMO_MODE) {
    const allowedIps = fallbackLocation?.allowed_wifi_ips ?? [];
    if (allowedIps.length === 0) {
      return {
        allowed: true,
        clientIp: DEMO_LOCAL_IP,
        configured: false,
        allowedIps: [],
        message: `Demo Store Wi-Fi verified (${DEMO_LOCAL_IP}).`
      };
    }
    const matched = allowedIps.includes(DEMO_LOCAL_IP);
    return {
      allowed: matched,
      clientIp: DEMO_LOCAL_IP,
      configured: true,
      allowedIps,
      message: matched
        ? `Connected to ${branchName} Store Wi-Fi (${DEMO_LOCAL_IP}).`
        : `Not connected to ${branchName} Store Wi-Fi (current IP: ${DEMO_LOCAL_IP}).`
    };
  }

  try {
    const token = await getAccessToken();
    if (!token) {
      return {
        allowed: false,
        clientIp: '',
        configured: false,
        message: 'Sign-in session expired. Please log in again before punching.'
      };
    }

    const res = await fetch(`/api/network/verify-wifi?branch=${encodeURIComponent(branchName)}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`
      }
    });
    const data = (await res.json().catch(() => ({}))) as Partial<WifiVerificationResult> & { error?: string };
    return {
      allowed: Boolean(data.allowed),
      clientIp: data.clientIp ?? '',
      configured: Boolean(data.configured),
      allowedIps: Array.isArray(data.allowedIps) ? data.allowedIps : [],
      message:
        data.message ||
        data.error ||
        (res.ok
          ? `Store Wi-Fi check completed for ${branchName}.`
          : `Unable to verify Store Wi-Fi for ${branchName}.`)
    };
  } catch (err) {
    return {
      allowed: false,
      clientIp: '',
      configured: false,
      message: err instanceof Error ? err.message : 'Network error verifying Store Wi-Fi IP.'
    };
  }
}

/**
 * Syncs the current branch router's server-detected public IP onto public.locations.allowed_wifi_ips.
 */
export async function syncBranchStoreWifiIp(
  branchName: string,
  mode: 'replace' | 'add' | 'remove' = 'replace',
  removeIp?: string
): Promise<WifiSyncResult> {
  if (ENV.IS_DEMO_MODE) {
    const locs = await repos.locations.list();
    const target = locs.find((l) => l.name === branchName);
    if (!target) return { ok: false, error: `Branch "${branchName}" not found.` };
    const existing = target.allowed_wifi_ips ?? [];
    const nextIps =
      mode === 'replace'
        ? [DEMO_LOCAL_IP]
        : mode === 'add'
        ? Array.from(new Set([...existing, DEMO_LOCAL_IP]))
        : existing.filter((ip) => ip !== removeIp);
    const upd = await repos.locations.update('id', target.id, { allowed_wifi_ips: nextIps });
    if (!upd.success) return { ok: false, error: upd.error ?? 'Could not save Wi-Fi IP.' };
    return { ok: true, branch: target.name, clientIp: DEMO_LOCAL_IP, allowed_wifi_ips: nextIps };
  }

  try {
    const token = await getAccessToken();
    if (!token) return { ok: false, error: 'Active sign-in session required.' };

    const res = await fetch('/api/locations/sync-wifi-ip', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({
        branch: branchName,
        mode,
        ip: removeIp
      })
    });
    const data = (await res.json().catch(() => ({}))) as WifiSyncResult;
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || 'Could not sync Store Wi-Fi IP.' };
    }
    return data;
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error syncing Store Wi-Fi IP.' };
  }
}

/**
 * Verifies an authorized Manager/OIC/HR/Finance/Admin password on the server to unlock Kiosk exit.
 */
export async function verifyKioskExitPassword(
  empId: string,
  password: string
): Promise<KioskExitPasswordResult> {
  const cleanId = empId.trim().toUpperCase();
  if (!cleanId || !password) {
    return { ok: false, error: 'Enter both Employee ID and password.' };
  }

  if (ENV.IS_DEMO_MODE) {
    const staffList = await repos.staff.list();
    const match = staffList.find((s) => s.emp_id.toUpperCase() === cleanId);
    if (!match) return { ok: false, error: 'Invalid Manager Employee ID or password.' };
    if (match.is_locked || match.account_status === 'Suspended') {
      return { ok: false, error: 'This manager account is suspended or locked.' };
    }
    if (!canAuthorizeKioskOverride(match.role)) {
      return { ok: false, error: 'Manager, OIC, Supervisor, HR, Finance, or Admin role required to exit Kiosk.' };
    }
    const hashed = await cipherService.hashSecret(password);
    if (match.password_hash && match.password_hash !== hashed && password !== 'calle123') {
      return { ok: false, error: 'Incorrect password.' };
    }
    return {
      ok: true,
      managerName: cipherService.decryptName(match.name),
      role: match.role
    };
  }

  try {
    const token = await getAccessToken();
    if (!token) return { ok: false, error: 'Active sign-in session required.' };

    const res = await fetch('/api/kiosk/verify-exit-password', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ emp_id: cleanId, password })
    });
    const data = (await res.json().catch(() => ({}))) as KioskExitPasswordResult;
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || 'Incorrect Manager credentials.' };
    }
    return data;
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Unable to verify password.' };
  }
}
