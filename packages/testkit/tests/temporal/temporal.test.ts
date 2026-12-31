import { afterEach, beforeEach, describe, expect, it, jest, mock, spyOn } from "bun:test";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type ActivityHandler, implementActivity, type ProjectId } from "@acharapakha/factory-contracts";
import { type ActivityName, hostQueue } from "@acharapakha/factory-contracts/temporal";
import {
  type ActivityContext,
  assertNamespaceMode,
  buildRoute,
  type ContractKind,
  clientFor,
  contractPlaces,
  createActivityGuardInterceptor,
  createWorkers,
  DEPLOYMENT_NAME,
  DispatchContractError,
  type DispatchIntent,
  dispatchSink,
  ensureProjectNamespace,
  inspectTemporal,
  type ManagedWorker,
  outboxSink,
  RouteMismatchError,
  runWorkers,
  verifyRoute,
  type WorkerCreateParams,
  type WorkerRegistration,
  type WorkerSinks,
} from "@acharapakha/factory-platform/temporal";
import { Context } from "@temporalio/activity";
import {
  ApplicationFailure,
  Connection,
  NamespaceNotFoundError,
  WorkflowExecutionAlreadyStartedError,
  WorkflowUpdateFailedError,
} from "@temporalio/client";
import { DefaultLogger, defaultPayloadConverter, NativeConnection, Worker } from "@temporalio/worker";
import type { WorkflowInfo } from "@temporalio/workflow";
import { parse } from "yaml";
import { MemoryTemporal, workflowBundle as memoryWorkflowBundle } from "../../src/memory-temporal.ts";
import { intake } from "./relay-fixture.ts";
import type { ObservationSinks } from "./sink-workflows.ts";

const P1 = "11111111-aaaa-4111-8111-111111111111" as ProjectId;
const P2 = "22222222-bbbb-4222-8222-222222222222" as ProjectId;
const itemRoute = buildRoute({ kind: "work_item", projectId: P1, itemId: "i1" });
const stepRoute = buildRoute({ kind: "human_step", projectId: P1, stepId: "s1" });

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
      if (next === undefined) expect(target).toMatch(/^urn:factory:settings:Settings(Key|ApplyPoint):1$/);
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
  const schema = schemas.get(id) ?? expect.unreachable(`no schema ${id}`);
  visit(schema, schema, "", "", []);
  return found;
}

/** IDs that name something other than the workflow the contract goes to or comes from. */
const OTHERS: Readonly<Record<string, readonly string[]>> = {
  "context.recordSummary.v1": ["outcome.successorRunId"],
  "effect.dispatch.v1": ["stepId"], // a step of the effect, not a human step
  "effect.propose.v1": ["steps[].stepId"],
  "effect.reconcile.v1": ["stepId"],
  "gate.verifyRepair.v1": ["repairItemId"],
  "intake.admitLinked.v1": ["sourceItemId"],
  "pipeline.linkedOutcome.v1": [
    "outcome.sourceItemId",
    "outcome.waitingItems[].itemId",
    "outcome.waitingItems[].disposition.itemIds[]",
  ],
  "session.RunWorkflow.v1": ["delegation.parentRunId", "predecessor.runId"],
  "session.recordAssembly.v1": ["delegation.parentRunId"],
  "session.successorStarted.v1": ["successorRunId"],
};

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
        // Simulate the transport reporting an expired RPC.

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
  commandKey: ["0b0f6c1e", "0c7c-5d1c-9d53-3d1f5a4a7c11"].join("-"),
  projectId: P1,
  itemId: "i1",
} as const;

const cancelled = (projectId: string, stepId: string) => ({ projectId, stepId, reason: "owner_cancelled" });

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

const described = (status: number, length = 1) => ({
  workflowExecutionInfo: {
    execution: { workflowId: "wi/i1", runId: "last" },
    type: { name: "WorkItemWorkflow" },
    status,
    historyLength: { toNumber: () => length },
    startTime: {},
  },
});

const startedChild = (workflowId: string) => ({
  childWorkflowExecutionStartedEventAttributes: { workflowExecution: { workflowId } },
});
const startEvent = (continuedExecutionRunId?: string) => ({
  workflowExecutionStartedEventAttributes: { continuedExecutionRunId },
});
const continued = { workflowExecutionContinuedAsNewEventAttributes: { newExecutionRunId: "last" } };

const echoBundle = () => memoryWorkflowBundle(fileURLToPath(new URL("./live-workflows.ts", import.meta.url)));
const observationBundle = () => memoryWorkflowBundle(fileURLToPath(new URL("./sink-workflows.ts", import.meta.url)));

type TemporalService = Connection["workflowService"];
type HistoryEvent = NonNullable<
  NonNullable<Awaited<ReturnType<TemporalService["getWorkflowExecutionHistory"]>>["history"]>["events"]
>[number];
type MemoryRpc<K extends keyof TemporalService> = TemporalService[K] extends (request: infer Request) => unknown
  ? (request: Request) => Promise<unknown>
  : never;
type Payloads = NonNullable<Parameters<TemporalService["startWorkflowExecution"]>[0]["input"]>;
type StoredWorkflow = {
  firstRunId: string;
  child?: true;
  type: string;
  taskQueue: string;
  signals: Map<string, string>;
  updates: Map<string, { runId: string; result: unknown }>;
};
type MemoryNamespace = { engine: MemoryTemporal; workflows: Map<string, StoredWorkflow> };

const decodeArgs = (args?: Payloads | null): unknown[] =>
  (args?.payloads ?? []).map((payload) => defaultPayloadConverter.fromPayload(payload));
const encoded = (value: unknown) => ({ payloads: [defaultPayloadConverter.toPayload(value)] });
const rpcFailure = (code: number, message: string) => Object.assign(new Error(message), { code });

function required<T>(value: T | null | undefined): T {
  if (value == null || value === "") throw new Error("Missing field in Temporal request or history");
  return value;
}

/** The SDK client runs against in-memory workflow activations with a typed store for RPC metadata. */
function memoryTemporalService(cleanups: (() => void | PromiseLike<void>)[]) {
  const namespaces = new Map<string, MemoryNamespace>();
  const registered = new Set<string>();
  const calls: string[] = [];
  const namespace = (name?: string | null) => {
    const store = namespaces.get(required(name));
    if (!store) throw new NamespaceNotFoundError(required(name));
    return store;
  };
  const lookup = (store: MemoryNamespace, id: string) => {
    const record = store.workflows.get(id);
    if (!record) throw notFound();
    return record;
  };

  function remember(store: MemoryNamespace, id: string, type: string, taskQueue: string, firstRunId: string) {
    store.workflows.set(id, { firstRunId, type, taskQueue, signals: new Map(), updates: new Map() });
  }

  async function latest(store: MemoryNamespace, id: string, record: StoredWorkflow) {
    for (let runId = record.firstRunId; ; ) {
      const events = (await store.engine.getHandle(id, record.child ? undefined : runId).fetchHistory()).events ?? [];
      const next = events.at(-1)?.workflowExecutionContinuedAsNewEventAttributes?.newExecutionRunId;
      if (!next) return { runId, events };
      runId = next;
    }
  }

  const service = {
    async registerNamespace({ namespace: name }) {
      namespace(name);
      registered.add(required(name));
      return {};
    },
    async describeNamespace({ namespace: name }) {
      namespace(name);
      return { namespaceInfo: { state: registered.has(required(name)) ? 1 : 0 } };
    },
    async startWorkflowExecution(request) {
      const store = namespace(request.namespace);
      const workflowId = required(request.workflowId);
      const type = required(request.workflowType?.name);
      const taskQueue = required(request.taskQueue?.name);
      expect(request.workflowIdReusePolicy).toBe(3);
      if (store.workflows.has(workflowId)) throw rpcFailure(6, "already started");
      const { firstExecutionRunId } = await store.engine.start(type, {
        workflowId,
        taskQueue,
        args: decodeArgs(request.input),
        workflowIdReusePolicy: "REJECT_DUPLICATE",
      });
      remember(store, workflowId, type, taskQueue, firstExecutionRunId);
      return { runId: firstExecutionRunId };
    },
    async signalWithStartWorkflowExecution(request) {
      const store = namespace(request.namespace);
      const workflowId = required(request.workflowId);
      const type = required(request.workflowType?.name);
      const taskQueue = required(request.taskQueue?.name);
      const requestId = required(request.requestId);
      const identity = required(request.identity);
      expect(request.workflowIdReusePolicy).toBe(3);
      expect(identity).toBe(`outbox/${requestId}`);
      const previous = store.workflows.get(workflowId);
      if (previous?.signals.has(requestId)) return { runId: previous.firstRunId };
      if (previous && (await store.engine.getHandle(workflowId).describe()).status.name !== "RUNNING") {
        throw rpcFailure(6, "already started");
      }
      const { signaledRunId } = await store.engine.signalWithStart(type, {
        workflowId,
        taskQueue,
        args: decodeArgs(request.input),
        workflowIdReusePolicy: "REJECT_DUPLICATE",
        signal: required(request.signalName),
        signalArgs: decodeArgs(request.signalInput),
      });
      if (!previous) remember(store, workflowId, type, taskQueue, signaledRunId);
      lookup(store, workflowId).signals.set(requestId, identity);
      return { runId: signaledRunId };
    },
    async updateWorkflowExecution(request) {
      const store = namespace(request.namespace);
      const workflowId = required(request.workflowExecution?.workflowId);
      const record = lookup(store, workflowId);
      const updateId = required(request.request?.meta?.updateId);
      const { runId } = await latest(store, workflowId, record);
      const result = await store.engine
        .getHandle(workflowId, runId)
        .executeUpdate(required(request.request?.input?.name), { args: decodeArgs(request.request?.input?.args) });
      record.updates.set(updateId, { runId, result });
      return {
        stage: 3,
        updateRef: { workflowExecution: { runId, workflowId }, updateId },
        outcome: { success: encoded(result) },
      };
    },
    async pollWorkflowExecutionUpdate(request) {
      const store = namespace(request.namespace);
      const record = lookup(store, required(request.updateRef?.workflowExecution?.workflowId));
      const saved = required(record.updates.get(required(request.updateRef?.updateId)));
      expect(request.updateRef?.workflowExecution?.runId).toBe(saved.runId);
      return { outcome: { success: encoded(saved.result) } };
    },
    async getWorkflowExecutionHistory(request) {
      const store = namespace(request.namespace);
      const id = required(request.execution?.workflowId);
      const record = lookup(store, id);
      if (request.waitNewEvent) {
        await store.engine.getHandle(id, request.execution?.runId ?? undefined).result();
      }
      const current = await latest(store, id, record);
      const runId = request.execution?.runId || current.runId;
      const events = (await store.engine.getHandle(id, record.child ? undefined : runId).fetchHistory()).events ?? [];
      if (request.waitNewEvent) return { history: { events: [required(events.at(-1))] } };
      // The VM records activation inputs. Add the service's execution metadata to those events.
      const predecessor = runId === current.runId && runId !== record.firstRunId ? record.firstRunId : undefined;
      const identities = [...record.signals.values()];
      let signalIndex = 0;
      const history = events.flatMap<HistoryEvent>((event) => {
        if (event.workflowExecutionStartedEventAttributes)
          return [
            {
              ...event,
              workflowExecutionStartedEventAttributes: {
                ...event.workflowExecutionStartedEventAttributes,
                originalExecutionRunId: runId,
                ...(predecessor === undefined ? {} : { continuedExecutionRunId: predecessor }),
              },
            },
          ];
        if (event.workflowExecutionSignaledEventAttributes)
          return [
            {
              ...event,
              workflowExecutionSignaledEventAttributes: {
                ...event.workflowExecutionSignaledEventAttributes,
                identity: required(identities[signalIndex++]),
              },
            },
          ];
        // The VM emits the initiation and executes the child. Supply the service's child-start record.
        const child = event.startChildWorkflowExecutionInitiatedEventAttributes;
        if (child) {
          const workflowId = required(child.workflowId);
          lookup(store, workflowId);
          return [event, { childWorkflowExecutionStartedEventAttributes: { workflowExecution: { workflowId } } }];
        }
        if (event.workflowExecutionCompletedEventAttributes)
          return [
            ...[...record.updates]
              .filter(([, update]) => update.runId === runId)
              .map(([protocolInstanceId]) => ({
                workflowExecutionUpdateAcceptedEventAttributes: { protocolInstanceId },
              })),
            event,
          ];
        return [event];
      });
      const firstEventId = required(events[0]?.eventId);
      return { history: { events: history.map((event, index) => ({ ...event, eventId: firstEventId.add(index) })) } };
    },
    async describeWorkflowExecution({ namespace: name, execution }) {
      const store = namespace(name);
      const workflowId = required(execution?.workflowId);
      const record = lookup(store, workflowId);
      const { runId, events } = await latest(store, workflowId, record);
      const { status } = await store.engine.getHandle(workflowId, record.child ? undefined : runId).describe();
      const statuses: Readonly<Record<string, 1 | 2 | 5>> = { RUNNING: 1, COMPLETED: 2, TERMINATED: 5 };
      const statusCode = statuses[status.name];
      return {
        workflowExecutionInfo: {
          execution: { workflowId, runId },
          type: { name: record.type },
          taskQueue: record.taskQueue,
          status: required(statusCode),
          historyLength: events.at(-1)?.eventId ?? null,
          startTime: required(events[0]?.eventTime),
        },
      };
    },
    async listWorkflowExecutions({ namespace: name, query, pageSize, nextPageToken }) {
      const store = namespace(name);
      expect(query).toBe('ExecutionStatus = "Running"');
      const running = [];
      for (const [workflowId, record] of store.workflows) {
        const { runId } = await latest(store, workflowId, record);
        if (
          (await store.engine.getHandle(workflowId, record.child ? undefined : runId).describe()).status.name ===
          "RUNNING"
        ) {
          running.push({ execution: { workflowId, runId }, type: { name: record.type }, taskQueue: record.taskQueue });
        }
      }
      const offset = nextPageToken?.[0] ?? 0;
      const end = offset + required(pageSize);
      return {
        executions: running.slice(offset, end),
        nextPageToken: end < running.length ? Uint8Array.of(end) : new Uint8Array(),
      };
    },
  } satisfies {
    [K in
      | "registerNamespace"
      | "describeNamespace"
      | "startWorkflowExecution"
      | "signalWithStartWorkflowExecution"
      | "updateWorkflowExecution"
      | "pollWorkflowExecutionUpdate"
      | "getWorkflowExecutionHistory"
      | "describeWorkflowExecution"
      | "listWorkflowExecutions"]: MemoryRpc<K>;
  };

  const workflowService = new Proxy(service, {
    get(target, key: keyof typeof service) {
      if (!(key in target)) throw new Error(`Unexpected Temporal RPC ${key}`);
      calls.push(key);
      return target[key];
    },
  });
  const close = mock(async () => {});
  const connection = {
    workflowService,
    close,
    withDeadline: <T>(_deadline: number, fn: () => T) => fn(),
    withAbortSignal: <T>(_signal: AbortSignal, fn: () => T) => fn(),
  } as unknown as Connection;

  return {
    connection,
    calls,
    close,
    async project(projectId: ProjectId, bundle = echoBundle()) {
      const name = `proj-${projectId}`;
      const engine = new MemoryTemporal(await bundle, ["pipeline.recordTransition.v1", "session.teardown.v1"], {
        namespace: name,
      });
      const store = { engine, workflows: new Map<string, StoredWorkflow>() };
      namespaces.set(name, store);
      cleanups.push(() => engine.teardown());
      expect(await ensureProjectNamespace(connection, projectId)).toBe(name);
      return {
        engine,
        async rememberChild(parentId: string, parentRunId: string) {
          const { events } = await engine.getHandle(parentId, parentRunId).fetchHistory();
          const child = required(
            events?.find((event) => event.startChildWorkflowExecutionInitiatedEventAttributes)
              ?.startChildWorkflowExecutionInitiatedEventAttributes,
          );
          const id = required(child.workflowId);
          await engine.getHandle(id).describe();
          // The VM's child handle addresses the latest run without exposing its run ID.
          remember(store, id, required(child.workflowType?.name), "control", randomUUID());
          lookup(store, id).child = true;
        },
      };
    },
  };
}

const memoryUnused = implementActivity("pipeline.recordTransition.v1", async () => {
  throw new Error("unexpected transition");
});

function memoryWorker(engine: MemoryTemporal, params: WorkerCreateParams) {
  expect(params.namespace).toBe(engine.namespace);
  const worker = engine.worker({
    taskQueue: params.taskQueue,
    activities: Object.fromEntries(
      Object.entries(params.activities).map(([name, fn]) => [
        name,
        async (...args: unknown[]) => (fn as (...values: unknown[]) => unknown)(...args),
      ]),
    ),
    ...(params.interceptors?.activity && { interceptors: params.interceptors.activity }),
    ...(params.sinks && { sinks: params.sinks }),
  });
  const stopped = Promise.withResolvers<void>();
  return {
    run: () => stopped.promise,
    shutdown() {
      worker.shutdown();
      stopped.resolve();
    },
  };
}

const controlFor = (
  projectId: ProjectId,
  workflowBundle: { code: string },
): Extract<WorkerRegistration, { role: "control" }> => ({
  role: "control",
  projectId,
  workflowBundle,
  activities: [memoryUnused],
});

function memoryRunInput(projectId: ProjectId, hostId: string) {
  return {
    projectId,
    runId: "r1",
    stageRuntime: { projectId },
    queue: hostQueue(hostId),
    request: {
      projectId,
      runId: "r1",
      assignmentId: "t1",
      fence: { runId: "r1", attemptId: "a1", generation: 1 },
      sessionId: "x1",
    },
  };
}

function nativeMemoryConnection() {
  const close = mock(async () => {});
  const connection = { close } as unknown as NativeConnection;
  const connect = spyOn(NativeConnection, "connect").mockResolvedValue(connection);
  return { close, connect, connection };
}

async function memoryWorkerProcess(temporal: ReturnType<typeof memoryTemporalService>) {
  const bundle = await echoBundle();
  const { engine } = await temporal.project(P1, Promise.resolve(bundle));
  const { close } = nativeMemoryConnection();
  // Model the SDK's signal delivery, including a stop requested before worker creation finishes.
  const sigterm = new AbortController();
  const ready = Promise.withResolvers<void>();
  const stopped = mock(() => {});
  const running = runWorkers(
    "memory",
    {
      registrations: [controlFor(P1, bundle)],
      workerFactory: async (params) => {
        const worker = memoryWorker(engine, params);
        const shutdown = () => {
          worker.shutdown();
          stopped();
        };
        if (sigterm.signal.aborted) shutdown();
        else sigterm.signal.addEventListener("abort", shutdown, { once: true });
        return worker;
      },
    },
    ready.resolve,
  );
  return { client: clientFor(temporal.connection, P1), ready: ready.promise, running, sigterm, stopped, close };
}

describe("temporal", () => {
  afterEach(() => {
    mock.restore();
  });

  describe("routes", () => {
    // Why: shared mode is deferred; starting with it must fail closed with a clear message.
    it("refuses shared and unknown namespace modes", () => {
      expect(assertNamespaceMode("per_project")).toBe("per_project");
      expect(() => assertNamespaceMode("shared")).toThrow(/shared.*not supported/i);
      expect(() => assertNamespaceMode("other")).toThrow(/namespace_mode/i);
    });

    // Why: stored routes and running workflows depend on these exact names.
    it("derives namespace, workflow ID and queue from the target", () => {
      const base = { mode: "per_project", projectId: P1, namespace: `proj-${P1}`, taskQueue: "control" };
      expect<unknown>(itemRoute).toStrictEqual({ ...base, workflowId: "wi/i1" });
      expect<unknown>(stepRoute).toStrictEqual({ ...base, workflowId: "hs/s1" });
      expect<unknown>(buildRoute({ kind: "run", projectId: P1, runId: "r1" })).toStrictEqual({
        ...base,
        workflowId: "run/r1",
      });
      expect<unknown>(buildRoute({ kind: "reconciler", projectId: P1 })).toStrictEqual({
        ...base,
        workflowId: `reconciler/${P1}`,
      });
      expect(() => buildRoute({ kind: "work_item", projectId: "bad/id" as ProjectId, itemId: "i1" })).toThrow();
      expect(() => buildRoute({ kind: "work_item", projectId: P1, itemId: "../escape" })).toThrow(RouteMismatchError);
    });

    // Why: a stored route is data. Any field that its project and target don't derive must be refused.
    it("refuses a stored route with a foreign namespace, queue or workflow ID", () => {
      expect(verifyRoute(itemRoute)).toStrictEqual({ kind: "work_item", id: "i1" });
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
        expect(() => verifyRoute({ ...itemRoute, ...wrong }), JSON.stringify(wrong)).toThrow(RouteMismatchError);
      }
      for (const route of [null, undefined, "wi/i1"]) {
        expect(() => verifyRoute(route as unknown as typeof itemRoute)).toThrow(RouteMismatchError);
      }
    });
  });

  // Why: the guard trusts this table. A place that the contract doesn't have, or an ID it leaves out, would let a wrong route pass.
  it("the places table names every identity that the contract schemas declare", () => {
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
      expect<unknown>([...places.workflows].sort(), id).toStrictEqual(declared.map((name) => kinds[name]).sort());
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
      expect([...inTable, ...(OTHERS[id] ?? [])].sort(), id).toStrictEqual(inSchema.sort());

      const [family, name] = input.split(":").slice(2);
      const folder = new URL(`fixtures/valid/${family}/${name}/`, CONTRACTS);
      for (const file of readdirSync(folder)) {
        const { value }: { value: unknown } = JSON.parse(readFileSync(new URL(file, folder), "utf8"));
        for (const place of listed.filter((entry) => !entry.endsWith("?"))) {
          expect(typeof valueAt(value, place), `${id}: ${file} has no ${place}`).toBe("string");
        }
      }
    }
  });

  describe("clientFor and dispatchSink", () => {
    const sinkOn = (connection: Connection) => dispatchSink((projectId) => clientFor(connection, projectId));

    // Why: the namespace on the wire is the only thing that separates two projects with the same item ID.
    it("every request carries the client's own namespace", async () => {
      const { connection, calls } = recordingConnection();
      for (const projectId of [P1, P2]) {
        const route = buildRoute({ kind: "human_step", projectId, stepId: "s1" });
        await clientFor(connection, projectId).signal(route, "humanDesk.stepCancelled.v1", cancelled(projectId, "s1"));
      }
      expect(calls.map(({ request }) => request.namespace)).toStrictEqual([`proj-${P1}`, `proj-${P2}`]);
      await expect(
        clientFor(connection, P2).signal(stepRoute, "humanDesk.stepCancelled.v1", cancelled(P1, "s1")),
      ).rejects.toThrow(RouteMismatchError);
      if (calls.length !== 2) expect.unreachable();
    });

    // Why: each of these is a valid contract sent to the wrong place. None may reach Temporal.
    it("refuses a valid payload for another project, item, step or receiver", async () => {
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
        await expect(sink.dispatch(intent), label).rejects.toThrow(RouteMismatchError);
      }
      expect(calls).toStrictEqual([]);

      await sink.dispatch({ ...start, route: stepRoute, input: { stepId: "s1", scope: { projectId: P1 } } });
      await sink.dispatch({ ...cancel, route: stepRoute, payload: cancelled(P1, "s1") });
      expect(calls.map(({ method }) => method)).toStrictEqual(["startWorkflowExecution", "signalWorkflowExecution"]);
    });

    // Why: the SDK reads the input again after our checks. A caller that reuses its object would send unchecked IDs.
    it("sends the input that was checked, not what the caller's object says later", async () => {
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
      await sinkOn(connection).dispatch({
        kind: "signal",
        route: stepRoute,
        signal: cancel,
        payload: changing(steady),
      });
      const sent = JSON.stringify(calls, (_key, value: unknown) =>
        value instanceof Uint8Array ? Buffer.from(value).toString() : value,
      );
      if (calls.length !== 5) expect.unreachable();
      if (!sent.includes(`\\"projectId\\":\\"${P1}`)) expect.unreachable(sent);
      if (sent.includes(P2)) expect.unreachable(sent);
    });

    // Why: a run started with another project's stage runtime would work with that project's settings.
    it("refuses a run start whose stage runtime belongs to another project", async () => {
      const { connection, calls } = recordingConnection();
      const route = buildRoute({ kind: "run", projectId: P1, runId: "r1" });
      const start = (projectId: string) =>
        clientFor(connection, P1).start(route, "session.RunWorkflow.v1", {
          projectId: P1,
          runId: "r1",
          stageRuntime: { projectId },
        });
      await expect(start(P2)).rejects.toThrow(RouteMismatchError);
      if (calls.length !== 0) expect.unreachable();
      await start(P1);
    });

    // Why: stored intents are data. What this build doesn't declare must fail, never pass as sent.
    it("refuses undeclared contracts, invalid inputs and unknown kinds", async () => {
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
        await expect(sink.dispatch(intent as unknown as DispatchIntent), intent.kind).rejects.toThrow(
          DispatchContractError,
        );
      }
      expect(calls).toStrictEqual([]);
    });

    // Why: Temporal applies one Update ID once, so a replayed owner command must carry the same ID.
    it("the owner command's key is the Update ID on every attempt", async () => {
      const { connection, calls } = recordingConnection(({ request }) => ({
        stage: 3,
        updateRef: { workflowExecution: { workflowId: "wi/i1", runId: "exec-1" } },
        outcome: { success: { payloads: [] } },
        request,
      }));
      const intent = {
        kind: "update",
        route: itemRoute,
        update: "pipeline.ownerCommand.v1",
        payload: COMMAND,
      } as const;
      for (let attempt = 0; attempt < 2; attempt++) {
        const result = await sinkOn(connection).dispatch(intent);
        expect(result).toStrictEqual({ kind: "update", outcome: { state: "completed", result: undefined } });
      }
      expect(calls.map(({ request }) => valueAt(request, "request.meta.updateId"))).toStrictEqual([
        COMMAND.commandKey,
        COMMAND.commandKey,
      ]);
    });

    // Why: an accepted Update that never completes must not hold the dispatcher forever.
    it("an Update without a result before the deadline is uncertain, with its ID", async () => {
      const { connection } = recordingConnection(() => undefined);
      const outcome = await clientFor(connection, P1, { updateTimeoutMs: 20 }).update(
        itemRoute,
        "pipeline.ownerCommand.v1",
        COMMAND,
      );
      expect(outcome).toStrictEqual({ state: "uncertain", updateId: COMMAND.commandKey });
    });
  });

  describe("workers", () => {
    // Why: a control worker needs the database and a host worker must not have it, so an activity runs only in its declared role.
    it("creates one worker per queue and refuses registrations that can't be right", async () => {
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
        await expect(createWorkers({ registrations, workerFactory }), message).rejects.toThrow(new RegExp(message));
      }
      await expect(createWorkers({ namespaceMode: "shared", registrations: [host], workerFactory })).rejects.toThrow(
        /shared.*not supported/i,
      );
      expect(created).toStrictEqual([]);

      await createWorkers({ registrations: [{ ...control, buildId: "build-1" }, host], workerFactory });
      expect(
        created.map(({ namespace, taskQueue, buildId, activities }) => [
          namespace,
          taskQueue,
          buildId,
          Object.keys(activities),
        ]),
      ).toStrictEqual([
        [`proj-${P1}`, "control", "build-1", ["pipeline.recordTransition.v1"]],
        [`proj-${P1}`, "run.h1", undefined, ["session.teardown.v1"]],
      ]);
    });

    // Why: Temporal waits for returned promises and logs failed calls with the workflow's private details.
    it("control sinks run immediately, return nothing and report only a fixed failure code", async () => {
      const errors = spyOn(console, "error").mockImplementation(() => {});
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
      if (!record?.callDuringReplay) expect.unreachable();
      expect(created.slice(1).map((worker) => worker.sinks)).toStrictEqual([undefined, undefined]);
      const info = { workflowId: "private workflow" } as WorkflowInfo;
      for (const step of ["pending", "throw", "reject"]) {
        expect(record.fn(info, step)).toBe(undefined);
        expect(seen.pop()).toStrictEqual([info.workflowId, step]);
      }
      await Promise.resolve();
      expect(errors.mock.calls.map((call) => call)).toStrictEqual([["workflow_sink_failed"], ["workflow_sink_failed"]]);
    });

    // Why: a worker process without registrations must say so at once, not wait for a server.
    it("runWorkers checks the registrations before it connects", async () => {
      await expect(runWorkers("127.0.0.1:1", { registrations: [{ ...host, activities: [] }] })).rejects.toThrow(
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

    // An unanswered poll must not hide a failed start. A normal stop still waits for the activity.
    describe("", () => {
      beforeEach(() => jest.useFakeTimers());
      afterEach(() => jest.useRealTimers());

      it("only a failed group gives up on a stalled worker after ten seconds", async () => {
        const pending = Promise.withResolvers<void>();
        const group = await createWorkers({
          registrations: [host],
          workerFactory: async () => ({ run: () => pending.promise, shutdown() {} }),
        });
        let over = false;
        const running = group.run().finally(() => {
          over = true;
        });
        const failure = expect(running).rejects.toThrow("start failed");
        group.shutdown();
        await jest.advanceTimersByTimeAsync(60000);
        expect(over).toBe(false);
        group.fail(Error("start failed"));
        group.fail(Error("shutdown failed"));
        await jest.advanceTimersByTimeAsync(9999);
        expect(over).toBe(false);
        await jest.advanceTimersByTimeAsync(1);
        await failure;
        pending.resolve();
      });
    });

    // Why: a sibling left polling keeps the shared connection in use, and closing it then hides the first error.
    it("one failed worker stops the others, and the first error is reported", async () => {
      const workers = [fakeWorker(), fakeWorker(new Error("poll failed")), fakeWorker()];
      const queue = [...workers];
      const group = await createWorkers({
        registrations: [control, host, { ...host, hostId: "h2" }],
        workerFactory: async () => queue.shift() ?? expect.unreachable("too many workers"),
      });
      await expect(group.run()).rejects.toThrow(/poll failed/);
      expect(workers.map(({ state }) => state)).toStrictEqual(["stopped", "stopped", "stopped"]);
    });

    // Why: a worker that was created holds the connection until it stops, so a failed start must stop it.
    it("a worker that can't be created stops the ones before it", async () => {
      const first = fakeWorker();
      const queue = [first];
      const workerFactory = async () => {
        const next = queue.shift();
        if (next === undefined) throw new Error("create failed");
        return next;
      };
      await expect(createWorkers({ registrations: [control, host], workerFactory })).rejects.toThrow(/create failed/);
      if (first.state !== "stopped") expect.unreachable();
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
    it("runs the handler only for the declared workflow and its own IDs", async () => {
      let ran = 0;
      const handler = async () => {
        ran++;
        return "ran";
      };
      const runTurn = { activityType: "session.runTurn.v1" };
      if ((await guarded({}, TEARDOWN, handler)).result !== "ran") expect.unreachable();
      if ((await guarded(runTurn, RUN_TURN, handler)).result !== "ran") expect.unreachable();
      if (ran !== 2) expect.unreachable();

      const wrong: Record<string, [Partial<ActivityContext["info"]>, unknown]> = {
        namespace: [{ workflowNamespace: `proj-${P2}` }, TEARDOWN],
        queue: [{ taskQueue: "run.h2" }, TEARDOWN],
        "no workflow": [{ workflowExecution: undefined }, TEARDOWN],
        "unknown workflow ID": [{ workflowExecution: { workflowId: "other" } }, TEARDOWN],
        "undeclared caller": [
          { workflowExecution: { workflowId: "wi/r1" }, workflowType: "WorkItemWorkflow" },
          TEARDOWN,
        ],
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
        await expect(guarded(info, payload, handler), label).rejects.toMatchObject({
          nonRetryable: true,
          type: "route_mismatch",
        });
      }
      if (ran !== 2) expect.unreachable();
    });

    // Why: an effect's stepId names an effect step; reading it as the human step would refuse valid work.
    it("compares only the declared places", async () => {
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
      expect(await guard.execute({ args: [payload], headers: {} }, async () => "ran")).toBe("ran");
    });

    // Why: the SDK gives every activity a client on the worker's connection, which reaches other namespaces.
    it("takes the Temporal client away from the activity", async () => {
      const { context } = await guarded({}, TEARDOWN);
      expect(() => context.client).toThrow(/no Temporal client/);
    });
  });

  // A continuation or a different item's plan must never become the initial state of an item.
  it("item dispatch checks both inputs before sending a single signal with start", async () => {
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
      expect(await sink.dispatch({ ...row, ...change })).toBe("invalid_dispatch_contract");
    expect(await sink.dispatch({ ...row, target: "other" })).toBe("route_mismatch");
    expect(await sink.dispatch({ ...row, contract: "urn:factory:session:RunCommandSignal:1" })).toBe(
      "invalid_dispatch_contract",
    );
    if (calls.length !== 0) expect.unreachable();
    expect(await sink.dispatch(row)).toBe("delivered");
    expect(calls.map((c) => c.method)).toStrictEqual(["signalWithStartWorkflowExecution"]);
    const request = calls[0]?.request;
    if (request?.workflowIdReusePolicy !== 3) expect.unreachable();
    if (request?.workflowId !== "wi/i1") expect.unreachable();
    expect(request?.namespace).toBe(itemRoute.namespace);
    expect(request?.requestId).toBe(row.id);
    if (request?.signalName !== "pipeline.intakeReceived.v1") expect.unreachable();
  });

  // Both direct start paths must reject reuse even when a prior execution has ended.
  it("every start refuses a previously completed workflow ID", async () => {
    const { connection, calls } = recordingConnection();
    const client = clientFor(connection, P1);
    const {
      preconditions: { start },
      payload,
    } = intake(P1);
    await client.start(itemRoute, "WorkItemWorkflow", start);
    await client.signalWithStart(itemRoute, "WorkItemWorkflow", start, "pipeline.intakeReceived.v1", payload);
    expect(calls.map((c) => c.request.workflowIdReusePolicy)).toStrictEqual([3, 3]);
  });

  // A signal retry racing its first RPC must use the same request ID, even on a fresh client.
  it("reconciliation follows earlier runs and compares the signal delivery identity", async () => {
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
    for (let i = 0; i < 2; i++) expect(await outboxSink(clientFor(connection, P1)).dispatch(row)).toBe("delivered");
    expect(calls.map((c) => c.request.requestId)).toStrictEqual([row.id, row.id]);
    const relay = outboxSink(clientFor(connection, P1));
    expect(await relay.check(row)).toBe("duplicate");
    expect(await relay.check({ ...row, id: "another" })).toBe("absent");
    if (calls.length !== 6) expect.unreachable();
  });

  // Retrieving an Update from its accepting run takes priority over a later close.
  it("reconciliation reads the recorded Update and never interprets a lookup failure as absence", async () => {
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
    expect<unknown>(await relay.check(row)).toStrictEqual(applied);
    expect(calls.map((c) => c.method)).toStrictEqual(["getWorkflowExecutionHistory", "pollWorkflowExecutionUpdate"]);
    expect<unknown>(await relay.check({ ...row, payload: { ...COMMAND, variant: "cancel" } })).toStrictEqual(applied);
    expect(await relay.dispatch({ ...row, dedupeKey: "other" })).toBe("invalid_dispatch_contract");
    const failed = recordingConnection(() => {
      throw new Error("offline");
    });
    await expect(outboxSink(clientFor(failed.connection, P1)).check(row)).rejects.toThrow(/offline/);
  });

  // A missing predecessor could contain the answer. Only a complete history can prove refusal.
  it("a gap leaves delivery uncertain while a confirmed closed target has no receiver for a new Update", async () => {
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
    let ended = true;
    const gap = recordingConnection(({ request }) => {
      if (JSON.stringify(request.execution).includes("missing"))
        throw Object.assign(new Error("history unavailable"), { code: 5 });
      const answer = closed("missing");
      if (!ended) answer.history.events.pop();
      return answer;
    });
    const retry = outboxSink(clientFor(gap.connection, P1));
    await expect(retry.check(row)).rejects.toThrow(/history unavailable/);
    const cancel = { ...COMMAND, variant: "cancel" };
    await expect(retry.check({ ...row, payload: { ...cancel, runId: "run-1" } })).rejects.toThrow(
      /history unavailable/,
    );
    // Only a whole-item cancel can be settled by a separate inspection of the item and runs.
    expect(await retry.check({ ...row, payload: cancel })).toBe("target_not_found");
    ended = false;
    await expect(retry.check({ ...row, payload: cancel })).rejects.toThrow(/history unavailable/);
    const complete = recordingConnection(() => closed());
    const relay = outboxSink(clientFor(complete.connection, P1));
    expect(await relay.check(row)).toBe("target_not_found");
    expect(await relay.check({ ...row, target: "wrong" })).toBe("route_mismatch");
    if (complete.calls.length !== 1) expect.unreachable();
  });

  // Stage gates and optional confidence belong to the workflow.
  it("item delivery accepts a ship gate without a ship plan or type confidence", async () => {
    const row = intake(P1);
    const { typeConfidence: _, ...start } = row.preconditions.start;
    const sink = outboxSink(clientFor(recordingConnection().connection, P1));
    expect(
      await sink.dispatch({
        ...row,
        preconditions: { start: { ...start, stagePlans: { build: { gates: ["ship_gate"], tasks: [] } } } },
      }),
    ).toBe("delivered");
  });

  // ALREADY_EXISTS identifies the workflow, not the signal.
  it("closed intake is rejected unless this delivery is in history", async () => {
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
    expect(await sink.dispatch(late)).toBe("target_rejected");
    expect(await sink.check(late)).toBe("target_rejected");
    expect(await sink.dispatch(row)).toBe("duplicate");
  });

  // A missing workflow can be started, but a signal alone cannot reach it.
  it("a missing receiver rejects a signal, infrastructure errors stay uncertain", async () => {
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
      if (code === 14) await expect(sink.dispatch(row)).rejects.toThrow(/failure/);
      else expect(await sink.dispatch(row)).toBe(code === 5 ? "target_not_found" : "target_rejected");
      if (code === 5) expect(await sink.check(row)).toBe("absent");
    }
  });

  // Why: a missing receiver is the only refusal that may end an item, so no other one may look like it.
  it("a command to a missing workflow has its own answer, apart from every other refusal", async () => {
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
    expect(answers).toStrictEqual(["target_not_found", ...Array(4).fill("target_rejected")]);
  });

  // Why: a missing namespace has the same code as a missing workflow, and only its details tell them apart.
  it("a signal to a missing namespace does not say that its workflow is missing", async () => {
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
    expect(answers).toStrictEqual(["target_not_found", "target_not_found", ...Array(3).fill("target_rejected")]);
  });

  // Why: an item is ended on this answer. A workflow that still runs, or one nobody could ask about, must not look gone.
  it("inspection distinguishes missing workflows from closed workflows and failed reads", async () => {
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
    expect(states).toStrictEqual(["open", "open", "closed", "closed", "closed", "closed", "open", "closed", "open"]);
    const failed = (error: Error) => () => {
      throw error;
    };
    expect(await ask(failed(notFound()))).toStrictEqual({ state: "missing" });
    for (const error of [missingNamespace(), failing(3), failing(7), failing(14), failing(16)])
      await expect(ask(failed(error))).rejects.toThrow();
  });

  // Why: an open item needs no proof of closure and its history may be large or inaccessible.
  it("an open outbox inspection makes just one Describe call", async () => {
    const { connection, calls } = recordingConnection(() => described(1));
    expect(await outboxSink(clientFor(connection, P1)).inspect({ kind: "work_item", itemId: "i1" })).toStrictEqual({
      state: "open",
    });
    expect(calls.map((call) => call.method)).toStrictEqual(["describeWorkflowExecution"]);
  });

  // Why: a closed workflow still answers, with a state that nothing will change any more.
  it("only an open item is asked what it waits for", async () => {
    const answer = { queryResult: { payloads: [defaultPayloadConverter.toPayload({ effectSeq: 7 })] } };
    for (const [status, found, asked] of [
      [1, { effectSeq: 7 }, ["describeWorkflowExecution", "queryWorkflow"]],
      [3, null, ["describeWorkflowExecution"]],
    ] as const) {
      const { connection, calls } = recordingConnection(({ method }) =>
        method === "describeWorkflowExecution" ? described(status) : answer,
      );
      expect(await outboxSink(clientFor(connection, P1)).ask("i1", "pipeline.state.v1")).toEqual(found);
      expect(calls.map(({ method }) => method)).toStrictEqual([...asked]);
    }
  });

  // Why: ending a workflow that has moved or still works would throw that work away.
  it("only the exact workflow that has not moved since the look is ended", async () => {
    const place = { execution: "last", historyLength: 2 };
    const history = { history: { events: [startEvent(), {}] } };
    const attempt = async (answers: readonly object[]) => {
      const left = [...answers];
      const { connection, calls } = recordingConnection(({ method }) => {
        if (method === "describeWorkflowExecution") return left.length > 1 ? left.shift() : left[0];
        return method === "terminateWorkflowExecution" ? {} : history;
      });
      const ended = await outboxSink(clientFor(connection, P1)).endWait("i1", place, ["closed"], async () => true);
      return { ended, sent: calls.filter(({ method }) => method === "terminateWorkflowExecution") };
    };
    const still = described(1, 2);
    // A closed run that the server still lists as pending is the wait itself.
    for (const answer of [still, { ...still, pendingChildren: [{ workflowId: "run/closed" }] }]) {
      const { ended, sent } = await attempt([answer]);
      expect(ended).toBe(true);
      expect(sent.map(({ request }) => request)).toMatchObject([
        { workflowExecution: { workflowId: "wi/i1", runId: "last" }, reason: "Waits in vain" },
      ]);
    }
    for (const answers of [
      [still, described(1, 3)],
      [still, described(5, 2)],
      [still, { ...still, pendingActivities: [{}] }],
      [still, { ...still, pendingWorkflowTask: {} }],
      // The end of the run was told during the last check.
      [
        { ...still, pendingChildren: [{ workflowId: "run/closed" }] },
        { ...described(1, 3), pendingChildren: [] },
      ],
      ...["run/other", "hs/step", undefined].map((workflowId) => [
        { ...still, pendingChildren: [{ workflowId: "run/closed" }, { workflowId }] },
      ]),
      [
        {
          ...still,
          workflowExecutionInfo: { ...still.workflowExecutionInfo, execution: { workflowId: "wi/i1", runId: "next" } },
        },
      ],
    ])
      expect(await attempt(answers)).toEqual({ ended: false, sent: [] });
  });

  // Why: the server would accept the termination after a pause has arrived, and the pause would be lost.
  it("a message and the end of its workflow exclude each other", async () => {
    const command = {
      ...intake(P1),
      contract: "urn:factory:pipeline:OwnerCommand:1",
      dedupeKey: COMMAND.commandKey,
      payload: COMMAND,
    };
    const { itemId } = COMMAND;
    const place = { execution: "last", historyLength: 2 };
    let duringUpdate = async () => {};
    let beforeEnd = async () => {};
    let looks = 0;
    const { connection, calls } = recordingConnection(async ({ method }) => {
      if (method === "describeWorkflowExecution") {
        // The last look has its answer, and the termination hasn't left yet.
        if (++looks % 2 === 0) await beforeEnd();
        return described(1, 2);
      }
      if (method === "getWorkflowExecutionHistory") return { history: { events: [startEvent(), {}] } };
      if (method !== "updateWorkflowExecution") return {};
      await duringUpdate();
      throw notFound();
    });
    const client = clientFor(connection, P1);
    // The relay and the look have a sink each.
    const [relay, look] = [outboxSink(client), outboxSink(client)];
    const end = () => look.endWait(itemId, place, [], async () => true);
    const sent = () => calls.map(({ method }) => method).filter((name) => /^(update|signal|terminate)/.test(name));

    duringUpdate = async () => expect(await end()).toBe(false);
    expect(await relay.dispatch(command)).toBe("target_not_found");
    expect(sent()).toEqual(["updateWorkflowExecution"]);
    calls.length = 0;

    beforeEnd = async () => {
      await expect(relay.dispatch(command)).rejects.toThrow(/is being ended. Send the message again/);
      await expect(relay.dispatch(intake(P1))).rejects.toThrow(/is being ended/);
    };
    expect(await end()).toBe(true);
    expect(sent()).toEqual(["terminateWorkflowExecution"]);
    calls.length = 0;

    // An end that is declined or fails lets messages through again.
    duringUpdate = async () => {};
    expect(await look.endWait(itemId, place, [], async () => false)).toBe(false);
    await expect(look.endWait(itemId, place, [], () => Promise.reject(new Error("storage")))).rejects.toThrow(
      "storage",
    );
    expect(await relay.dispatch(command)).toBe("target_not_found");
    expect(sent()).toEqual(["updateWorkflowExecution"]);
  });

  it("a workflow whose earlier history is gone is not ended, because its end could not be confirmed", async () => {
    const { connection, calls } = recordingConnection(({ method, request }) => {
      if (method === "describeWorkflowExecution") return described(1, 2);
      if (valueAt(request, "execution.runId") === "missing") throw notFound();
      return { history: { events: [startEvent("missing"), {}] } };
    });
    const sink = outboxSink(clientFor(connection, P1));
    const place = await sink.position("i1");
    expect(place).toEqual({ execution: "last", historyLength: 2 });
    if (place) expect(await sink.endWait("i1", place, [], async () => true)).toBe(false);
    expect(calls.some(({ method }) => method === "terminateWorkflowExecution")).toBe(false);
  });

  it("a workflow is ended only once its caller has confirmed every run that it started", async () => {
    for (const confirmed of [true, false]) {
      const { connection, calls } = recordingConnection(({ method }) => {
        if (method === "describeWorkflowExecution") return described(1, 2);
        if (method === "terminateWorkflowExecution") return {};
        return { history: { events: [startEvent(), startedChild("run/earlier")] } };
      });
      const confirm = mock(async (_: readonly string[]) => confirmed);
      const place = { execution: "last", historyLength: 2 };
      expect(await outboxSink(clientFor(connection, P1)).endWait("i1", place, [], confirm)).toBe(confirmed);
      expect(confirm.mock.calls).toEqual([[["earlier"]]]);
      expect(calls.some(({ method }) => method === "terminateWorkflowExecution")).toBe(confirmed);
    }
  });

  // Why: a run that was started a moment ago is in no table yet, and it goes on when its item's workflow is terminated.
  it("a closed item names every run that it started, also before it continued as new", async () => {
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
    expect(await outboxSink(clientFor(connection, P1)).inspect({ kind: "work_item", itemId: "i1" })).toStrictEqual({
      state: "closed",
      execution: "last",
      runs: ["two", "one"],
    });
  });

  // A child that started before the gap may still be running, even after retention.
  it("cancel sees the gap as well as the runs in the retained history", async () => {
    const { connection } = recordingConnection(({ method, request }) => {
      if (method === "describeWorkflowExecution") return described(5, 2);
      if (method === "describeNamespace")
        return { config: { workflowExecutionRetentionTtl: { seconds: { toNumber: () => 86400 } } } };
      if (valueAt(request, "execution.runId") === "missing") throw notFound();
      const first = { ...startEvent("missing"), eventTime: { seconds: { toNumber: () => 1 } } };
      return { history: { events: [first, startedChild("run/known")] } };
    });
    expect(await outboxSink(clientFor(connection, P1)).inspect({ kind: "work_item", itemId: "i1" })).toStrictEqual({
      state: "incomplete",
      runs: ["known"],
    });
  });

  // Why: a child absent from the database can be discovered only from the item's history.
  it("the outbox refuses truncated history", async () => {
    for (const gap of ["latest", "earlier"]) {
      const { connection } = recordingConnection(({ method, request }) => {
        if (method === "describeWorkflowExecution") return described(5, 2);
        if (gap === "latest") return { history: { events: [startEvent()] } };
        if (valueAt(request, "execution.runId") === "earlier") {
          return { history: { events: [startEvent()] } };
        }
        return { history: { events: [startEvent("earlier"), startedChild("run/known")] } };
      });
      await expect(outboxSink(clientFor(connection, P1)).inspect({ kind: "work_item", itemId: "i1" })).rejects.toThrow(
        /history/,
      );
    }
  });

  // All RPCs for one attempt share its remaining time, including reconciliation.
  it("relay deadline and cancellation reach each Temporal RPC", async () => {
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
    await expect(
      sink.dispatch(
        { ...row, contract: "urn:factory:pipeline:OwnerCommand:1", payload: COMMAND, dedupeKey: COMMAND.commandKey },
        limit,
      ),
    ).rejects.toThrow();
    expect(calls.map((call) => call.method)).toStrictEqual([
      "getWorkflowExecutionHistory",
      "signalWithStartWorkflowExecution",
      "startWorkflowExecution",
      "signalWorkflowExecution",
      "updateWorkflowExecution",
    ]);
    for (const call of calls) {
      expect(call.abort, call.method).toBe(limit.signal);
      expect(call.deadline, call.method).toBe(limit.deadline);
    }
  });

  // An unrecognized consumer failure cannot become a public decline code.
  it("an untyped failed Update is refused without disclosing its type", async () => {
    const client = clientFor(recordingConnection().connection, P1);
    client.update = async () => {
      throw new WorkflowUpdateFailedError("failed", ApplicationFailure.nonRetryable("failed", "private"));
    };
    expect(
      await outboxSink(client).dispatch({
        ...intake(P1),
        contract: "urn:factory:pipeline:OwnerCommand:1",
        payload: COMMAND,
        dedupeKey: COMMAND.commandKey,
      }),
    ).toBe("target_rejected");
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
    it("inspection names the unavailable predecessor for open and closed workflows", async () => {
      for (const status of [1, 5]) {
        const { connection } = recordingConnection(({ method, request }) => {
          if (method === "describeWorkflowExecution") return described(status, 2);
          if (method !== "getWorkflowExecutionHistory") return registeredPage(method);
          if (valueAt(request, "execution.runId") === "earlier") throw notFound();
          return { history: { events: [startEvent("earlier"), startedChild("run/known")] } };
        });
        spyOn(Connection, "connect").mockImplementation(async () => connection);
        const [report] = await inspectTemporal("test", [request]);
        if (report?.state !== "incomplete") expect.unreachable();
        const presence = report.workflows[0]?.presence;
        expect(presence?.state).toBe(status === 1 ? "open" : "closed");
        if (presence?.state !== "open" && presence?.state !== "closed") expect.unreachable();
        expect(presence.started).toStrictEqual(["run/known"]);
        if (presence.missingPredecessor !== "earlier") expect.unreachable();
      }
    });

    // Describe can still see the previous execution while its successor starts.
    it("inspection reads a continued workflow once more and reports the second status", async () => {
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
        spyOn(Connection, "connect").mockImplementation(async () => connection);
        const [report] = await inspectTemporal("test", [request]);
        if (report?.state !== "registered") expect.unreachable();
        const presence = report.workflows[0]?.presence;
        if (presence?.state !== "open") expect.unreachable();
        if (presence.status !== expected) expect.unreachable();
        if (reads !== 2) expect.unreachable();
      }
    });

    // Why: an open workflow can grow after Describe, but no read can omit the events already counted.
    it("inspection refuses missing, corrupt, truncated or cyclic history", async () => {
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
        spyOn(Connection, "connect").mockImplementation(async () => connection);
        const [report] = await inspectTemporal("test", [request]);
        if (report?.state !== "incomplete") expect.unreachable(fault);
        expect(report.failed).toStrictEqual(itemRoute);
        if (reads !== 1) expect.unreachable();
      }
    });

    // Why: NOT_FOUND alone or a failure naming a different namespace cannot prove this one absent.
    it("only a single typed failure for the requested namespace proves it is missing", async () => {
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
        spyOn(Connection, "connect").mockImplementation(async () => connection);
        const [report] = await inspectTemporal("test", [request]);
        if (report?.state !== "incomplete") expect.unreachable();
        if (report.failed !== "namespace") expect.unreachable();
      }
    });

    // Why: a later unreadable page must preserve earlier differences and the pages already seen.
    it("inspection keeps earlier results when page two fails, repeats a token or repeats an execution", async () => {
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
        spyOn(Connection, "connect").mockImplementation(async () => connection);
        const [first, second] = await inspectTemporal("test", [request, { projectId: P2 }]);
        if (first?.state !== "registered") expect.unreachable();
        expect(first.workflows[0]?.presence).toStrictEqual({ state: "missing" });
        if (second?.state !== "incomplete") expect.unreachable(fault);
        if (second.failed !== "running") expect.unreachable();
        if (second.running[0]?.runId !== "1") expect.unreachable();
        if (pages !== 2) expect.unreachable();
      }
    });

    // Why: losing the namespace after one exact read must preserve that observation.
    it("inspection retains exact reads when the namespace disappears", async () => {
      const { connection } = recordingConnection(({ method, request }) => {
        if (method !== "describeWorkflowExecution") return registeredPage(method);
        if (valueAt(request, "execution.workflowId") === itemRoute.workflowId) throw notFound();
        throw missingNamespace();
      });
      spyOn(Connection, "connect").mockImplementation(async () => connection);
      const [report] = await inspectTemporal("test", [{ projectId: P1, routes: [itemRoute, stepRoute] }]);
      if (report?.state !== "incomplete") expect.unreachable();
      expect(report.failed).toStrictEqual(stepRoute);
      expect(report.workflows[0]?.presence).toStrictEqual({ state: "missing" });
    });

    // Why: idle maintenance checks must include every page, even for unfamiliar workflow types.
    it("inspection reads all pages of running workflows", async () => {
      const token1 = new Uint8Array([1, 2]);
      const token2 = new Uint8Array([3]);
      const paginated = recordingConnection(({ method, request }) => {
        if (method === "describeNamespace") return registered;
        if (method !== "listWorkflowExecutions") expect.unreachable();
        expect(request.namespace).toBe(`proj-${P1}`);
        if (request.query !== 'ExecutionStatus = "Running"') expect.unreachable();
        if (request.pageSize !== 2) expect.unreachable();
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
        if (token !== "03") expect.unreachable();
        return {
          executions: [execution("custom-job", "exec-custom", "CustomWorkflow", "other")],
          nextPageToken: new Uint8Array(0),
        };
      });

      spyOn(Connection, "connect").mockImplementation(async () => paginated.connection);
      for (const badSize of [0, -1, 1.5, Number.NaN]) {
        await expect(inspectTemporal("test", [{ projectId: P1 }], { pageSize: badSize })).rejects.toThrow(
          RouteMismatchError,
        );
      }
      if (paginated.calls.length !== 0) expect.unreachable();

      const [report] = await inspectTemporal("test", [{ projectId: P1 }], { pageSize: 2 });
      if (report?.state !== "registered") expect.unreachable();
      const { running } = report;
      expect<unknown>(paginated.calls.length).toBe(4);
      const listed = (
        workflowId: string,
        runId: string,
        type: string,
        target: { readonly kind: string; readonly id: string } | null,
        taskQueue = "control",
      ) => ({ workflowId, runId, type, taskQueue, target });
      expect<unknown>(running).toStrictEqual([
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
      spyOn(Connection, "connect").mockImplementation(async () => incomplete.connection);
      if ((await inspectTemporal("test", [request]))[0]?.state !== "incomplete") expect.unreachable();
    });

    // Why: a caller can edit a stored route while inspection connects. Every RPC must still read the checked route.
    it("inspectTemporal snapshots stored routes and uses only read RPCs under the shared limit", async () => {
      const limit = { signal: new AbortController().signal, deadline: Date.now() + 60_000 };
      const live = recordingConnection(({ method }) => {
        if (method === "describeWorkflowExecution") return described(1);
        if (method === "getWorkflowExecutionHistory")
          return { history: { events: [startEvent(), startedChild("run/r1")] } };
        return registeredPage(method);
      });
      spyOn(Connection, "connect").mockImplementation(async () => live.connection);
      const stored = { ...itemRoute };
      const pending = inspectTemporal("test", [{ projectId: P1, routes: [stored, itemRoute] }], { limit });
      stored.workflowId = "wi/changed";
      const [report] = await pending;
      if (report?.state !== "registered") expect.unreachable();
      if (!Object.isFrozen(report.workflows[0]?.route)) expect.unreachable();
      expect(report.workflows.map(({ route, target }) => ({ route, target }))).toStrictEqual([
        { route: itemRoute, target: { kind: "work_item", id: "i1" } },
      ]);
      expect(live.calls.map(({ method }) => method)).toStrictEqual([
        "describeNamespace",
        "listWorkflowExecutions",
        "describeWorkflowExecution",
        "getWorkflowExecutionHistory",
      ]);
      for (const call of live.calls.slice(2))
        expect(valueAt(call.request, "execution.workflowId")).toBe(itemRoute.workflowId);
      for (const call of live.calls) {
        expect(call.abort, call.method).toBe(limit.signal);
        expect(call.deadline, call.method).toBe(limit.deadline);
      }
    });

    // Why: local recovery and backup callers pass only an address; bad inputs and expired limits must fail before opening a socket.
    it("inspectTemporal validates all requests and limits before connecting", async () => {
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
        await expect(bad()).rejects.toThrow(RouteMismatchError);
      }

      const aborted = new AbortController();
      aborted.abort();
      await expect(
        inspectTemporal("127.0.0.1:1", [{ projectId: P1 }], {
          limit: { signal: aborted.signal, deadline: Date.now() + 5_000 },
        }),
      ).rejects.toMatchObject({ name: "AbortError" });

      await expect(
        inspectTemporal("127.0.0.1:1", [{ projectId: P1 }], {
          limit: { signal: new AbortController().signal, deadline: Date.now() - 1 },
        }),
      ).rejects.toThrow(/deadline exceeded before connecting/);
    });
  });

  describe("", () => {
    const cleanups: (() => void | PromiseLike<void>)[] = [];
    let temporal: ReturnType<typeof memoryTemporalService>;
    beforeEach(() => {
      temporal = memoryTemporalService(cleanups);
    });
    afterEach(async () => {
      const cleanup = new AsyncDisposableStack();
      for (const close of cleanups.splice(0)) cleanup.defer(close);
      await cleanup.disposeAsync();
    });

    it("two projects with the same item ID run in separate namespaces", async () => {
      const bundle = await echoBundle();
      const items = await Promise.all(
        [P1, P2].map(async (projectId) => {
          const { engine } = await temporal.project(projectId);
          const group = await createWorkers({
            registrations: [controlFor(projectId, bundle)],
            workerFactory: async (params) => memoryWorker(engine, params),
          });
          cleanups.push(group.shutdown);
          return {
            client: clientFor(temporal.connection, projectId),
            route: buildRoute({ kind: "work_item", projectId, itemId: "same-item" }),
            input: { projectId, itemId: "same-item", canary: `canary of ${projectId}` },
          };
        }),
      );
      for (const { client, route, input } of items) await client.start(route, "WorkItemWorkflow", input);
      for (const { client, route, input } of items) expect(await client.result(route)).toStrictEqual(input);
    });

    it("an unversioned host worker runs an activity of a pinned workflow", async () => {
      const { engine } = await temporal.project(P1);
      const input = memoryRunInput(P1, "h1");
      const create = spyOn(Worker, "create").mockImplementation(async (options) => {
        const worker = engine.worker({
          taskQueue: options.taskQueue,
          activities: required(options.activities) as Parameters<MemoryTemporal["worker"]>[0]["activities"],
          ...(options.interceptors?.activity && { interceptors: options.interceptors.activity }),
        });
        return { shutdown: worker.shutdown } as unknown as Worker;
      });
      const guard = mock(() => {
        expect(() => Context.current().client).toThrow("activities get no Temporal client");
      });
      const teardown = implementActivity("session.teardown.v1", async ({ sessionId }) => {
        guard();
        return { sessionId, disposition: "removed" };
      });
      const group = await createWorkers({
        registrations: [
          { ...controlFor(P1, await echoBundle()), buildId: "test-build" },
          { role: "host", projectId: P1, hostId: "h1", activities: [teardown] },
        ],
      });
      cleanups.push(group.shutdown);
      const client = clientFor(temporal.connection, P1);
      const route = buildRoute({ kind: "run", projectId: P1, runId: "r1" });
      await client.start(route, "session.RunWorkflow.v1", input);
      expect(await client.result(route)).toStrictEqual({ sessionId: "x1", disposition: "removed" });
      expect(guard).toHaveBeenCalledTimes(1);
      expect(
        create.mock.calls.map(([options]) => [options.namespace, options.taskQueue, options.workerDeploymentOptions]),
      ).toStrictEqual([
        [
          client.namespace,
          "control",
          {
            version: { deploymentName: DEPLOYMENT_NAME, buildId: "test-build" },
            useWorkerVersioning: true,
            defaultVersioningBehavior: "AUTO_UPGRADE",
          },
        ],
        [client.namespace, input.queue, undefined],
      ]);
    });

    it("runWorkers serves its project until SIGTERM", async () => {
      const { client, ready, running, sigterm, stopped, close } = await memoryWorkerProcess(temporal);
      await ready;
      const route = buildRoute({ kind: "work_item", projectId: P1, itemId: "i1" });
      const input = { projectId: P1, itemId: "i1", canary: "served" };
      await client.start(route, "WorkItemWorkflow", input);
      expect(await Promise.race([client.result(route), running])).toStrictEqual(input);
      expect(close).not.toHaveBeenCalled();
      sigterm.abort();
      await running;
      expect(stopped).toHaveBeenCalledTimes(1);
      expect(close).toHaveBeenCalledTimes(1);
    });

    it("runWorkers stops on a SIGTERM that comes while it starts", async () => {
      const { connect, close, connection } = nativeMemoryConnection();
      const connecting = Promise.withResolvers<NativeConnection>();
      connect.mockReturnValue(connecting.promise);
      const sigterm = new AbortController();
      const stopped = mock(() => {});
      const running = runWorkers("memory", {
        registrations: [controlFor(P1, await echoBundle())],
        workerFactory: async () => ({
          async run() {
            expect(sigterm.signal.aborted).toBe(true);
            stopped();
          },
          shutdown() {},
        }),
      });
      expect(connect).toHaveBeenCalledTimes(1);
      expect(close).not.toHaveBeenCalled();
      sigterm.abort();
      connecting.resolve(connection);
      await running;
      expect(stopped).toHaveBeenCalledTimes(1);
      expect(close).toHaveBeenCalledTimes(1);
    });

    describe("", () => {
      let project: Awaited<ReturnType<ReturnType<typeof memoryTemporalService>["project"]>>;
      let group: Awaited<ReturnType<typeof createWorkers>> | undefined;
      beforeEach(async () => {
        group = undefined;
        project = await temporal.project(P1);
        group = await createWorkers({
          registrations: [controlFor(P1, await echoBundle())],
          workerFactory: async (params) => memoryWorker(project.engine, params),
        });
      });
      afterEach(() => group?.shutdown());

      it("a lost intake acknowledgement survives a client restart and neither start path reopens the item", async () => {
        const { engine } = project;
        const row = intake(P1);
        const route = buildRoute({ kind: "work_item", projectId: P1, itemId: row.target });
        const client = clientFor(temporal.connection, P1);
        expect(await outboxSink(client).check(row)).toBe("absent");
        expect(await outboxSink(client).dispatch(row)).toBe("delivered");
        const { start } = row.preconditions;
        const recovered = outboxSink(clientFor(temporal.connection, P1));
        expect(await recovered.check(row)).toBe("duplicate");
        const commandKey = randomUUID();
        const update = {
          id: randomUUID(),
          target: row.target,
          contract: "urn:factory:pipeline:OwnerCommand:1",
          dedupeKey: commandKey,
          preconditions: {},
          payload: { commandKey, projectId: P1, itemId: row.target, variant: "pause" },
        };
        await recovered.dispatch(update);
        expect(await client.result(route)).toStrictEqual({ input: start, received: [row.payload], updates: 1 });
        const afterClose = outboxSink(clientFor(temporal.connection, P1));
        expect(await afterClose.check(update)).toStrictEqual({ variant: "applied", operationRef: commandKey });
        expect(await afterClose.check(row)).toBe("duplicate");
        await expect(client.start(route, "WorkItemWorkflow", start)).rejects.toThrow(
          WorkflowExecutionAlreadyStartedError,
        );
        const late = { ...row, id: randomUUID(), dedupeKey: "late", payload: { ...row.payload, intakeId: "late" } };
        expect(await afterClose.dispatch(late)).toBe("target_rejected");
        expect(await afterClose.check(late)).toBe("target_rejected");
        const history = await engine.getHandle(route.workflowId).fetchHistory();
        expect(history.events?.filter((event) => event.workflowExecutionSignaledEventAttributes)).toHaveLength(1);
      });

      it("inspectTemporal paginates live running workflows, reads running and closed histories across continue-as-new, and reports a missing namespace", async () => {
        const { engine, rememberChild } = project;
        const client = clientFor(temporal.connection, P1);
        const openParent = buildRoute({ kind: "work_item", projectId: P1, itemId: "open-parent" });
        const openChild = buildRoute({ kind: "run", projectId: P1, runId: "child-open" });
        const openExtra = buildRoute({ kind: "work_item", projectId: P1, itemId: "open-extra" });
        const closedParent = buildRoute({ kind: "work_item", projectId: P1, itemId: "closed-parent" });
        const closedChild = buildRoute({ kind: "run", projectId: P1, runId: "child-closed" });
        const absent = buildRoute({ kind: "work_item", projectId: P1, itemId: "never-started" });
        const missingNs = buildRoute({ kind: "work_item", projectId: P2, itemId: "never-started" });

        const closedStart = await client.start(closedParent, "WorkItemWorkflow", {
          projectId: P1,
          itemId: "closed-parent",
          childRunId: "child-closed",
          continueOnce: true,
          holdOpen: false,
        });
        expect(await client.result(closedParent)).toStrictEqual({ itemId: "closed-parent", state: "done" });
        await rememberChild(closedParent.workflowId, closedStart.firstExecutionRunId);
        const openStart = await client.start(openParent, "WorkItemWorkflow", {
          projectId: P1,
          itemId: "open-parent",
          childRunId: "child-open",
          continueOnce: true,
          holdOpen: true,
        });
        await client.start(openExtra, "WorkItemWorkflow", { projectId: P1, itemId: "open-extra", holdOpen: true });
        await engine.idle();
        await rememberChild(openParent.workflowId, openStart.firstExecutionRunId);

        spyOn(Connection, "connect").mockResolvedValue(temporal.connection);
        temporal.calls.length = 0;
        const [registered, missing] = await inspectTemporal(
          "memory",
          [
            { projectId: P1, routes: [openParent, openChild, closedParent, closedChild, absent] },
            { projectId: P2, routes: [missingNs] },
          ],
          { pageSize: 2 },
        );
        if (registered?.state !== "registered") {
          throw new Error("Inspection did not finish", {
            cause: registered?.state === "incomplete" ? registered.error : registered,
          });
        }
        expect(registered.projectId).toBe(P1);
        expect(registered.namespace).toBe(`proj-${P1}`);
        expect(registered.running.find(({ workflowId }) => workflowId === openParent.workflowId)?.runId).not.toBe(
          openStart.firstExecutionRunId,
        );
        expect(
          registered.running
            .map(({ workflowId, target }) => ({ workflowId, target }))
            .sort((a, b) => a.workflowId.localeCompare(b.workflowId)),
        ).toStrictEqual([
          { workflowId: "run/child-open", target: { kind: "run", id: "child-open" } },
          { workflowId: "wi/open-extra", target: { kind: "work_item", id: "open-extra" } },
          { workflowId: "wi/open-parent", target: { kind: "work_item", id: "open-parent" } },
        ]);
        const byId = new Map(registered.workflows.map(({ route, presence }) => [route.workflowId, presence]));
        expect(byId.get(openParent.workflowId)).toMatchObject({
          state: "open",
          status: "RUNNING",
          type: "WorkItemWorkflow",
          taskQueue: "control",
          started: ["run/child-open"],
        });
        expect(byId.get(openChild.workflowId)).toMatchObject({
          state: "open",
          status: "RUNNING",
          type: "session.RunWorkflow.v1",
          started: [],
        });
        expect(byId.get(closedParent.workflowId)).toMatchObject({
          state: "closed",
          status: "COMPLETED",
          type: "WorkItemWorkflow",
          taskQueue: "control",
          started: ["run/child-closed"],
        });
        expect(byId.get(closedChild.workflowId)).toMatchObject({
          state: "closed",
          status: "COMPLETED",
          type: "session.RunWorkflow.v1",
          started: [],
        });
        expect(byId.get(absent.workflowId)).toStrictEqual({ state: "missing" });
        expect(missing).toStrictEqual({ projectId: P2, namespace: `proj-${P2}`, state: "missing_namespace" });
        expect(temporal.calls.filter((call) => call === "listWorkflowExecutions")).toHaveLength(2);
        expect(temporal.calls.every((call) => /^(describe|list|get)/.test(call))).toBe(true);
        expect(temporal.close).toHaveBeenCalledTimes(1);
        for (const { workflowId } of [openParent, openChild, openExtra]) {
          const handle = engine.getHandle(workflowId);
          await handle.terminate();
          expect((await handle.describe()).status.name).toBe("TERMINATED");
        }
      });
    });

    it("a failed worker start still closes its connection", async () => {
      const { close } = nativeMemoryConnection();
      const sinks = { __temporal_reserved: { record: { fn() {} } } };
      const error = new Error("Cannot use sink name");
      await expect(
        runWorkers("memory", {
          registrations: [{ ...controlFor(P1, await echoBundle()), sinks }],
          workerFactory: async (params) => {
            expect(params.connection).toBeDefined();
            expect(params.sinks?.__temporal_reserved?.record).toBeDefined();
            throw error;
          },
        }),
      ).rejects.toBe(error);
      expect(close).toHaveBeenCalledTimes(1);
    });

    for (const mode of ["without sinks", "disabled", "recording", "throwing"]) {
      it(`control takeover preserves the result (${mode})`, async () => {
        const log = spyOn(DefaultLogger.prototype, "log");
        const report = spyOn(console, "error").mockImplementation(() => {});
        const bundle = mode === "without sinks" ? echoBundle() : observationBundle();
        const { engine } = await temporal.project(P1, bundle);
        const control = controlFor(P1, await bundle);
        const factory = async (params: WorkerCreateParams) => memoryWorker(engine, params);
        const old = await createWorkers({ registrations: [control], workerFactory: factory });
        cleanups.push(old.shutdown);

        const scheduled = Promise.withResolvers<void>();
        const resumed = Promise.withResolvers<void>();
        const teardown = implementActivity("session.teardown.v1", async ({ sessionId }) => {
          scheduled.resolve();
          await resumed.promise;
          return { sessionId, disposition: "removed" };
        });
        const host = await createWorkers({
          registrations: [{ role: "host", projectId: P1, hostId: "h1", activities: [teardown] }],
          workerFactory: factory,
        });
        cleanups.push(host.shutdown);
        const route = buildRoute({ kind: "run", projectId: P1, runId: "r1" });
        const client = clientFor(temporal.connection, P1);
        await client.start(route, "session.RunWorkflow.v1", memoryRunInput(P1, "h1"));
        await scheduled.promise;
        expect(
          (await engine.getHandle(route.workflowId).fetchHistory()).events?.some(
            (event) => event.activityTaskScheduledEventAttributes,
          ),
        ).toBe(true);
        old.shutdown();

        const seen: string[] = [];
        const sinks: import("@acharapakha/factory-platform/temporal").InjectedSinks<ObservationSinks> = {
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
        const takeover = await createWorkers({
          registrations: [mode === "without sinks" ? control : { ...control, sinks }],
          workerFactory: factory,
        });
        cleanups.push(takeover.shutdown);
        await engine.replay(route.workflowId);
        resumed.resolve();
        expect(await client.result(route)).toStrictEqual({ sessionId: "x1", disposition: "removed" });
        const recording = mode === "recording" || mode === "throwing";
        expect(seen).toStrictEqual(recording ? [`${client.namespace}:${route.workflowId}:after`] : []);
        expect(log.mock.calls.filter(([level]) => level === "ERROR")).toStrictEqual([]);
        expect(report.mock.calls).toStrictEqual(mode === "throwing" ? [["workflow_sink_failed"]] : []);
      });
    }
  });
});
