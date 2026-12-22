#!/usr/bin/env bash
# Unified lifecycle wrapper for the local development stack.
# Resolves COMPOSE_PROJECT_NAME, deploy/local/.env (or --env-file), and optional overlay
# files uniformly across `up`, `down`, `reset`, `check`, and `logs`.
set -euo pipefail

caller_pwd="$(pwd)"
here="$(cd "$(dirname "$0")" && pwd)"
base_compose="$here/compose.yaml"

fail() {
  printf 'FAIL  stack: %s\n' "$1" >&2
  exit 1
}

is_oneshot_service() {
  case "$1" in
    postgres-bootstrap | temporal-schema | temporal-namespace | nats-bootstrap | migrate)
      return 0
      ;;
    *)
      return 1
      ;;
  esac
}

has_cli_project=0
cli_project=""
has_cli_env_file=0
cli_env_file=""
cli_files=()
cli_overlays=()

# Parse global options before the subcommand.
while (( $# > 0 )); do
  case "$1" in
    -p | --project-name)
      (( $# >= 2 )) || fail "$1 requires a project name"
      has_cli_project=1
      cli_project="$2"
      shift 2
      ;;
    --project-name=*)
      has_cli_project=1
      cli_project="${1#*=}"
      shift
      ;;
    --env-file)
      (( $# >= 2 )) || fail "--env-file requires a file path"
      has_cli_env_file=1
      cli_env_file="$2"
      shift 2
      ;;
    --env-file=*)
      has_cli_env_file=1
      cli_env_file="${1#*=}"
      shift
      ;;
    -f | --file)
      (( $# >= 2 )) || fail "$1 requires a compose file path"
      cli_files+=("$2")
      shift 2
      ;;
    --file=*)
      cli_files+=("${1#*=}")
      shift
      ;;
    --overlay)
      (( $# >= 2 )) || fail "--overlay requires a compose file path"
      cli_overlays+=("$2")
      shift 2
      ;;
    --overlay=*)
      cli_overlays+=("${1#*=}")
      shift
      ;;
    --)
      shift
      break
      ;;
    -*)
      fail "unknown option: $1"
      ;;
    *)
      break
      ;;
  esac
done

(( $# >= 1 )) || fail "usage: deploy/local/stack.sh [options] <up|down|reset|check|logs> [args...]"
cmd="$1"
shift

case "$cmd" in
  up | down | reset | check | logs | compose) ;;
  *) fail "unknown command '$cmd' (expected up, down, reset, check, or logs)" ;;
esac

# Parse wrapper options that appear after the subcommand (e.g. `pnpm stack:up --overlay ...`).
sub_args=()
if [[ "$cmd" == "compose" ]]; then
  if (( $# > 0 )); then
    sub_args=("$@")
  fi
else
  while (( $# > 0 )); do
    case "$1" in
      -p | --project-name)
        (( $# >= 2 )) || fail "$1 requires a project name"
        has_cli_project=1
        cli_project="$2"
        shift 2
        ;;
      --project-name=*)
        has_cli_project=1
        cli_project="${1#*=}"
        shift
        ;;
      --env-file)
        (( $# >= 2 )) || fail "--env-file requires a file path"
        has_cli_env_file=1
        cli_env_file="$2"
        shift 2
        ;;
      --env-file=*)
        has_cli_env_file=1
        cli_env_file="${1#*=}"
        shift
        ;;
      --file)
        (( $# >= 2 )) || fail "--file requires a compose file path"
        cli_files+=("$2")
        shift 2
        ;;
      --file=*)
        cli_files+=("${1#*=}")
        shift
        ;;
      -f)
        if [[ "$cmd" == "logs" ]]; then
          sub_args+=("-f")
          shift
        else
          (( $# >= 2 )) || fail "-f requires a compose file path"
          cli_files+=("$2")
          shift 2
        fi
        ;;
      --overlay)
        (( $# >= 2 )) || fail "--overlay requires a compose file path"
        cli_overlays+=("$2")
        shift 2
        ;;
      --overlay=*)
        cli_overlays+=("${1#*=}")
        shift
        ;;
      --)
        shift
        if (( $# > 0 )); then
          sub_args+=("$@")
        fi
        break
        ;;
      *)
        sub_args+=("$1")
        shift
        ;;
    esac
  done
fi

# Validate subcommand-specific arguments before touching .env or Docker.
case "$cmd" in
  up)
    if (( ${#sub_args[@]} > 0 )); then
      for arg in "${sub_args[@]}"; do
        [[ "$arg" != -* ]] || fail "unknown option for up: $arg"
      done
    fi
    ;;
  down)
    if (( ${#sub_args[@]} > 0 )); then
      for arg in "${sub_args[@]}"; do
        if [[ "$arg" == "-v" || "$arg" == "--volumes" ]]; then
          fail "'down' preserves data volumes; run 'pnpm stack:reset' to delete volumes and runtime state"
        fi
      done
      fail "unexpected argument for down: ${sub_args[0]}"
    fi
    ;;
  reset | check)
    if (( ${#sub_args[@]} > 0 )); then
      fail "unexpected argument for $cmd: ${sub_args[0]}"
    fi
    ;;
  logs) ;;
  compose)
    (( ${#sub_args[@]} > 0 )) || fail "compose requires arguments"
    ;;
esac

# Resolve .env file without executing shell expressions.
env_file=""
if (( has_cli_env_file == 1 )); then
  [[ -n "$cli_env_file" ]] || fail "--env-file path must not be empty"
  if [[ "$cli_env_file" != /* ]]; then
    cli_env_file="$caller_pwd/$cli_env_file"
  fi
  [[ -f "$cli_env_file" ]] || fail "env file '$cli_env_file' does not exist"
  env_file="$(cd "$(dirname "$cli_env_file")" && pwd)/$(basename "$cli_env_file")"
elif [[ -f "$here/.env" ]]; then
  env_file="$here/.env"
fi

env_has_project=0
env_project=""
env_has_file=0
env_compose_file=""
env_has_sep=0
env_sep=""

parse_env_file() {
  local file="$1" line trimmed key raw_val val lineno=0
  local single_re="^'([^']*)'[[:space:]]*(#.*)?$"
  local double_re='^"(([^"\\]|\\.)*)"[[:space:]]*(#.*)?$'
  local assign_re='^([A-Za-z_][A-Za-z0-9_]*)=(.*)$'
  local comment_re='^([^#]*[^[:space:]#])[[:space:]]+#.*$'
  local only_comment_re='^[[:space:]]*#.*$'
  while IFS= read -r line || [[ -n "$line" ]]; do
    lineno=$((lineno + 1))
    line="${line%$'\r'}"
    trimmed="${line#"${line%%[![:space:]]*}"}"
    if [[ -z "$trimmed" || "$trimmed" == \#* ]]; then
      continue
    fi
    if [[ "$trimmed" == export[[:space:]]* ]]; then
      trimmed="${trimmed#export}"
      trimmed="${trimmed#"${trimmed%%[![:space:]]*}"}"
    fi
    if [[ ! "$trimmed" =~ $assign_re ]]; then
      fail "invalid syntax in $file at line $lineno"
    fi
    key="${BASH_REMATCH[1]}"
    raw_val="${BASH_REMATCH[2]}"
    raw_val="${raw_val#"${raw_val%%[![:space:]]*}"}"
    if [[ "$raw_val" == \'* ]]; then
      if [[ ! "$raw_val" =~ $single_re ]]; then
        fail "unclosed single quote in $file at line $lineno"
      fi
      val="${BASH_REMATCH[1]}"
    elif [[ "$raw_val" == \"* ]]; then
      if [[ ! "$raw_val" =~ $double_re ]]; then
        fail "unclosed double quote in $file at line $lineno"
      fi
      val="${BASH_REMATCH[1]}"
      val="${val//\\\"/\"}"
      val="${val//\\\\/\\}"
    else
      if [[ "$raw_val" =~ $comment_re ]]; then
        val="${BASH_REMATCH[1]}"
      elif [[ "$raw_val" =~ $only_comment_re ]]; then
        val=""
      else
        val="${raw_val%"${raw_val##*[![:space:]]}"}"
      fi
    fi
    case "$key" in
      COMPOSE_PROJECT_NAME)
        env_has_project=1
        env_project="$val"
        ;;
      COMPOSE_FILE)
        env_has_file=1
        env_compose_file="$val"
        ;;
      COMPOSE_PATH_SEPARATOR)
        env_has_sep=1
        env_sep="$val"
        ;;
    esac
  done <"$file"
}

if [[ -n "$env_file" ]]; then
  parse_env_file "$env_file"
fi

# Resolve COMPOSE_PROJECT_NAME: CLI flag > shell env > .env > default (`factory-local`).
# Never treat an explicitly empty COMPOSE_PROJECT_NAME as the default project.
project="factory-local"
if (( has_cli_project == 1 )); then
  project="$cli_project"
elif [[ -n "${COMPOSE_PROJECT_NAME+x}" ]]; then
  project="$COMPOSE_PROJECT_NAME"
elif (( env_has_project == 1 )); then
  project="$env_project"
fi

if [[ -z "$project" || "$project" == *..* || "$project" == */* || ! "$project" =~ ^[a-z0-9][a-z0-9_-]*$ ]]; then
  fail "invalid COMPOSE_PROJECT_NAME '$project' (must match ^[a-z0-9][a-z0-9_-]*$ with no '/' or '..')"
fi

resolve_compose_path() {
  local base_dir="$1" raw="$2" target dir
  [[ -n "$raw" ]] || fail "compose file path must not be empty"
  target="$raw"
  if [[ "$target" != /* ]]; then
    target="$base_dir/$target"
  fi
  [[ -f "$target" ]] || fail "compose file '$raw' does not exist"
  dir="$(cd "$(dirname "$target")" && pwd)"
  printf '%s/%s' "$dir" "$(basename "$target")"
}

compose_files=("$base_compose")
append_compose_file() {
  local resolved="$1" existing
  for existing in "${compose_files[@]}"; do
    if [[ "$existing" == "$resolved" ]]; then
      return 0
    fi
  done
  compose_files+=("$resolved")
}

sep=":"
if [[ -n "${COMPOSE_PATH_SEPARATOR+x}" ]]; then
  sep="$COMPOSE_PATH_SEPARATOR"
elif (( env_has_sep == 1 )); then
  sep="$env_sep"
fi
[[ ${#sep} -eq 1 ]] || fail "COMPOSE_PATH_SEPARATOR must be a single character"

split_and_append_compose_list() {
  local base_dir="$1" raw_list="$2" remaining="$2" part resolved
  [[ -n "$raw_list" ]] || fail "COMPOSE_FILE must not be empty"
  while true; do
    if [[ "$remaining" == *"$sep"* ]]; then
      part="${remaining%%"$sep"*}"
      remaining="${remaining#*"$sep"}"
      resolved="$(resolve_compose_path "$base_dir" "$part")"
      append_compose_file "$resolved"
    else
      resolved="$(resolve_compose_path "$base_dir" "$remaining")"
      append_compose_file "$resolved"
      break
    fi
  done
}

if (( ${#cli_files[@]} > 0 )); then
  for raw_f in "${cli_files[@]}"; do
    resolved_f="$(resolve_compose_path "$caller_pwd" "$raw_f")"
    append_compose_file "$resolved_f"
  done
elif [[ -n "${COMPOSE_FILE+x}" ]]; then
  split_and_append_compose_list "$caller_pwd" "$COMPOSE_FILE"
elif (( env_has_file == 1 )); then
  split_and_append_compose_list "$here" "$env_compose_file"
fi

if (( ${#cli_overlays[@]} > 0 )); then
  for raw_o in "${cli_overlays[@]}"; do
    resolved_o="$(resolve_compose_path "$caller_pwd" "$raw_o")"
    append_compose_file "$resolved_o"
  done
fi

command -v docker >/dev/null 2>&1 || fail "missing required tool: docker"

export COMPOSE_PROJECT_NAME="$project"
unset COMPOSE_FILE

compose=(docker compose --project-directory "$here" -p "$project")
if [[ -n "$env_file" ]]; then
  compose+=(--env-file "$env_file")
fi
for f in "${compose_files[@]}"; do
  compose+=(-f "$f")
done

report_failed_startup() {
  local ps_out svc state health exit_code failed_first="" details=()
  ps_out="$("${compose[@]}" ps -a --format '{{.Service}}	{{.State}}	{{.Health}}	{{.ExitCode}}' 2>/dev/null || true)"
  if [[ -n "$ps_out" ]]; then
    while IFS=$'\t' read -r svc state health exit_code; do
      [[ -n "$svc" ]] || continue
      if is_oneshot_service "$svc"; then
        if [[ "$state" != "exited" || "$exit_code" != "0" ]]; then
          [[ -n "$failed_first" ]] || failed_first="$svc"
          details+=("$svc (${state:-unknown}, exit ${exit_code:-?})")
        fi
      else
        if [[ "$state" != "running" || "$health" != "healthy" ]]; then
          [[ -n "$failed_first" ]] || failed_first="$svc"
          details+=("$svc (${health:-${state:-unknown}})")
        fi
      fi
    done <<<"$ps_out"
  fi
  if [[ -n "$failed_first" ]]; then
    local joined="" d
    for d in "${details[@]}"; do
      if [[ -n "$joined" ]]; then
        joined="$joined, $d"
      else
        joined="$d"
      fi
    done
    fail "startup failed for $joined; inspect logs with: pnpm stack:logs $failed_first"
  fi
  fail "startup failed for project '$project'; inspect logs with: pnpm stack:logs"
}

case "$cmd" in
  up)
    if ! "${compose[@]}" config -q; then
      fail "invalid Compose or environment configuration"
    fi
    all_services="$("${compose[@]}" config --services)" || fail "could not list Compose services"
    targets=()
    if (( ${#sub_args[@]} > 0 )); then
      for requested in "${sub_args[@]}"; do
        grep -Fxq "$requested" <<<"$all_services" || fail "unknown service '$requested'"
        targets+=("$requested")
      done
    else
      while IFS= read -r svc; do
        [[ -n "$svc" ]] || continue
        if ! is_oneshot_service "$svc"; then
          targets+=("$svc")
        fi
      done <<<"$all_services"
    fi
    (( ${#targets[@]} > 0 )) || fail "no long-running services resolved for up"

    up_pid=""
    # shellcheck disable=SC2317 # invoked indirectly by signal traps below
    on_up_cancel() {
      local sig_code="$1"
      trap - INT TERM
      if [[ -n "$up_pid" ]]; then
        kill -TERM "$up_pid" 2>/dev/null || true
        wait "$up_pid" 2>/dev/null || true
      fi
      "${compose[@]}" down --remove-orphans >/dev/null 2>&1 || true
      exit "$sig_code"
    }
    # shellcheck disable=SC2317
    on_up_int() { on_up_cancel 130; }
    # shellcheck disable=SC2317
    on_up_term() { on_up_cancel 143; }
    trap on_up_int INT
    trap on_up_term TERM

    "${compose[@]}" up -d --wait --wait-timeout 300 "${targets[@]}" &
    up_pid=$!
    up_rc=0
    wait "$up_pid" || up_rc=$?
    up_pid=""
    trap - INT TERM

    if (( up_rc != 0 )); then
      report_failed_startup
    fi
    ;;

  down)
    if ! "${compose[@]}" down --remove-orphans; then
      fail "down failed for project '$project'"
    fi
    remaining_containers="$("${compose[@]}" ps -a -q 2>/dev/null || true)"
    [[ -z "$remaining_containers" ]] || fail "down left lingering containers for project '$project'"
    ;;

  reset)
    if [[ -z "$project" || "$project" == *..* || "$project" == */* || ! "$project" =~ ^[a-z0-9][a-z0-9_-]*$ ]]; then
      fail "refusing reset for unsafe project name '$project'"
    fi
    if ! "${compose[@]}" down --volumes --remove-orphans; then
      fail "reset failed while removing Docker resources for project '$project'"
    fi
    runtime_base="$here/.runtime"
    runtime_dir="$runtime_base/$project"
    if [[ -L "$runtime_base" || -L "$runtime_dir" ]]; then
      fail "refusing to remove symlinked runtime path '$runtime_dir'"
    fi
    if [[ -e "$runtime_dir" ]]; then
      rm -rf -- "$runtime_dir" || fail "reset failed to remove '$runtime_dir'"
    fi
    [[ ! -e "$runtime_dir" && ! -L "$runtime_dir" ]] || fail "reset left runtime directory '$runtime_dir'"
    remaining_containers="$("${compose[@]}" ps -a -q 2>/dev/null || true)"
    [[ -z "$remaining_containers" ]] || fail "reset left lingering containers for project '$project'"
    remaining_volumes="$(docker volume ls -q --filter "label=com.docker.compose.project=$project" 2>/dev/null || true)"
    [[ -z "$remaining_volumes" ]] || fail "reset left lingering volumes for project '$project': $remaining_volumes"
    printf 'ok    reset: removed containers, networks, volumes, and .runtime/%s for project %s\n' "$project" "$project"
    ;;

  check)
    exec "$here/check.sh" "${compose[@]}"
    ;;

  logs)
    if (( ${#sub_args[@]} > 0 )); then
      exec "${compose[@]}" logs "${sub_args[@]}"
    else
      exec "${compose[@]}" logs
    fi
    ;;

  compose)
    exec "${compose[@]}" "${sub_args[@]}"
    ;;
esac
