// Live test against a Temporal server from deploy/local, see temporal.live.ts for how to start one:
//   TEMPORAL_ADDRESS=127.0.0.1:7233 node --test packages/platform/temporal/tests/takeover.live.ts
//
// Why: every version of the factory is a build of its own, and an open workflow is pinned to the build it began on.
// An update may keep tickets open only if the server really hands such a workflow, and all it waits for, to another build.

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { type TestContext, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { implementActivity, type ProjectId } from "@acharapakha/factory-contracts";
import { Context } from "@temporalio/activity";
import { Connection } from "@temporalio/client";
import { NativeConnection, Worker } from "@temporalio/worker";
import {
  buildRoute,
  bundleWorkflows,
  clientFor,
  createWorkers,
  DEPLOYMENT_NAME,
  ensureProjectNamespace,
} from "../src/index.ts";
import type { WaitCase } from "./takeover-workflows.ts";

const address = process.env.TEMPORAL_ADDRESS ?? "127.0.0.1:7233";
const bundle = (file: string) => bundleWorkflows(fileURLToPath(new URL(file, import.meta.url)));
const bundles = {
  old: await bundle("./takeover-workflows.ts"),
  new: await bundle("./takeover-workflows-next.ts"),
};
type Build = keyof typeof bundles;
const PINNED = 1;
const VERSIONED = 2;

async function until<T>(what: string, read: () => Promise<T | undefined>, ms = 40_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const found = await read();
    if (found !== undefined) return found;
    if (Date.now() > end) throw new Error(`${what}: not within ${ms} ms`);
    await delay(200);
  }
}

async function setUp(t: TestContext) {
  const projectId = randomUUID() as ProjectId;
  const connection = await Connection.connect({ address });
  await ensureProjectNamespace(connection, projectId);
  const client = clientFor(connection, projectId);
  const { namespace } = client;
  const service = connection.workflowService;
  const running = new Map<Build, () => Promise<void>>();
  const calls: { build: Build; attempt: number }[] = [];

  async function start(build: Build) {
    const native = await NativeConnection.connect({ address });
    const join = implementActivity("gate.joinBase.v1", async () => {
      calls.push({ build, attempt: Context.current().info.attempt });
      if (build === "old") throw new Error("not now");
      return { variant: "unmoved" };
    });
    const group = await createWorkers({
      connection: native,
      registrations: [
        { role: "control", projectId, workflowBundle: bundles[build], activities: [join], buildId: build },
      ],
    });
    const ended = group.run();
    ended.catch(() => {});
    running.set(build, async () => {
      running.delete(build);
      group.shutdown();
      await ended;
      await native.close();
    });
    await until(`the server knows build ${build}`, async () => {
      try {
        await service.setWorkerDeploymentCurrentVersion({
          namespace,
          deploymentName: DEPLOYMENT_NAME,
          buildId: build,
          identity: "live-test",
          ignoreMissingTaskQueues: true,
        });
        return true;
      } catch {
        return undefined;
      }
    });
  }
  const stop = async (build: Build) => running.get(build)?.();
  t.after(async () => {
    for (const build of [...running.keys()]) await stop(build);
    await connection.close();
  });

  const item = (itemId: string) => buildRoute({ kind: "work_item", projectId, itemId });
  const describe = (workflowId: string, runId?: string) =>
    service.describeWorkflowExecution({ namespace, execution: { workflowId, ...(runId ? { runId } : {}) } });
  const history = async (workflowId: string) =>
    (await service.getWorkflowExecutionHistory({ namespace, execution: { workflowId } })).history;
  /** The build that the server routes this workflow to: an override counts before the recorded one. */
  async function pinnedTo(workflowId: string, runId?: string) {
    const info = (await describe(workflowId, runId)).workflowExecutionInfo?.versioningInfo;
    return info?.versioningOverride?.pinned?.version?.buildId ?? info?.deploymentVersion?.buildId;
  }
  const move = async (workflowId: string, build: Build) => {
    const runId = (await describe(workflowId)).workflowExecutionInfo?.execution?.runId;
    assert.ok(runId);
    await service.updateWorkflowExecutionOptions({
      namespace,
      workflowExecution: { workflowId, runId },
      workflowExecutionOptions: {
        versioningOverride: {
          pinned: { behavior: PINNED, version: { deploymentName: DEPLOYMENT_NAME, buildId: build } },
        },
      },
      updateMask: { paths: ["versioning_override"] },
      identity: "live-test",
    });
    assert.equal(await pinnedTo(workflowId, runId), build);
  };
  const begin = async (itemId: string, waits: Omit<WaitCase, "projectId" | "itemId">) => {
    const route = item(itemId);
    await client.start(route, "WorkItemWorkflow", { projectId, itemId, ...waits });
    await until(`${itemId} waits`, async () => {
      const described = await describe(route.workflowId);
      const pending = described.pendingActivities?.[0];
      const waiting =
        waits.waitsFor === "call"
          ? (pending?.attempt ?? 0) > 1
          : waits.waitsFor === "child"
            ? described.pendingChildren?.length === 1
            : described.workflowExecutionInfo?.versioningInfo?.deploymentVersion && !described.pendingWorkflowTask;
      return waiting ? true : undefined;
    });
    assert.equal(await pinnedTo(route.workflowId), "old");
    return route;
  };
  const tell = (route: ReturnType<typeof item>, intakeId: string) =>
    connection.workflowService.signalWorkflowExecution({
      namespace,
      workflowExecution: { workflowId: route.workflowId },
      signalName: "pipeline.intakeReceived.v1",
      input: {
        payloads: [
          { metadata: { encoding: Buffer.from("json/plain") }, data: Buffer.from(JSON.stringify({ intakeId })) },
        ],
      },
      requestId: randomUUID(),
      identity: "live-test",
    });
  const result = async (route: ReturnType<typeof item>) => {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error(`${route.workflowId} did not end`)), 40_000);
    });
    try {
      return await Promise.race([client.result(route), late]);
    } finally {
      clearTimeout(timer);
    }
  };
  /** Takes the next try of a call as the old build's worker would, and never answers: the worker was killed. */
  const takeAndDie = async () => {
    const taken = await connection.withDeadline(Date.now() + 20_000, () =>
      service.pollActivityTaskQueue({
        namespace,
        taskQueue: { name: "control" },
        identity: "killed-worker",
        deploymentOptions: { deploymentName: DEPLOYMENT_NAME, buildId: "old", workerVersioningMode: VERSIONED },
      }),
    );
    assert.ok(taken.taskToken?.length, "the old build's queue gave the call");
    return taken.attempt;
  };
  return { start, stop, begin, move, pinnedTo, describe, history, tell, result, calls, takeAndDie };
}

test("a workflow stays with its build: a new current build alone doesn't get it", { timeout: 120_000 }, async (t) => {
  const f = await setUp(t);
  await f.start("old");
  const route = await f.begin("left", { waitsFor: "timer", waitMs: 1_500 });
  await f.stop("old");
  await f.start("new");
  await delay(6_000);
  assert.equal((await f.describe(route.workflowId)).workflowExecutionInfo?.status, 1, "it is still open");
  assert.equal(await f.pinnedTo(route.workflowId), "old");
  await f.move(route.workflowId, "new");
  assert.deepEqual(await f.result(route), { build: "new" });
});

for (const [when, waitMs] of [
  ["before the move, while no worker ran", 1_500],
  ["after the move", 12_000],
] as const) {
  test(`a timer that fires ${when} goes on in the new build`, { timeout: 120_000 }, async (t) => {
    const f = await setUp(t);
    await f.start("old");
    const route = await f.begin("timer", { waitsFor: "timer", waitMs });
    await f.stop("old");
    await Worker.runReplayHistory({ workflowBundle: bundles.new }, await f.history(route.workflowId), route.workflowId);
    if (waitMs < 5_000) await delay(waitMs + 1_000);
    await f.start("new");
    await f.move(route.workflowId, "new");
    assert.deepEqual(await f.result(route), { build: "new" });
  });

  test(`a call whose next try is due ${when} is answered by the new build`, { timeout: 120_000 }, async (t) => {
    const f = await setUp(t);
    await f.start("old");
    const route = await f.begin("call", { waitsFor: "call", waitMs });
    await f.stop("old");
    if (waitMs < 5_000) await delay(waitMs + 1_000);
    await f.start("new");
    const moved = Date.now();
    await f.move(route.workflowId, "new");
    assert.deepEqual(await f.result(route), { build: "new", answer: { variant: "unmoved" } });
    assert.deepEqual(f.calls, [
      { build: "old", attempt: 1 },
      { build: "new", attempt: 2 },
    ]);
    t.diagnostic(`answered ${Date.now() - moved} ms after the move`);
  });
}

test("a call that was running when its worker was killed is repeated by the new build", {
  timeout: 120_000,
}, async (t) => {
  const f = await setUp(t);
  await f.start("old");
  const route = await f.begin("killed", { waitsFor: "call", waitMs: 2_500 });
  await f.stop("old");
  assert.equal(await f.takeAndDie(), 2);
  const died = Date.now();
  await f.start("new");
  await f.move(route.workflowId, "new");
  assert.deepEqual(await f.result(route), { build: "new", answer: { variant: "unmoved" } });
  t.diagnostic(`answered ${Date.now() - died} ms after the worker died; tries ${JSON.stringify(f.calls)}`);
  assert.equal(f.calls.filter(({ build }) => build === "new").length, 1);
});

test("a message that arrived while no worker ran is read by the new build", { timeout: 120_000 }, async (t) => {
  const f = await setUp(t);
  await f.start("old");
  const route = await f.begin("message", { waitsFor: "message" });
  await f.stop("old");
  await f.tell(route, "m1");
  await f.start("new");
  await f.move(route.workflowId, "new");
  assert.deepEqual(await f.result(route), { build: "new", seen: ["new:m1"] });
});

test("runs that continue as new in the middle of a wait stay on the new build", { timeout: 120_000 }, async (t) => {
  const f = await setUp(t);
  await f.start("old");
  const route = await f.begin("again", { waitsFor: "message", runsLeft: 3 });
  const runs: string[] = [];
  const nextRun = () =>
    until("the next run waits", async () => {
      const { workflowExecutionInfo: info, pendingWorkflowTask } = await f.describe(route.workflowId);
      const runId = info?.execution?.runId;
      if (!runId || runs.includes(runId) || pendingWorkflowTask || !info?.versioningInfo?.deploymentVersion) return;
      runs.push(runId);
      return runId;
    });
  await nextRun();
  await f.tell(route, "m1");
  await nextRun();
  assert.equal(await f.pinnedTo(route.workflowId), "old");
  await f.stop("old");
  await f.start("new");
  await f.move(route.workflowId, "new");
  await f.tell(route, "m2");
  assert.equal(await f.pinnedTo(route.workflowId, await nextRun()), "new");
  await f.tell(route, "m3");
  assert.equal(await f.pinnedTo(route.workflowId, await nextRun()), "new");
  await f.tell(route, "m4");
  assert.deepEqual(await f.result(route), { build: "new", seen: ["old:m1", "new:m2", "new:m3", "new:m4"] });
});

test("a parent and its open child are moved one by one, and a move can be repeated", {
  timeout: 120_000,
}, async (t) => {
  const f = await setUp(t);
  await f.start("old");
  const route = await f.begin("family", { waitsFor: "child" });
  await f.stop("old");
  await f.start("new");
  await f.move(route.workflowId, "new");
  await f.move(route.workflowId, "new");
  assert.equal(await f.pinnedTo("run/family"), "old", "the child doesn't follow by itself");
  await f.move("run/family", "new");
  assert.deepEqual(await f.result(route), { build: "new", child: { build: "new" } });
});
