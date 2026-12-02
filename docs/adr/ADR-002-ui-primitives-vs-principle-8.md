# ADR-002: Reconciling `components/ui/*` Primitives & Subfolder Decomposition with AGENT.md Principle 8

- **Ticket:** T-000110
- **Status:** Approved (2026-12-02)
- **Deciders:** Sanath B S, architecture-reviewer

## Context
`AGENT.md` Principle 8 (*Radical Component Minimization*) restricts the frontend to 4 top-level views and discourages micro-components. In practice, `components/ui/*` (`Button`, `Card`, `Chip`, `Input`, `Tabs`, `EmptyState`, `StatusDot`) already exist, accessibility requires a typed `IconButton` with mandatory `aria-label`, media states require `MediaThumb`, and two monoliths (`SlideStudioView.tsx` 3,893 LOC; `ChapterDashboard.tsx` 2,532 LOC) have become error-prone to edit.

## Decision
Amend `AGENT.md` Principle 8 with two explicit carve-outs while preserving the 4-view user architecture:
1. **Shared UI Primitives (`frontend/src/components/ui/*`):** Permitted when a primitive is used in ≥3 places **or** enforces accessibility/state contracts. Canonical set: `Button`, `IconButton`, `Card`, `Chip`, `Input`, `Tabs`, `EmptyState`, `StatusDot`, `MediaThumb`.
2. **Internal Feature Decomposition (`frontend/src/components/<feature>/*`):** Monolith views (>600 LOC) may be split into cohesive internal modules (hooks + presentational regions) under a feature subfolder without introducing new top-level navigation views or tool-specific forms.
3. **Governance:** Prefer `<Button>` / `<IconButton>` over raw `<button>` for interactive controls.

## Consequences
- Unblocks `T-000114`, `T-000121`, `T-000122`, `T-000126`, `T-000129`, `T-000130`.
