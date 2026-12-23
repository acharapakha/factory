import { OtherBuild, serve } from "./bindings/service.ts";
import { parseWorkerConfig } from "./bindings/worker.ts";

const report = (line: string) => process.stderr.write(`${line}\n`);
try {
  await serve(parseWorkerConfig(process.env), report);
} catch (error) {
  report(`Worker stopped: ${error instanceof Error ? error.message : String(error)}`);
  // Not by exit code alone: a call that still waits for something that is gone would keep the process alive.
  process.exit(error instanceof OtherBuild ? 75 : 1);
}
