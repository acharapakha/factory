# shellcheck shell=bash
# Shared by the probes: one fixed project name and its own host ports.
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export PROBE_DIR="$here" COMPOSE_PROJECT_NAME=probe-local-stack COMPOSE_PROGRESS=quiet
export POSTGRES_PORT=15432 TEMPORAL_PORT=17233 TEMPORAL_UI_PORT=18080 NATS_PORT=14222 \
  NATS_MONITOR_PORT=18222 OTLP_GRPC_PORT=14317 OTLP_HTTP_PORT=14318 JAEGER_UI_PORT=16687
if docker compose version >/dev/null 2>&1; then dc=(docker compose); else dc=(docker-compose); fi
dc+=(-f "$here/../../deploy/local/compose.yaml" -f "$here/overlay.yaml")
say() { printf '%-58s %s\n' "$1" "$2"; }
# Result of a command as a word, never its output.
yn() { if "$@" >/dev/null 2>&1; then echo yes; else echo no; fi; }
