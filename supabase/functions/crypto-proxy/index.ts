// Supabase Edge Function: server-side crypto + staff provisioning.
// Deploy: supabase functions deploy crypto-proxy
// Secret: supabase secrets set APP_SECRET_KEY=your-strong-random-server-secret
//
// QR login is intentionally not implemented.
// Actions:
//   { action: 'encryptName' | 'decryptName' | 'doubleEncryptId', value: string }
//   { action: 'completeSetup', question: string, answer: string }
//   { action: 'provisionStaff', emp_id, name, role, branch, rate }

import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const APP_SECRET_KEY = Deno.env.get('APP_SECRET_KEY') ?? '';
const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

// Browser calls from the app need these headers, or the request is blocked by CORS.
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

const encode = (value: string, key: string): string => {
  const reversed = value.split('').reverse().join('');
  const tagged = `${reversed}::${key}`;
  return `ENC-${btoa(tagged).split('').reverse().join('')}`;
};

const decode = (cipher: string, key: string): string => {
  if (!cipher.startsWith('ENC-')) return cipher;
  const decoded = atob(cipher.slice(4).split('').reverse().join(''));
  const suffix = `::${key}`;
  if (!decoded.endsWith(suffix)) return '[Protected Name]';
  return decoded.slice(0, -suffix.length).split('').reverse().join('');
};

const sha256Hex = async (raw: string, key: string): Promise<string> => {
  const data = new TextEncoder().encode(`${raw}${key}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...corsHeaders } });

const tempPassword = (): string => {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replace(/[^a-zA-Z0-9]/g, '').slice(0, 20);
};

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: corsHeaders });
  if (!APP_SECRET_KEY || !SERVICE_ROLE_KEY) return json({ error: 'Server secret not configured' }, 500);

  const authHeader = req.headers.get('Authorization') ?? '';
  const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authHeader } }
  });
  const { data: userData, error: authError } = await supabase.auth.getUser();
  if (authError || !userData?.user) return json({ error: 'Unauthorized' }, 401);

  const body = await req.json();
  const action = body?.action;
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

  if (action === 'encryptName' || action === 'decryptName' || action === 'doubleEncryptId') {
    if (typeof body.value !== 'string') return json({ error: 'Invalid payload' }, 400);
    const value = body.value as string;
    let result = '';
    if (action === 'encryptName') result = value.startsWith('ENC-') ? value : encode(value, APP_SECRET_KEY);
    else if (action === 'decryptName') result = decode(value, APP_SECRET_KEY);
    else result = encode(encode(value, APP_SECRET_KEY), APP_SECRET_KEY);
    return json({ result });
  }

  if (action === 'completeSetup') {
    if (typeof body.question !== 'string' || typeof body.answer !== 'string') {
      return json({ error: 'Invalid payload' }, 400);
    }
    const { data: staff, error: staffError } = await admin
      .from('staff')
      .select('emp_id')
      .eq('auth_user_id', userData.user.id)
      .maybeSingle();
    if (staffError || !staff) return json({ error: 'Staff record not linked' }, 403);

    const security_answer_hash = await sha256Hex(body.answer.trim().toLowerCase(), APP_SECRET_KEY);
    const { error: secretError } = await admin.from('staff_secrets').upsert({
      emp_id: staff.emp_id,
      security_answer_hash,
      updated_at: new Date().toISOString()
    });
    if (secretError) return json({ error: secretError.message }, 400);

    const { error: updateError } = await admin.from('staff').update({
      security_question: body.question,
      is_setup_complete: true
    }).eq('emp_id', staff.emp_id);
    if (updateError) return json({ error: updateError.message }, 400);
    return json({ result: 'ok' });
  }

  if (action === 'provisionStaff') {
    const { data: caller } = await admin
      .from('staff')
      .select('role')
      .eq('auth_user_id', userData.user.id)
      .maybeSingle();
    if (!caller || !['Admin', 'HR'].includes(caller.role)) return json({ error: 'HR or Admin only' }, 403);

    const empId = String(body.emp_id ?? '').trim();
    const name = String(body.name ?? '').trim();
    const role = String(body.role ?? 'Barista');
    const branch = String(body.branch ?? '');
    const rate = Number(body.rate ?? 0);
    if (!empId || !name || !branch) return json({ error: 'Invalid payload' }, 400);

    const email = `${empId.toLowerCase()}@callecafe.local`;
    const temporary_password = tempPassword();
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email,
      password: temporary_password,
      email_confirm: true
    });
    if (createError || !created.user) return json({ error: createError?.message ?? 'Auth user failed' }, 400);

    const { error: insertError } = await admin.from('staff').insert({
      emp_id: empId,
      auth_user_id: created.user.id,
      name: encode(name, APP_SECRET_KEY),
      role,
      secondary_roles: [],
      branch,
      pay_type: 'Hourly',
      rate: Number.isFinite(rate) ? rate : 0,
      allowance: 0,
      type: 'Regular',
      availability: {},
      pto_balance: 5,
      manager_id: 'CC-001',
      restriction: 'None',
      hire_date: new Date().toISOString().slice(0, 10),
      reference_photo: null,
      security_question: null,
      trusted_devices: [],
      is_setup_complete: false,
      is_locked: false,
      strikes: 0,
      hustle_badges: 0,
      account_status: 'Active'
    });
    if (insertError) {
      await admin.auth.admin.deleteUser(created.user.id);
      return json({ error: insertError.message }, 400);
    }

    return json({ result: 'ok', email, temporary_password });
  }

  return json({ error: 'Unknown action' }, 400);
});