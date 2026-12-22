import { Worker } from "node:worker_threads";
import { bindFlow } from "./bindings/flow.ts";

// A worker thread running code from the test folder.
new Worker(new URL("../tests/worker.ts", import.meta.url));
process.stdout.write(`bound ${bindFlow().length}\n`);
