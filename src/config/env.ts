const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** Demo-only cipher key. Live mode never ships APP_SECRET_KEY to the browser. */
export const DEMO_CIPHER_KEY = 'calle-cafe-demo-only';

export const ENV = {
  SUPABASE_URL: url?.trim() ?? '',
  SUPABASE_ANON_KEY: anonKey?.trim() ?? '',
  IS_DEMO_MODE: !url?.trim() || !anonKey?.trim()
} as const;
