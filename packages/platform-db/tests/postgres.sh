#!/usr/bin/env bash
# Runs the proofs on a real PostgreSQL and NATS, in parts. Each part has a stack of its own, so CI gives each
# a machine of its own. Without a name, all parts run one after the other. --files prints which file belongs to which part.
# The features part can take a newline-separated list of selected proof files.
set -euo pipefail
parts=(storage load ship features approvals items races setup settings projects projects_archive projects_other projects_reads)
part="${1-}"

# A new *.postgres.ts file joins the features by itself. The parts name all others.
# One race test locks whole tables and takes who waits behind them for its own call, so no other file may run beside it.
races=(packages/features/session/tests/races.postgres.ts)
setup=(
  apps/api/tests/projects.postgres.ts
  # Uses the ticket left by project setup and changes the schema, so it must run last here.
  packages/platform-db/tests/open-tickets.postgres.ts
)
# Projects tests keep a different installation per part. Each added test follows the same name rules.
projects=apps/api/tests/projects.postgres.ts
half='^projects (setup|settings|start|find) '
settings='^projects settings '
first='^projects (a (ch|r|s|w)|permanent )'
# Keep the two archive tests together. They check the same three ports.
archive='^projects (a stop|permanent |a run|a writer)'
reads='^projects (a (f|l|p)|project )'
inventory=(packages/platform-db/tests/inventory.postgres.ts)
isolation=(
  packages/platform-db/tests/postgres.ts
  packages/platform/bus/tests/nats.ts
)
ship=(apps/worker/tests/ship-storage/postgres.ts)
# These two take longer than all other features together. Each is divided by name into two halves that run side by side:
# what one half picks, the other leaves out, so a new test joins one of them by itself. Their tests share nothing.
approvals=(apps/api/tests/approvals.postgres.ts)
items=(apps/api/tests/items.postgres.ts)
features=()
while IFS= read -r file; do
  if [[ " ${races[*]} ${inventory[*]} ${setup[*]} ${approvals[*]} ${items[*]} ${isolation[*]} " != *" $file "* ]]; then features+=("$file"); fi
done < <(find apps packages -name node_modules -prune -o -name fixtures -prune -o -name '*.postgres.ts' -print | LC_ALL=C sort)

case "$part" in
  storage | load | ship | features | approvals | items | races | setup | settings | projects | projects_archive | projects_other | projects_reads) ;;
  '')
    status=0
    for part in "${parts[@]}"; do bash "$0" "$part" || status=$?; done
    exit "$status"
    ;;
  --files)
    printf 'storage %s\n' "${isolation[@]}"
    printf 'load %s\n' "${isolation[0]}"
    printf 'ship %s\n' "${ship[@]}"
    printf 'features %s\n' "${inventory[@]}" "${features[@]}"
    printf 'approvals %s\n' "${approvals[@]}"
    printf 'items %s\n' "${items[@]}"
    printf 'races %s\n' "${races[@]}"
    printf 'setup %s\n' "${setup[@]}"
    printf 'settings %s\n' "$projects"
    printf 'projects %s\n' "$projects"
    printf 'projects_archive %s\n' "$projects"
    printf 'projects_other %s\n' "$projects"
    printf 'projects_reads %s\n' "$projects"
    exit
    ;;
  *)
    echo "Unknown part $part. The parts are: ${parts[*]}." >&2
    exit 2
    ;;
esac

if [[ -n ${2-} ]]; then
  available="$(printf '%s\n' "${inventory[@]}" "${features[@]}")"
  mapfile -t requested <<< "$2"
  for file in "${requested[@]}"; do
    if [[ $part != features || -z $file || $'\n'$available$'\n' != *$'\n'"$file"$'\n'* ]]; then
      echo "Invalid isolation proof selection. Use --files to list the proofs for each part." >&2
      exit 2
    fi
  done
  selected=$'\n'$2$'\n'
  if [[ $selected != *$'\n'"${inventory[0]}"$'\n'* ]]; then inventory=(); fi
  remaining=()
  for file in "${features[@]}"; do
    if [[ $selected == *$'\n'"$file"$'\n'* ]]; then remaining+=("$file"); fi
  done
  features=("${remaining[@]}")
fi

# A private Compose project ensures the drift probes never touch a developer's stack.
export NATS_PORT=0 POSTGRES_PORT=0 TEMPORAL_PORT=0 POSTGRES_USER=factory POSTGRES_DB=factory PGHOST=127.0.0.1 PGDATABASE=factory
export OTLP_GRPC_PORT=0 OTLP_HTTP_PORT=0 JAEGER_UI_PORT=0
export POSTGRES_PASSWORD FACTORY_PASSWORD TEMPORAL_DB_PASSWORD
POSTGRES_PASSWORD="$(openssl rand -hex 24)"
FACTORY_PASSWORD="$POSTGRES_PASSWORD"
TEMPORAL_DB_PASSWORD="$(openssl rand -hex 24)"
project="migration-$(openssl rand -hex 8)"
compose=(docker compose --env-file /dev/null -p "$project" -f deploy/local/compose.yaml)
compose+=(-f packages/platform-db/tests/one-network.yaml)
umask 077
export FACTORY_SECRETS_ROOT
scratch="$(mktemp -d)"
scratch="$(cd "$scratch" && pwd -P)"
FACTORY_SECRETS_ROOT="$scratch/secrets"
cleanup() {
  trap '' INT TERM
  # The approvals and items parts have a second Bun process using the same database.
  wait
  for log in "$scratch"/*.log; do
    if [[ -f $log ]]; then cat "$log"; fi
  done
  # A proof process can leave its private scanner executable in a directory with mode 0500.
  local engine scratch_status=0
  if [[ ! -L $scratch/tmp ]]; then
    for engine in "$scratch"/tmp/platform-engine-*; do
      if [[ -d $engine && ! -L $engine && -O $engine ]]; then
        chmod u+w -- "$engine" || scratch_status=$?
      fi
    done
  fi
  rm -rf -- "$scratch" || scratch_status=$?
  # A caller only learns that it may repeat its call. The server says which lock it waited for, or who blocked whom.
  if [[ $part == races ]]; then
    "${compose[@]}" logs --no-color --no-log-prefix postgres | grep -A 8 -E 'lock timeout|deadlock detected' || true
  fi
  "${compose[@]}" down --volumes --remove-orphans
  if (( scratch_status != 0 )); then exit "$scratch_status"; fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
mkdir -p "$FACTORY_SECRETS_ROOT/postgres" "$scratch/tmp"
for role in factory_migrator factory_app factory_proxy factory_ingress factory_supervisor factory_remediation_svc; do
  password="$(openssl rand -hex 24)"
  printf '%s' "$password" > "$FACTORY_SECRETS_ROOT/postgres/$role"
  name="$(printf '%s' "$role" | tr '[:lower:]' '[:upper:]')_PASSWORD"
  export "$name=$password"
done
services=(postgres)
if [[ $part == storage ]]; then services+=(nats jaeger trace-gate); fi
"${compose[@]}" up -d --quiet-pull --wait --wait-timeout 120 "${services[@]}"
# This database is thrown away, so it needn't outlive a power cut. Each storage call takes a row lock, and so its commit
# waits for the disk. On a shared machine that can take seconds, longer than the proofs wait.
"${compose[@]}" exec -T postgres psql -qv ON_ERROR_STOP=1 -U factory -d factory \
  -c 'alter system set fsync = off' -c 'select pg_reload_conf()' > /dev/null
"${compose[@]}" run --rm --no-deps -T postgres-bootstrap
address="$("${compose[@]}" port postgres 5432)"
export PGPORT="${address##*:}" POSTGRES_PORT="${address##*:}"
# These proofs wait for real services, so they have no time limit of their own.
# Give no single test one either: Bun 1.5.0 lets it run on after the test, and it then stops the programs of a later one.
# Each file runs in a process of its own. Bun takes a name without ./ as a pattern.
proofs() {
  local args=() arg
  for arg; do
    if [[ $arg == *.ts ]]; then arg="./$arg"; fi
    args+=("$arg")
  done
  pnpm exec bun test --parallel --timeout 0 "${args[@]}"
}
# Keep running the other proofs after a test failure, but return the failure to CI.
status=0

if [[ $part == storage ]]; then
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
fi

if [[ $part == storage || $part == load ]]; then
  # Each part has an empty database. The manifest checks the proof names and their source files.
  files=("${isolation[@]}")
  if [[ $part == load ]]; then files=("${isolation[0]}"); fi
  ISOLATION_PART="$part" proofs --reporter=junit --reporter-outfile="$scratch/isolation.xml" "${files[@]}" || status=$?
  node scripts/isolation-report.ts "$scratch/isolation.xml" "$part" || status=$?
  exit "$status"
fi

export TMPDIR="$scratch/tmp"
node apps/migrate/src/main.ts
# Runs the tests that match the pattern beside the others. Both must pass.
halves() {
  local pattern="$1" other
  shift
  proofs -t "^(?!$pattern)" "$@" > "$scratch/other.log" 2>&1 & other=$!
  proofs -t "$pattern" "$@" || status=$?
  wait "$other" || status=$?
}
case "$part" in
  ship)
    "${compose[@]}" exec -T postgres psql -qv ON_ERROR_STOP=1 -U factory -d factory < apps/worker/tests/ship-storage/seed.sql
    proofs "${ship[@]}" || status=$?
    ;;
  approvals) halves '^approvals (the|status) ' "${approvals[@]}" ;;
  items) halves '^items (a|an) ' "${items[@]}" ;;
  features)
    # Inventory must see an empty installation. Its cleanup runs before the parallel feature proofs.
    if (( ${#inventory[@]} )); then proofs "${inventory[@]}" || status=$?; fi
    if (( ${#features[@]} )); then proofs "${features[@]}" || status=$?; fi
    ;;
  races) proofs "${races[@]}" || status=$? ;;
  setup)
    for file in "${setup[@]}"; do
      only=()
      if [[ $file == "$projects" ]]; then only=(-t "^(?!$settings)$half"); fi
      proofs ${only[@]+"${only[@]}"} "$file" || status=$?
    done
    ;;
  settings) proofs -t "$settings" "$projects" || status=$? ;;
  projects) proofs -t "^(?!($half|$archive))$first" "$projects" || status=$? ;;
  projects_archive) proofs -t "^(?!$half)(?=$first)$archive" "$projects" || status=$? ;;
  projects_other) proofs -t "^(?!($half|$first|$reads))" "$projects" || status=$? ;;
  projects_reads) proofs -t "^(?!($half|$first))$reads" "$projects" || status=$? ;;
esac
exit "$status"
