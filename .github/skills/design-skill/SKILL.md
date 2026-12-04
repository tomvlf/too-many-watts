---
name: design-skill
description: >-
  Audience-first, clarity-driven UI and frontend design system tuned for
  Mistral Large 4. Load automatically whenever creating, styling, or reshaping
  web/app interfaces, dashboards, forms, or components. Enforces unmistakable
  clarity, helpful hover/focus explanations, generous anti-cramped spacing,
  plain copy, and distinctive domain-grounded visual craft without generic AI
  slop or confusing artsy gimmicks.
user-invocable: true
---

# Clarity-First Frontend Design (`design-skill`)

Design interfaces that **click instantly** for their real audience — unmistakable,
spacious, calm, and thoughtfully crafted. Distinctive visual identity comes from
warmth, typography, color discipline, and domain-appropriate layout — **never**
at the expense of clarity or ease of use.

## Core Philosophy: Simple, Clear, Unmistakable

1. **Zero extra thinking effort:**
   A busy, non-technical user (e.g., school staff checking holiday cover between
   lessons) should understand what a screen shows, their current status, and
   what to click next within **5 seconds**.
2. **One obvious primary action per screen/section:**
   Give the main action the clearest visual weight (solid primary button in a
   predictable spot). Keep secondary actions visually quieter; separate and
   plainly label destructive actions.
3. **Structure over decoration:**
   Every border, divider, badge, and color must communicate real information —
   never add visual noise just to fill empty space.

---

## Non-Negotiable Usability Rules

### 1. Zero Ambiguity & Helpful Hover Explanations
- **Prefer explicit labels over mystery icons:** Pair icons with plain text
  labels (e.g., `[+] Request holiday`, not a bare `+` icon). Use icon-only
  buttons only for universal micro-controls (`Close ×`, `Prev/Next < >`) and
  always attach an accessible label + tooltip.
- **Explain nuance on hover AND keyboard focus:**
  Attach a clean, readable tooltip (visible on both `:hover` and
  `:focus-visible`, positioned so it never clips off-screen) wherever a user
  might wonder *"what does this mean?"* or *"why can't I click this?"*:
  - **Every disabled control** -> explain *why* it is disabled and what unlocks
    it (e.g., *"Select both a start and end date before submitting"*).
  - **Calculated numbers / allowances** -> show the breakdown on hover (e.g.,
    `"12.5 days left"` -> *"25 annual days − 10 approved − 2.5 pending"*).
  - **Status badges, abbreviations, or color-coded calendar blocks** -> explain
    exact meaning/details on hover (e.g., *"Pending — awaiting line manager
    review"* or *"Partial cover — 2 of 4 department staff already off"*).
  - **Any truncated text or icon-only control** -> reveal full text/action.
- **Never rely on color alone:** Every status combines a soft tinted fill +
  dark readable text label + optional icon/dot. Maintain WCAG AA contrast
  (`>= 4.5:1` for text, `>= 3:1` for interactive controls/borders).

### 2. Generous Breathing Room (Anti-Cramped Spacing Floor)
Use a consistent `4px / 8px` spacing scale and always err toward **more**
whitespace, never less:
- **Page container:** `24px–40px` outer padding on desktop (`16px–20px` on
  mobile). Cap reading/form layouts at `max-width: 680px–760px` and
  dashboards/calendars at `max-width: 1200px–1360px` centered cleanly.
- **Between major sections:** `32px–48px` vertical gap.
- **Inside cards / panels / modals:** `20px–28px` padding (never cramped
  `8px–12px` boxes).
- **Grid / list item gaps:** `16px–24px`.
- **Tables & lists:** Minimum `48px–56px` row height, `16px–20px` horizontal
  cell padding, subtle row dividers — never tightly packed spreadsheet cells.
- **Click/tap targets:** Minimum `40px` height (`44px` on mobile), buttons
  padded at least `10px 18px`.
- **Density caps:**
  - Max **3–4 summary items** across a top row.
  - Max **2–3 columns** of content cards on desktop (collapse cleanly to 1
    column on small screens).
  - **No card-inside-card nesting:** Use whitespace, typography scale, and
    subtle dividers instead of wrapping every sub-group in another bordered
    shadow box.

### 3. Plain, Audience-First Microcopy
- **Speak the user's language, not the database's:** *"Request time off"* (not
  *"Create leave record"*), *"Team calendar"* (not *"Schedule entity view"*).
- **Active, consistent verbs in sentence case:** *"Save changes"* (not
  *"Submit"*). Match button verbs to feedback (*"Approve request"* -> toast
  *"Request approved"*).
- **Helpful empty & error states:** Never show a blank void or vague
  *"Something went wrong"*. Explain plainly what happened and offer the direct
  next action.

---

## Distinctive Visual Craft (Unique Without Being Weird or Generic)

Ground every visual decision in the **subject matter and audience** (e.g., a
school staff holiday portal should feel calm, warm, daylight-friendly, and
trustworthy — like crisp stationery and a clear wall planner, not a neon crypto
app or generic startup template):

1. **Intentional Palette (4–6 named tokens):**
   - **Calm base surface:** Soft off-white / warm paper / cool slate tint
     (e.g., `#F8F9FA` or `#FAF9F6`) with crisp `#FFFFFF` elevated surfaces so
     hierarchy is obvious without heavy shadows.
   - **High-contrast ink:** Deep charcoal/slate (`#182026` / `#1E293B`) for
     primary text and readable muted slate (`#52606D`) for secondary info.
   - **1 primary brand color** anchored to the domain (e.g., deep forest/sage
     or calm navy/teal) for primary actions and active states, plus **1 quiet
     accent** if needed.
   - **Semantic status tints:** Soft pastel background + dark accessible text
     for Approved (green), Pending (amber), Declined/Clash (red), Info (blue).
2. **Clear Typography (1–2 deliberate typefaces):**
   - Pick a clean, friendly, highly legible typeface suited to the domain (e.g.,
     `Plus Jakarta Sans`, `DM Sans`, `Instrument Sans`, `Source Sans 3`,
     `Inter` paired with a warm heading font if helpful).
   - Body text `15px–16px` with `1.5–1.6` line-height; prose lines `<= 75ch`.
   - Use `font-variant-numeric: tabular-nums` on **all** numbers, dates, day
     counts, and tables so columns align effortlessly.
3. **Avoid Generic AI-Slop & Confusing Gimmicks:**
   - No generic purple-blue SaaS gradients, glowing neon dark modes (unless the
     user asked for dark mode), or identical floating card soup.
   - No ALL-CAPS tracked-out eyebrows above every heading, no fake `01/02/03`
     numbers on non-sequential items, no single accented/italicized words inside
     headlines, and no `->` arrows tacked onto every button.
   - **Purposeful motion only:** Smooth, subtle transitions that confirm user
     actions (opening a modal/drawer, selecting dates, hover tooltip reveal,
     saved toast). No gratuitous slide-up animations on every section. Always
     respect `prefers-reduced-motion`.

---

## Two-Step Design Workflow

### Step 1: Compact Design Brief (Before Coding New Pages or Major UI)
Write a concise 10–15 line design block (in your plan or before coding) covering:
1. **Audience & #1 Task:** Who uses this and what must jump out in 5 seconds.
2. **Tokens:** 4–6 named hex colors (surface, card, ink, muted, primary,
   semantic statuses) + typeface(s).
3. **Layout Sketch:** Simple ASCII wireframe showing hierarchy, alignment, and
   breathing room (confirming max widths and density caps).
4. **Clarity & Tooltip Map:** Which statuses, metrics, icons, or disabled states
   get hover/focus explanations.

### Step 2: Build & Run the 5-Second Clarity Audit
Before finishing any UI work, check every screen/component against all 6 items:
1. **5-Second Test:** Can a first-time user tell immediately what this view is
   and what the primary action is?
2. **Breathing Room:** Generous outer padding (`>= 24px` desktop), section gaps
   (`>= 32px`), card padding (`>= 20px`), row height (`>= 48px`), no nested
   card clutter.
3. **Hover & Focus Clarity:** Every metric breakdown, status badge, icon-only
   control, truncated item, and disabled button has a clear, non-clipping hover
   + keyboard-focus explanation.
4. **All Real States:** Loading, empty, error, focus rings, and narrow/mobile
   responsive layout handled cleanly.
5. **Plain Copy:** Active verbs, audience vocabulary, sentence case, zero
   system jargon.
6. **Domain Craft:** Cohesive, welcoming, subject-grounded palette & typography
   — distinct and calm, never generic template slop.
