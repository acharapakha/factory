#!/usr/bin/env bash
# Runs one part of the launcher's own tests. They use stand-ins for Docker and the services. CI gives each part a machine.
# recovery.test.ts takes longer than all others together, so its tests are divided by name: what one part picks, the
# other leaves out. A new file joins "launcher" by itself, and a new test in recovery.test.ts one of the other two.
set -euo pipefail
cd "$(dirname "$0")"
stops='project|incident|interrupt|signal|board|answer|shutdown'

case "${1-}" in
  launcher)
    files=()
    for file in *.test.ts *.test.mjs; do
      # The traces have a job of their own, with a real store.
      case "$file" in recovery.test.ts | jaeger.test.mjs) ;; *) files+=("deploy/local/test/$file") ;; esac
    done
    ;;
  stops) files=(--test-name-pattern="$stops" deploy/local/test/recovery.test.ts) ;;
  recovery) files=(--test-skip-pattern="$stops" deploy/local/test/recovery.test.ts) ;;
  *)
    echo "Name a part: launcher, stops or recovery." >&2
    exit 2
    ;;
esac
cd ../../..
exec node --test "${files[@]}"
