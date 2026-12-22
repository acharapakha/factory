#!/usr/bin/env bash
# Trace expiry with one trace and no further traffic: what the API shows, what the bytes do.
set -uo pipefail
. "$(dirname "$0")/lib.sh"
ttl="${1:-60}"
export TRACE_TTL="${ttl}s" TRACE_MAINTENANCE=10s
"${dc[@]}" up -d --wait --force-recreate --no-deps jaeger >/dev/null 2>&1 || { "${dc[@]}" logs jaeger | tail -5; exit 1; }
otlp=http://127.0.0.1:$OTLP_HTTP_PORT api=http://127.0.0.1:$JAEGER_UI_PORT
send() { # trace span marker age_seconds
  local t=$((($(date +%s) - $4)))000000000
  curl -fsS -o /dev/null -H 'content-type: application/json' "$otlp/v1/traces" -d "{\"resourceSpans\":[{\"resource\":{\"attributes\":[{\"key\":\"service.name\",\"value\":{\"stringValue\":\"probe\"}}]},\"scopeSpans\":[{\"spans\":[{\"traceId\":\"$1\",\"spanId\":\"$2\",\"name\":\"op\",\"kind\":1,\"startTimeUnixNano\":\"$t\",\"endTimeUnixNano\":\"$t\",\"attributes\":[{\"key\":\"marker\",\"value\":{\"stringValue\":\"$3\"}}]}]}]}]}"
}
code() { curl -s -o /dev/null -w '%{http_code}' "$api/api/traces/$1"; }
spans() { curl -s "$api/api/traces/$1" | python3 -I -c 'import json,sys; d=json.load(sys.stdin).get("data") or []; print(sum(len(t["spans"]) for t in d))'; }
bytes() { "${dc[@]}" exec -T jaeger sh -c 'for f in /tmp/badger*/*; do head -c 33554432 "$f" | grep -qaF '"$1"' && printf "%s " "${f##*/}"; done; true'; }
# Files are sparse (the value log is 2 GiB long): the first 32 MiB hold all this little data.
search() { # traces a search by service finds, in the last two hours
  curl -s -G "$api/api/v3/traces" --data-urlencode query.service_name=probe --data-urlencode "query.start_time_min=$(iso -7200)" --data-urlencode "query.start_time_max=$(iso 60)" --data-urlencode query.search_depth=20 | grep -oE '"traceId":"[^"]+"' | sort -u | wc -l | tr -d ' '
}
iso() { python3 -I -c 'import sys,datetime as d; print((d.datetime.now(d.timezone.utc)+d.timedelta(seconds=int(sys.argv[1]))).strftime("%Y-%m-%dT%H:%M:%SZ"))' "$1"; }
hex() { openssl rand -hex "$1"; }
t1=$(hex 16) t2=$(hex 16) m1=MARK$(hex 6) m2=MARK$(hex 6)
# Trace 1: one span. Trace 2: a span that starts "an hour ago", then a second span at TTL/2.
send "$t1" "$(hex 8)" "$m1" 0; send "$t2" "$(hex 8)" "$m2" 3600; t0=$(date +%s)
el() { echo $(($(date +%s) - t0)); }
sleep 3
say "t=$(el)s trace 1 status, trace 2 (old start time) status:" "$(code "$t1") $(code "$t2")"
say "t=$(el)s v3 API status for trace 1:" "$(curl -s -o /dev/null -w '%{http_code}' "$api/api/v3/traces/$t1")"
say "t=$(el)s files holding the marker:" "$(bytes "$m1")"
say "before expiry: search finds, services listed:" "$(search), $(curl -s "$api/api/v3/services")"
say "legacy search routes /api/services, /api/traces?service=:" "$(curl -s -o /dev/null -w "%{http_code}" "$api/api/services") $(curl -s -o /dev/null -w "%{http_code}" "$api/api/traces?service=probe")"
while (($(el) < ttl / 2)); do sleep 1; done
send "$t2" "$(hex 8)" late 0; late=$(el)
while [[ $(code "$t1") == 200 ]] && (($(el) < ttl * 3)); do sleep 1; done
say "TTL ${ttl}s: trace 1 stopped being served at t=" "$(el)s, status $(code "$t1"), v3 $(curl -s -o /dev/null -w '%{http_code}' "$api/api/v3/traces/$t1")"
say "t=$(el)s trace 2 spans left (second span sent at t=${late}s):" "$(spans "$t2")"
while [[ $(code "$t2") == 200 ]] && (($(el) < ttl * 3)); do sleep 1; done
say "trace 2 stopped being served at t=" "$(el)s"
say "after expiry: search finds, services listed:" "$(search), $(curl -s "$api/api/v3/services")"
sleep 35
say "t=$(el)s, 3+ maintenance runs later, files still holding it:" "$(bytes "$m1")"
echo "== delete attempts on a live trace"
t3=$(hex 16); send "$t3" "$(hex 8)" x 0; sleep 2
for p in "/api/traces/$t3" "/api/v3/traces/$t3" "/api/v3/traces" "/api/archive/$t3"; do
  say "DELETE $p:" "$(curl -s -o /dev/null -w '%{http_code}' -X DELETE "$api$p")"
done
say "trace still served:" "$(code "$t3")"
echo "== restart"
"${dc[@]}" restart jaeger >/dev/null 2>&1; "${dc[@]}" up -d --wait --no-deps jaeger >/dev/null 2>&1
say "after restart: trace 3 status / files holding marker 1:" "$(code "$t3") / '$(bytes "$m1")'"
echo "== a really quiet store: one trace, no query until after the TTL"
"${dc[@]}" up -d --wait --force-recreate --no-deps jaeger >/dev/null 2>&1
t5=$(hex 16); send "$t5" "$(hex 8)" x 0; sleep $((ttl + 3))
say "first query, at TTL+3s:" "$(code "$t5")"
for size in 256m 1g; do
  echo "== storage limit: 400 MB of spans into a $size tmpfs"
  export TRACE_TTL=1h TRACE_TMPFS=$size
  "${dc[@]}" up -d --wait --force-recreate --no-deps jaeger >/dev/null 2>&1
  python3 -I "$here/load.py" "$otlp/v1/traces" 400
  say "jaeger afterwards (state, exit code, OOM):" "$("${dc[@]}" ps -aq jaeger | xargs docker inspect -f '{{.State.Status}} {{.State.ExitCode}} {{.State.OOMKilled}}')"
  say "tmpfs:" "$("${dc[@]}" exec -T jaeger df -k /tmp 2>&1 | tail -1)"
  "${dc[@]}" logs --no-log-prefix jaeger 2>&1 | grep -oiE 'SIGBUS: bus error|no space left[^"]*' | sort | uniq -c | head -3
done
echo "== self-tracing: services listed after three queries, default sampler then always_off"
unset TRACE_TMPFS
for smp in parentbased_always_on always_off; do
  SELF_SAMPLER=$smp "${dc[@]}" up -d --wait --force-recreate --no-deps jaeger >/dev/null 2>&1
  for i in 1 2 3; do curl -s -o /dev/null "$api/api/v3/services?probe=querytext$i"; done; sleep 8
  say "$smp:" "$(curl -s "$api/api/v3/services") files with the query text: $(bytes querytext1)"
done
unset TRACE_TTL
echo "== default 168h configuration"
unset TRACE_TTL TRACE_MAINTENANCE
vols="$(docker volume ls -q | wc -l)"
"${dc[@]}" up -d --wait --force-recreate --no-deps jaeger >/dev/null 2>&1
t4=$(hex 16); send "$t4" "$(hex 8)" x 0; sleep 3
say "healthy, trace served:" "$(code "$t4")"
say "tmpfs use:" "$("${dc[@]}" exec -T jaeger sh -c 'df -k /tmp | tail -1; ls -ls /tmp/badger*' | tr '\n' ';')"
"${dc[@]}" up -d --wait --force-recreate --no-deps jaeger >/dev/null 2>&1
say "new anonymous volumes after two recreates:" "$(($(docker volume ls -q | wc -l) - vols))"
