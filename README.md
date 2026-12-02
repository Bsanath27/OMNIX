# OMNIX: Open Multimodal Network for Immersive eXperiences

**OMNIX** is a server-hosted multimodal authoring studio developed for the **IIT Madras & Commonwealth of Learning (COL)** Training of Trainers (ToT) programme.

OMNIX empowers educators to transform any textbook chapter (PDF, DOCX, or topic prompt) into a complete, classroom-ready learning package with **zero local ML setup on educator laptops**:

- **Slide Studio (Presenton + Qwen2.5-14B-AWQ + FLUX.1-schnell):** Outline-to-deck generation with guided JSON schemas, visual diagram/image generation, live Co-Pilot editing, and `.pptx` export.
- **3D Studio (FLUX.1-schnell + TRELLIS-image-large):** Preview-first 2D-to-3D `.glb` mesh generation, iterative FLUX `img2img` editing with adjustable **FLUX Edit Strength** (`0.65–0.90`), and interactive Three.js PBR viewport.
- **Video Studio (Manim STEM Registry + Kokoro-ONNX):** Parallel 480p storyboard drafting, audio-first TTS synchronization, and 1080p assembly.
- **Interactive STEM Simulations:** Pluggable MIT-licensed HTML5/Three.js simulations (`macedonia`, `learn-math`) with deterministic chapter matching and an in-app library browser.
- **Quizzes & Offline/Moodle Export:** Pure-Python H5P-compatible quizzes and a one-click **Export Offline / Moodle Zip** bundler (`index.html` + relative assets, zero-CDN, ready for Moodle File-resource embed).

---

## Hybrid Architecture (Zero Local ML Execution)

```
┌───────────────────────────────────────────┐        SSH Tunnel (./scripts/gpu_tunnel.sh)
│          Local Mac (Orchestrator)         │        ────────────────────────────────────►
│  • Vite React UI          (:5173)         │        • :9005  FLUX.1-schnell (Apache-2.0)
│  • FastAPI Backend        (:8000)         │        • :9006  TRELLIS-image-large (3D GLB)
│  • Presenton Slide Studio (:5001, Docker) │        • :9007  Qwen2.5-14B-AWQ (vLLM + llguidance)
│  • Slide Image Bridge     (:8088)         │        • :9008  A40 GPU Telemetry (nvidia-smi)
└───────────────────────────────────────────┘
```

- **Smart GPU Routing & VRAM Safety:** On-demand A40 workers (`TRELLIS` on GPU 0, `FLUX` + `Qwen2.5-14B-AWQ` on GPU 1) probe `nvidia-smi` before loading and auto-unload after 300s idle.
- **Slide Image Fallback Chain:** `A40 FLUX (:9005)` → `DuckDuckGo / Wikimedia Commons` → `Pollinations / Cloud APIs`.
- **License Hygiene:** Core dependencies are strictly permissive OSI licenses (`MIT`, `Apache-2.0`, `BSD-3`).

---

## UI & Output Showcase

### 1. OMNIX Home & Prompt Composer
![OMNIX Home UI](docs/screenshots/ui_home.png)

### 2. 3D Studio (Preview-First FLUX + TRELLIS + Edit Strength Slider)
![OMNIX 3D Studio UI](docs/screenshots/ui_3d_studio.png)

### 3. Tools & Interactive Simulations Hub
![OMNIX Tools UI](docs/screenshots/ui_tools.png)

### 4. Slide Studio (Presenton White-Label Workspace)
![Presenton Slide Studio UI](docs/screenshots/ui_slide_studio.png)

### 5. Generated Outputs (Slides & Video Storyboard)
| Slide Studio Canvas | Exported Deck Slide | Parallel Video Storyboard |
| :---: | :---: | :---: |
| ![Slide Canvas Output](docs/screenshots/output_slide_canvas.png) | ![Exported Slide Output](docs/screenshots/output_slide_deck.jpg) | ![Video Storyboard Output](docs/screenshots/output_video_storyboard.jpg) |

---

## Quickstart (One-Command Launcher)

### Prerequisites
- Python 3.10+ (`.venv` at repo root) & Node.js 18+ (`frontend/node_modules`)
- Docker Desktop (for `presenton` container on `:5001`)
- SSH access to the remote A40 GPU host configured in `.env` (`GPU_SSH_HOST`)

### Launch Everything
```bash
# Start SSH tunnel, Presenton (:5001), Image Bridge (:8088), FastAPI (:8000), and Vite (:5173)
./scripts/start_omnix.sh start

# Check live health of all 5 services
./scripts/start_omnix.sh status

# Stop all local services and close the SSH tunnel
./scripts/start_omnix.sh stop
```

Open **`http://localhost:5173`** (Vite dev) or **`http://localhost:8000`** (FastAPI serving `frontend/dist/`).

> **Note:** Never run `uvicorn --reload` from the repo root without `--reload-dir backend`, as watching `node_modules`/`.venv` pegs CPU. `scripts/start_omnix.sh` enforces `--reload-dir backend` automatically.

---

## Demo Walkthrough

1. **Create / Open a Chapter:** Upload a PDF/DOCX chapter or enter a topic prompt on Home (`http://localhost:5173`).
2. **Generate Slides:** Open **Slide Studio** to generate a grounded outline and 16:9 slide deck powered by A40 `Qwen2.5-14B-AWQ` (`:9007`) and `FLUX.1-schnell` (`:9005`), then export `.pptx`.
3. **Generate 3D Models:** Open **3D Studio** (`Text → 3D` or `Image → 3D`), tune **FLUX Edit Strength** (`0.65–0.90`), click **Preview 2D First**, inspect the studio render, and click **Approve & Build 3D** to generate a `.glb` mesh on A40 TRELLIS (`:9006`).
4. **Attach Interactive Simulations:** Match or pick interactive HTML5 labs from **Simulations Library** and launch them inside **Simulation Studio**.
5. **Export Offline / Moodle Bundle:** Click **Export Offline / Moodle Zip** on the Chapter Dashboard to download `<project_id>_offline_bundle.zip`.
   - **Moodle Verification:** Upload the `.zip` as a Moodle **File** resource → **Unzip** → **Set main file: `index.html`** → **Display: Embed** → **Save and display**.

---

## Directory Layout

```
OMNIX/
├── backend/                  # FastAPI backend, config, GPU router, export bundler, tools
│   ├── api/                  # REST routers (projects, tools, gpu, threed, simulations, video)
│   ├── core/                 # Settings (zero hardcoding), Pydantic models, ToolRegistry
│   ├── services/             # gpu_router.py, export_bundle.py, template_renderer.py
│   └── tools/                # Ingestion, slides, video (Manim + Kokoro), quizzes, simulations
├── frontend/                 # React 18 + TypeScript + Vite + Tailwind web app
├── scripts/                  # start_omnix.sh, gpu_tunnel.sh, pollinations_image_bridge.py
│   └── remote_a40/           # A40 workers (start_qwen_slides.sh, flux_server.py, trellis_server.py, telemetry)
├── docs/                     # PRD, architecture ADRs, UI screenshots (docs/screenshots/)
├── tests/                    # Backend unit & E2E integration tests (pytest)
└── tickets/                  # MuonTickets board & milestone reviews
```
