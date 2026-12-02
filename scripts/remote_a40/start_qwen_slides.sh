#!/usr/bin/env bash
# Self-contained A40 Qwen2.5-14B-AWQ vLLM launcher for OMNIX Slide Studio (:9007).
# Runs from /mnt/storage/omnix/.venv_vllm (independent of RAG_NPTEL_chatbot/.venv)
# on GPU 1 with tuned VRAM headroom so FLUX.1-schnell (:9005) can coexist without OOM.
#
# Usage:
#   ./start_qwen_slides.sh [start|stop|status]

set -euo pipefail

VENV_DIR="${QWEN_VENV_DIR:-/mnt/storage/omnix/.venv_vllm}"
MODEL_DIR="${QWEN_MODEL_DIR:-/mnt/storage/omnix/models/qwen2.5-14b-awq}"
SERVED_NAME="${QWEN_SERVED_NAME:-qwen2.5-14b-awq}"
HOST="${QWEN_HOST:-127.0.0.1}"
PORT="${QWEN_PORT:-9007}"
GPU_ID="${QWEN_GPU_ID:-1}"
MAX_MODEL_LEN="${QWEN_MAX_MODEL_LEN:-16384}"
GPU_MEM_UTIL="${QWEN_GPU_MEM_UTIL:-0.35}"
LOG_DIR="${OMNIX_LOG_DIR:-/mnt/storage/omnix/logs}"
LOG_FILE="${QWEN_LOG_FILE:-$LOG_DIR/qwen_slides.log}"
PID_FILE="${QWEN_PID_FILE:-$LOG_DIR/qwen_slides.pid}"

mkdir -p "$LOG_DIR"

cmd="${1:-start}"

is_running() {
  if [[ -f "$PID_FILE" ]]; then
    local pid
    pid="$(cat "$PID_FILE" 2>/dev/null || true)"
    if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then
      return 0
    fi
  fi
  pgrep -f "vllm\.entrypoints\.openai\.api_server.*--port ${PORT}" >/dev/null 2>&1 || \
    pgrep -f "vllm serve .*--port ${PORT}" >/dev/null 2>&1
}

case "$cmd" in
  start)
    if is_running; then
      echo "Qwen Slides (:9007) is already running."
      exit 0
    fi
    if [[ ! -x "$VENV_DIR/bin/python" ]]; then
      echo "ERROR: Python not found at $VENV_DIR/bin/python" >&2
      exit 1
    fi
    if [[ ! -d "$MODEL_DIR" ]]; then
      echo "ERROR: Model directory not found at $MODEL_DIR" >&2
      exit 1
    fi
    export CUDA_VISIBLE_DEVICES="$GPU_ID"
    export HF_HUB_OFFLINE=1
    export TRANSFORMERS_OFFLINE=1
    nohup "$VENV_DIR/bin/python" -m vllm.entrypoints.openai.api_server \
      --model "$MODEL_DIR" \
      --served-model-name "$SERVED_NAME" \
      --host "$HOST" \
      --port "$PORT" \
      --quantization awq_marlin \
      --dtype float16 \
      --max-model-len "$MAX_MODEL_LEN" \
      --gpu-memory-utilization "$GPU_MEM_UTIL" \
      --guided-decoding-backend guidance \
      --enable-auto-tool-choice \
      --tool-call-parser hermes \
      > "$LOG_FILE" 2>&1 < /dev/null &
    echo $! > "$PID_FILE"
    echo "Started Qwen Slides on GPU $GPU_ID ($HOST:$PORT, util=$GPU_MEM_UTIL, pid=$(cat "$PID_FILE"))."
    ;;
  stop)
    if [[ -f "$PID_FILE" ]]; then
      pid="$(cat "$PID_FILE" 2>/dev/null || true)"
      if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then
        kill "$pid" || true
      fi
      rm -f "$PID_FILE"
    fi
    pkill -f "vllm\.entrypoints\.openai\.api_server.*--port ${PORT}" 2>/dev/null || true
    pkill -f "vllm serve .*--port ${PORT}" 2>/dev/null || true
    echo "Stopped Qwen Slides (:$PORT)."
    ;;
  status)
    if curl -sf --max-time 2 "http://${HOST}:${PORT}/health" >/dev/null 2>&1; then
      echo "ONLINE: http://${HOST}:${PORT}"
      curl -sf --max-time 2 "http://${HOST}:${PORT}/v1/models" || true
      echo ""
    else
      echo "OFFLINE: http://${HOST}:${PORT}"
      exit 1
    fi
    ;;
  *)
    echo "Usage: $0 {start|stop|status}"
    exit 2
    ;;
esac
