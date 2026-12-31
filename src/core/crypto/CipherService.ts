import type { SupabaseClient } from '@supabase/supabase-js';
import type { ICryptoService } from '../interfaces/IDataIO';

const toBase64 = (value: string): string => {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  bytes.forEach((b) => { binary += String.fromCharCode(b); });
  return btoa(binary);
};

const fromBase64 = (b64: string): string => {
  const binary = atob(b64);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
};

/**
 * Demo mode hashes and encrypts locally with DEMO_CIPHER_KEY.
 * Live mode calls the crypto-proxy Edge Function so APP_SECRET_KEY stays on the server.
 */
export class CipherService implements ICryptoService {
  private readonly plainCache = new Map<string, string>();
  private refreshInFlight: Promise<string | null> | null = null;

  constructor(
    private readonly secretKey: string,
    private readonly remote: SupabaseClient | null = null
  ) {}

  public encryptName(plainText: string): string {
    if (!plainText || plainText.startsWith('ENC-')) return plainText;
    if (!this.secretKey) {
      throw new Error('Live mode encrypts names on the server. Use encryptForStorage().');
    }
    return this.encode(plainText);
  }

  public async encryptForStorage(plainText: string): Promise<string> {
    if (!plainText || plainText.startsWith('ENC-')) return plainText;
    if (this.secretKey) return this.encode(plainText);
    return this.remoteAction('encryptName', plainText);
  }

  public decryptName(cipherText: string): string {
    if (!cipherText || !cipherText.startsWith('ENC-')) return cipherText ?? '';
    const cached = this.plainCache.get(cipherText);
    if (cached) return cached;
    if (!this.secretKey) return '…';
    const plain = this.decode(cipherText);
    this.plainCache.set(cipherText, plain);
    return plain;
  }

  public async resolvePlain(cipherText: string): Promise<string> {
    if (!cipherText || !cipherText.startsWith('ENC-')) return cipherText ?? '';
    const cached = this.plainCache.get(cipherText);
    if (cached) return cached;
    if (this.secretKey) return this.decryptName(cipherText);
    const plain = await this.remoteAction('decryptName', cipherText);
    this.plainCache.set(cipherText, plain);
    return plain;
  }

  public doubleEncryptId(empId: string): string {
    if (!this.secretKey) throw new Error('Live mode protects IDs on the server. Use protectId().');
    return this.encode(this.encode(empId));
  }

  public async protectId(empId: string): Promise<string> {
    if (this.secretKey) return this.doubleEncryptId(empId);
    return this.remoteAction('doubleEncryptId', empId);
  }

  public async hashSecret(raw: string): Promise<string> {
    if (!this.secretKey) {
      throw new Error('Live mode hashes secrets on the server.');
    }
    const input = `${raw}${this.secretKey}`;
    const data = new TextEncoder().encode(input);
    const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  /**
   * Returns a non-expired Supabase access token, transparently refreshing once if expired
   * or expiring within 30 seconds. Deduplicates concurrent refresh calls.
   */
  public async getValidAccessToken(forceRefresh = false): Promise<string | null> {
    if (!this.remote) return null;
    if (!forceRefresh) {
      const { data } = await this.remote.auth.getSession();
      const session = data.session;
      if (session?.access_token) {
        const expiresAtMs = typeof session.expires_at === 'number' ? session.expires_at * 1000 : 0;
        if (!expiresAtMs || expiresAtMs > Date.now() + 30_000) {
          return session.access_token;
        }
      } else {
        return null;
      }
    }

    if (!this.refreshInFlight) {
      this.refreshInFlight = this.remote.auth
        .refreshSession()
        .then(({ data, error }) => {
          if (error || !data.session?.access_token) return null;
          return data.session.access_token;
        })
        .catch(() => null)
        .finally(() => {
          this.refreshInFlight = null;
        });
    }
    return this.refreshInFlight;
  }

  private async postJson<T>(url: string, body: Record<string, unknown>, authenticated: boolean): Promise<{ ok: boolean; status: number; data: T }> {
    const send = async (token: string | null): Promise<{ ok: boolean; status: number; data: T }> => {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (authenticated && token) {
        headers.Authorization = `Bearer ${token}`;
      }
      const response = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body)
      });
      let payload: unknown = {};
      try {
        payload = await response.json();
      } catch {
        payload = {};
      }
      return { ok: response.ok, status: response.status, data: payload as T };
    };

    if (!authenticated) {
      return send(null);
    }

    const token = await this.getValidAccessToken(false);
    if (!token && this.remote) {
      return {
        ok: false,
        status: 401,
        data: { error: 'Unauthorized: Invalid or expired session.' } as T
      };
    }

    const first = await send(token);
    if (first.status === 401 && this.remote) {
      const freshToken = await this.getValidAccessToken(true);
      if (freshToken && freshToken !== token) {
        return send(freshToken);
      }
    }
    return first;
  }

  public async checkFirstTimeStatus(empId: string): Promise<{ status: 'NEEDS_SETUP' | 'READY' | 'LOCKED' | 'NOT_FOUND' | 'ERROR'; emp_id?: string; error?: string }> {
    const res = await this.postJson<{ status: 'NEEDS_SETUP' | 'READY' | 'LOCKED' | 'NOT_FOUND' | 'ERROR'; emp_id?: string; error?: string }>(
      '/api/auth/check-status',
      { emp_id: empId },
      false
    );
    if (!res.ok && res.data?.error) {
      return { status: 'ERROR', error: res.data.error };
    }
    return res.data;
  }

  public async claimFirstTimeAccount(input: {
    emp_id: string;
    password: string;
    question: string;
    answer: string;
    contact_number?: string;
    personal_email?: string;
    birthdate?: string;
    emergency_contact_name?: string;
    emergency_contact_relation?: string;
    emergency_contact_phone?: string;
    sss_number?: string | null;
    philhealth_number?: string | null;
    pagibig_number?: string | null;
    tin_number?: string | null;
  }): Promise<{ emp_id: string; email: string }> {
    const res = await this.postJson<{ emp_id?: string; email?: string; error?: string }>(
      '/api/auth/claim-account',
      input,
      false
    );
    if (!res.ok || !res.data?.emp_id || !res.data.email) {
      throw new Error(res.data?.error ?? 'Could not activate account.');
    }
    return { emp_id: res.data.emp_id, email: res.data.email };
  }

  public async loginWithOwnerPin(pin: string): Promise<{
    ok: boolean;
    emp_id?: string;
    email?: string;
    access_token?: string;
    refresh_token?: string;
    error?: string;
  }> {
    const res = await this.postJson<{
      ok?: boolean;
      emp_id?: string;
      email?: string;
      access_token?: string;
      refresh_token?: string;
      error?: string;
    }>('/api/auth/owner-pin', { pin }, false);
    return {
      ok: Boolean(res.ok && res.data?.ok),
      emp_id: res.data?.emp_id,
      email: res.data?.email,
      access_token: res.data?.access_token,
      refresh_token: res.data?.refresh_token,
      error: res.data?.error ?? (res.ok ? undefined : 'Invalid Owner PIN.')
    };
  }

  public async updateOwnerPin(currentPin: string, newPin: string): Promise<{ ok: boolean; error?: string }> {
    if (!this.remote) throw new Error('Supabase session required.');
    const res = await this.postJson<{ ok?: boolean; error?: string }>(
      '/api/auth/owner-pin/update',
      { current_pin: currentPin, new_pin: newPin },
      true
    );
    return { ok: Boolean(res.ok && res.data?.ok), error: res.data?.error };
  }

  public async lookupRecoveryQuestion(empId: string): Promise<
    | { status: 'OK'; emp_id: string; securityQuestion: string }
    | { status: 'NEEDS_SETUP'; emp_id: string }
    | { status: 'LOCKED'; emp_id: string; message: string }
    | { status: 'INVALID'; message: string }
  > {
    const res = await this.postJson<
      | { status: 'OK'; emp_id: string; securityQuestion: string }
      | { status: 'NEEDS_SETUP'; emp_id: string }
      | { status: 'LOCKED'; emp_id: string; message: string }
      | { status: 'INVALID'; message: string }
    >('/api/auth/recovery-question', { emp_id: empId }, false);
    if (!res.ok && (!res.data || !('status' in res.data))) {
      return { status: 'INVALID', message: 'Unable to look up recovery question.' };
    }
    return res.data;
  }

  public async resetPasswordWithAnswer(input: {
    emp_id: string;
    answer: string;
    new_password: string;
  }): Promise<{ ok: boolean; locked?: boolean; remainingAttempts?: number; message?: string }> {
    const res = await this.postJson<{ ok?: boolean; locked?: boolean; remainingAttempts?: number; message?: string }>(
      '/api/auth/reset-password',
      input,
      false
    );
    return {
      ok: Boolean(res.ok && res.data?.ok),
      locked: res.data?.locked,
      remainingAttempts: res.data?.remainingAttempts,
      message: res.data?.message
    };
  }

  public async requestSecurityUnlock(empId: string): Promise<{ ok: boolean; message: string }> {
    const res = await this.postJson<{ ok?: boolean; message?: string }>(
      '/api/auth/request-unlock',
      { emp_id: empId },
      false
    );
    return {
      ok: Boolean(res.ok && res.data?.ok),
      message: res.data?.message ?? 'Could not submit unlock request.'
    };
  }

  public async saveReferencePhoto(photoPath: string): Promise<void> {
    if (!this.remote) throw new Error('Supabase session required.');
    const res = await this.postJson<{ result?: string; error?: string }>(
      '/api/auth/save-photo-path',
      { photo_path: photoPath },
      true
    );
    if (!res.ok) throw new Error(res.data?.error ?? 'Could not save reference photo.');
  }

  public async updatePersonalProfile(input: {
    birthdate?: string | null;
    contact_number?: string | null;
    personal_email?: string | null;
    emergency_contact_name?: string | null;
    emergency_contact_relation?: string | null;
    emergency_contact_phone?: string | null;
  }): Promise<{ ok: boolean; error?: string }> {
    if (!this.remote) throw new Error('Supabase session required.');
    const res = await this.postJson<{ ok?: boolean; error?: string }>(
      '/api/profile/update-personal',
      input,
      true
    );
    return {
      ok: Boolean(res.ok && res.data?.ok),
      error: res.data?.error ?? (res.ok ? undefined : 'Could not update personal details.')
    };
  }

  public async completeSecuritySetup(
    question: string,
    answer: string,
    profile?: {
      contact_number?: string;
      personal_email?: string;
      birthdate?: string;
      emergency_contact_name?: string;
      emergency_contact_relation?: string;
      emergency_contact_phone?: string;
      sss_number?: string | null;
      philhealth_number?: string | null;
      pagibig_number?: string | null;
      tin_number?: string | null;
    }
  ): Promise<void> {
    if (!this.remote) throw new Error('Supabase session required.');
    const res = await this.postJson<{ result?: string; error?: string }>(
      '/api/auth/complete-setup',
      { question, answer, ...profile },
      true
    );
    if (!res.ok) throw new Error(res.data?.error ?? 'Could not complete security setup.');
  }

  public async provisionStaff(input: {
    emp_id: string;
    name: string;
    first_name?: string | null;
    middle_name?: string | null;
    last_name?: string | null;
    role: string;
    branch: string;
    rate: number;
    type?: 'Regular' | 'Part-Time';
    restriction?: string;
    sss_number?: string | null;
    philhealth_number?: string | null;
    pagibig_number?: string | null;
    tin_number?: string | null;
  }): Promise<{ email: string; temporary_password: string }> {
    if (!this.remote) throw new Error('Supabase session required.');
    const res = await this.postJson<{ email?: string; temporary_password?: string; error?: string }>(
      '/api/staff/provision',
      input,
      true
    );
    if (!res.ok || !res.data?.email || !res.data.temporary_password) {
      throw new Error(res.data?.error ?? 'Staff provisioning did not return a one-time password.');
    }
    return { email: res.data.email, temporary_password: res.data.temporary_password };
  }

  private encode(value: string): string {
    const reversed = value.split('').reverse().join('');
    const tagged = `${reversed}::${this.secretKey}`;
    return `ENC-${toBase64(tagged).split('').reverse().join('')}`;
  }

  private decodeOnce(cipherText: string): string | null {
    try {
      const payload = cipherText.slice(4).split('').reverse().join('');
      const decoded = fromBase64(payload);
      // 1. V7.0 format: reverse(plainText) + "::" + secretKey
      const v7Suffix = `::${this.secretKey}`;
      if (decoded.endsWith(v7Suffix)) {
        return decoded.slice(0, -v7Suffix.length).split('').reverse().join('');
      }
      // 2. Legacy callecafe.txt format: plainText + secretKey
      if (decoded.endsWith(this.secretKey)) {
        return decoded.slice(0, -this.secretKey.length);
      }
      return null;
    } catch {
      return null;
    }
  }

  private decode(cipherText: string): string {
    const first = this.decodeOnce(cipherText);
    if (first === null) return '[Protected Name]';
    if (first.startsWith('ENC-')) {
      const second = this.decodeOnce(first);
      return second === null ? '[Protected Name]' : second;
    }
    return first;
  }

  private async remoteAction(action: string, value: string): Promise<string> {
    if (!this.remote) throw new Error('Supabase client is not configured.');
    const res = await this.postJson<{ result?: string; error?: string }>(
      '/api/crypto/action',
      { action, value },
      true
    );
    if (!res.ok || typeof res.data?.result !== 'string') {
      const err = new Error(res.data?.error ?? 'Server crypto request failed.') as Error & { status?: number };
      err.status = res.status;
      throw err;
    }
    return res.data.result;
  }
}
