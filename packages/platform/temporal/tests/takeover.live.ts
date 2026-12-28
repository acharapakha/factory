// Live test against a Temporal server from deploy/local, see temporal.live.ts for how to start one:
//   TEMPORAL_ADDRESS=127.0.0.1:7233 node --test packages/platform/temporal/tests/takeover.live.ts
//
// Why: every version of the factory is a build of its own, and an open workflow is pinned to the build it began on.
// An update may keep tickets open only if the server really hands such a workflow, and all it waits for, to another build.

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, type TestContext, test } from "node:test";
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
const STARTED = 2;

const millis = (time: { seconds?: unknown; nanos?: number | null } | null | undefined) =>
  time ? Number(time.seconds) * 1000 + (time.nanos ?? 0) / 1e6 : 0;

async function until<T>(what: string, read: () => Promise<T | undefined>, ms = 60_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const found = await read();
    if (found !== undefined) return found;
    if (Date.now() > end) throw new Error(`${what}: not within ${ms} ms`);
    await delay(200);
  }
}

/** Fails instead of waiting for ever, so that one stuck step can't keep the cleanup from the next. */
async function within<T>(what: string, work: Promise<T>, ms = 20_000): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} took more than ${ms} ms`)), ms);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

// A worker that doesn't stop keeps the process alive. This timer alone doesn't, so it only fires then.
after(() => {
  setTimeout(() => {
    console.error("a worker is still running after the last test");
    process.exit(1);
  }, 15_000).unref();
});

async function setUp(t: TestContext) {
  const projectId = randomUUID() as ProjectId;
  const connection = await Connection.connect({ address });
  const client = clientFor(connection, projectId);
  const { namespace } = client;
  const running = new Map<Build, () => Promise<void>>();
  const begun: string[] = [];
  const stop = async (build: Build) => running.get(build)?.();
  // Registered first, so that a failed setup leaves nothing behind either.
  t.after(async () => {
    try {
      // One that has ended is refused, which is fine.
      const ends = begun.map((workflowId) =>
        connection.workflowService
          .terminateWorkflowExecution({ namespace, workflowExecution: { workflowId }, identity: "live-test" })
          .catch(() => {}),
      );
      await within("end the workflows", Promise.all(ends));
    } finally {
      try {
        await Promise.all([...running.keys()].map(stop));
      } finally {
        await within("close the client", connection.close());
      }
    }
  });
  const service = connection.workflowService;
  await ensureProjectNamespace(connection, projectId);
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
    }).catch(async (error) => {
      await within("close the worker's connection", native.close()).catch(() => {});
      throw error;
    });
    const ended = group.run();
    ended.catch(() => {});
    running.set(build, async () => {
      running.delete(build);
      try {
        group.shutdown();
        await within("stop the worker", ended);
      } finally {
        await within("close the worker's connection", native.close());
      }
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
  const item = (itemId: string) => buildRoute({ kind: "work_item", projectId, itemId });
  const describe = (workflowId: string, runId?: string) =>
    service.describeWorkflowExecution({ namespace, execution: { workflowId, ...(runId ? { runId } : {}) } });
  const history = async (workflowId: string) =>
    (await service.getWorkflowExecutionHistory({ namespace, execution: { workflowId } })).history;
  /** The build that a pinned workflow is routed to: an override counts before what its last worker recorded. */
  async function pinnedTo(workflowId: string, runId?: string) {
    const info = (await describe(workflowId, runId)).workflowExecutionInfo?.versioningInfo;
    const override = info?.versioningOverride?.pinned;
    if (override) return override.version?.buildId;
    assert.equal(info?.behavior, PINNED, "the workflow is pinned");
    return info?.deploymentVersion?.buildId;
  }
  const move = async (workflowId: string, build: Build) => {
    const runId = (await describe(workflowId)).workflowExecutionInfo?.execution?.runId;
    assert.ok(runId);
    // What an update checks first: the recorded history fits the new code.
    await Worker.runReplayHistory({ workflowBundle: bundles[build] }, await history(workflowId), workflowId);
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
    begun.push(route.workflowId, `run/${itemId}`);
    await client.start(route, "WorkItemWorkflow", { projectId, itemId, ...waits });
    await until(`${itemId} waits`, async () => {
      const described = await describe(route.workflowId);
      const pending = described.pendingActivities?.[0];
      const waiting =
        waits.waitsFor === "call"
          ? (pending?.attempt ?? 0) > 1
          : waits.waitsFor === "child"
            ? described.pendingChildren?.[0]?.runId
            : described.workflowExecutionInfo?.versioningInfo?.deploymentVersion && !described.pendingWorkflowTask;
      return waiting ? true : undefined;
    });
    if (waits.waitsFor === "child") {
      await until("the child waits on its timer", async () =>
        (await history(`run/${itemId}`))?.events?.some((event) => event.timerStartedEventAttributes) ? true : undefined,
      );
      assert.equal(await pinnedTo(`run/${itemId}`), "old");
    }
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
      timer = setTimeout(() => reject(new Error(`${route.workflowId} did not end`)), 60_000);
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
  await until("the timer fired and its task waits", async () => {
    const fired = (await f.history(route.workflowId))?.events?.some((event) => event.timerFiredEventAttributes);
    return fired && (await f.describe(route.workflowId)).pendingWorkflowTask ? true : undefined;
  });
  await delay(5_000);
  assert.ok((await f.describe(route.workflowId)).pendingWorkflowTask, "no worker takes the task");
  assert.equal((await f.describe(route.workflowId)).workflowExecutionInfo?.status, 1, "it is still open");
  assert.equal(await f.pinnedTo(route.workflowId), "old");
  await f.move(route.workflowId, "new");
  assert.deepEqual(await f.result(route), { build: "new" });
});

for (const [when, waitMs] of [
  ["before the move, while no worker ran", 1_500],
  ["after the move", 25_000],
] as const) {
  test(`a timer that fires ${when} goes on in the new build`, { timeout: 120_000 }, async (t) => {
    const f = await setUp(t);
    await f.start("old");
    const route = await f.begin("timer", { waitsFor: "timer", waitMs });
    await f.stop("old");
    if (waitMs < 5_000) await delay(waitMs + 1_000);
    await f.start("new");
    await f.move(route.workflowId, "new");
    assert.deepEqual(await f.result(route), { build: "new" });
    const events = (await f.history(route.workflowId))?.events ?? [];
    const timer = events.find((event) => event.timerStartedEventAttributes)?.eventId?.toString();
    const order = events.flatMap((event) =>
      event.timerFiredEventAttributes?.startedEventId?.toString() === timer
        ? ["fired"]
        : event.workflowExecutionOptionsUpdatedEventAttributes
          ? ["moved"]
          : [],
    );
    assert.deepEqual(order, waitMs < 5_000 ? ["fired", "moved"] : ["moved", "fired"]);
  });

  test(`a call whose next try is due ${when} is answered by the new build`, { timeout: 120_000 }, async (t) => {
    const f = await setUp(t);
    await f.start("old");
    const route = await f.begin("call", { waitsFor: "call", waitMs });
    await f.stop("old");
    if (waitMs < 5_000) await delay(waitMs + 1_000);
    await f.start("new");
    const due = millis((await f.describe(route.workflowId)).pendingActivities?.[0]?.nextAttemptScheduleTime);
    const moved = Date.now();
    await f.move(route.workflowId, "new");
    assert.deepEqual(await f.result(route), { build: "new", answer: { variant: "unmoved" } });
    assert.deepEqual(f.calls, [
      { build: "old", attempt: 1 },
      { build: "new", attempt: 2 },
    ]);
    const override = (await f.history(route.workflowId))?.events?.find(
      (event) => event.workflowExecutionOptionsUpdatedEventAttributes,
    );
    assert.ok(override?.eventTime, "the history shows the move");
    // A try that is due already has no next time any more.
    assert.equal(due > millis(override.eventTime), waitMs > 5_000, "the try was due on this side of the move");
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
  const [call] = (await f.describe(route.workflowId)).pendingActivities ?? [];
  assert.deepEqual([call?.state, call?.attempt], [STARTED, 2], "the server still waited for the killed worker");
  assert.deepEqual(await f.result(route), { build: "new", answer: { variant: "unmoved" } });
  t.diagnostic(`answered ${Date.now() - died} ms after the worker died`);
  assert.deepEqual(f.calls, [
    { build: "old", attempt: 1 },
    { build: "new", attempt: 3 },
  ]);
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
      if (!runId || runs.includes(runId) || pendingWorkflowTask) return;
      // A run that continued has no task for a moment. A replay of a history with only its start never ends.
      const events = (await f.history(route.workflowId))?.events;
      if (!events?.some((event) => event.workflowTaskCompletedEventAttributes)) return;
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
