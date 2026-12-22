#!/usr/bin/env bash
# Whole-store trace purge for the local Jaeger stack.
# Jaeger 2.23.0 has no delete-by-trace-ID API, and TTL expiry only hides spans from queries
# while bytes may remain in Badger's active tmpfs table. Erasure stops admission, restarts
# Jaeger to wipe its ephemeral /tmp tmpfs, verifies the empty store, resets the admission
# budget, and restarts trace-gate.
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
compose=(docker compose -f "$here/compose.yaml")

fail() {
  printf 'FAIL  jaeger-purge: %s\n' "$1" >&2
  exit 1
}

# 1. Stop admission so no new spans arrive during erasure.
"${compose[@]}" stop trace-gate >/dev/null || fail "could not stop trace-gate"

# 2. Restart Jaeger to wipe its ephemeral /tmp Badger tmpfs, then wait until healthy.
"${compose[@]}" restart jaeger >/dev/null || fail "could not restart jaeger"
"${compose[@]}" up -d --wait --no-deps jaeger >/dev/null || fail "jaeger did not become healthy after restart"

# 3. Verify the store is fresh and no traces remain.
services="$("${compose[@]}" exec -T jaeger wget -q -O - http://127.0.0.1:16686/api/v3/services 2>/dev/null || true)"
[[ "$services" == '{"services":[]}' ]] || fail "jaeger store is not empty after restart (got: ${services:-empty})"

# 4. Reset the persisted admission budget and restart trace-gate.
"${compose[@]}" run --rm --no-deps -T --entrypoint /bin/sh trace-gate -c 'rm -f /state/budget.json' >/dev/null ||
  fail "could not reset trace-gate budget state"
"${compose[@]}" up -d --wait --no-deps trace-gate >/dev/null || fail "trace-gate did not become healthy after purge"

echo "ok    jaeger-purge: all local traces erased, tmpfs fresh, admission budget reset"
