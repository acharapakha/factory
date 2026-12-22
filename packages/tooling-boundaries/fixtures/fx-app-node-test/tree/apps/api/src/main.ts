import { run } from "node:test";
import { bindFlow } from "./bindings/flow.ts";

// The test runner, started from the process, runs test-folder code in production.
run({ files: ["tests/server.ts"] }).resume();
process.stdout.write(`bound ${bindFlow().length}\n`);
