// Item 1: worker deployment versioning with PINNED workflows, then replay A history on B code.
import { setTimeout as sleep } from "node:timers/promises";
import type { Client } from "@temporalio/client";
import proto from "@temporalio/proto";

const { temporal } = proto;

import { Worker } from "@temporalio/worker";
import { connect, namespace, runId } from "../shared.ts";

const deploymentName = `spike-${runId}`;
const taskQueue = `versioning-${runId}`;
const pathOf = (rel: string) => new URL(rel, import.meta.url).pathname;

async function makeWorker(native: Awaited<ReturnType<typeof connect>>["native"], buildId: "A" | "B") {
  return Worker.create({
    connection: native,
    namespace,
    taskQueue,
    workflowsPath: pathOf(`./${buildId.toLowerCase()}/workflows.ts`),
    activities: {
      step: async (name: string) => `${name}@build-${buildId}`,
      audit: async () => `audit@build-${buildId}`,
    },
    workerDeploymentOptions: {
      useWorkerVersioning: true,
      version: { deploymentName, buildId },
      defaultVersioningBehavior: "PINNED",
    },
  });
}

// The version exists on the server only after its worker has polled; retry until it does.
async function setCurrent(client: Client, buildId: string) {
  for (let i = 0; ; i++) {
    try {
      await client.workflowService.setWorkerDeploymentCurrentVersion({ namespace, deploymentName, buildId });
      console.log(`SetWorkerDeploymentCurrentVersion(${deploymentName}, ${buildId}) ok after ${i} retries`);
      return;
    } catch (e) {
      if (i > 60) throw e;
      await sleep(250);
    }
  }
}

async function versionOf(client: Client, workflowId: string) {
  const d = await client.workflow.getHandle(workflowId).describe();
  const v = d.raw.workflowExecutionInfo?.versioningInfo;
  return `${workflowId}: behavior=${temporal.api.enums.v1.VersioningBehavior[v?.behavior ?? 0]} deploymentVersion=${v?.deploymentVersion?.deploymentName}:${v?.deploymentVersion?.buildId} status=${d.status.name}`;
}

const { client, native, close } = await connect();
const workerA = await makeWorker(native, "A");
const runA = workerA.run();
await setCurrent(client, "A");

const aIds = [`a1-${runId}`, `a2-${runId}`];
for (const id of aIds) await client.workflow.start("stage", { taskQueue, workflowId: id });
await sleep(1500); // let A executions complete their first activity and block on the signal
for (const id of aIds) console.log("after start on A   ", await versionOf(client, id));

// Deploy build B (changed workflow) and make it current while A executions are in flight.
const workerB = await makeWorker(native, "B");
const runB = workerB.run();
await setCurrent(client, "B");
const bId = `b1-${runId}`;
await client.workflow.start("stage", { taskQueue, workflowId: bId });
await sleep(1500);
console.log("after B is current ", await versionOf(client, bId));

const [a1, a2] = aIds as [string, string];
for (const id of [a1, bId]) await client.workflow.getHandle(id).signal("go");
for (const id of [a1, bId]) {
  const result = await client.workflow.result(id);
  console.log("result", id, JSON.stringify(result), "|", await versionOf(client, id));
}

// Stop every A worker, then signal a2: a PINNED execution must not move to B.
workerA.shutdown();
await runA;
console.log("worker A stopped; signalling", a2);
await client.workflow.getHandle(a2).signal("go");
await sleep(5000);
const d2 = await client.workflow.getHandle(a2).describe();
console.log(
  "a2 after 5s without A workers:",
  d2.status.name,
  "historyLength",
  d2.historyLength,
  "pendingWorkflowTask",
  d2.raw.pendingWorkflowTask?.state !== undefined
    ? temporal.api.enums.v1.PendingWorkflowTaskState[d2.raw.pendingWorkflowTask.state ?? 0]
    : "none",
);
const workerA2 = await makeWorker(native, "A");
const runA2 = workerA2.run();
console.log("worker A restarted");
console.log("result", a2, JSON.stringify(await client.workflow.result(a2)), "|", await versionOf(client, a2));

const dep = await client.workflowService.describeWorkerDeployment({ namespace, deploymentName });
const info = dep.workerDeploymentInfo;
console.log("deployment", deploymentName, "current=", info?.routingConfig?.currentDeploymentVersion?.buildId);
for (const s of info?.versionSummaries ?? []) {
  console.log(
    "  version",
    s.deploymentVersion?.buildId,
    "status",
    temporal.api.enums.v1.WorkerDeploymentVersionStatus[s.status ?? 0],
  );
}

// Replay a finished A history against both builds.
const history = await client.workflow.getHandle(aIds[0] ?? "").fetchHistory();
for (const build of ["a", "b"] as const) {
  try {
    await Worker.runReplayHistory({ workflowsPath: pathOf(`./${build}/workflows.ts`) }, history, aIds[0]);
    console.log(`replay A history on build ${build.toUpperCase()}: OK`);
  } catch (e) {
    const err = e as Error;
    console.log(`replay A history on build ${build.toUpperCase()}: ${err.name}: ${err.message.split("\n")[0]}`);
  }
}

workerA2.shutdown();
workerB.shutdown();
await Promise.all([runA2, runB]);
await close();
