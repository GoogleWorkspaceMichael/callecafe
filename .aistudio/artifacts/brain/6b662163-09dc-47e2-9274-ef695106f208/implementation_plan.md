# Blended Single-Canvas Login Page

Redesign the Calle Cafe login screen into a unified single-canvas layout where a compact, full-bleed espresso header seamlessly tucks into an overlapping sign-in card—bringing Employee ID, Password, and Sign In immediately above the fold on mobile without removing any brand details, regional coverage copy, or first-time onboarding fields, and carrying the same refined architecture across desktop.

> [!IMPORTANT]
> **Confirmed Design Decisions**
> - **Banner & Card Blend**: Overlapping cream/white auth card tucked upward into a compact, atmospheric dark espresso top banner.
> - **Information Hierarchy (Zero Details Removed)**: Brand emblem and headline stay in the top banner above the form; the full brand description, regional branch coverage (`All Branches · NCR · Cavite · Rizal · Baguio`), and Demo Mode indicator sit in a quiet integrated footer band directly beneath the sign-in card.
> - **Cross-Device Consistency**: The blended single-canvas layout applies across both Mobile and Desktop viewports, replacing the tall stacked mobile banner and the side-by-side desktop split.
> - **First-Time Login Activation Preserved in Full**: The existing 4-step First-Time Account Activation wizard already collects and encrypts **Mobile Contact Number**, **Personal Email**, and **Birthdate** (Step 2) alongside **Emergency Contact / ICE** (Name, Relationship, Phone) and **Statutory IDs** (Step 4)—all preserved cleanly inside the overlapping auth card.

---

## 1. Overview & Core Concept

Previously, the login screen rendered the dark espresso brand showcase as a tall standalone panel above the sign-in card on mobile (~460px tall), forcing employees to scroll down just to reach the Employee ID input and Sign In button.

The redesigned login experience treats the entire screen as one cohesive editorial canvas:
1. **Compact Full-Bleed Espresso Header**: Anchors the top edge of the viewport (edge-to-edge on both mobile and desktop) with the Calle Cafe emblem, `"by Don Gabriel Corporation"` subtitle, and the core headline (`"Crafted for every branch, brewed on precision."`) framed by a subtle warm caramel radial glow.
2. **Overlapping Auth Card**: Rises upward into the lower edge of the espresso banner via a smooth negative top offset, creating a single crisp layer of depth that immediately presents the Employee ID, Password, Sign In button, and Forgot Password link without vertical scrolling on standard smartphone screens.
3. **Integrated Brand & Coverage Footer**: Preserves every word of the original brand overview and branch coverage metadata directly below the card and PWA install prompt in a calm, unboxed typographic band.

### Preserved Auth & First-Time Activation Flows
All four authentication modes continue operating seamlessly inside the overlapping card container with zero loss of fields or validation:
- **Standard Sign In**: Employee ID, Password, Forgot Password, and Quick Demo Role Switch (in Demo Mode, including `CC-108` to test First-Time Activation).
- **First-Time Account Activation (4 Steps)**:
  1. **Security**: Create & confirm password, pick security question & answer.
  2. **Contact & Personal Details**: Mobile Contact Number (encrypted), Personal Email (encrypted), and **Birthdate** (required; only month & day appear on the monthly staff birthday board).
  3. **1×1 Photo**: Live camera capture or image upload with 1×1 Company ID square cropper.
  4. **ICE & Statutory IDs**: **Emergency Contact (In Case of Emergency)** — Full Name, Relationship, and encrypted Phone Number (shown on Company ID back) — plus SSS, PhilHealth, Pag-IBIG, and TIN (with 30-day first-time hire grace and TIN pending options).
- **New Device Verification**: Registered security question check to trust a new device.
- **Password Recovery**: Employee ID lookup, security question verification, password reset, and HR unlock request when locked.

---

## 2. User Experience & Visual Design

### Above-the-Fold Mobile Ergonomics
- **Compact Banner Height**: Tightens the mobile brand lockup (scaled cup mark + crisp script wordmark + balanced 2-line headline) and safe-area top padding so the visible banner sits around `165–185px` before the card overlap begins.
- **Immediate Sign-In Access**: Inside the overlapping card, compact vertical rhythm brings the `"Welcome back"` heading, Employee ID field, Password field, `"Forgot password?"` link, and full-width `"Sign In"` button comfortably inside a single `667–844px` mobile viewport—no scrolling required to authenticate.
- **Touch-First Controls**: All form inputs maintain comfortable `>= 44px` height, and the primary `"Sign In"` / `"Continue"` buttons use a `48px` touch target for effortless one-handed thumb access.

### Desktop Presence & Proportions
- **Edge-to-Edge Atmospheric Header**: On wider screens, the espresso top banner spans 100% viewport width with subtle roast-and-caramel ambient lighting so the page feels intentional and spacious rather than boxed into a narrow column.
- **Centered Auth Stage**: The overlapping card widens gracefully (`440–460px` max width) with generous inner padding, paired with a balanced wide footer band underneath so desktop copy reads in clean, comfortable lines.

### Visual Polish & Design Tokens
- **Palette**: Deep Espresso (`#2C1D18`) top canvas with warm Caramel (`#C8925A`) radial glow, transitioning into the Warm Alabaster (`#FAF7F2`) page background and crisp elevated white card surface.
- **Single-Elevation Surface**: One refined card elevation with hairline stone border and soft espresso-tinted shadow—no stacked box-in-box borders or heavy accent stripes.
- **Zero Static Pills**: Regional branch coverage (`All Branches · NCR · Cavite · Rizal · Baguio`) and `Demo Mode` indicator are rendered as clean, unboxed metadata separated by middots (`·`), matching refined hospitality typography.

---

## 3. Key Product Decisions & Trade-Offs

| Decision | Chosen Approach | Trade-Off & Rationale |
| :--- | :--- | :--- |
| **Compact Logo Sizing on Login** | Introduce a compact hero sizing option for the cup mark and wordmark on small viewports while keeping desktop generous | Saves ~110px of vertical height on phones without losing the signature animated Calle Cafe cup or `"by Don Gabriel Corporation"` lockup |
| **Placement of Description & Branches** | Relocate the full paragraph and branch coverage list cleanly beneath the card & PWA banner | Keeps 100% of original brand details accessible on the page while prioritizing immediate sign-in ergonomics above the fold |
| **Unified Canvas Across All Auth Modes** | Keep `login`, `setup` (all 4 steps), `device`, and `forgot` inside the overlapping card | Ensures consistent visual polish during onboarding (including personal details, birthdate, and ICE), device verification, and password recovery |
| **Demo Mode Quick-Switch Placement** | Keep the Quick Demo Role Switch inside the lower section of the login card (below the primary Sign In CTA) | Keeps real employee credentials first above the fold while letting evaluators scroll slightly to one-tap switch demo roles (including `New Staff (Activate)` `CC-108`) |

---

## 4. Technical Architecture & Component Flow

```
┌──────────────────────────────────────────────────────────────────────┐
│  FULL-BLEED ESPRESSO TOP BANNER (100% width, warm caramel ambient)   │
│                                                                      │
│                    [ Calle Cafe Cup & Wordmark ]                     │
│                     by Don Gabriel Corporation                       │
│            Crafted for every branch, brewed on precision.            │
│                                                                      │
│      ┌────────────────────────────────────────────────────────┐      │
└──────┤  OVERLAPPING AUTH CARD (-mt overlap, z-10, crisp white)├──────┘
       │                                                        │
       │  Active Auth Mode:                                     │
       │   • login  → Welcome back · Employee ID · Password     │
       │              Forgot password? · Sign In CTA            │
       │              (Demo Mode: Quick Demo Role Switch)       │
       │   • setup  → 4-Step First-Time Account Activation:     │
       │              01 Security (Password & Question)         │
       │              02 Contact (Mobile, Personal Email,       │
       │                 Birthdate)                             │
       │              03 1×1 Photo (Camera / Upload + Crop)     │
       │              04 ICE & IDs (Emergency Contact Name,     │
       │                 Relation, Phone + SSS/PhilHealth/      │
       │                 Pag-IBIG/TIN)                          │
       │   • device → New Device Security Verification          │
       │   • forgot → Password Lookup / Verify / HR Unlock      │
       │                                                        │
       └────────────────────────────────────────────────────────┘
                                   │
                    ┌──────────────┴──────────────┐
                    │  PWA Install Banner (compact)│
                    └──────────────┬──────────────┘
                                   │
       ┌───────────────────────────┴────────────────────────────┐
       │  INTEGRATED BRAND DETAILS & REGIONAL COVERAGE FOOTER   │
       │  Full brand overview paragraph (muted roast prose)     │
       │  ────────────────────────────────────────────────────  │
       │  All Branches · NCR · Cavite · Rizal · Baguio [· Demo] │
       └────────────────────────────────────────────────────────┘
```

### Verification Plan
- Confirm the TypeScript build, linter, and existing automated test suite pass with zero regressions.
- Verify responsive visual proportions at standard mobile (`375×667`, `390×844`) and desktop (`1440×900`) viewports, confirming that Logo + Headline + Employee ID + Password + Sign In fit without vertical scrolling on mobile and that all original brand text, branch list, Demo Mode indicator, and all 4 First-Time Account Activation steps remain intact.
