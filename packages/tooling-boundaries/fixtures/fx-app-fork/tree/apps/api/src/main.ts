import { fork } from "node:child_process";
import { bindFlow } from "./bindings/flow.ts";

// A child process started from the test folder.
fork("./tests/server.ts");
process.stdout.write(`bound ${bindFlow().length}\n`);
