#!/usr/bin/env bash
# Runs the proofs on a real PostgreSQL, NATS and Temporal, in parts. Each part has a stack of its own, so CI gives each
# a machine of its own. Without a name, all parts run one after the other. --files prints which file belongs to which part.
set -euo pipefail
parts=(storage features approvals items sessions races setup projects)
part="${1-}"

# A new *.postgres.ts file joins the features by itself. The parts name all others.
# One race test locks whole tables and takes who waits behind them for its own call, so no other file may run beside it.
races=(packages/features/session/tests/races.postgres.ts)
# Both open projects of their own, so they run side by side.
sessions=(
  packages/features/session/tests/control.live.ts
  apps/api/tests/started-service.live.ts
)
setup=(
  packages/platform-db/tests/inventory.postgres.ts
  apps/api/tests/projects.postgres.ts
  # Uses the ticket left by project setup and changes the schema, so it must run last here.
  packages/platform-db/tests/open-tickets.postgres.ts
)
# The longest file. An installation belongs to one login, so its halves can't share a database: the tests with these
# names run in setup, and all others in projects.
projects=apps/api/tests/projects.postgres.ts
half='^(setup|settings|start|find) '
# The projects part runs in two halves at once: names that match here, and all others. The letters only make both take
# equally long. Both tests of an archive ("a stop...", "permanent...") stay in one half: they check the same three ports.
first='^(a (ch|r|s|w)|permanent )'
isolation=(
  packages/platform-db/tests/postgres.ts
  packages/platform/bus/tests/nats.ts
  scripts/runner-telemetry.live.ts
)
temporal=(
  apps/worker/tests/item-start.live.ts
  packages/platform/temporal/tests/temporal.live.ts
  packages/platform/temporal/tests/takeover.live.ts
)
ship=(apps/worker/tests/ship-storage/postgres.ts)
# These two take longer than all other features together. Each is divided by name into two halves that run side by side:
# what one half picks, the other leaves out, so a new test joins one of them by itself. Their tests share nothing.
approvals=(apps/api/tests/approvals.postgres.ts)
items=(apps/api/tests/items.postgres.ts)
features=()
while IFS= read -r file; do
  if [[ " ${races[*]} ${setup[*]} ${approvals[*]} ${items[*]} " != *" $file "* ]]; then features+=("$file"); fi
done < <(find apps packages -name node_modules -prune -o -name fixtures -prune -o -name '*.postgres.ts' -print | LC_ALL=C sort)

case "$part" in
  storage | features | approvals | items | sessions | races | setup | projects) ;;
  '')
    status=0
    for part in "${parts[@]}"; do bash "$0" "$part" || status=$?; done
    exit "$status"
    ;;
  --files)
    printf 'storage %s\n' "${isolation[@]}" "${temporal[@]}" "${ship[@]}"
    printf 'features %s\n' "${features[@]}"
    printf 'approvals %s\n' "${approvals[@]}"
    printf 'items %s\n' "${items[@]}"
    printf 'sessions %s\n' "${sessions[@]}"
    printf 'races %s\n' "${races[@]}"
    printf 'setup %s\n' "${setup[@]}"
    printf 'projects %s\n' "$projects"
    exit
    ;;
  *)
    echo "Unknown part $part. The parts are: ${parts[*]}." >&2
    exit 2
    ;;
esac

# A private Compose project ensures the drift probes never touch a developer's stack.
export NATS_PORT=0 POSTGRES_PORT=0 TEMPORAL_PORT=0 POSTGRES_USER=factory POSTGRES_DB=factory PGHOST=127.0.0.1 PGDATABASE=factory
export OTLP_GRPC_PORT=0 OTLP_HTTP_PORT=0 JAEGER_UI_PORT=0
export POSTGRES_PASSWORD FACTORY_PASSWORD TEMPORAL_DB_PASSWORD
POSTGRES_PASSWORD="$(openssl rand -hex 24)"
FACTORY_PASSWORD="$POSTGRES_PASSWORD"
TEMPORAL_DB_PASSWORD="$(openssl rand -hex 24)"
project="migration-$(openssl rand -hex 8)"
compose=(docker compose --env-file /dev/null -p "$project" -f deploy/local/compose.yaml)
compose+=(-f packages/platform-db/tests/one-network.yaml)
umask 077
export FACTORY_SECRETS_ROOT
scratch="$(mktemp -d)"
scratch="$(cd "$scratch" && pwd -P)"
FACTORY_SECRETS_ROOT="$scratch/secrets"
cleanup() {
  local status=$?
  trap '' INT TERM
  # Wait for Compose, which may still start Temporal, before taking its services down.
  wait
  for log in "$scratch"/*.log; do
    if [[ -f $log && ( $log != "$scratch/temporal.log" || $status != 0 ) ]]; then cat "$log"; fi
  done
  rm -rf -- "$scratch"
  # A caller only learns that it may repeat its call. The server says which lock it waited for, or who blocked whom.
  if [[ $part == races ]]; then
    "${compose[@]}" logs --no-color --no-log-prefix postgres | grep -A 8 -E 'lock timeout|deadlock detected' || true
  fi
  "${compose[@]}" down --volumes --remove-orphans
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
# Readiness rejects access to a second database. The lost-lock test also stops sessions across the server.
if [[ $part == projects && ${2-} != other ]]; then
  bash "$0" projects other > "$scratch/other.log" 2>&1 & other=$!
fi
mkdir -p "$FACTORY_SECRETS_ROOT/postgres" "$scratch/tmp"
for role in factory_migrator factory_app factory_proxy factory_ingress factory_supervisor factory_remediation_svc; do
  password="$(openssl rand -hex 24)"
  printf '%s' "$password" > "$FACTORY_SECRETS_ROOT/postgres/$role"
  name="$(printf '%s' "$role" | tr '[:lower:]' '[:upper:]')_PASSWORD"
  export "$name=$password"
done
services=(postgres)
if [[ $part == storage ]]; then services+=(nats jaeger trace-gate); fi
"${compose[@]}" up -d --quiet-pull --wait --wait-timeout 120 "${services[@]}"
# This database is thrown away, so it needn't outlive a power cut. Each storage call takes a row lock, and so its commit
# waits for the disk. On a shared machine that can take seconds, longer than the proofs wait.
"${compose[@]}" exec -T postgres psql -qv ON_ERROR_STOP=1 -U factory -d factory \
  -c 'alter system set fsync = off' -c 'select pg_reload_conf()' > /dev/null
"${compose[@]}" run --rm --no-deps -T postgres-bootstrap
address="$("${compose[@]}" port postgres 5432)"
export PGPORT="${address##*:}" POSTGRES_PORT="${address##*:}"
# The API and setup proofs repeatedly start new Node processes with the same modules.
export NODE_COMPILE_CACHE="$scratch/compile"
# Keep running the other proofs after a test failure, but return the failure to CI.
status=0

if [[ $part == storage ]]; then
  # Start Temporal alongside the database proofs. The limits also bound how long the cleanup waits for it.
  {
    timeout 90 "${compose[@]}" run --rm --no-deps -T temporal-schema &&
      timeout 90 "${compose[@]}" up -d --no-deps --wait temporal
  } 2>&1 | tee "$scratch/temporal.log" |
    { grep --line-buffered -vxF 'Temporal schema is up to date.' || [[ $? == 1 ]]; } &
  starting=$!
  export NATS_PROVISIONING="$FACTORY_SECRETS_ROOT/nats" NATS_ANONYMOUS_PORT
  mkdir "$NATS_PROVISIONING"
  "${compose[@]}" run --rm --no-deps -T --entrypoint tar nats-bootstrap -C /provisioning -cf - operator-signing.nk sys.creds |
    tar -xpf - --no-same-owner -C "$NATS_PROVISIONING"
  # A broker without the operator accepts any login. Clients must not trust it.
  anonymous="$("${compose[@]}" run -d --no-deps --publish 127.0.0.1::4222 --entrypoint nats-server nats --port 4222)"
  address="$(docker port "$anonymous" 4222/tcp)"
  NATS_ANONYMOUS_PORT="${address##*:}"
  address="$("${compose[@]}" port nats 4222)"
  export NATS_PORT="${address##*:}"
  address="$("${compose[@]}" port jaeger 4318)"
  OTLP_HTTP_PORT="${address##*:}"
  address="$("${compose[@]}" port jaeger 16686)"
  JAEGER_UI_PORT="${address##*:}"
  # Runs tests with a reporter of its own. The full run of CI adds another one to it, in NODE_OPTIONS.
  with_reporter() {
    local own="--test-reporter=$1"
    shift
    if [[ ${NODE_OPTIONS-} == *"--test-reporter=spec "*/test-results.ts* ]]; then
      NODE_OPTIONS="${NODE_OPTIONS/--test-reporter=spec/$own}" node --test "$@"
    else
      node --test "$own" "$@"
    fi
  }
  # These proofs need an empty database and leave it migrated for the others.
  with_reporter ./scripts/isolation-reporter.ts "${isolation[@]}"
  # Temporal takes the starts from the relay and runs the worker proofs.
  wait "$starting"
  TEMPORAL_ADDRESS="$("${compose[@]}" port temporal 7233)" node --test "${temporal[@]}" || status=$?
  # The migrated database then serves the broker and the gate. Their proof needs features, which this package may not import.
  "${compose[@]}" exec -T postgres psql -qv ON_ERROR_STOP=1 -U factory -d factory < apps/worker/tests/ship-storage/seed.sql
  with_reporter tap "${ship[@]}" || status=$?
  exit "$status"
fi

export TMPDIR="$scratch/tmp"
node apps/migrate/src/main.ts
# Runs the tests that match the pattern beside the others. Both must pass.
halves() {
  local pattern="$1" other
  shift
  node --test --test-skip-pattern="$pattern" "$@" > "$scratch/other.log" 2>&1 & other=$!
  node --test --test-name-pattern="$pattern" "$@" || status=$?
  wait "$other" || status=$?
}
case "$part" in
  approvals) halves '^(the|status) ' "${approvals[@]}" ;;
  items) halves '^(a|an) ' "${items[@]}" ;;
  features) node --test "${features[@]}" || status=$? ;;
  sessions) node --test "${sessions[@]}" || status=$? ;;
  races) node --test "${races[@]}" || status=$? ;;
  setup)
    for file in "${setup[@]}"; do
      only=()
      if [[ $file == "$projects" ]]; then only=(--test-name-pattern="$half"); fi
      node --test ${only[@]+"${only[@]}"} "$file" || status=$?
    done
    ;;
  projects)
    if [[ ${2-} == other ]]; then
      node --test --test-skip-pattern="$half|$first" "$projects" || status=$?
    else
      node --test --test-skip-pattern="$half" --test-name-pattern="$first" "$projects" || status=$?
      wait "$other" || status=$?
    fi
    ;;
esac
exit "$status"
