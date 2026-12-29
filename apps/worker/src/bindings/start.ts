import { OtherBuild, serve } from "./service.ts";
import { parseWorkerConfig } from "./worker.ts";

export async function startWorker(env: NodeJS.ProcessEnv, report: (line: string) => void, start = serve) {
  try {
    await start(parseWorkerConfig(env), report);
    return 0;
  } catch (error) {
    report(`Worker stopped: ${error instanceof Error ? error.message : String(error)}`);
    return error instanceof OtherBuild ? 75 : 1;
  }
}
