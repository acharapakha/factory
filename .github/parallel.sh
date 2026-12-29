#!/usr/bin/env bash
# Source this in a CI step, launch independent checks, and collect every exit status.
ci_pids=()

run_parallel() {
  "$@" &
  ci_pids+=("$!")
}

wait_parallel() {
  local pid status=0
  for pid in "${ci_pids[@]}"; do
    wait "$pid" || status=$?
  done
  return "$status"
}
