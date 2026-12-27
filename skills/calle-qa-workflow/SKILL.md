---
name: calle-qa-workflow
description: Testing, build verification, and Chromebook no-terminal workflow rules for Calle Cafe. Use before proposing setup steps, running checks, or finalizing changes to auth, payroll, UI, or Supabase permissions.
---

# Calle Cafe QA & No-Terminal Workflow

## Chromebook / No-Terminal Constraint
- Never instruct the user to run CLI commands (`supabase ...`, `node ...`, `npm ...`) to operate or fix the live app.
- Secret updates go through AI Studio **Settings -> Secrets**.
- Database schema or grant updates must be delivered as a single copy-pasteable SQL block for **Supabase Dashboard -> SQL Editor -> Run**.

## Verification Checklist After Edits
1. Run `npm test` (Vitest unit suite in `tests/domain.test.ts`).
2. Run `npx tsc --noEmit` to catch type issues across client and server files.
3. Run the production build (`npm run build` / `compile_applet`).
4. Note: `package.json` has no `lint` script; rely on `tsc --noEmit` and Vite build checks instead of inventing unused scripts.
5. After editing `server.ts`, restart the dev server and confirm `GET /api/health` returns `serverAuthReady: true` and `serviceRoleKeyType: "service_role"` (never inspect shell `env`, which omits AI Studio runtime secrets).

## Safe Change Discipline
- Add unit tests for pure logic changes (crypto formats, payroll math, attendance rules, time formatters).
- Keep Demo Mode working alongside Live Supabase Mode.
- When modifying Supabase access control or auth, summarize the security safeguards in plain English and never disable RLS as a shortcut.
