---
name: calle-frontend-ux
description: Responsive frontend, mobile touch ergonomics, camera capture fallbacks, and classic Calle Cafe payslip design rules. Use when building or editing React views, Tailwind styles, modals, or mobile navigation in Calle Cafe.
---

# Calle Cafe Frontend & Mobile UX

## Brand Palette & Typography
- Espresso `#1C0F0A`, Bean Core `#120A07`, Roast `#3D2516`, Caramel `#C67C4E`, Latte `#F1E9DB`, Canvas Light `#FAF8F5`.
- App chrome uses **Outfit** (`font-heading`) and **Inter** (`font-body`).
- Use `tabular-nums` for currency amounts, punch times, strikes, PTO balances, and shift hours.

## Mobile & Touch Ergonomics
- Maintain `<= 5` primary destinations in the mobile bottom navigation (`AppShell.tsx`), preserving the `ui-ux-pro-max` ergonomics rule.
- Keep interactive touch targets `>= 44px` (`min-h-[44px]`), with safe-area padding (`safe-pt`, `safe-pb`).
- Avoid forcing horizontal scroll on phones (`375px–430px`); stack grids to 1 column on narrow screens and expand to 2+ columns on `md:` / `lg:`.

## Classic Calle Cafe Payslip
- Preserve the vintage receipt identity in both the responsive screen preview and the off-screen `1056x816` landscape PDF template (`PayslipModal.tsx`):
  - Explicit `Georgia, 'Times New Roman', serif` for **Calle Cafe**, `'Courier New', Courier, monospace` for the ledger, and `Arial, Helvetica, sans-serif` for subtitles/footer.
  - Coffee-cup icons (`☕`) on Earnings rows, Deductions rows, totals, and the motto (`☕ Brewed with hard work and dedication!`).
  - Thick roast border (`8px` on mobile, `12px` on tablet/desktop and PDF), dashed ledger rules, double-bordered Net Pay banner.
- Keep **Print**, **Export PDF**, and **Close** pinned in a sticky top bar; `@media print` in `src/index.css` prints `.payslip-print-area` only.

## Camera & Photo Fallbacks
- `CameraCaptureModal.tsx` must set `playsInline` and `muted` on `<video>`, stop all `MediaStreamTrack`s on close/unmount, and retry `{ video: true, audio: false }` if `{ facingMode: 'user' }` is overconstrained.
- Always surface specific error reasons and keep both **Device Camera** (`<input type="file" accept="image/*" capture="user">`) and **Upload Photo** (`image/*`, `< 5 MB`) available so mobile users can capture selfies even when an iframe blocks `getUserMedia`.

## Graceful Data Errors
- Load multi-table views with `Promise.allSettled` and show `TableAccessBanner` with a **Retry** action when Supabase returns `permission denied` or network errors. Never silently blank the screen.
