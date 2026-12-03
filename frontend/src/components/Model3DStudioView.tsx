import React, { useEffect, useRef, useState, useCallback } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  ArrowLeft,
  Box,
  Upload,
  Sparkles,
  Download,
  Scissors,
  Eye,
  RotateCcw,
  AlertCircle,
  Cpu,
  Cloud,
  Trash2,
  SlidersHorizontal,
  X,
  Type,
  Image as ImageIcon,
  RefreshCw,
} from 'lucide-react';
import { OmnixLoader, OmnixOverlayLoader } from './ui/OmnixLoader';
import {
  fetchGpuStatus,
  generate3DModel,
  generateTextTo3D,
  preview3DReference,
  build3DFromPreview,
  unloadTrellisVram,
  GpuStatusResponse,
  Generate3DResponse,
  Staged3DPreview,
} from '../api';

export interface Model3DStudioViewProps {
  isDarkMode?: boolean;
  onBack?: () => void;
  externalPrompt?: string;
  externalPromptSeq?: number;
  initialGlbUrl?: string;
  initialGlbLabel?: string;
  onAssistantReply?: (reply: string) => void;
  onBusyChange?: (busy: boolean, label?: string) => void;
}

type ClipAxis = 'off' | 'x' | 'y' | 'z';
type InputTab = 'image' | 'text';
type QualityPreset = 'draft' | 'balanced' | 'ultra';

const QUALITY_CONFIG: Record<
  QualityPreset,
  { label: string; desc: string; simplify: number; textureSize: number; ssSteps: number; slatSteps: number }
> = {
  draft: { label: 'Draft', desc: '12 steps · 1K', simplify: 0.88, textureSize: 1024, ssSteps: 12, slatSteps: 12 },
  balanced: { label: 'Balanced', desc: '25 steps · 1K', simplify: 0.70, textureSize: 1024, ssSteps: 25, slatSteps: 25 },
  ultra: { label: 'Ultra', desc: '30 steps · 2K', simplify: 0.50, textureSize: 2048, ssSteps: 30, slatSteps: 30 },
};

interface UploadedImageItem {
  file: File;
  url: string;
}

/**
 * OMNIX 3D Studio (High-Fidelity PBR Studio Viewport):
 * - Studio IBL (RoomEnvironment + PMREMGenerator) + ACESFilmicToneMapping + Soft Shadows
 * - Multi-Image Drop (1–4 views for 360° TRELLIS accuracy) + Text-to-3D (Cloud FLUX -> A40 TRELLIS)
 * - Draft / Balanced / Ultra quality presets (up to 30 steps & 2048px textures)
 * - Cross-Section Cutaway Plane (X / Y / Z) + Auto-Rotate Turntable + Live A40 VRAM telemetry
 */
export const Model3DStudioView: React.FC<Model3DStudioViewProps> = ({
  isDarkMode,
  onBack,
  externalPrompt = '',
  externalPromptSeq = 0,
  initialGlbUrl,
  initialGlbLabel,
  onAssistantReply,
  onBusyChange,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const modelRootRef = useRef<THREE.Group | null>(null);
  const clipPlaneRef = useRef<THREE.Plane>(new THREE.Plane(new THREE.Vector3(-1, 0, 0), 2));

  // UI state
  const [gpu, setGpu] = useState<GpuStatusResponse | null>(null);
  const [inputTab, setInputTab] = useState<InputTab>('image');
  const [uploadedImages, setUploadedImages] = useState<UploadedImageItem[]>([]);
  const [textPrompt, setTextPrompt] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [quality, setQuality] = useState<QualityPreset>('balanced');
  const [engine, setEngine] = useState<'trellis' | 'hunyuan3d'>('trellis');
  const [generating, setGenerating] = useState(false);
  const [previewingImg, setPreviewingImg] = useState(false);
  const [genStage, setGenStage] = useState<'cold_start' | 'sampling' | 'baking' | 'loading_glb'>('sampling');
  const [stagedPreview, setStagedPreview] = useState<Staged3DPreview | null>(null);
  const [fluxStrength, setFluxStrength] = useState<number>(0.88);
  const [autoMultiview, setAutoMultiview] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<Generate3DResponse | null>(null);
  const [activeModelLabel, setActiveModelLabel] = useState('Studio Preview (Drop images or enter prompt)');

  // Viewport controls
  const [clipAxis, setClipAxis] = useState<ClipAxis>('off');
  const [clipPos, setClipPos] = useState(0);
  const [wireframe, setWireframe] = useState(false);
  const [autoRotate, setAutoRotate] = useState(false);
  const lastExtSeqRef = useRef<number>(0);
  const activePromptRef = useRef<string>('');

  // Sync live busy status up to the 3D Co-Pilot drawer
  useEffect(() => {
    if (previewingImg) {
      onBusyChange?.(true, 'Generating 2D reference image preview…');
    } else if (generating) {
      onBusyChange?.(true, 'Building 3D mesh on A40 TRELLIS…');
    } else {
      onBusyChange?.(false);
    }
  }, [previewingImg, generating, onBusyChange]);

  // Load initialGlbUrl if user clicked a 3D asset card from Home Showcase
  useEffect(() => {
    if (initialGlbUrl) {
      loadGlbUrl(initialGlbUrl, initialGlbLabel || '3D Asset');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialGlbUrl]);

  const refreshGpu = useCallback((force = false) => {
    fetchGpuStatus(force).then(setGpu).catch(() => null);
  }, []);

  useEffect(() => {
    refreshGpu(true);
    const id = setInterval(() => refreshGpu(false), 5000);
    return () => clearInterval(id);
  }, [refreshGpu]);

  // Add 1..4 images safely with object URL previews
  const addImageFiles = useCallback((incoming: FileList | File[]) => {
    const valid = Array.from(incoming).filter((f) => f.type.startsWith('image/'));
    if (valid.length === 0) {
      setErrorMsg('Please drop PNG, JPG, or WEBP images.');
      return;
    }
    setErrorMsg(null);
    setUploadedImages((prev) => {
      const slotsLeft = Math.max(0, 4 - prev.length);
      const next = valid.slice(0, slotsLeft).map((file) => ({
        file,
        url: URL.createObjectURL(file),
      }));
      return [...prev, ...next];
    });
  }, []);

  const removeImageAt = useCallback((idx: number) => {
    setUploadedImages((prev) => {
      const target = prev[idx];
      if (target) URL.revokeObjectURL(target.url);
      return prev.filter((_, i) => i !== idx);
    });
  }, []);

  const clearAllImages = useCallback(() => {
    setUploadedImages((prev) => {
      prev.forEach((item) => URL.revokeObjectURL(item.url));
      return [];
    });
  }, []);

  useEffect(() => {
    return () => {
      uploadedImages.forEach((item) => URL.revokeObjectURL(item.url));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Normalize scale, ground cleanly onto y = 0 floor, and enable cast/receive shadows
  const mountModelGroup = useCallback((group: THREE.Group) => {
    const scene = sceneRef.current;
    if (!scene) return;

    if (modelRootRef.current) {
      scene.remove(modelRootRef.current);
    }

    const box = new THREE.Box3().setFromObject(group);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z, 0.001);
    const scale = 2.2 / maxDim;

    group.scale.setScalar(scale);
    group.position.set(
      -center.x * scale,
      -box.min.y * scale - 0.9, // ground onto studio floor at y = -0.9
      -center.z * scale
    );

    group.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          const std = m as THREE.MeshStandardMaterial;
          std.side = THREE.DoubleSide;
          if (std.envMapIntensity !== undefined) std.envMapIntensity = 1.15;
          std.needsUpdate = true;
        }
      }
    });

    const wrapper = new THREE.Group();
    wrapper.add(group);
    scene.add(wrapper);
    modelRootRef.current = wrapper;
  }, []);

  const loadDemoModel = useCallback(() => {
    const group = new THREE.Group();
    const core = new THREE.Mesh(
      new THREE.TorusKnotGeometry(0.65, 0.22, 160, 32),
      new THREE.MeshStandardMaterial({ color: 0xff5c00, roughness: 0.25, metalness: 0.45 })
    );
    core.position.y = 0.85;
    group.add(core);
    setActiveModelLabel('Studio Lighting Preview (Ready for 3D Generation)');
    mountModelGroup(group);
  }, [mountModelGroup]);

  const loadGlbUrl = useCallback(
    (url: string, label: string) => {
      const loader = new GLTFLoader();
      loader.load(
        url,
        (gltf) => {
          setActiveModelLabel(label);
          mountModelGroup(gltf.scene);
        },
        undefined,
        (err) => setErrorMsg(`Failed to render GLB: ${String(err)}`)
      );
    },
    [mountModelGroup]
  );

  // Initialize Three.js Studio Scene with RoomEnvironment IBL + ACESFilmicToneMapping + Soft Shadows
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(
      42,
      container.clientWidth / Math.max(container.clientHeight, 1),
      0.1,
      100
    );
    camera.position.set(2.8, 1.8, 3.2);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.localClippingEnabled = true;

    container.innerHTML = '';
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    // Studio IBL environment reflections
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.target.set(0, 0.1, 0);
    controlsRef.current = controls;

    // 3-point studio lighting + soft contact shadow floor
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.8);
    keyLight.position.set(4, 7, 5);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xdbeafe, 0.7);
    fillLight.position.set(-5, 3, -3);
    scene.add(fillLight);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(12, 12),
      new THREE.ShadowMaterial({ opacity: 0.22 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.9;
    floor.receiveShadow = true;
    scene.add(floor);

    const grid = new THREE.GridHelper(8, 16, 0x999999, 0x555555);
    grid.position.y = -0.902;
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.14;
    scene.add(grid);

    loadDemoModel();

    let animId = 0;
    const animate = () => {
      animId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    const onResize = () => {
      if (!container) return;
      camera.aspect = container.clientWidth / Math.max(container.clientHeight, 1);
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    };
    window.addEventListener('resize', onResize);
    const resizeObs = new ResizeObserver(onResize);
    resizeObs.observe(container);

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', onResize);
      resizeObs.disconnect();
      envTex.dispose();
      pmrem.dispose();
      controls.dispose();
      renderer.dispose();
    };
  }, [loadDemoModel]);

  // Apply Auto-Rotate, Wireframe, and Cutaway Plane
  useEffect(() => {
    if (controlsRef.current) {
      controlsRef.current.autoRotate = autoRotate;
      controlsRef.current.autoRotateSpeed = 2.0;
    }

    const plane = clipPlaneRef.current;
    if (clipAxis === 'x') plane.set(new THREE.Vector3(-1, 0, 0), clipPos);
    else if (clipAxis === 'y') plane.set(new THREE.Vector3(0, -1, 0), clipPos);
    else if (clipAxis === 'z') plane.set(new THREE.Vector3(0, 0, -1), clipPos);
    const activePlanes = clipAxis === 'off' ? [] : [plane];

    modelRootRef.current?.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        const std = m as THREE.MeshStandardMaterial;
        std.wireframe = wireframe;
        std.clippingPlanes = activePlanes;
        std.needsUpdate = true;
      }
    });
  }, [autoRotate, wireframe, clipAxis, clipPos]);

  const handleGenerate = async () => {
    const cfg = QUALITY_CONFIG[quality];
    setGenStage(gpu?.workers?.trellis_3d?.model_loaded === false ? 'cold_start' : 'sampling');
    setGenerating(true);
    setErrorMsg(null);
    try {
      let res: Generate3DResponse;
      if (inputTab === 'text') {
        if (!textPrompt.trim()) {
          setErrorMsg('Enter a description of the 3D object you want to generate.');
          setGenerating(false);
          return;
        }
        res = await generateTextTo3D(textPrompt.trim(), {
          simplify: cfg.simplify,
          textureSize: cfg.textureSize,
          ssSteps: cfg.ssSteps,
          slatSteps: cfg.slatSteps,
          segmentParts: false,
        });
        activePromptRef.current = textPrompt.trim();
        setGenStage('loading_glb');
        loadGlbUrl(res.download_url, `${textPrompt.trim().slice(0, 36)} (${cfg.label})`);
      } else {
        if (uploadedImages.length === 0) {
          setErrorMsg('Drop or upload 1–4 reference images first.');
          setGenerating(false);
          return;
        }
        res = await generate3DModel(
          uploadedImages.map((u) => u.file),
          {
            simplify: cfg.simplify,
            textureSize: cfg.textureSize,
            ssSteps: cfg.ssSteps,
            slatSteps: cfg.slatSteps,
            segmentParts: false,
            autoMultiview,
            engine,
          }
        );
        const label =
          uploadedImages.length > 1
            ? `${uploadedImages[0].file.name} (+${uploadedImages.length - 1} views · ${cfg.label})`
            : `${uploadedImages[0].file.name} (${cfg.label})`;
        setGenStage('loading_glb');
        loadGlbUrl(res.download_url, label);
      }
      setLastResult(res);
      refreshGpu(true);
    } catch (err: any) {
      setErrorMsg(err?.message || '3D generation failed');
      refreshGpu(true);
    } finally {
      setGenerating(false);
    }
  };

  const handleLocalGlbPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    loadGlbUrl(URL.createObjectURL(file), file.name);
  };

  const resetCamera = () => {
    cameraRef.current?.position.set(2.8, 1.8, 3.2);
    controlsRef.current?.target.set(0, 0.1, 0);
    controlsRef.current?.update();
  };

  // Respond to follow-up prompts coming from the persistent OMNIX Side Chat
  useEffect(() => {
    if (!externalPromptSeq || externalPromptSeq === lastExtSeqRef.current || !externalPrompt.trim()) return;
    lastExtSeqRef.current = externalPromptSeq;
    const raw = externalPrompt.trim();
    const lower = raw.toLowerCase();

    // Detect quality preset hints in chat
    let targetQuality: QualityPreset = quality;
    if (lower.includes('ultra') || lower.includes('2k') || lower.includes('high')) targetQuality = 'ultra';
    else if (lower.includes('draft') || lower.includes('fast')) targetQuality = 'draft';
    else if (lower.includes('balanced')) targetQuality = 'balanced';
    setQuality(targetQuality);

    // Quick viewport toggles from chat
    if (lower.includes('wireframe')) {
      setWireframe((v) => !v);
      onAssistantReply?.('Toggled wireframe inspection mode in the 3D Studio viewport.');
      return;
    }
    if (lower.includes('rotate') || lower.includes('turntable')) {
      setAutoRotate((v) => !v);
      onAssistantReply?.('Toggled turntable auto-rotate in the 3D Studio viewport.');
      return;
    }
    if (lower.includes('cutaway') || lower.includes('cross-section') || lower.includes('slice')) {
      setClipAxis((prev) => (prev === 'off' ? 'x' : 'off'));
      onAssistantReply?.('Toggled X-axis cross-section cutaway plane. Use the slider to slice through the mesh.');
      return;
    }

    const cfg = QUALITY_CONFIG[targetQuality];
    setGenStage(gpu?.workers?.trellis_3d?.model_loaded === false ? 'cold_start' : 'sampling');
    setGenerating(true);
    setErrorMsg(null);

    const runFromChat = async () => {
      try {
        let res: Generate3DResponse;
        // Only bypass FLUX preview if the prompt is purely a quality/retry command (no color/shape/material edits)
        const hasQualityKeyword =
          lower.includes('higher') || lower.includes('ultra') || lower.includes('2k') || lower.includes('retry') || lower.includes('regenerate');
        const strippedForEditCheck = lower
          .replace(/\b(make|it|in|to|at|the|a|an|quality|higher|ultra|2k|1k|draft|fast|balanced|retry|regenerate|rebuild|resolution|texture|mesh|please|more|detailed|detail|better|and|with)\b/g, ' ')
          .replace(/[^a-z0-9]+/g, ' ')
          .trim();
        const wantsRegenUploaded =
          uploadedImages.length > 0 && hasQualityKeyword && strippedForEditCheck.length === 0;

        if (wantsRegenUploaded) {
          res = await generate3DModel(
            uploadedImages.map((u) => u.file),
            {
              seed: Math.floor(Math.random() * 10000),
              simplify: cfg.simplify,
              textureSize: cfg.textureSize,
              ssSteps: cfg.ssSteps,
              slatSteps: cfg.slatSteps,
              segmentParts: false,
              autoMultiview,
              engine,
            }
          );
          loadGlbUrl(res.download_url, `${uploadedImages[0].file.name} (${cfg.label})`);
        } else if (lastResult?.id || stagedPreview?.preview_id || activePromptRef.current) {
          // 2-Step Preview-First Editing: run A40 FLUX img2img so user inspects image BEFORE TRELLIS!
          setPreviewingImg(true);
          setGenerating(false);
          const preview = await preview3DReference({
            prompt: raw,
            previousModelId: lastResult?.id,
            previousPreviewId: stagedPreview?.preview_id,
            previousPrompt: activePromptRef.current || textPrompt.trim(),
            strength: fluxStrength,
            seed: Math.floor(Math.random() * 100000),
          });
          setStagedPreview(preview);
          activePromptRef.current = preview.prompt;
          setTextPrompt(preview.prompt);
          refreshGpu(true);
          onAssistantReply?.(
            `Generated 2D preview (${preview.mode}) for "${preview.prompt}". Inspect it on the left and click "Approve & Build 3D" when ready, or send another tweak!`
          );
          setPreviewingImg(false);
          return;
        } else {
          setInputTab('text');
          setTextPrompt(raw);
          activePromptRef.current = raw;
          setPreviewingImg(true);
          setGenerating(false);
          const preview = await preview3DReference({ prompt: raw });
          setStagedPreview(preview);
          refreshGpu(true);
          onAssistantReply?.(
            `Generated 2D studio preview (${preview.mode}). Inspect it and click "Approve & Build 3D", or ask for changes first!`
          );
          setPreviewingImg(false);
          return;
        }
        setLastResult(res);
        refreshGpu(true);
        onAssistantReply?.(
          `Updated 3D asset (${cfg.label}: ${res.faces?.toLocaleString() || '?'} faces, ${res.texture_size || cfg.textureSize}px texture) in ${res.elapsed_seconds}s.`
        );
      } catch (err: any) {
        const msg = err?.message || '3D generation failed';
        setErrorMsg(msg);
        onAssistantReply?.(`Could not update 3D model: ${msg}`);
      } finally {
        setGenerating(false);
      }
    };

    runFromChat();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalPromptSeq, externalPrompt]);

  const primaryGpu = gpu?.gpus?.[0];
  const trellisWorker = gpu?.workers?.trellis_3d;
  const activeCfg = QUALITY_CONFIG[quality];
  const trellisColdStart = trellisWorker?.model_loaded === false;
  const estimated3DSeconds =
    (quality === 'ultra' ? 52 : quality === 'balanced' ? 32 : 18) +
    (trellisColdStart ? 18 : 0) +
    (autoMultiview ? 14 : 0);

  useEffect(() => {
    if (!generating) return;
    const coldMs = trellisColdStart ? 15000 : 0;
    const bakeDelayMs = coldMs + (quality === 'ultra' ? 28000 : quality === 'balanced' ? 18000 : 10000);
    const tCold = trellisColdStart
      ? window.setTimeout(() => setGenStage((s) => (s === 'cold_start' ? 'sampling' : s)), coldMs)
      : undefined;
    const tBake = window.setTimeout(
      () => setGenStage((s) => (s === 'cold_start' || s === 'sampling' ? 'baking' : s)),
      bakeDelayMs
    );
    return () => {
      if (tCold) window.clearTimeout(tCold);
      window.clearTimeout(tBake);
    };
  }, [generating, trellisColdStart, quality]);

  return (
    <div
      className={`min-h-screen flex flex-col bg-surface-canvas dark:bg-surface-canvas text-content dark:text-[#F5F2EB] p-4 md:p-6 transition-colors ${isDarkMode ? 'dark' : ''}`}
    >
      <div className="max-w-[1800px] w-full mx-auto space-y-4 flex-1 flex flex-col">
        {/* Header + Live A40 VRAM Bar */}
        <header className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border dark:border-border">
          <div className="flex items-center gap-3">
            {onBack && (
              <button
                onClick={onBack}
                className="flex items-center gap-1.5 text-sm text-slate-500 hover:text-brand transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
                Back
              </button>
            )}
            <div className="w-9 h-9 rounded-xl bg-brand text-white flex items-center justify-center shadow-sm">
              <Box className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base font-bold leading-tight">OMNIX 3D Studio · High-Fidelity PBR</h1>
              <p className="text-xs text-slate-500">
                Multi-View TRELLIS (25–30 steps · 2K textures) · Text-to-3D · Studio IBL Viewport
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            {gpu?.tunnel_online && primaryGpu ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20 font-medium">
                <Cpu className="w-3.5 h-3.5" />
                A40: {(primaryGpu.vram_free_mb / 1024).toFixed(1)} GB free · {primaryGpu.utilization_pct}% util
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-medium">
                <Cloud className="w-3.5 h-3.5" />
                A40 Tunnel Offline
              </span>
            )}
            {trellisWorker?.model_loaded && (
              <button
                onClick={() => unloadTrellisVram().then(() => refreshGpu(true)).catch(() => null)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20 hover:bg-rose-500/20 font-medium"
              >
                <Trash2 className="w-3 h-3" />
                Unload VRAM
              </button>
            )}
          </div>
        </header>

        {/* Main 2-column studio */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 flex-1">
          {/* Left Controls Column */}
          <aside className="lg:col-span-5 xl:col-span-4 2xl:col-span-3 space-y-4">
            {/* Generator Card */}
            <div className="rounded-xl border border-border dark:border-border bg-white dark:bg-surface p-4 space-y-3">
              {/* Mode Tabs: Image(s) vs Text-to-3D */}
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900">
                <button
                  onClick={() => setInputTab('image')}
                  className={`py-1.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                    inputTab === 'image'
                      ? 'bg-white dark:bg-surface text-brand shadow-sm'
                      : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  <ImageIcon className="w-3.5 h-3.5" /> Image(s) → 3D
                </button>
                <button
                  onClick={() => setInputTab('text')}
                  className={`py-1.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                    inputTab === 'text'
                      ? 'bg-white dark:bg-surface text-brand shadow-sm'
                      : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  <Type className="w-3.5 h-3.5" /> Text → 3D
                </button>
              </div>

              {inputTab === 'image' ? (
                <div className="space-y-2">
                  {/* Multi-View Drag & Drop Zone (1-4 images) */}
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setIsDragging(true);
                    }}
                    onDragLeave={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setIsDragging(false);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setIsDragging(false);
                      if (e.dataTransfer.files?.length) addImageFiles(e.dataTransfer.files);
                    }}
                    className={`rounded-xl border-2 border-dashed transition-colors ${
                      isDragging
                        ? 'border-brand bg-brand/10'
                        : 'border-slate-300 dark:border-slate-700 hover:border-brand/70'
                    }`}
                  >
                    <label className="flex flex-col items-center justify-center gap-1 p-4 cursor-pointer text-center">
                      <Upload className={`w-5 h-5 ${isDragging ? 'text-brand' : 'text-slate-400'}`} />
                      <span className="text-xs font-semibold">
                        {isDragging
                          ? 'Drop image(s) here'
                          : uploadedImages.length > 0
                            ? `Add more angles (${uploadedImages.length}/4 views)`
                            : 'Drag & drop 1–4 images (front, side, back)'}
                      </span>
                      <span className="text-xs text-slate-400">
                        Tip: 2–4 angles give much sharper 360° backs & sides
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        className="hidden"
                        onChange={(e) => {
                          if (e.target.files?.length) addImageFiles(e.target.files);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>

                  {/* Thumbnail Strip */}
                  {uploadedImages.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-600 dark:text-slate-300">
                          {uploadedImages.length > 1
                            ? `Multi-View 360° (${uploadedImages.length} images)`
                            : 'Single View (1 image)'}
                        </span>
                        <button
                          onClick={clearAllImages}
                          className="text-rose-500 hover:underline text-xs"
                        >
                          Clear all
                        </button>
                      </div>
                      <div className="grid grid-cols-4 gap-2">
                        {uploadedImages.map((item, idx) => (
                          <div
                            key={item.url}
                            className="relative group rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 aspect-square"
                          >
                            <img
                              src={item.url}
                              alt={item.file.name}
                              className="w-full h-full object-contain"
                            />
                            <button
                              onClick={() => removeImageAt(idx)}
                              className="absolute top-1 right-1 p-0.5 rounded-full bg-black/70 text-white opacity-90 hover:bg-rose-600"
                              title="Remove image"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-1.5">
                  <textarea
                    rows={3}
                    value={textPrompt}
                    onChange={(e) => setTextPrompt(e.target.value)}
                    placeholder="e.g. Detailed anatomical human heart, 3D educational textbook model..."
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-2.5 text-xs focus:outline-none focus:border-brand"
                  />
                  <p className="text-xs text-slate-400">
                    Generates a clean 3/4 white-background studio render first, then converts it to 3D on A40 TRELLIS.
                  </p>
                </div>
              )}

              {/* 3D Engine Selector */}
              <div className="space-y-1.5 pt-1">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">3D Engine (A40)</span>
                <div className="grid grid-cols-2 gap-1.5">
                  {([
                    { id: 'trellis', label: 'TRELLIS', desc: 'Textured · MIT' },
                    { id: 'hunyuan3d', label: 'Hunyuan3D 2.1', desc: 'Watertight shape' },
                  ] as const).map((item) => {
                    const active = engine === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setEngine(item.id)}
                        className={`p-2 rounded-xl border text-left transition-colors ${
                          active
                            ? 'bg-brand text-white border-brand'
                            : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-brand/60'
                        }`}
                      >
                        <p className="text-xs font-bold leading-tight">{item.label}</p>
                        <p className={`text-xs ${active ? 'text-white/85' : 'text-slate-400'}`}>{item.desc}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Quality Presets */}
              <div className="space-y-1.5 pt-1">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Quality Preset</span>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['draft', 'balanced', 'ultra'] as QualityPreset[]).map((preset) => {
                    const c = QUALITY_CONFIG[preset];
                    const active = quality === preset;
                    return (
                      <button
                        key={preset}
                        onClick={() => setQuality(preset)}
                        className={`p-2 rounded-xl border text-left transition-colors ${
                          active
                            ? 'bg-brand text-white border-brand'
                            : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-brand/60'
                        }`}
                      >
                        <p className="text-xs font-bold leading-tight">{c.label}</p>
                        <p className={`text-xs ${active ? 'text-white/85' : 'text-slate-400'}`}>{c.desc}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Optional Auto Multi-View (Zero123++) Toggle */}
              <label className="flex items-center justify-between gap-2 pt-0.5 text-xs cursor-pointer select-none">
                <span className="font-semibold text-slate-600 dark:text-slate-300">
                  Auto Multi-View (Zero123++)
                </span>
                <input
                  type="checkbox"
                  checked={autoMultiview}
                  onChange={(e) => setAutoMultiview(e.target.checked)}
                  className="accent-brand w-4 h-4 cursor-pointer"
                />
              </label>

              {/* Optional FLUX Edit Strength Slider */}
              {inputTab === 'text' && (
                <div className="space-y-1 pt-0.5">
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor="flux-strength-slider" className="font-semibold text-slate-600 dark:text-slate-300">
                      FLUX Edit Strength
                    </label>
                    <span className="font-mono text-xs text-slate-500">{fluxStrength.toFixed(2)}</span>
                  </div>
                  <input
                    id="flux-strength-slider"
                    type="range"
                    min={0.65}
                    max={0.90}
                    step={0.01}
                    value={fluxStrength}
                    onChange={(e) => setFluxStrength(parseFloat(e.target.value))}
                    className="w-full accent-brand cursor-pointer"
                  />
                  <div className="flex justify-between text-xs text-slate-400">
                    <span>0.65 Subtle</span>
                    <span>0.90 Strong</span>
                  </div>
                </div>
              )}

              <div className="flex gap-2">
                {inputTab === 'text' && (
                  <button
                    onClick={async () => {
                      if (!textPrompt.trim()) {
                        setErrorMsg('Enter a prompt first to preview the 2D reference image.');
                        return;
                      }
                      setPreviewingImg(true);
                      setErrorMsg(null);
                      try {
                        const prev = await preview3DReference({
                          prompt: textPrompt.trim(),
                          previousModelId: lastResult?.id,
                          previousPreviewId: stagedPreview?.preview_id,
                          previousPrompt: activePromptRef.current,
                          strength: fluxStrength,
                        });
                        setStagedPreview(prev);
                        activePromptRef.current = prev.prompt;
                        refreshGpu(true);
                      } catch (err: any) {
                        setErrorMsg(err?.message || 'Preview failed');
                      } finally {
                        setPreviewingImg(false);
                      }
                    }}
                    disabled={previewingImg || generating}
                    className="flex-1 py-2.5 rounded-xl border border-brand text-brand hover:bg-brand/10 disabled:opacity-50 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                  >
                    {previewingImg ? <OmnixLoader size="sm" /> : <Eye className="w-3.5 h-3.5" />}
                    {previewingImg ? 'Rendering 2D…' : 'Preview 2D First'}
                  </button>
                )}
                <button
                  onClick={handleGenerate}
                  disabled={generating || previewingImg}
                  className="flex-1 py-2.5 rounded-xl bg-brand hover:bg-brand-hover disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors"
                >
                  {generating ? <OmnixLoader size="md" tone="current" /> : <Sparkles className="w-4 h-4" />}
                  {generating ? 'Running on A40 GPU…' : 'Generate 3D'}
                </button>
              </div>

              {/* 2-Step Staged Reference Image Preview Card (Approve BEFORE running TRELLIS!) */}
              {stagedPreview && (
                <div className="rounded-xl border-2 border-brand/60 bg-orange-50/40 dark:bg-brand/10 p-3 space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-brand">Reference Image Preview</span>
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-xs text-slate-500">{stagedPreview.mode}</span>
                      <button
                        onClick={() => setStagedPreview(null)}
                        className="text-slate-400 hover:text-rose-500"
                        title="Dismiss preview"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <img
                    src={stagedPreview.image_url}
                    alt={stagedPreview.prompt}
                    className="w-full aspect-square rounded-lg object-contain bg-white border border-slate-200 dark:border-slate-700"
                  />
                  <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                    {stagedPreview.prompt}
                  </p>
                  <button
                    onClick={async () => {
                      const cfg = QUALITY_CONFIG[quality];
                      setGenStage(gpu?.workers?.trellis_3d?.model_loaded === false ? 'cold_start' : 'sampling');
                      setGenerating(true);
                      setErrorMsg(null);
                      try {
                        const res = await build3DFromPreview(stagedPreview.preview_id, {
                          simplify: cfg.simplify,
                          textureSize: cfg.textureSize,
                          ssSteps: cfg.ssSteps,
                          slatSteps: cfg.slatSteps,
                          segmentParts: false,
                          autoMultiview,
                        });
                        setLastResult(res);
                        setStagedPreview(null);
                        setGenStage('loading_glb');
                        loadGlbUrl(res.download_url, `${stagedPreview.prompt.slice(0, 32)} (${cfg.label})`);
                        refreshGpu(true);
                        onAssistantReply?.(
                          `Built 3D asset from approved preview (${cfg.label}: ${res.faces?.toLocaleString() || '?'} faces, ${res.texture_size || cfg.textureSize}px) in ${res.elapsed_seconds}s.`
                        );
                      } catch (err: any) {
                        setErrorMsg(err?.message || '3D build failed');
                      } finally {
                        setGenerating(false);
                      }
                    }}
                    disabled={generating}
                    className="w-full py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                  >
                    {generating ? <OmnixLoader size="sm" tone="current" /> : <Sparkles className="w-3.5 h-3.5" />}
                    {generating ? 'Building 3D on A40…' : '✓ Approve & Build 3D'}
                  </button>
                </div>
              )}

              {errorMsg && (
                <div className="flex items-start gap-2 p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 text-xs">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {/* Post-Gen Cutout + Mesh Quality Telemetry */}
              {lastResult && (
                <div className="flex items-center gap-2.5 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-xs">
                  {lastResult.cutout_url && (
                    <img
                      src={lastResult.cutout_url}
                      alt="TRELLIS Cutout"
                      className="w-12 h-12 rounded-lg object-contain bg-[repeating-conic-gradient(#e5e7eb_0%_25%,transparent_0%_50%)] [background-size:8px_8px] border border-slate-200 dark:border-slate-700 shrink-0"
                    />
                  )}
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="font-semibold text-slate-700 dark:text-slate-200 truncate">
                      {lastResult.input_mode || '3D Asset Ready'} · {lastResult.elapsed_seconds}s
                    </p>
                    <p className="text-xs text-slate-500">
                      {lastResult.faces ? `${lastResult.faces.toLocaleString()} faces` : ''}{' '}
                      {lastResult.texture_size ? `· ${lastResult.texture_size}px tex` : ''}{' '}
                      {lastResult.ss_steps ? `· ${lastResult.ss_steps} steps` : ''}
                    </p>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                <label className="text-brand hover:underline cursor-pointer font-medium">
                  Load local .glb file
                  <input type="file" accept=".glb,.gltf" className="hidden" onChange={handleLocalGlbPick} />
                </label>
                <button
                  onClick={loadDemoModel}
                  className="text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                >
                  Reset Preview
                </button>
              </div>
            </div>

            {/* Viewport Inspection Controls */}
            <div className="rounded-xl border border-border dark:border-border bg-white dark:bg-surface p-4 space-y-3">
              <h2 className="text-sm font-bold flex items-center gap-1.5">
                <SlidersHorizontal className="w-4 h-4 text-brand" />
                Inspection & Cutaway
              </h2>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium flex items-center gap-1">
                    <Scissors className="w-3.5 h-3.5 text-brand" /> Cross-Section Cutaway
                  </span>
                  <div className="flex gap-1">
                    {(['off', 'x', 'y', 'z'] as ClipAxis[]).map((ax) => (
                      <button
                        key={ax}
                        onClick={() => setClipAxis(ax)}
                        className={`px-2 py-0.5 rounded text-xs font-bold uppercase ${
                          clipAxis === ax
                            ? 'bg-brand text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                        }`}
                      >
                        {ax}
                      </button>
                    ))}
                  </div>
                </div>
                {clipAxis !== 'off' && (
                  <input
                    type="range"
                    min={-1.5}
                    max={1.5}
                    step={0.05}
                    value={clipPos}
                    onChange={(e) => setClipPos(Number(e.target.value))}
                    className="w-full accent-[#FF5C00]"
                  />
                )}
              </div>
            </div>
          </aside>

          {/* Right Three.js Studio Viewport */}
          <section className="lg:col-span-7 xl:col-span-8 2xl:col-span-9 rounded-xl border border-border dark:border-border bg-gradient-to-b from-[#f3efe8] via-[#eae4da] to-[#dcd4c7] dark:from-[#22201d] dark:via-[#191816] dark:to-[#111010] flex flex-col overflow-hidden min-h-[60vh] lg:min-h-[calc(100vh-140px)]">
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-border dark:border-border bg-white/80 dark:bg-surface/80 text-xs">
              <span className="font-semibold truncate">{activeModelLabel}</span>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setAutoRotate((v) => !v)}
                  className={`px-2.5 py-1 rounded-lg border text-xs font-medium flex items-center gap-1 ${
                    autoRotate
                      ? 'bg-brand text-white border-brand'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <RefreshCw className="w-3 h-3" /> Turntable
                </button>
                <button
                  onClick={() => setWireframe((v) => !v)}
                  className={`px-2.5 py-1 rounded-lg border text-xs font-medium flex items-center gap-1 ${
                    wireframe
                      ? 'bg-brand text-white border-brand'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Eye className="w-3 h-3" /> Wireframe
                </button>
                <button
                  onClick={resetCamera}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium flex items-center gap-1 text-slate-600 dark:text-slate-300"
                >
                  <RotateCcw className="w-3 h-3" /> Reset
                </button>
                {lastResult?.download_url && (
                  <a
                    href={lastResult.download_url}
                    download
                    className="px-2.5 py-1 rounded-lg bg-brand text-white text-xs font-semibold flex items-center gap-1"
                  >
                    <Download className="w-3 h-3" /> .glb
                  </a>
                )}
              </div>
            </div>

            <div className="relative flex-1 w-full min-h-[480px]">
              <div ref={mountRef} className="w-full h-full min-h-[480px] cursor-grab active:cursor-grabbing" />
              <OmnixOverlayLoader
                show={previewingImg || generating}
                mode="inline"
                showProgress
                showElapsed
                floor={
                  previewingImg
                    ? 8
                    : genStage === 'cold_start'
                    ? 6
                    : genStage === 'sampling'
                    ? trellisColdStart
                      ? 24
                      : 10
                    : genStage === 'baking'
                    ? 68
                    : 92
                }
                ceiling={
                  previewingImg
                    ? 98
                    : genStage === 'cold_start'
                    ? 24
                    : genStage === 'sampling'
                    ? 68
                    : genStage === 'baking'
                    ? 94
                    : 99
                }
                duration={previewingImg ? 12 : estimated3DSeconds}
                text={
                  previewingImg
                    ? 'Step 1/2: Generating 2D Studio Reference Image…'
                    : genStage === 'cold_start'
                    ? 'Step 2/2: Loading TRELLIS onto A40 GPU…'
                    : genStage === 'baking'
                    ? `Step 2/2: Baking ${activeCfg.textureSize === 2048 ? '2K' : '1K'} PBR Mesh & Textures…`
                    : genStage === 'loading_glb'
                    ? 'Finalizing 3D Asset in Viewport…'
                    : `Step 2/2: Building 3D Mesh (${activeCfg.label})…`
                }
                extraInfo={
                  previewingImg
                    ? 'Synthesizing 2D studio preview before 3D mesh reconstruction'
                    : genStage === 'cold_start'
                    ? 'Warming TRELLIS weights in A40 VRAM (first run only)'
                    : genStage === 'loading_glb'
                    ? 'Streaming .glb geometry & studio lighting'
                    : `Running ${activeCfg.ssSteps}+${activeCfg.slatSteps} sampling steps${autoMultiview ? ' + Zero123++ multi-view' : ''} on A40 GPU 0`
                }
              />
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};

export default Model3DStudioView;
