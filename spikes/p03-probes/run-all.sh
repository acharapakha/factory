#!/usr/bin/env bash
# Runs the seven P03-T01 probes and records each command and its output in results/.
# Usage: OASDIFF=/path/to/oasdiff RFC8785=/path/to/rfc8785.txt ./run-all.sh
set -u
cd "$(dirname "$0")"
mkdir -p results
: "${OASDIFF:?set OASDIFF to the oasdiff 1.46.0 binary}"
: "${RFC8785:?set RFC8785 to rfc8785.txt from rfc-editor.org}"

run() { # run <result-file> <command...>
  local out="results/$1"; shift
  { echo "\$ $*"; "$@" 2>&1; echo "exit=$?"; echo; } >>"$out"
}
rm -f results/*.txt
{ echo "node $(node -v)"; echo "pnpm $(pnpm -v)"; echo "tsc $(npx tsc -v)"; echo "oasdiff $("$OASDIFF" --version)"; date -u; } >results/env.txt

run a-ajv-standalone.txt node a/gen.mjs
run a-ajv-standalone.txt grep -c "require(" a/generated/validators.js
run a-ajv-standalone.txt node a/consumer.ts
run a-ajv-standalone.txt npx tsc -p tsconfig.json
cp a/negative.ts.txt a/negative.ts
run a-ajv-standalone.txt npx tsc -p tsconfig.json
rm a/negative.ts

run b-json2ts.txt node b/gen.mjs
cp b/negative.ts.txt b/negative.ts
run b-json2ts.txt npx tsc -p tsconfig.json
rm b/negative.ts
run b-json2ts.txt npx tsc -p tsconfig.json

run c-canonicalize.txt node c/probe.ts "$RFC8785"

run d-oasdiff.txt node d/make.mjs
for kind in http compat; do
  for c in removed-response-field removed-required-response-field new-required-request-field response-enum-addition \
    tightened-request response-union-variant-added control-no-change control-optional-request-field; do
    run d-oasdiff.txt "$OASDIFF" breaking --fail-on WARN -f singleline "d/docs/$kind.base.json" "d/docs/$kind.$c.json"
  done
done
run d-oasdiff.txt "$OASDIFF" changelog --level INFO -f singleline d/docs/http.base.json d/docs/http.removed-response-field.json
run d-oasdiff.txt "$OASDIFF" breaking --fail-on WARN --severity-levels d/severity-levels.txt -f singleline \
  d/docs/http.base.json d/docs/http.removed-response-field.json
run d-oasdiff.txt "$OASDIFF" breaking --fail-on WARN -f singleline d/docs/http.base.json d/docs/http.instant-pattern.json
run d-oasdiff.txt "$OASDIFF" breaking --fail-on WARN -f singleline d/docs/http.base.json d/docs/http.response-optional-field-added.json
run d-oasdiff.txt "$OASDIFF" breaking --fail-on WARN -f singleline d/docs/http.open-flag-base.json d/docs/http.open-flag-enum-addition.json
run d-oasdiff.txt "$OASDIFF" breaking --fail-on WARN -f singleline d/docs/http.open-array-base.json d/docs/http.open-array-enum-addition.json
run d-oasdiff.txt "$OASDIFF" breaking --fail-on WARN -f singleline d/docs/http.urn-base.json d/docs/http.urn-rev-instant-pattern.json

run e-asyncapi.txt node e/probe.ts strict
run e-asyncapi.txt node e/probe.ts strict-formats
run e-asyncapi.txt node e/probe.ts lax

run f-mcp.txt node f/probe.ts

run g-temporal.txt node g/run.ts
