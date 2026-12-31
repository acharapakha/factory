import type { ProjectId } from "@acharapakha/factory-contracts";
import type { SignalName, UpdateName } from "@acharapakha/factory-contracts/temporal";
import {
  Client,
  type Connection,
  defaultPayloadConverter,
  isGrpcServiceError,
  NamespaceNotFoundError,
  ServiceError,
  type WorkflowExecutionDescription,
  type WorkflowExecutionStatusName,
  WorkflowNotFoundError,
  WorkflowUpdateRPCTimeoutOrCancelledError,
} from "@temporalio/client";

import { recoveryOf } from "./item-start.ts";
import { type ContractKind, type StartName, verifyContract } from "./places.ts";
import {
  parseWorkflowId,
  projectNamespace,
  RouteMismatchError,
  verifyRoute,
  type WorkflowRoute,
  type WorkflowTarget,
} from "./routes.ts";

/** Handle returned by `start` and `signalWithStart`. */
export interface StartedWorkflow {
  readonly workflowId: string;
  readonly firstExecutionRunId: string;
}

/**
 * What is known about an Update when the call ends. `uncertain`: no result came before the deadline.
 * The Update may still be applied; sending the same command again returns its result and applies it once.
 */
export type UpdateOutcome =
  | { readonly state: "completed"; readonly result: unknown }
  | { readonly state: "uncertain"; readonly updateId: string };

/**
 * The JSON that would be sent, as a copy. The SDK serializes after our checks, and by then the caller
 * could have changed its object, so only what was checked may be sent.
 */
export function snapshot(value: unknown): unknown {
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    throw new RouteMismatchError("the input is no JSON value");
  }
}

export interface DeliveryLimit {
  readonly signal: AbortSignal;
  readonly deadline: number;
}

/** Temporal client of one project. It checks route, receiver and payload IDs before every call. */
export interface ProjectTemporalClient {
  readonly projectId: ProjectId;
  readonly namespace: string;
  start(route: WorkflowRoute, workflow: StartName, input: unknown, limit?: DeliveryLimit): Promise<StartedWorkflow>;
  signal(
    route: WorkflowRoute,
    signal: SignalName,
    payload: unknown,
    deliveryId?: string,
    limit?: DeliveryLimit,
  ): Promise<void>;
  signalWithStart(
    route: WorkflowRoute,
    workflow: StartName,
    input: unknown,
    signal: SignalName,
    payload: unknown,
    deliveryId?: string,
    limit?: DeliveryLimit,
  ): Promise<StartedWorkflow>;
  /** The input's `commandKey` is the Update ID, so a repeated command is the same Update. */
  update(route: WorkflowRoute, update: UpdateName, input: unknown, limit?: DeliveryLimit): Promise<UpdateOutcome>;
  lookup(
    route: WorkflowRoute,
    deliveryId: string,
    kind: "start" | "signal" | "update" | "cancelItem",
    updateId?: string,
    limit?: DeliveryLimit,
  ): Promise<"absent" | "duplicate" | "closed" | UpdateOutcome>;
  /** Open needs only Describe. Closed items also name the children found in their histories. */
  inspect(route: WorkflowRoute, limit?: DeliveryLimit): Promise<WorkflowPresence>;
  /** Where the latest execution stands. Null when it isn't open or still has something under way. */
  position(route: WorkflowRoute, limit?: DeliveryLimit): Promise<WorkflowPosition | null>;
  /**
   * Terminates exactly this execution if its history is as long as at `position`. False, with nothing changed, when it
   * has grown, an activity is under way, a child other than `closedChildren` is pending or an earlier execution's history
   * is gone, because then its end could not be confirmed later. Also false while this client sends it a message. One that
   * comes later is refused until the call ends. `confirm` gets all the children that it ever started.
   * The server can't tie a termination to the history, so what reaches it between the last check and the end is cut off.
   */
  endAt(
    route: WorkflowRoute,
    position: WorkflowPosition,
    reason: string,
    closedChildren: readonly string[],
    confirm: (started: readonly string[]) => Promise<boolean>,
    limit?: DeliveryLimit,
  ): Promise<boolean>;
  /** What the latest execution answers. Null when it isn't open. */
  query(route: WorkflowRoute, name: string, limit?: DeliveryLimit): Promise<unknown>;
  describe(route: WorkflowRoute): Promise<unknown>;
  result(route: WorkflowRoute): Promise<unknown>;
}

/** An open execution and the length of its history, which grows with everything that happens to it. */
export interface WorkflowPosition {
  readonly execution: string;
  readonly historyLength: number;
}

export type ClosedWorkflowStatus = "COMPLETED" | "FAILED" | "CANCELLED" | "TERMINATED" | "TIMED_OUT";
export type OpenWorkflowStatus = Exclude<WorkflowExecutionStatusName, ClosedWorkflowStatus>;
interface InspectionClient extends ProjectTemporalClient {
  namespaceState(limit?: DeliveryLimit): Promise<"registered" | "missing">;
  listRunning(running: RunningWorkflow[], pageSize?: number, limit?: DeliveryLimit): Promise<void>;
  inspectDetailed(route: WorkflowRoute, limit?: DeliveryLimit): Promise<WorkflowDetails>;
  terminate(route: WorkflowRoute, execution: string, limit: DeliveryLimit): Promise<void>;
}

export interface RunningWorkflow {
  readonly workflowId: string;
  readonly runId: string;
  readonly type: string;
  readonly taskQueue: string;
  /** Parsed target when `workflowId` is canonical for this project; `null` otherwise. */
  readonly target: WorkflowTarget | null;
}

interface ChildHistory {
  readonly started: readonly string[];
  /** A missing predecessor means the list covers only the retained suffix. */
  readonly missingPredecessor?: string;
}

export type WorkflowPresence =
  { readonly state: "open" | "missing" } | ({ readonly state: "closed"; readonly execution?: string } & ChildHistory);

export type WorkflowDetails =
  | { readonly state: "missing" }
  | (ChildHistory & {
      readonly runId: string;
      readonly type: string;
      readonly taskQueue: string;
    } & (
        | { readonly state: "open"; readonly status: OpenWorkflowStatus }
        | { readonly state: "closed"; readonly status: ClosedWorkflowStatus }
      ));

export interface ClientForOptions {
  /** How long an Update may take before its outcome is reported as uncertain. Default: 30 seconds. */
  readonly updateTimeoutMs?: number;
}

const CLOSED: ReadonlySet<string> = new Set(["COMPLETED", "FAILED", "CANCELLED", "TERMINATED", "TIMED_OUT"]);
/** temporal.api.enums.v1.NamespaceState.NAMESPACE_STATE_REGISTERED */
const NAMESPACE_STATE_REGISTERED = 1;
const RUNNING_QUERY = 'ExecutionStatus = "Running"';

function canonicalTarget(projectId: ProjectId, workflowId: string): WorkflowTarget | null {
  try {
    const target = parseWorkflowId(workflowId);
    return target.kind === "reconciler" && target.id !== projectId ? null : target;
  } catch (error) {
    if (error instanceof RouteMismatchError) return null;
    throw error;
  }
}

function isClosedStatus(status: WorkflowExecutionStatusName): status is ClosedWorkflowStatus {
  return CLOSED.has(status);
}

/**
 * An activity that is retried leaves no trace in the history, and a pending workflow task carries something that the
 * workflow hasn't taken yet. Both count as under way.
 */
function positionOf(latest: WorkflowExecutionDescription | null): WorkflowPosition | null {
  if (!latest || isClosedStatus(latest.status.name)) return null;
  const { pendingActivities, pendingWorkflowTask } = latest.raw;
  if (pendingActivities?.length || pendingWorkflowTask) return null;
  return { execution: latest.runId, historyLength: latest.historyLength };
}

// Only the listed protobuf tags are valid here. All fields are singular and length-delimited
// except google.rpc.Status.code, which must agree with the NOT_FOUND transport code.
function detailFields(bytes: Buffer, ...tags: number[]) {
  const fields = new Map<number, Buffer>();
  for (let offset = 0; offset < bytes.length; ) {
    const tag = bytes.readUInt8(offset++);
    if (!tags.includes(tag) || fields.has(tag)) throw new Error("Unexpected gRPC detail field");
    if (tag === 8) {
      if (bytes.readUInt8(offset++) !== 5) throw new Error("Conflicting gRPC status");
      fields.set(tag, bytes.subarray(offset - 1, offset));
      continue;
    }
    let length = 0;
    for (let shift = 0; ; shift += 7) {
      const byte = bytes.readUInt8(offset++);
      if (shift === 28 && byte > 15) throw new Error("Invalid gRPC detail length");
      length += (byte & 127) * 2 ** shift;
      if (byte < 128) break;
    }
    if (offset + length > bytes.length) throw new Error("Truncated gRPC detail");
    fields.set(tag, bytes.subarray(offset, offset + length));
    offset += length;
  }
  return fields;
}

/** NOT_FOUND is shared by namespaces and executions. Never treat conflicting details as either. */
export function missingTarget(error: unknown, namespace: string): "namespace" | "execution" | "ambiguous" | undefined {
  const cause = error instanceof ServiceError ? error.cause : error;
  if (cause instanceof NamespaceNotFoundError) return cause.namespace === namespace ? "namespace" : "ambiguous";
  if (cause instanceof WorkflowNotFoundError) return "execution";
  if (!(cause instanceof Error && "code" in cause && cause.code === 5)) return;
  if (!isGrpcServiceError(cause)) return "metadata" in cause ? "ambiguous" : "execution";
  const values = cause.metadata.get("grpc-status-details-bin");
  if (!values.length) return "execution";
  if (values.length !== 1 || !Buffer.isBuffer(values[0])) return "ambiguous";
  try {
    const detail = detailFields(values[0], 8, 18, 26).get(26); // Status.details
    if (!detail) return "ambiguous";
    const entry = detailFields(detail, 10, 18);
    const type = entry
      .get(10)
      ?.toString()
      .replace(/^type\.googleapis\.com\//, "");
    const value = entry.get(18);
    if (type === "temporal.api.errordetails.v1.NotFoundFailure") {
      if (value) detailFields(value, 10, 18);
      return "execution";
    }
    if (type === "temporal.api.errordetails.v1.NamespaceNotFoundFailure" && value) {
      if (detailFields(value, 10).get(10)?.toString() === namespace) return "namespace";
    }
  } catch {
    return "ambiguous";
  }
  return "ambiguous";
}

const deliveryIdentity = (id: string) => `outbox/${id}`;
const DEFAULT_UPDATE_TIMEOUT_MS = 30_000;

/** Returns a Temporal client pinned to `proj-<projectId>`; it holds no other namespace to fall back to. */
export function clientFor(
  connection: Connection,
  projectId: ProjectId,
  options: ClientForOptions = {},
): ProjectTemporalClient {
  return scopedClient(connection, projectId, options);
}

export function scopedClient(
  connection: Connection,
  projectId: ProjectId,
  options: ClientForOptions,
): InspectionClient {
  const namespace = projectNamespace(projectId);
  const client = new Client({ connection, namespace });
  const updateTimeoutMs = options.updateTimeoutMs ?? DEFAULT_UPDATE_TIMEOUT_MS;

  async function rpc<T>(limit: DeliveryLimit | undefined, send: () => Promise<T>, timeout?: number) {
    if (!limit) return timeout === undefined ? send() : client.withDeadline(Date.now() + timeout, send);
    limit.signal.throwIfAborted();
    const deadline = timeout === undefined ? limit.deadline : Math.min(limit.deadline, Date.now() + timeout);
    return client.withDeadline(deadline, () => client.withAbortSignal(limit.signal, send));
  }

  /** How many messages are on their way to each workflow, and the workflows that `endAt` is about to end. */
  const sending = new Map<string, number>();
  const ending = new Set<string>();
  /** The server can't tie a termination to the history, so a message and the end of its receiver exclude each other here. */
  async function message<T>(workflowId: string, send: () => Promise<T>) {
    if (ending.has(workflowId)) throw new Error(`Workflow ${workflowId} is being ended. Send the message again.`);
    sending.set(workflowId, (sending.get(workflowId) ?? 0) + 1);
    try {
      return await send();
    } finally {
      const left = (sending.get(workflowId) ?? 1) - 1;
      if (left) sending.set(workflowId, left);
      else sending.delete(workflowId);
    }
  }

  const checkRoute = (route: WorkflowRoute) => {
    const target = verifyRoute(route);
    if (route.projectId !== projectId) {
      throw new RouteMismatchError(`route projectId "${route.projectId}" does not match "${projectId}"`);
    }
    return target;
  };
  const check = (route: WorkflowRoute, kind: ContractKind, name: string, payload: unknown): void => {
    checkRoute(route);
    verifyContract(kind, name, projectId, route.workflowId, payload);
  };

  async function describeLatest(workflowId: string) {
    try {
      return await client.workflow.getHandle(workflowId).describe();
    } catch (error) {
      if (error instanceof WorkflowNotFoundError) return null;
      throw error;
    }
  }

  async function childHistory(
    workflowId: string,
    latest: WorkflowExecutionDescription,
    limit?: DeliveryLimit,
  ): Promise<ChildHistory> {
    const started: string[] = [];
    const seen = new Set<string>();
    let successor: string | undefined;
    if (!latest.runId) throw new Error("Missing execution run ID");
    for (let runId: string = latest.runId; runId; ) {
      limit?.signal.throwIfAborted();
      if (seen.has(runId)) throw new Error("Cyclic workflow history");
      seen.add(runId);
      const handle = client.workflow.getHandle(workflowId, runId);
      const history = await handle.fetchHistory().catch((error: unknown) => {
        if (successor && missingTarget(error, namespace) === "execution") return null;
        throw error;
      });
      if (!history) return { started, missingPredecessor: runId };
      const events = history.events ?? [];
      const start = events[0]?.workflowExecutionStartedEventAttributes;
      if (!start) throw new Error("Missing workflow start");
      // An open execution can grow after Describe. Earlier executions must reach the next run.
      const last = events.at(-1);
      const next =
        last?.workflowExecutionContinuedAsNewEventAttributes ??
        last?.workflowExecutionFailedEventAttributes ??
        last?.workflowExecutionTimedOutEventAttributes ??
        last?.workflowExecutionCompletedEventAttributes;
      if (successor ? next?.newExecutionRunId !== successor : events.length < latest.historyLength)
        throw new Error("Incomplete workflow history");
      for (const [index, event] of events.entries()) {
        if (event.eventId && event.eventId.toNumber() !== index + 1) throw new Error("Gap in workflow history");
        const child = event.childWorkflowExecutionStartedEventAttributes;
        if (!child) continue;
        const id = child.workflowExecution?.workflowId;
        if (!id) throw new Error("Missing child in workflow history");
        started.push(id);
      }
      successor = runId;
      runId = start.continuedExecutionRunId ?? "";
    }
    return { started };
  }

  return {
    projectId,
    namespace,

    async start(route, workflow, rawInput, limit) {
      const input = snapshot(rawInput);
      check(route, "start", workflow, input);
      const handle = await rpc(limit, () =>
        client.workflow.start(workflow, {
          workflowId: route.workflowId,
          taskQueue: route.taskQueue,
          workflowIdReusePolicy: "REJECT_DUPLICATE",
          args: [input],
        }),
      );
      return { workflowId: handle.workflowId, firstExecutionRunId: handle.firstExecutionRunId };
    },

    async signal(route, signal, rawPayload, deliveryId, limit) {
      const payload = snapshot(rawPayload);
      check(route, "signal", signal, payload);
      // The high-level SDK generates a fresh request ID on every call. A relay retry
      // must use the same one even if the first RPC is still in flight.
      if (deliveryId !== undefined) {
        await message(route.workflowId, () =>
          rpc(limit, () =>
            connection.workflowService.signalWorkflowExecution({
              namespace,
              workflowExecution: { workflowId: route.workflowId },
              requestId: deliveryId,
              identity: deliveryIdentity(deliveryId),
              signalName: signal,
              input: { payloads: [defaultPayloadConverter.toPayload(payload)] },
            }),
          ),
        );
        return;
      }
      await message(route.workflowId, () =>
        rpc(limit, () => client.workflow.getHandle(route.workflowId).signal(signal, payload)),
      );
    },

    async signalWithStart(route, workflow, rawInput, signal, rawPayload, deliveryId, limit) {
      const input = snapshot(rawInput);
      const payload = snapshot(rawPayload);
      check(route, "start", workflow, input);
      check(route, "signal", signal, payload);
      if (deliveryId !== undefined) {
        const { workflowId } = route;
        const recovery = workflow === "WorkItemWorkflow" && recoveryOf(input);
        if (recovery) {
          const latest = await rpc(limit, () => describeLatest(workflowId));
          if (latest?.runId !== recovery || !isClosedStatus(latest.status.name))
            throw new Error("Cannot confirm the closed execution");
        }
        const { runId } = await message(workflowId, () =>
          rpc(limit, () =>
            connection.workflowService.signalWithStartWorkflowExecution({
              namespace,
              workflowId,
              workflowType: { name: workflow },
              taskQueue: { name: route.taskQueue, kind: 1 },
              workflowIdReusePolicy: recovery ? 1 : 3, // ALLOW_DUPLICATE only for this closed execution
              requestId: deliveryId,
              identity: deliveryIdentity(deliveryId),
              input: { payloads: [defaultPayloadConverter.toPayload(input)] },
              signalName: signal,
              signalInput: { payloads: [defaultPayloadConverter.toPayload(payload)] },
            }),
          ),
        );
        return { workflowId, firstExecutionRunId: runId };
      }
      const handle = await message(route.workflowId, () =>
        rpc(limit, () =>
          client.workflow.signalWithStart(workflow, {
            workflowId: route.workflowId,
            taskQueue: route.taskQueue,
            workflowIdReusePolicy: "REJECT_DUPLICATE",
            args: [input],
            signal,
            signalArgs: [payload],
          }),
        ),
      );
      return { workflowId: handle.workflowId, firstExecutionRunId: handle.signaledRunId };
    },

    async update(route, update, rawInput, limit) {
      const input = snapshot(rawInput);
      check(route, "update", update, input);
      const updateId = typeof input === "object" && input !== null ? Reflect.get(input, "commandKey") : undefined;
      if (typeof updateId !== "string" || updateId === "") {
        throw new RouteMismatchError(`${update}: commandKey is missing, so the Update has no ID`);
      }
      try {
        const result = await message(route.workflowId, () =>
          rpc(
            limit,
            () => client.workflow.getHandle(route.workflowId).executeUpdate(update, { args: [input], updateId }),
            updateTimeoutMs,
          ),
        );
        return { state: "completed", result };
      } catch (error) {
        if (error instanceof WorkflowUpdateRPCTimeoutOrCancelledError) return { state: "uncertain", updateId };
        throw error;
      }
    },

    async lookup(route, deliveryId, kind, updateId, limit) {
      checkRoute(route);
      return rpc(
        limit,
        async () => {
          let runId: string | undefined;
          let closed = false;
          do {
            const handle = client.workflow.getHandle(route.workflowId, runId);
            const history = await handle.fetchHistory().catch((error: unknown) => {
              // A gap never permits a resend. A closed item can still go to the relay for inspection.
              if (missingTarget(error, namespace) === "execution") {
                if (!runId) return "absent";
                if (closed && kind === "cancelItem") return "closed";
              }
              throw error;
            });
            if (typeof history === "string") return history;
            const events = history.events ?? [];
            const start = events[0]?.workflowExecutionStartedEventAttributes;
            if (!start) throw new Error("Missing workflow start");
            if (kind === "start") return "duplicate";
            const last = events.at(-1);
            if (!runId)
              closed = !!(
                last?.workflowExecutionCompletedEventAttributes ||
                last?.workflowExecutionFailedEventAttributes ||
                last?.workflowExecutionTerminatedEventAttributes ||
                last?.workflowExecutionTimedOutEventAttributes ||
                last?.workflowExecutionCanceledEventAttributes
              );
            for (const event of events) {
              if (
                kind === "signal" &&
                event.workflowExecutionSignaledEventAttributes?.identity === deliveryIdentity(deliveryId)
              )
                return "duplicate";
              if (
                (kind === "update" || kind === "cancelItem") &&
                updateId &&
                event.workflowExecutionUpdateAcceptedEventAttributes?.protocolInstanceId === updateId
              ) {
                if (!start.originalExecutionRunId) throw new Error("Missing execution run ID");
                const result = await handle
                  .getUpdateHandle(updateId, { workflowRunId: start.originalExecutionRunId })
                  .result();
                return { state: "completed", result } as const;
              }
            }
            runId = start.continuedExecutionRunId || undefined;
          } while (runId);
          return closed ? "closed" : "absent";
        },
        updateTimeoutMs,
      );
    },

    async namespaceState(limit) {
      return rpc(
        limit,
        async (): Promise<"registered" | "missing"> => {
          let state: number | null | undefined;
          try {
            const described = await connection.workflowService.describeNamespace({ namespace });
            state = described.namespaceInfo?.state;
          } catch (error) {
            if (missingTarget(error, namespace) === "namespace") return "missing";
            throw error;
          }
          if (state !== NAMESPACE_STATE_REGISTERED) {
            throw new RouteMismatchError(`namespace "${namespace}" is not registered (state=${String(state)})`);
          }
          return "registered";
        },
        limit ? options.updateTimeoutMs : updateTimeoutMs,
      );
    },

    async listRunning(running, pageSize, limit) {
      return rpc(
        limit,
        async () => {
          const tokens = new Set<string>();
          const executions = new Set<string>();
          let nextPageToken: Uint8Array = new Uint8Array(0);
          do {
            limit?.signal.throwIfAborted();
            const page = await connection.workflowService.listWorkflowExecutions({
              namespace,
              query: RUNNING_QUERY,
              ...(pageSize === undefined ? {} : { pageSize }),
              ...(nextPageToken.length === 0 ? {} : { nextPageToken }),
            });
            for (const info of page.executions ?? []) {
              const workflowId = info.execution?.workflowId;
              const runId = info.execution?.runId;
              const type = info.type?.name;
              if (!workflowId || !runId || !type) {
                throw new Error("Incomplete running workflow execution");
              }
              const key = JSON.stringify([workflowId, runId]);
              if (executions.has(key)) throw new Error("Repeated running workflow execution");
              executions.add(key);
              running.push({
                workflowId,
                runId,
                type,
                taskQueue: info.taskQueue ?? "",
                target: canonicalTarget(projectId, workflowId),
              });
            }
            nextPageToken = page.nextPageToken ?? new Uint8Array(0);
            const token = Buffer.from(nextPageToken).toString("base64");
            if (tokens.has(token)) throw new Error("Repeated visibility page token");
            tokens.add(token);
          } while (nextPageToken.length > 0);
        },
        limit ? options.updateTimeoutMs : updateTimeoutMs,
      );
    },

    async inspect(route, limit) {
      checkRoute(route);
      const { workflowId } = route;
      return rpc(
        limit,
        async (): Promise<WorkflowPresence> => {
          const latest = await describeLatest(workflowId);
          if (!latest) return { state: "missing" };
          if (!isClosedStatus(latest.status.name)) return { state: "open" };
          return { state: "closed", execution: latest.runId, ...(await childHistory(workflowId, latest, limit)) };
        },
        updateTimeoutMs,
      );
    },

    async inspectDetailed(route, limit) {
      checkRoute(route);
      const { workflowId } = route;
      return rpc(
        limit,
        async (): Promise<WorkflowDetails> => {
          let latest = await describeLatest(workflowId);
          // Give the successor one chance to appear within the same inspection deadline.
          if (latest?.status.name === "CONTINUED_AS_NEW") latest = (await describeLatest(workflowId)) ?? latest;
          if (!latest) return { state: "missing" };
          const {
            runId,
            type,
            taskQueue,
            status: { name: status },
          } = latest;
          const details = {
            runId,
            type,
            taskQueue: taskQueue ?? "",
            ...(await childHistory(workflowId, latest, limit)),
          };
          return isClosedStatus(status)
            ? { state: "closed", status, ...details }
            : { state: "open", status, ...details };
        },
        limit ? options.updateTimeoutMs : updateTimeoutMs,
      );
    },

    async terminate(route, execution, limit) {
      checkRoute(route);
      if (!execution) throw new RouteMismatchError("A workflow execution ID is required");
      await rpc(limit, () => client.workflow.getHandle(route.workflowId, execution).terminate("Owner takeover"));
    },

    async position(route, limit) {
      checkRoute(route);
      return rpc(limit, async () => positionOf(await describeLatest(route.workflowId)), updateTimeoutMs);
    },

    async endAt(route, { execution, historyLength }, reason, closedChildren, confirm, limit) {
      checkRoute(route);
      const { workflowId } = route;
      if (sending.has(workflowId) || ending.has(workflowId)) return false;
      ending.add(workflowId);
      return rpc(
        limit,
        async () => {
          const latest = await describeLatest(workflowId);
          if (!latest || latest.runId !== execution) return false;
          const { started, missingPredecessor } = await childHistory(workflowId, latest, limit);
          if (missingPredecessor || !(await confirm(started))) return false;
          const last = await describeLatest(workflowId);
          const now = positionOf(last);
          if (now?.execution !== execution || now.historyLength !== historyLength) return false;
          if (last?.raw.pendingChildren?.some((child) => !closedChildren.includes(child.workflowId ?? "")))
            return false;
          limit?.signal.throwIfAborted();
          await client.workflow.getHandle(workflowId, execution).terminate(reason);
          return true;
        },
        updateTimeoutMs,
      ).finally(() => ending.delete(workflowId));
    },

    async query(route, name, limit) {
      checkRoute(route);
      const { workflowId } = route;
      return rpc(
        limit,
        async () => {
          const latest = await describeLatest(workflowId);
          if (!latest || isClosedStatus(latest.status.name)) return null;
          return client.workflow.getHandle(workflowId, latest.runId).query(name);
        },
        updateTimeoutMs,
      );
    },

    async describe(route) {
      checkRoute(route);
      return client.workflow.getHandle(route.workflowId).describe();
    },

    async result(route) {
      checkRoute(route);
      return client.workflow.getHandle(route.workflowId).result();
    },
  };
}
