# ADR-005: Accessibility Target (WCAG 2.2 AA) & Motion Policy

- **Ticket:** T-000113
- **Status:** Approved with User Amendment (2026-12-02)
- **Deciders:** Sanath B S, architecture-reviewer

## Context
The audit found 361 raw `<button>` elements with only 19 `aria-label` attributes, 3 `focus-visible:` rules, sub-AA contrast (`#FF5C00` + white ≈ 3.1:1), 185 `transition-all` usages, and an infinite `focus-ring-pulse` animation.

## Decision
1. **Accessibility Bar:** Target **WCAG 2.2 AA** (≥4.5:1 text contrast, ≥3:1 large text/UI boundaries, visible `:focus-visible` rings, accessible names on all icon-only controls).
2. **Automated Gates:** Add an automated a11y verification script (`npm run test:a11y`) targeting 0 serious/critical axe violations and Lighthouse accessibility ≥ 95 on core views.
3. **Motion Policy (User-Amended):**
   - Replace `transition-all` with targeted properties (`transition-colors`, `transition-transform`, `transition-shadow`, `transition-opacity`) at standard durations (`150ms` colors, `200ms` transforms).
   - Replace the infinite `focus-ring-pulse` with a crisp static `ring-2 ring-brand/40` focus ring.
   - **Per product owner directive:** Do **not** add `prefers-reduced-motion` / `motion-safe:` branching to keep CSS/JSX simple.

## Consequences
- Unblocks `T-000126`, `T-000127`, `T-000128`.
