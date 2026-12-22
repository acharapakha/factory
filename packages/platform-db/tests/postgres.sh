#!/usr/bin/env bash
# A private Compose project ensures the drift probes never touch a developer's stack.
set -euo pipefail
export POSTGRES_PORT=0 POSTGRES_USER=factory POSTGRES_DB=factory PGHOST=127.0.0.1 PGDATABASE=factory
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
  rm -rf -- "$FACTORY_SECRETS_ROOT"
  "${compose[@]}" down --volumes
}
trap cleanup EXIT
mkdir "$FACTORY_SECRETS_ROOT/postgres"
for role in factory_migrator factory_app factory_proxy factory_ingress factory_supervisor factory_remediation_svc; do
  password="$(openssl rand -hex 24)"
  printf '%s' "$password" > "$FACTORY_SECRETS_ROOT/postgres/$role"
  name="$(printf '%s' "$role" | tr '[:lower:]' '[:upper:]')_PASSWORD"
  export "$name=$password"
done
"${compose[@]}" up -d --wait --wait-timeout 120 postgres
"${compose[@]}" run --rm --no-deps -T postgres-bootstrap
address="$("${compose[@]}" port postgres 5432)"
export PGPORT="${address##*:}" POSTGRES_PORT="${address##*:}"
node --test --test-reporter=./scripts/isolation-reporter.ts packages/platform-db/tests/postgres.ts
