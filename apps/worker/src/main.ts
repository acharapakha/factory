import { startWorker } from "./bindings/start.ts";

const status = await startWorker(process.env, (line) => process.stderr.write(`${line}\n`));
// A call that still waits for something that is gone would keep the process alive.
if (status !== 0) process.exit(status);
