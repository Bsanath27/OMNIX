# ADR-001: Design-Token Architecture & Warm Cream Neutral Palette

- **Ticket:** T-000109
- **Status:** Approved (2026-12-02)
- **Deciders:** Sanath B S, architecture-reviewer

## Context
`frontend/tailwind.config.js` currently has `theme: { extend: {} }`, while 12 files (`components/ui/*`, `Sidebar.tsx`, pages) already reference semantic classes (`bg-brand`, `bg-surface-light`, `border-border-light`, `text-content-light`, `text-body-sm`, `rounded-card`, `shadow-subtle`). Because those tokens are undefined, Tailwind generates zero CSS for them. Meanwhile, 89 distinct hex colors (`#FF5C00` ×720, `#2B2926` ×88, `#E8E2D8` ×77, `#FAF7F2` ×27) are mixed with 1,351 cool `slate-*` classes.

## Decision
1. **Single Token Source (CSS Variables + Tailwind `theme.extend`):**
   - Define semantic CSS custom properties in `frontend/src/index.css` under `:root` (light) and `.dark` (dark), and map them in `frontend/tailwind.config.js`.
   - Also expose explicit `-light` / `-dark` utility aliases (`surface-light`, `surface-dark`, `border-light`, `border-dark`, `content-light`, `content-dark`) so existing `ui/*` classes resolve immediately with zero breakage.
2. **Standardize on the Warm Cream / Espresso Stone Neutral Palette:**
   - **Light Surfaces:** `canvas: #FAF7F2`, `surface: #FFFFFF`, `surface-subtle: #F4F1EC`, `border: #E8E2D8`, `border-strong: #D6CEC2`, `content: #1C1B19`, `content-muted: #5C5852`.
   - **Dark Surfaces:** `canvas: #151413`, `surface: #1C1B19`, `surface-subtle: #201F1C`, `border: #2B2926`, `border-strong: #3A3733`, `content: #F5F2EC`, `content-muted: #A39E93`.
3. **WCAG AA Brand Orange:**
   - Primary interactive fill/text: `brand.DEFAULT: #D94800` (white text contrast ~4.65:1, passes AA), `brand.hover: #BF3E00`, `brand.active: #A63600`.
   - Decorative glow/logo accent: `brand.glow: #FF5C00`.
4. **Type Scale & Radii:**
   - `fontSize`: `body: ['14px', '20px']`, `body-sm: ['13px', '18px']`, `caption: ['12px', '16px']`.
   - `borderRadius`: `card: '0.75rem'` (`rounded-xl`), controls `rounded-lg`, pills `rounded-full`.
   - `boxShadow`: `subtle` and `card` tokens matching warm light/dark elevation.

## Rejected Alternatives
- **Cool Slate Neutral Scale:** Rejected by product owner; OMNIX's editorial academic identity uses warm cream and warm espresso stone surfaces.
- **Tailwind-only without CSS Variables:** Rejected because it doubles every surface class with `dark:` overrides.

## Consequences
- Satisfies `AGENT.md` Principle 7 (Zero Hardcoding) for frontend styling.
- Unblocks `T-000115`, `T-000116`, `T-000117`, `T-000118`, `T-000119`.
