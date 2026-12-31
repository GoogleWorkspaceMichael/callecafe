# Capped-Scroll Floating Header & Adaptive Multi-Device Responsive Polish

Revert the top bar to its signature floating rounded card design with a crisp white fill, cap page scrolling cleanly beneath it so scrolled content never slides behind or above the header, and refine card groupings, grids, and spacing across every screen class—narrow foldable cover displays, mobile phones, unfolded foldables, tablets, and desktops.

> [!IMPORTANT]
> **Confirmed Design Decisions**
> - **Floating Header + Capped Scroll**: Restore the original floating rounded header silhouette with a crisp solid white fill, anchored in a fixed non-scrolling top band while page content scrolls strictly inside a dedicated scroll viewport below it.
> - **Adaptive KPI & Card Density**: Stack KPI cards 1-per-row on ultra-narrow foldable cover screens (`< 360px`), pair KPI cards 2-up on standard phones (`360px+`), and expand to 4-up on wide desktop screens.
> - **Tablet & Unfolded Foldable Experience**: Retain the floating radial navigation button below `1024px` so unfolded foldables and tablets enjoy spacious 2-column card grids (`768px+`), and tune the desktop sidebar width at `1024px` for balanced landscape-tablet proportions.

---

## 1. Overview & Core Concept

Two architectural improvements make Calle Cafe feel genuinely native across every form factor:

1. **Viewport-Capped Scroll Architecture (No Bleed or Pass-Through)**:
   - Instead of letting the entire browser window scroll past a sticky floating header (which caused cards and portraits to slip behind the rounded bar and peek into the top margin above it), the application shell locks to the exact dynamic viewport height (`100dvh`).
   - The floating rounded white header sits in its own non-scrolling top zone, while the main content area scrolls smoothly inside an independent container directly underneath it—creating a clean visual cap right below the header edge. Switching tabs automatically resets the scroll container back to the top.
2. **True Multi-Device Responsive Adaptation**:
   - Audits and refines every major workspace (Staff Portal, My Profile, HR Hub, Finance & Payroll, Manager Command Center, Owner Overview, Supply Chain, Approvals, Activity Monitor, Birthdays, Recipes, Kiosk, and Activation modals) so every device tier feels intentionally proportioned rather than squeezed or stretched.

---

## 2. User Experience & Visual Design

### Device Breakpoint Strategy
| Device Class | Width Range | Layout & Grouping Behavior |
| :--- | :--- | :--- |
| **Foldable Cover Screen** | `280px – 359px` | Single-column KPI cards, compact outer & card padding, zero fixed `min-w-[200px+]` flex overflows, 2-column activation steps & day-pill wrapping, floating radial menu |
| **Mobile Phone** | `360px – 639px` | 2-up paired KPI cards (`min-[360px]:grid-cols-2`) with crisp compact padding so key actions appear higher on screen; single-column primary sections; swipeable contained tables |
| **Unfolded Foldable & Tablet** | `640px – 1023px` | Full-width canvas with floating radial menu; balanced 2-column card groupings (`md:grid-cols-2`) on Profile, Portal, Approvals, and Operations views |
| **Landscape Tablet & Desktop** | `1024px+` | Fixed dark-roast sidebar (`248px` at `1024px`, `276px` at `1280px+`) paired with capped-scroll floating header and 2–4 column analytical grids |

### Capped Floating Header Polish
- **Original Floating Shape, Crisp White Surface**: Rounded `24px` (`rounded-3xl`) floating header with solid white background, subtle hairline stone border, and soft warm elevation shadow sitting cleanly over the warm alabaster canvas.
- **Hard Scroll Cap**: Because page scrolling happens exclusively inside the scroll container beneath the header (with a clean `2–3px` visual gutter between the header card and scrollable pane), no portrait, badge, or card can ever cross behind or above the header.
- **Disciplinary Banner Alignment**: When active, the disciplinary warning banner sits inside the fixed header zone directly beneath the rounded header card so it stays legible without clipping content.

### Card, Grouping & Overflow Audit
- **KPI Summary Strips**: Upgrade 4-card KPI rows across Staff Portal, HR Hub, Finance Hub, Supply Chain, and Owner Overview from `1-col -> sm:2-col` to `1-col (<360px) -> 2-up phones -> 4-up desktop`, using compact responsive padding (`p-3.5 sm:p-5`) and tabular numerals that never clip on 360px screens.
- **Tight Rigid Grids**: Replace rigid unstacked `grid-cols-3`, `grid-cols-4`, and `grid-cols-7` blocks on narrow screens (Portal break/shift metrics, Manager 7-day shift pills, Account Activation 4-step bar, Owner branch mini-metrics) with graceful responsive wrapping or multi-step grids.
- **Foldable-Safe Flex & Search Controls**: Replace hardcoded `min-w-[200px]` / `min-w-[260px]` flex children across Finance, Logistics, Manager, Approvals, and Payslip Receipt Tracker with `min-w-0 w-full sm:min-w-[200px]` so narrow foldable screens never trigger unwanted horizontal page scroll.
- **Comfortable Card Padding & Tablet 2-Column Flow**: Tune card inner padding (`p-4 sm:p-6`) for cleaner phone breathing room and promote key 2-panel pairs (such as My Profile Kiosk QR + Company ID, and Staff Portal secondary panels) to side-by-side `md:grid-cols-2` on unfolded foldables and tablets.

---

## 3. Key Product Decisions & Trade-Offs

| Decision | Chosen Approach | Trade-Off & Rationale |
| :--- | :--- | :--- |
| **Scroll Capping Mechanism** | Lock app shell to `100dvh` with a non-scrolling floating header zone and an inner `overflow-y-auto` main pane | Guarantees scrolled content physically stops beneath the floating rounded header with zero bleed or top-gap peeking, while preserving smooth native momentum scrolling (`overscroll-contain`) |
| **Ultra-Narrow Foldable Threshold (`360px`)** | Pair KPI cards 2-up starting at `360px` instead of `640px`, falling back to 1-up below `360px` | Cuts vertical scrolling in half on normal phones (`360–430px`) while protecting narrow foldable cover screens (`280–344px`) from cramped numbers |
| **Tab Switch Scroll Reset** | Automatically scroll the inner main pane back to `0` whenever the user switches views | Prevents landing halfway down a new screen inside a fixed-viewport scroll shell |
| **Radial Nav Kept on Tablets** | Keep sidebar hidden until `1024px` and expand content grids to 2 columns at `768px` | Gives unfolded foldables and portrait tablets maximum card width instead of losing ~35% of screen width to a permanent sidebar |

---

## 4. Technical Architecture & Component Flow

```
┌─────────────────────────────────────────────────────────────────────────┐
│  VIEWPORT-LOCKED APP SHELL (h-[100dvh] overflow-hidden)                 │
│                                                                         │
│  ┌──────────────┐ ┌───────────────────────────────────────────────────┐ │
│  │ DESKTOP      │ │ FIXED TOP HEADER ZONE (shrink-0, non-scrolling)   │ │
│  │ SIDEBAR      │ │ ┌───────────────────────────────────────────────┐ │ │
│  │ (lg: 248px,  │ │ │ Floating Rounded Crisp-White Header Card      │ │ │
│  │  xl: 276px)  │ │ │ [Mark] Title & Subtitle     [Profile·ID·Site] │ │ │
│  │              │ │ └───────────────────────────────────────────────┘ │ │
│  │              │ │════════════ HARD SCROLL CAP LINE ═════════════════│ │
│  │              │ │ SCROLLABLE WORKSPACE (flex-1 min-h-0 overflow-y)  │ │
│  │              │ │                                                   │ │
│  │              │ │  • < 360px (Foldable Cover): 1-col KPIs, min-w-0  │ │
│  │              │ │  • 360–639px (Phones): 2-up KPIs, compact p-4     │ │
│  │              │ │  • 640–1023px (Unfolded / Tablet): 2-col cards    │ │
│  │              │ │  • 1024px+ (Desktop): 2–4 col analytical grids    │ │
│  │              │ │                                                   │ │
│  │              │ │  (Content clips cleanly here — never passes top)  │ │
│  └──────────────┘ └───────────────────────────────────────────────────┘ │
│  [Floating Radial Menu shown < 1024px (Phones, Foldables & Tablets)]    │
└─────────────────────────────────────────────────────────────────────────┘
```

### Verification Plan
- Verify zero TypeScript errors, clean production build, and all 91 automated domain tests passing.
- Verify across narrow foldable (`320px`), mobile phone (`390px`), unfolded foldable / tablet (`768px`), landscape tablet (`1024px`), and desktop (`1440px`) viewports that:
  - Scrolling caps cleanly right underneath the floating rounded white header with zero pass-through or top peeking.
  - KPI rows, card groupings, tables, modals, and form controls adapt smoothly with zero unwanted horizontal page overflow.
