# Calle Cafe Project Skills

Portable `agentskills.io`-format `SKILL.md` packs documenting the architecture, security rules, payroll conventions, UI ergonomics, and future roadmap for **Calle Cafe V7.0 Workforce & ERP**.

Each folder follows the open `SKILL.md` format (`name` + `description` YAML frontmatter for progressive disclosure) so compatible coding assistants and developers can load only the guidance needed for the task at hand.

| Skill | Status | When to Load |
| --- | --- | --- |
| `calle-frontend-ux` | Active | Editing layouts, mobile bottom nav, camera capture, or classic Calle Cafe payslip views. |
| `calle-security-rls` | Active | Touching `/server.ts`, auth flows, encryption, photo uploads, or Supabase RLS/grants. |
| `calle-payroll-time` | Active | Modifying payroll math, DOLE wage protection, scheduling, or clock-time formatting. |
| `calle-pwa-offline` | Docs-only | Maintaining the existing `VitePWA` manifest, icons, Workbox caching, or offline write queues. |
| `calle-qr-geofence` | Docs-only (Future) | Building the deferred 20-minute rotating QR kiosk, selfie check-in, and 15–20 m GPS geofence. |
| `calle-architecture` | Active | Navigating module boundaries, Express proxy routes on port 3000, or repository adapters. |
| `calle-qa-workflow` | Active | Running verification, writing unit tests, or planning changes without terminal access. |
