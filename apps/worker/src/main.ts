import { connectWorker } from "@acharapakha/factory-platform/temporal";
import { parseWorkerConfig, startWorkerShell } from "./bindings/worker.ts";

try {
  const config = parseWorkerConfig(process.env);
  const connection = await connectWorker(config.temporalAddress);
  const group = await startWorkerShell(config, { activities: [], connection });
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    group.shutdown();
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  try {
    await group.run();
  } finally {
    await connection.close();
  }
} catch (error) {
  process.stderr.write(`Worker stopped: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
