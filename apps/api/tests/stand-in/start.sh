#!/usr/bin/env bash
cd -- "$(dirname -- "$0")/../.." || exit 1
exec "${NODE:-node}" --input-type=module --eval '
  import { OperationProblem, startHttp } from "./src/bindings/http.ts";
  import { run } from "./tests/stand-in/main.ts";
  await run({ OperationProblem, startHttp }, process.argv.slice(1));
' -- "$@"
