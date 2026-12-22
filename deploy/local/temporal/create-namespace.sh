#!/bin/sh
# Ensures the configured namespace and the shared namespace's visibility settings.
set -eu

cli() { temporal --color never --output text --command-timeout 5s operator "$@"; }

# The frontend health check can pass before Temporal is ready for operator calls.
retry() {
  for _ in $(seq 1 30); do
    if result="$("$@" 2>&1)"; then
      printf '%s\n' "$result"
      return 0
    fi
    sleep 1
  done
  printf 'FAIL  temporal: %s\n' "$result" >&2
  return 1
}

describe_namespace() {
  if description="$(cli namespace describe -n "$1" 2>&1)"; then
    printf '%s\n' "$description"
  elif [ "$description" != "Error: unable to describe namespace $1: Namespace $1 is not found." ]; then
    printf '%s\n' "$description" >&2
    return 1
  fi
}

ensure_namespace() {
  ns="$1"
  shift
  description="$(retry describe_namespace "$ns")"
  if [ -z "$description" ]; then
    cli namespace create -n "$ns" "$@"
    return
  fi
  if ! printf '%s\n' "$description" | awk '$1 == "NamespaceInfo.State" && $2 == "Registered" { found = 1 } END { exit !found }'; then
    printf "FAIL  temporal: namespace '%s' is not registered\n" "$ns" >&2
    return 1
  fi
  if [ "$ns" = factory ]; then
    retention="$(printf '%s\n' "$description" | awk '$1 == "Config.WorkflowExecutionRetentionTtl" && NF == 2 { print $2 }')"
    case "$retention" in
      168h0m0s) ;;
      '') printf 'FAIL  temporal: could not read factory retention\n' >&2; return 1 ;;
      *) cli namespace update -n factory --retention 168h ;;
    esac
  fi
}

configured_namespace="${TEMPORAL_NAMESPACE:-default}"
if [ "$configured_namespace" != factory ]; then
  ensure_namespace "$configured_namespace"
fi
ensure_namespace factory --retention 168h

attributes="$(retry cli search-attribute list -n factory)"
case "$(printf '%s\n' "$attributes" | awk '$1 == "ProjectId" { print $2 }')" in
  Keyword) ;;
  '') cli search-attribute create -n factory --name ProjectId --type Keyword ;;
  *) printf 'FAIL  temporal: factory search attribute ProjectId must be Keyword\n' >&2; exit 1 ;;
esac
