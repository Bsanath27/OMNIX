#!/usr/bin/env bash
# Interactive SSH tunnel manager for OMNIX -> Remote A40 GPU server.
# Uses OpenSSH ControlMaster so you only enter your SSH password once.
#
# Usage:
#   ./scripts/gpu_tunnel.sh start   # Prompts for SSH password and opens tunnels (9006, 9008)
#   ./scripts/gpu_tunnel.sh status  # Shows tunnel status & probes remote GPU telemetry
#   ./scripts/gpu_tunnel.sh stop    # Cleanly closes the multiplexed SSH tunnel

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

# Load GPU_SSH_HOST from .env if present
if [[ -f "$ROOT_DIR/.env" ]]; then
  ENV_HOST="$(grep -E '^GPU_SSH_HOST=' "$ROOT_DIR/.env" | tail -n1 | cut -d'=' -f2- | tr -d '"' | tr -d "'" || true)"
fi
SSH_HOST="${GPU_SSH_HOST:-${ENV_HOST:-user@10.24.6.153}}"
CONTROL_SOCK="/tmp/omnix_gpu_ssh_${SSH_HOST//[^a-zA-Z0-9]/_}.sock"

# Ports forwarded: 9005 = FLUX.1-schnell, 9006 = TRELLIS 3D, 9007 = Qwen2.5-14B-AWQ (0.0.0.0 so Presenton Docker reaches host.docker.internal:9007), 9008 = A40 GPU Telemetry
FORWARDS=(
  "-L" "127.0.0.1:9005:127.0.0.1:9005"
  "-L" "127.0.0.1:9006:127.0.0.1:9006"
  "-L" "0.0.0.0:9007:127.0.0.1:9007"
  "-L" "127.0.0.1:9008:127.0.0.1:9008"
  "-L" "127.0.0.1:9009:127.0.0.1:9009"
)

cmd="${1:-status}"

case "$cmd" in
  start)
    if ssh -S "$CONTROL_SOCK" -O check "$SSH_HOST" 2>/dev/null; then
      echo "✅ OMNIX GPU SSH tunnel to $SSH_HOST is already active."
      exit 0
    fi
    echo "🔐 Opening multiplexed SSH tunnel to $SSH_HOST (ports 9006 TRELLIS, 9008 Telemetry)..."
    echo "   Enter your SSH password when prompted:"
    ssh -fN \
      -M -S "$CONTROL_SOCK" \
      -o ControlPersist=yes \
      -o ServerAliveInterval=30 \
      -o ServerAliveCountMax=3 \
      -o ExitOnForwardFailure=yes \
      "${FORWARDS[@]}" \
      "$SSH_HOST"
    echo "✅ Tunnel established! Local endpoints ready:"
    echo "   • GPU Telemetry: http://127.0.0.1:9008/telemetry"
    echo "   • TRELLIS 3D:    http://127.0.0.1:9006/health"
    ;;
  status)
    if ssh -S "$CONTROL_SOCK" -O check "$SSH_HOST" 2>/dev/null; then
      echo "✅ SSH Tunnel to $SSH_HOST: ONLINE"
      echo "--- Telemetry (:9008) ---"
      curl -sf --max-time 3 http://127.0.0.1:9008/telemetry || echo "⚠️  Telemetry daemon not responding on remote :9008"
      echo ""
      echo "--- TRELLIS (:9006) ---"
      curl -sf --max-time 3 http://127.0.0.1:9006/health || echo "⚠️  TRELLIS worker not responding on remote :9006"
      echo ""
    else
      echo "❌ SSH Tunnel to $SSH_HOST: OFFLINE (run: ./scripts/gpu_tunnel.sh start)"
      exit 1
    fi
    ;;
  stop)
    if ssh -S "$CONTROL_SOCK" -O check "$SSH_HOST" 2>/dev/null; then
      ssh -S "$CONTROL_SOCK" -O exit "$SSH_HOST"
      echo "🛑 SSH tunnel to $SSH_HOST closed."
    else
      echo "ℹ️  No active SSH tunnel found."
    fi
    ;;
  *)
    echo "Usage: $0 {start|status|stop}"
    exit 2
    ;;
esac
