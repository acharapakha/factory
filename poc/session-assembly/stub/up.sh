#!/usr/bin/env bash
# PoC: builds and starts the stub on an internal network with an isolated gateway. `down` removes both.
set -euo pipefail
cd "$(dirname "$0")"
label=poc=ach-133
docker rm -f ach133-stub >/dev/null 2>&1 || true
if [ "${1:-up}" = down ]; then docker network rm ach133-net; exit; fi
docker-buildx build --load -q --build-arg BASE=ach133-base:poc -t ach133-stub:poc .
docker network inspect ach133-net >/dev/null 2>&1 || docker network create --label "$label" --internal \
  --opt com.docker.network.bridge.gateway_mode_ipv4=isolated ach133-net
docker run -d --name ach133-stub --label "$label" --network ach133-net --network-alias gateway \
  -e FAKE_RUN_TOKEN=fake-run-token-ach133 ach133-stub:poc
