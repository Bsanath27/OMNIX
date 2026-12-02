# OMNIX UI/UX Remediation Plan

Source: UI/UX audit of 2026-12-01 (scorecard 4–6.5/10). Screenshots: `scratch/ui_audit/` in the conversation artifact folder. Tickets: **T-000109 – T-000130**.

> Visual coverage caveat: only Home was captured visually; deep-link screenshots rendered Home (see T-000125). Video/Slide Studio findings come from user-provided screenshots; the rest from code metrics.

## 1. Ticket board by category

### A. Architectural decisions — **needs_review** (human sign-off required before dependents start)

| Ticket | Decision | Status |
|---|---|---|
| T-000109 | ADR-001 Design-token architecture, single neutral palette, theming | needs_review |
| T-000110 | ADR-002 `ui/*` primitives vs AGENT.md Principle 8 (needs amendment) | needs_review |
| T-000111 | ADR-003 Home IA: single mode selector | needs_review |
| T-000112 | ADR-004 Responsive shell, breakpoints, sidebar rail/drawer | needs_review |
| T-000113 | ADR-005 WCAG 2.2 AA target, CI gates, motion policy | needs_review |
| T-000114 | ADR-006 Decompose SlideStudioView / ChapterDashboard | ready (blocked on T-000110) |

### B. Flaw-resolution tickets

| Category | Ticket | Resolves flaw | Pri | Effort | Depends on |
|---|---|---|---|---|---|
| Design system | T-000115 Wire tokens into Tailwind | 1 | p0 | s | 109 |
| Design system | T-000116 Migrate hex/mixed neutrals to tokens | 3 | p1 | l | 115 |
| Design system | T-000117 4/8pt spacing + radius scale | – | p2 | m | 115 |
| Design system | T-000121 Unify selected/primary state | 3 | p1 | m | 115, 110 |
| Typography & colour | T-000118 12px type floor | 4 | p0 | m | 115 |
| Typography & colour | T-000119 WCAG AA contrast fixes | 4 | p0 | s | 115 |
| UX / Home | T-000120 Single composer mode selector | 2 | p0 | m | 111, 115 |
| UX / states | T-000122 MediaThumb skeleton/fallback/retry | 5 | p0 | m | 110, 115 |
| UX / white-label | T-000123 Remove infra label, dup theme toggle, breadcrumb | 8 | p1 | xs | – |
| Layout | T-000124 Responsive shell + fluid grids | 6 | p0 | m | 112, 115 |
| Bug | T-000125 Deep links render Home? | – | p1 | s | – |
| Accessibility | T-000126 IconButton + raw button migration + lint | 7 | p1 | l | 110, 113, 115 |
| Accessibility / tests | T-000127 axe + Lighthouse gate, full re-audit | 7 | p1 | m | 113, 119, 124, 126 |
| Motion | T-000128 Motion cleanup | 7 | p2 | s | 113 |
| Maintainability | T-000129 Split SlideStudioView | 9 | p1 | xl | 114 |
| Maintainability | T-000130 Split ChapterDashboard | 9 | p1 | xl | 114 |

## 2. Architectural decisions — proposed positions for review

**ADR-001 Tokens (T-000109).** Recommended: Tailwind `theme.extend` backed by CSS variables (`--surface-0/1/2`, `--border`, `--content`, `--content-muted`, `--brand`). Single cool-neutral scale (slate), warm hex values mapped onto it. Brand `#E04A00`-class value for text/fills (≥4.5:1 with white); `#FF5C00` retained for glows/illustration. *Rejected:* Tailwind-only (dark mode doubles every class: 632 `dark:` today); adopting a third-party token set (conflicts with AGENT.md §8 brand rules).

**ADR-002 Primitives vs Principle 8 (T-000110).** Principle 8 forbids micro-components and mandates 4 views, yet `ui/Button, Card, Chip, Input, Tabs, EmptyState, StatusDot` already exist. Recommended amendment: *"`components/ui/*` primitives are allowed when used in ≥3 places or when they carry accessibility behaviour; feature modules may be split into folders without adding new top-level views."* Enforce via ESLint rule against raw `<button>`. **This changes an inviolable rule — explicit human approval needed.**

**ADR-003 Home IA (T-000111).** Recommended: one composer mode selector (Auto default) + template grid. Remove the capability pill row and duplicate toolbar chips; sidebar remains global navigation. Manual mode overrides auto-routing and shows as a removable chip.

**ADR-004 Responsive shell (T-000112).** Recommended: `lg` ≥1024 full sidebar (256px), `md` 768–1023 icon rail (64px), `<md` drawer; collapsed state persisted; minimum supported width 768px; studio inspectors become slide-over drawers below `lg`.

**ADR-005 A11y & motion (T-000113).** Recommended: WCAG 2.2 AA; Lighthouse a11y ≥95 and axe 0 serious/critical as CI gates; durations 150ms (colour) / 200ms (transform); `transition-all` banned; infinite animations only for spinners; `motion-safe:` mandatory.

**ADR-006 Decomposition (T-000114).** Recommended: extract hooks/state first, then presentational regions into `components/slides/*` and `components/dashboard/*`; no behaviour change; screenshot-diff and e2e after each extraction. Blocked until ADR-002 is decided (Principle 8).

## 3. Execution phases

```mermaid
flowchart LR
  subgraph P0["Phase 0: Decide (needs_review)"]
    A1[T-109 Tokens]; A2[T-110 Primitives]; A3[T-111 Home IA]; A4[T-112 Shell]; A5[T-113 A11y/Motion]; A6[T-114 Split]
  end
  subgraph P1["Phase 1: Foundations"]
    T115[T-115 Wire tokens]; T123[T-123 Cleanup]; T125[T-125 Deep-link bug]
  end
  subgraph P2["Phase 2: Highest-impact fixes"]
    T118[T-118 Type floor]; T119[T-119 Contrast]; T120[T-120 Home]; T122[T-122 MediaThumb]; T124[T-124 Responsive]
  end
  subgraph P3["Phase 3: Consistency & a11y"]
    T116[T-116 Palette]; T121[T-121 Selected state]; T126[T-126 IconButton]; T117[T-117 Spacing]; T128[T-128 Motion]
  end
  subgraph P4["Phase 4: Structure & proof"]
    T129[T-129 Split Slide]; T130[T-130 Split Dashboard]; T127[T-127 A11y gate + re-audit]
  end
  A1-->T115; A2-->T122; A2-->T126; A2-->T121; A3-->T120; A4-->T124; A5-->T126; A5-->T128; A2-->A6; A6-->T129; A6-->T130
  T115-->T118; T115-->T119; T115-->T120; T115-->T122; T115-->T124; T115-->T116; T115-->T117
  T119-->T127; T124-->T127; T126-->T127
```

| Phase | Goal | Tickets | Exit criteria |
|---|---|---|---|
| 0 | Approve ADRs (this review) | 109–114 | All six `done` or amended |
| 1 | Foundations that unblock everything | 115, 123, 125 | Tokens generate CSS; deep-link bug resolved |
| 2 | Fix the flaws users feel first | 118, 119, 120, 122, 124 | Contrast/size/states/Home/responsive verified by screenshots |
| 3 | Consistency, accessibility, polish | 116, 117, 121, 126, 128 | Hex ≤15 distinct, raw buttons ≤40, no `transition-all` |
| 4 | Maintainability and proof | 127, 129, 130 | Axe 0 serious, Lighthouse ≥95, monoliths split |

## 4. Process rules (AGENT.md §5)

- Claim each ticket before coding; log with `mt comment`; one atomic commit per done ticket.
- 10-ticket milestone review file required at T-000110, T-000120, T-000130 boundaries (`tickets/REVIEW-…`).
- Every UI ticket attaches before/after screenshots (light + dark) in its progress log.
- No ticket may start until its ADR dependency is `done`.

## 5. Suggested order for review

1. T-000110 (unblocks most; changes a governing rule) → 2. T-000109 → 3. T-000111 → 4. T-000112 → 5. T-000113 → 6. T-000114.

