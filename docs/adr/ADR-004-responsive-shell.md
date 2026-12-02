# ADR-004: Responsive App Shell — Collapsible Sidebar Rail, Drawer & Breakpoints

- **Ticket:** T-000112
- **Status:** Approved (2026-12-02)
- **Deciders:** Sanath B S, architecture-reviewer

## Context
At `800px` viewport width, the fixed `255px` sidebar consumes 32% of horizontal space, forcing template card titles to truncate (`3D Studio (FLUX + TREL…`). Teachers frequently use OMNIX on split-screen laptops or classroom tablets.

## Decision
1. **Breakpoints & Sidebar States:**
   - `>= lg` (`1024px+`): Full sidebar (`w-64` / `256px`), user-toggleable to collapsed icon rail (`w-16` / `64px`), persisted in `localStorage`.
   - `md` (`768px–1023px`): Defaults to `64px` icon rail with tooltips; expandable via toggle.
   - `< md` (`<768px`): Hidden off-canvas slide-over drawer triggered by a top-bar menu button, with backdrop dismissal and `Escape` key support.
2. **Minimum Supported Width:** `768px` (usable down to `375px` via drawer).
3. **Fluid Grids & Card Copy:** Use `grid-cols-1 sm:grid-cols-2 xl:grid-cols-3` for template/asset grids and `line-clamp-2` on card titles instead of single-line `truncate`.

## Consequences
- Unblocks `T-000124`.
