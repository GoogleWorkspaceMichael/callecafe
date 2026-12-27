---
name: calle-architecture
description: Lightweight architecture map for Calle Cafe V7.0 summarizing layers, Express server.ts proxy routes, port 3000 runtime, and data adapters. Use as a quick codebase map instead of scanning the entire repo.
---

# Calle Cafe Architecture Map

## Runtime & Entry Points
- **Server (`server.ts`)**: Express server bound to `0.0.0.0:3000`. Mounts Vite middleware in dev (`"dev": "tsx server.ts"`) and serves `dist/` with SPA fallback in production (`"start": "node server.ts"`).
- **Health Check**: `GET /api/health` returns `{ ok, serverAuthReady, serviceRoleKeyType, missing }`.
- **Frontend (`src/`)**: React 18 + Vite 6 + TypeScript + Tailwind CSS.

## Layer Boundaries
- `src/config/`: Roles, security questions, approval matrix (`constants.ts`), environment flags (`env.ts`).
- `src/core/`:
  - `crypto/CipherService.ts` — routes live crypto to `/api/*` and supports dual-format decoding.
  - `data/DemoDataStore.ts` — demo-mode seed data (used only when `ENV.IS_DEMO_MODE` is true).
  - `repositories/DataRepository.ts` + `writers/` — `SupabaseReader`, `SupabaseWriter`, `CompositeDataWriter`, `OfflineQueueDecorator`, `AuditMirrorWriter`.
  - `adapters/PrivatePhotoStorage.ts` — private `verification_photos` uploads scoped to `${auth.uid()}/`.
  - `utils/timeFormat.ts` — shared `formatManilaTime()` utility (`Asia/Manila`, 12-hour).
- `src/domain/`: Pure TypeScript business rules (`payroll/`, `scheduling/`, `attendance/`, `approvals/`).
- `src/di/container.ts`: Dependency wiring for Supabase client, repositories, cipher, and domain engines.
- `src/features/`: Route views (`auth`, `portal`, `manager`, `hr`, `finance`, `approvals`, `logistics`, `recipes`, `kiosk`).
- `src/components/`: Shared UI (`AppShell`, `PayslipModal`, `CameraCaptureModal`, `RecipePdfModal`, `TableAccessBanner`).
- `supabase/`: `schema.sql`, `security_hardening.sql`, and legacy `functions/crypto-proxy/`.

## Key Conventions
- Live mode uses `server.ts` `/api/*` routes for admin/secret operations instead of requiring Supabase CLI Edge Function deploys.
- Demo Mode must stay functional whenever Supabase env vars are absent.
- Keep `callecafe.txt` untouched as the historical reference for legacy Apps Script compatibility.
