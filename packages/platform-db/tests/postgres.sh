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
compose=(docker compose --env-file /dev/null -p "$project" -f deploy/local/compose.yaml)
umask 077
export FACTORY_SECRETS_ROOT
FACTORY_SECRETS_ROOT="$(mktemp -d)"
FACTORY_SECRETS_ROOT="$(cd "$FACTORY_SECRETS_ROOT" && pwd -P)"
cleanup() {
  # What is still starting could not be taken down.
  wait
  rm -rf -- "$FACTORY_SECRETS_ROOT"
  "${compose[@]}" down --volumes --remove-orphans
}
trap cleanup EXIT
mkdir "$FACTORY_SECRETS_ROOT/postgres"
for role in factory_migrator factory_app factory_proxy factory_ingress factory_supervisor factory_remediation_svc; do
  password="$(openssl rand -hex 24)"
  printf '%s' "$password" > "$FACTORY_SECRETS_ROOT/postgres/$role"
  name="$(printf '%s' "$role" | tr '[:lower:]' '[:upper:]')_PASSWORD"
  export "$name=$password"
done
"${compose[@]}" up -d --wait --wait-timeout 120 postgres nats jaeger trace-gate
"${compose[@]}" run --rm --no-deps -T postgres-bootstrap
# Start Temporal alongside the database proofs. The limits also bound how long the cleanup waits for it.
{
  timeout 90 "${compose[@]}" run --rm --no-deps -T temporal-schema &&
    timeout 90 "${compose[@]}" up -d --no-deps --wait temporal
} &
temporal=$!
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
node --test --test-reporter=./scripts/isolation-reporter.ts \
  packages/platform-db/tests/postgres.ts packages/platform/bus/tests/nats.ts scripts/runner-telemetry.live.ts
# The proofs above install the schema. Each feature and the API then add projects of their own.
node --test packages/platform-db/tests/ticket-outline.postgres.ts packages/features/*/tests/*.postgres.ts apps/api/tests/{items,approvals}.postgres.ts
# The session's control activities, on the database the proofs above migrated.
node --test packages/features/session/tests/control.live.ts
# Temporal takes the starts from the relay and runs the worker proofs.
wait "$temporal"
TEMPORAL_ADDRESS="$("${compose[@]}" port temporal 7233)" node --test apps/worker/tests/item-start.live.ts packages/platform/temporal/tests/temporal.live.ts
# The migrated database then serves the broker and the gate. Their proof needs features, which this package may not import.
"${compose[@]}" exec -T postgres psql -qv ON_ERROR_STOP=1 -U factory -d factory < apps/worker/tests/ship-storage/seed.sql
node --test --test-reporter=tap apps/worker/tests/ship-storage/postgres.ts
# The setup command and the started service refuse the fixtures' schema, and setup a second owner. They get a fresh database.
"${compose[@]}" exec -T postgres dropdb -U "$POSTGRES_USER" --force "$POSTGRES_DB"
"${compose[@]}" exec -T postgres createdb -U "$POSTGRES_USER" "$POSTGRES_DB"
"${compose[@]}" run --rm --no-deps -T postgres-bootstrap
node apps/migrate/src/main.ts
node --test packages/platform-db/tests/inventory.postgres.ts
node --test apps/api/tests/projects.postgres.ts
node --test apps/api/tests/started-service.live.ts
# It needs the open ticket of the proofs above, and changes the schema at its end.
node --test packages/platform-db/tests/open-tickets.postgres.ts
