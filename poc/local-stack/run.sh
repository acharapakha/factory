#!/usr/bin/env bash
# Runs every probe on its own compose project and removes that project at the end.
set -euo pipefail
. "$(dirname "$0")/lib.sh"
cleanup() { "${dc[@]}" down --volumes --timeout 3 >/dev/null 2>&1 || true; }
trap cleanup EXIT
"${dc[@]}" up -d --wait postgres temporal temporal-ui nats jaeger || { "${dc[@]}" ps -a; "${dc[@]}" logs --tail 15 temporal nats jaeger; exit 1; }
"${dc[@]}" up -d provisioner api-shape runner-shape proxy-shape sandbox-shape sandbox-gwhost-shape internal-shape pub-internal pub-mixed alt-internal alt-isolated alt-client-same alt-client-other alt-client-egress
for p in ${PROBES:-net nats traces}; do echo; echo "######## $p"; bash "$here/probe-$p.sh"; done
