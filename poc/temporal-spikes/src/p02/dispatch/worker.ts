// P02-T01 V7 worker process, killed with SIGKILL by run.ts. Every activity start is appended to a log file
// before the activity hangs, so the number of attempts survives the kill.
import { appendFileSync } from "node:fs";
import { Context } from "@temporalio/activity";
import { Worker } from "@temporalio/worker";
import { connect, namespace } from "../../shared.ts";

const [taskQueue, logFile, mode] = process.argv.slice(2) as [string, string, "hang" | "ok"];
const { native } = await connect();
const worker = await Worker.create({
  connection: native,
  namespace,
  taskQueue,
  workflowsPath: new URL("./workflows.ts", import.meta.url).pathname,
  activities: {
    effectDispatch: async () => {
      const info = Context.current().info;
      appendFileSync(logFile, `${info.workflowExecution?.workflowId} attempt=${info.attempt} pid=${process.pid}\n`);
      if (mode === "hang") await new Promise(() => {});
      return `done attempt=${info.attempt}`;
    },
  },
});
console.log(`worker pid=${process.pid} mode=${mode} polling ${taskQueue}`);
await worker.run();
