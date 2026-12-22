import { fork } from "node:child_process";
import { bindFlow } from "./bindings/flow.ts";

// An allowed entry, started with a preload from the test folder.
fork("src/bindings/flow.ts", { execArgv: ["--import=./tests/server.ts"] });
process.stdout.write(`bound ${bindFlow().length}\n`);
