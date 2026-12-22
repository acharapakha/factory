#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

fail() { echo "FAIL  stack: $*" >&2; exit 1; }
cmd=${1:-}
case "$cmd" in
  up|down|reset|check) (( $# == 1 )) || fail "unexpected argument for $cmd: $2" ;;
  logs) ;;
  *) fail "usage: stack.sh up|down|reset|check|logs" ;;
esac
shift
[[ ${COMPOSE_PROJECT_NAME-unset} != "" ]] || fail "empty COMPOSE_PROJECT_NAME"
# An overlay's name can hide an empty .env assignment in the merged config.
if [[ -f .env ]]; then docker compose -f compose.yaml config -q; fi

# Compose owns file selection and interpolation. Keep credentials out of argv.
plan=$(docker compose config --format json | node -e '
  const {name, services, volumes = {}} = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
  const fail = reason => { console.error("FAIL  stack: " + reason); process.exit(1); };
  if (typeof name !== "string" || !/^[a-z0-9][a-z0-9_-]*$/.test(name)) fail("invalid project name");
  if (!Object.keys(services).length) fail("no active services");
  const command = process.argv[1];
  if (command === "reset") {
    const {execFileSync} = require("node:child_process");
    const query = (...args) => execFileSync("docker", ["volume", ...args], {encoding: "utf8"}).replace(/\n$/, "");
    const existing = new Set(query("ls", "-q").split("\n"));
    for (const [key, volume] of Object.entries(volumes)) {
      if (volume.external) continue;
      if (volume.name !== name + "_" + key) fail("foreign volume " + volume.name);
      if (existing.has(volume.name)) {
        const owner = query("inspect", "-f", "{{index .Labels \"com.docker.compose.project\"}}", volume.name);
        if (owner !== name) fail("unowned or foreign volume " + volume.name);
      }
    }
  }
  if (command === "up" || command === "check") {
    for (const [service, spec] of Object.entries(services)) {
      for (const port of spec.ports ?? []) {
        if (port.host_ip !== "127.0.0.1") fail(service + ":" + port.target + " must bind 127.0.0.1");
      }
    }
    const job = services.migrate;
    if (job && (job.network_mode || Object.keys(job.networks ?? {}).join() !== "data"))
      fail("migrate must use only the data network");
  }
  const standalone = services.migrate && !Object.values(services).some(s => s.depends_on?.migrate);
  console.log(name, standalone ? "standalone" : "normal", ...Object.keys(services));
' "$cmd")
read -r project mode services <<<"$plan"
read -r -a active <<<"$services"

# An interrupted wait must not leave the partially started project running.
# shellcheck disable=SC2317 # Called by the traps below.
cancel() {
  trap - INT TERM
  if [[ -n ${pid:-} ]]; then
    kill -TERM "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
  fi
  docker compose down --remove-orphans
  exit "$1"
}

is_job() {
  case "$1" in postgres-bootstrap|temporal-schema|temporal-namespace|nats-bootstrap|migrate) return 0 ;; esac
  return 1
}

start() {
  docker compose up "$@" &
  pid=$!
  if ! wait "$pid"; then
    docker compose ps -a --format '{{.Service}}|{{.State}}|{{.ExitCode}}|{{.Health}}' |
      while IFS='|' read -r service state code health; do
        if is_job "$service"; then
          [[ "$state:$code" != exited:0 ]] || continue
        else
          [[ "$state:$health" != running:healthy ]] || continue
        fi
        echo "FAIL  $service ($state, exit $code, $health). See pnpm stack:logs $service" >&2
      done
    fail "startup failed for $project. See pnpm stack:logs"
  fi
  pid=
}

case "$cmd" in
  up)
    trap 'cancel 130' INT
    trap 'cancel 143' TERM
    targets=()
    for service in "${active[@]}"; do
      is_job "$service" || targets+=("$service")
    done
    (( ${#targets[@]} )) || fail "no long-running services"
    start -d --wait --wait-timeout 300 "${targets[@]}"
    # Without a dependent, --wait treats a completed one-shot as a stopped service.
    if [[ "$mode" == standalone ]]; then
      start -d --no-deps migrate
      while true; do
        status=$(docker compose ps -a --format '{{.ExitCode}} {{.State}}' migrate)
        [[ "$status" != "0 exited" ]] || break
        [[ "$status" == *" running" && $SECONDS -lt 300 ]] ||
          fail "migrate did not finish cleanly ($status). See pnpm stack:logs migrate"
        sleep 1
      done
    fi
    ;;
  down|reset)
    runtime=".runtime/$project"
    if [[ "$cmd" == reset ]]; then
      [[ ! -L .runtime && ! -L "$runtime" ]] || fail "symlinked runtime path $runtime"
      docker compose down --remove-orphans --volumes
    else
      docker compose down --remove-orphans
    fi
    remaining=$(docker compose ps -a -q)
    [[ -z "$remaining" ]] || fail "remaining containers for $project: $remaining"
    if [[ "$cmd" == reset ]]; then
      for kind in volume network; do
        remaining=$(docker "$kind" ls -q --filter "label=com.docker.compose.project=$project")
        [[ -z "$remaining" ]] || fail "remaining $kind for $project: $remaining"
      done
      rm -rf -- "$runtime"
      echo "ok    reset: removed $project containers, networks, volumes and $runtime"
    fi
    ;;
  check) exec ./check.sh "${active[@]}" ;;
  logs) exec docker compose logs "$@" ;;
esac
