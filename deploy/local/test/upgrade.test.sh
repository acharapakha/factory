#!/usr/bin/env bash
# Upgrade test: a volume from the superuser-only stack, holding workflow data, must survive
# the move to per-service roles, and the next Temporal schema migration must succeed as
# the `temporal` role. Uses its own project and free ports, and removes both at the end.
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
export COMPOSE_PROJECT_NAME="${COMPOSE_PROJECT_NAME:-factory-local}-upgrade-test"
# Port 0: Docker picks a free one, so this runs next to a live stack.
export POSTGRES_PORT=0 TEMPORAL_PORT=0 TEMPORAL_UI_PORT=0 NATS_PORT=0 NATS_MONITOR_PORT=0
export OTLP_GRPC_PORT=0 OTLP_HTTP_PORT=0 JAEGER_UI_PORT=0
new=(docker compose -f "$here/compose.yaml")
old=("${new[@]}" -f "$here/test/superuser-stack.yaml")
services=(postgres temporal temporal-ui nats jaeger trace-gate)

fail() {
  printf 'FAIL  upgrade: %s\n' "$1" >&2
  "${new[@]}" logs --no-color --tail 40 postgres-bootstrap temporal-schema temporal >&2 || true
  exit 1
}
cleanup() { "${new[@]}" down --volumes --remove-orphans >/dev/null 2>&1; }
trap cleanup EXIT

# Temporal CLI against the running server, in a throwaway container.
cli() { "${new[@]}" run --rm --no-deps -T --entrypoint temporal temporal-namespace "$@"; }
# Temporal reports healthy once its frontend answers; its history service may need a few
# seconds more. Repeats a command until it succeeds, for up to 30 tries.
retry() {
  for _ in $(seq 1 30); do
    if "$@" >/dev/null 2>&1; then return 0; fi
    sleep 1
  done
  fail "Temporal did not become ready for: $*"
}
# Query as the superuser: sql <database> <query>.
sql() {
  # shellcheck disable=SC2016 # expands inside the container, on purpose
  "${new[@]}" exec -T -e DB="$1" -e SQL="$2" postgres sh -c 'psql -X -U "$POSTGRES_USER" -d "$DB" -tAc "$SQL"'
}
visibility_version() { sql temporal_visibility 'select curr_version from schema_version'; }
visibility_owner() { sql temporal_visibility "select tableowner = '$1' from pg_tables where tablename = 'executions_visibility'"; }

cleanup || true
"${old[@]}" up -d --wait --wait-timeout 300 postgres temporal || fail "the superuser stack did not start"
"${old[@]}" run --rm --no-deps -T temporal-namespace >/dev/null || fail "fixture: could not register the namespace"
superuser="$(sql postgres 'select current_user' 2>/dev/null)" || fail "could not query the superuser stack"
[[ "$(visibility_owner "$superuser")" == t ]] || fail "fixture: Temporal's tables are not the superuser's"
before="$(visibility_version)"

# One open and one closed workflow. No worker runs: the history and visibility rows are the data.
retry cli workflow start --workflow-id seed-open --type Seed --task-queue seed --input '"kept"'
cli workflow start --workflow-id seed-closed --type Seed --task-queue seed >/dev/null
cli workflow terminate --workflow-id seed-closed --reason seeded >/dev/null
history() { cli workflow show --workflow-id "$1" --output json; }
open_before="$(history seed-open)"
closed_before="$(history seed-closed)"
[[ "$open_before" == *WORKFLOW_EXECUTION_STARTED* && "$closed_before" == *WORKFLOW_EXECUTION_TERMINATED* ]] ||
  fail "fixture: the seeded workflows have no history"

# Another retention, which the upgrade must repair; check.sh requires 7 days.
retry cli operator namespace update -n factory --retention 24h

# Upgrade in place, then prove every service and every role.
"${new[@]}" up -d --wait --wait-timeout 300 "${services[@]}" || fail "the upgraded stack did not start"
"$here/check.sh" || fail "check.sh failed on the upgraded volume"

after="$(visibility_version)"
[[ "$before" != "$after" ]] || fail "no schema migration ran (still $after); move the fixture to an older Temporal"
retry history seed-open
retry history seed-closed
[[ "$(history seed-open)" == "$open_before" && "$(history seed-closed)" == "$closed_before" ]] ||
  fail "workflow history changed in the upgrade"

# The old data is still writable, and visibility still indexes it.
cli workflow signal --workflow-id seed-open --name after-upgrade >/dev/null || fail "could not signal the seeded workflow"
[[ "$(history seed-open)" == *after-upgrade* ]] || fail "the signal was not recorded"
[[ "$(cli workflow count --query "WorkflowType = 'Seed'")" == *2* ]] || fail "visibility lost the seeded workflows"

# A statement that sets a password and fails (here: read-only) must not reach any log.
if out="$("${new[@]}" run --rm --no-deps -T -e PGOPTIONS='-c default_transaction_read_only=on' postgres-bootstrap 2>&1)"; then
  fail "the bootstrap passed in a read-only session"
fi
out+="$("${new[@]}" logs --no-color postgres)"
[[ "$out" == *"cannot execute ALTER ROLE in a read-only transaction"* ]] || fail "the read-only bootstrap failed for another reason: $out"
[[ "$out" != *"PASSWORD '"* ]] || fail "a failed statement wrote a role password to the log"

# Remove the containers, keep the volume. A failing bootstrap stops the bring-up before Temporal.
"${new[@]}" down || fail "could not stop the upgraded stack"
if POSTGRES_PASSWORD=wrong "${new[@]}" up -d --wait --wait-timeout 300 "${services[@]}"; then
  fail "the bring-up passed although the bootstrap cannot log in"
fi
state() { "${new[@]}" ps -a --format '{{.State}} {{.ExitCode}}' "$1"; }
[[ "$(state postgres-bootstrap)" == "exited "[1-9]* ]] || fail "the bring-up failed, but not in the bootstrap: $(state postgres-bootstrap)"
[[ "$(state temporal)" == "created 0" ]] || fail "Temporal started after a failed bootstrap: $(state temporal)"

# With the right password the bootstrap runs again on the converted volume, and all still passes.
"${new[@]}" up -d --wait --wait-timeout 300 "${services[@]}" || fail "the second bootstrap run failed"
"$here/check.sh" >/dev/null || fail "check.sh failed after the second bootstrap run"
retry history seed-closed
[[ "$(history seed-closed)" == "$closed_before" ]] || fail "workflow history changed in the second bootstrap run"
echo "ok    upgrade: superuser volume moved to roles, visibility schema $before -> $after as temporal, workflows intact"
