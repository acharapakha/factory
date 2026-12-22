#!/usr/bin/env bash
# Exercise destructive recovery cases only in a fresh, disposable project.
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
cd "$here/../.."
COMPOSE_PROJECT_NAME="nats-test-$(openssl rand -hex 8)"
export COMPOSE_PROJECT_NAME NATS_PORT=0
compose=(docker compose -f "$here/compose.yaml")
runtime="$here/.runtime/$COMPOSE_PROJECT_NAME"

stack_mode=0
# CI runs the stack smoke check once and reuses its accounts for recovery.
if [[ ${1:-} == --stack ]]; then
  stack_mode=1
  export POSTGRES_PORT=0 TEMPORAL_PORT=0 TEMPORAL_UI_PORT=0
  export OTLP_GRPC_PORT=0 OTLP_HTTP_PORT=0 JAEGER_UI_PORT=0
  up=(pnpm stack:up)
  smoke=(pnpm stack:check)
  # A second checkout of the same stack, differing only in its project name.
  second="$COMPOSE_PROJECT_NAME-b"
  wipe=(pnpm stack:reset)
else
  up=("${compose[@]}" up -d --wait nats)
  smoke=(check push)
  wipe=("${compose[@]}" down --volumes --remove-orphans)
fi

cleanup() {
  local result=$?
  if (( result != 0 )); then "${compose[@]}" logs --no-color --tail 100 >&2 || true; fi
  if (( stack_mode == 0 )); then rm -rf "$runtime"; fi
  if [[ -n ${second:-} ]]; then COMPOSE_PROJECT_NAME="$second" pnpm stack:reset >/dev/null 2>&1 || true; fi
  "${wipe[@]}" >/dev/null 2>&1 || true
}
trap cleanup EXIT
fail() { echo "FAIL  nats: $1" >&2; exit 1; }
check() { "$here/nats/check.sh" "$@" "${compose[@]}"; }
bootstrap() { "${compose[@]}" run --rm --no-deps -T nats-bootstrap; }
change() { "${compose[@]}" run --rm --no-deps -T --entrypoint sh nats-bootstrap -ec "$1"; }
rejected() {
  local error
  if error="$("${@:2}" 2>&1)" || [[ "$error" != *"$1"* ]]; then fail "expected $1"; fi
}

# A pre-account JetStream volume has data but no JWT directory.
"${compose[@]}" run --rm --no-deps -T --entrypoint sh nats -ec 'mkdir -p /data/jetstream; touch /data/legacy'
"${up[@]}"
"${compose[@]}" exec -T nats test -f /data/legacy || fail "lost legacy data"
job="$("${compose[@]}" ps -aq nats-bootstrap)"
[[ "$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}} {{.RW}}{{end}}{{end}}' "$job")" == "${COMPOSE_PROJECT_NAME}_nats-data false" ]] ||
  fail "bootstrap needs read-only broker data"

# Monitoring reveals other accounts, even without a login.
broker="$("${compose[@]}" ps -q nats)"
started="$(docker inspect -f '{{.State.StartedAt}}' "$broker")"
[[ "$(docker inspect -f '{{if index .NetworkSettings.Ports "8222/tcp"}}yes{{else}}no{{end}}' "$broker")" == no ]] ||
  fail "published monitoring port"
"${smoke[@]}"
[[ "$(docker inspect -f '{{.State.StartedAt}}' "$broker")" == "$started" ]] || fail "broker restarted during push"

# Two checkouts run side by side: both pass the whole check at once, and wiping one
# leaves the other's containers, data and exported credentials alone.
if (( stack_mode == 1 )); then
  COMPOSE_PROJECT_NAME="$second" pnpm stack:up
  COMPOSE_PROJECT_NAME="$second" pnpm stack:check &
  other=$!
  "${smoke[@]}" || fail "the first stack failed its check next to a second one"
  wait "$other" || fail "the second stack failed its check"
  [[ -d "$runtime" && -d "$here/.runtime/$second" ]] || fail "the stacks do not have their own .runtime"
  running="$("${compose[@]}" ps -q | sort)"
  COMPOSE_PROJECT_NAME="$second" pnpm stack:reset
  [[ "$("${compose[@]}" ps -q | sort)" == "$running" && -d "$runtime" && ! -e "$here/.runtime/$second" ]] ||
    fail "resetting the second stack touched the first"
  echo "ok    stack: two checkouts pass side by side and reset alone"
fi

# No new claims or replacement keys should be needed after a recreate.
"${compose[@]}" up -d --wait --force-recreate nats
check reconnect
echo "ok    nats: both accounts survived recreate"

# Insecure paths must be rejected before credentials are written.
out="$runtime/nats/provisioning"
chmod 755 "$out"
rejected "unsafe" check push
chmod 700 "$out"
echo "ok    nats: refused unsafe export directory"

# Neither private material nor a different public operator belongs in the resolver.
change 'touch /resolver/leak.creds'
rejected "secret" check push
change 'rm /resolver/leak.creds; mv /resolver/operator.jwt /provisioning/saved; echo wrong > /resolver/operator.jwt'
rejected "inconsistent" bootstrap
echo "ok    nats: refused broker secrets and mismatched operator"

# A running broker can stay healthy even when its private store disappears.
change 'mv /provisioning/saved /resolver/operator.jwt; mv /provisioning/nsc /provisioning/lost'
[[ "$("${compose[@]}" ps --format '{{.Health}}' nats)" == healthy ]] || fail "expected healthy broker"
rejected "inconsistent" check push
rejected "inconsistent" bootstrap
change 'mv /provisioning/lost /provisioning/nsc'
echo "ok    nats: missing provisioning fails closed"

# Even an extra mount containing no secrets must fail the broker check.
"${compose[@]}" -f - up --no-deps -d --wait nats <<'YAML'
services:
  nats:
    volumes:
      - ./nats/nats.conf:/extra:ro
YAML
rejected "unexpected broker mounts" check push
echo "ok    nats: refused extra broker mount"

# Losing both operator volumes must not strand accounts in the broker's own store.
# The container's shell expands this, not the host's.
# shellcheck disable=SC2016
"${compose[@]}" exec -T nats sh -ec 'test -n "$(ls /data/jwt/*.jwt)"'
"${compose[@]}" rm -sf nats nats-bootstrap
docker volume rm "${COMPOSE_PROJECT_NAME}_nats-provisioning" "${COMPOSE_PROJECT_NAME}_nats-resolver"
if "${compose[@]}" up -d --wait nats; then fail "started with orphaned accounts"; fi
[[ "$("${compose[@]}" logs nats-bootstrap)" == *"inconsistent provisioning or resolver"* ]] ||
  fail "wrong startup failure"
change 'test ! -e /provisioning/nsc && test ! -e /resolver/operator.jwt' || fail "created a replacement operator"
echo "ok    nats: refused to replace lost operator"

if (( stack_mode == 1 )); then
  pnpm stack:logs --no-color --tail 5 postgres >/dev/null || fail "stack:logs failed"
  pnpm stack:down || fail "stack:down failed"
  [[ -z "$("${compose[@]}" ps -a -q)" ]] || fail "stack:down left containers running"
  [[ -d "$runtime" ]] || fail "stack:down removed .runtime directory"
  docker volume inspect "${COMPOSE_PROJECT_NAME}_postgres-data" >/dev/null 2>&1 ||
    fail "stack:down deleted postgres-data volume"
  sibling="$here/.runtime/sibling-${COMPOSE_PROJECT_NAME}"
  mkdir -p "$sibling"
  pnpm stack:reset || fail "stack:reset failed"
  [[ ! -e "$runtime" ]] || fail "stack:reset left project .runtime directory"
  [[ -d "$sibling" ]] || fail "stack:reset touched sibling .runtime directory"
  rmdir "$sibling"
  [[ -z "$(docker volume ls -q --filter "label=com.docker.compose.project=$COMPOSE_PROJECT_NAME")" ]] ||
    fail "stack:reset left project volumes"
  echo "ok    stack: logs, down (volumes preserved), and reset (project-only wipe) verified"
fi
