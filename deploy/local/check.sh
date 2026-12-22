#!/usr/bin/env bash
# Smoke check for the local stack: proves each service does its job, not only that
# its container runs. Run it after `pnpm stack:up`; it exits non-zero on the first failure,
# and every failure prints a FAIL line.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
if (( $# == 0 )); then
  exec "$here/stack.sh" check
fi

pass() { printf 'ok    %s\n' "$1"; }
fail() {
  printf 'FAIL  %s\n' "$1" >&2
  exit 1
}

for tool in docker curl openssl node; do
  command -v "$tool" >/dev/null 2>&1 || fail "missing required tool: $tool"
done

# Every HTTP call is bounded, so a hung service fails the check instead of stalling it.
http() { curl -fsS --connect-timeout 2 --max-time 5 "$@"; }

# True when the body fetched from URL $2 contains the text $1.
has() {
  local body
  body="$(http "$2" 2>/dev/null)" || return 1
  [[ "$body" == *"$1"* ]]
}

# Host address of a published container port, e.g. 127.0.0.1:8080 (follows overrides).
addr() {
  local a line
  if ! a="$(docker compose port "$1" "$2" 2>/dev/null)" || [[ -z "$a" ]]; then
    fail "port_bindings: $1 port $2 is not published"
  fi
  while IFS= read -r line; do
    [[ -n "$line" ]] || continue
    [[ "$line" =~ ^127\.0\.0\.1:[0-9]+$ ]] ||
      fail "port_bindings: $1:$2 must bind 127.0.0.1 only (got '$line')"
  done <<<"$a"
  printf '%s' "${a%%$'\n'*}"
}

# True when a TCP connection to host:port opens (the ports clients will use).
tcp() { (exec 3<>"/dev/tcp/${1%:*}/${1##*:}") 2>/dev/null; }

# 1. The rendered config keeps the isolation, hardening and limit rules. It holds
# passwords: it goes straight into the checker and nowhere else. Compose's own errors can
# quote a value, so they are dropped.
reason="$(docker compose config --format json 2>/dev/null | node "$here/check-compose.ts" 2>&1)" ||
  fail "compose_config: $reason"
pass "compose_config: pinned images, hardening, loopback publishes, networks and limits"

# 2. stack.sh passes every active service from the rendered project.
for required in postgres temporal temporal-ui nats jaeger trace-gate postgres-bootstrap temporal-schema temporal-namespace nats-bootstrap; do
  [[ " $* " == *" $required "* ]] || fail "containers: missing required service '$required'"
done
for svc in "$@"; do
  case "$svc" in
    postgres-bootstrap|temporal-schema|temporal-namespace|nats-bootstrap|migrate)
      code=$(docker compose ps -a --format '{{.ExitCode}} {{.State}}' "$svc")
      [[ "$code" == "0 exited" ]] || fail "containers: $svc did not finish cleanly (got '${code:-missing}'). See pnpm stack:logs $svc"
      ;;
    *)
      state=$(docker compose ps -a --format '{{.Health}}' "$svc")
      [[ "$state" == healthy ]] || fail "containers: $svc is not healthy (got '${state:-not running}'). Run pnpm stack:up"
      ;;
  esac
done
pass "containers healthy, setup jobs exited 0"

# 3. Live published ports: every published port must resolve to 127.0.0.1:<port> only.
pg="$(addr postgres 5432)"
grpc="$(addr temporal 7233)"
ui="$(addr temporal-ui 8080)"
client="$(addr nats 4222)"
otlp_grpc="$(addr jaeger 4317)"
otlp="$(addr jaeger 4318)"
jaeger="$(addr jaeger 16686)"

running_ids=$(docker compose ps -q)
[[ -n "$running_ids" ]] || fail "port_bindings: no running containers"
while IFS= read -r cid; do
  bindings=$(docker inspect -f '{{range .NetworkSettings.Ports}}{{range .}}{{println .HostIp .HostPort}}{{end}}{{end}}' "$cid") ||
    fail "port_bindings: could not inspect $cid"
  while read -r ip port; do
    [[ -n "$ip" ]] || continue
    [[ "$ip" == 127.0.0.1 && "$port" =~ ^[0-9]+$ ]] || fail "port_bindings: $cid published $ip:$port"
  done <<<"$bindings"
done <<<"$running_ids"
pass "port_bindings: all published ports bind 127.0.0.1 only"

# 4. Postgres answers a query, and Temporal's databases live in it.
tcp "$pg" || fail "postgres: no TCP connection on $pg"
sql="select count(*) from pg_database where datname in ('temporal', 'temporal_visibility')"
# shellcheck disable=SC2016 # the variables expand inside the container, on purpose
dbs="$(docker compose exec -T -e SQL="$sql" postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "$SQL"' 2>&1)" ||
  fail "postgres: query failed: $dbs"
[[ "$dbs" == 2 ]] || fail "postgres: expected Temporal's 2 databases, found $dbs"
pass "postgres: query ok, Temporal databases present; client port $pg"
roles="$(docker compose --progress quiet run --rm --no-deps -T --entrypoint /bin/sh \
  -v "$here/postgres/check-roles.sh:/check-roles.sh:ro" postgres-bootstrap /check-roles.sh 2>&1)" ||
  fail "postgres roles: $roles"
pass "postgres: roles are least-privilege, own what they should, and are refused elsewhere"

# 5. Temporal server through the UI's API proxy: proves UI -> server -> Postgres.
# The namespace is the value compose resolved (shell env, then .env, then the default).
ns="$(docker compose config temporal-namespace 2>/dev/null | sed -n 's/^ *TEMPORAL_NAMESPACE: //p')"
[[ -n "$ns" ]] || fail "temporal: could not resolve TEMPORAL_NAMESPACE from docker compose config"
tcp "$grpc" || fail "temporal: no TCP connection on $grpc"
http "http://$ui/healthz" >/dev/null || fail "temporal-ui: /healthz did not answer on $ui"
has NAMESPACE_STATE_REGISTERED "http://$ui/api/v1/namespaces/$ns" ||
  fail "temporal: namespace '$ns' is not registered"
# Verify the shared namespace can retain closed workflows for the full local retention period.
factory="$(http "http://$ui/api/v1/namespaces/factory")" ||
  fail "temporal: namespace 'factory' is not registered"
[[ "$factory" == *NAMESPACE_STATE_REGISTERED* ]] || fail "temporal: namespace 'factory' is not registered"
[[ "$factory" =~ \"workflowExecutionRetentionTtl\"[[:space:]]*:[[:space:]]*\"604800s\" ]] ||
  fail "temporal: namespace 'factory' retention is not 7 days"
# Workflow queries on the shared namespace require ProjectId with the exact Keyword type.
attributes="$(docker compose --progress quiet run --rm --no-deps -T --entrypoint temporal temporal-namespace \
  operator search-attribute list -n factory --color never --output text --command-timeout 5s 2>&1)" ||
  fail "temporal: could not list search attributes: $attributes"
awk '$1 == "ProjectId" && $2 == "Keyword" && NF == 2 { found = 1 } END { exit !found }' <<<"$attributes" ||
  fail "temporal: namespace 'factory' is missing ProjectId (Keyword)"
pass "temporal: namespaces '$ns' and 'factory' registered, ProjectId is Keyword; client port $grpc; UI at http://$ui"

# 6. NATS checks monitoring inside the broker and account isolation from a peer.
tcp "$client" || fail "nats: no TCP connection on $client"
"$here/nats/check.sh" push docker compose || fail "nats: account checks failed"
pass "nats: JetStream enabled, accounts isolated; client port $client"

# 7. Tracing: check trace-gate status, OTLP/gRPC, and send one span over OTLP/HTTP.
gate_health="$(docker compose exec -T trace-gate wget -q -O - http://127.0.0.1:14319/healthz 2>/dev/null || true)"
[[ -n "$gate_health" ]] || fail "jaeger: trace-gate /healthz did not answer"
tcp "$otlp_grpc" || fail "jaeger: no TCP connection on OTLP/gRPC $otlp_grpc"
trace_id="$(openssl rand -hex 16)" || fail "openssl is needed to make a trace id"
span_id="$(openssl rand -hex 8)" || fail "openssl is needed to make a span id"
now_ns="$(($(date +%s) * 1000000000))"
span="$(printf '{"resourceSpans":[{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"stack-check"}}]},"scopeSpans":[{"spans":[{"traceId":"%s","spanId":"%s","name":"smoke","kind":1,"startTimeUnixNano":"%s","endTimeUnixNano":"%s"}]}]}]}' \
  "$trace_id" "$span_id" "$now_ns" "$((now_ns + 1000000))")"
otlp_code="$(curl -sS --connect-timeout 2 --max-time 5 -o /dev/null -w '%{http_code}' -X POST "http://$otlp/v1/traces" -H 'Content-Type: application/json' -d "$span" 2>/dev/null || printf '000')"
if [[ "$otlp_code" == 429 ]]; then
  fail "jaeger: trace admission quota exhausted (HTTP 429); run deploy/local/jaeger/purge.sh to erase all local traces and reset the budget"
fi
[[ "$otlp_code" == 200 ]] || fail "jaeger: OTLP/HTTP export to $otlp failed (HTTP $otlp_code)"
for _ in $(seq 1 20); do
  if has "$trace_id" "http://$jaeger/api/traces/$trace_id"; then
    pass "jaeger: trace-gate active, OTLP span stored and queryable; OTLP gRPC $otlp_grpc, HTTP $otlp; UI at http://$jaeger"
    break
  fi
  sleep 0.5
done
has "$trace_id" "http://$jaeger/api/traces/$trace_id" ||
  fail "jaeger: span $trace_id was not found through the query API"

# 8. Who can reach what: probed from temporary containers, which it removes again.
node "$here/check-network.ts" || fail "networks: access rules are broken"
echo "All local stack services are healthy."
