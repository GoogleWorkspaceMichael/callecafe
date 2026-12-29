# Calle Cafe Visual Polish, Interactive Recipe Book, Shopee-Style Supply Chain & Branch Depletion Analytics

This update unifies KPI icon styling across the workspace with balanced color-matched soft rounded badges, upgrades the Recipe Book into an interactive two-page editorial cafe book with chapter tabs, rebuilds Supply Chain into a Shopee-style delivery tracker connecting **Calle Pastry** with branch Managers (removing Maintenance Job Orders for now), and adds a **Branch Supply Monitor & Order Capacity Analytics** engine that tracks estimated days remaining, recalculates dynamically on early orders, and flags over-capacity / 2× surge orders and perishable spoilage risks.

---

## User Review & Critical Decisions

> [!IMPORTANT]
> Revised to include **Over-Capacity & 2× Order Surge Analytics** (inline surge warnings, perishable freshness/spoilage risk detection, optional branch capacity caps, and outlier-resistant baselines). Review and click **Proceed** whenever ready to build.

- **Confirmed Decision 1 — Uniform Color-Matched KPI Icon Badges**: Every KPI card across Staff Portal, HR Hub, Finance Hub, Manager Command, and Supply Chain shares an identical `44×44px` soft rounded icon badge (`rounded-2xl`, subtle tinted background, hairline matching border, upright Lucide stroke icon) color-matched to its semantic icon—replacing the oversized tilted orange Hustle Badges block.
- **Confirmed Decision 2 — Interactive Two-Page Recipe Book Spread**: Tactile open two-page parchment spread with clickable chapter tabs (Espresso, Cold Brew, Pastry, Seasonal), page-turn navigation, structured ingredient measurements, numbered barista method steps, recipe photo upload, and watermarked PDF export.
- **Confirmed Decision 3 — Multi-Item Supply Requests with Flavor & Volume Quantification**: Branches build multi-item requests covering liquid/bulk materials (`Fresh Milk · 12 L`, `Vanilla Syrup · 4 L`, `Espresso Beans · 10 kg`) and flavored pastries (`Croissant · Plain Butter 20 pcs`, `Croissant · Almond 15 pcs`, with optional tray-to-piece conversion). Managers confirm received quantities per line upon delivery.
- **Confirmed Decision 4 — Maintenance Job Orders Removed**: Removed from the Supply Chain workspace for now so the page focuses 100% on replenishment orders, deliveries, and branch stock analytics.
- **Confirmed Decision 5 — Dynamic Early-Restock Recalculation**: Early orders automatically recalculate runway via quantity-proportional daily usage (`avgDailyUsage`) plus early-restock carryover on multi-day items (with pastry carryover capped for freshness), plus one-tap **Reorder Now**, **Ignore / Dismiss**, and editable **Est. Days**.
- **Revised Decision 6 — Over-Capacity & 2× Order Surge Analytics**:
  - **Normal Order Baseline (Outlier-Resistant Median)**: Tracks each branch+item's typical order size using a median/rolling baseline so a single 2× holiday/catering spike does not falsely distort normal par levels—while still adapting if higher demand repeats across consecutive orders.
  - **Pre-Submit Surge & Capacity Warning**: When a Manager requests `≥ 1.5×` (Elevated) or `≥ 2.0×` (Bulk Surge / Over Capacity) of their branch's normal order—or exceeds an optional editable **Branch Capacity Cap** (e.g., fridge limit `18 L` milk or display limit `30 pcs` croissants)—the form flags it immediately with quick surge reason tags (`Weekend / Holiday Rush`, `Catering / Bulk Event`, `Stock Buffer`) so Calle Pastry knows it's intentional rather than a typo.
  - **Perishable Spoilage Risk Detection**: Compares **Usage Runway** (`qty ÷ dailyBurnRate`) against **Max Freshness Window** (`Pastry: 2 days`, `Dairy: 7 days`). Ordering 2× Almond Croissants (`40 pcs` when daily burn is `10 pcs/day` = 4 days of stock) explicitly flags a **Spoilage Risk (~20 pcs projected surplus past 2-day freshness limit)** for both the Manager and Calle Pastry before dispatch!
  - **Branch Capacity Analytics Card**: Inside the Supply Monitor, Managers, Admin, and Calle Pastry see each branch's **Normal Avg Order vs. Latest Order (% variance)**, **Over-Capacity / Surge Flags**, and **Freshness vs. Usage Runway** side by side.
- **Local-Only Scope Preserved**: All changes remain strictly in local development until you explicitly ask to push live.

---

## 1. Overview & Core Concept

### What It Does
1. **Unified KPI Icon System**: Introduces one clean, cohesive soft icon-badge treatment across all KPI strips so Hustle Badges matches PTO Balance, Monthly Strikes, and Unread Memos in visual weight and balance.
2. **Editorial Cafe Recipe Book**: Replaces the plain gradient card list with a tactile two-page open book spread featuring chapter tabs, a quick Table of Contents index, framed photography (or archival plate artwork when no photo is uploaded), structured ingredient ledgers with tabular numbers, numbered barista steps, and watermarked PDF export.
3. **Shopee-Style Calle Pastry & Branch Supply Chain Tracker**:
   - **Order Stages**: `To Ship` (Pending) → `To Receive` (In Transit) → `Arrived / To Confirm` (Delivered with Rider Photo) → `Completed` (Manager Verified with Itemized Counts).
   - **Calle Pastry Dispatch Authority**: Staff belonging to branch **Calle Pastry** or role **Pastry** (plus Logistics & Admin) receive full Supply Chain access to accept & dispatch orders and submit quick arrival photo proof.
   - **Branch Manager Receiving**: Managers create multi-item requests, track incoming deliveries, inspect arrival photos, and confirm actual received quantities per pastry flavor and liter volume.
4. **Branch Supply Monitor & Order Capacity Analytics**:
   - Tracks each branch's verified deliveries per item & flavor (`Calle Taft · Fresh Barista Milk`, `Calle Tagaytay · Croissant (Almond)`, `Calle Taft · Vanilla Syrup`).
   - Dynamically computes **Days Remaining**, **Early-Restock Carryover**, **Order Size vs. Normal Capacity (`1.5×` / `2.0×` Surge Flag)**, and **Perishable Spoilage Risk** (Usage Days vs. Freshness Ceiling).
   - Alerts Managers when an item reaches **≤ 1 day remaining** with one-tap **Reorder Now** or **Ignore / Dismiss**, and warns both Managers and Calle Pastry whenever an incoming order exceeds normal capacity or freshness limits.

### Target Audience & Personas
- **Baristas & Kitchen Staff**: Read standardized drink and pastry recipes in an editorial book layout and view balanced Staff Portal metrics.
- **Calle Pastry Commissary & Riders** (`branch: Calle Pastry` or `role: Pastry` / `Logistics`): Process incoming `To Ship` orders (with instant visibility into any 2× surge reason or spoilage warning before baking!), snap arrival photo proof on drop-off, and review cross-branch demand in the Supply Monitor.
- **Branch Managers & Supervisors**: Place multi-item requests with capacity/spoilage guardrails, verify received quantities per flavor/liter, and act on (or dismiss) 1-day-left supply reminders for their branch.

### Key Value
- Prevents both **stock-outs** (1-day-left restock alerts) and **over-ordering waste** (2× surge detection + pastry/dairy spoilage warnings + editable branch capacity limits).
- Keeps Managers in complete control via one-tap **Ignore / Dismiss**, **Edit Days**, and **Edit Capacity Cap**.

---

## 2. User Experience & Visual Design

### Key User Flows

#### Flow A: Balanced KPI Cards (Staff Portal & All Hubs)
1. Staff opens Staff Portal and sees the 4-card KPI strip (`PTO Balance`, `Monthly Strikes`, `Hustle Badges`, `Unread Memos`).
2. Every icon sits inside an identical `44×44px` soft rounded container (`rounded-2xl`, `border`, upright Lucide icon `h-5 w-5`) color-matched to its icon meaning:
   - **PTO Balance** (`CalendarPlus`): Soft emerald tint with forest icon.
   - **Monthly Strikes** (`Clock`): Soft amber tint when clear, soft rose tint when strikes exist.
   - **Hustle Badges** (`Flame`): Soft warm orange tint with orange flame icon (no heavy gradient fill, no tilt).
   - **Unread Memos** (`Bell`): Soft caramel tint with warm caramel bell icon.
3. The same uniform soft icon badge pattern is applied across HR Hub, Finance Hub, Manager Command, and Supply Chain KPI strips.

#### Flow B: Reading & Managing the Two-Page Recipe Book
1. User opens **Recipe Book** and sees top **Chapter Tabs** (`All Recipes`, `Signature Espresso`, `Slow-Steep Reserve`, `Artisan Pastry`, `Seasonal & Non-Coffee`), live search, a Table of Contents drawer toggle, and an **Add Recipe** button.
2. On desktop/tablet, the main stage renders an **open two-page hardcover spread** with a subtle vertical center spine shadow:
   - **Left Page**: Chapter kicker & folio number (`Page 01 of 04`), recipe photo frame (or archival cafe plate when no photo is uploaded), quick spec bar (`Category · Yield · Confidential`), and **Ingredients Ledger** with hairline dividers and aligned quantities.
   - **Right Page**: Editorial serif title (`Playfair Display`), hairline rule, numbered **Barista Method** steps with comfortable reading spacing (`leading-relaxed`), quick notes, and footer controls (**Previous Page**, **Next Page**, **Upload/Change Photo**, **Export Watermarked PDF**).
3. On mobile, pages stack smoothly into a single parchment card with thumb-friendly **Prev / Next** page controls.

#### Flow C: Shopee-Style Supply Chain & Flavored Pastry Receiving
1. **Create Multi-Item Request with Live Capacity Check**: Manager clicks **New Supply Request**, picks branch & note, and adds multiple line items across `Pastry`, `Dairy`, `Syrup`, `Beans`, `Packaging`, or `Cleaning`. Selecting `Pastry` exposes quick **Flavor / Variant** selection (`Plain Butter`, `Almond`, `Pain au Chocolat`, `Matcha Cream`, `Ham & Cheese`, `Biscoff`, or custom flavor) with piece counts and an optional `Trays × Pcs/Tray` calculator.
   - If any line item is **≥ 1.5× normal order** or exceeds the branch's **Capacity Cap**, an inline amber/crimson guardrail banner appears immediately showing the multiplier (`2.0× normal avg`), projected days of supply, any **Spoilage Risk** for pastries/dairy, and quick **Surge Reason** tags (`Weekend Rush`, `Catering / Event`, `Holiday Buffer`).
2. **Calle Pastry Accepts & Dispatches (`To Ship` → `To Receive`)**: Calle Pastry staff (`branch === 'Calle Pastry'` or `role === 'Pastry'` / `Logistics` / `Admin`) see the itemized flavor & liter breakdown—plus any **Surge / Over-Capacity Flag** and Manager's surge reason—confirm rider/van, and tap **Accept & Dispatch**.
3. **Calle Pastry Arrives & Takes Photo (`To Receive` → `Arrived / To Confirm`)**: Upon arrival at the branch, the Calle Pastry rider only needs to snap/upload a **Proof of Delivery Photo** and tap **Confirm Delivered**.
4. **Branch Manager Verifies Received Quantities (`Arrived / To Confirm` → `Completed`)**: Manager views the arrival photo and enters actual received quantities per flavor and per liter (with a fast **Match All** button), plus optional discrepancy notes, then clicks **Confirm Receipt**.

#### Flow D: Branch Supply Monitor & Over-Capacity Analytics
1. **Top Reminder Strip (Actionable & Dismissible)**: Whenever a branch has supplies estimated at `≤ 1 day remaining` (and not already reordered in `To Ship` / `To Receive`), a clean reminder strip appears at the top of Supply Chain with one-tap **Reorder Now** (pre-filled) or **Ignore / Dismiss**.
2. **Dedicated "Supply Monitor" Tab (Runway + Capacity Analytics)**:
   - Sits cleanly alongside the 4 order tabs (`Supply Monitor`, `To Ship`, `To Receive`, `To Confirm`, `Completed`).
   - Summary KPI strip shows: **Needs Reorder (≤1d)**, **Over-Capacity / Surge Orders**, **Spoilage Risk Items**, and **Tracked Branch Supplies**.
   - Filterable by **Branch** (`All Branches` for Admin / Calle Pastry; scoped to Manager's branch by default) and **Alert Status** (`Needs Order ≤1d`, `Over-Capacity / Spoilage Risk`, `Low 2d`, `Healthy`, `Ignored`).
   - Each branch+item analytics row shows:
     - **Item & Flavor** + **Branch**
     - **Last Delivery vs. Normal Order**: e.g., `24 L verified 1d ago · Normal avg 12 L (+100% / 2.0× Bulk Surge)`
     - **Usage Runway vs. Freshness Limit**: Clean runway bar showing estimated days left, early-restock carryover note if applicable, and an explicit **Spoilage Risk** warning when a perishable batch (`Pastry` > 2d or `Dairy` > 7d) exceeds its freshness window (`"Usage: 4d · Max Freshness: 2d · Est. ~20 pcs surplus risk"`).
     - **Inline Controls**: **Edit Est. Days**, **Set Capacity Cap** (e.g., max `18 L` or `30 pcs`), **Reorder Now**, and **Ignore / Restore**.
     - **Pending Order Awareness**: Automatically suppresses urgent restock nagging when an active `To Ship` / `To Receive` order already covers that item+flavor.

### Visual Identity & Theme
- **Aesthetic Direction**: Warm Cafe Editorial meets Crisp Operational ERP—preserving Calle Cafe's signature warm espresso (`#1C0F0A`), roast (`#3D2516`), caramel (`#C67C4E`), and warm alabaster parchment (`#FAF8F5` / `#FBF8F2`).
- **Typography & Hierarchy**:
  - Workspace Chrome & Supply Monitor: `Outfit` display + clean sans body with strict `tabular-nums` on every liter volume, piece count, multiplier (`2.0×`), percentage variance (`+100%`), and runway day count.
  - Recipe Book Editorial Pages: `Playfair Display` serif headings + comfortable body prose with hairline stone dividers and zero pill clutter.
- **No Fake Scores or Telemetry**: Every warning, multiplier, spoilage estimate, and runway countdown is 100% deterministic math computed from real verified delivery history and configurable branch limits.

### Interactive Feedback & Motion
- Smooth `150–200ms` transitions on recipe page turns, supply stage tabs, and alert dismissal (honoring `prefers-reduced-motion`).
- Content-adaptive loading skeletons on both Recipe Book and Supply Chain views.
- Clear empty states and toast confirmations for dispatch, photo upload, receiving confirmation, and alert dismissal.

---

## 3. Key Product Decisions & Trade-Offs

### Decision 1: Outlier-Resistant Baseline + Over-Capacity & Spoilage Guardrails
- **Chosen Approach**:
  - Compute each branch+item's **Normal Order Size** using the **median** of verified deliveries (resistant to a single 2× holiday spike), and flag any request/delivery that is `≥ 1.5×` (`Elevated`), `≥ 2.0×` (`Over-Capacity / 2× Surge`), or exceeds the branch's optional **Max Capacity Cap**.
  - For perishables (`Pastry` max 2 days, `Dairy` max 7 days), compare `projectedUsageDays = qty / learnedDailyRate` against `maxFreshnessDays`: whenever `projectedUsageDays > maxFreshnessDays`, compute the estimated surplus quantity at risk of spoilage (`excessQty = round(qty - learnedDailyRate * maxFreshnessDays)`) and warn both the Manager (pre-submit) and Calle Pastry (on `To Ship`).
  - For shelf-stable supplies (`Syrup`, `Beans`, `Packaging`, `Cleaning`), ordering `2×` cleanly doubles the estimated days remaining without a spoilage alert while still logging the `2.0× Bulk Order` badge so Finance/Admin/Calle Pastry can see why consumption stretched longer.
- **Why**: Ordering 2× normal volume means two completely different things in a cafe: for syrups/beans it extends runway safely, whereas for croissants/milk it risks real spoilage waste or fridge overflow unless there's a verified event/rush. Separating **Usage Runway** from **Freshness Limit** + requiring a quick surge tag handles both accurately.
- **Alternatives Considered**: Hard-blocking Managers from ordering above 1.5×. Rejected because real holiday rushes and catering orders legitimately need 2× volume—a smart warning + reason tag prevents typos without blocking real operations.

### Decision 2: Dynamic Quantity-Proportional Burn Rate + Early-Restock Carryover
- **Chosen Approach**: Compute `learnedDailyRate = sum(priorVerifiedQtys) / totalDaysBetweenFirstAndLatestDelivery` across verified history so larger or smaller orders scale runway proportionally. On early restocks, carry over remaining stock into the new batch runway (capped by freshness on pastries). Before 2 deliveries exist, use editable category defaults (`Pastry: 2d`, `Dairy: 4d`, `Beans: 6d`, `Syrup: 10d`, `Packaging: 10d`, `Cleaning: 14d`).

### Decision 3: Smart Suppression + One-Tap "Ignore / Dismiss"
- **Chosen Approach**: Automatically suppress restock alerts when a matching `To Ship` / `To Receive` order is already open for that branch and item, AND let Managers click **Ignore** on any alert to silence it strictly for the current delivery cycle (auto-resets after the next verified delivery).

### Decision 4: Per-Flavor Pastry Line Items + Calle Pastry Role/Branch Access
- **Chosen Approach**: Represent each pastry flavor (`Croissant · Plain Butter`, `Croissant · Almond`, `Croissant · Pain au Chocolat`) and liquid material (`Fresh Milk · L`, `Vanilla Syrup · L`) as structured line items inside supply requests (backward-compatible with legacy rows). Add `Pastry` to official store roles and grant Supply Chain fulfillment access whenever `user.branch === 'Calle Pastry'` OR `user.role === 'Pastry'` OR `user.secondary_roles.includes('Pastry')` OR `user.role === 'Logistics'` OR `user.role === 'Admin'`.

---

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

### Architecture & Component Diagram

```text
┌──────────────────────────────────────────────────────────────────────────┐
│                       Shared UI & Design Primitives                      │
│  ┌──────────────────────────────┐   ┌─────────────────────────────────┐  │
│  │ Unified Soft KPI Icon Badges │   │ Editorial Serif + Parchment CSS │  │
│  │ (color-matched, 44x44px)     │   │ (two-page book spread & spine)  │  │
│  └──────────────┬───────────────┘   └────────────────┬────────────────┘  │
└─────────────────┼────────────────────────────────────┼───────────────────┘
                  │                                    │
                  ▼                                    ▼
┌───────────────────────────────────┐  ┌───────────────────────────────────┐
│ Dashboard Hubs (KPI Consistency)  │  │ Interactive Recipe Book           │
│ • Staff Portal  • HR Hub          │  │ • Chapter Tabs & Search           │
│ • Finance Hub   • Manager Command │  │ • Two-Page Open Spread + Index    │
└───────────────────────────────────┘  │ • Photo Upload + Watermarked PDF  │
                                       └───────────────────────────────────┘

┌──────────────────────────────────────────────────────────────────────────┐
│     Supply Chain, Calle Pastry Delivery & Branch Capacity Analytics      │
│         (Maintenance Job Orders removed from workspace for now)          │
│                                                                          │
│  ┌────────────────────┐      ┌────────────────────────────────────────┐  │
│  │ Access & Role Gate │─────▶│ Supply Chain & Capacity Analytics Eng. │  │
│  │ • Calle Pastry /   │      │ • Multi-item + Flavor/Variant parser   │  │
│  │   Pastry / Admin / │      │ • Tray-to-piece & Liter unit presets   │  │
│  │   Logistics        │      │ • Variance calculator (Req vs Recv)    │  │
│  │ • Branch Managers  │      │ • Qty-weighted burn + Early carryover  │  │
│  └────────────────────┘      │ • Median baseline + 1.5x/2x Surge flag │  │
│                              │ • Freshness limit & Spoilage estimator │  │
│                              │ • Active-order suppression + Ignore    │  │
│                              └───────────────────┬────────────────────┘  │
│                                                  │                       │
│     ┌────────────────────────────────────────────┴───────────────┐       │
│     ▼                                                            ▼       │
│  ┌────────────────────────────────────────┐   ┌───────────────────────┐  │
│  │ Shopee-Style Fulfillment Pipeline      │   │ Branch Supply Monitor │  │
│  │ To Ship ──▶ To Receive ──▶ To Confirm  │   │ • Days-remaining bar  │  │
│  │ (Surge tag) (In Transit)   (Photo)     │   │ • ≤1d Reorder Alerts  │  │
│  │                              │         │   │ • 2x Surge & Spoilage │  │
│  │                              ▼         │   │   Risk Analytics      │  │
│  │                          Completed     │──▶│ • Edit Days / Max Cap │  │
│  │                         (Verified Qty) │   │ • Reorder / Ignore    │  │
│  └────────────────────────────────────────┘   └───────────────────────┘  │
└──────────────────────────────────────────────────────────────────────────┘
```

### Data Model & State
- **Supply Request Record (Enhanced & Backward-Compatible)**:
  - Retains existing columns (`id`, `item`, `qty`, `unit`, `reason`, `requested_by`, `branch`, `req_type`, `status`, `assigned_driver`, `verified_qty`, `verification_note`, `verified_by`, `created_at`).
  - Adds structured `items[]` (`id`, `name`, `flavor`, `category`, `unit`, `requested_qty`, `received_qty`, `tray_count`, `pcs_per_tray`, `item_note`), `surge_reason`, `delivery_photo`, `dispatched_at`, `dispatched_by`, `delivered_at`, `delivered_by`, `delivery_note`, and `verified_at`.
  - Pure helper normalizes legacy single-item rows into a 1-item `items[]` array automatically.
- **Branch Supply Analytics Preferences (Local Persisted State)**:
  - Keyed by `branch::itemName::flavor`:
    - `estimatedDaysOverride` (optional Manager-tuned lifespan per batch)
    - `maxCapacityCap` (optional Manager/Admin storage or display cap, e.g., `18 L` fridge limit or `30 pcs` display cap)
    - `dismissedForDeliveryId` (silences a restock reminder strictly for that delivery cycle; auto-resets on the next verified delivery)
- **Seed Data**: Enriched with realistic multi-cycle completed & pending deliveries across branches (including an item nearing `1 day left`, an early restock, and a `2×` surge order example) plus extra Recipe Book chapters so every feature is immediately demonstrable.

### Interactive Component & State Mapping
- **KPI Icon Badge Component**: Consistent `44×44px` soft rounded tinted container across Staff Portal, HR Hub, Finance Hub, Manager Command, and Supply Chain.
- **Recipe Book Spread**: Chapter tabs, search, Table of Contents jump, Prev/Next spread controls, image compression upload, and watermarked PDF export modal.
- **Supply Chain Workspace (5 Clean Tabs)**:
  1. **Supply Monitor (Runway & Capacity Analytics)**: Branch filter, status filter (`Needs Order ≤1d`, `Over-Capacity / Spoilage`, `Low 2d`, `Healthy`, `Ignored`), normal median vs. latest order variance, freshness vs. usage runway bar, inline **Edit Est. Days** & **Set Max Cap**, one-tap **Reorder Now**, and **Ignore / Restore**.
  2. **To Ship (`Pending`)**: Shows itemized flavor/liter list + any **Over-Capacity / 2× Surge & Spoilage Alert**; Calle Pastry taps **Accept & Dispatch**.
  3. **To Receive (`In Transit`)**: Calle Pastry rider taps **Take Delivery Photo & Confirm Delivered** upon arriving at the branch.
  4. **To Confirm (`Delivered`)**: Branch Manager inspects arrival photo, enters received quantities per flavor/material (or clicks **Match All**), and taps **Confirm Receipt**.
  5. **Completed (`Verified`)**: Permanent receiving history with photo thumbnail and variance indicators feeding directly into the **Supply Monitor**.
- **Automated Domain Tests**:
  - Unit tests covering Calle Pastry authorization, multi-item pastry flavor + liter quantification, tray-to-piece math, receiving discrepancy calculation, quantity-proportional burn rate, early-restock carryover, median outlier-resistant baseline, `1.5×`/`2.0×` over-capacity detection, perishable spoilage surplus calculation, active-order suppression, and per-cycle alert dismissal.
