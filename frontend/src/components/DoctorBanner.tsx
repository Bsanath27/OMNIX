import React, { useEffect, useState } from 'react';
import {
  fetchDoctor,
  fetchGpuStatus,
  setGpuPolicy,
  unloadTrellisVram,
  DoctorReport,
  GpuStatusResponse,
} from '../api';
import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Info,
  Cpu,
  Cloud,
  Zap,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { OmnixActivityDots, OmnixConfigLoader } from './ui/OmnixLoader';

export const DoctorBanner: React.FC = () => {
  const [report, setReport] = useState<DoctorReport | null>(null);
  const [gpu, setGpu] = useState<GpuStatusResponse | null>(null);
  const [unloading, setUnloading] = useState(false);

  const loadGpu = (refresh = false) => {
    fetchGpuStatus(refresh)
      .then(setGpu)
      .catch(() => null);
  };

  useEffect(() => {
    fetchDoctor().then(setReport).catch(() => null);
    loadGpu(false);
    const id = setInterval(() => loadGpu(false), 5000);
    return () => clearInterval(id);
  }, []);

  if (!report && !gpu) {
    return (
      <div className="py-8 flex justify-center">
        <OmnixConfigLoader label="Checking system diagnostics…" />
      </div>
    );
  }

  const activeRun = gpu?.active_runs?.[0];
  const lastRun = gpu?.recent_runs?.[0];
  const primaryGpu = gpu?.gpus?.[0];
  const trellisWorker = gpu?.workers?.trellis_3d;

  const handleUnload = async () => {
    setUnloading(true);
    try {
      await unloadTrellisVram();
      loadGpu(true);
    } catch {
      // ignore
    } finally {
      setUnloading(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-surface/90 backdrop-blur-sm px-4 py-3 text-xs space-y-2.5">
      {/* Row 1: System Health + Live A40 GPU & Running Model Pill */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {report && (
            <>
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                {report.app_name} v{report.app_version}
              </span>
              <span
                className={`px-2 py-0.5 rounded-full font-semibold border text-xs ${
                  report.status === 'ok'
                    ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
                    : 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20'
                }`}
              >
                {report.status.toUpperCase()}
              </span>
            </>
          )}

          {/* Live Active Model / Routing Indicator */}
          {activeRun ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full font-semibold bg-brand/15 text-brand border border-brand/30">
              <OmnixActivityDots />
              <Zap className="w-3 h-3" />
              Running: {activeRun.model} ({activeRun.target === 'gpu' ? 'A40 GPU' : 'Cloud API'}) · {activeRun.elapsed_seconds}s
            </span>
          ) : gpu?.tunnel_online && primaryGpu ? (
            <span
              className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full font-medium bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20"
              title={`Active VRAM processes: ${gpu.processes.length}`}
            >
              <Cpu className="w-3 h-3" />
              A40 GPU {primaryGpu.index}: {(primaryGpu.vram_used_mb / 1024).toFixed(1)}/
              {(primaryGpu.vram_total_mb / 1024).toFixed(0)} GB ({primaryGpu.utilization_pct}% util · {gpu.processes.length} proc)
            </span>
          ) : (
            <span
              className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full font-medium bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700"
              title={gpu?.error || 'SSH tunnel offline'}
            >
              <Cloud className="w-3 h-3" />
              A40 Offline · Cloud API Offload
            </span>
          )}

          {/* On-Demand TRELLIS VRAM State */}
          {trellisWorker && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-mono bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
              TRELLIS: {trellisWorker.state || (trellisWorker.model_loaded ? 'loaded' : 'unloaded')}
              {trellisWorker.model_loaded && (
                <button
                  onClick={handleUnload}
                  disabled={unloading}
                  title="Unload TRELLIS from A40 VRAM now"
                  className="ml-1 text-rose-500 hover:text-rose-600 inline-flex items-center"
                 aria-label="Unload TRELLIS from A40 VRAM now">
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </span>
          )}
        </div>

        {/* Right Controls: Offload Policy + Refresh */}
        {gpu && (
          <div className="flex items-center gap-2">
            <select
              value={gpu.policy}
              onChange={(e) =>
                setGpuPolicy(e.target.value as 'auto' | 'gpu_only' | 'cloud_only')
                  .then(setGpu)
                  .catch(() => null)
              }
              className="text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-transparent px-2 py-0.5 text-slate-600 dark:text-slate-300"
              title="GPU Offload Policy"
            >
              <option value="auto">Route: Auto (VRAM Check)</option>
              <option value="gpu_only">Route: A40 GPU Only</option>
              <option value="cloud_only">Route: Cloud API Only</option>
            </select>
            <button
              onClick={() => loadGpu(true)}
              className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600"
              title="Refresh GPU telemetry"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Row 2: Last Routing Decision + Component Checks */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800/80">
        {lastRun ? (
          <span className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-xl">
            Last run: <strong className="text-slate-700 dark:text-slate-200">{lastRun.model}</strong> →{' '}
            {lastRun.target.toUpperCase()} ({lastRun.status}) — {lastRun.reason}
          </span>
        ) : (
          <span className="text-xs text-slate-400">
            On-demand mode: models stay unloaded (0 GB VRAM) until invoked, then auto-unload after{' '}
            {gpu?.idle_unload_seconds ?? 300}s idle.
          </span>
        )}

        {report && (
          <div className="flex flex-wrap items-center gap-3">
            {Object.entries(report.components).map(([name, comp]) => (
              <div key={name} className="flex items-center gap-1" title={comp.message}>
                {comp.status === 'ok' && <CheckCircle2 className="w-3 h-3 text-emerald-500" />}
                {comp.status === 'warning' && <AlertTriangle className="w-3 h-3 text-amber-500" />}
                {comp.status === 'missing' && <XCircle className="w-3 h-3 text-rose-500" />}
                {comp.status === 'info' && <Info className="w-3 h-3 text-slate-400" />}
                <span className="capitalize text-slate-500 dark:text-slate-400 text-xs">
                  {name.replace('_', ' ')}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
