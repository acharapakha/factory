import { spawn } from "node:child_process";
import { bindFlow } from "./bindings/flow.ts";

// A command line, which can run any code.
spawn("node", ["tests/server.ts"]);
process.stdout.write(`bound ${bindFlow().length}\n`);
