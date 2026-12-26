import type { SupabaseClient } from '@supabase/supabase-js';
import type { IStorageUploader } from '../interfaces/IDataIO';

const BUCKET = 'verification_photos';
const DEFAULT_SIGNED_TTL_SECONDS = 60;

/**
 * Private Storage adapter for `verification_photos` (no public URLs).
 * Files are uploaded under `${authUserId}/${path}` to match RLS policy `vphotos_insert_own`,
 * and retrieved only via short-lived signed URLs (60s default).
 */
export class PrivatePhotoStorage implements IStorageUploader {
  constructor(private readonly client: SupabaseClient) {}

  public async uploadDataUrl(bucket: string = BUCKET, path: string, dataUrl: string): Promise<string> {
    const { data: authData } = await this.client.auth.getUser();
    const uid = authData.user?.id;
    if (!uid) throw new Error('Authenticated Supabase session required to upload verification photos.');

    const res = await fetch(dataUrl);
    const blob = await res.blob();
    const scopedPath = path.startsWith(`${uid}/`) ? path : `${uid}/${path}`;

    const { error } = await this.client.storage.from(bucket).upload(scopedPath, blob, {
      contentType: blob.type || 'image/jpeg',
      upsert: false
    });
    if (error) throw new Error(`Photo upload failed: ${error.message}`);
    return scopedPath;
  }

  public async createSignedUrl(path: string, expiresInSeconds = DEFAULT_SIGNED_TTL_SECONDS): Promise<string> {
    const { data, error } = await this.client.storage
      .from(BUCKET)
      .createSignedUrl(path, expiresInSeconds);
    if (error || !data?.signedUrl) throw new Error(`Signed URL failed: ${error?.message ?? 'Unknown error'}`);
    return data.signedUrl;
  }
}
