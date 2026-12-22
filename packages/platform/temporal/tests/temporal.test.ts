import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { type ActivityHandler, implementActivity, type ProjectId } from "@acharapakha/factory-contracts";
import type { ActivityName } from "@acharapakha/factory-contracts/temporal";
import type { Connection } from "@temporalio/client";
import {
  type ActivityContext,
  assertNamespaceMode,
  buildRoute,
  type ContractKind,
  clientFor,
  contractPlaces,
  createActivityGuardInterceptor,
  createWorkers,
  DispatchContractError,
  type DispatchIntent,
  dispatchSink,
  type ManagedWorker,
  RouteMismatchError,
  runWorkers,
  verifyRoute,
  type WorkerCreateParams,
  type WorkerRegistration,
} from "../src/index.ts";

const P1 = "11111111-aaaa-4111-8111-111111111111" as ProjectId;
const P2 = "22222222-bbbb-4222-8222-222222222222" as ProjectId;
const itemRoute = buildRoute({ kind: "work_item", projectId: P1, itemId: "i1" });
const stepRoute = buildRoute({ kind: "human_step", projectId: P1, stepId: "s1" });

describe("routes", () => {
  // Why: shared mode is deferred; starting with it must fail closed with a clear message.
  test("refuses shared and unknown namespace modes", () => {
    assert.equal(assertNamespaceMode("per_project"), "per_project");
    assert.throws(() => assertNamespaceMode("shared"), /shared.*not supported/i);
    assert.throws(() => assertNamespaceMode("other"), /namespace_mode/i);
  });

  // Why: stored routes and running workflows depend on these exact names.
  test("derives namespace, workflow ID and queue from the target", () => {
    const base = { mode: "per_project", projectId: P1, namespace: `proj-${P1}`, taskQueue: "control" };
    assert.deepEqual(itemRoute, { ...base, workflowId: "wi/i1" });
    assert.deepEqual(stepRoute, { ...base, workflowId: "hs/s1" });
    assert.deepEqual(buildRoute({ kind: "run", projectId: P1, runId: "r1" }), { ...base, workflowId: "run/r1" });
    assert.deepEqual(buildRoute({ kind: "reconciler", projectId: P1 }), { ...base, workflowId: `reconciler/${P1}` });
    assert.throws(() => buildRoute({ kind: "work_item", projectId: "bad/id" as ProjectId, itemId: "i1" }));
    assert.throws(() => buildRoute({ kind: "work_item", projectId: P1, itemId: "../escape" }), RouteMismatchError);
  });

  // Why: a stored route is data. Any field that its project and target don't derive must be refused.
  test("refuses a stored route with a foreign namespace, queue or workflow ID", () => {
    assert.deepEqual(verifyRoute(itemRoute), { kind: "work_item", id: "i1" });
    for (const wrong of [
      { namespace: "default" },
      { namespace: `proj-${P2}` },
      { taskQueue: "run.h1" },
      { workflowId: "other" },
      { workflowId: "wi/" },
      { workflowId: `reconciler/${P2}` },
    ]) {
      assert.throws(() => verifyRoute({ ...itemRoute, ...wrong }), RouteMismatchError, JSON.stringify(wrong));
    }
  });
});

const CONTRACTS = new URL("../../../contracts/", import.meta.url);
interface Declaration {
  readonly id: string;
  readonly kind: "activity" | "signal" | "update" | "child";
  readonly callers: readonly string[];
  readonly receivers: readonly string[];
  readonly input: string;
}

function valueAt(payload: unknown, path: string): unknown {
  return path
    .split(".")
    .reduce<unknown>(
      (value, key) => (typeof value === "object" && value ? Reflect.get(value, key) : undefined),
      payload,
    );
}

// Why: the guard trusts this table. A place that the contract doesn't have, or an ID it leaves out, would let a wrong route pass.
test("the places table matches the declared contracts and their valid examples", () => {
  const catalogue: { declarations: Declaration[] } = JSON.parse(
    readFileSync(new URL("documents/catalogue.json", CONTRACTS), "utf8"),
  );
  const kinds: Readonly<Record<string, string>> = {
    "pipeline.WorkItemWorkflow": "work_item",
    "session.RunWorkflow": "run",
    "humanDesk.HumanStepWorkflow": "human_step",
    "recovery.ReconcileWorkflow": "reconciler",
    "promotion.PromotionWorkflow": "promotion",
  };
  let examples = 0;
  for (const { id, kind, callers, receivers, input } of catalogue.declarations) {
    const table: ContractKind = kind === "child" ? "start" : kind;
    const places = contractPlaces(table, id);
    const declared = kind === "activity" ? callers : kind === "child" ? [id.replace(/\.v1$/, "")] : receivers;
    assert.deepEqual([...places.workflows].sort(), declared.map((name) => kinds[name]).sort(), id);
    if (places.workflows.every((workflow) => workflow === "promotion")) continue;

    const [family, name] = input.split(":").slice(2);
    const folder = new URL(`fixtures/valid/${family}/${name}/`, CONTRACTS);
    const checks = [
      { places: places.project, known: ["projectId", "scope.projectId", "logicalTurn.projectId"], applies: true },
      { places: places.item, known: ["itemId", "scope.itemId"], applies: places.workflows.includes("work_item") },
      { places: places.run, known: ["runId", "fence.runId", "scope.runId"], applies: places.workflows.includes("run") },
      { places: places.workflowId ? [places.workflowId] : [], known: ["workflowId"], applies: true },
    ];
    for (const file of readdirSync(folder)) {
      const { value: payload }: { value: unknown } = JSON.parse(readFileSync(new URL(file, folder), "utf8"));
      examples++;
      for (const check of checks) {
        const listed = check.places ?? [];
        for (const place of listed.filter((entry) => !entry.endsWith("?"))) {
          assert.equal(typeof valueAt(payload, place), "string", `${id}: ${file} has no ${place}`);
        }
        for (const path of check.applies ? check.known : []) {
          const covered = listed.some((entry) => entry.replace(/\?$/, "") === path);
          assert.ok(covered || valueAt(payload, path) === undefined, `${id}: ${path} is not checked`);
        }
      }
    }
  }
  assert.ok(examples > 100, `only ${examples} examples`);
});

interface Call {
  readonly method: string;
  readonly request: Record<string, unknown>;
}

/** The SDK's own client on a transport that records requests instead of sending them. */
function recordingConnection(answer: (call: Call) => unknown = () => ({ runId: "exec-1" })): {
  connection: Connection;
  calls: Call[];
} {
  const calls: Call[] = [];
  let deadline = Number.POSITIVE_INFINITY;
  const workflowService = new Proxy(
    {},
    {
      get: (_target, method) => async (request: Record<string, unknown>) => {
        const call = { method: String(method), request };
        calls.push(call);
        const reply = answer(call);
        if (reply !== undefined) return reply;
        // No answer: like the real transport, fail when the call's deadline passes.
        await new Promise((resolve) => setTimeout(resolve, deadline - Date.now()));
        throw Object.assign(new Error("deadline"), { code: 4, details: "Deadline exceeded", metadata: {} });
      },
    },
  );
  const connection = {
    workflowService,
    ensureConnected: async () => {},
    withDeadline: async (at: number, fn: () => Promise<unknown>) => {
      deadline = at;
      return fn();
    },
  };
  return { connection: connection as unknown as Connection, calls };
}

const COMMAND = {
  variant: "pause",
  commandKey: "0b0f6c1e-0c7c-5d1c-9d53-3d1f5a4a7c11",
  projectId: P1,
  itemId: "i1",
} as const;

const cancelled = (projectId: string, stepId: string) => ({ projectId, stepId, reason: "owner_cancelled" });

describe("clientFor and dispatchSink", () => {
  const sinkOn = (connection: Connection) => dispatchSink((projectId) => clientFor(connection, projectId));

  // Why: the namespace on the wire is the only thing that separates two projects with the same item ID.
  test("every request carries the client's own namespace", async () => {
    const { connection, calls } = recordingConnection();
    for (const projectId of [P1, P2]) {
      const route = buildRoute({ kind: "human_step", projectId, stepId: "s1" });
      await clientFor(connection, projectId).signal(route, "humanDesk.stepCancelled.v1", cancelled(projectId, "s1"));
    }
    assert.deepEqual(
      calls.map(({ request }) => request.namespace),
      [`proj-${P1}`, `proj-${P2}`],
    );
    await assert.rejects(
      clientFor(connection, P2).signal(stepRoute, "humanDesk.stepCancelled.v1", cancelled(P1, "s1")),
      RouteMismatchError,
    );
    assert.equal(calls.length, 2);
  });

  // Why: each of these is a valid contract sent to the wrong place. None may reach Temporal.
  test("refuses a valid payload for another project, item, step or receiver", async () => {
    const { connection, calls } = recordingConnection();
    const sink = sinkOn(connection);
    const cancel = { kind: "signal", signal: "humanDesk.stepCancelled.v1" } as const;
    const start = { kind: "start", workflow: "humanDesk.HumanStepWorkflow.v1" } as const;
    const wrong: Record<string, DispatchIntent> = {
      "scope of another project": { ...start, route: stepRoute, input: { stepId: "s1", scope: { projectId: P2 } } },
      "start of another step": { ...start, route: stepRoute, input: { stepId: "s2", scope: { projectId: P1 } } },
      "start on an item": { ...start, route: itemRoute, input: { stepId: "s1", scope: { projectId: P1 } } },
      "step signal to an item": { ...cancel, route: itemRoute, payload: cancelled(P1, "s1") },
      "signal for another step": { ...cancel, route: stepRoute, payload: cancelled(P1, "s2") },
      "signal on a host queue": {
        ...cancel,
        route: { ...stepRoute, taskQueue: "run.h1" },
        payload: cancelled(P1, "s1"),
      },
      "command for another item": {
        kind: "update",
        route: itemRoute,
        update: "pipeline.ownerCommand.v1",
        payload: { ...COMMAND, itemId: "i2" },
      },
    };
    for (const [label, intent] of Object.entries(wrong)) {
      await assert.rejects(sink.dispatch(intent), RouteMismatchError, label);
    }
    assert.deepEqual(calls, []);

    await sink.dispatch({ ...start, route: stepRoute, input: { stepId: "s1", scope: { projectId: P1 } } });
    await sink.dispatch({ ...cancel, route: stepRoute, payload: cancelled(P1, "s1") });
    assert.deepEqual(
      calls.map(({ method }) => method),
      ["startWorkflowExecution", "signalWorkflowExecution"],
    );
  });

  // Why: stored intents are data. What this build doesn't declare must fail, never pass as sent.
  test("refuses undeclared contracts, invalid inputs and unknown kinds", async () => {
    const { connection, calls } = recordingConnection();
    const sink = sinkOn(connection);
    const payload = cancelled(P1, "s1");
    const wrong = [
      { kind: "signal", route: stepRoute, signal: "undeclared.v1", payload },
      { kind: "signal", route: stepRoute, signal: "humanDesk.stepCancelled.v1", payload: { projectId: P1 } },
      { kind: "update", route: itemRoute, update: "undeclared.v1", payload: COMMAND },
      { kind: "update", route: itemRoute, update: "pipeline.ownerCommand.v1", payload: { projectId: P1 } },
      { kind: "start", route: stepRoute, workflow: "undeclared.v1", input: { projectId: P1 } },
      { kind: "query", route: stepRoute, payload },
    ];
    for (const intent of wrong) {
      await assert.rejects(sink.dispatch(intent as unknown as DispatchIntent), DispatchContractError, intent.kind);
    }
    assert.deepEqual(calls, []);
  });

  // Why: Temporal applies one Update ID once, so a replayed owner command must carry the same ID.
  test("the owner command's key is the Update ID on every attempt", async () => {
    const { connection, calls } = recordingConnection(({ request }) => ({
      stage: 3,
      updateRef: { workflowExecution: { workflowId: "wi/i1", runId: "exec-1" } },
      outcome: { success: { payloads: [] } },
      request,
    }));
    const intent = { kind: "update", route: itemRoute, update: "pipeline.ownerCommand.v1", payload: COMMAND } as const;
    for (let attempt = 0; attempt < 2; attempt++) {
      const result = await sinkOn(connection).dispatch(intent);
      assert.deepEqual(result, { kind: "update", outcome: { state: "completed", result: undefined } });
    }
    assert.deepEqual(
      calls.map(({ request }) => valueAt(request, "request.meta.updateId")),
      [COMMAND.commandKey, COMMAND.commandKey],
    );
  });

  // Why: an accepted Update that never completes must not hold the dispatcher forever.
  test("an Update without a result before the deadline is uncertain, with its ID", { timeout: 5_000 }, async () => {
    const { connection } = recordingConnection(() => undefined);
    const outcome = await clientFor(connection, P1, { updateTimeoutMs: 20 }).update(
      itemRoute,
      "pipeline.ownerCommand.v1",
      COMMAND,
    );
    assert.deepEqual(outcome, { state: "uncertain", updateId: COMMAND.commandKey });
  });
});

function activity<N extends ActivityName>(name: N) {
  const unused = async () => {
    throw new Error("not called");
  };
  return implementActivity(name, unused as unknown as ActivityHandler<N>);
}

const teardown = activity("session.teardown.v1");
const recordTransition = activity("pipeline.recordTransition.v1");
const control: WorkerRegistration = {
  role: "control",
  projectId: P1,
  workflowBundle: { code: "// bundle" },
  activities: [recordTransition],
};
const host: WorkerRegistration = { role: "host", projectId: P1, hostId: "h1", activities: [teardown] };

describe("workers", () => {
  // Why: a control worker needs the database and a host worker must not have it, so an activity runs only in its declared role.
  test("creates one worker per queue and refuses registrations that can't be right", async () => {
    const created: WorkerCreateParams[] = [];
    const workerFactory = async (params: WorkerCreateParams): Promise<ManagedWorker> => {
      created.push(params);
      return { run: async () => {}, shutdown: () => {} };
    };
    const wrong: Record<string, readonly WorkerRegistration[]> = {
      "at least one": [],
      duplicate: [host, host],
      "no host activity": [{ ...host, activities: [recordTransition] }],
      "no control activity": [{ ...control, activities: [teardown] }],
      "no host activities are registered": [{ ...host, activities: [] }],
      "no control activities are registered": [{ ...control, activities: [] }],
      "invalid hostId": [{ ...host, hostId: "../h1" }],
    };
    for (const [message, registrations] of Object.entries(wrong)) {
      await assert.rejects(createWorkers({ registrations, workerFactory }), new RegExp(message), message);
    }
    await assert.rejects(
      createWorkers({ namespaceMode: "shared", registrations: [host], workerFactory }),
      /shared.*not supported/i,
    );
    assert.deepEqual(created, []);

    await createWorkers({ registrations: [{ ...control, buildId: "build-1" }, host], workerFactory });
    assert.deepEqual(
      created.map(({ namespace, taskQueue, buildId, activities }) => [
        namespace,
        taskQueue,
        buildId,
        Object.keys(activities),
      ]),
      [
        [`proj-${P1}`, "control", "build-1", ["pipeline.recordTransition.v1"]],
        [`proj-${P1}`, "run.h1", undefined, ["session.teardown.v1"]],
      ],
    );
  });

  // Why: a worker process without registrations must say so at once, not wait for a server.
  test("runWorkers checks the registrations before it connects", { timeout: 5_000 }, async () => {
    await assert.rejects(
      runWorkers("127.0.0.1:1", { registrations: [{ ...host, activities: [] }] }),
      /no host activities are registered/,
    );
  });

  /** Fakes with the SDK's life cycle: `shutdown` throws unless the worker runs. */
  function fakeWorker(failure?: Error): ManagedWorker & { state: string } {
    let stop = () => {};
    return {
      state: "created",
      async run() {
        this.state = "running";
        if (failure === undefined) await new Promise<void>((resolve) => (stop = resolve));
        else await Promise.resolve();
        this.state = "stopped";
        if (failure !== undefined) throw failure;
      },
      shutdown() {
        if (this.state !== "running") throw new Error("Not running");
        stop();
      },
    };
  }

  // Why: a sibling left polling keeps the shared connection in use, and closing it then hides the first error.
  test("one failed worker stops the others, and the first error is reported", { timeout: 5_000 }, async () => {
    const workers = [fakeWorker(), fakeWorker(new Error("poll failed")), fakeWorker()];
    const queue = [...workers];
    const group = await createWorkers({
      registrations: [control, host, { ...host, hostId: "h2" }],
      workerFactory: async () => queue.shift() ?? assert.fail("too many workers"),
    });
    await assert.rejects(group.run(), /poll failed/);
    assert.deepEqual(
      workers.map(({ state }) => state),
      ["stopped", "stopped", "stopped"],
    );
  });

  // Why: a worker that was created holds the connection until it stops, so a failed start must stop it.
  test("a worker that can't be created stops the ones before it", { timeout: 5_000 }, async () => {
    const first = fakeWorker();
    const queue = [first];
    const workerFactory = async () => {
      const next = queue.shift();
      if (next === undefined) throw new Error("create failed");
      return next;
    };
    await assert.rejects(createWorkers({ registrations: [control, host], workerFactory }), /create failed/);
    assert.equal(first.state, "stopped");
  });
});

describe("activity guard", () => {
  const FENCE = { runId: "r1", attemptId: "a1", generation: 1 };
  const TEARDOWN = { projectId: P1, runId: "r1", assignmentId: "t1", fence: FENCE, sessionId: "x1" };
  const RUN_TURN = { logicalTurn: { projectId: P1, assignmentId: "t1", logicalTurnSeq: 1 }, fence: FENCE };

  async function guarded(info: Partial<ActivityContext["info"]>, payload: unknown, handler = async () => "ran") {
    const context: ActivityContext = {
      info: {
        workflowNamespace: `proj-${P1}`,
        taskQueue: "run.h1",
        workflowExecution: { workflowId: "run/r1" },
        activityType: "session.teardown.v1",
        ...info,
      },
      client: "a client",
    };
    const guard = createActivityGuardInterceptor(
      { projectId: P1, namespace: `proj-${P1}`, taskQueue: "run.h1" },
      () => context,
    );
    return { context, result: await guard.execute({ args: [payload], headers: {} }, handler) };
  }

  // Why: this is the last check before our code runs with the project's rights.
  test("runs the handler only for the declared workflow and its own IDs", async () => {
    let ran = 0;
    const handler = async () => {
      ran++;
      return "ran";
    };
    const runTurn = { activityType: "session.runTurn.v1" };
    assert.equal((await guarded({}, TEARDOWN, handler)).result, "ran");
    assert.equal((await guarded(runTurn, RUN_TURN, handler)).result, "ran");
    assert.equal(ran, 2);

    const wrong: Record<string, [Partial<ActivityContext["info"]>, unknown]> = {
      namespace: [{ workflowNamespace: `proj-${P2}` }, TEARDOWN],
      queue: [{ taskQueue: "run.h2" }, TEARDOWN],
      "no workflow": [{ workflowExecution: undefined }, TEARDOWN],
      "unknown workflow ID": [{ workflowExecution: { workflowId: "other" } }, TEARDOWN],
      "undeclared caller": [{ workflowExecution: { workflowId: "wi/r1" } }, TEARDOWN],
      "undeclared activity": [{ activityType: "undeclared.v1" }, TEARDOWN],
      "another project": [{}, { ...TEARDOWN, projectId: P2 }],
      "no project": [{}, { ...TEARDOWN, projectId: undefined }],
      "another run": [{}, { ...TEARDOWN, runId: "r2" }],
      "nested project": [runTurn, { ...RUN_TURN, logicalTurn: { ...RUN_TURN.logicalTurn, projectId: P2 } }],
      "nested run": [runTurn, { ...RUN_TURN, fence: { ...FENCE, runId: "r2" } }],
    };
    for (const [label, [info, payload]] of Object.entries(wrong)) {
      await assert.rejects(guarded(info, payload, handler), { nonRetryable: true, type: "route_mismatch" }, label);
    }
    assert.equal(ran, 2);
  });

  // Why: an effect's stepId names an effect step; reading it as the human step would refuse valid work.
  test("compares only the declared places", async () => {
    const guard = createActivityGuardInterceptor(
      { projectId: P1, namespace: `proj-${P1}`, taskQueue: "control" },
      () => ({
        info: {
          workflowNamespace: `proj-${P1}`,
          taskQueue: "control",
          workflowExecution: { workflowId: "hs/s1" },
          activityType: "effect.dispatch.v1",
        },
        client: undefined,
      }),
    );
    const payload = { scope: { projectId: P1 }, stepId: "effect-step" };
    assert.equal(await guard.execute({ args: [payload], headers: {} }, async () => "ran"), "ran");
  });

  // Why: the SDK gives every activity a client on the worker's connection, which reaches other namespaces.
  test("takes the Temporal client away from the activity", async () => {
    const { context } = await guarded({}, TEARDOWN);
    assert.throws(() => context.client, /no Temporal client/);
  });
});
