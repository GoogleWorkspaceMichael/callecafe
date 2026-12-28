export type WriteAction = 'POST' | 'PATCH' | 'DELETE';

export interface WriteCommand<TPayload = Record<string, unknown>> {
  action: WriteAction;
  supabaseTable: string;
  auditTable: string;
  payload: TPayload | null;
  matchField?: string;
  matchValue?: string | number | null;
}

export interface WriteResult {
  success: boolean;
  source: string;
  error?: string;
  queuedOffline?: boolean;
}

/** Read-only contract — Analytics & Charts ONLY depend on this (ISP) */
export interface IDataReader {
  select<T>(table: string, query?: string): Promise<T[]>;
}

/** Write-only contract — All writers honor this exact signature (LSP) */
export interface IDataWriter {
  readonly name: string;
  write<TPayload>(command: WriteCommand<TPayload>): Promise<WriteResult>;
}

export interface ICryptoService {
  encryptName(plainText: string): string;
  decryptName(cipherText: string): string;
  resolvePlain(cipherText: string): Promise<string>;
  doubleEncryptId(empId: string): string;
  hashSecret(raw: string): Promise<string>;
}

export interface IStorageUploader {
  uploadDataUrl(bucket: string, path: string, dataUrl: string): Promise<string>;
}

export interface IMediaCapture {
  capturePhoto(): Promise<string | null>;
}

export interface IGeolocationService {
  getCurrentCoordinates(): Promise<{ lat: number; lng: number; accuracy: number } | null>;
  startWarmUp?(): () => void;
}
