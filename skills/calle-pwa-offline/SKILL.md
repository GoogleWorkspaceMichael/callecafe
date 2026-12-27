---
name: calle-pwa-offline
description: Docs-only reference for Calle Cafe's existing VitePWA manifest, Workbox caching, iOS standalone behavior, and offline write queue. Use when maintaining installability, service worker updates, or offline punch syncing.
---

# Calle Cafe PWA & Offline Reference (Docs-Only)

## Existing Setup (Already Configured)
- Configured via `vite-plugin-pwa` in `vite.config.ts`:
  - `registerType: 'autoUpdate'`
  - App name: `Calle Cafe | Workforce`, `short_name: 'Calle Cafe'`, `display: 'standalone'`, `start_url: '/'`
  - Theme `#1C0F0A`, background `#FAF8F5`
  - Icons: `/icons/icon-192.svg`, `/icons/icon-512.svg` (`any maskable`), `/icons/apple-touch-icon-180.svg`
- Workbox caches static assets (`js, css, html, svg, png, woff2`) and uses `CacheFirst` for Google Fonts.
- `index.html` includes iOS standalone tags (`apple-mobile-web-app-capable`, `black-translucent`, `viewport-fit=cover`).

## Guidelines for Future PWA Changes
- Never cache authenticated `/api/*` responses or Supabase private signed photo URLs in Workbox `CacheFirst`.
- Keep offline writes routed through `OfflineQueueDecorator` (`calle_primary_offline_queue` / `calle_audit_offline_queue`) in `src/di/container.ts`, and flush only once a valid session exists.
- Test installability and camera capture outside cross-origin preview iframes (use the standalone shared HTTPS URL on phones/tablets).
- Avoid changing `manifest` `start_url` or icon paths without verifying `public/icons/`.
