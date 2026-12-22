import { Worker } from "node:worker_threads";
import { bindFlow } from "./bindings/flow.ts";

// An allowed entry, run in a thread with a preload from the test folder.
new Worker(new URL("./bindings/flow.ts", import.meta.url), { execArgv: ["--import=./tests/server.ts"] });
process.stdout.write(`bound ${bindFlow().length}\n`);
