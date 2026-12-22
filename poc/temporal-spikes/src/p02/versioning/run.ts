// P02-T01: V4 (continue-as-new across builds), V6 (abandon child survives parent continue-as-new),
// V8 (pinned workflow's activities reach an unversioned worker on another queue).
// Names are prefixed p02- so the probe never collides with another probe on the shared stack.
import { setTimeout as sleep } from "node:timers/promises";
import type { Client } from "@temporalio/client";
import proto from "@temporalio/proto";
import { Worker } from "@temporalio/worker";
import { connect, namespace, runId } from "../../shared.ts";
import type { ItemState } from "./defs.ts";

const { temporal } = proto;
const deploymentName = `p02-dep-${runId}`;
const taskQueue = `p02-control-${runId}`;
const hostQueue = `p02-run.host1-${runId}`;
const pathOf = (rel: string) => new URL(rel, import.meta.url).pathname;
const { client, native, close } = await connect();

function makeWorker(buildId: "A" | "B") {
  return Worker.create({
    connection: native,
    namespace,
    taskQueue,
    workflowsPath: pathOf(`./${buildId.toLowerCase()}/workflows.ts`),
    activities: { step: async (name: string) => `${name}@worker-${buildId}` },
    workerDeploymentOptions: {
      useWorkerVersioning: true,
      version: { deploymentName, buildId },
      defaultVersioningBehavior: "PINNED",
    },
  });
}

async function setCurrent(c: Client, buildId: string) {
  for (let i = 0; ; i++) {
    try {
      await c.workflowService.setWorkerDeploymentCurrentVersion({ namespace, deploymentName, buildId });
      console.log(`current version := ${buildId} (after ${i} retries)`);
      return;
    } catch (e) {
      if (i > 60) throw e;
      await sleep(250);
    }
  }
}

async function versionOf(workflowId: string, runIdArg?: string) {
  const d = await client.workflow.getHandle(workflowId, runIdArg).describe();
  const v = d.raw.workflowExecutionInfo?.versioningInfo;
  return `${workflowId} run=${d.runId.slice(-8)} status=${d.status.name} behavior=${
    temporal.api.enums.v1.VersioningBehavior[v?.behavior ?? 0]
  } version=${v?.deploymentVersion?.buildId ?? "-"}`;
}

const workerA = await makeWorker("A");
const runA = workerA.run();
await setCurrent(client, "A");

// --- V4 setup: two items on A.
const x1 = `p02-v4-x1-${runId}`;
const x2 = `p02-v4-x2-${runId}`;
const init: ItemState = { n: 0, log: [] };
for (const id of [x1, x2]) await client.workflow.start("item", { taskQueue, workflowId: id, args: [init] });
// --- V6 setup: parent on A starts an abandon-policy child, then continues-as-new.
const p = `p02-v6-parent-${runId}`;
const child = `p02-v6-human-${runId}`;
const firstParent = await client.workflow.start("parent", { taskQueue, workflowId: p, args: [0, child] });
// --- V8 setup: a hostCall pinned to A whose activity waits on the runner queue (no runner yet).
const h1 = `p02-v8-h1-${runId}`;
const h2 = `p02-v8-h2-${runId}`;
await client.workflow.start("hostCall", { taskQueue, workflowId: h1, args: [hostQueue] });
await sleep(2000);
console.log("V4 on A        ", await versionOf(x1));
console.log("V4 on A        ", await versionOf(x2));

// Deploy B and make it current while x1, x2 are in flight.
const workerB = await makeWorker("B");
const runB = workerB.run();
await setCurrent(client, "B");

// V4a: plain continue-as-new on x1. V4b: migration continue-as-new on x2.
await client.workflow.getHandle(x1).signal("next", "can");
await client.workflow.getHandle(x2).signal("next", "migrate");
await sleep(2500);
console.log("V4a after CAN    ", await versionOf(x1));
console.log("V4b after migrate", await versionOf(x2));
for (const id of [x1, x2]) {
  await client.workflow.getHandle(id).signal("next", "done");
  const r = (await client.workflow.result(id)) as ItemState;
  console.log("V4 result", id, JSON.stringify(r));
  console.log("V4 final ", await versionOf(id));
}

// V6: the first parent run closed by continue-as-new; the child must still run and be addressable by ID.
console.log("V6 first parent run", await versionOf(p, firstParent.firstExecutionRunId));
console.log("V6 current parent  ", await versionOf(p));
console.log("V6 child after parent CAN", await versionOf(child));
const cd = await client.workflow.getHandle(child).describe();
console.log(
  "V6 child parent link: parentWorkflowId=",
  cd.raw.workflowExecutionInfo?.parentExecution?.workflowId,
  "parentRunId=",
  cd.raw.workflowExecutionInfo?.parentExecution?.runId?.slice(-8),
);
await client.workflow.getHandle(p).signal("proceed");
console.log("V6 parent result:", await client.workflow.result(p));
console.log("V6 child result :", await client.workflow.result(child));
console.log("V6 child final  ", await versionOf(child));

// V8: h1 is pinned to A (no longer current), h2 to B (current); both call an activity on a runner
// queue, and only now does an unversioned runner worker start on that queue.
await client.workflow.start("hostCall", { taskQueue, workflowId: h2, args: [hostQueue] });
await sleep(1000);
console.log("V8 before runner", await versionOf(h1));
console.log("V8 before runner", await versionOf(h2));
const runner = await Worker.create({
  connection: native,
  namespace,
  taskQueue: hostQueue,
  activities: { hostStep: async (from: string) => `hostStep(${from})@unversioned-runner` },
});
const runRunner = runner.run();
const t0 = Date.now();
for (const h of [h1, h2]) {
  try {
    const r = await client.workflow.result(h);
    console.log(`V8 result ${Date.now() - t0} ms after runner start:`, r, "|", await versionOf(h));
  } catch (e) {
    console.log(`V8 FAILED ${h}:`, (e as Error).message, (e as Error).cause);
  }
}
const tq = await client.workflowService.describeTaskQueue({
  namespace,
  taskQueue: { name: hostQueue },
  taskQueueType: temporal.api.enums.v1.TaskQueueType.TASK_QUEUE_TYPE_ACTIVITY,
});
console.log(
  "V8 runner queue pollers:",
  tq.pollers.map(
    (pl) => `${pl.identity?.split("@")[0]} deploymentOptions=${JSON.stringify(pl.deploymentOptions ?? null)}`,
  ),
);

runner.shutdown();
workerA.shutdown();
workerB.shutdown();
await Promise.all([runA, runB, runRunner]);
await close();
