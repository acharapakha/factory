#!/usr/bin/env bash
# Smoke check for the local stack: proves each service does its job, not only that
# its container runs. Run it after `pnpm stack:up`; it exits non-zero on the first failure.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
compose=(docker compose -f "$here/compose.yaml")

pass() { printf 'ok    %s\n' "$1"; }
fail() {
  printf 'FAIL  %s\n' "$1" >&2
  exit 1
}

# True when the body fetched from URL $2 contains the text $1.
has() {
  local body
  body="$(curl -fsS "$2" 2>/dev/null)" || return 1
  [[ "$body" == *"$1"* ]]
}

# Host address of a published container port, e.g. 127.0.0.1:8080 (follows .env overrides).
addr() { "${compose[@]}" port "$1" "$2"; }

# 1. Containers: long-running services healthy, one-shot setup jobs exited 0.
for svc in postgres temporal temporal-ui nats jaeger; do
  state="$("${compose[@]}" ps -a --format '{{.Health}}' "$svc" 2>/dev/null || true)"
  [[ "$state" == healthy ]] || fail "$svc is not healthy (got '${state:-not running}'); run pnpm stack:up"
done
for job in temporal-schema temporal-namespace; do
  code="$("${compose[@]}" ps -a --format '{{.ExitCode}} {{.State}}' "$job" 2>/dev/null || true)"
  [[ "$code" == "0 exited" ]] || fail "$job did not finish cleanly (got '${code:-missing}'); see: docker compose -f $here/compose.yaml logs $job"
done
pass "containers healthy, setup jobs exited 0"

# 2. Postgres answers a query, and Temporal's databases live in it.
dbs="$("${compose[@]}" exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tA' <<'SQL'
select count(*) from pg_database where datname in ('temporal', 'temporal_visibility');
SQL
)"
[[ "$dbs" == 2 ]] || fail "postgres: expected Temporal's 2 databases, found $dbs"
pass "postgres: query ok, Temporal databases present"

# 3. Temporal server through the UI's API proxy: proves UI -> server -> Postgres.
ui="$(addr temporal-ui 8080)"
ns="$(grep -E '^TEMPORAL_NAMESPACE=' "$here/.env" 2>/dev/null | cut -d= -f2- || true)"
ns="${ns:-default}"
curl -fsS "http://$ui/healthz" >/dev/null || fail "temporal-ui: /healthz did not answer on $ui"
has NAMESPACE_STATE_REGISTERED "http://$ui/api/v1/namespaces/$ns" ||
  fail "temporal: namespace '$ns' is not registered"
pass "temporal: namespace '$ns' registered; UI at http://$ui"

# 4. NATS is up with JetStream enabled.
mon="$(addr nats 8222)"
curl -fsS "http://$mon/healthz?js-enabled-only=true" >/dev/null || fail "nats: JetStream health check failed on $mon"
has '"store_dir"' "http://$mon/jsz" || fail "nats: /jsz shows no JetStream config"
pass "nats: JetStream enabled; client port $(addr nats 4222)"

# 5. Tracing: send one span over OTLP/HTTP, then find it through Jaeger's query API.
otlp="$(addr jaeger 4318)"
jaeger="$(addr jaeger 16686)"
trace_id="$(openssl rand -hex 16)"
span_id="$(openssl rand -hex 8)"
now_ns="$(($(date +%s) * 1000000000))"
span="$(printf '{"resourceSpans":[{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"stack-check"}}]},"scopeSpans":[{"spans":[{"traceId":"%s","spanId":"%s","name":"smoke","kind":1,"startTimeUnixNano":"%s","endTimeUnixNano":"%s"}]}]}]}' \
  "$trace_id" "$span_id" "$now_ns" "$((now_ns + 1000000))")"
curl -fsS -X POST "http://$otlp/v1/traces" -H 'Content-Type: application/json' -d "$span" >/dev/null ||
  fail "jaeger: OTLP/HTTP export to $otlp was rejected"
for _ in $(seq 1 20); do
  if has "$trace_id" "http://$jaeger/api/traces/$trace_id"; then
    pass "jaeger: OTLP span stored and queryable; UI at http://$jaeger"
    echo "All local stack services are healthy."
    exit 0
  fi
  sleep 0.5
done
fail "jaeger: span $trace_id was not found through the query API"
