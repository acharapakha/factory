#!/usr/bin/env bash
# Smoke check for the local stack: proves each service does its job, not only that
# its container runs. Run it after `pnpm stack:up`; it exits non-zero on the first failure,
# and every failure prints a FAIL line.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
if (( $# == 0 )); then
  exec "$here/stack.sh" check
fi
compose=("$@")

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
  if ! a="$("${compose[@]}" port "$1" "$2" 2>/dev/null)" || [[ -z "$a" ]]; then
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

is_oneshot() {
  case "$1" in
    postgres-bootstrap | temporal-schema | temporal-namespace | nats-bootstrap | migrate)
      return 0
      ;;
    *)
      return 1
      ;;
  esac
}

# 1. Containers: every active long-running service healthy, every active one-shot exited 0.
all_services="$("${compose[@]}" config --services 2>/dev/null)" ||
  fail "containers: could not read active services from compose config"
for required in postgres temporal temporal-ui nats jaeger trace-gate postgres-bootstrap temporal-schema temporal-namespace nats-bootstrap; do
  grep -Fxq "$required" <<<"$all_services" || fail "containers: missing required service '$required'"
done

long_running=()
oneshots=()
while IFS= read -r svc; do
  [[ -n "$svc" ]] || continue
  if is_oneshot "$svc"; then
    oneshots+=("$svc")
  else
    long_running+=("$svc")
  fi
done <<<"$all_services"

for svc in "${long_running[@]}"; do
  state="$("${compose[@]}" ps -a --format '{{.Health}}' "$svc" 2>/dev/null || true)"
  [[ "$state" == healthy ]] || fail "containers: $svc is not healthy (got '${state:-not running}'); run pnpm stack:up"
done
for job in "${oneshots[@]}"; do
  code="$("${compose[@]}" ps -a --format '{{.ExitCode}} {{.State}}' "$job" 2>/dev/null || true)"
  [[ "$code" == "0 exited" ]] || fail "containers: $job did not finish cleanly (got '${code:-missing}'); see: pnpm stack:logs $job"
done
pass "containers healthy, setup jobs exited 0"

# 2. Live published ports: every published port must resolve to 127.0.0.1:<port> only.
pg="$(addr postgres 5432)"
grpc="$(addr temporal 7233)"
ui="$(addr temporal-ui 8080)"
client="$(addr nats 4222)"
otlp_grpc="$(addr jaeger 4317)"
otlp="$(addr jaeger 4318)"
jaeger="$(addr jaeger 16686)"

running_ids="$("${compose[@]}" ps -q 2>/dev/null || true)"
if [[ -n "$running_ids" ]]; then
  while IFS= read -r cid; do
    [[ -n "$cid" ]] || continue
    ports_json="$(docker inspect -f '{{json .NetworkSettings.Ports}}' "$cid" 2>/dev/null || printf '{}')"
    bad_binding="$(
      node -e '
        const ports = JSON.parse(process.argv[1] || "{}");
        for (const [port, bindings] of Object.entries(ports || {})) {
          if (!Array.isArray(bindings)) continue;
          for (const b of bindings) {
            if (!b || b.HostIp !== "127.0.0.1" || !/^\d+$/.test(String(b.HostPort || ""))) {
              const ip = b ? b.HostIp : "?";
              const hp = b ? b.HostPort : "?";
              process.stdout.write(port + " -> " + ip + ":" + hp);
              process.exit(0);
            }
          }
        }
      ' "$ports_json"
    )"
    [[ -z "$bad_binding" ]] || fail "port_bindings: non-loopback host binding detected ($bad_binding)"
  done <<<"$running_ids"
fi
pass "port_bindings: all published ports bind 127.0.0.1 only"

# 3. Postgres answers a query, and Temporal's databases live in it.
tcp "$pg" || fail "postgres: no TCP connection on $pg"
sql="select count(*) from pg_database where datname in ('temporal', 'temporal_visibility')"
# shellcheck disable=SC2016 # the variables expand inside the container, on purpose
dbs="$("${compose[@]}" exec -T -e SQL="$sql" postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "$SQL"' 2>&1)" ||
  fail "postgres: query failed: $dbs"
[[ "$dbs" == 2 ]] || fail "postgres: expected Temporal's 2 databases, found $dbs"
pass "postgres: query ok, Temporal databases present; client port $pg"
roles="$("${compose[@]}" --progress quiet run --rm --no-deps -T --entrypoint /bin/sh \
  -v "$here/postgres/check-roles.sh:/check-roles.sh:ro" postgres-bootstrap /check-roles.sh 2>&1)" ||
  fail "postgres roles: $roles"
pass "postgres: roles are least-privilege, own what they should, and are refused elsewhere"

# 4. Temporal server through the UI's API proxy: proves UI -> server -> Postgres.
# The namespace is the value compose resolved (shell env, then .env, then the default).
ns="$("${compose[@]}" config temporal-namespace 2>/dev/null | sed -n 's/^ *TEMPORAL_NAMESPACE: //p')"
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
attributes="$("${compose[@]}" --progress quiet run --rm --no-deps -T --entrypoint temporal temporal-namespace \
  operator search-attribute list -n factory --color never --output text --command-timeout 5s 2>&1)" ||
  fail "temporal: could not list search attributes: $attributes"
awk '$1 == "ProjectId" && $2 == "Keyword" && NF == 2 { found = 1 } END { exit !found }' <<<"$attributes" ||
  fail "temporal: namespace 'factory' is missing ProjectId (Keyword)"
pass "temporal: namespaces '$ns' and 'factory' registered, ProjectId is Keyword; client port $grpc; UI at http://$ui"

# 5. NATS checks monitoring inside the broker and account isolation from a peer.
tcp "$client" || fail "nats: no TCP connection on $client"
"$here/nats/check.sh" push "${compose[@]}" || fail "nats: account checks failed"
pass "nats: JetStream enabled, accounts isolated; client port $client"

# 6. Tracing: check trace-gate status, OTLP/gRPC, and send one span over OTLP/HTTP.
gate_health="$("${compose[@]}" exec -T trace-gate wget -q -O - http://127.0.0.1:14319/healthz 2>/dev/null || true)"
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
    echo "All local stack services are healthy."
    exit 0
  fi
  sleep 0.5
done
fail "jaeger: span $trace_id was not found through the query API"
