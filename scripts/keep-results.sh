#!/bin/bash
# keep-results.sh <command…>: runs a command of CI that starts Node's test runner, also through other programs.
# In the full run it adds a second reporter, which keeps the result of each test for scripts/unstable-tests.ts.
# In every other run the command gets exactly what it would have without this.
set -euo pipefail
if [[ ${GITHUB_EVENT_NAME-} == workflow_dispatch ]]; then
  own="file://$(cd "$(dirname "$0")" && pwd)/test-results.ts?to=/tmp/test-results"
  options="--test-reporter=spec --test-reporter-destination=stdout --test-reporter=$own --test-reporter-destination=stdout"
  export NODE_OPTIONS="$options${NODE_OPTIONS:+ $NODE_OPTIONS}"
fi
# Bash would leave out "_" and add one to SHLVL.
exec env "_=$(command -v "$1")" "$@"
