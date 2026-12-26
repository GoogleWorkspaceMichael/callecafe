// One-time setup: create a Supabase Auth login for every staff row that has none,
// then link it through staff.auth_user_id.
//
// Run from the project folder (never put the service role key in .env or in the browser):
//   SUPABASE_URL=https://YOUR_REF.supabase.co SUPABASE_SERVICE_ROLE_KEY=... node scripts/link-auth-users.mjs
//
// Login email matches src/context/AuthContext.tsx: EMP-001 -> emp-001@callecafe.local
// Writes temp-passwords.csv in the current folder. Hand those out, then delete the file.

import { createClient } from '@supabase/supabase-js';
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const url = process.env.SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !serviceKey) {
  console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY first.');
  process.exit(1);
}

const admin = createClient(url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false }
});

const { data: staff, error } = await admin
  .from('staff')
  .select('emp_id, name, auth_user_id')
  .is('auth_user_id', null);
if (error) throw error;

console.log(`${staff.length} staff row(s) without a login.`);

const rows = [];
for (const s of staff) {
  const email = `${s.emp_id.trim().toLowerCase()}@callecafe.local`;
  const password = randomBytes(9).toString('base64url');

  const { data, error: createErr } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true
  });
  if (createErr) {
    console.error(`FAILED ${s.emp_id}: ${createErr.message}`);
    continue;
  }

  const { error: linkErr } = await admin
    .from('staff')
    .update({ auth_user_id: data.user.id })
    .eq('emp_id', s.emp_id);
  if (linkErr) {
    console.error(`LINK FAILED ${s.emp_id}: ${linkErr.message}`);
    continue;
  }

  rows.push(`${s.emp_id},${email},${password}`);
  console.log(`OK ${s.emp_id}`);
}

writeFileSync('temp-passwords.csv', 'emp_id,email,temp_password\n' + rows.join('\n') + (rows.length ? '\n' : ''));
console.log(`Done. ${rows.length} linked. Temporary passwords are in temp-passwords.csv. Hand them out, then delete that file.`);