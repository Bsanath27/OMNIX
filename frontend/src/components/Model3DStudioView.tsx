import React, { useEffect, useRef, useState, useCallback } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  ArrowLeft,
  Box,
  Upload,
  Sparkles,
  Download,
  Layers,
  Scissors,
  Eye,
  RotateCcw,
  Loader2,
  AlertCircle,
  Cpu,
  Cloud,
  Trash2,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  fetchGpuStatus,
  generate3DModel,
  unloadTrellisVram,
  GpuStatusResponse,
  Generate3DResponse,
} from '../api';

export interface Model3DStudioViewProps {
  isDarkMode?: boolean;
  onBack?: () => void;
}

interface PartEntry {
  name: string;
  mesh: THREE.Object3D;
  basePos: THREE.Vector3;
  explodeDir: THREE.Vector3;
}

type ClipAxis = 'off' | 'x' | 'y' | 'z';

/**
 * OMNIX 3D Model Studio with:
 * - On-demand A40 TRELLIS generation (pre-call VRAM check + idle unload)
 * - 3D Asset Part Segmentation & Exploded Split View (0% -> 100%)
 * - Real-time Cross-Section Cutaway Plane (X / Y / Z)
 * - Part Isolation / Highlighting + local .glb preview
 */
export const Model3DStudioView: React.FC<Model3DStudioViewProps> = ({
  isDarkMode,
  onBack,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const modelRootRef = useRef<THREE.Group | null>(null);
  const partsRef = useRef<PartEntry[]>([]);
  const clipPlaneRef = useRef<THREE.Plane>(new THREE.Plane(new THREE.Vector3(-1, 0, 0), 2));

  // UI state
  const [gpu, setGpu] = useState<GpuStatusResponse | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [qualitySimplify, setQualitySimplify] = useState<number>(0.75);
  const [segmentParts, setSegmentParts] = useState(true);
  const [numParts, setNumParts] = useState(4);
  const [generating, setGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<Generate3DResponse | null>(null);
  const [activeModelLabel, setActiveModelLabel] = useState('Demo Segmented Cell (4 Parts)');

  // Sync object URL preview whenever selectedFile changes
  const handleSelectImageFile = useCallback((file: File | null) => {
    setSelectedFile(file);
    setErrorMsg(null);
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return file ? URL.createObjectURL(file) : null;
    });
  }, []);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  // Split view & cutaway controls
  const [explodePct, setExplodePct] = useState(0);
  const [clipAxis, setClipAxis] = useState<ClipAxis>('off');
  const [clipPos, setClipPos] = useState(0);
  const [wireframe, setWireframe] = useState(false);
  const [partNames, setPartNames] = useState<string[]>([]);
  const [isolatedPart, setIsolatedPart] = useState<string | null>(null);

  // Poll live GPU status
  const refreshGpu = useCallback((force = false) => {
    fetchGpuStatus(force).then(setGpu).catch(() => null);
  }, []);

  useEffect(() => {
    refreshGpu(true);
    const id = setInterval(() => refreshGpu(false), 5000);
    return () => clearInterval(id);
  }, [refreshGpu]);

  // Register a Three.js group's child meshes as explodable parts
  const registerModelGroup = useCallback((group: THREE.Group) => {
    const scene = sceneRef.current;
    if (!scene) return;

    if (modelRootRef.current) {
      scene.remove(modelRootRef.current);
    }

    // Normalize scale & center at origin
    const box = new THREE.Box3().setFromObject(group);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z, 0.001);
    const scale = 2.2 / maxDim;
    group.scale.setScalar(scale);
    group.position.sub(center.multiplyScalar(scale));

    const wrapper = new THREE.Group();
    wrapper.add(group);
    scene.add(wrapper);
    modelRootRef.current = wrapper;

    // Collect mesh children for exploded split view
    const meshes: THREE.Mesh[] = [];
    group.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        meshes.push(obj as THREE.Mesh);
      }
    });

    const overallCenter = new THREE.Vector3();
    const parts: PartEntry[] = meshes.map((m, idx) => {
      const mBox = new THREE.Box3().setFromObject(m);
      const mCenter = mBox.getCenter(new THREE.Vector3());
      const dir = mCenter.clone().sub(overallCenter);
      if (dir.lengthSq() < 1e-4) {
        // Fallback radial direction if centered at origin
        const angle = (idx / Math.max(1, meshes.length)) * Math.PI * 2;
        dir.set(Math.cos(angle), 0.35 * (idx % 2 === 0 ? 1 : -1), Math.sin(angle));
      }
      dir.normalize();
      return {
        name: m.name || `Part_${idx + 1}`,
        mesh: m,
        basePos: m.position.clone(),
        explodeDir: dir,
      };
    });

    partsRef.current = parts;
    setPartNames(parts.map((p) => p.name));
    setIsolatedPart(null);
    setExplodePct(0);
  }, []);

  // Build an interactive 4-part procedural demo model so Split View works immediately
  const loadDemoSegmentedModel = useCallback(() => {
    const group = new THREE.Group();
    const partSpecs = [
      { name: 'Core_Nucleus', geo: new THREE.SphereGeometry(0.42, 32, 32), color: 0xff5c00, pos: [0, 0, 0] },
      { name: 'Upper_Shell', geo: new THREE.SphereGeometry(0.95, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.48), color: 0x2563eb, pos: [0, 0.05, 0] },
      { name: 'Lower_Shell', geo: new THREE.SphereGeometry(0.95, 32, 20, 0, Math.PI * 2, Math.PI * 0.52, Math.PI * 0.48), color: 0x10b981, pos: [0, -0.05, 0] },
      { name: 'Orbital_Ring', geo: new THREE.TorusGeometry(1.18, 0.07, 16, 64), color: 0xf59e0b, pos: [0, 0, 0] },
    ];
    for (const spec of partSpecs) {
      const mat = new THREE.MeshStandardMaterial({
        color: spec.color,
        roughness: 0.35,
        metalness: 0.15,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(spec.geo, mat);
      mesh.name = spec.name;
      mesh.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
      if (spec.name === 'Orbital_Ring') {
        mesh.rotation.x = Math.PI / 2.6;
      }
      group.add(mesh);
    }
    setActiveModelLabel('Demo Segmented Cell (4 Parts)');
    registerModelGroup(group);
  }, [registerModelGroup]);

  // Load any .glb URL into Three.js
  const loadGlbUrl = useCallback(
    (url: string, label: string) => {
      const loader = new GLTFLoader();
      loader.load(
        url,
        (gltf) => {
          setActiveModelLabel(label);
          registerModelGroup(gltf.scene);
        },
        undefined,
        (err) => {
          setErrorMsg(`Failed to render GLB: ${String(err)}`);
        }
      );
    },
    [registerModelGroup]
  );

  // Initialize Three.js scene
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(45, container.clientWidth / Math.max(container.clientHeight, 1), 0.1, 100);
    camera.position.set(2.8, 2.1, 3.2);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.localClippingEnabled = true;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controlsRef.current = controls;

    // Studio lighting
    scene.add(new THREE.AmbientLight(0xffffff, 0.75));
    const dirLight = new THREE.DirectionalLight(0xffffff, 1.2);
    dirLight.position.set(5, 8, 5);
    scene.add(dirLight);
    const rimLight = new THREE.DirectionalLight(0xff5c00, 0.4);
    rimLight.position.set(-5, -2, -5);
    scene.add(rimLight);

    const grid = new THREE.GridHelper(8, 16, 0x888888, 0x444444);
    grid.position.y = -1.35;
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.2;
    scene.add(grid);

    loadDemoSegmentedModel();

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

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', onResize);
      controls.dispose();
      renderer.dispose();
    };
  }, [loadDemoSegmentedModel]);

  // Apply Explode Split View, Cutaway Plane, Wireframe, and Part Isolation
  useEffect(() => {
    const plane = clipPlaneRef.current;
    if (clipAxis === 'x') plane.set(new THREE.Vector3(-1, 0, 0), clipPos);
    else if (clipAxis === 'y') plane.set(new THREE.Vector3(0, -1, 0), clipPos);
    else if (clipAxis === 'z') plane.set(new THREE.Vector3(0, 0, -1), clipPos);

    const activePlanes = clipAxis === 'off' ? [] : [plane];
    const explodeDistance = (explodePct / 100) * 1.4;

    for (const part of partsRef.current) {
      part.mesh.position
        .copy(part.basePos)
        .addScaledVector(part.explodeDir, explodeDistance);

      const isDimmed = isolatedPart !== null && part.name !== isolatedPart;
      part.mesh.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh) return;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          const std = m as THREE.MeshStandardMaterial;
          std.wireframe = wireframe;
          std.clippingPlanes = activePlanes;
          std.transparent = isDimmed;
          std.opacity = isDimmed ? 0.16 : 1.0;
          std.needsUpdate = true;
        }
      });
    }
  }, [explodePct, clipAxis, clipPos, wireframe, isolatedPart]);

  // Trigger A40 TRELLIS generation
  const handleGenerate = async () => {
    if (!selectedFile) {
      setErrorMsg('Upload a reference image (PNG/JPG) first.');
      return;
    }
    setGenerating(true);
    setErrorMsg(null);
    try {
      const res = await generate3DModel(selectedFile, {
        simplify: qualitySimplify,
        segmentParts,
        numParts,
      });
      setLastResult(res);
      loadGlbUrl(res.download_url, `${selectedFile.name} (${res.parts_count} parts)`);
      refreshGpu(true);
    } catch (err: any) {
      setErrorMsg(err?.message || '3D generation failed');
      refreshGpu(true);
    } finally {
      setGenerating(false);
    }
  };

  // Preview any local .glb file directly in Split View
  const handleLocalGlbPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    setErrorMsg(null);
    loadGlbUrl(url, file.name);
  };

  const resetCamera = () => {
    cameraRef.current?.position.set(2.8, 2.1, 3.2);
    controlsRef.current?.target.set(0, 0, 0);
    controlsRef.current?.update();
  };

  const primaryGpu = gpu?.gpus?.[0];
  const trellisWorker = gpu?.workers?.trellis_3d;

  return (
    <div
      className={`min-h-screen flex flex-col bg-[#FAF7F2] dark:bg-[#151413] text-[#18181B] dark:text-[#F5F2EB] p-4 md:p-6 transition-colors ${isDarkMode ? 'dark' : ''}`}
    >
      <div className="max-w-7xl w-full mx-auto space-y-4 flex-1 flex flex-col">
        {/* Header + Live A40 VRAM Bar */}
        <header className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E8E2D8] dark:border-[#32302C]">
          <div className="flex items-center gap-3">
            {onBack && (
              <button
                onClick={onBack}
                className="flex items-center gap-1.5 text-sm text-slate-500 hover:text-[#FF5C00] transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
                Back
              </button>
            )}
            <div className="w-9 h-9 rounded-xl bg-[#FF5C00] text-white flex items-center justify-center shadow-sm">
              <Box className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base font-bold leading-tight">OMNIX 3D Studio · Split & Cutaway View</h1>
              <p className="text-xs text-slate-500">On-demand A40 TRELLIS · Auto VRAM Unload · Interactive Part Segmentation</p>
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
                A40 Tunnel Offline (Demo / Local GLB Ready)
              </span>
            )}
            {trellisWorker?.model_loaded && (
              <button
                onClick={() => unloadTrellisVram().then(() => refreshGpu(true)).catch(() => null)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20 hover:bg-rose-500/20 font-medium"
                title="Unload TRELLIS from A40 VRAM immediately"
              >
                <Trash2 className="w-3 h-3" />
                Unload VRAM
              </button>
            )}
          </div>
        </header>

        {/* Main 2-column studio */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 flex-1">
          {/* Left Controls Column */}
          <aside className="lg:col-span-4 space-y-4">
            {/* Generate on A40 Card */}
            <div className="rounded-2xl border border-[#E8E2D8] dark:border-[#32302C] bg-white dark:bg-[#1E1D1B] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-[#FF5C00]" />
                  Generate 3D (A40 TRELLIS)
                </h2>
                <span className="text-[10px] font-mono text-slate-400">Lazy-load</span>
              </div>

              {/* Drag & Drop + Live Image Preview */}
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
                  const dropped = e.dataTransfer.files?.[0];
                  if (dropped && dropped.type.startsWith('image/')) {
                    handleSelectImageFile(dropped);
                  } else if (dropped) {
                    setErrorMsg('Please drop a PNG, JPG, or WEBP image.');
                  }
                }}
                className={`relative rounded-xl border-2 border-dashed transition-colors ${
                  isDragging
                    ? 'border-[#FF5C00] bg-[#FF5C00]/10'
                    : 'border-slate-300 dark:border-slate-700 hover:border-[#FF5C00]/70'
                }`}
              >
                {previewUrl && selectedFile ? (
                  <div className="p-2.5 flex items-center gap-3">
                    <img
                      src={previewUrl}
                      alt={selectedFile.name}
                      className="w-16 h-16 rounded-lg object-contain bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold truncate">{selectedFile.name}</p>
                      <p className="text-[10px] text-slate-500">
                        {(selectedFile.size / 1024).toFixed(1)} KB · Ready for A40 TRELLIS
                      </p>
                      <label className="text-[10px] text-[#FF5C00] hover:underline cursor-pointer font-medium">
                        Replace image
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => handleSelectImageFile(e.target.files?.[0] || null)}
                        />
                      </label>
                    </div>
                    <button
                      onClick={() => handleSelectImageFile(null)}
                      className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-rose-500"
                      title="Clear image"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <label className="flex flex-col items-center justify-center gap-1.5 p-5 cursor-pointer text-center">
                    <Upload className={`w-5 h-5 ${isDragging ? 'text-[#FF5C00]' : 'text-slate-400'}`} />
                    <span className="text-xs font-medium">
                      {isDragging ? 'Drop image here' : 'Drag & drop image here, or click to upload'}
                    </span>
                    <span className="text-[10px] text-slate-400">PNG / JPG / WEBP · Auto background removal</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleSelectImageFile(e.target.files?.[0] || null)}
                    />
                  </label>
                )}
              </div>

              {/* Mesh Quality Preset */}
              <div className="flex items-center justify-between text-xs pt-0.5">
                <span className="text-slate-500 font-medium">Mesh Detail</span>
                <div className="flex gap-1">
                  {[
                    { label: 'Draft', val: 0.9 },
                    { label: 'Balanced', val: 0.75 },
                    { label: 'High', val: 0.5 },
                  ].map((q) => (
                    <button
                      key={q.label}
                      onClick={() => setQualitySimplify(q.val)}
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold transition-colors ${
                        qualitySimplify === q.val
                          ? 'bg-[#FF5C00] text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Post-Gen Cutout Verification */}
              {lastResult?.cutout_url && (
                <div className="flex items-center gap-2.5 p-2 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-[11px]">
                  <img
                    src={lastResult.cutout_url}
                    alt="Preprocessed Cutout"
                    className="w-11 h-11 rounded-lg object-contain bg-[repeating-conic-gradient(#e5e7eb_0%_25%,transparent_0%_50%)] [background-size:8px_8px] border border-slate-200 dark:border-slate-700"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-slate-700 dark:text-slate-200">TRELLIS Cutout Input</p>
                    <p className="text-[10px] text-slate-500 truncate">
                      {lastResult.parts_count} parts · {lastResult.segmentation_mode || 'mesh'} · {lastResult.elapsed_seconds}s
                    </p>
                  </div>
                </div>
              )}

              {/* Segmentation Controls */}
              <div className="space-y-2 pt-1">
                <label className="flex items-center justify-between text-xs">
                  <span className="font-medium">Segment into Split Parts</span>
                  <input
                    type="checkbox"
                    checked={segmentParts}
                    onChange={(e) => setSegmentParts(e.target.checked)}
                    className="accent-[#FF5C00]"
                  />
                </label>
                {segmentParts && (
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <span className="text-slate-500">Target parts: <strong>{numParts}</strong></span>
                    <input
                      type="range"
                      min={2}
                      max={8}
                      value={numParts}
                      onChange={(e) => setNumParts(Number(e.target.value))}
                      className="flex-1 accent-[#FF5C00]"
                    />
                  </div>
                )}
              </div>

              <button
                onClick={handleGenerate}
                disabled={generating}
                className="w-full py-2.5 rounded-xl bg-[#FF5C00] hover:bg-[#e05200] disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors"
              >
                {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                {generating ? 'Checking A40 VRAM & Generating…' : 'Generate Segmented 3D Asset'}
              </button>

              {errorMsg && (
                <div className="flex items-start gap-2 p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 text-xs">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px]">
                <label className="text-[#FF5C00] hover:underline cursor-pointer font-medium">
                  Load local .glb file
                  <input type="file" accept=".glb,.gltf" className="hidden" onChange={handleLocalGlbPick} />
                </label>
                <button
                  onClick={loadDemoSegmentedModel}
                  className="text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                >
                  Reset to Demo Cell
                </button>
              </div>
            </div>

            {/* Split View & Cutaway Controls */}
            <div className="rounded-2xl border border-[#E8E2D8] dark:border-[#32302C] bg-white dark:bg-[#1E1D1B] p-4 space-y-3">
              <h2 className="text-sm font-bold flex items-center gap-1.5">
                <SlidersHorizontal className="w-4 h-4 text-[#FF5C00]" />
                Split & Cutaway Controls
              </h2>

              {/* Explode Slider */}
              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="font-medium flex items-center gap-1">
                    <Layers className="w-3.5 h-3.5 text-[#FF5C00]" /> Exploded Split View
                  </span>
                  <span className="font-mono text-slate-500">{explodePct}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={explodePct}
                  onChange={(e) => setExplodePct(Number(e.target.value))}
                  className="w-full accent-[#FF5C00]"
                />
              </div>

              {/* Cross-Section Cutaway Plane */}
              <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium flex items-center gap-1">
                    <Scissors className="w-3.5 h-3.5 text-[#FF5C00]" /> Cross-Section Cutaway
                  </span>
                  <div className="flex gap-1">
                    {(['off', 'x', 'y', 'z'] as ClipAxis[]).map((ax) => (
                      <button
                        key={ax}
                        onClick={() => setClipAxis(ax)}
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          clipAxis === ax
                            ? 'bg-[#FF5C00] text-white'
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

              {/* Segmented Parts Inspector */}
              <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold">Segmented Parts ({partNames.length})</span>
                  {isolatedPart && (
                    <button
                      onClick={() => setIsolatedPart(null)}
                      className="text-[11px] text-[#FF5C00] hover:underline"
                    >
                      Show All
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {partNames.map((name) => {
                    const isSelected = isolatedPart === name;
                    return (
                      <button
                        key={name}
                        onClick={() => setIsolatedPart(isSelected ? null : name)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                          isSelected
                            ? 'bg-[#FF5C00] text-white border-[#FF5C00]'
                            : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-[#FF5C00]/60'
                        }`}
                      >
                        {name}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </aside>

          {/* Right Three.js Interactive Viewport */}
          <section className="lg:col-span-8 rounded-2xl border border-[#E8E2D8] dark:border-[#32302C] bg-gradient-to-b from-slate-100 to-slate-200/70 dark:from-[#1C1A18] dark:to-[#111010] flex flex-col overflow-hidden min-h-[520px]">
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#E8E2D8] dark:border-[#32302C] bg-white/80 dark:bg-[#1E1D1B]/80 text-xs">
              <span className="font-semibold truncate">{activeModelLabel}</span>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setWireframe((v) => !v)}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium flex items-center gap-1 ${
                    wireframe
                      ? 'bg-[#FF5C00] text-white border-[#FF5C00]'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Eye className="w-3 h-3" /> Wireframe
                </button>
                <button
                  onClick={resetCamera}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-medium flex items-center gap-1 text-slate-600 dark:text-slate-300"
                >
                  <RotateCcw className="w-3 h-3" /> Reset View
                </button>
                {lastResult?.download_url && (
                  <a
                    href={lastResult.download_url}
                    download
                    className="px-2.5 py-1 rounded-lg bg-[#FF5C00] text-white text-[11px] font-semibold flex items-center gap-1"
                  >
                    <Download className="w-3 h-3" /> .glb
                  </a>
                )}
              </div>
            </div>

            <div ref={mountRef} className="flex-1 w-full min-h-[460px] cursor-grab active:cursor-grabbing" />
          </section>
        </div>
      </div>
    </div>
  );
};

export default Model3DStudioView;
