# ADR-003: Home Information Architecture — Single Composer Mode Selector

- **Ticket:** T-000111
- **Status:** Approved (2026-12-02)
- **Deciders:** Sanath B S, architecture-reviewer

## Context
The Home page currently exposes Slides, Video, Quizzes, and Simulations in four places simultaneously: the left sidebar, the composer bottom toolbar, the "All Capabilities" pill row beneath the composer, and the "Teacher-ready templates" cards. Because OMNIX auto-routes prompts, the extra pill row adds cognitive load without clarity.

## Decision
1. **Single Output Mode Control:** Consolidate capability selection into one segmented mode selector inside the prompt composer (`Auto` default, plus `Slides`, `Video`, `Quizzes`, `Sims`).
2. **Remove Redundant Pill Row:** Drop the "All Capabilities" pill bar beneath the composer.
3. **Manual Override Behavior:** Selecting a non-Auto mode overrides auto-routing and displays as an active, removable mode pill inside the composer.
4. **Templates & Studio Entry:** Keep the 6 "Teacher-ready templates" cards (clicking preloads the prompt); relocate "Open Full Slide Studio" into the Slides template card or subtle section link. Keep "Get started with ready assets" filter tabs using the unified neutral tab style.

## Consequences
- Unblocks `T-000120`.
