#!/usr/bin/env bash
# A private Compose project ensures the drift probes never touch a developer's stack.
set -euo pipefail
export NATS_PORT=0 POSTGRES_PORT=0 TEMPORAL_PORT=0 POSTGRES_USER=factory POSTGRES_DB=factory PGHOST=127.0.0.1 PGDATABASE=factory
export OTLP_GRPC_PORT=0 OTLP_HTTP_PORT=0 JAEGER_UI_PORT=0
export POSTGRES_PASSWORD FACTORY_PASSWORD TEMPORAL_DB_PASSWORD
POSTGRES_PASSWORD="$(openssl rand -hex 24)"
FACTORY_PASSWORD="$POSTGRES_PASSWORD"
TEMPORAL_DB_PASSWORD="$(openssl rand -hex 24)"
project="migration-$(openssl rand -hex 8)"
compose=(docker compose --env-file /dev/null -p "$project" -f deploy/local/compose.yaml -f packages/platform-db/tests/setup.compose.yaml)
umask 077
export FACTORY_SECRETS_ROOT
scratch="$(mktemp -d)"
scratch="$(cd "$scratch" && pwd -P)"
FACTORY_SECRETS_ROOT="$scratch/secrets"
setup=
cleanup() {
  trap '' INT TERM
  # Include the services started by the background tests. Wait for Compose before taking it down.
  if [[ -n $setup ]]; then
    kill -TERM -- "-$setup" 2>/dev/null || true
    wait "$setup" 2>/dev/null || true
    # A service may still be closing after its test process has exited.
    for _ in {1..50}; do
      kill -0 -- "-$setup" 2>/dev/null || break
      sleep 0.1
    done
    kill -KILL -- "-$setup" 2>/dev/null || true
  fi
  wait
  for log in "$scratch"/*.log; do
    if [[ -f $log ]]; then cat "$log"; fi
  done
  rm -rf -- "$scratch"
  "${compose[@]}" down --volumes --remove-orphans
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
mkdir -p "$FACTORY_SECRETS_ROOT/postgres" "$scratch/tmp"
for role in factory_migrator factory_app factory_proxy factory_ingress factory_supervisor factory_remediation_svc; do
  password="$(openssl rand -hex 24)"
  printf '%s' "$password" > "$FACTORY_SECRETS_ROOT/postgres/$role"
  name="$(printf '%s' "$role" | tr '[:lower:]' '[:upper:]')_PASSWORD"
  export "$name=$password"
done
"${compose[@]}" up -d --wait --wait-timeout 120 postgres setup-db nats jaeger trace-gate
"${compose[@]}" run --rm --no-deps -T -e PGHOST=setup-db postgres-bootstrap
"${compose[@]}" run --rm --no-deps -T postgres-bootstrap
# Start Temporal alongside the database proofs. The limits also bound how long the cleanup waits for it.
{
  timeout 90 "${compose[@]}" run --rm --no-deps -T temporal-schema &&
    timeout 90 "${compose[@]}" up -d --no-deps --wait temporal
} > "$scratch/temporal.log" 2>&1 &
temporal=$!
setup_address="$("${compose[@]}" port setup-db 5432)"
address="$("${compose[@]}" port postgres 5432)"
export PGPORT="${address##*:}" POSTGRES_PORT="${address##*:}"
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
# The API and setup proofs repeatedly start new Node processes with the same modules.
export NODE_COMPILE_CACHE="$scratch/compile"

# Setup needs a clean schema and its own owner. Its separate server also keeps the role
# changes and connection failures in the isolation proofs away from the started services.
# Give it a process group so cleanup can stop those services too.
set -m
(
  set +m
  export PGPORT="${setup_address##*:}" POSTGRES_PORT="${setup_address##*:}" TMPDIR="$scratch/tmp"
  node apps/migrate/src/main.ts
  node --test packages/platform-db/tests/inventory.postgres.ts
  node --test apps/api/tests/projects.postgres.ts
  node --test apps/api/tests/started-service.live.ts
  # Uses the ticket left by project setup and changes the schema, so it must run last here.
  node --test packages/platform-db/tests/open-tickets.postgres.ts
) > "$scratch/setup.log" 2>&1 &
setup=$!
set +m

node --test --test-reporter=./scripts/isolation-reporter.ts \
  packages/platform-db/tests/postgres.ts packages/platform/bus/tests/nats.ts scripts/runner-telemetry.live.ts
# Keep running the other proofs after a test failure, but return the failure to CI.
status=0
TMPDIR="$scratch/tmp" node --test packages/platform-db/tests/ticket-outline.postgres.ts packages/features/*/tests/*.postgres.ts apps/api/tests/{items,approvals}.postgres.ts || status=$?
# The session's control activities, on the database the proofs above migrated.
node --test packages/features/session/tests/control.live.ts || status=$?
# Temporal takes the starts from the relay and runs the worker proofs.
wait "$temporal"
cat "$scratch/temporal.log"
rm "$scratch/temporal.log"
TEMPORAL_ADDRESS="$("${compose[@]}" port temporal 7233)" node --test apps/worker/tests/item-start.live.ts packages/platform/temporal/tests/temporal.live.ts || status=$?
# The migrated database then serves the broker and the gate. Their proof needs features, which this package may not import.
"${compose[@]}" exec -T postgres psql -qv ON_ERROR_STOP=1 -U factory -d factory < apps/worker/tests/ship-storage/seed.sql
node --test --test-reporter=tap apps/worker/tests/ship-storage/postgres.ts || status=$?
wait "$setup" || status=$?
setup=
exit "$status"
