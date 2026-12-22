import { fork } from "node:child_process";
import { isMainThread, Worker } from "node:worker_threads";
import { bindFlow } from "./bindings/flow.ts";

// A binding run in a child process and in a worker thread, each by a literal path.
if (isMainThread) {
  fork("src/bindings/flow.ts");
  new Worker(new URL("./bindings/flow.ts", import.meta.url));
}
process.stdout.write(`bound ${bindFlow().length}\n`);
