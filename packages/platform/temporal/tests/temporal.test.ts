import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { type ActivityHandler, implementActivity, type ProjectId } from "@acharapakha/factory-contracts";
import type { ActivityName } from "@acharapakha/factory-contracts/temporal";
import { ApplicationFailure, Connection, NamespaceNotFoundError, WorkflowUpdateFailedError } from "@temporalio/client";
import type { WorkflowInfo } from "@temporalio/workflow";
import { parse } from "yaml";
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
  inspectTemporal,
  type ManagedWorker,
  outboxSink,
  RouteMismatchError,
  runWorkers,
  verifyRoute,
  type WorkerCreateParams,
  type WorkerRegistration,
  type WorkerSinks,
} from "../src/index.ts";
import { intake } from "./relay-fixture.ts";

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
      ...["mode", "projectId", "namespace", "workflowId", "taskQueue"].flatMap((key) => [
        { [key]: undefined },
        { [key]: null },
        { [key]: 7 },
      ]),
    ]) {
      assert.throws(() => verifyRoute({ ...itemRoute, ...wrong }), RouteMismatchError, JSON.stringify(wrong));
    }
    for (const route of [null, undefined, "wi/i1"]) {
      assert.throws(() => verifyRoute(route as unknown as typeof itemRoute), RouteMismatchError);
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

type Schema = { readonly [key: string]: unknown };
const schemas = new Map<string, Schema>();
for (const file of readdirSync(new URL("schemas/", CONTRACTS), { recursive: true, encoding: "utf8" })) {
  if (!file.endsWith(".schema.yaml")) continue;
  const schema: Schema = parse(readFileSync(new URL(`schemas/${file}`, CONTRACTS), "utf8"));
  schemas.set(String(schema.$id), schema);
}

const IDENTITIES = { project: "projectId", item: "itemId", run: "runId", step: "stepId", workflowId: "workflowId" };
type Identity = keyof typeof IDENTITIES;

/** Every path in the schema whose name or type is a project, item, run, step or workflow ID. */
function identityPaths(id: string): Map<string, Identity> {
  const found = new Map<string, Identity>();
  const visit = (node: unknown, root: Schema, path: string, name: string, open: readonly string[]): void => {
    if (typeof node !== "object" || node === null) return;
    const schema = node as Schema;
    for (const [identity, suffix] of Object.entries(IDENTITIES)) {
      const typed = String(schema.$ref).toLowerCase() === `urn:factory:common:${suffix}:1`.toLowerCase();
      if (typed || name.toLowerCase().endsWith(suffix.toLowerCase())) found.set(path, identity as Identity);
    }
    if (typeof schema.$ref === "string" && !open.includes(schema.$ref + root.$id)) {
      const [target = "", fragment = ""] = schema.$ref.split("#");
      const next = target === "" ? root : schemas.get(target);
      // The settings enums are generated from another source and hold only strings.
      if (next === undefined) assert.match(target, /^urn:factory:settings:Settings(Key|ApplyPoint):1$/);
      else {
        const inner = fragment
          .split("/")
          .filter(Boolean)
          .reduce<unknown>((at, key) => (at as Schema)[key], next);
        visit(inner, next, path, "", [...open, schema.$ref + root.$id]);
      }
    }
    for (const [key, child] of Object.entries(schema.properties ?? {})) {
      visit(child, root, path === "" ? key : `${path}.${key}`, key, open);
    }
    visit(schema.items, root, `${path}[]`, "", open);
    visit(schema.additionalProperties, root, `${path}.*`, "", open);
    for (const key of ["allOf", "oneOf", "anyOf"]) {
      const parts = schema[key];
      if (Array.isArray(parts)) for (const part of parts) visit(part, root, path, "", open);
    }
    for (const key of ["then", "else"]) visit(schema[key], root, path, "", open);
  };
  const schema = schemas.get(id) ?? assert.fail(`no schema ${id}`);
  visit(schema, schema, "", "", []);
  return found;
}

/** IDs that name something other than the workflow the contract goes to or comes from. */
const OTHERS: Readonly<Record<string, readonly string[]>> = {
  "context.recordSummary.v1": ["outcome.successorRunId"],
  "effect.dispatch.v1": ["stepId"], // a step of the effect, not a human step
  "effect.propose.v1": ["steps[].stepId"],
  "effect.reconcile.v1": ["stepId"],
  "intake.admitLinked.v1": ["sourceItemId"],
  "pipeline.linkedOutcome.v1": [
    "outcome.sourceItemId",
    "outcome.waitingItems[].itemId",
    "outcome.waitingItems[].disposition.itemIds[]",
  ],
  "session.RunWorkflow.v1": ["predecessor.runId"],
  "session.successorStarted.v1": ["successorRunId"],
};

// Why: the guard trusts this table. A place that the contract doesn't have, or an ID it leaves out, would let a wrong route pass.
test("the places table names every identity that the contract schemas declare", () => {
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
  for (const { id, kind, callers, receivers, input } of catalogue.declarations) {
    const table: ContractKind = kind === "child" ? "start" : kind;
    const places = contractPlaces(table, id);
    const declared = kind === "activity" ? callers : kind === "child" ? [id.replace(/\.v1$/, "")] : receivers;
    assert.deepEqual([...places.workflows].sort(), declared.map((name) => kinds[name]).sort(), id);
    if (places.workflows.every((workflow) => workflow === "promotion")) continue;

    const compared: Readonly<Record<Identity, boolean>> = {
      project: true,
      workflowId: true,
      item: places.workflows.includes("work_item"),
      run: places.workflows.includes("run"),
      step: places.workflows.includes("human_step"),
    };
    const inSchema = [...identityPaths(input)].filter(([, identity]) => compared[identity]).map(([path]) => path);
    const listed = (Object.keys(compared) as Identity[])
      .filter((identity) => compared[identity])
      .flatMap((identity) => places[identity] ?? []);
    const inTable = listed.map((place) => place.replace(/\?$/, ""));
    assert.deepEqual([...inTable, ...(OTHERS[id] ?? [])].sort(), inSchema.sort(), id);

    const [family, name] = input.split(":").slice(2);
    const folder = new URL(`fixtures/valid/${family}/${name}/`, CONTRACTS);
    for (const file of readdirSync(folder)) {
      const { value }: { value: unknown } = JSON.parse(readFileSync(new URL(file, folder), "utf8"));
      for (const place of listed.filter((entry) => !entry.endsWith("?"))) {
        assert.equal(typeof valueAt(value, place), "string", `${id}: ${file} has no ${place}`);
      }
    }
  }
});

interface Call {
  readonly deadline: number;
  readonly abort: AbortSignal | undefined;
  readonly method: string;
  readonly request: Record<string, unknown>;
}

/** The SDK's own client on a transport that records requests instead of sending them. */
function recordingConnection(answer: (call: Call) => unknown = () => ({ runId: "exec-1" })): {
  connection: Connection;
  calls: Call[];
} {
  const calls: Call[] = [];
  let abort: AbortSignal | undefined;
  let deadline = Number.POSITIVE_INFINITY;
  const workflowService = new Proxy(
    {},
    {
      get: (_target, method) => async (request: Record<string, unknown>) => {
        const call = { method: String(method), request, deadline, abort };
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
    close: async () => {},
    withAbortSignal: async (signal: AbortSignal, fn: () => Promise<unknown>) => {
      abort = signal;
      return fn().finally(() => {
        abort = undefined;
      });
    },
    withDeadline: async (at: number, fn: () => Promise<unknown>) => {
      deadline = at;
      return fn().finally(() => {
        deadline = Number.POSITIVE_INFINITY;
      });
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

  // Why: the SDK reads the input again after our checks. A caller that reuses its object would send unchecked IDs.
  test("sends the input that was checked, not what the caller's object says later", async () => {
    const { connection, calls } = recordingConnection(({ method }) =>
      method === "updateWorkflowExecution"
        ? { stage: 3, updateRef: { workflowExecution: { runId: "x" } }, outcome: { success: { payloads: [] } } }
        : { runId: "exec-1" },
    );
    /** An object that names our project on the first read and another one from then on. */
    const changing = <T extends object>(rest: T) => {
      let reads = 0;
      return Object.defineProperty({ ...rest, projectId: "" }, "projectId", {
        enumerable: true,
        get: () => (reads++ === 0 ? P1 : P2),
      });
    };
    const client = clientFor(connection, P1);
    const start = "humanDesk.HumanStepWorkflow.v1";
    const cancel = "humanDesk.stepCancelled.v1";
    const steady = cancelled(P1, "s1");
    const input = () => ({ stepId: "s1", scope: changing({}) });
    await client.start(stepRoute, start, input());
    await client.signal(stepRoute, cancel, changing(steady));
    await client.signalWithStart(stepRoute, start, input(), cancel, changing(steady));
    await client.update(itemRoute, "pipeline.ownerCommand.v1", changing(COMMAND));
    await sinkOn(connection).dispatch({ kind: "signal", route: stepRoute, signal: cancel, payload: changing(steady) });
    const sent = JSON.stringify(calls, (_key, value: unknown) =>
      value instanceof Uint8Array ? Buffer.from(value).toString() : value,
    );
    assert.equal(calls.length, 5);
    assert.ok(sent.includes(`\\"projectId\\":\\"${P1}`), sent);
    assert.ok(!sent.includes(P2), sent);
  });

  // Why: a run started with another project's stage runtime would work with that project's settings.
  test("refuses a run start whose stage runtime belongs to another project", async () => {
    const { connection, calls } = recordingConnection();
    const route = buildRoute({ kind: "run", projectId: P1, runId: "r1" });
    const start = (projectId: string) =>
      clientFor(connection, P1).start(route, "session.RunWorkflow.v1", {
        projectId: P1,
        runId: "r1",
        stageRuntime: { projectId },
      });
    await assert.rejects(start(P2), RouteMismatchError);
    assert.equal(calls.length, 0);
    await start(P1);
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
    // @ts-expect-error a host worker never runs workflows
    const hostWithSinks: WorkerRegistration = { ...host, sinks: {} };
    const wrong: Record<string, readonly WorkerRegistration[]> = {
      "cannot register workflow sinks": [hostWithSinks],
      "at least one": [],
      duplicate: [host, host],
      "no host activity": [{ ...host, activities: [recordTransition] }],
      "no control activity": [{ ...control, activities: [teardown] }],
      "no host activities are registered": [{ ...host, activities: [] }],
      "no control activities are registered": [{ ...control, activities: [] }],
      'nothing answers on queue "control": pipeline.assessStage.v1$': [
        { ...control, calls: ["pipeline.recordTransition.v1", "pipeline.assessStage.v1"] },
      ],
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

  // Why: Temporal waits for returned promises and logs failed calls with the workflow's private details.
  test("control sinks run immediately, return nothing and report only a fixed failure code", async (t) => {
    const errors = t.mock.method(console, "error", () => {});
    const seen: unknown[] = [];
    const sinks: WorkerSinks = {
      observations: {
        record: {
          callDuringReplay: true,
          fn(info, step) {
            seen.push([info.workflowId, step]);
            if (step === "throw") throw new Error("private");
            if (step === "reject") return Promise.reject(new Error("private"));
            return new Promise<void>(() => {});
          },
        },
      },
    };
    const created: WorkerCreateParams[] = [];
    await createWorkers({
      registrations: [{ ...control, sinks }, { ...control, projectId: P2 }, host],
      workerFactory: async (params) => {
        created.push(params);
        return { run: async () => {}, shutdown: () => {} };
      },
    });
    const record = created[0]?.sinks?.observations?.record;
    assert.ok(record?.callDuringReplay);
    assert.deepEqual(
      created.slice(1).map((worker) => worker.sinks),
      [undefined, undefined],
    );
    const info = { workflowId: "private workflow" } as WorkflowInfo;
    for (const step of ["pending", "throw", "reject"]) {
      assert.equal(record.fn(info, step), undefined);
      assert.deepEqual(seen.pop(), [info.workflowId, step]);
    }
    await Promise.resolve();
    assert.deepEqual(
      errors.mock.calls.map((call) => call.arguments),
      [["workflow_sink_failed"], ["workflow_sink_failed"]],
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
        workflowType: "session.RunWorkflow.v1",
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
      "undeclared caller": [{ workflowExecution: { workflowId: "wi/r1" }, workflowType: "WorkItemWorkflow" }, TEARDOWN],
      "another workflow type": [{ workflowType: "WorkItemWorkflow" }, TEARDOWN],
      "no workflow type": [{ workflowType: undefined }, TEARDOWN],
      "undeclared activity": [{ activityType: "undeclared.v1" }, TEARDOWN],
      "another project": [{}, { ...TEARDOWN, projectId: P2 }],
      "no project": [{}, { ...TEARDOWN, projectId: undefined }],
      "another run": [{}, { ...TEARDOWN, runId: "r2" }],
      "nested project": [runTurn, { ...RUN_TURN, logicalTurn: { ...RUN_TURN.logicalTurn, projectId: P2 } }],
      "dead run of another": [
        { activityType: "messaging.redirect.v1" },
        { projectId: P1, deliveryId: "d1", deadRunId: "r2" },
      ],
      "ADR of another item": [
        {
          activityType: "knowledge.recordAdr.v1",
          workflowExecution: { workflowId: "wi/i1" },
          workflowType: "WorkItemWorkflow",
        },
        { itemId: "i1", outcome: { itemId: "i2" } },
      ],
      "listed project": [
        runTurn,
        {
          ...RUN_TURN,
          abandonedStagedRequests: [{ logicalTurn: RUN_TURN.logicalTurn }, { logicalTurn: { projectId: P2 } }],
        },
      ],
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
          workflowType: "humanDesk.HumanStepWorkflow.v1",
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

// A continuation or a different item's plan must never become the initial state of an item.
test("item dispatch checks both inputs before sending a single signal with start", async () => {
  const { connection, calls } = recordingConnection();
  const sink = outboxSink(clientFor(connection, P1));
  const row = intake(P1);
  const { start } = row.preconditions;
  for (const change of [
    { preconditions: null },
    { payload: {} },
    { payload: { ...row.payload, projectId: P2 } },
    ...[
      { kind: "continue" },
      { projectId: P2 },
      { intake: { ...start.intake, projectId: P2 } },
      { intake: { ...start.intake, sourceConnectorId: "elsewhere" } },
      { state: {} },
      { itemId: "" },
      { intake: { ...start.intake, sourceObjectId: "" } },
    ].map((fields) => ({ preconditions: { start: { ...start, ...fields } } })),
  ])
    assert.equal(await sink.dispatch({ ...row, ...change }), "invalid_dispatch_contract");
  assert.equal(await sink.dispatch({ ...row, target: "other" }), "route_mismatch");
  assert.equal(
    await sink.dispatch({ ...row, contract: "urn:factory:session:RunCommandSignal:1" }),
    "invalid_dispatch_contract",
  );
  assert.equal(calls.length, 0);
  assert.equal(await sink.dispatch(row), "delivered");
  assert.deepEqual(
    calls.map((c) => c.method),
    ["signalWithStartWorkflowExecution"],
  );
  const request = calls[0]?.request;
  assert.equal(request?.workflowIdReusePolicy, 3);
  assert.equal(request?.workflowId, "wi/i1");
  assert.equal(request?.namespace, itemRoute.namespace);
  assert.equal(request?.requestId, row.id);
  assert.equal(request?.signalName, "pipeline.intakeReceived.v1");
});

// Both direct start paths must reject reuse even when a prior execution has ended.
test("every start refuses a previously completed workflow ID", async () => {
  const { connection, calls } = recordingConnection();
  const client = clientFor(connection, P1);
  const {
    preconditions: { start },
    payload,
  } = intake(P1);
  await client.start(itemRoute, "WorkItemWorkflow", start);
  await client.signalWithStart(itemRoute, "WorkItemWorkflow", start, "pipeline.intakeReceived.v1", payload);
  assert.deepEqual(
    calls.map((c) => c.request.workflowIdReusePolicy),
    [3, 3],
  );
});

// A signal retry racing its first RPC must use the same request ID, even on a fresh client.
test("reconciliation follows earlier runs and compares the signal delivery identity", async () => {
  const row = {
    ...intake(P1),
    contract: "urn:factory:human-desk:HumanStepCancelledSignal:1",
    target: "s1",
    payload: cancelled(P1, "s1"),
  };
  const { connection, calls } = recordingConnection(({ method, request }) => {
    if (method !== "getWorkflowExecutionHistory") return {};
    return {
      history: {
        events: JSON.stringify(request.execution).includes("earlier")
          ? [
              { workflowExecutionStartedEventAttributes: {} },
              { workflowExecutionSignaledEventAttributes: { identity: `outbox/${row.id}` } },
            ]
          : [{ workflowExecutionStartedEventAttributes: { continuedExecutionRunId: "earlier" } }],
      },
    };
  });
  for (let i = 0; i < 2; i++) assert.equal(await outboxSink(clientFor(connection, P1)).dispatch(row), "delivered");
  assert.deepEqual(
    calls.map((c) => c.request.requestId),
    [row.id, row.id],
  );
  const relay = outboxSink(clientFor(connection, P1));
  assert.equal(await relay.check(row), "duplicate");
  assert.equal(await relay.check({ ...row, id: "another" }), "absent");
  assert.equal(calls.length, 6);
});

// Retrieving an Update from its accepting run takes priority over a later close.
test("reconciliation reads the recorded Update and never interprets a lookup failure as absence", async () => {
  const row = {
    ...intake(P1),
    contract: "urn:factory:pipeline:OwnerCommand:1",
    dedupeKey: COMMAND.commandKey,
    payload: COMMAND,
  };
  const applied = { variant: "applied", operationRef: "saved" };
  const { connection, calls } = recordingConnection(({ method }) => {
    if (method === "getWorkflowExecutionHistory")
      return {
        history: {
          events: [
            { workflowExecutionStartedEventAttributes: { originalExecutionRunId: "earlier" } },
            { workflowExecutionUpdateAcceptedEventAttributes: { protocolInstanceId: COMMAND.commandKey } },
            { workflowExecutionCompletedEventAttributes: {} },
          ],
        },
      };
    if (method === "pollWorkflowExecutionUpdate")
      return {
        outcome: {
          success: {
            payloads: [
              { metadata: { encoding: Buffer.from("json/plain") }, data: Buffer.from(JSON.stringify(applied)) },
            ],
          },
        },
      };
    throw new Error("unexpected send");
  });
  const relay = outboxSink(clientFor(connection, P1));
  assert.deepEqual(await relay.check(row), applied);
  assert.deepEqual(
    calls.map((c) => c.method),
    ["getWorkflowExecutionHistory", "pollWorkflowExecutionUpdate"],
  );
  assert.equal(await relay.dispatch({ ...row, dedupeKey: "other" }), "invalid_dispatch_contract");
  const failed = recordingConnection(() => {
    throw new Error("offline");
  });
  await assert.rejects(outboxSink(clientFor(failed.connection, P1)).check(row), /offline/);
});

// A missing predecessor could contain the answer. Only a complete history can prove refusal.
test("a gap leaves delivery uncertain while a confirmed closed target has no receiver for a new Update", async () => {
  const row = {
    ...intake(P1),
    contract: "urn:factory:pipeline:OwnerCommand:1",
    payload: COMMAND,
    dedupeKey: COMMAND.commandKey,
  };
  const closed = (continuedExecutionRunId?: string) => ({
    history: {
      events: [
        { workflowExecutionStartedEventAttributes: { continuedExecutionRunId } },
        { workflowExecutionCompletedEventAttributes: {} },
      ],
    },
  });
  const gap = recordingConnection(({ request }) => {
    if (JSON.stringify(request.execution).includes("missing"))
      throw Object.assign(new Error("history unavailable"), { code: 5 });
    return closed("missing");
  });
  await assert.rejects(outboxSink(clientFor(gap.connection, P1)).check(row), /history unavailable/);
  const complete = recordingConnection(() => closed());
  const relay = outboxSink(clientFor(complete.connection, P1));
  assert.equal(await relay.check(row), "target_not_found");
  assert.equal(await relay.check({ ...row, target: "wrong" }), "route_mismatch");
  assert.equal(complete.calls.length, 1);
});

// Stage gates and optional confidence belong to the workflow.
test("item delivery accepts a ship gate without a ship plan or type confidence", async () => {
  const row = intake(P1);
  const { typeConfidence: _, ...start } = row.preconditions.start;
  const sink = outboxSink(clientFor(recordingConnection().connection, P1));
  assert.equal(
    await sink.dispatch({
      ...row,
      preconditions: { start: { ...start, stagePlans: { build: { gates: ["ship_gate"], tasks: [] } } } },
    }),
    "delivered",
  );
});

// ALREADY_EXISTS identifies the workflow, not the signal.
test("closed intake is rejected unless this delivery is in history", async () => {
  const row = intake(P1);
  const { connection } = recordingConnection(({ method }) => {
    if (method === "signalWithStartWorkflowExecution") throw Object.assign(new Error("closed"), { code: 6 });
    return {
      history: {
        events: [
          { workflowExecutionStartedEventAttributes: {} },
          { workflowExecutionSignaledEventAttributes: { identity: `outbox/${row.id}` } },
          { workflowExecutionCompletedEventAttributes: {} },
        ],
      },
    };
  });
  const sink = outboxSink(clientFor(connection, P1));
  const late = { ...row, id: "another" };
  assert.equal(await sink.dispatch(late), "target_rejected");
  assert.equal(await sink.check(late), "target_rejected");
  assert.equal(await sink.dispatch(row), "duplicate");
});

// A missing workflow can be started, but a signal alone cannot reach it.
test("a missing receiver rejects a signal, infrastructure errors stay uncertain", async () => {
  const row = {
    ...intake(P1),
    target: "s1",
    contract: "urn:factory:human-desk:HumanStepCancelledSignal:1",
    payload: cancelled(P1, "s1"),
  };
  for (const code of [5, 7, 14]) {
    const { connection } = recordingConnection(() => {
      throw Object.assign(new Error("failure"), { code });
    });
    const sink = outboxSink(clientFor(connection, P1));
    if (code === 14) await assert.rejects(sink.dispatch(row), /failure/);
    else assert.equal(await sink.dispatch(row), code === 5 ? "target_not_found" : "target_rejected");
    if (code === 5) assert.equal(await sink.check(row), "absent");
  }
});

/** What the server's SDK throws for these: the namespace's own error names itself in its details. */
const notFound = (details: readonly unknown[] = []) =>
  Object.assign(new Error("not found"), {
    code: 5,
    details: "not found",
    metadata: { get: () => details },
  });
/** One length-delimited protobuf field. */
const field = (number: number, value: string | Buffer) =>
  Buffer.concat([Buffer.from([number * 8 + 2, Buffer.byteLength(value)]), Buffer.from(value)]);
const missingNamespaceDetail = (name = itemRoute.namespace) => {
  const type = "type.googleapis.com/temporal.api.errordetails.v1.NamespaceNotFoundFailure";
  return field(3, Buffer.concat([field(1, type), field(2, field(1, name))]));
};
const missingNamespace = () => notFound([missingNamespaceDetail()]);
const failing = (code: number) =>
  Object.assign(new Error("failure"), { code, details: "", metadata: { get: () => [] } });

// Why: a missing receiver is the only refusal that may end an item, so no other one may look like it.
test("a command to a missing workflow has its own answer, apart from every other refusal", async () => {
  const row = {
    ...intake(P1),
    contract: "urn:factory:pipeline:OwnerCommand:1",
    payload: COMMAND,
    dedupeKey: COMMAND.commandKey,
  };
  const answers = [];
  for (const error of [notFound(), missingNamespace(), failing(3), failing(7), failing(16)]) {
    const { connection } = recordingConnection(() => {
      throw error;
    });
    answers.push(await outboxSink(clientFor(connection, P1)).dispatch(row));
  }
  assert.deepEqual(answers, ["target_not_found", ...Array(4).fill("target_rejected")]);
});

// Why: a missing namespace has the same code as a missing workflow, and only its details tell them apart.
test("a signal to a missing namespace does not say that its workflow is missing", async () => {
  const row = {
    ...intake(P1),
    target: "s1",
    contract: "urn:factory:human-desk:HumanStepCancelledSignal:1",
    payload: cancelled(P1, "s1"),
  };
  const answers = [];
  for (const error of [
    notFound(),
    notFound([field(3, field(1, "type.googleapis.com/temporal.api.errordetails.v1.NotFoundFailure"))]),
    missingNamespace(),
    notFound([field(2, "unknown")]),
    new NamespaceNotFoundError("other"),
  ]) {
    const { connection } = recordingConnection(() => {
      throw error;
    });
    answers.push(await outboxSink(clientFor(connection, P1)).dispatch(row));
  }
  assert.deepEqual(answers, ["target_not_found", "target_not_found", ...Array(3).fill("target_rejected")]);
});

const described = (status: number, length = 1) => ({
  workflowExecutionInfo: {
    execution: { workflowId: "wi/i1", runId: "last" },
    type: { name: "WorkItemWorkflow" },
    status,
    historyLength: { toNumber: () => length },
    startTime: {},
  },
});

// Why: an item is ended on this answer. A workflow that still runs, or one nobody could ask about, must not look gone.
test("only a closed or a missing workflow is confirmed as gone", async () => {
  const ask = (answer: () => unknown) =>
    outboxSink(
      clientFor(
        recordingConnection(({ method }) =>
          method === "describeWorkflowExecution"
            ? answer()
            : { history: { events: [{ workflowExecutionStartedEventAttributes: {} }] } },
        ).connection,
        P1,
      ),
    ).inspect({ kind: "work_item", itemId: "i1" });
  const states = [];
  for (const status of [0, 1, 2, 3, 4, 5, 6, 7, 99]) states.push((await ask(() => described(status))).state);
  assert.deepEqual(states, ["open", "open", "closed", "closed", "closed", "closed", "open", "closed", "open"]);
  const failed = (error: Error) => () => {
    throw error;
  };
  assert.deepEqual(await ask(failed(notFound())), { state: "missing" });
  for (const error of [missingNamespace(), failing(3), failing(7), failing(14), failing(16)])
    await assert.rejects(ask(failed(error)));
});

// Why: an open item needs no proof of closure and its history may be large or inaccessible.
test("an open outbox inspection makes just one Describe call", async () => {
  const { connection, calls } = recordingConnection(() => described(1));
  assert.deepEqual(await outboxSink(clientFor(connection, P1)).inspect({ kind: "work_item", itemId: "i1" }), {
    state: "open",
  });
  assert.deepEqual(
    calls.map((call) => call.method),
    ["describeWorkflowExecution"],
  );
});

const startedChild = (workflowId: string) => ({
  childWorkflowExecutionStartedEventAttributes: { workflowExecution: { workflowId } },
});
const startEvent = (continuedExecutionRunId?: string) => ({
  workflowExecutionStartedEventAttributes: { continuedExecutionRunId },
});
const continued = { workflowExecutionContinuedAsNewEventAttributes: { newExecutionRunId: "last" } };

// Why: a run that was started a moment ago is in no table yet, and it goes on when its item's workflow is terminated.
test("a closed item names every run that it started, also before it continued as new", async () => {
  const { connection } = recordingConnection(({ method, request }) => {
    if (method === "describeWorkflowExecution") return described(5, 3);
    const first = valueAt(request, "execution.runId") === "earlier";
    return {
      history: {
        events: first
          ? [startEvent(), startedChild("run/one"), continued]
          : [startEvent("earlier"), startedChild("run/two"), startedChild("hs/one")],
      },
    };
  });
  assert.deepEqual(await outboxSink(clientFor(connection, P1)).inspect({ kind: "work_item", itemId: "i1" }), {
    state: "closed",
    runs: ["two", "one"],
  });
});

// The first retained start bounds the missing run's close time, even if the latest run just started.
const day = 86_400;
const timestamp = (seconds: number) => ({ seconds: { toNumber: () => seconds } });
function inspectWithGap(retentionDays?: number) {
  const { connection } = recordingConnection(({ method, request }) => {
    if (method === "describeWorkflowExecution") return described(5);
    if (method === "describeNamespace") {
      if (retentionDays === undefined) return {};
      return { config: { workflowExecutionRetentionTtl: timestamp(retentionDays * day) } };
    }
    const run = valueAt(request, "execution.runId");
    if (run === "missing") throw notFound();
    const now = Math.floor(Date.now() / 1000);
    const events =
      run === "earlier"
        ? [{ ...startEvent("missing"), eventTime: timestamp(now - 2 * day) }, startedChild("run/known"), continued]
        : [{ ...startEvent("earlier"), eventTime: timestamp(now) }];
    return { history: { events } };
  });
  return outboxSink(clientFor(connection, P1)).inspect({ kind: "work_item", itemId: "i1" });
}

test("cancel can use the retained runs after a predecessor expires", async () => {
  assert.deepEqual(await inspectWithGap(1), { state: "closed", runs: ["known"] });
});

test("cancel cannot rely on a gap inside namespace retention", async () => {
  await assert.rejects(inspectWithGap(3), /Incomplete item history/);
});

test("cancel cannot assume expiry when retention is unreadable or zero", async () => {
  await assert.rejects(inspectWithGap(), /Incomplete item history/);
  await assert.rejects(inspectWithGap(0), /Incomplete item history/);
});

// Why: a child absent from the database can be discovered only from the item's history.
test("the outbox refuses truncated history or a missing predecessor of unknown age", async () => {
  for (const gap of ["latest", "earlier", "missing"]) {
    const { connection } = recordingConnection(({ method, request }) => {
      if (method === "describeWorkflowExecution") return described(5, 2);
      if (method === "describeNamespace") return { config: { workflowExecutionRetentionTtl: timestamp(day) } };
      if (gap === "latest") return { history: { events: [startEvent()] } };
      if (valueAt(request, "execution.runId") === "earlier") {
        if (gap === "missing") throw notFound();
        return { history: { events: [startEvent()] } };
      }
      return { history: { events: [startEvent("earlier"), startedChild("run/known")] } };
    });
    await assert.rejects(outboxSink(clientFor(connection, P1)).inspect({ kind: "work_item", itemId: "i1" }), /history/);
  }
});

// All RPCs for one attempt share its remaining time, including reconciliation.
test("relay deadline and cancellation reach each Temporal RPC", async () => {
  const row = intake(P1);
  const limit = { signal: new AbortController().signal, deadline: Date.now() + 1000 };
  const { connection, calls } = recordingConnection(({ method }) => {
    if (method === "getWorkflowExecutionHistory")
      return { history: { events: [{ workflowExecutionStartedEventAttributes: {} }] } };
    if (method === "updateWorkflowExecution") throw new Error("offline");
    return { runId: "started" };
  });
  const sink = outboxSink(clientFor(connection, P1));
  await sink.check(row, limit);
  await sink.dispatch(row, limit);
  await sink.dispatch(
    {
      ...row,
      target: "s1",
      contract: "urn:factory:human-desk:HumanStepStart:1",
      payload: { stepId: "s1", scope: { projectId: P1 } },
    },
    limit,
  );
  await sink.dispatch(
    {
      ...row,
      target: "s1",
      contract: "urn:factory:human-desk:HumanStepCancelledSignal:1",
      payload: cancelled(P1, "s1"),
    },
    limit,
  );
  await assert.rejects(
    sink.dispatch(
      { ...row, contract: "urn:factory:pipeline:OwnerCommand:1", payload: COMMAND, dedupeKey: COMMAND.commandKey },
      limit,
    ),
  );
  assert.deepEqual(
    calls.map((call) => call.method),
    [
      "getWorkflowExecutionHistory",
      "signalWithStartWorkflowExecution",
      "startWorkflowExecution",
      "signalWorkflowExecution",
      "updateWorkflowExecution",
    ],
  );
  for (const call of calls) {
    assert.equal(call.abort, limit.signal, call.method);
    assert.equal(call.deadline, limit.deadline, call.method);
  }
});

// An unrecognized consumer failure cannot become a public decline code.
test("an untyped failed Update is refused without disclosing its type", async () => {
  const client = clientFor(recordingConnection().connection, P1);
  client.update = async () => {
    throw new WorkflowUpdateFailedError("failed", ApplicationFailure.nonRetryable("failed", "private"));
  };
  assert.equal(
    await outboxSink(client).dispatch({
      ...intake(P1),
      contract: "urn:factory:pipeline:OwnerCommand:1",
      payload: COMMAND,
      dedupeKey: COMMAND.commandKey,
    }),
    "target_rejected",
  );
});

describe("inspection", () => {
  const execution = (workflowId: string, runId: string, name: string, taskQueue = "control") => ({
    execution: { workflowId, runId },
    type: { name },
    taskQueue,
  });

  const registered = { namespaceInfo: { state: 1 } };
  const request = { projectId: P1, routes: [itemRoute] };
  const registeredPage = (method: string) => (method === "describeNamespace" ? registered : {});

  // Why: a missing predecessor must remain visible alongside the children we did find.
  test("inspection names the unavailable predecessor for open and closed workflows", async (t) => {
    for (const status of [1, 5]) {
      const { connection } = recordingConnection(({ method, request }) => {
        if (method === "describeWorkflowExecution") return described(status, 2);
        if (method !== "getWorkflowExecutionHistory") return registeredPage(method);
        if (valueAt(request, "execution.runId") === "earlier") throw notFound();
        return { history: { events: [startEvent("earlier"), startedChild("run/known")] } };
      });
      t.mock.method(Connection, "connect", async () => connection);
      const [report] = await inspectTemporal("test", [request]);
      assert.equal(report?.state, "incomplete");
      const presence = report.workflows[0]?.presence;
      assert.equal(presence?.state, status === 1 ? "open" : "closed");
      assert.deepEqual(presence.started, ["run/known"]);
      assert.equal(presence.missingPredecessor, "earlier");
    }
  });

  // Describe can still see the previous execution while its successor starts.
  test("inspection reads a continued workflow once more and reports the second status", async (t) => {
    for (const [second, expected] of [
      [1, "RUNNING"],
      [6, "CONTINUED_AS_NEW"],
    ] as const) {
      let reads = 0;
      const { connection } = recordingConnection(({ method }) => {
        if (method === "describeWorkflowExecution") return described(++reads === 2 ? second : 6);
        if (method === "getWorkflowExecutionHistory") return { history: { events: [startEvent()] } };
        return registeredPage(method);
      });
      t.mock.method(Connection, "connect", async () => connection);
      const [report] = await inspectTemporal("test", [request]);
      assert.equal(report?.state, "registered");
      const presence = report.workflows[0]?.presence;
      assert.equal(presence?.state, "open");
      assert.equal(presence.status, expected);
      assert.equal(reads, 2);
    }
  });

  // Why: an open workflow can grow after Describe, but no read can omit the events already counted.
  test("inspection refuses missing, corrupt, truncated or cyclic history", async (t) => {
    for (const fault of ["missing", "corrupt", "short", "cycle", "gap", "child"]) {
      let reads = 0;
      const { connection } = recordingConnection(({ method }) => {
        if (method === "describeWorkflowExecution") return described(1, 2);
        if (method !== "getWorkflowExecutionHistory") return registeredPage(method);
        if (++reads > 1 || fault === "missing") throw notFound();
        if (fault === "gap") return { history: { events: [startEvent(), { eventId: { toNumber: () => 3 } }] } };
        if (fault === "child") return { history: { events: [startEvent(), startedChild("")] } };
        if (fault === "corrupt") return { history: { events: [{}, {}] } };
        return { history: { events: fault === "short" ? [startEvent()] : [startEvent("last"), continued] } };
      });
      t.mock.method(Connection, "connect", async () => connection);
      const [report] = await inspectTemporal("test", [request]);
      assert.equal(report?.state, "incomplete", fault);
      assert.deepEqual(report.failed, itemRoute);
      assert.equal(reads, 1);
    }
  });

  // Why: NOT_FOUND alone or a failure naming a different namespace cannot prove this one absent.
  test("only a single typed failure for the requested namespace proves it is missing", async (t) => {
    const detail = missingNamespaceDetail();
    for (const error of [
      new NamespaceNotFoundError("other"),
      notFound([missingNamespaceDetail("other")]),
      notFound([field(2, "errordetails.v1.NamespaceNotFound")]),
      notFound([Buffer.concat([detail, missingNamespaceDetail("other")])]),
      notFound([Buffer.concat([Buffer.from([8, 7]), detail])]),
      notFound([Buffer.concat([Buffer.from([24]), detail.subarray(1)])]),
      notFound([Buffer.concat([Buffer.from([26, detail.length - 1]), detail.subarray(2)])]),
      notFound([detail, detail]),
      notFound(),
      failing(14),
      null,
      { namespaceInfo: { state: 2 } },
    ]) {
      const { connection } = recordingConnection(() => {
        if (error instanceof Error) throw error;
        return error;
      });
      t.mock.method(Connection, "connect", async () => connection);
      const [report] = await inspectTemporal("test", [request]);
      assert.equal(report?.state, "incomplete");
      assert.equal(report.failed, "namespace");
    }
  });

  // Why: a later unreadable page must preserve earlier differences and the pages already seen.
  test("inspection keeps earlier results when page two fails, repeats a token or repeats an execution", async (t) => {
    for (const fault of ["failure", "token", "duplicate"]) {
      let pages = 0;
      const { connection } = recordingConnection(({ method, request }) => {
        if (method === "describeNamespace") return registered;
        if (request.namespace === itemRoute.namespace) {
          if (method === "describeWorkflowExecution") throw notFound();
          return {};
        }
        if (++pages === 2 && fault === "failure") throw failing(14);
        return {
          executions: [execution("wi/item", fault === "duplicate" ? "1" : String(pages), "WorkItemWorkflow")],
          nextPageToken: pages === 1 || (pages === 2 && fault === "token") ? new Uint8Array([9]) : undefined,
        };
      });
      t.mock.method(Connection, "connect", async () => connection);
      const [first, second] = await inspectTemporal("test", [request, { projectId: P2 }]);
      assert.equal(first?.state, "registered");
      assert.deepEqual(first.workflows[0]?.presence, { state: "missing" });
      assert.equal(second?.state, "incomplete", fault);
      assert.equal(second.failed, "running");
      assert.equal(second.running[0]?.runId, "1");
      assert.equal(pages, 2);
    }
  });

  // Why: losing the namespace after one exact read must preserve that observation.
  test("inspection retains exact reads when the namespace disappears", async (t) => {
    const { connection } = recordingConnection(({ method, request }) => {
      if (method !== "describeWorkflowExecution") return registeredPage(method);
      if (valueAt(request, "execution.workflowId") === itemRoute.workflowId) throw notFound();
      throw missingNamespace();
    });
    t.mock.method(Connection, "connect", async () => connection);
    const [report] = await inspectTemporal("test", [{ projectId: P1, routes: [itemRoute, stepRoute] }]);
    assert.equal(report?.state, "incomplete");
    assert.deepEqual(report.failed, stepRoute);
    assert.deepEqual(report.workflows[0]?.presence, { state: "missing" });
  });

  // Why: idle maintenance checks must include every page, even for unfamiliar workflow types.
  test("inspection reads all pages of running workflows", async (t) => {
    const token1 = new Uint8Array([1, 2]);
    const token2 = new Uint8Array([3]);
    const paginated = recordingConnection(({ method, request }) => {
      if (method === "describeNamespace") return registered;
      assert.equal(method, "listWorkflowExecutions");
      assert.equal(request.namespace, `proj-${P1}`);
      assert.equal(request.query, 'ExecutionStatus = "Running"');
      assert.equal(request.pageSize, 2);
      const token =
        request.nextPageToken instanceof Uint8Array ? Buffer.from(request.nextPageToken).toString("hex") : "";
      if (token === "")
        return {
          executions: [
            execution("wi/i1", "exec-i1", "WorkItemWorkflow"),
            execution("run/r1", "exec-r1", "session.RunWorkflow.v1"),
          ],
          nextPageToken: token1,
        };
      if (token === "0102")
        return {
          executions: [
            execution("hs/s1", "exec-s1", "humanDesk.HumanStepWorkflow.v1"),
            execution(`reconciler/${P2}`, "exec-foreign", "UnknownWorkflow"),
          ],
          nextPageToken: token2,
        };
      assert.equal(token, "03");
      return {
        executions: [execution("custom-job", "exec-custom", "CustomWorkflow", "other")],
        nextPageToken: new Uint8Array(0),
      };
    });

    t.mock.method(Connection, "connect", async () => paginated.connection);
    for (const badSize of [0, -1, 1.5, Number.NaN]) {
      await assert.rejects(inspectTemporal("test", [{ projectId: P1 }], { pageSize: badSize }), RouteMismatchError);
    }
    assert.equal(paginated.calls.length, 0);

    const [report] = await inspectTemporal("test", [{ projectId: P1 }], { pageSize: 2 });
    assert.equal(report?.state, "registered");
    const { running } = report;
    assert.equal(paginated.calls.length, 4);
    const listed = (
      workflowId: string,
      runId: string,
      type: string,
      target: { readonly kind: string; readonly id: string } | null,
      taskQueue = "control",
    ) => ({ workflowId, runId, type, taskQueue, target });
    assert.deepEqual(running, [
      listed("wi/i1", "exec-i1", "WorkItemWorkflow", { kind: "work_item", id: "i1" }),
      listed("run/r1", "exec-r1", "session.RunWorkflow.v1", { kind: "run", id: "r1" }),
      listed("hs/s1", "exec-s1", "humanDesk.HumanStepWorkflow.v1", { kind: "human_step", id: "s1" }),
      listed(`reconciler/${P2}`, "exec-foreign", "UnknownWorkflow", null),
      listed("custom-job", "exec-custom", "CustomWorkflow", null, "other"),
    ]);

    const incomplete = recordingConnection(({ method }) =>
      method === "describeNamespace"
        ? registered
        : {
            executions: [{ execution: { workflowId: "wi/i1" }, type: { name: "WorkItemWorkflow" } }],
            nextPageToken: new Uint8Array(0),
          },
    );
    t.mock.method(Connection, "connect", async () => incomplete.connection);
    assert.equal((await inspectTemporal("test", [request]))[0]?.state, "incomplete");
  });

  // Why: a caller can edit a stored route while inspection connects. Every RPC must still read the checked route.
  test("inspectTemporal snapshots stored routes and uses only read RPCs under the shared limit", async (t) => {
    const limit = { signal: new AbortController().signal, deadline: Date.now() + 60_000 };
    const live = recordingConnection(({ method }) => {
      if (method === "describeWorkflowExecution") return described(1);
      if (method === "getWorkflowExecutionHistory")
        return { history: { events: [startEvent(), startedChild("run/r1")] } };
      return registeredPage(method);
    });
    t.mock.method(Connection, "connect", async () => live.connection);
    const stored = { ...itemRoute };
    const pending = inspectTemporal("test", [{ projectId: P1, routes: [stored, itemRoute] }], { limit });
    stored.workflowId = "wi/changed";
    const [report] = await pending;
    assert.equal(report?.state, "registered");
    assert.ok(Object.isFrozen(report.workflows[0]?.route));
    assert.deepEqual(
      report.workflows.map(({ route, target }) => ({ route, target })),
      [{ route: itemRoute, target: { kind: "work_item", id: "i1" } }],
    );
    assert.deepEqual(
      live.calls.map(({ method }) => method),
      ["describeNamespace", "listWorkflowExecutions", "describeWorkflowExecution", "getWorkflowExecutionHistory"],
    );
    for (const call of live.calls.slice(2))
      assert.equal(valueAt(call.request, "execution.workflowId"), itemRoute.workflowId);
    for (const call of live.calls) {
      assert.equal(call.abort, limit.signal, call.method);
      assert.equal(call.deadline, limit.deadline, call.method);
    }
  });

  // Why: local recovery and backup callers pass only an address; bad inputs and expired limits must fail before opening a socket.
  test("inspectTemporal validates all requests and limits before connecting", async () => {
    for (const bad of [
      () => inspectTemporal("test", [{ projectId: "bad/id" as ProjectId }]),
      () => inspectTemporal("test", [{ projectId: P1, routes: [{ ...itemRoute, taskQueue: "run.h1" }] }]),
      () => inspectTemporal("test", [{ projectId: P1, routes: [{ ...itemRoute, workflowId: "plain" }] }]),
      () => inspectTemporal("", [{ projectId: P1 }]),
      () => inspectTemporal("   ", [{ projectId: P1 }]),
      () => inspectTemporal("127.0.0.1:1", [{ projectId: P1 }, { projectId: P2, routes: [itemRoute] }]),
      () => inspectTemporal("127.0.0.1:1", [{ projectId: P1 }], { pageSize: -1 }),
      () => inspectTemporal("127.0.0.1:1", [{ projectId: P1 }], { timeoutMs: 0 }),
    ]) {
      await assert.rejects(bad(), RouteMismatchError);
    }

    const aborted = new AbortController();
    aborted.abort();
    await assert.rejects(
      inspectTemporal("127.0.0.1:1", [{ projectId: P1 }], {
        limit: { signal: aborted.signal, deadline: Date.now() + 5_000 },
      }),
      { name: "AbortError" },
    );

    await assert.rejects(
      inspectTemporal("127.0.0.1:1", [{ projectId: P1 }], {
        limit: { signal: new AbortController().signal, deadline: Date.now() - 1 },
      }),
      /deadline exceeded before connecting/,
    );
  });
});
