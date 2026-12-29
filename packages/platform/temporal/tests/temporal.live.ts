// Live test against a Temporal server from deploy/local (use a separate Compose project name):
//   COMPOSE_PROJECT_NAME=factory-temporal-live deploy/local/stack.sh up
//   TEMPORAL_ADDRESS=127.0.0.1:7233 node --test packages/platform/temporal/tests/temporal.live.ts

import { afterEach, expect, mock, onTestFinished, spyOn, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { implementActivity, type ProjectId, validateProjectId } from "@acharapakha/factory-contracts";
import { hostQueue } from "@acharapakha/factory-contracts/temporal";
import { Context } from "@temporalio/activity";
import { Client, Connection, WorkflowExecutionAlreadyStartedError, WorkflowNotFoundError } from "@temporalio/client";
import { DefaultLogger, NativeConnection } from "@temporalio/worker";
import {
  buildRoute,
  bundleWorkflows,
  clientFor,
  createWorkers,
  DEPLOYMENT_NAME,
  ensureProjectNamespace,
  type InjectedSinks,
  inspectTemporal,
  outboxSink,
  runWorkers,
  type WorkerRegistration,
} from "../src/index.ts";
import { intake } from "./relay-fixture.ts";
import type { ObservationSinks } from "./sink-workflows.ts";

afterEach(() => {
  mock.restore();
});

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
async function run(registrations: readonly WorkerRegistration[], cleanup?: (connection: Connection) => Promise<void>) {
  const client = await within("connect", Connection.connect({ address }));
  let worker: NativeConnection | undefined;
  let stopWorkers = async () => {};
  let stopping: Promise<void> | undefined;
  const stop = () => (stopping ??= within("stop workers", stopWorkers()));
  onTestFinished(async () => {
    try {
      try {
        if (cleanup) await within("clean up workflows", cleanup(client));
      } finally {
        await stop();
      }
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
    const group = await starting.catch(() => undefined);
    if (!group) return;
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
  return { connection: client, stop };
}

// Why: two projects can use the same local item ID, so only the namespace keeps their workflows apart.
test("two projects with the same item ID run in separate namespaces", async () => {
  const projects = [randomUUID() as ProjectId, randomUUID() as ProjectId];
  const { connection } = await run(
    projects.map((projectId) => ({ role: "control", projectId, workflowBundle, activities: [unused] })),
  );
  const items = projects.map((projectId) => ({
    client: clientFor(connection, projectId),
    route: buildRoute({ kind: "work_item", projectId, itemId: "same-item" }),
    input: { projectId, itemId: "same-item", canary: `canary of ${projectId}` },
  }));
  for (const { client, route, input } of items) await within("start", client.start(route, "WorkItemWorkflow", input));
  for (const { client, route, input } of items)
    expect(await within("result", client.result(route))).toStrictEqual(input);
}, 120_000);

function runInput(projectId: ProjectId, hostId: string) {
  const request = {
    projectId,
    runId: "r1",
    assignmentId: "t1",
    fence: { runId: "r1", attemptId: "a1", generation: 1 },
    sessionId: "x1",
  };
  return { projectId, runId: "r1", stageRuntime: { projectId }, queue: hostQueue(hostId), request };
}

// Why: host workers are never versioned. If Temporal withheld a pinned workflow's activities from them, no run would start.
test("an unversioned host worker runs an activity of a pinned workflow", async () => {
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
  const { connection } = await run([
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
  const input = runInput(projectId, hostId);
  await within("start", client.start(route, "session.RunWorkflow.v1", input));
  expect(await within("result", client.result(route))).toStrictEqual({ sessionId: "x1", disposition: "removed" });
  if (clientSeen !== "refused") expect.unreachable();

  const described = await within(
    "describe",
    connection.workflowService.describeWorkflowExecution({
      namespace: client.namespace,
      execution: { workflowId: route.workflowId },
    }),
  );
  const versioning = described.workflowExecutionInfo?.versioningInfo;
  expect(versioning?.behavior, "the workflow is pinned").toBe(1);
  if (versioning?.deploymentVersion?.buildId !== buildId) expect.unreachable();
}, 120_000);

/** Starts a worker process's life for a new project. The test's end stops it, however the test ends. */
async function runProcess() {
  const projectId = randomUUID() as ProjectId;
  const connection = await within("connect", Connection.connect({ address }));
  let running = Promise.resolve();
  let ended = true;
  const stop = async () => {
    if (!ended) process.kill(process.pid, "SIGTERM");
    await within("stop", running);
  };
  onTestFinished(async () => {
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
test("runWorkers serves its project until SIGTERM", async () => {
  const { projectId, connection, stop, running } = await runProcess();
  const client = clientFor(connection, projectId);
  const route = buildRoute({ kind: "work_item", projectId, itemId: "i1" });
  const input = { projectId, itemId: "i1", canary: "served" };
  await within("start", client.start(route, "WorkItemWorkflow", input));
  expect(await within("result", Promise.race([client.result(route), running]))).toStrictEqual(input);
  await stop();
}, 120_000);

// Why: the SDK takes over the signal before its workers run. If it dropped an early one, the process would never stop.
test("runWorkers stops on a SIGTERM that comes while it starts", async () => {
  const { stop } = await runProcess();
  await stop();
}, 120_000);

// The sender died before recording success. A new client must see the intake after closure.
test("a lost intake acknowledgement survives a client restart and neither start path reopens the item", async () => {
  const projectId = randomUUID();
  if (!validateProjectId(projectId)) expect.unreachable();
  const { connection } = await run([{ role: "control", projectId, workflowBundle, activities: [unused] }]);
  const row = intake(projectId);
  const route = buildRoute({ kind: "work_item", projectId, itemId: row.target });
  const client = clientFor(connection, projectId);
  expect(await within("missing workflow", outboxSink(client).check(row))).toBe("absent");
  expect(await within("intake", outboxSink(client).dispatch(row))).toBe("delivered");
  const { start } = row.preconditions;
  const recovered = outboxSink(clientFor(connection, projectId));
  expect(await within("reconcile", recovered.check(row))).toBe("duplicate");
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
  expect(await within("completion", client.result(route))).toStrictEqual({
    input: start,
    received: [row.payload],
    updates: 1,
  });
  const afterClose = outboxSink(clientFor(connection, projectId));
  expect(await within("recover completed Update", afterClose.check(update))).toStrictEqual({
    variant: "applied",
    operationRef: commandKey,
  });
  expect(await within("recover closed intake", afterClose.check(row))).toBe("duplicate");
  await expect(client.start(route, "WorkItemWorkflow", start)).rejects.toThrow(WorkflowExecutionAlreadyStartedError);
  const late = { ...row, id: randomUUID(), dedupeKey: "late", payload: { ...row.payload, intakeId: "late" } };
  expect(await within("late intake", afterClose.dispatch(late))).toBe("target_rejected");
  expect(await within("check late intake", afterClose.check(late))).toBe("target_rejected");
  const { history } = await connection.workflowService.getWorkflowExecutionHistory({
    namespace: client.namespace,
    execution: { workflowId: route.workflowId },
  });
  if (history?.events?.filter((e) => e.workflowExecutionSignaledEventAttributes).length !== 1) expect.unreachable();
}, 120_000);

// Why: recovery, backup and restore inspection rely on real Temporal visibility pagination, namespace errors and
// continue-as-new histories for both running and closed workflows, while staying strictly read-only.
test("inspectTemporal paginates live running workflows, reads running and closed histories across continue-as-new, and reports a missing namespace", async () => {
  const projectId = randomUUID() as ProjectId;
  const missingProjectId = randomUUID() as ProjectId;
  const openParentRoute = buildRoute({ kind: "work_item", projectId, itemId: "open-parent" });
  const openChildRoute = buildRoute({ kind: "run", projectId, runId: "child-open" });
  const openExtraRoute = buildRoute({ kind: "work_item", projectId, itemId: "open-extra" });
  const closedParentRoute = buildRoute({ kind: "work_item", projectId, itemId: "closed-parent" });
  const closedChildRoute = buildRoute({ kind: "run", projectId, runId: "child-closed" });
  const absentRoute = buildRoute({ kind: "work_item", projectId, itemId: "never-started" });
  const missingNsRoute = buildRoute({ kind: "work_item", projectId: missingProjectId, itemId: "never-started" });

  const { connection } = await run(
    [{ role: "control", projectId, workflowBundle, activities: [unused] }],
    async (connection) => {
      const { workflow } = new Client({ connection, namespace: openParentRoute.namespace });
      for (const { workflowId } of [openParentRoute, openChildRoute, openExtraRoute]) {
        const handle = workflow.getHandle(workflowId);
        try {
          await handle.terminate();
          if ((await handle.describe()).status.name !== "TERMINATED") expect.unreachable();
        } catch (error) {
          if (!(error instanceof WorkflowNotFoundError)) throw error;
        }
      }
    },
  );
  const client = clientFor(connection, projectId);

  await within(
    "start closed parent",
    client.start(closedParentRoute, "WorkItemWorkflow", {
      projectId,
      itemId: "closed-parent",
      childRunId: "child-closed",
      continueOnce: true,
      holdOpen: false,
    }),
  );
  expect(await within("closed parent result", client.result(closedParentRoute))).toStrictEqual({
    itemId: "closed-parent",
    state: "done",
  });

  const startedOpenParent = await within(
    "start open parent",
    client.start(openParentRoute, "WorkItemWorkflow", {
      projectId,
      itemId: "open-parent",
      childRunId: "child-open",
      continueOnce: true,
      holdOpen: true,
    }),
  );
  await within(
    "start open extra",
    client.start(openExtraRoute, "WorkItemWorkflow", {
      projectId,
      itemId: "open-extra",
      holdOpen: true,
    }),
  );

  // Wait for open-parent to finish continuing as new and for visibility to index all three running workflows.
  const deadline = Date.now() + WAIT_MS;
  for (;;) {
    const { executions } = await connection.workflowService.listWorkflowExecutions({
      namespace: client.namespace,
      query: 'ExecutionStatus = "Running"',
    });
    if (
      executions?.length === 3 &&
      executions.some(
        ({ execution }) =>
          execution?.workflowId === openParentRoute.workflowId &&
          execution.runId !== startedOpenParent.firstExecutionRunId,
      )
    )
      break;
    if (!(Date.now() < deadline)) expect.unreachable("running workflows were not indexed");
    await new Promise((resolve) => setTimeout(resolve, 200));
  }

  const [registered, missing] = await within(
    "paginated read-only inspection",
    inspectTemporal(
      address,
      [
        {
          projectId,
          routes: [openParentRoute, openChildRoute, closedParentRoute, closedChildRoute, absentRoute],
        },
        { projectId: missingProjectId, routes: [missingNsRoute] },
      ],
      { pageSize: 2 },
    ),
  );
  if (registered?.state !== "registered") expect.unreachable();
  if (registered.projectId !== projectId) expect.unreachable();
  expect(registered.namespace).toBe(`proj-${projectId}`);
  expect(
    registered.running
      .map(({ workflowId, target }) => ({ workflowId, target }))
      .sort((a, b) => a.workflowId.localeCompare(b.workflowId)),
  ).toStrictEqual([
    { workflowId: "run/child-open", target: { kind: "run", id: "child-open" } },
    { workflowId: "wi/open-extra", target: { kind: "work_item", id: "open-extra" } },
    { workflowId: "wi/open-parent", target: { kind: "work_item", id: "open-parent" } },
  ]);

  const byId = new Map(registered.workflows.map((entry) => [entry.route.workflowId, entry]));
  const openParent = byId.get("wi/open-parent")?.presence;
  if (openParent?.state !== "open") expect.unreachable();
  if (openParent.status !== "RUNNING") expect.unreachable();
  if (openParent.type !== "WorkItemWorkflow") expect.unreachable();
  if (openParent.taskQueue !== "control") expect.unreachable();
  expect(openParent.started).toStrictEqual(["run/child-open"]);

  const openChild = byId.get("run/child-open")?.presence;
  if (openChild?.state !== "open") expect.unreachable();
  if (openChild.status !== "RUNNING") expect.unreachable();
  if (openChild.type !== "session.RunWorkflow.v1") expect.unreachable();
  expect(openChild.started).toStrictEqual([]);

  const closedParent = byId.get("wi/closed-parent")?.presence;
  if (closedParent?.state !== "closed") expect.unreachable();
  if (closedParent.status !== "COMPLETED") expect.unreachable();
  if (closedParent.type !== "WorkItemWorkflow") expect.unreachable();
  if (closedParent.taskQueue !== "control") expect.unreachable();
  expect(closedParent.started).toStrictEqual(["run/child-closed"]);

  const closedChild = byId.get("run/child-closed")?.presence;
  if (closedChild?.state !== "closed") expect.unreachable();
  if (closedChild.status !== "COMPLETED") expect.unreachable();
  if (closedChild.type !== "session.RunWorkflow.v1") expect.unreachable();
  expect(closedChild.started).toStrictEqual([]);

  expect(byId.get("wi/never-started")?.presence).toStrictEqual({ state: "missing" });
  expect(missing).toStrictEqual({
    projectId: missingProjectId,
    namespace: `proj-${missingProjectId}`,
    state: "missing_namespace",
  });
}, 120_000);

// Why: the SDK can refuse a sink after the worker connection has opened.
test("a failed worker start still closes its connection", async () => {
  const close = spyOn(NativeConnection.prototype, "close");
  const projectId = randomUUID() as ProjectId;
  const sinks = { __temporal_reserved: { record: { fn() {} } } };
  await expect(run([{ role: "control", projectId, workflowBundle, activities: [unused], sinks }])).rejects.toThrow(
    /Cannot use sink name/,
  );
  onTestFinished(() => expect(close.mock.calls.length).toBe(1));
});

// Why: replay checks commands but does not compare the returned payload. Finish real runs after takeover.
for (const mode of ["without sinks", "disabled", "recording", "throwing"]) {
  test(`control takeover preserves the result (${mode})`, async () => {
    const log = spyOn(DefaultLogger.prototype, "log");
    const projectId = randomUUID() as ProjectId;
    const hostId = "h1";
    const control = { role: "control", projectId, workflowBundle, activities: [unused] } as const;
    const { connection, stop } = await run([control]);
    const client = clientFor(connection, projectId);
    const route = buildRoute({ kind: "run", projectId, runId: "r1" });
    const input = runInput(projectId, hostId);
    await within("start", client.start(route, "session.RunWorkflow.v1", input));

    // No host polls until the old worker has scheduled the activity and stopped.
    const deadline = Date.now() + WAIT_MS;
    for (;;) {
      const { history } = await within(
        "history",
        connection.workflowService.getWorkflowExecutionHistory({
          namespace: client.namespace,
          execution: { workflowId: route.workflowId },
        }),
      );
      if (history?.events?.some((event) => event.activityTaskScheduledEventAttributes)) break;
      if (Date.now() > deadline) throw new Error("activity was not scheduled");
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    await stop();

    const seen: string[] = [];
    const sinks: InjectedSinks<ObservationSinks> = {
      observations: {
        record: {
          fn(info, step) {
            if (mode === "disabled") return;
            seen.push(`${info.namespace}:${info.workflowId}:${step}`);
            if (mode === "throwing") throw new Error("private");
          },
        },
      },
    };
    const teardown = implementActivity("session.teardown.v1", async ({ sessionId }) => ({
      sessionId,
      disposition: "removed",
    }));
    await run([
      mode === "without sinks" ? control : { ...control, workflowBundle: sinkWorkflowBundle, sinks },
      { role: "host", projectId, hostId, activities: [teardown] },
    ]);
    expect(await within("result", client.result(route))).toStrictEqual({ sessionId: "x1", disposition: "removed" });
    const recording = mode === "recording" || mode === "throwing";
    expect(seen).toStrictEqual(recording ? [`${client.namespace}:${route.workflowId}:after`] : []);
    expect(log.mock.calls.filter(({ arguments: [level] }) => level === "ERROR")).toStrictEqual([]);
  }, 120_000);
}
