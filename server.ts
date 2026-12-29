import { createHash, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { Request, Response } from 'express';
import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MAX_RECOVERY_ATTEMPTS = 3;

const getConfig = () => ({
  supabaseUrl: (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim(),
  anonKey: (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '').trim(),
  serviceRoleKey: (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim(),
  appSecretKey: (process.env.APP_SECRET_KEY || '').trim()
});

const getMissingSecrets = (opts: { needAppSecret?: boolean; needAnon?: boolean } = {}): string[] => {
  const cfg = getConfig();
  const missing: string[] = [];
  if (!cfg.supabaseUrl) missing.push('SUPABASE_URL (or VITE_SUPABASE_URL)');
  if (opts.needAnon && !cfg.anonKey) missing.push('VITE_SUPABASE_ANON_KEY');
  if (!cfg.serviceRoleKey) missing.push('SUPABASE_SERVICE_ROLE_KEY');
  if (opts.needAppSecret !== false && !cfg.appSecretKey) missing.push('APP_SECRET_KEY');
  return missing;
};

const createAdminClient = (): SupabaseClient => {
  const { supabaseUrl, serviceRoleKey } = getConfig();
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false }
  });
};

const encodeName = (value: string, key: string): string => {
  const reversed = value.split('').reverse().join('');
  const tagged = `${reversed}::${key}`;
  return `ENC-${Buffer.from(tagged, 'utf8').toString('base64').split('').reverse().join('')}`;
};

const decodeOnce = (cipher: string, key: string): string | null => {
  if (!cipher || !cipher.startsWith('ENC-')) return cipher || '';
  try {
    const b64 = cipher.slice(4).split('').reverse().join('');
    const decoded = Buffer.from(b64, 'base64').toString('utf8');
    // 1. V7.0 format: reverse(plainText) + "::" + APP_SECRET_KEY
    const v7Suffix = `::${key}`;
    if (decoded.endsWith(v7Suffix)) {
      return decoded.slice(0, -v7Suffix.length).split('').reverse().join('');
    }
    // 2. Legacy callecafe.txt format: plainText + APP_SECRET_KEY
    if (decoded.endsWith(key)) {
      return decoded.slice(0, -key.length);
    }
    return null;
  } catch {
    return null;
  }
};

const decodeName = (cipher: string, key: string): string => {
  if (!cipher || !cipher.startsWith('ENC-')) return cipher || '';
  const first = decodeOnce(cipher, key);
  if (first === null) return '[Protected Name]';
  // If value was double-encrypted (e.g. legacy/V7.0 anonymous grievance ID), unwrap one more layer.
  if (first.startsWith('ENC-')) {
    const second = decodeOnce(first, key);
    return second === null ? '[Protected Name]' : second;
  }
  return first;
};

const sha256Hex = (raw: string, key: string): string =>
  createHash('sha256').update(`${raw}${key}`).digest('hex');

const normalizeEmpId = (raw: unknown): string => String(raw ?? '').trim().toUpperCase();
const emailForEmp = (empId: string): string => `${empId.trim().toLowerCase()}@callecafe.local`;
const todayIso = (): string => new Date().toISOString().slice(0, 10);

const generateTempPassword = (): string =>
  randomBytes(16).toString('base64url').slice(0, 20);

const isValidEmpId = (empId: string): boolean =>
  empId.length >= 2 && empId.length <= 40 && /^[A-Z0-9_-]+$/.test(empId);

const recoveryFailures = new Map<string, number>();
const kioskExitFailures = new Map<string, { count: number; resetAt: number }>();
const KIOSK_EXIT_MAX_ATTEMPTS = 5;
const KIOSK_EXIT_WINDOW_MS = 5 * 60_000;

const ensureAuthUserWithPassword = async (
  admin: SupabaseClient,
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

  const { data: listData, error: listError } = await admin.auth.admin.listUsers({ perPage: 1000 });
  if (listError) throw new Error(createError?.message || listError.message);
  const users = (listData?.users ?? []) as Array<{ id: string; email?: string }>;
  const match = users.find((u) => (u.email ?? '').toLowerCase() === email.toLowerCase());
  if (!match) throw new Error(createError?.message || 'Could not create auth user.');
  const { error: updateErr } = await admin.auth.admin.updateUserById(match.id, {
    password,
    email_confirm: true
  });
  if (updateErr) throw new Error(updateErr.message);
  return match.id;
};

const fileUnlockApproval = async (admin: SupabaseClient, empId: string, displayName: string): Promise<string> => {
  const { data: pending } = await admin
    .from('hr_approvals')
    .select('id, payload')
    .eq('action_type', 'SECURITY_UNLOCK')
    .eq('status', 'Pending');

  const existing = (pending ?? []).find(
    (row) => row.payload && typeof row.payload === 'object' && (row.payload as Record<string, unknown>).emp_id === empId
  );
  if (existing) {
    return `An HR unlock request (${existing.id}) is already pending review.`;
  }

  await admin.from('hr_approvals').insert({
    id: `APR-${Date.now()}`,
    action_type: 'SECURITY_UNLOCK',
    target_info: `Unlock ${empId} (${displayName}) — password recovery lock`,
    payload: { emp_id: empId },
    requested_by: empId,
    requested_by_name: displayName,
    approved_by: [],
    status: 'Pending',
    created_at: todayIso()
  });

  return 'Unlock request submitted to HR (requires 2 unique Sub-Admin signatures).';
};

const authenticateBearer = async (
  req: Request,
  res: Response
): Promise<{ userId: string } | null> => {
  const missing = getMissingSecrets({ needAnon: true, needAppSecret: true });
  if (missing.length > 0) {
    res.status(503).json({
      error: `Missing server secret(s) in Settings → Secrets: ${missing.join(', ')}`
    });
    return null;
  }

  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Bearer token required.' });
    return null;
  }

  const { supabaseUrl, anonKey } = getConfig();
  const token = authHeader.slice(7).trim();
  const verifier = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } }
  });

  const { data, error } = await verifier.auth.getUser(token);
  if (error || !data?.user) {
    res.status(401).json({ error: 'Unauthorized: Invalid or expired session.' });
    return null;
  }
  return { userId: data.user.id };
};

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

const KIOSK_UNLOCK_ROLES = new Set([
  'Admin',
  'HR',
  'Finance',
  'Head Finance',
  'Manager',
  'Floor Manager',
  'Supervisor',
  'OIC'
]);

const normalizeClientIp = (raw: string | undefined | null): string => {
  if (!raw) return '';
  let ip = raw.split(',')[0].trim();
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);
  if (ip === '::1') ip = '127.0.0.1';
  return ip;
};

const isValidIpAddress = (ip: string): boolean => {
  if (!ip || ip.length > 64) return false;
  const ipv4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
  const ipv6 = /^[0-9a-fA-F:]+$/;
  return ipv4.test(ip) || (ip.includes(':') && ipv6.test(ip));
};

const extractVerifiedClientIp = (req: Request): string => {
  const fromExpress = normalizeClientIp(req.ip);
  if (isValidIpAddress(fromExpress)) return fromExpress;
  const fromSocket = normalizeClientIp(req.socket?.remoteAddress);
  return isValidIpAddress(fromSocket) ? fromSocket : '';
};

const getServiceKeyType = (): 'service_role' | 'sb_secret' | 'anon_or_wrong_jwt' | 'missing' | 'unknown' => {
  const key = getConfig().serviceRoleKey;
  if (!key) return 'missing';
  if (key.startsWith('sb_secret_')) return 'sb_secret';
  if (key.startsWith('sb_publishable_')) return 'anon_or_wrong_jwt';
  const parts = key.split('.');
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as { role?: string };
      return payload.role === 'service_role' ? 'service_role' : 'anon_or_wrong_jwt';
    } catch {
      return 'unknown';
    }
  }
  return 'unknown';
};

const formatSecretsError = (message: string): string => {
  if (/permission denied for table staff_secrets/i.test(message)) {
    const keyType = getServiceKeyType();
    if (keyType === 'anon_or_wrong_jwt') {
      return 'SUPABASE_SERVICE_ROLE_KEY appears to be a public/anon key instead of the service_role key. Update it in Settings → Secrets.';
    }
    return 'Permission denied for table staff_secrets. Run the GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.staff_secrets TO service_role; SQL snippet in your Supabase SQL Editor, then try again.';
  }
  return message;
};

// Health check (safe boolean/type status only — never exposes secret values)
app.get('/api/health', (_req, res) => {
  const missing = getMissingSecrets({ needAnon: true, needAppSecret: true });
  const serviceRoleKeyType = getServiceKeyType();
  res.json({
    ok: true,
    serverAuthReady: missing.length === 0,
    serviceRoleKeyType,
    missing
  });
});

// ----------------------------------------------------------------------------
// PRE-AUTH ROUTES (strictly scoped — never return hashes, emails, or PII)
// ----------------------------------------------------------------------------
app.post('/api/auth/check-status', async (req, res) => {
  const missing = getMissingSecrets({ needAppSecret: false });
  if (missing.length > 0) {
    return res.status(503).json({
      status: 'ERROR',
      error: `Missing server secret(s) in Settings → Secrets: ${missing.join(', ')}`
    });
  }

  const empId = normalizeEmpId(req.body?.emp_id);
  if (!isValidEmpId(empId)) {
    return res.status(400).json({ status: 'NOT_FOUND', error: 'Invalid Employee ID format.' });
  }

  try {
    const admin = createAdminClient();
    const { data: staff, error } = await admin
      .from('staff')
      .select('emp_id, is_setup_complete, is_locked')
      .ilike('emp_id', empId)
      .maybeSingle();

    if (error) return res.status(500).json({ status: 'ERROR', error: error.message });
    if (!staff) return res.json({ status: 'NOT_FOUND' });
    if (staff.is_locked) return res.json({ status: 'LOCKED', emp_id: staff.emp_id });
    if (!staff.is_setup_complete) return res.json({ status: 'NEEDS_SETUP', emp_id: staff.emp_id });
    return res.json({ status: 'READY', emp_id: staff.emp_id });
  } catch (err) {
    return res.status(500).json({
      status: 'ERROR',
      error: err instanceof Error ? err.message : 'Unable to check account status.'
    });
  }
});

app.post('/api/auth/claim-account', async (req, res) => {
  const missing = getMissingSecrets({ needAppSecret: true });
  if (missing.length > 0) {
    return res.status(503).json({
      error: `Missing server secret(s) in Settings → Secrets: ${missing.join(', ')}`
    });
  }

  const empId = normalizeEmpId(req.body?.emp_id);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
  const answer = typeof req.body?.answer === 'string' ? req.body.answer.trim().toLowerCase() : '';

  if (!isValidEmpId(empId) || password.length < 6 || password.length > 128 || !question || question.length > 200 || !answer || answer.length > 200) {
    return res.status(400).json({ error: 'Employee ID, 6+ char password, security question, and answer are required.' });
  }

  try {
    const admin = createAdminClient();
    const { data: staff, error: readErr } = await admin
      .from('staff')
      .select('emp_id, auth_user_id, is_setup_complete, is_locked')
      .ilike('emp_id', empId)
      .maybeSingle();

    if (readErr) return res.status(500).json({ error: readErr.message });
    if (!staff) return res.status(404).json({ error: 'Employee ID not found.' });
    if (staff.is_locked) return res.status(403).json({ error: 'Account is locked. HR SECURITY_UNLOCK required.' });
    if (staff.is_setup_complete) {
      return res.status(409).json({ error: 'Account is already registered. Please sign in or use Forgot password.' });
    }

    const { appSecretKey } = getConfig();
    const authUserId = await ensureAuthUserWithPassword(admin, staff.emp_id, staff.auth_user_id, password);
    const securityAnswerHash = sha256Hex(answer, appSecretKey);

    const { error: secretErr } = await admin.from('staff_secrets').upsert({
      emp_id: staff.emp_id,
      security_answer_hash: securityAnswerHash,
      updated_at: new Date().toISOString()
    });
    if (secretErr) return res.status(400).json({ error: formatSecretsError(secretErr.message) });

    const { data: updated, error: updateErr } = await admin
      .from('staff')
      .update({
        auth_user_id: authUserId,
        security_question: question,
        is_setup_complete: true
      })
      .eq('emp_id', staff.emp_id)
      .eq('is_setup_complete', false)
      .select('emp_id');

    if (updateErr) return res.status(400).json({ error: updateErr.message });
    if (!updated || updated.length === 0) {
      return res.status(409).json({ error: 'Account was already activated.' });
    }

    recoveryFailures.delete(staff.emp_id);
    return res.json({ result: 'ok', emp_id: staff.emp_id, email: emailForEmp(staff.emp_id) });
  } catch (err) {
    return res.status(400).json({
      error: err instanceof Error ? err.message : 'Account activation failed.'
    });
  }
});

app.post('/api/auth/recovery-question', async (req, res) => {
  const missing = getMissingSecrets({ needAppSecret: false });
  if (missing.length > 0) {
    return res.status(503).json({
      status: 'INVALID',
      message: `Missing server secret(s) in Settings → Secrets: ${missing.join(', ')}`
    });
  }

  const empId = normalizeEmpId(req.body?.emp_id);
  if (!isValidEmpId(empId)) {
    return res.json({ status: 'INVALID', message: 'Please enter a valid Employee ID.' });
  }

  try {
    const admin = createAdminClient();
    const { data: staff, error } = await admin
      .from('staff')
      .select('emp_id, security_question, is_setup_complete, is_locked')
      .ilike('emp_id', empId)
      .maybeSingle();

    if (error) return res.status(500).json({ status: 'INVALID', message: error.message });
    if (!staff) return res.json({ status: 'INVALID', message: 'Employee ID not found.' });
    if (staff.is_locked) {
      return res.json({
        status: 'LOCKED',
        emp_id: staff.emp_id,
        message: 'This account is locked. Submit an HR SECURITY_UNLOCK request (2 unique Sub-Admin signatures required).'
      });
    }
    if (!staff.is_setup_complete) {
      return res.json({ status: 'NEEDS_SETUP', emp_id: staff.emp_id });
    }
    if (!staff.security_question) {
      return res.json({
        status: 'INVALID',
        message: 'No security question is registered for this account. Contact HR for recovery.'
      });
    }
    return res.json({
      status: 'OK',
      emp_id: staff.emp_id,
      securityQuestion: staff.security_question
    });
  } catch (err) {
    return res.status(500).json({
      status: 'INVALID',
      message: err instanceof Error ? err.message : 'Unable to look up recovery question.'
    });
  }
});

app.post('/api/auth/reset-password', async (req, res) => {
  const missing = getMissingSecrets({ needAppSecret: true });
  if (missing.length > 0) {
    return res.status(503).json({
      ok: false,
      message: `Missing server secret(s) in Settings → Secrets: ${missing.join(', ')}`
    });
  }

  const empId = normalizeEmpId(req.body?.emp_id);
  const answer = typeof req.body?.answer === 'string' ? req.body.answer.trim().toLowerCase() : '';
  const newPassword = typeof req.body?.new_password === 'string' ? req.body.new_password : '';

  if (!isValidEmpId(empId) || !answer || newPassword.length < 6 || newPassword.length > 128) {
    return res.status(400).json({
      ok: false,
      message: 'Employee ID, security answer, and a 6+ character new password are required.'
    });
  }

  try {
    const admin = createAdminClient();
    const { data: staff, error: staffErr } = await admin
      .from('staff')
      .select('emp_id, name, auth_user_id, is_setup_complete, is_locked')
      .ilike('emp_id', empId)
      .maybeSingle();

    if (staffErr) return res.status(500).json({ ok: false, message: staffErr.message });
    if (!staff) return res.status(404).json({ ok: false, message: 'Employee ID not found.' });
    if (staff.is_locked) {
      return res.status(403).json({ ok: false, locked: true, message: 'Account is locked. HR SECURITY_UNLOCK required.' });
    }
    if (!staff.is_setup_complete) {
      return res.status(400).json({ ok: false, message: 'Account has not completed first-time setup yet.' });
    }

    const { data: secret } = await admin
      .from('staff_secrets')
      .select('security_answer_hash')
      .eq('emp_id', staff.emp_id)
      .maybeSingle();

    if (!secret?.security_answer_hash) {
      return res.status(400).json({
        ok: false,
        message: 'No security answer is saved for this account. Contact HR for recovery.'
      });
    }

    const { appSecretKey } = getConfig();
    const providedHash = sha256Hex(answer, appSecretKey);
    if (providedHash !== secret.security_answer_hash) {
      const nextCount = (recoveryFailures.get(staff.emp_id) ?? 0) + 1;
      recoveryFailures.set(staff.emp_id, nextCount);
      if (nextCount >= MAX_RECOVERY_ATTEMPTS) {
        await admin.from('staff').update({ is_locked: true }).eq('emp_id', staff.emp_id);
        await fileUnlockApproval(admin, staff.emp_id, decodeName(staff.name, appSecretKey) || staff.emp_id);
        return res.status(403).json({
          ok: false,
          locked: true,
          remainingAttempts: 0,
          message: 'Too many incorrect answers. Account locked and an HR SECURITY_UNLOCK request has been submitted.'
        });
      }
      const remaining = MAX_RECOVERY_ATTEMPTS - nextCount;
      return res.status(401).json({
        ok: false,
        remainingAttempts: remaining,
        message: `Incorrect security answer. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining before account lock.`
      });
    }

    const authUserId = await ensureAuthUserWithPassword(admin, staff.emp_id, staff.auth_user_id, newPassword);
    if (authUserId !== staff.auth_user_id) {
      await admin.from('staff').update({ auth_user_id: authUserId }).eq('emp_id', staff.emp_id);
    }

    recoveryFailures.delete(staff.emp_id);
    return res.json({ ok: true, emp_id: staff.emp_id });
  } catch (err) {
    return res.status(400).json({
      ok: false,
      message: err instanceof Error ? err.message : 'Password reset failed.'
    });
  }
});

app.post('/api/auth/request-unlock', async (req, res) => {
  const missing = getMissingSecrets({ needAppSecret: true });
  if (missing.length > 0) {
    return res.status(503).json({
      ok: false,
      message: `Missing server secret(s) in Settings → Secrets: ${missing.join(', ')}`
    });
  }

  const empId = normalizeEmpId(req.body?.emp_id);
  if (!isValidEmpId(empId)) {
    return res.status(400).json({ ok: false, message: 'Invalid Employee ID.' });
  }

  try {
    const admin = createAdminClient();
    const { data: staff } = await admin
      .from('staff')
      .select('emp_id, name, is_locked')
      .ilike('emp_id', empId)
      .maybeSingle();

    if (!staff) return res.status(404).json({ ok: false, message: 'Employee ID not found.' });
    if (!staff.is_locked) {
      return res.json({ ok: true, message: 'This account is not locked. Try signing in or using Forgot password.' });
    }

    const { appSecretKey } = getConfig();
    const msg = await fileUnlockApproval(admin, staff.emp_id, decodeName(staff.name, appSecretKey) || staff.emp_id);
    return res.json({ ok: true, message: msg });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      message: err instanceof Error ? err.message : 'Could not submit unlock request.'
    });
  }
});

// ----------------------------------------------------------------------------
// AUTHENTICATED ROUTES (valid Supabase Auth Bearer JWT required)
// ----------------------------------------------------------------------------
app.post('/api/auth/complete-setup', async (req, res) => {
  const auth = await authenticateBearer(req, res);
  if (!auth) return;

  const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
  const answer = typeof req.body?.answer === 'string' ? req.body.answer.trim().toLowerCase() : '';
  if (!question || !answer) {
    return res.status(400).json({ error: 'Security question and answer are required.' });
  }

  try {
    const admin = createAdminClient();
    const { data: staff, error: staffErr } = await admin
      .from('staff')
      .select('emp_id')
      .eq('auth_user_id', auth.userId)
      .maybeSingle();
    if (staffErr || !staff) return res.status(403).json({ error: 'Staff record not linked.' });

    const { appSecretKey } = getConfig();
    const { error: secretErr } = await admin.from('staff_secrets').upsert({
      emp_id: staff.emp_id,
      security_answer_hash: sha256Hex(answer, appSecretKey),
      updated_at: new Date().toISOString()
    });
    if (secretErr) return res.status(400).json({ error: formatSecretsError(secretErr.message) });

    const { error: updateErr } = await admin
      .from('staff')
      .update({ security_question: question, is_setup_complete: true })
      .eq('emp_id', staff.emp_id);
    if (updateErr) return res.status(400).json({ error: updateErr.message });

    recoveryFailures.delete(staff.emp_id);
    return res.json({ result: 'ok' });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Setup failed.' });
  }
});

app.post('/api/auth/save-photo-path', async (req, res) => {
  const auth = await authenticateBearer(req, res);
  if (!auth) return;

  const photoPath = typeof req.body?.photo_path === 'string' ? req.body.photo_path.trim() : '';
  if (!photoPath || photoPath.includes('..') || !photoPath.startsWith(`${auth.userId}/`)) {
    return res.status(400).json({ error: 'Invalid photo path.' });
  }

  try {
    const admin = createAdminClient();
    const { data: staff, error: staffErr } = await admin
      .from('staff')
      .select('emp_id')
      .eq('auth_user_id', auth.userId)
      .maybeSingle();
    if (staffErr || !staff) return res.status(403).json({ error: 'Staff record not linked.' });

    const { error: updateErr } = await admin
      .from('staff')
      .update({ reference_photo: photoPath })
      .eq('emp_id', staff.emp_id);
    if (updateErr) return res.status(400).json({ error: updateErr.message });

    return res.json({ result: 'ok' });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Could not save photo path.' });
  }
});

app.post('/api/crypto/action', async (req, res) => {
  const auth = await authenticateBearer(req, res);
  if (!auth) return;

  const action = req.body?.action;
  const value = req.body?.value;
  if (typeof value !== 'string' || !['encryptName', 'decryptName', 'doubleEncryptId'].includes(action)) {
    return res.status(400).json({ error: 'Invalid crypto action payload.' });
  }

  const { appSecretKey } = getConfig();
  let result = '';
  if (action === 'encryptName') result = value.startsWith('ENC-') ? value : encodeName(value, appSecretKey);
  else if (action === 'decryptName') result = decodeName(value, appSecretKey);
  else result = encodeName(encodeName(value, appSecretKey), appSecretKey);

  return res.json({ result });
});

app.post('/api/staff/provision', async (req, res) => {
  const auth = await authenticateBearer(req, res);
  if (!auth) return;

  try {
    const admin = createAdminClient();
    const { data: caller } = await admin
      .from('staff')
      .select('role')
      .eq('auth_user_id', auth.userId)
      .maybeSingle();
    if (!caller || !['Admin', 'HR'].includes(caller.role)) {
      return res.status(403).json({ error: 'HR or Admin only.' });
    }

    const empId = normalizeEmpId(req.body?.emp_id);
    const name = String(req.body?.name ?? '').trim();
    const role = String(req.body?.role ?? 'Barista').trim();
    const branch = String(req.body?.branch ?? '').trim();
    const rate = Number(req.body?.rate ?? 0);
    const rawType = String(req.body?.type ?? 'Regular').trim();
    const employmentType: 'Regular' | 'Part-Time' = rawType === 'Part-Time' ? 'Part-Time' : 'Regular';
    const allowedRestDays = new Set(['None', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']);
    const rawRest = String(req.body?.restriction ?? 'None').trim();
    const restriction = allowedRestDays.has(rawRest) ? rawRest : 'None';
    const cleanGovId = (raw: unknown): string | null => {
      if (typeof raw !== 'string') return null;
      const trimmed = raw.trim().replace(/[^0-9A-Za-z-\s]/g, '').slice(0, 32);
      return trimmed.length > 0 ? trimmed : null;
    };
    const sssNumber = cleanGovId(req.body?.sss_number);
    const philhealthNumber = cleanGovId(req.body?.philhealth_number);
    const pagibigNumber = cleanGovId(req.body?.pagibig_number);
    if (!isValidEmpId(empId) || !name || !branch) {
      return res.status(400).json({ error: 'Valid emp_id, name, and branch are required.' });
    }

    const email = emailForEmp(empId);
    const temporaryPassword = generateTempPassword();
    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email,
      password: temporaryPassword,
      email_confirm: true
    });
    if (createErr || !created?.user) {
      return res.status(400).json({ error: createErr?.message || 'Auth user creation failed.' });
    }

    const { appSecretKey } = getConfig();
    const staffRow: Record<string, unknown> = {
      emp_id: empId,
      auth_user_id: created.user.id,
      name: encodeName(name, appSecretKey),
      role,
      secondary_roles: [],
      branch,
      pay_type: 'Hourly',
      rate: Number.isFinite(rate) ? rate : 0,
      allowance: 0,
      type: employmentType,
      availability: {},
      pto_balance: 5,
      manager_id: 'CC-001',
      restriction,
      hire_date: todayIso(),
      reference_photo: null,
      security_question: null,
      trusted_devices: [],
      is_setup_complete: false,
      is_locked: false,
      strikes: 0,
      hustle_badges: 0,
      account_status: 'Active'
    };
    if (sssNumber !== null) staffRow.sss_number = sssNumber;
    if (philhealthNumber !== null) staffRow.philhealth_number = philhealthNumber;
    if (pagibigNumber !== null) staffRow.pagibig_number = pagibigNumber;

    const { error: insertErr } = await admin.from('staff').insert(staffRow);

    if (insertErr) {
      await admin.auth.admin.deleteUser(created.user.id);
      return res.status(400).json({ error: insertErr.message });
    }

    return res.json({ result: 'ok', email, temporary_password: temporaryPassword });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Provisioning failed.' });
  }
});

// ----------------------------------------------------------------------------
// ANTI-SPOOFING STORE WI-FI IP CHECK & KIOSK EXIT VERIFICATION
// ----------------------------------------------------------------------------
app.get('/api/network/verify-wifi', async (req, res) => {
  const auth = await authenticateBearer(req, res);
  if (!auth) return;

  const branch = typeof req.query?.branch === 'string' ? req.query.branch.trim() : '';
  const clientIp = extractVerifiedClientIp(req);
  if (!branch) {
    return res.status(400).json({ allowed: false, clientIp, configured: false, message: 'Branch name is required.' });
  }
  if (!clientIp) {
    return res.status(400).json({
      allowed: false,
      clientIp: '',
      configured: false,
      message: 'Unable to determine your network IP address.'
    });
  }

  try {
    const admin = createAdminClient();
    const { data: loc, error } = await admin
      .from('locations')
      .select('id, name, allowed_wifi_ips')
      .eq('name', branch)
      .maybeSingle();

    if (error) {
      const missingCol = /allowed_wifi_ips|column|schema cache/i.test(error.message);
      return res.status(missingCol ? 503 : 500).json({
        allowed: false,
        clientIp,
        configured: false,
        needsSqlMigration: missingCol,
        message: missingCol
          ? 'Store Wi-Fi IP column is not enabled in Supabase yet. Run the updated security_hardening.sql snippet to add allowed_wifi_ips to public.locations.'
          : error.message
      });
    }

    if (!loc) {
      return res.status(404).json({
        allowed: false,
        clientIp,
        configured: false,
        message: `Branch "${branch}" was not found.`
      });
    }

    const allowedIps = Array.isArray(loc.allowed_wifi_ips)
      ? loc.allowed_wifi_ips.map((ip: unknown) => normalizeClientIp(String(ip))).filter(isValidIpAddress)
      : [];

    if (allowedIps.length === 0) {
      return res.json({
        allowed: false,
        clientIp,
        configured: false,
        allowedIps: [],
        branch: loc.name,
        message: `Store Wi-Fi IP is not registered yet for ${loc.name}. Ask a Manager or Admin on the store Wi-Fi to click "Sync Branch Wi-Fi IP".`
      });
    }

    const matched = allowedIps.includes(clientIp);
    return res.json({
      allowed: matched,
      clientIp,
      configured: true,
      allowedIps,
      branch: loc.name,
      message: matched
        ? `Connected to ${loc.name} Store Wi-Fi (${clientIp}).`
        : `Not connected to ${loc.name} Store Wi-Fi. Connect your device to the café Wi-Fi (current IP: ${clientIp}) or punch on the Store Kiosk.`
    });
  } catch (err) {
    return res.status(500).json({
      allowed: false,
      clientIp,
      configured: false,
      message: err instanceof Error ? err.message : 'Unable to verify Store Wi-Fi IP.'
    });
  }
});

app.post('/api/locations/sync-wifi-ip', async (req, res) => {
  const auth = await authenticateBearer(req, res);
  if (!auth) return;

  const branch = typeof req.body?.branch === 'string' ? req.body.branch.trim() : '';
  const mode = req.body?.mode === 'add' || req.body?.mode === 'remove' ? req.body.mode : 'replace';
  const targetRemoveIp = typeof req.body?.ip === 'string' ? normalizeClientIp(req.body.ip) : '';
  const clientIp = extractVerifiedClientIp(req);

  if (!branch) {
    return res.status(400).json({ ok: false, error: 'Branch name is required.' });
  }
  if (mode !== 'remove' && !clientIp) {
    return res.status(400).json({ ok: false, error: 'Could not detect your current public Wi-Fi IP.' });
  }
  if (mode === 'remove' && !isValidIpAddress(targetRemoveIp)) {
    return res.status(400).json({ ok: false, error: 'Valid IP address is required to remove.' });
  }

  try {
    const admin = createAdminClient();
    const { data: caller } = await admin
      .from('staff')
      .select('role, account_status')
      .eq('auth_user_id', auth.userId)
      .maybeSingle();

    if (!caller || caller.account_status === 'Suspended' || !KIOSK_UNLOCK_ROLES.has(caller.role)) {
      return res.status(403).json({ ok: false, error: 'Manager, OIC, Supervisor, HR, Finance, or Admin role required.' });
    }

    const { data: loc, error: readErr } = await admin
      .from('locations')
      .select('id, name, allowed_wifi_ips')
      .eq('name', branch)
      .maybeSingle();

    if (readErr) {
      const missingCol = /allowed_wifi_ips|column|schema cache/i.test(readErr.message);
      return res.status(missingCol ? 503 : 500).json({
        ok: false,
        error: missingCol
          ? 'Run the updated supabase/security_hardening.sql migration to add allowed_wifi_ips to public.locations.'
          : readErr.message
      });
    }
    if (!loc) {
      return res.status(404).json({ ok: false, error: `Branch "${branch}" not found.` });
    }

    const existing = Array.isArray(loc.allowed_wifi_ips)
      ? loc.allowed_wifi_ips.map((ip: unknown) => normalizeClientIp(String(ip))).filter(isValidIpAddress)
      : [];

    let nextIps: string[];
    if (mode === 'replace') {
      nextIps = [clientIp];
    } else if (mode === 'add') {
      nextIps = Array.from(new Set([...existing, clientIp])).slice(0, 10);
    } else {
      nextIps = existing.filter((ip) => ip !== targetRemoveIp);
    }

    const { error: updateErr } = await admin
      .from('locations')
      .update({ allowed_wifi_ips: nextIps })
      .eq('id', loc.id);

    if (updateErr) {
      return res.status(400).json({ ok: false, error: updateErr.message });
    }

    return res.json({
      ok: true,
      branch: loc.name,
      clientIp,
      allowed_wifi_ips: nextIps
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to sync Store Wi-Fi IP.' });
  }
});

app.post('/api/kiosk/verify-exit-password', async (req, res) => {
  const auth = await authenticateBearer(req, res);
  if (!auth) return;

  const empId = normalizeEmpId(req.body?.emp_id);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!isValidEmpId(empId) || password.length < 1 || password.length > 128) {
    return res.status(400).json({ ok: false, error: 'Valid Manager Employee ID and password are required.' });
  }

  const nowMs = Date.now();
  const throttleKey = `${auth.userId}:${empId}`;
  const failEntry = kioskExitFailures.get(throttleKey);
  if (failEntry && failEntry.resetAt > nowMs && failEntry.count >= KIOSK_EXIT_MAX_ATTEMPTS) {
    return res.status(429).json({
      ok: false,
      error: 'Too many failed exit attempts. Please wait 5 minutes or scan an authorized Manager ID QR.'
    });
  }

  try {
    const admin = createAdminClient();
    const { data: targetStaff, error: staffErr } = await admin
      .from('staff')
      .select('emp_id, name, role, account_status, is_locked')
      .ilike('emp_id', empId)
      .maybeSingle();

    if (staffErr) return res.status(500).json({ ok: false, error: staffErr.message });
    if (!targetStaff) return res.status(401).json({ ok: false, error: 'Invalid Manager Employee ID or password.' });
    if (targetStaff.is_locked || targetStaff.account_status === 'Suspended') {
      return res.status(403).json({ ok: false, error: 'This manager account is suspended or locked.' });
    }
    if (!KIOSK_UNLOCK_ROLES.has(targetStaff.role)) {
      return res.status(403).json({ ok: false, error: 'Manager, OIC, Supervisor, HR, Finance, or Admin role required to exit Kiosk.' });
    }

    const { supabaseUrl, anonKey, appSecretKey } = getConfig();
    const ephemeralAuth = createClient(supabaseUrl, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false }
    });
    const { error: signInErr } = await ephemeralAuth.auth.signInWithPassword({
      email: emailForEmp(targetStaff.emp_id),
      password
    });

    if (signInErr) {
      const nextCount = failEntry && failEntry.resetAt > nowMs ? failEntry.count + 1 : 1;
      kioskExitFailures.set(throttleKey, { count: nextCount, resetAt: nowMs + KIOSK_EXIT_WINDOW_MS });
      return res.status(401).json({ ok: false, error: 'Incorrect password.' });
    }

    kioskExitFailures.delete(throttleKey);
    return res.json({
      ok: true,
      emp_id: targetStaff.emp_id,
      role: targetStaff.role,
      managerName: decodeName(targetStaff.name, appSecretKey) || targetStaff.emp_id
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Verification failed.' });
  }
});

// Reject unknown API endpoints cleanly
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// ----------------------------------------------------------------------------
// FRONTEND HOSTING (Vite middleware in dev, static dist/ in production)
// ----------------------------------------------------------------------------
const distDir = path.join(__dirname, 'dist');
const useProductionStatic = process.env.NODE_ENV === 'production' && existsSync(distDir);

const start = async () => {
  if (useProductionStatic) {
    app.use(express.static(distDir));
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, host: '0.0.0.0', port: PORT, allowedHosts: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Calle Cafe server listening on http://0.0.0.0:${PORT}`);
  });
};

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
