---
name: calle-security-rls
description: Security rules for Calle Cafe covering server-side secrets, Supabase RLS and table grants, staff_secrets isolation, dual-format ENC- decryption, photo uploads, and multi-auth RPCs. Use when editing server.ts, auth flows, crypto decoders, storage, or SQL policies.
---

# Calle Cafe Security & Supabase RLS

## Secret Boundaries
- Never expose `SUPABASE_SERVICE_ROLE_KEY` or `APP_SECRET_KEY` in client code, `VITE_*` variables, logs, or API responses.
- Keep secrets in AI Studio **Settings -> Secrets** (`process.env`) and empty placeholders in `.env.example`.
- Check runtime configuration via `GET /api/health` (which reports booleans and `serviceRoleKeyType`, never secret values).

## Database Access Control (PostgreSQL)
- Remember PostgreSQL checks **table-level `GRANT`s before RLS policies**.
- `public.staff_secrets` must stay strictly revoked from `PUBLIC`, `anon`, and `authenticated` (`FORCE ROW LEVEL SECURITY`, `service_role` policy only).
- The 16 core tables require `ENABLE ROW LEVEL SECURITY` with role-scoped `TO authenticated` policies (zero anonymous access).
- Grant `SELECT, INSERT, UPDATE, DELETE` to `authenticated` only on RLS-protected CRUD tables; restrict `hr_approvals` to `SELECT, INSERT` (mutations go exclusively through `co_sign_approval` / `reject_approval` RPCs) and `grievances` to `SELECT, INSERT, UPDATE`.
- Grant `SELECT` on `public.staff_directory` (`security_invoker = true`) and `USAGE, SELECT` on sequences in `public`.

## Server Routes & Auth Flows
- Pre-auth routes (`/api/auth/check-status`, `claim-account`, `recovery-question`, `reset-password`, `request-unlock`) return minimal non-secret fields and enforce the 3-attempt recovery lockout with HR `SECURITY_UNLOCK` escalation.
- Protected routes (`/api/auth/complete-setup`, `save-photo-path`, `/api/crypto/action`, `/api/staff/provision`) require a valid `Authorization: Bearer <jwt>` token.
- Reference photos upload to the private `verification_photos` bucket strictly inside `${auth.uid()}/` and are read via signed URLs only.

## Dual-Format Encryption Compatibility
- Decoders in `server.ts`, `CipherService.ts`, and `crypto-proxy` must support both:
  - **V7.0 format**: `reverse(plainText) + "::" + APP_SECRET_KEY`
  - **Legacy `callecafe.txt` format**: `plainText + APP_SECRET_KEY`
  - Plus UTF-8 decoding and up to 2-layer unwrap for double-encrypted anonymous grievance IDs.
- Never downgrade to skipping decryption errors silently; return `[Protected Name]` only when decoding fails with the active key.
