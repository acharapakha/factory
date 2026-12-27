// Live test against a Temporal server from deploy/local (use a separate Compose project name):
//   COMPOSE_PROJECT_NAME=factory-temporal-live deploy/local/stack.sh up
//   TEMPORAL_ADDRESS=127.0.0.1:7233 node --test packages/platform/temporal/tests/temporal.live.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { type TestContext, test } from "node:test";
import { fileURLToPath } from "node:url";
import { implementActivity, type ProjectId, validateProjectId } from "@acharapakha/factory-contracts";
import { hostQueue } from "@acharapakha/factory-contracts/temporal";
import { Context } from "@temporalio/activity";
import { Connection, WorkflowExecutionAlreadyStartedError } from "@temporalio/client";
import { NativeConnection, Worker } from "@temporalio/worker";
import {
  buildRoute,
  bundleWorkflows,
  clientFor,
  createWorkers,
  DEPLOYMENT_NAME,
  ensureProjectNamespace,
  type InjectedSinks,
  outboxSink,
  runWorkers,
  type WorkerRegistration,
} from "../src/index.ts";
import { intake } from "./relay-fixture.ts";
import type { ObservationSinks } from "./sink-workflows.ts";

const address = process.env.TEMPORAL_ADDRESS ?? "127.0.0.1:7233";
const WAIT_MS = 30_000;

/** Fails instead of waiting forever. The timer never outlives the work. */
async function within<T>(what: string, work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} took more than ${WAIT_MS} ms`)), WAIT_MS);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

const workflowBundle = await bundleWorkflows(fileURLToPath(new URL("./live-workflows.ts", import.meta.url)));
const sinkWorkflowBundle = await bundleWorkflows(fileURLToPath(new URL("./sink-workflows.ts", import.meta.url)));
const unused = implementActivity("pipeline.recordTransition.v1", async () => {
  throw new Error("not called");
});

/** Runs the workers until the test ends, then stops them before it closes what they use. */
async function run(t: TestContext, registrations: readonly WorkerRegistration[]): Promise<Connection> {
  const client = await within("connect", Connection.connect({ address }));
  let worker: NativeConnection | undefined;
  let stopWorkers = async () => {};
  t.after(async () => {
    try {
      await within("stop workers", stopWorkers());
    } finally {
      if (worker !== undefined) await within("close worker connection", worker.close());
      await within("close client", client.close());
    }
  });
  for (const projectId of new Set(registrations.map((entry) => entry.projectId))) {
    await within("namespace", ensureProjectNamespace(client, projectId));
  }
  worker = await within("connect worker", NativeConnection.connect({ address }));
  const starting = createWorkers({ connection: worker, registrations });
  // Set before the first wait on it, so workers that come late are stopped too.
  stopWorkers = async () => {
    const group = await starting;
    const running = group.run();
    group.shutdown();
    await running;
  };
  const group = await within("create workers", starting);
  const running = group.run();
  running.catch(() => {});
  stopWorkers = async () => {
    group.shutdown();
    await running;
  };
  return client;
}

// Why: two projects can use the same local item ID, so only the namespace keeps their workflows apart.
test("two projects with the same item ID run in separate namespaces", { timeout: 120_000 }, async (t) => {
  const projects = [randomUUID() as ProjectId, randomUUID() as ProjectId];
  const connection = await run(
    t,
    projects.map((projectId) => ({ role: "control", projectId, workflowBundle, activities: [unused] })),
  );
  const items = projects.map((projectId) => ({
    client: clientFor(connection, projectId),
    route: buildRoute({ kind: "work_item", projectId, itemId: "same-item" }),
    input: { projectId, itemId: "same-item", canary: `canary of ${projectId}` },
  }));
  for (const { client, route, input } of items) await within("start", client.start(route, "WorkItemWorkflow", input));
  for (const { client, route, input } of items) assert.deepEqual(await within("result", client.result(route)), input);
});

// Why: host workers are never versioned. If Temporal withheld a pinned workflow's activities from them, no run would start.
test("an unversioned host worker runs an activity of a pinned workflow", { timeout: 120_000 }, async (t) => {
  const projectId = randomUUID() as ProjectId;
  const hostId = `host-${randomUUID().slice(0, 8)}`;
  const buildId = `build-${randomUUID().slice(0, 8)}`;
  let clientSeen: unknown = "activity did not run";
  const teardown = implementActivity("session.teardown.v1", async ({ sessionId }) => {
    try {
      clientSeen = Context.current().client;
    } catch {
      clientSeen = "refused";
    }
    return { sessionId, disposition: "removed" };
  });
  const connection = await run(t, [
    { role: "control", projectId, workflowBundle, activities: [unused], buildId },
    { role: "host", projectId, hostId, activities: [teardown] },
  ]);
  const client = clientFor(connection, projectId);

  // The server knows the version once its worker has polled.
  const deadline = Date.now() + WAIT_MS;
  for (;;) {
    try {
      await connection.withDeadline(Date.now() + 5_000, () =>
        connection.workflowService.setWorkerDeploymentCurrentVersion({
          namespace: client.namespace,
          deploymentName: DEPLOYMENT_NAME,
          buildId,
          identity: "live-test",
        }),
      );
      break;
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }

  const route = buildRoute({ kind: "run", projectId, runId: "r1" });
  const request = {
    projectId,
    runId: "r1",
    assignmentId: "t1",
    fence: { runId: "r1", attemptId: "a1", generation: 1 },
    sessionId: "x1",
  };
  const input = { projectId, runId: "r1", stageRuntime: { projectId }, queue: hostQueue(hostId), request };
  await within("start", client.start(route, "session.RunWorkflow.v1", input));
  assert.deepEqual(await within("result", client.result(route)), { sessionId: "x1", disposition: "removed" });
  assert.equal(clientSeen, "refused");

  const described = await within(
    "describe",
    connection.workflowService.describeWorkflowExecution({
      namespace: client.namespace,
      execution: { workflowId: route.workflowId },
    }),
  );
  const versioning = described.workflowExecutionInfo?.versioningInfo;
  assert.equal(versioning?.behavior, 1, "the workflow is pinned");
  assert.equal(versioning?.deploymentVersion?.buildId, buildId);
});

/** Starts a worker process's life for a new project. The test's end stops it, however the test ends. */
async function runProcess(t: TestContext) {
  const projectId = randomUUID() as ProjectId;
  const connection = await within("connect", Connection.connect({ address }));
  let running = Promise.resolve();
  let ended = true;
  const stop = async () => {
    if (!ended) process.kill(process.pid, "SIGTERM");
    await within("stop", running);
  };
  t.after(async () => {
    try {
      await stop();
    } finally {
      await within("close client", connection.close());
    }
  });
  await within("namespace", ensureProjectNamespace(connection, projectId));
  ended = false;
  running = runWorkers(address, {
    registrations: [{ role: "control", projectId, workflowBundle, activities: [unused] }],
  }).finally(() => {
    ended = true;
  });
  running.catch(() => {});
  return { projectId, connection, stop, running };
}

// Why: this is what a worker process runs. It must serve work, stop on the signal a supervisor sends, and end.
test("runWorkers serves its project until SIGTERM", { timeout: 120_000 }, async (t) => {
  const { projectId, connection, stop, running } = await runProcess(t);
  const client = clientFor(connection, projectId);
  const route = buildRoute({ kind: "work_item", projectId, itemId: "i1" });
  const input = { projectId, itemId: "i1", canary: "served" };
  await within("start", client.start(route, "WorkItemWorkflow", input));
  assert.deepEqual(await within("result", Promise.race([client.result(route), running])), input);
  await stop();
});

// Why: the SDK takes over the signal before its workers run. If it dropped an early one, the process would never stop.
test("runWorkers stops on a SIGTERM that comes while it starts", { timeout: 120_000 }, async (t) => {
  const { stop } = await runProcess(t);
  await stop();
});

// The sender died before recording success. A new client must see the intake after closure.
test("a lost intake acknowledgement survives a client restart and neither start path reopens the item", {
  timeout: 120_000,
}, async (t) => {
  const projectId = randomUUID();
  assert.ok(validateProjectId(projectId));
  const connection = await run(t, [{ role: "control", projectId, workflowBundle, activities: [unused] }]);
  const row = intake(projectId);
  const route = buildRoute({ kind: "work_item", projectId, itemId: row.target });
  const client = clientFor(connection, projectId);
  assert.equal(await within("missing workflow", outboxSink(client).check(row)), "absent");
  assert.equal(await within("intake", outboxSink(client).dispatch(row)), "delivered");
  const { start } = row.preconditions;
  const recovered = outboxSink(clientFor(connection, projectId));
  assert.equal(await within("reconcile", recovered.check(row)), "duplicate");
  const commandKey = randomUUID();
  const update = {
    id: randomUUID(),
    target: row.target,
    contract: "urn:factory:pipeline:OwnerCommand:1",
    dedupeKey: commandKey,
    preconditions: {},
    payload: { commandKey, projectId, itemId: row.target, variant: "pause" },
  };
  await within("update", recovered.dispatch(update));
  assert.deepEqual(await within("completion", client.result(route)), {
    input: start,
    received: [row.payload],
    updates: 1,
  });
  const afterClose = outboxSink(clientFor(connection, projectId));
  assert.deepEqual(await within("recover completed Update", afterClose.check(update)), {
    variant: "applied",
    operationRef: commandKey,
  });
  assert.equal(await within("recover closed intake", afterClose.check(row)), "duplicate");
  await assert.rejects(client.start(route, "WorkItemWorkflow", start), WorkflowExecutionAlreadyStartedError);
  const late = { ...row, id: randomUUID(), dedupeKey: "late", payload: { ...row.payload, intakeId: "late" } };
  assert.equal(await within("late intake", afterClose.dispatch(late)), "target_rejected");
  assert.equal(await within("check late intake", afterClose.check(late)), "target_rejected");
  const { history } = await connection.workflowService.getWorkflowExecutionHistory({
    namespace: client.namespace,
    execution: { workflowId: route.workflowId },
  });
  assert.equal(history?.events?.filter((e) => e.workflowExecutionSignaledEventAttributes).length, 1);
});

// Why: an open workflow started before sinks existed must replay on a control worker with sinks and emit only new live observations.
test("an already-running workflow replays on a control worker with sinks and emits live observations", {
  timeout: 120_000,
}, async (t) => {
  const projectId = randomUUID() as ProjectId;
  const hostId = `host-${randomUUID().slice(0, 8)}`;
  const client = await within("connect", Connection.connect({ address }));
  t.after(async () => {
    await within("close client", client.close());
  });
  await within("namespace", ensureProjectNamespace(client, projectId));

  const startWorkers = async (registrations: readonly WorkerRegistration[]) => {
    const connection = await within("connect worker", NativeConnection.connect({ address }));
    const group = await within("create workers", createWorkers({ connection, registrations }));
    const running = group.run();
    running.catch(() => {});
    return {
      async stop() {
        try {
          group.shutdown();
          await within("stop workers", running);
        } finally {
          await within("close worker connection", connection.close());
        }
      },
    };
  };

  let active = await startWorkers([{ role: "control", projectId, workflowBundle, activities: [unused] }]);
  t.after(async () => {
    await active.stop();
  });

  const projectClient = clientFor(client, projectId);
  const route = buildRoute({ kind: "run", projectId, runId: "r1" });
  const request = {
    projectId,
    runId: "r1",
    assignmentId: "t1",
    fence: { runId: "r1", attemptId: "a1", generation: 1 },
    sessionId: "x1",
  };
  await within(
    "start",
    projectClient.start(route, "session.RunWorkflow.v1", {
      projectId,
      runId: "r1",
      stageRuntime: { projectId },
      queue: hostQueue(hostId),
      request,
    }),
  );

  const deadline = Date.now() + WAIT_MS;
  for (;;) {
    const { history } = await within(
      "history",
      client.workflowService.getWorkflowExecutionHistory({
        namespace: projectClient.namespace,
        execution: { workflowId: route.workflowId },
      }),
    );
    if (history?.events?.some((event) => event.activityTaskScheduledEventAttributes)) break;
    if (Date.now() > deadline) throw new Error("activity was not scheduled");
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  await active.stop();
  const seen: { namespace: string; workflowId: string; workflowType: string; step: string }[] = [];
  const sinks: InjectedSinks<ObservationSinks> = {
    observations: {
      record: {
        fn(info, step) {
          seen.push({
            namespace: info.namespace,
            workflowId: info.workflowId,
            workflowType: info.workflowType,
            step,
          });
        },
      },
    },
  };
  const teardown = implementActivity("session.teardown.v1", async ({ sessionId }) => ({
    sessionId,
    disposition: "removed",
  }));
  active = await startWorkers([
    { role: "control", projectId, workflowBundle: sinkWorkflowBundle, activities: [unused], sinks },
    { role: "host", projectId, hostId, activities: [teardown] },
  ]);

  assert.deepEqual(await within("result", projectClient.result(route)), { sessionId: "x1", disposition: "removed" });
  assert.deepEqual(seen, [
    {
      namespace: projectClient.namespace,
      workflowId: route.workflowId,
      workflowType: "session.RunWorkflow.v1",
      step: "after",
    },
  ]);

  const { history } = await within(
    "completed history",
    client.workflowService.getWorkflowExecutionHistory({
      namespace: projectClient.namespace,
      execution: { workflowId: route.workflowId },
    }),
  );
  await within("replay", Worker.runReplayHistory({ workflowBundle: sinkWorkflowBundle }, history, route.workflowId));
});
