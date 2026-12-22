#!/usr/bin/env bash
# Reachability between networks, to the host, and out; plus what published ports do.
set -uo pipefail
. "$(dirname "$0")/lib.sh"
x() { local s="$1"; shift; "${dc[@]}" exec -T "$s" "$@"; }
tcp() { yn x "$1" nc -z -w 3 "$2" "$3"; }
ip() { docker inspect -f "{{(index .NetworkSettings.Networks \"${COMPOSE_PROJECT_NAME}_$2\").IPAddress}}" "$("${dc[@]}" ps -q "$1")"; }
http() { yn x "$1" wget -q -T 5 -O /dev/null "$2"; }
echo "== platform"; docker version --format '{{.Server.Version}} {{.Server.Os}}/{{.Server.Arch}} {{.Server.Platform.Name}}'; "${dc[@]}" version --short
echo "== allowed paths (positive controls)"
say "api-shape -> postgres:5432, nats:4222, jaeger:4318" "$(tcp api-shape postgres 5432) $(tcp api-shape nats 4222) $(tcp api-shape jaeger 4318)"
say "runner-shape -> temporal:7233, jaeger:4318" "$(tcp runner-shape temporal 7233) $(tcp runner-shape jaeger 4318)"
echo "== denied paths, by name and by address"
say "api-shape -> temporal:7233, 7243" "$(tcp api-shape temporal 7233) $(tcp api-shape temporal 7243)"
for n in temporal-db orchestration; do say "api-shape -> temporal's $n address:7233" "$(tcp api-shape "$(ip temporal $n)" 7233)"; done
say "runner-shape -> postgres:5432, nats:4222 by name" "$(tcp runner-shape postgres 5432) $(tcp runner-shape nats 4222)"
say "runner-shape -> postgres, nats by data address" "$(tcp runner-shape "$(ip postgres data)" 5432) $(tcp runner-shape "$(ip nats data)" 4222)"
say "sandbox-shape -> postgres, temporal by address" "$(tcp sandbox-shape "$(ip postgres data)" 5432) $(tcp sandbox-shape "$(ip temporal orchestration)" 7233)"
say "sandbox-shape -> proxy-shape by name resolves" "$(yn x sandbox-shape getent hosts proxy-shape)"
echo "== the way round: published loopback ports through the host"
for s in api-shape runner-shape proxy-shape internal-shape sandbox-shape sandbox-gwhost-shape; do
  say "$s: host.docker.internal resolves to" "$(x "$s" getent hosts host.docker.internal 2>/dev/null | awk '{printf "%s ", $1}')"
  say "$s -> host.docker.internal: temporal, postgres, nats" "$(tcp "$s" host.docker.internal "$TEMPORAL_PORT") $(tcp "$s" host.docker.internal "$POSTGRES_PORT") $(tcp "$s" host.docker.internal "$NATS_PORT")"
done
for n in data orchestration sandbox temporal-db; do say "gateway of $n:" "$(docker network inspect -f '{{(index .IPAM.Config 0).Gateway}}' "${COMPOSE_PROJECT_NAME}_$n")"; done
gw="$(docker network inspect -f '{{(index .IPAM.Config 0).Gateway}}' "${COMPOSE_PROJECT_NAME}_data")"
say "api-shape -> its own bridge gateway: temporal port" "$(tcp api-shape "$gw" "$TEMPORAL_PORT")"
echo "== outbound"
for s in api-shape proxy-shape internal-shape sandbox-shape; do say "$s -> https://example.com, 1.1.1.1:443, DNS" "$(http "$s" https://example.com) $(tcp "$s" 1.1.1.1 443) $(yn x "$s" nslookup example.com)"; done
echo "== host listener on 127.0.0.1 and on all interfaces"
d="$(mktemp -d)"; echo ok > "$d/f"
python3 -I -m http.server --bind 127.0.0.1 --directory "$d" 18081 >/dev/null 2>&1 & l1=$!
gwh="$(x runner-shape getent hosts host.docker.internal | awk 'NR==1{print $1}')"
l2=""; if [[ "$(uname)" == Linux ]]; then python3 -I -m http.server --bind "$gwh" --directory "$d" 18082 >/dev/null 2>&1 & l2=$!; fi
sleep 1
say "host itself -> 127.0.0.1:18081" "$(yn curl -fs -m3 http://127.0.0.1:18081/f)"
for s in runner-shape api-shape internal-shape sandbox-shape sandbox-gwhost-shape; do say "$s -> host.docker.internal:18081 (loopback listener)" "$(http "$s" http://host.docker.internal:18081/f)"; done
if [[ -n "$l2" ]]; then
  say "Linux: runner-shape -> listener bound to host-gateway $gwh" "$(http runner-shape http://host.docker.internal:18082/f)"
  say "Linux: sandbox-gwhost-shape -> the same listener" "$(http sandbox-gwhost-shape http://host.docker.internal:18082/f)"
fi
kill "$l1" ${l2:+"$l2"}; wait "$l1" ${l2:+"$l2"} 2>/dev/null; rm -rf "$d"
echo "== published ports"
rd() { python3 -I -c 'import socket,sys
s=socket.create_connection((sys.argv[1],int(sys.argv[2])),3); s.settimeout(3); print(s.recv(40).decode().strip() or "closed")' "$1" "$2" 2>/dev/null || echo "refused/no data"; }
say "internal-only network, host -> 127.0.0.1:19001" "$(rd 127.0.0.1 19001)"
say "  docker compose port says" "$("${dc[@]}" port pub-internal 9000 2>&1 | tail -1)"
say "internal + normal network, host -> 127.0.0.1:19002" "$(rd 127.0.0.1 19002)"
lan="$(python3 -I -c 'import socket
s=socket.socket(socket.AF_INET,socket.SOCK_DGRAM); s.connect(("192.0.2.1",9)); print(s.getsockname()[0])')"
say "same port on this machine's LAN address" "$(rd "$lan" 19002)"
say "same port on ::1" "$(rd ::1 19002)"
echo "== host -> container address directly, no published port involved"
say "host -> pub-internal's internal-network address:9000" "$(rd "$(ip pub-internal temporal-db)" 9000)"
say "host -> temporal's orchestration address:7243" "$(yn curl -s -m3 -o /dev/null "http://$(ip temporal orchestration):7243/")"
say "host -> pub-mixed's orchestration address:9000" "$(rd "$(ip pub-mixed orchestration)" 9000)"
echo "== alternative layout: clients on internal networks only"
say "host -> alt-internal published on 127.0.0.1:19003" "$(rd 127.0.0.1 19003)"
say "client on the same internal network -> alt-internal" "$(tcp alt-client-same alt-internal 9000)"
for c in alt-client-other alt-client-egress api-shape sandbox-shape; do
  say "$c -> alt-internal: internal address, publish address, host port" "$(tcp "$c" "$(ip alt-internal alt-a)" 9000) $(tcp "$c" "$(ip alt-internal alt-publish)" 9000) $(tcp "$c" host.docker.internal 19003)"
done
for c in alt-client-other alt-client-egress api-shape; do say "$c -> service on the isolated network by address" "$(tcp "$c" "$(ip alt-isolated sandbox)" 9000)"; done
say "sandbox-shape -> service on the isolated network (control)" "$(tcp sandbox-shape alt-isolated 9000)"
echo "== temporal on two networks"
say "addresses getent gives inside temporal:" "$(x temporal sh -c 'getent hosts "$(hostname)"' | wc -l | tr -d ' ') line(s)"
"${dc[@]}" ps -a --format '{{.Service}} {{.State}} {{.Health}} {{.ExitCode}}' | grep -vE 'shape|pub-|provisioner'
