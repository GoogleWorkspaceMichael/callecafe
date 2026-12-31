import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { Request, Response } from 'express';
import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  applyRecipeUpdateSignoff,
  buildApprovedRecipePatch,
  evaluateRecipeUpdateSignoff,
  parseRecipeUpdatePayload
} from './src/domain/recipes/RecipeVersionEngine';
import {
  buildThirteenthMonthPayoutTimesheets,
  parseThirteenthMonthPayoutPayload
} from './src/domain/payroll/ThirteenthMonthEngine';
import {
  PAYSLIP_NOTICE_MEMO_TYPE,
  applyEmployeePayslipResponse,
  applyPayslipIssueResolution,
  applyPayslipReminder,
  buildPayslipNoticeMemo,
  parsePayslipNoticeMemo,
  type PayslipPayoutKind
} from './src/domain/payroll/PayslipNoticeEngine';
import type { ApprovalRecord, Memo, Recipe, Staff } from './src/types/database.types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MAX_RECOVERY_ATTEMPTS = 3;

const getConfig = () => ({
  supabaseUrl: (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim(),
  anonKey: (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '').trim(),
  serviceRoleKey: (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim(),
  appSecretKey: (process.env.APP_SECRET_KEY || '').trim(),
  ownerPin: (process.env.OWNER_PIN || '').trim()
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

const constantTimeHashMatch = (providedHex: string, expectedHex: string): boolean => {
  try {
    const a = Buffer.from(providedHex, 'hex');
    const b = Buffer.from(expectedHex, 'hex');
    if (a.length === 0 || a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
};

const waitMs = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const normalizeEmpId = (raw: unknown): string => String(raw ?? '').trim().toUpperCase();
const emailForEmp = (empId: string): string => `${empId.trim().toLowerCase()}@callecafe.local`;
const todayIso = (): string => new Date().toISOString().slice(0, 10);

const generateTempPassword = (): string =>
  randomBytes(16).toString('base64url').slice(0, 20);

const isValidEmpId = (empId: string): boolean =>
  empId.length >= 2 && empId.length <= 40 && /^[A-Z0-9_-]+$/.test(empId);

const recoveryFailures = new Map<string, number>();
const kioskExitFailures = new Map<string, { count: number; resetAt: number }>();
const recipeDownloadFailures = new Map<string, { count: number; resetAt: number }>();
const ownerPinFailures = new Map<string, { count: number; resetAt: number }>();
let ownerPinGlobalFailures: { count: number; resetAt: number } = { count: 0, resetAt: 0 };
const KIOSK_EXIT_MAX_ATTEMPTS = 5;
const KIOSK_EXIT_WINDOW_MS = 5 * 60_000;
const RECIPE_DOWNLOAD_MAX_ATTEMPTS = 5;
const RECIPE_DOWNLOAD_WINDOW_MS = 5 * 60_000;
const OWNER_PIN_MAX_ATTEMPTS = 5;
const OWNER_PIN_GLOBAL_MAX_ATTEMPTS = 15;
const OWNER_PIN_WINDOW_MS = 15 * 60_000;
const GENERIC_LOGIN_ERROR = 'Invalid Employee ID or password.';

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
  'Owner',
  'Admin',
  'HR',
  'Finance',
  'Head Finance',
  'Manager',
  'Floor Manager',
  'Supervisor',
  'OIC'
]);

const RECIPE_DOWNLOAD_AUTH_ROLES = new Set([
  'Owner',
  'Admin',
  'HR',
  'Finance',
  'Head Finance'
]);

const FINANCE_APPROVER_ROLES = new Set([
  'Owner',
  'Admin',
  'Finance',
  'Head Finance'
]);

const PAYSLIP_NOTICE_MANAGER_ROLES = new Set([
  'Owner',
  'Admin',
  'HR',
  'Finance',
  'Head Finance'
]);

const buildOptionalProfilePatch = (body: Record<string, unknown>, appSecretKey: string): Record<string, unknown> => {
  const patch: Record<string, unknown> = {};
  const cleanStr = (v: unknown, max = 120) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const cleanGov = (v: unknown) => {
    if (typeof v !== 'string') return null;
    const t = v.trim().replace(/[^0-9A-Za-z-\s]/g, '').slice(0, 32);
    return t.length > 0 ? t : null;
  };
  const contact = cleanStr(body.contact_number, 32);
  const email = cleanStr(body.personal_email, 120);
  const birthdate = cleanStr(body.birthdate, 16);
  const iceName = cleanStr(body.emergency_contact_name, 100);
  const iceRel = cleanStr(body.emergency_contact_relation, 60);
  const icePhone = cleanStr(body.emergency_contact_phone, 32);
  if (contact) patch.contact_number = encodeName(contact, appSecretKey);
  if (email) patch.personal_email = encodeName(email, appSecretKey);
  if (/^\d{4}-\d{2}-\d{2}$/.test(birthdate)) patch.birthdate = birthdate;
  if (iceName) patch.emergency_contact_name = iceName;
  if (iceRel) patch.emergency_contact_relation = iceRel;
  if (icePhone) patch.emergency_contact_phone = encodeName(icePhone, appSecretKey);
  if ('sss_number' in body) patch.sss_number = cleanGov(body.sss_number);
  if ('philhealth_number' in body) patch.philhealth_number = cleanGov(body.philhealth_number);
  if ('pagibig_number' in body) patch.pagibig_number = cleanGov(body.pagibig_number);
  if ('tin_number' in body) patch.tin_number = cleanGov(body.tin_number);
  return patch;
};

/**
 * Applies optional onboarding fields to staff while tolerating older Supabase schemas
 * that may not yet have the `tin_number` column migrated.
 */
const applyOptionalProfilePatch = async (
  admin: ReturnType<typeof createAdminClient>,
  empId: string,
  profilePatch: Record<string, unknown>
): Promise<void> => {
  if (Object.keys(profilePatch).length === 0) return;
  const { error } = await admin.from('staff').update(profilePatch).eq('emp_id', empId);
  if (error && 'tin_number' in profilePatch) {
    const { tin_number: _omit, ...withoutTin } = profilePatch;
    if (Object.keys(withoutTin).length > 0) {
      await admin.from('staff').update(withoutTin).eq('emp_id', empId);
    }
  }
};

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

    // Best-effort save of optional extended onboarding fields (ignores missing columns gracefully)
    const profilePatch = buildOptionalProfilePatch((req.body ?? {}) as Record<string, unknown>, appSecretKey);
    await applyOptionalProfilePatch(admin, staff.emp_id, profilePatch);

    recoveryFailures.delete(staff.emp_id);
    return res.json({ result: 'ok', emp_id: staff.emp_id, email: emailForEmp(staff.emp_id) });
  } catch (err) {
    return res.status(400).json({
      error: err instanceof Error ? err.message : 'Account activation failed.'
    });
  }
});

// Stealth Passwordless Owner PIN Login (constant-time hash, per-IP + global 15m lockout, zero-disclosure errors)
app.post('/api/auth/owner-pin', async (req, res) => {
  const missing = getMissingSecrets({ needAnon: true, needAppSecret: true });
  if (missing.length > 0) {
    await waitMs(220);
    return res.status(401).json({ ok: false, error: GENERIC_LOGIN_ERROR });
  }

  const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
  const clientIp = extractVerifiedClientIp(req) || 'unknown';
  const nowMs = Date.now();

  const failEntry = ownerPinFailures.get(clientIp);
  const ipLocked = Boolean(failEntry && failEntry.resetAt > nowMs && failEntry.count >= OWNER_PIN_MAX_ATTEMPTS);
  const globalLocked = ownerPinGlobalFailures.resetAt > nowMs && ownerPinGlobalFailures.count >= OWNER_PIN_GLOBAL_MAX_ATTEMPTS;

  const recordStealthFailure = () => {
    const nextIp = failEntry && failEntry.resetAt > nowMs ? failEntry.count + 1 : 1;
    ownerPinFailures.set(clientIp, { count: nextIp, resetAt: nowMs + OWNER_PIN_WINDOW_MS });
    const nextGlobal = ownerPinGlobalFailures.resetAt > nowMs ? ownerPinGlobalFailures.count + 1 : 1;
    ownerPinGlobalFailures = { count: nextGlobal, resetAt: nowMs + OWNER_PIN_WINDOW_MS };
  };

  if (ipLocked || globalLocked || !/^\d{6}$/.test(pin)) {
    recordStealthFailure();
    await waitMs(220);
    return res.status(401).json({ ok: false, error: GENERIC_LOGIN_ERROR });
  }

  try {
    const admin = createAdminClient();
    const { supabaseUrl, anonKey, appSecretKey, ownerPin } = getConfig();

    const { data: ownerStaff, error: ownerErr } = await admin
      .from('staff')
      .select('emp_id, auth_user_id, role, is_locked, account_status')
      .eq('role', 'Owner')
      .limit(1)
      .maybeSingle();

    if (ownerErr || !ownerStaff || ownerStaff.is_locked || ownerStaff.account_status === 'Suspended') {
      recordStealthFailure();
      await waitMs(220);
      return res.status(401).json({ ok: false, error: GENERIC_LOGIN_ERROR });
    }

    const { data: secretRow } = await admin
      .from('staff_secrets')
      .select('security_answer_hash')
      .eq('emp_id', `${ownerStaff.emp_id}#OWNER_PIN`)
      .maybeSingle();

    const providedHash = sha256Hex(`OWNER_PIN:${pin}`, appSecretKey);
    const expectedHash = secretRow?.security_answer_hash || (ownerPin ? sha256Hex(`OWNER_PIN:${ownerPin}`, appSecretKey) : null);

    if (!expectedHash || !constantTimeHashMatch(providedHash, expectedHash)) {
      recordStealthFailure();
      await waitMs(220);
      return res.status(401).json({ ok: false, error: GENERIC_LOGIN_ERROR });
    }

    ownerPinFailures.delete(clientIp);
    const ephemeralSecret = randomBytes(24).toString('base64url');
    const authUserId = await ensureAuthUserWithPassword(admin, ownerStaff.emp_id, ownerStaff.auth_user_id, ephemeralSecret);
    if (authUserId !== ownerStaff.auth_user_id) {
      await admin.from('staff').update({ auth_user_id: authUserId, is_setup_complete: true }).eq('emp_id', ownerStaff.emp_id);
    }

    const email = emailForEmp(ownerStaff.emp_id);
    const ephemeralAuth = createClient(supabaseUrl, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false }
    });
    const { data: sessionRes, error: signInErr } = await ephemeralAuth.auth.signInWithPassword({
      email,
      password: ephemeralSecret
    });
    if (signInErr || !sessionRes.session) {
      await waitMs(220);
      return res.status(401).json({ ok: false, error: GENERIC_LOGIN_ERROR });
    }

    return res.json({
      ok: true,
      emp_id: ownerStaff.emp_id,
      email,
      access_token: sessionRes.session.access_token,
      refresh_token: sessionRes.session.refresh_token
    });
  } catch {
    await waitMs(220);
    return res.status(401).json({ ok: false, error: GENERIC_LOGIN_ERROR });
  }
});

app.post('/api/auth/owner-pin/update', async (req, res) => {
  const auth = await authenticateBearer(req, res);
  if (!auth) return;

  const currentPin = typeof req.body?.current_pin === 'string' ? req.body.current_pin.trim() : '';
  const newPin = typeof req.body?.new_pin === 'string' ? req.body.new_pin.trim() : '';
  if (!/^\d{6}$/.test(newPin)) {
    return res.status(400).json({ ok: false, error: 'New Owner PIN must be exactly 6 digits.' });
  }

  try {
    const admin = createAdminClient();
    const { appSecretKey, ownerPin } = getConfig();
    const { data: caller } = await admin
      .from('staff')
      .select('emp_id, role')
      .eq('auth_user_id', auth.userId)
      .maybeSingle();

    if (!caller || caller.role !== 'Owner') {
      return res.status(403).json({ ok: false, error: 'Owner role required to change Owner PIN.' });
    }

    const pinKey = `${caller.emp_id}#OWNER_PIN`;
    const { data: existing } = await admin
      .from('staff_secrets')
      .select('security_answer_hash')
      .eq('emp_id', pinKey)
      .maybeSingle();

    const expectedHash = existing?.security_answer_hash || (ownerPin ? sha256Hex(`OWNER_PIN:${ownerPin}`, appSecretKey) : null);
    if (expectedHash && !constantTimeHashMatch(sha256Hex(`OWNER_PIN:${currentPin}`, appSecretKey), expectedHash)) {
      return res.status(401).json({ ok: false, error: 'Current Owner PIN is incorrect.' });
    }

    const { error: upsertErr } = await admin.from('staff_secrets').upsert({
      emp_id: pinKey,
      security_answer_hash: sha256Hex(`OWNER_PIN:${newPin}`, appSecretKey),
      updated_at: new Date().toISOString()
    });
    if (upsertErr) return res.status(400).json({ ok: false, error: formatSecretsError(upsertErr.message) });

    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Could not update Owner PIN.' });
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

    const profilePatch = buildOptionalProfilePatch((req.body ?? {}) as Record<string, unknown>, appSecretKey);
    await applyOptionalProfilePatch(admin, staff.emp_id, profilePatch);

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
    if (!caller || !['Owner', 'Admin', 'HR'].includes(caller.role)) {
      return res.status(403).json({ error: 'Owner, HR, or Admin only.' });
    }

    const empId = normalizeEmpId(req.body?.emp_id);
    const firstName = typeof req.body?.first_name === 'string' ? req.body.first_name.trim() : '';
    const middleName = typeof req.body?.middle_name === 'string' ? req.body.middle_name.trim() : '';
    const lastName = typeof req.body?.last_name === 'string' ? req.body.last_name.trim() : '';
    const name = String(req.body?.name ?? '').trim() || [firstName, middleName, lastName].filter(Boolean).join(' ');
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
    const tinNumber = cleanGovId(req.body?.tin_number);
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
    if (!insertErr && tinNumber !== null) {
      await admin.from('staff').update({ tin_number: tinNumber }).eq('emp_id', empId);
    }

    if (insertErr) {
      await admin.auth.admin.deleteUser(created.user.id);
      return res.status(400).json({ error: insertErr.message });
    }

    // Best-effort save of structured name columns (if migrated in Supabase)
    if (firstName || middleName || lastName) {
      const namePatch: Record<string, unknown> = {};
      if (firstName) namePatch.first_name = encodeName(firstName, appSecretKey);
      if (middleName) namePatch.middle_name = encodeName(middleName, appSecretKey);
      if (lastName) namePatch.last_name = encodeName(lastName, appSecretKey);
      await admin.from('staff').update(namePatch).eq('emp_id', empId);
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

// ----------------------------------------------------------------------------
// OFFICIAL RECIPE PDF VERIFICATION & HR+FINANCE RECIPE UPDATE CO-SIGN
// ----------------------------------------------------------------------------
app.post('/api/recipes/verify-download', async (req, res) => {
  const auth = await authenticateBearer(req, res);
  if (!auth) return;

  const empId = normalizeEmpId(req.body?.emp_id);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!isValidEmpId(empId) || password.length < 1 || password.length > 128) {
    return res.status(400).json({ ok: false, error: 'Valid Employee ID and password are required.' });
  }

  const nowMs = Date.now();
  const throttleKey = `${auth.userId}:${empId}`;
  const failEntry = recipeDownloadFailures.get(throttleKey);
  if (failEntry && failEntry.resetAt > nowMs && failEntry.count >= RECIPE_DOWNLOAD_MAX_ATTEMPTS) {
    return res.status(429).json({
      ok: false,
      error: 'Too many failed verification attempts. Please wait 5 minutes before trying again.'
    });
  }

  const recordFailure = () => {
    const nextCount = failEntry && failEntry.resetAt > nowMs ? failEntry.count + 1 : 1;
    recipeDownloadFailures.set(throttleKey, { count: nextCount, resetAt: nowMs + RECIPE_DOWNLOAD_WINDOW_MS });
  };

  try {
    const admin = createAdminClient();
    const { data: targetStaff, error: staffErr } = await admin
      .from('staff')
      .select('emp_id, name, role, account_status, is_locked')
      .ilike('emp_id', empId)
      .maybeSingle();

    if (staffErr) return res.status(500).json({ ok: false, error: staffErr.message });
    if (!targetStaff) {
      recordFailure();
      return res.status(401).json({ ok: false, error: 'Invalid Employee ID or password.' });
    }
    if (targetStaff.is_locked || targetStaff.account_status === 'Suspended') {
      return res.status(403).json({ ok: false, error: 'This account is suspended or locked.' });
    }
    if (!RECIPE_DOWNLOAD_AUTH_ROLES.has(targetStaff.role)) {
      return res.status(403).json({
        ok: false,
        error: 'HR, Finance, Head Finance, Admin, or Owner credentials are required to download an Official Copy PDF.'
      });
    }

    const { supabaseUrl, anonKey, appSecretKey, ownerPin } = getConfig();

    // Support Owner PIN verification in addition to standard Supabase password
    let verified = false;
    if (targetStaff.role === 'Owner' && /^\d{6}$/.test(password.trim())) {
      const { data: secretRow } = await admin
        .from('staff_secrets')
        .select('security_answer_hash')
        .eq('emp_id', `${targetStaff.emp_id}#OWNER_PIN`)
        .maybeSingle();
      const providedHash = sha256Hex(`OWNER_PIN:${password.trim()}`, appSecretKey);
      const expectedHash =
        secretRow?.security_answer_hash || (ownerPin ? sha256Hex(`OWNER_PIN:${ownerPin}`, appSecretKey) : null);
      if (expectedHash && constantTimeHashMatch(providedHash, expectedHash)) {
        verified = true;
      }
    }

    if (!verified) {
      const ephemeralAuth = createClient(supabaseUrl, anonKey, {
        auth: { autoRefreshToken: false, persistSession: false }
      });
      const { error: signInErr } = await ephemeralAuth.auth.signInWithPassword({
        email: emailForEmp(targetStaff.emp_id),
        password
      });
      if (!signInErr) {
        verified = true;
      }
    }

    if (!verified) {
      recordFailure();
      return res.status(401).json({ ok: false, error: 'Invalid Employee ID or password.' });
    }

    recipeDownloadFailures.delete(throttleKey);
    return res.json({
      ok: true,
      verifierEmpId: targetStaff.emp_id,
      verifierRole: targetStaff.role,
      verifierName: decodeName(targetStaff.name, appSecretKey) || targetStaff.emp_id
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Verification failed.' });
  }
});

app.post('/api/recipes/co-sign-update', async (req, res) => {
  const auth = await authenticateBearer(req, res);
  if (!auth) return;

  const approvalId = typeof req.body?.approval_id === 'string' ? req.body.approval_id.trim() : '';
  const preferredSlot =
    req.body?.preferred_slot === 'hr' || req.body?.preferred_slot === 'finance'
      ? (req.body.preferred_slot as 'hr' | 'finance')
      : undefined;

  if (!approvalId) {
    return res.status(400).json({ ok: false, error: 'approval_id is required.' });
  }

  try {
    const admin = createAdminClient();
    const { appSecretKey } = getConfig();

    const { data: caller, error: callerErr } = await admin
      .from('staff')
      .select('emp_id, name, role, account_status, is_locked')
      .eq('auth_user_id', auth.userId)
      .maybeSingle();

    if (callerErr || !caller) {
      return res.status(403).json({ ok: false, error: 'Staff profile not linked to current session.' });
    }
    if (caller.is_locked || caller.account_status === 'Suspended') {
      return res.status(403).json({ ok: false, error: 'Suspended or locked accounts cannot co-sign approvals.' });
    }

    const { data: approvalRow, error: aprErr } = await admin
      .from('hr_approvals')
      .select('*')
      .eq('id', approvalId)
      .maybeSingle();

    if (aprErr) return res.status(500).json({ ok: false, error: aprErr.message });
    if (!approvalRow) return res.status(404).json({ ok: false, error: 'Approval record not found.' });
    if (approvalRow.action_type !== 'RECIPE_UPDATE') {
      return res.status(400).json({ ok: false, error: 'Record is not a RECIPE_UPDATE approval.' });
    }

    const record = approvalRow as ApprovalRecord;
    const payload = parseRecipeUpdatePayload(record.payload);
    if (!payload) {
      return res.status(400).json({ ok: false, error: 'Malformed RECIPE_UPDATE payload.' });
    }

    const eligibility = evaluateRecipeUpdateSignoff({
      record,
      payload,
      signerEmpId: caller.emp_id,
      signerRole: caller.role,
      preferredSlot
    });
    if (!eligibility.allowed || !eligibility.slot) {
      return res.status(403).json({ ok: false, error: eligibility.reason || 'Not authorized to sign this update.' });
    }

    const signerName = decodeName(caller.name, appSecretKey) || caller.emp_id;
    const nowIso = new Date().toISOString();
    const { nextPayload, isFullyApproved } = applyRecipeUpdateSignoff({
      payload,
      slot: eligibility.slot,
      empId: caller.emp_id,
      name: signerName,
      role: caller.role,
      signedAtIso: nowIso
    });

    const nextApprovedBy = Array.from(new Set([...(record.approved_by ?? []), caller.emp_id]));

    if (isFullyApproved) {
      const { data: currentRecipeRow } = await admin
        .from('recipes')
        .select('*')
        .eq('id', nextPayload.recipe_id)
        .maybeSingle();

      const { corePatch, versionedPatch } = buildApprovedRecipePatch({
        currentRecipe: (currentRecipeRow as Recipe | null) ?? null,
        record,
        payload: nextPayload,
        approvedAtIso: nowIso
      });

      const { error: recErr } = await admin
        .from('recipes')
        .update(versionedPatch)
        .eq('id', nextPayload.recipe_id);

      if (recErr) {
        const { error: fallbackErr } = await admin
          .from('recipes')
          .update(corePatch)
          .eq('id', nextPayload.recipe_id);
        if (fallbackErr) {
          return res.status(500).json({ ok: false, error: fallbackErr.message });
        }
      }
    }

    const nextStatus = isFullyApproved ? 'Approved' : 'Pending';
    const { error: updErr } = await admin
      .from('hr_approvals')
      .update({
        approved_by: nextApprovedBy,
        payload: nextPayload,
        status: nextStatus
      })
      .eq('id', record.id);

    if (updErr) return res.status(500).json({ ok: false, error: updErr.message });

    return res.json({
      ok: true,
      status: nextStatus,
      slot: eligibility.slot,
      proposedVersion: nextPayload.proposed_version
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Co-sign failed.' });
  }
});

// ----------------------------------------------------------------------------
// SELF-SERVICE PERSONAL & ICE PROFILE UPDATE (strictly scoped to caller's own staff row)
// ----------------------------------------------------------------------------
app.post('/api/profile/update-personal', async (req, res) => {
  const auth = await authenticateBearer(req, res);
  if (!auth) return;

  try {
    const admin = createAdminClient();
    const { appSecretKey } = getConfig();

    const { data: caller, error: callerErr } = await admin
      .from('staff')
      .select('emp_id, is_locked, account_status')
      .eq('auth_user_id', auth.userId)
      .maybeSingle();

    if (callerErr || !caller) {
      return res.status(403).json({ ok: false, error: 'Staff profile not linked to current session.' });
    }
    if (caller.is_locked) {
      return res.status(403).json({ ok: false, error: 'Locked accounts cannot update profile details.' });
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const cleanText = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');

    const patch: Record<string, unknown> = {};

    if ('birthdate' in body) {
      const bday = cleanText(body.birthdate, 16);
      if (bday && !/^\d{4}-\d{2}-\d{2}$/.test(bday)) {
        return res.status(400).json({ ok: false, error: 'Birthday must use YYYY-MM-DD format.' });
      }
      patch.birthdate = bday || null;
    }

    if ('contact_number' in body) {
      const phone = cleanText(body.contact_number, 32);
      patch.contact_number = phone ? encodeName(phone, appSecretKey) : null;
    }

    if ('personal_email' in body) {
      const email = cleanText(body.personal_email, 120);
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ ok: false, error: 'Please enter a valid personal email address.' });
      }
      patch.personal_email = email ? encodeName(email, appSecretKey) : null;
    }

    if ('emergency_contact_name' in body) {
      const iceName = cleanText(body.emergency_contact_name, 100);
      patch.emergency_contact_name = iceName || null;
    }

    if ('emergency_contact_relation' in body) {
      const iceRel = cleanText(body.emergency_contact_relation, 60);
      patch.emergency_contact_relation = iceRel || null;
    }

    if ('emergency_contact_phone' in body) {
      const icePhone = cleanText(body.emergency_contact_phone, 32);
      patch.emergency_contact_phone = icePhone ? encodeName(icePhone, appSecretKey) : null;
    }

    if (Object.keys(patch).length === 0) {
      return res.status(400).json({ ok: false, error: 'No editable personal fields provided.' });
    }

    const { error: updErr } = await admin
      .from('staff')
      .update(patch)
      .eq('emp_id', caller.emp_id);

    if (updErr) {
      return res.status(400).json({ ok: false, error: updErr.message });
    }

    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to update profile.' });
  }
});

// ----------------------------------------------------------------------------
// 13TH MONTH PAY DUAL-FINANCE CO-SIGN & PAYOUT EXECUTION (LIVE SUPABASE)
// ----------------------------------------------------------------------------
app.post('/api/payroll/co-sign-thirteenth', async (req, res) => {
  const auth = await authenticateBearer(req, res);
  if (!auth) return;

  const approvalId = typeof req.body?.approval_id === 'string' ? req.body.approval_id.trim() : '';
  if (!approvalId) {
    return res.status(400).json({ ok: false, error: 'approval_id is required.' });
  }

  try {
    const admin = createAdminClient();
    const { data: caller, error: callerErr } = await admin
      .from('staff')
      .select('emp_id, role, account_status, is_locked')
      .eq('auth_user_id', auth.userId)
      .maybeSingle();

    if (callerErr || !caller) {
      return res.status(403).json({ ok: false, error: 'Staff profile not linked to current session.' });
    }
    if (caller.is_locked || caller.account_status === 'Suspended') {
      return res.status(403).json({ ok: false, error: 'Suspended or locked accounts cannot co-sign payroll payouts.' });
    }
    if (!FINANCE_APPROVER_ROLES.has(caller.role)) {
      return res.status(403).json({ ok: false, error: 'Finance, Head Finance, Admin, or Owner role required to co-sign 13th Month Pay.' });
    }

    const { data: approvalRow, error: aprErr } = await admin
      .from('hr_approvals')
      .select('*')
      .eq('id', approvalId)
      .maybeSingle();

    if (aprErr) return res.status(500).json({ ok: false, error: aprErr.message });
    if (!approvalRow) return res.status(404).json({ ok: false, error: 'Approval record not found.' });
    if (approvalRow.action_type !== 'THIRTEENTH_MONTH_PAYOUT') {
      return res.status(400).json({ ok: false, error: 'Record is not a THIRTEENTH_MONTH_PAYOUT approval.' });
    }
    if (approvalRow.status !== 'Pending') {
      return res.status(409).json({ ok: false, error: `Approval is already ${approvalRow.status}.` });
    }

    const record = approvalRow as ApprovalRecord;
    const existingSigners = Array.isArray(record.approved_by) ? record.approved_by : [];
    if (record.requested_by === caller.emp_id || existingSigners.includes(caller.emp_id)) {
      return res.status(403).json({ ok: false, error: 'A second, independent Finance account must co-sign this 13th Month Pay distribution.' });
    }

    const payload = parseThirteenthMonthPayoutPayload(record.payload);
    if (!payload) {
      return res.status(400).json({ ok: false, error: 'Malformed 13th Month Pay payload.' });
    }

    const nextApprovedBy = Array.from(new Set([...existingSigners, caller.emp_id]));
    const isFullyApproved = nextApprovedBy.length >= 2;
    let insertedCount = 0;

    if (isFullyApproved) {
      const empIds = payload.items.map((i) => i.emp_id);
      const { data: staffRows } = await admin
        .from('staff')
        .select('emp_id, name, role, branch')
        .in('emp_id', empIds);

      const staffLookup = new Map<string, Pick<Staff, 'emp_id' | 'name' | 'role' | 'branch'>>(
        ((staffRows ?? []) as Array<Pick<Staff, 'emp_id' | 'name' | 'role' | 'branch'>>).map((s) => [s.emp_id, s])
      );

      const payoutTimesheets = buildThirteenthMonthPayoutTimesheets(payload, record.id, staffLookup);
      const payoutIds = payoutTimesheets.map((t) => t.id);
      const { data: existingTs } = await admin
        .from('timesheets')
        .select('id')
        .in('id', payoutIds);
      const existingIdSet = new Set(((existingTs ?? []) as Array<{ id: string }>).map((r) => r.id));
      const toInsert = payoutTimesheets.filter((t) => !existingIdSet.has(t.id));

      if (toInsert.length > 0) {
        const { error: insErr } = await admin.from('timesheets').insert(toInsert);
        if (insErr) return res.status(500).json({ ok: false, error: insErr.message });
        insertedCount = toInsert.length;
      }
    }

    const nextStatus = isFullyApproved ? 'Approved' : 'Pending';
    const { error: updErr } = await admin
      .from('hr_approvals')
      .update({
        approved_by: nextApprovedBy,
        status: nextStatus
      })
      .eq('id', record.id);

    if (updErr) return res.status(500).json({ ok: false, error: updErr.message });

    return res.json({
      ok: true,
      status: nextStatus,
      insertedCount,
      totalAmount: payload.total_amount
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : '13th month co-sign failed.' });
  }
});

// ----------------------------------------------------------------------------
// PAYSLIP RECEIPT NOTICES & EMPLOYEE ACKNOWLEDGEMENT (FINANCE, HR, ADMIN)
// ----------------------------------------------------------------------------
app.get('/api/payslip-notices/list', async (req, res) => {
  const auth = await authenticateBearer(req, res);
  if (!auth) return;

  try {
    const admin = createAdminClient();
    const { data: caller, error: callerErr } = await admin
      .from('staff')
      .select('emp_id, role, account_status, is_locked')
      .eq('auth_user_id', auth.userId)
      .maybeSingle();

    if (callerErr || !caller) {
      return res.status(403).json({ ok: false, error: 'Staff profile not linked to current session.' });
    }
    if (caller.is_locked || caller.account_status === 'Suspended') {
      return res.status(403).json({ ok: false, error: 'Account is suspended or locked.' });
    }

    const scopeSelf = String(req.query?.scope ?? '').toLowerCase() === 'self';
    const isManager = PAYSLIP_NOTICE_MANAGER_ROLES.has(caller.role);

    let query = admin
      .from('memos')
      .select('*')
      .eq('type', PAYSLIP_NOTICE_MEMO_TYPE)
      .order('created_at', { ascending: false });

    if (!isManager || scopeSelf) {
      query = query.eq('emp_id', caller.emp_id);
    }

    const { data: rows, error: listErr } = await query;
    if (listErr) return res.status(500).json({ ok: false, error: listErr.message });

    const notices = ((rows ?? []) as Memo[])
      .map((m) => parsePayslipNoticeMemo(m))
      .filter((r): r is NonNullable<typeof r> => r !== null);

    return res.json({ ok: true, notices });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to load payslip notices.' });
  }
});

app.post('/api/payslip-notices/send', async (req, res) => {
  const auth = await authenticateBearer(req, res);
  if (!auth) return;

  try {
    const admin = createAdminClient();
    const { appSecretKey } = getConfig();
    const { data: caller, error: callerErr } = await admin
      .from('staff')
      .select('emp_id, name, role, account_status, is_locked')
      .eq('auth_user_id', auth.userId)
      .maybeSingle();

    if (callerErr || !caller) {
      return res.status(403).json({ ok: false, error: 'Staff profile not linked to current session.' });
    }
    if (caller.is_locked || caller.account_status === 'Suspended') {
      return res.status(403).json({ ok: false, error: 'Suspended or locked accounts cannot send notices.' });
    }
    if (!PAYSLIP_NOTICE_MANAGER_ROLES.has(caller.role)) {
      return res.status(403).json({ ok: false, error: 'Finance, Head Finance, HR, Admin, or Owner role required.' });
    }

    const periodKey = typeof req.body?.periodKey === 'string' ? req.body.periodKey.trim().slice(0, 48) : '';
    const periodLabel = typeof req.body?.periodLabel === 'string' ? req.body.periodLabel.trim().slice(0, 120) : '';
    const payoutKind: PayslipPayoutKind =
      req.body?.payoutKind === 'THIRTEENTH_MONTH' ? 'THIRTEENTH_MONTH' : 'CUTOFF';
    const memoText = typeof req.body?.memoText === 'string' ? req.body.memoText.trim().slice(0, 600) : '';
    const rawRecipients = Array.isArray(req.body?.recipients) ? req.body.recipients : [];

    if (!periodKey || !periodLabel) {
      return res.status(400).json({ ok: false, error: 'Period key and label are required.' });
    }
    if (rawRecipients.length === 0 || rawRecipients.length > 500) {
      return res.status(400).json({ ok: false, error: 'Provide between 1 and 500 recipients.' });
    }

    const cleanRecipients: Array<{ empId: string; netPay: number }> = [];
    const seenEmp = new Set<string>();
    for (const item of rawRecipients) {
      const empId = normalizeEmpId((item as { empId?: unknown })?.empId);
      const netPay = Number((item as { netPay?: unknown })?.netPay ?? 0);
      if (!isValidEmpId(empId) || !Number.isFinite(netPay) || netPay < 0) continue;
      if (seenEmp.has(empId)) continue;
      seenEmp.add(empId);
      cleanRecipients.push({ empId, netPay });
    }

    if (cleanRecipients.length === 0) {
      return res.status(400).json({ ok: false, error: 'No valid recipients selected.' });
    }

    // Verify target employees exist in staff table
    const { data: validStaffRows, error: staffErr } = await admin
      .from('staff')
      .select('emp_id')
      .in('emp_id', cleanRecipients.map((r) => r.empId));
    if (staffErr) return res.status(500).json({ ok: false, error: staffErr.message });

    const validEmpSet = new Set(((validStaffRows ?? []) as Array<{ emp_id: string }>).map((s) => s.emp_id));

    // Prevent duplicate Payslip Receipt notices for the same (emp_id, periodKey)
    const { data: existingRows, error: existErr } = await admin
      .from('memos')
      .select('*')
      .eq('type', PAYSLIP_NOTICE_MEMO_TYPE)
      .in('emp_id', Array.from(validEmpSet));
    if (existErr) return res.status(500).json({ ok: false, error: existErr.message });

    const alreadyNotified = new Set<string>();
    for (const row of (existingRows ?? []) as Memo[]) {
      const parsed = parsePayslipNoticeMemo(row);
      if (parsed && parsed.periodKey === periodKey) {
        alreadyNotified.add(parsed.empId);
      }
    }

    const issuerName = decodeName(caller.name, appSecretKey) || caller.emp_id;
    const nowIso = new Date().toISOString();
    const toInsert: Memo[] = [];
    let skippedCount = 0;

    for (const rec of cleanRecipients) {
      if (!validEmpSet.has(rec.empId) || alreadyNotified.has(rec.empId)) {
        skippedCount += 1;
        continue;
      }
      toInsert.push(
        buildPayslipNoticeMemo({
          empId: rec.empId,
          periodKey,
          periodLabel,
          payoutKind,
          netPay: rec.netPay,
          memoText,
          issuedByEmpId: caller.emp_id,
          issuedByName: issuerName,
          issuedByRole: caller.role,
          nowIso
        })
      );
    }

    if (toInsert.length > 0) {
      const { error: insErr } = await admin.from('memos').insert(toInsert);
      if (insErr) return res.status(500).json({ ok: false, error: insErr.message });
    }

    return res.json({
      ok: true,
      sentCount: toInsert.length,
      skippedCount
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to send payslip notices.' });
  }
});

app.post('/api/payslip-notices/remind', async (req, res) => {
  const auth = await authenticateBearer(req, res);
  if (!auth) return;

  try {
    const admin = createAdminClient();
    const { data: caller, error: callerErr } = await admin
      .from('staff')
      .select('emp_id, role, account_status, is_locked')
      .eq('auth_user_id', auth.userId)
      .maybeSingle();

    if (callerErr || !caller) {
      return res.status(403).json({ ok: false, error: 'Staff profile not linked to current session.' });
    }
    if (caller.is_locked || caller.account_status === 'Suspended') {
      return res.status(403).json({ ok: false, error: 'Suspended or locked accounts cannot send reminders.' });
    }
    if (!PAYSLIP_NOTICE_MANAGER_ROLES.has(caller.role)) {
      return res.status(403).json({ ok: false, error: 'Finance, Head Finance, HR, Admin, or Owner role required.' });
    }

    const memoIds = Array.isArray(req.body?.memoIds)
      ? req.body.memoIds.filter((id: unknown): id is string => typeof id === 'string' && id.trim().length > 0).slice(0, 500)
      : [];
    const periodKey = typeof req.body?.periodKey === 'string' ? req.body.periodKey.trim().slice(0, 48) : '';

    if (memoIds.length === 0 && !periodKey) {
      return res.status(400).json({ ok: false, error: 'Specify memoIds or periodKey to remind unacknowledged staff.' });
    }

    let query = admin
      .from('memos')
      .select('*')
      .eq('type', PAYSLIP_NOTICE_MEMO_TYPE)
      .eq('status', 'Unread');

    if (memoIds.length > 0) {
      query = query.in('id', memoIds);
    }

    const { data: rows, error: listErr } = await query;
    if (listErr) return res.status(500).json({ ok: false, error: listErr.message });

    const nowIso = new Date().toISOString();
    let remindedCount = 0;

    for (const row of (rows ?? []) as Memo[]) {
      const parsed = parsePayslipNoticeMemo(row);
      if (!parsed || parsed.responseState !== 'PENDING') continue;
      if (periodKey && parsed.periodKey !== periodKey) continue;

      const updated = applyPayslipReminder(row, nowIso);
      const { error: updErr } = await admin
        .from('memos')
        .update({ status: updated.status, message: updated.message })
        .eq('id', row.id);
      if (!updErr) {
        remindedCount += 1;
      }
    }

    return res.json({ ok: true, remindedCount });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to send reminders.' });
  }
});

app.post('/api/payslip-notices/respond', async (req, res) => {
  const auth = await authenticateBearer(req, res);
  if (!auth) return;

  try {
    const admin = createAdminClient();
    const { data: caller, error: callerErr } = await admin
      .from('staff')
      .select('emp_id, account_status, is_locked')
      .eq('auth_user_id', auth.userId)
      .maybeSingle();

    if (callerErr || !caller) {
      return res.status(403).json({ ok: false, error: 'Staff profile not linked to current session.' });
    }
    if (caller.is_locked || caller.account_status === 'Suspended') {
      return res.status(403).json({ ok: false, error: 'Suspended or locked accounts cannot update payslip notices.' });
    }

    const memoId = typeof req.body?.memoId === 'string' ? req.body.memoId.trim() : '';
    const action = req.body?.action === 'REPORT_ISSUE' ? 'REPORT_ISSUE' : req.body?.action === 'ACKNOWLEDGE' ? 'ACKNOWLEDGE' : null;
    const issueNote = typeof req.body?.issueNote === 'string' ? req.body.issueNote.trim().slice(0, 500) : '';

    if (!memoId || !action) {
      return res.status(400).json({ ok: false, error: 'Valid memoId and action (ACKNOWLEDGE or REPORT_ISSUE) are required.' });
    }
    if (action === 'REPORT_ISSUE' && !issueNote) {
      return res.status(400).json({ ok: false, error: 'Please explain the payslip issue before submitting.' });
    }

    const { data: memoRow, error: readErr } = await admin
      .from('memos')
      .select('*')
      .eq('id', memoId)
      .maybeSingle();

    if (readErr) return res.status(500).json({ ok: false, error: readErr.message });
    if (!memoRow) return res.status(404).json({ ok: false, error: 'Payslip notice not found.' });
    if (memoRow.emp_id !== caller.emp_id) {
      return res.status(403).json({ ok: false, error: 'You can only respond to your own payslip receipt notices.' });
    }

    const updated = applyEmployeePayslipResponse(memoRow as Memo, action, { issueNote });
    const { error: updErr } = await admin
      .from('memos')
      .update({ status: updated.status, message: updated.message })
      .eq('id', memoId)
      .eq('emp_id', caller.emp_id);

    if (updErr) return res.status(500).json({ ok: false, error: updErr.message });

    return res.json({
      ok: true,
      responseState: updated.payload.responseState,
      acknowledgedAt: updated.payload.acknowledgedAt
    });
  } catch (err) {
    return res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to record response.' });
  }
});

app.post('/api/payslip-notices/resolve', async (req, res) => {
  const auth = await authenticateBearer(req, res);
  if (!auth) return;

  try {
    const admin = createAdminClient();
    const { appSecretKey } = getConfig();
    const { data: caller, error: callerErr } = await admin
      .from('staff')
      .select('emp_id, name, role, account_status, is_locked')
      .eq('auth_user_id', auth.userId)
      .maybeSingle();

    if (callerErr || !caller) {
      return res.status(403).json({ ok: false, error: 'Staff profile not linked to current session.' });
    }
    if (caller.is_locked || caller.account_status === 'Suspended') {
      return res.status(403).json({ ok: false, error: 'Suspended or locked accounts cannot resolve issues.' });
    }
    if (!PAYSLIP_NOTICE_MANAGER_ROLES.has(caller.role)) {
      return res.status(403).json({ ok: false, error: 'Finance, Head Finance, HR, Admin, or Owner role required.' });
    }

    const memoId = typeof req.body?.memoId === 'string' ? req.body.memoId.trim() : '';
    const resolutionNote = typeof req.body?.resolutionNote === 'string' ? req.body.resolutionNote.trim().slice(0, 500) : '';
    if (!memoId || !resolutionNote) {
      return res.status(400).json({ ok: false, error: 'memoId and resolutionNote are required.' });
    }

    const { data: memoRow, error: readErr } = await admin
      .from('memos')
      .select('*')
      .eq('id', memoId)
      .maybeSingle();

    if (readErr) return res.status(500).json({ ok: false, error: readErr.message });
    if (!memoRow) return res.status(404).json({ ok: false, error: 'Payslip notice not found.' });

    const resolverName = decodeName(caller.name, appSecretKey) || caller.emp_id;
    const updated = applyPayslipIssueResolution(memoRow as Memo, {
      resolutionNote,
      resolvedByName: resolverName
    });

    const { error: updErr } = await admin
      .from('memos')
      .update({ status: updated.status, message: updated.message })
      .eq('id', memoId);

    if (updErr) return res.status(500).json({ ok: false, error: updErr.message });

    return res.json({ ok: true });
  } catch (err) {
    return res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to resolve issue.' });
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
