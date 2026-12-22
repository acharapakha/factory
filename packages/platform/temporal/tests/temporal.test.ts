import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { implementActivity, type ProjectId } from "@acharapakha/factory-contracts";
import { CONTROL_QUEUE, hostQueue } from "@acharapakha/factory-contracts/temporal";
import {
  assertNamespaceMode,
  buildRoute,
  clientFor,
  createActivityGuardInterceptor,
  createWorkers,
  DispatchContractError,
  dispatchSink,
  humanStepWorkflowId,
  type ProjectTemporalClient,
  projectNamespace,
  RouteMismatchError,
  reconcilerWorkflowId,
  runWorkflowId,
  type TemporalClientAdapter,
  verifyRoute,
  type WorkerFactory,
  type WorkflowRoute,
  workItemWorkflowId,
} from "../src/index.ts";

const P1 = "11111111-aaaa-4111-8111-111111111111" as ProjectId;
const P2 = "22222222-bbbb-4222-8222-222222222222" as ProjectId;

describe("platform-temporal routing and mode checks", () => {
  // Why: shared mode is deferred; starting with it must fail closed with a clear message.
  test("refuses shared namespace mode and unknown modes", () => {
    assert.equal(assertNamespaceMode("per_project"), "per_project");
    assert.throws(() => assertNamespaceMode("shared"), /shared.*not supported/i);
    assert.throws(() => assertNamespaceMode("other"), /namespace_mode/i);
  });

  // Why: route fields must follow proj-<projectId>, local workflow IDs, and canonical queues with no fallback.
  test("derives per-project namespace, workflow IDs, and immutable routes", () => {
    assert.equal(projectNamespace(P1), `proj-${P1}`);
    assert.equal(workItemWorkflowId("item-1"), "wi/item-1");
    assert.equal(runWorkflowId("run-1"), "run/run-1");
    assert.equal(humanStepWorkflowId("step-1"), "hs/step-1");
    assert.equal(reconcilerWorkflowId(P1), `reconciler/${P1}`);

    const route = buildRoute({ kind: "work_item", projectId: P1, itemId: "item-1" });
    assert.deepEqual(route, {
      mode: "per_project",
      projectId: P1,
      namespace: `proj-${P1}`,
      workflowId: "wi/item-1",
      taskQueue: CONTROL_QUEUE,
      itemId: "item-1",
    });

    const hostRoute = buildRoute({ kind: "run", projectId: P1, runId: "run-1", hostId: "mac-1" });
    assert.equal(hostRoute.taskQueue, hostQueue("mac-1"));
    assert.equal(hostRoute.workflowId, "run/run-1");

    assert.throws(() => projectNamespace("bad/id"), RouteMismatchError);
    assert.throws(() => workItemWorkflowId("../escape"), RouteMismatchError);
    assert.throws(() => buildRoute({ kind: "work_item", projectId: P1, itemId: "item-1", mode: "shared" }), /shared/i);
  });

  // Why: every operation must compare project, namespace, queue and IDs and refuse mismatches before any call.
  test("verifyRoute refuses namespace, project, queue, workflowId and payload ID mismatches", () => {
    const route = buildRoute({ kind: "work_item", projectId: P1, itemId: "item-1" });
    assert.doesNotThrow(() =>
      verifyRoute(route, {
        projectId: P1,
        namespace: `proj-${P1}`,
        taskQueue: CONTROL_QUEUE,
        workflowId: "wi/item-1",
        payload: { projectId: P1, itemId: "item-1" },
      }),
    );

    // Wrong project
    assert.throws(() => verifyRoute(route, { projectId: P2 }), RouteMismatchError);
    // Fallback / wrong namespace
    assert.throws(() => verifyRoute({ ...route, namespace: "default" }, { projectId: P1 }), RouteMismatchError);
    // Wrong queue
    assert.throws(() => verifyRoute(route, { projectId: P1, taskQueue: hostQueue("h1") }), RouteMismatchError);
    // Wrong workflow ID
    assert.throws(() => verifyRoute(route, { projectId: P1, workflowId: "wi/item-2" }), RouteMismatchError);
    // Payload carries another project or item ID
    assert.throws(
      () => verifyRoute(route, { projectId: P1, payload: { projectId: P2, itemId: "item-1" } }),
      RouteMismatchError,
    );
    assert.throws(
      () => verifyRoute(route, { projectId: P1, payload: { projectId: P1, itemId: "item-2" } }),
      RouteMismatchError,
    );
  });
});

describe("platform-temporal clientFor and dispatchSink", () => {
  function recordingAdapter(): { adapter: TemporalClientAdapter; calls: unknown[] } {
    const calls: unknown[] = [];
    const adapter: TemporalClientAdapter = {
      async start(params) {
        calls.push({ op: "start", ...params });
        return { workflowId: params.workflowId, firstExecutionRunId: "run-exec-1" };
      },
      async signal(params) {
        calls.push({ op: "signal", ...params });
      },
      async signalWithStart(params) {
        calls.push({ op: "signalWithStart", ...params });
        return { workflowId: params.workflowId, firstExecutionRunId: "run-exec-1" };
      },
      async update(params) {
        calls.push({ op: "update", ...params });
        return { ok: true };
      },
      async describe(params) {
        calls.push({ op: "describe", ...params });
        return { status: "RUNNING" };
      },
      async result(params) {
        calls.push({ op: "result", ...params });
        return { done: true };
      },
    };
    return { adapter, calls };
  }

  // Why: clientFor must refuse cross-project routes and payload mismatches before contacting Temporal.
  test("clientFor pins namespace and blocks mismatched routes before any adapter call", async () => {
    const { adapter, calls } = recordingAdapter();
    const client = clientFor(adapter, P1);
    assert.equal(client.projectId, P1);
    assert.equal(client.namespace, `proj-${P1}`);

    const p2Route = buildRoute({ kind: "work_item", projectId: P2, itemId: "item-1" });
    await assert.rejects(
      () =>
        client.signal(p2Route, "pipeline.migrationRequired.v1", { projectId: P2, itemId: "item-1", targetBuild: "b2" }),
      RouteMismatchError,
    );
    assert.equal(calls.length, 0);

    // Same project route, but payload carries wrong itemId
    const p1Route = buildRoute({ kind: "work_item", projectId: P1, itemId: "item-1" });
    await assert.rejects(
      () =>
        client.signal(p1Route, "pipeline.migrationRequired.v1", {
          projectId: P1,
          itemId: "item-other",
          targetBuild: "b2",
        }),
      RouteMismatchError,
    );
    assert.equal(calls.length, 0);
  });

  // Why: dispatchSink must accept only declared contracts with valid stored inputs; bad inputs are never sent.
  test("dispatchSink validates declared contracts and rejects undeclared or invalid inputs before sending", async () => {
    const { adapter, calls } = recordingAdapter();
    const clients = new Map<string, ProjectTemporalClient>([[P1, clientFor(adapter, P1)]]);
    const sink = dispatchSink((projectId) => {
      const c = clients.get(projectId);
      if (c === undefined) throw new Error(`no client for ${projectId}`);
      return c;
    });

    const route = buildRoute({ kind: "work_item", projectId: P1, itemId: "item-1" });

    // Valid declared signal: pipeline.migrationRequired.v1
    const validSignal = {
      projectId: P1,
      itemId: "item-1",
      targetBuild: "build-2",
      reason: "retiring build-1",
      requestedAt: "2026-12-22T10:00:00.000Z",
    };
    // Invalid signal payload (missing required fields / wrong shape)
    await assert.rejects(
      () =>
        sink.dispatch({
          kind: "signal",
          route,
          signal: "pipeline.migrationRequired.v1",
          payload: { projectId: P1, badField: true },
        }),
      DispatchContractError,
    );
    assert.equal(calls.length, 0);

    // Undeclared signal name
    await assert.rejects(
      () =>
        sink.dispatch({
          kind: "signal",
          route,
          signal: "undeclared.signal.v1" as never,
          payload: validSignal,
        }),
      DispatchContractError,
    );
    assert.equal(calls.length, 0);

    // Undeclared workflow start (e.g. arbitrary name)
    await assert.rejects(
      () =>
        sink.dispatch({
          kind: "start",
          route,
          workflow: "undeclared.Workflow.v1" as never,
          input: { projectId: P1 },
        }),
      DispatchContractError,
    );
    assert.equal(calls.length, 0);

    // Valid declared signal dispatches once with exact normalized payload
    const stepRoute = buildRoute({ kind: "human_step", projectId: P1, stepId: "step-1" });
    await sink.dispatch({
      kind: "signal",
      route: stepRoute,
      signal: "humanDesk.stepCancelled.v1",
      payload: {
        projectId: P1,
        stepId: "step-1",
        reason: "owner_cancelled",
      },
    });
    assert.equal(calls.length, 1);
  });
});

describe("platform-temporal createWorkers and activity guard", () => {
  // Why: createWorkers must wire control and host queues strictly, refuse shared mode and duplicates, and bind interceptors.
  test("createWorkers creates separate control and host workers and refuses shared mode or duplicates", async () => {
    const created: {
      namespace: string;
      taskQueue: string;
      hasBundle: boolean;
      activityNames: string[];
      buildId?: string | undefined;
    }[] = [];
    const fakeFactory: WorkerFactory = async (opts) => {
      created.push({
        namespace: opts.namespace,
        taskQueue: opts.taskQueue,
        hasBundle: opts.workflowBundle !== undefined,
        activityNames: Object.keys(opts.activities ?? {}),
        buildId: opts.buildId,
      });
      return {
        run: async () => {},
        shutdown: () => {},
      };
    };

    const dummyActivity = implementActivity("pipeline.recordTransition.v1", async () => {
      throw new Error("not called");
    });

    await assert.rejects(
      () =>
        createWorkers({
          namespaceMode: "shared" as never,
          registrations: [],
          workerFactory: fakeFactory,
        }),
      /shared.*not supported/i,
    );

    const group = await createWorkers({
      namespaceMode: "per_project",
      registrations: [
        {
          role: "control",
          projectId: P1,
          workflowBundle: { code: "// bundle" },
          activities: [dummyActivity],
          buildId: "build-1",
        },
        {
          role: "host",
          projectId: P1,
          hostId: "mac-1",
          activities: [dummyActivity],
        },
      ],
      workerFactory: fakeFactory,
    });

    assert.equal(created.length, 2);
    assert.deepEqual(created[0], {
      namespace: `proj-${P1}`,
      taskQueue: CONTROL_QUEUE,
      hasBundle: true,
      activityNames: ["pipeline.recordTransition.v1"],
      buildId: "build-1",
    });
    assert.deepEqual(created[1], {
      namespace: `proj-${P1}`,
      taskQueue: hostQueue("mac-1"),
      hasBundle: false,
      activityNames: ["pipeline.recordTransition.v1"],
      buildId: undefined,
    });
    assert.equal(group.descriptors.length, 2);

    // Duplicate namespace + queue registration is refused.
    await assert.rejects(
      () =>
        createWorkers({
          namespaceMode: "per_project",
          registrations: [
            { role: "host", projectId: P1, hostId: "mac-1", activities: [dummyActivity] },
            { role: "host", projectId: P1, hostId: "mac-1", activities: [dummyActivity] },
          ],
          workerFactory: fakeFactory,
        }),
      /duplicate/i,
    );
  });

  // Why: an activity interceptor must refuse namespace, queue, workflowId or payload projectId mismatch before user code runs.
  test("activity guard interceptor refuses mismatched context or payload before calling handler", async () => {
    let called = false;
    const next = async () => {
      called = true;
      return "ok";
    };

    const interceptor = createActivityGuardInterceptor(
      { projectId: P1, namespace: `proj-${P1}`, taskQueue: CONTROL_QUEUE },
      () => ({
        workflowNamespace: `proj-${P1}`,
        taskQueue: CONTROL_QUEUE,
        workflowExecution: { workflowId: "wi/item-1", runId: "r1" },
        activityType: "pipeline.recordTransition.v1",
      }),
    );

    // Matching context + payload succeeds
    assert.equal(await interceptor.execute({ args: [{ projectId: P1, itemId: "item-1" }], headers: {} }, next), "ok");
    assert.equal(called, true);

    // Mismatched projectId in payload fails before handler runs
    called = false;
    await assert.rejects(
      () => interceptor.execute({ args: [{ projectId: P2, itemId: "item-1" }], headers: {} }, next),
      (err: unknown) => err instanceof Error && /projectId/i.test(err.message),
    );
    assert.equal(called, false);

    // Mismatched namespace from context fails before handler runs
    const wrongNsInterceptor = createActivityGuardInterceptor(
      { projectId: P1, namespace: `proj-${P1}`, taskQueue: CONTROL_QUEUE },
      () => ({
        workflowNamespace: `proj-${P2}`,
        taskQueue: CONTROL_QUEUE,
        workflowExecution: { workflowId: "wi/item-1", runId: "r1" },
        activityType: "pipeline.recordTransition.v1",
      }),
    );
    await assert.rejects(
      () => wrongNsInterceptor.execute({ args: [{ projectId: P1 }], headers: {} }, next),
      (err: unknown) => err instanceof Error && /namespace/i.test(err.message),
    );
    assert.equal(called, false);
  });
});

// Keep WorkflowRoute imported and checked as a public type.
const _routeTypeCheck: WorkflowRoute | undefined = undefined;
assert.equal(_routeTypeCheck, undefined);
