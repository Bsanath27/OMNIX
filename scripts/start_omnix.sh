#!/usr/bin/env bash
# One-command local launcher for OMNIX (zero local ML execution).
# Manages:
#   1. A40 SSH Tunnel (./scripts/gpu_tunnel.sh -> :9005 FLUX, :9006 TRELLIS, :9007 Qwen, :9008 Telemetry)
#   2. Presenton Slide Studio Docker (:5001)
#   3. Slide Image Bridge (:8088)
#   4. FastAPI Backend (:8000, strictly with --reload-dir backend)
#   5. Vite Frontend (:5173)
#
# Usage:
#   ./scripts/start_omnix.sh {start|stop|status|restart}

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
LOG_DIR="${OMNIX_LOG_DIR:-$ROOT_DIR/output/logs}"
mkdir -p "$LOG_DIR"

# Load .env overrides if present
if [[ -f "$ROOT_DIR/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "$ROOT_DIR/.env" || true
  set +a
fi

BACKEND_PORT="${OMNIX_BACKEND_PORT:-8000}"
FRONTEND_PORT="${OMNIX_FRONTEND_PORT:-5173}"
IMAGE_BRIDGE_PORT="${OMNIX_IMAGE_BRIDGE_PORT:-8088}"
PRESENTON_PORT="${OMNIX_PRESENTON_PORT:-5001}"
PRESENTON_CONTAINER="${PRESENTON_CONTAINER:-presenton}"
TELEMETRY_URL="${GPU_TELEMETRY_URL:-http://127.0.0.1:9008}"

if [[ -n "${OMNIX_PYTHON_BIN:-}" ]]; then
  PYTHON_BIN="$OMNIX_PYTHON_BIN"
elif [[ -x "$ROOT_DIR/.venv/bin/python3" ]]; then
  PYTHON_BIN="$ROOT_DIR/.venv/bin/python3"
else
  PYTHON_BIN="$(command -v python3)"
fi

port_listening() {
  lsof -iTCP:"$1" -sTCP:LISTEN -t >/dev/null 2>&1
}

wait_http() {
  local name="$1"
  local url="$2"
  local retries="${3:-20}"
  for ((i = 1; i <= retries; i++)); do
    if curl -sf --max-time 2 "$url" >/dev/null 2>&1; then
      echo "  ✅ $name ready ($url)"
      return 0
    fi
    sleep 1
  done
  echo "  ⚠️  $name did not respond at $url within ${retries}s"
  return 1
}

start_tunnel() {
  echo "1. Checking A40 GPU SSH tunnel..."
  if curl -sf --max-time 2 "$TELEMETRY_URL/health" >/dev/null 2>&1; then
    echo "  ✅ SSH tunnel already online ($TELEMETRY_URL)"
  else
    "$SCRIPT_DIR/gpu_tunnel.sh" start
  fi
}

start_presenton() {
  echo "2. Starting Presenton Slide Studio (:$PRESENTON_PORT)..."
  if port_listening "$PRESENTON_PORT"; then
    echo "  ✅ Presenton already listening on :$PRESENTON_PORT"
    return 0
  fi
  if command -v docker >/dev/null 2>&1 && docker ps -a --format '{{.Names}}' | grep -qx "$PRESENTON_CONTAINER"; then
    docker start "$PRESENTON_CONTAINER" >/dev/null
    wait_http "Presenton" "http://127.0.0.1:${PRESENTON_PORT}" 25 || true
  else
    echo "  ⚠️  Docker container '$PRESENTON_CONTAINER' not found; skipping."
  fi
}

start_image_bridge() {
  echo "3. Starting Slide Image Bridge (:$IMAGE_BRIDGE_PORT)..."
  if port_listening "$IMAGE_BRIDGE_PORT"; then
    echo "  ✅ Image Bridge already listening on :$IMAGE_BRIDGE_PORT"
    return 0
  fi
  cd "$ROOT_DIR"
  PYTHONPATH="$ROOT_DIR" nohup "$PYTHON_BIN" -m uvicorn scripts.pollinations_image_bridge:app \
    --host 0.0.0.0 --port "$IMAGE_BRIDGE_PORT" \
    > "$LOG_DIR/image_bridge.log" 2>&1 < /dev/null &
  echo $! > "$LOG_DIR/image_bridge.pid"
  wait_http "Image Bridge" "http://127.0.0.1:${IMAGE_BRIDGE_PORT}/docs" 15 || true
}

start_backend() {
  echo "4. Starting FastAPI Backend (:$BACKEND_PORT)..."
  if port_listening "$BACKEND_PORT"; then
    echo "  ✅ FastAPI Backend already listening on :$BACKEND_PORT"
    return 0
  fi
  cd "$ROOT_DIR"
  # IMPORTANT: --reload-dir backend prevents uvicorn from watching node_modules/.venv
  PYTHONPATH="$ROOT_DIR" nohup "$PYTHON_BIN" -m uvicorn backend.main:app \
    --reload --reload-dir backend --port "$BACKEND_PORT" \
    > "$LOG_DIR/backend.log" 2>&1 < /dev/null &
  echo $! > "$LOG_DIR/backend.pid"
  wait_http "FastAPI Backend" "http://127.0.0.1:${BACKEND_PORT}/api/doctor" 20 || true
}

start_frontend() {
  echo "5. Starting Vite Frontend (:$FRONTEND_PORT)..."
  if port_listening "$FRONTEND_PORT"; then
    echo "  ✅ Vite Frontend already listening on :$FRONTEND_PORT"
    return 0
  fi
  cd "$ROOT_DIR/frontend"
  nohup npm run dev -- --port "$FRONTEND_PORT" \
    > "$LOG_DIR/frontend.log" 2>&1 < /dev/null &
  echo $! > "$LOG_DIR/frontend.pid"
  wait_http "Vite Frontend" "http://127.0.0.1:${FRONTEND_PORT}" 20 || true
}

stop_pid_or_port() {
  local name="$1"
  local pid_file="$2"
  local port="$3"
  if [[ -f "$pid_file" ]]; then
    local pid
    pid="$(cat "$pid_file" 2>/dev/null || true)"
    if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then
      kill "$pid" 2>/dev/null || true
      echo "  🛑 Stopped $name (pid $pid)"
    fi
    rm -f "$pid_file"
  fi
  if port_listening "$port"; then
    local lpids
    lpids="$(lsof -iTCP:"$port" -sTCP:LISTEN -t 2>/dev/null || true)"
    if [[ -n "$lpids" ]]; then
      echo "$lpids" | xargs kill 2>/dev/null || true
      echo "  🛑 Stopped $name on :$port"
    fi
  fi
}

show_status() {
  echo "=== OMNIX Local Stack Status ==="
  if curl -sf --max-time 2 "$TELEMETRY_URL/health" >/dev/null 2>&1; then
    echo "  ✅ A40 Tunnel & Telemetry ($TELEMETRY_URL)"
  else
    echo "  ❌ A40 Tunnel & Telemetry ($TELEMETRY_URL)"
  fi
  for pair in \
    "Presenton Docker:http://127.0.0.1:${PRESENTON_PORT}" \
    "Slide Image Bridge:http://127.0.0.1:${IMAGE_BRIDGE_PORT}/docs" \
    "FastAPI Backend:http://127.0.0.1:${BACKEND_PORT}/api/doctor" \
    "Vite Frontend:http://127.0.0.1:${FRONTEND_PORT}"
  do
    local label="${pair%%:http*}"
    local url="http${pair#*:http}"
    if curl -sf --max-time 2 "$url" >/dev/null 2>&1; then
      echo "  ✅ $label ($url)"
    else
      echo "  ❌ $label ($url)"
    fi
  done
}

cmd="${1:-start}"
case "$cmd" in
  start)
    start_tunnel
    start_presenton
    start_image_bridge
    start_backend
    start_frontend
    echo ""
    show_status
    ;;
  stop)
    echo "Stopping OMNIX local services..."
    stop_pid_or_port "Vite Frontend" "$LOG_DIR/frontend.pid" "$FRONTEND_PORT"
    stop_pid_or_port "FastAPI Backend" "$LOG_DIR/backend.pid" "$BACKEND_PORT"
    stop_pid_or_port "Image Bridge" "$LOG_DIR/image_bridge.pid" "$IMAGE_BRIDGE_PORT"
    if command -v docker >/dev/null 2>&1 && docker ps --format '{{.Names}}' | grep -qx "$PRESENTON_CONTAINER"; then
      docker stop "$PRESENTON_CONTAINER" >/dev/null
      echo "  🛑 Stopped Presenton Docker ($PRESENTON_CONTAINER)"
    fi
    "$SCRIPT_DIR/gpu_tunnel.sh" stop || true
    ;;
  status)
    show_status
    ;;
  restart)
    "$0" stop
    "$0" start
    ;;
  *)
    echo "Usage: $0 {start|stop|status|restart}"
    exit 2
    ;;
esac
