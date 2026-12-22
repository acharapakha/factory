// Runs probe (g) against a local Temporal dev server started by @temporalio/testing.
import { TestWorkflowEnvironment } from "@temporalio/testing";
import { Worker } from "@temporalio/worker";
import { makeActivities } from "./activities.ts";
import { sender, target } from "./workflows.ts";

const env = await TestWorkflowEnvironment.createLocal();
try {
  const taskQueue = "p03-probe-g";
  const worker = await Worker.create({
    connection: env.nativeConnection,
    taskQueue,
    workflowsPath: new URL("./workflows.ts", import.meta.url).pathname,
    activities: makeActivities(env.client),
  });
  const result = await worker.runUntil(async () => {
    const t = await env.client.workflow.start(target, { taskQueue, workflowId: "probe-target" });
    const report = await env.client.workflow.execute(sender, {
      taskQueue,
      workflowId: "probe-sender",
      args: ["probe-target"],
    });
    return { report, total: await t.result() };
  });
  for (const line of result.report) console.log(line);
  console.log(`target total: ${result.total} (expected 15 = signal 10 + update 5)`);
} finally {
  await env.teardown();
}
