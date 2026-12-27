// Supabase Edge Function: server-side crypto + auth onboarding/recovery + staff provisioning.
// Deploy: supabase functions deploy crypto-proxy --no-verify-jwt
// Secret: supabase secrets set APP_SECRET_KEY=your-strong-random-server-secret
//
// Pre-auth actions (safe strictly-scoped lookups/claims; no secrets or PII leaked):
//   { action: 'checkFirstTimeStatus', emp_id: string }
//   { action: 'claimFirstTimeAccount', emp_id: string, password: string, question: string, answer: string }
//   { action: 'lookupRecoveryQuestion', emp_id: string }
//   { action: 'resetPasswordWithAnswer', emp_id: string, answer: string, new_password: string }
//
// Authenticated actions (valid Supabase Auth JWT required):
//   { action: 'encryptName' | 'decryptName' | 'doubleEncryptId', value: string }
//   { action: 'completeSetup', question: string, answer: string }
//   { action: 'saveReferencePhoto', photo_path: string }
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

const decodeOnce = (cipher: string, key: string): string | null => {
  if (!cipher.startsWith('ENC-')) return cipher;
  try {
    const binary = atob(cipher.slice(4).split('').reverse().join(''));
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const decoded = new TextDecoder().decode(bytes);
    const v7Suffix = `::${key}`;
    if (decoded.endsWith(v7Suffix)) {
      return decoded.slice(0, -v7Suffix.length).split('').reverse().join('');
    }
    if (decoded.endsWith(key)) {
      return decoded.slice(0, -key.length);
    }
    return null;
  } catch {
    return null;
  }
};

const decode = (cipher: string, key: string): string => {
  if (!cipher.startsWith('ENC-')) return cipher;
  const first = decodeOnce(cipher, key);
  if (first === null) return '[Protected Name]';
  if (first.startsWith('ENC-')) {
    const second = decodeOnce(first, key);
    return second === null ? '[Protected Name]' : second;
  }
  return first;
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

const normalizeEmpId = (raw: unknown): string => String(raw ?? '').trim().toUpperCase();
const emailForEmp = (empId: string): string => `${empId.trim().toLowerCase()}@callecafe.local`;

const ensureAuthUserWithPassword = async (
  admin: ReturnType<typeof createClient>,
  empId: string,
  existingAuthUid: string | null,
  password: string
): Promise<string> => {
  if (existingAuthUid) {
    const { error } = await admin.auth.admin.updateUserById(existingAuthUid, {
      password,
      email_confirm: true
    });
    if (error) throw new Error(error.message);
    return existingAuthUid;
  }

  const email = emailForEmp(empId);
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true
  });
  if (!createError && created?.user) {
    return created.user.id;
  }

  // Fallback: auth user may already exist with this email without staff.auth_user_id linked.
  const { data: listData, error: listErr } = await admin.auth.admin.listUsers({ perPage: 1000 });
  if (listErr) throw new Error(createError?.message ?? listErr.message);
  const match = listData.users.find((u) => (u.email ?? '').toLowerCase() === email.toLowerCase());
  if (!match) throw new Error(createError?.message ?? 'Could not create auth user.');
  const { error: updErr } = await admin.auth.admin.updateUserById(match.id, { password, email_confirm: true });
  if (updErr) throw new Error(updErr.message);
  return match.id;
};

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: corsHeaders });
  if (!APP_SECRET_KEY || !SERVICE_ROLE_KEY) return json({ error: 'Server secret not configured' }, 500);

  const body = await req.json();
  const action = body?.action;
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

  // --------------------------------------------------------------------------
  // PRE-AUTH ACTIONS (strictly scoped, never expose hashes or sensitive PII)
  // --------------------------------------------------------------------------
  if (action === 'checkFirstTimeStatus') {
    const empId = normalizeEmpId(body.emp_id);
    if (!empId) return json({ status: 'NOT_FOUND' });

    const { data: staff } = await admin
      .from('staff')
      .select('emp_id, is_setup_complete, is_locked, account_status')
      .ilike('emp_id', empId)
      .maybeSingle();

    if (!staff) return json({ status: 'NOT_FOUND' });
    if (staff.is_locked) return json({ status: 'LOCKED', emp_id: staff.emp_id });
    if (!staff.is_setup_complete) return json({ status: 'NEEDS_SETUP', emp_id: staff.emp_id });
    return json({ status: 'READY', emp_id: staff.emp_id });
  }

  if (action === 'claimFirstTimeAccount') {
    const empId = normalizeEmpId(body.emp_id);
    const password = typeof body.password === 'string' ? body.password : '';
    const question = typeof body.question === 'string' ? body.question.trim() : '';
    const answer = typeof body.answer === 'string' ? body.answer.trim().toLowerCase() : '';

    if (!empId || password.length < 6 || !question || !answer) {
      return json({ error: 'Employee ID, 6+ char password, security question, and answer are required.' }, 400);
    }

    const { data: staff } = await admin
      .from('staff')
      .select('emp_id, auth_user_id, is_setup_complete, is_locked')
      .ilike('emp_id', empId)
      .maybeSingle();

    if (!staff) return json({ error: 'Employee ID not found.' }, 404);
    if (staff.is_locked) return json({ error: 'Account is locked. HR SECURITY_UNLOCK required.' }, 403);
    if (staff.is_setup_complete) return json({ error: 'Account is already registered. Please sign in or use Forgot password.' }, 409);

    try {
      const authUserId = await ensureAuthUserWithPassword(admin, staff.emp_id, staff.auth_user_id, password);
      const security_answer_hash = await sha256Hex(answer, APP_SECRET_KEY);

      const { error: secretError } = await admin.from('staff_secrets').upsert({
        emp_id: staff.emp_id,
        security_answer_hash,
        updated_at: new Date().toISOString()
      });
      if (secretError) return json({ error: secretError.message }, 400);

      const { error: updateError } = await admin.from('staff').update({
        auth_user_id: authUserId,
        security_question: question,
        is_setup_complete: true
      }).eq('emp_id', staff.emp_id).eq('is_setup_complete', false);
      if (updateError) return json({ error: updateError.message }, 400);

      return json({ result: 'ok', emp_id: staff.emp_id, email: emailForEmp(staff.emp_id) });
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Account activation failed.' }, 400);
    }
  }

  if (action === 'lookupRecoveryQuestion') {
    const empId = normalizeEmpId(body.emp_id);
    if (!empId) return json({ status: 'INVALID', message: 'Please enter your Employee ID.' });

    const { data: staff } = await admin
      .from('staff')
      .select('emp_id, security_question, is_setup_complete, is_locked')
      .ilike('emp_id', empId)
      .maybeSingle();

    if (!staff) return json({ status: 'INVALID', message: 'Employee ID not found.' });
    if (staff.is_locked) {
      return json({ status: 'LOCKED', emp_id: staff.emp_id, message: 'This account is locked. HR SECURITY_UNLOCK required.' });
    }
    if (!staff.is_setup_complete) {
      return json({ status: 'NEEDS_SETUP', emp_id: staff.emp_id });
    }
    if (!staff.security_question) {
      return json({ status: 'INVALID', message: 'No security question registered yet. Contact HR to unlock/reset your account.' });
    }
    return json({ status: 'OK', emp_id: staff.emp_id, securityQuestion: staff.security_question });
  }

  if (action === 'resetPasswordWithAnswer') {
    const empId = normalizeEmpId(body.emp_id);
    const answer = typeof body.answer === 'string' ? body.answer.trim().toLowerCase() : '';
    const newPassword = typeof body.new_password === 'string' ? body.new_password : '';

    if (!empId || !answer || newPassword.length < 6) {
      return json({ ok: false, message: 'Employee ID, security answer, and 6+ char new password are required.' }, 400);
    }

    const { data: staff } = await admin
      .from('staff')
      .select('emp_id, auth_user_id, is_setup_complete, is_locked')
      .ilike('emp_id', empId)
      .maybeSingle();

    if (!staff) return json({ ok: false, message: 'Employee ID not found.' }, 404);
    if (staff.is_locked) return json({ ok: false, locked: true, message: 'Account is locked. HR SECURITY_UNLOCK required.' }, 403);
    if (!staff.is_setup_complete) return json({ ok: false, message: 'Account has not completed first-time setup yet.' }, 400);

    const { data: secret } = await admin
      .from('staff_secrets')
      .select('security_answer_hash')
      .eq('emp_id', staff.emp_id)
      .maybeSingle();

    if (!secret?.security_answer_hash) {
      return json({ ok: false, message: 'No security answer is saved for this account. Contact HR for recovery.' }, 400);
    }

    const providedHash = await sha256Hex(answer, APP_SECRET_KEY);
    if (providedHash !== secret.security_answer_hash) {
      return json({ ok: false, message: 'Incorrect security answer.' }, 401);
    }

    try {
      const authUserId = await ensureAuthUserWithPassword(admin, staff.emp_id, staff.auth_user_id, newPassword);
      if (authUserId !== staff.auth_user_id) {
        await admin.from('staff').update({ auth_user_id: authUserId }).eq('emp_id', staff.emp_id);
      }
      return json({ ok: true, emp_id: staff.emp_id });
    } catch (err) {
      return json({ ok: false, message: err instanceof Error ? err.message : 'Password reset failed.' }, 400);
    }
  }

  // --------------------------------------------------------------------------
  // AUTHENTICATED ACTIONS (valid Supabase Auth JWT required)
  // --------------------------------------------------------------------------
  const authHeader = req.headers.get('Authorization') ?? '';
  const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authHeader } }
  });
  const { data: userData, error: authError } = await supabase.auth.getUser();
  if (authError || !userData?.user) return json({ error: 'Unauthorized' }, 401);

  if (action === 'encryptName' || action === 'decryptName' || action === 'doubleEncryptId') {
    if (typeof body.value !== 'string') return json({ error: 'Invalid payload' }, 400);
    const value = body.value as string;
    let result = '';
    if (action === 'encryptName') result = value.startsWith('ENC-') ? value : encode(value, APP_SECRET_KEY);
    else if (action === 'decryptName') result = decode(value, APP_SECRET_KEY);
    else result = encode(encode(value, APP_SECRET_KEY), APP_SECRET_KEY);
    return json({ result });
  }

  if (action === 'saveReferencePhoto') {
    const photoPath = typeof body.photo_path === 'string' ? body.photo_path.trim() : '';
    if (!photoPath || !photoPath.startsWith(`${userData.user.id}/`)) {
      return json({ error: 'Invalid photo path' }, 400);
    }
    const { data: staff, error: staffError } = await admin
      .from('staff')
      .select('emp_id')
      .eq('auth_user_id', userData.user.id)
      .maybeSingle();
    if (staffError || !staff) return json({ error: 'Staff record not linked' }, 403);

    const { error: updateError } = await admin
      .from('staff')
      .update({ reference_photo: photoPath })
      .eq('emp_id', staff.emp_id);
    if (updateError) return json({ error: updateError.message }, 400);
    return json({ result: 'ok' });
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

    const email = emailForEmp(empId);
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