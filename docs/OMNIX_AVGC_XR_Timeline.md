# OMNIX — Comprehensive AVGC-XR Timeline & Deliverables

**Programme:** IIT Madras / COL Training of Trainers (ToT)  
**Target Readiness:** January 1st Week (`4–8 Jan 2027`)  
**Scheduling Rule:** Weekdays only (**Monday–Friday**; Saturdays and Sundays excluded)  
**Document Version:** 1.0 (27 Nov 2026)

---

## 1. Executive Overview

This document defines the integration schedule, pipeline dependencies, and minimum working deliverables for all six **AVGC-XR** (Animation, Visual Effects, Gaming, Comics, and Extended Reality) production tracks in **OMNIX**.

- **Core Integration Phase (`27 Nov – 18 Dec 2026`):** 16 working days across four overlapping weekday windows.
- **Pre-Launch & QA Phase (`21 Dec 2026 – 1 Jan 2027`):** 10 working days for offline bundling, end-to-end validation, and golden-chapter packaging.
- **Launch Week (`4 – 8 Jan 2027`):** 5 working days for facilitator dry-runs, final sign-off, and programme readiness.

---

## 2. Pipeline Dependency Map

```mermaid
flowchart LR
    A["Animation / VFX – 3D<br/>(27 Nov – 4 Dec)"] --> D["Animation / VFX – Video<br/>(7 – 11 Dec)"]
    A --> E["Gaming / XR (Godot + OpenXR)<br/>(14 – 18 Dec)"]
    B["Simulations (WebGL/HTML5)<br/>(27 Nov – 4 Dec)"] --> C["Learning Delivery (Moodle + OBS)<br/>(3 – 9 Dec)"]
    D --> F["Pre-Launch QA & Golden Chapters<br/>(21 Dec – 1 Jan)"]
    C --> F
    E --> F
    G["Comics / 2D Content (SDXL/FLUX)<br/>(14 – 18 Dec)"] --> F
    F --> H["Jan Week 1 Launch<br/>(4 – 8 Jan)"]
```

---

## 3. Master AVGC-XR Timeline & Deliverables (Weekdays Only)

| AVGC-XR Category | Pipeline | Integration Window | Workdays (Mon–Fri) | Minimum Working Deliverable |
| :--- | :--- | :--- | :---: | :--- |
| **Animation / VFX – 3D** | 3D models; Video and voice | `27 Nov – 4 Dec` | **6** | Prompt → 3D model generation → Blender refinement, UV unwrapping, and shading → production-ready 3D asset export |
| **Simulations** | Simulations; Learning delivery | `27 Nov – 4 Dec` | **6** | Develop interactive WebGL/HTML5 simulation modules; validate logic, user interaction, and package for deployment |
| **Learning delivery** | Simulations; Learning delivery | `3 – 9 Dec` | **5** | Publish interactive simulations and media modules to Moodle LMS; capture a complete workflow demonstration via OBS |
| **Animation / VFX – video** | 3D models; Video and voice | `7 – 11 Dec` | **5** | Prompt → Wan 2.1 video generation + Kokoro voice synthesis → MLT timeline assembly & compositing → finalized video render |
| **Gaming / XR** | Games and XR | `14 – 18 Dec` | **5** | Import optimized 3D assets into Godot Engine; construct an interactive scene and demonstrate OpenXR virtual environment functionality |
| **Comics / 2D content** | Images and comics | `14 – 18 Dec` | **5** | Prompt → SDXL/FLUX 2D image generation → panel layout, speech bubble compositing, and storyboards → hi-res comic export |

---

## 4. Track-by-Track Deliverables & Acceptance Criteria

### 4.1 Animation / VFX – 3D
- **Pipeline:** `3D models; Video and voice`
- **Window:** `27 Nov – 4 Dec` (Fri 27 Nov, Mon 30 Nov – Fri 4 Dec; **6 workdays**)
- **Minimum Working Deliverable:** Prompt → 3D model generation → Blender refinement, UV unwrapping, and shading → production-ready 3D asset export.
- **Acceptance Criteria:**
  - [ ] Prompt-driven 3D generation produces clean base geometry.
  - [ ] Blender refinement, UV unwrapping, and PBR shading pass cleanly without non-manifold errors.
  - [ ] Production-ready `.glb` / `.gltf` assets export reliably for downstream Video and Gaming/XR tracks.

### 4.2 Simulations
- **Pipeline:** `Simulations; Learning delivery`
- **Window:** `27 Nov – 4 Dec` (Fri 27 Nov, Mon 30 Nov – Fri 4 Dec; **6 workdays**)
- **Minimum Working Deliverable:** Develop interactive WebGL/HTML5 simulation modules; validate logic, user interaction, and package for deployment.
- **Acceptance Criteria:**
  - [ ] Interactive WebGL/HTML5 simulation modules run offline in a standard browser without external CDN dependencies.
  - [ ] Simulation state logic and user controls (parameters, reset, feedback) are verified.
  - [ ] Modules are packaged into deployable bundles ready for Moodle LMS ingestion.

### 4.3 Learning Delivery
- **Pipeline:** `Simulations; Learning delivery`
- **Window:** `3 – 9 Dec` (Thu 3 Dec – Fri 4 Dec, Mon 7 Dec – Wed 9 Dec; **5 workdays**)
- **Minimum Working Deliverable:** Publish interactive simulations and media modules to Moodle LMS; capture a complete workflow demonstration via OBS.
- **Acceptance Criteria:**
  - [ ] Packaged simulations and media modules are published and playable inside Moodle LMS.
  - [ ] End-to-end learner flow (launch, interaction, completion) is verified inside Moodle.
  - [ ] Complete workflow demonstration is recorded cleanly via OBS as a reference walkthrough.

### 4.4 Animation / VFX – Video
- **Pipeline:** `3D models; Video and voice`
- **Window:** `7 – 11 Dec` (Mon 7 Dec – Fri 11 Dec; **5 workdays**)
- **Minimum Working Deliverable:** Prompt → Wan 2.1 video generation + Kokoro voice synthesis → MLT timeline assembly & compositing → finalized video render.
- **Acceptance Criteria:**
  - [ ] Wan 2.1 video clips and Kokoro TTS voiceover tracks generate from chapter/scene prompts.
  - [ ] MLT XML timeline assembles video, voiceover, and overlays in sync.
  - [ ] Final composited video renders cleanly to `.mp4` with verified audio/video sync.

### 4.5 Gaming / XR
- **Pipeline:** `Games and XR`
- **Window:** `14 – 18 Dec` (Mon 14 Dec – Fri 18 Dec; **5 workdays**)
- **Minimum Working Deliverable:** Import optimized 3D assets into Godot Engine; construct an interactive scene and demonstrate OpenXR virtual environment functionality.
- **Acceptance Criteria:**
  - [ ] Optimized `.glb` assets from the 3D track import into Godot Engine with intact materials and scale.
  - [ ] Interactive scene includes navigation/object interaction and stable frame pacing.
  - [ ] OpenXR virtual environment session launches and demonstrates interactive XR functionality.

### 4.6 Comics / 2D Content
- **Pipeline:** `Images and comics`
- **Window:** `14 – 18 Dec` (Mon 14 Dec – Fri 18 Dec; **5 workdays**)
- **Minimum Working Deliverable:** Prompt → SDXL/FLUX 2D image generation → panel layout, speech bubble compositing, and storyboards → hi-res comic export.
- **Acceptance Criteria:**
  - [ ] SDXL/FLUX pipeline generates consistent character/scene panels from prompts.
  - [ ] Automated or template-driven panel layout and speech bubble compositing align cleanly without text clipping.
  - [ ] Storyboard and high-resolution comic pages export cleanly (PNG/PDF).

---

## 5. Pre-Launch & January Week 1 Readiness Schedule (Weekdays Only)

| Phase | Window | Workdays (Mon–Fri) | Focus & Exit Criteria |
| :--- | :--- | :---: | :--- |
| **Offline Packaging & Bundle Freeze** | `21 – 25 Dec` | **5** | Freeze all 6 AVGC-XR pipelines, bundle local models/assets, verify offline execution. |
| **End-to-End QA & Golden Chapters** | `28 Dec – 1 Jan` | **5** | Run full E2E smoke tests across 3D, Video, Simulations, Moodle, Godot/OpenXR, and Comics; generate Golden Chapter samples. |
| **Facilitator Dry-Run & Launch** | `4 – 8 Jan` | **5** | Conduct IIT Madras / COL ToT facilitator dry-run, resolve final polish items, and sign off for **January Week 1 Launch**. |
