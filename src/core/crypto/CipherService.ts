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

  public async completeSecuritySetup(question: string, answer: string): Promise<void> {
    if (!this.remote) throw new Error('Supabase session required.');
    const { error } = await this.remote.functions.invoke('crypto-proxy', {
      body: { action: 'completeSetup', question, answer }
    });
    if (error) throw new Error(error.message);
  }

  public async provisionStaff(input: {
    emp_id: string;
    name: string;
    role: string;
    branch: string;
    rate: number;
  }): Promise<{ email: string; temporary_password: string }> {
    if (!this.remote) throw new Error('Supabase session required.');
    const { data, error } = await this.remote.functions.invoke('crypto-proxy', {
      body: { action: 'provisionStaff', ...input }
    });
    if (error) throw new Error(error.message);
    const payload = data as { email?: string; temporary_password?: string } | null;
    if (!payload?.email || !payload.temporary_password) {
      throw new Error('Staff provisioning did not return a one-time password.');
    }
    return { email: payload.email, temporary_password: payload.temporary_password };
  }

  private encode(value: string): string {
    const reversed = value.split('').reverse().join('');
    const tagged = `${reversed}::${this.secretKey}`;
    return `ENC-${toBase64(tagged).split('').reverse().join('')}`;
  }

  private decode(cipherText: string): string {
    try {
      const payload = cipherText.slice(4).split('').reverse().join('');
      const decoded = fromBase64(payload);
      const suffix = `::${this.secretKey}`;
      if (!decoded.endsWith(suffix)) return '[Protected Name]';
      return decoded.slice(0, -suffix.length).split('').reverse().join('');
    } catch {
      return cipherText;
    }
  }

  private async remoteAction(action: string, value: string): Promise<string> {
    if (!this.remote) throw new Error('Supabase client is not configured.');
    const { data, error } = await this.remote.functions.invoke('crypto-proxy', {
      body: { action, value }
    });
    if (error) throw new Error(error.message);
    const result = (data as { result?: string } | null)?.result;
    if (typeof result !== 'string') throw new Error('Crypto proxy returned an empty result.');
    return result;
  }
}
