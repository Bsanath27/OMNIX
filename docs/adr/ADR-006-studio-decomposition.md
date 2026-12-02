# ADR-006: Decomposition Strategy for `SlideStudioView` and `ChapterDashboard`

- **Ticket:** T-000114
- **Status:** Approved (2026-12-02)
- **Depends On:** ADR-002 (T-000110)
- **Deciders:** Sanath B S, architecture-reviewer

## Context
`SlideStudioView.tsx` (3,893 LOC) and `ChapterDashboard.tsx` (2,532 LOC) combine state management, API helpers, modals, and multiple UI views in single files, making edits slow and regression-prone.

## Decision
1. **`SlideStudioView.tsx` → `frontend/src/components/slides/`:**
   - Extract pure helpers/types/constants (`slideStudioTypes.ts`, `slideThemeUtils.ts`) and cohesive UI sub-regions (`SlideStudioHeader.tsx`, `SlideFilmstrip.tsx`, `SlideStageCanvas.tsx`, `SlideInspectorDrawer.tsx`, `SlidePresenterOverlay.tsx`) while keeping `SlideStudioView.tsx` as the thin state orchestrator (≤600–800 LOC).
2. **`ChapterDashboard.tsx` → `frontend/src/components/dashboard/`:**
   - Extract `DashboardSidebar.tsx`, `HomeHeroComposer.tsx`, `ReadyAssetsGrid.tsx`, `LibraryWorkspaceView.tsx`, and `ToolsCatalogView.tsx` while keeping `ChapterDashboard.tsx` as the state orchestrator.
3. **No-Behavior-Change Contract:** Every extraction must preserve all props, callbacks, and existing tests (`npm --prefix frontend run build` + `pytest`).

## Consequences
- Unblocks `T-000129` and `T-000130`.
