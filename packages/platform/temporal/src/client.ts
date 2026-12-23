import type { ProjectId } from "@acharapakha/factory-contracts";
import type { SignalName, UpdateName } from "@acharapakha/factory-contracts/temporal";
import {
  Client,
  type Connection,
  defaultPayloadConverter,
  type WorkflowHandle,
  WorkflowNotFoundError,
  WorkflowUpdateRPCTimeoutOrCancelledError,
} from "@temporalio/client";

import { type ContractKind, type StartName, verifyContract } from "./places.ts";
import { projectNamespace, RouteMismatchError, verifyRoute, type WorkflowRoute } from "./routes.ts";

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
    kind: "start" | "signal" | "update",
    updateId?: string,
    limit?: DeliveryLimit,
  ): Promise<"absent" | "duplicate" | "closed" | UpdateOutcome>;
  /**
   * Whether the workflow can still work. An answer that proves neither, and a server that can't be asked, reject: they
   * must never pass for an end. `missing` proves less than `closed`, because an emptied or another server says it too.
   */
  inspect(route: WorkflowRoute, limit?: DeliveryLimit): Promise<WorkflowPresence>;
  describe(route: WorkflowRoute): Promise<unknown>;
  result(route: WorkflowRoute): Promise<unknown>;
}

export type WorkflowPresence =
  | { readonly state: "open" | "missing" }
  /** With the IDs of the workflows it started. Those of a part that has passed its retention are left out. */
  | { readonly state: "closed"; readonly started: readonly string[] };

export interface ClientForOptions {
  /** How long an Update may take before its outcome is reported as uncertain. Default: 30 seconds. */
  readonly updateTimeoutMs?: number;
}

const CLOSED: ReadonlySet<string> = new Set(["COMPLETED", "FAILED", "CANCELLED", "TERMINATED", "TIMED_OUT"]);

const isMissing = (error: unknown) =>
  typeof error === "object" && error !== null && "code" in error && error.code === 5;

const deliveryIdentity = (id: string) => `outbox/${id}`;
const DEFAULT_UPDATE_TIMEOUT_MS = 30_000;

/** Returns a Temporal client pinned to `proj-<projectId>`; it holds no other namespace to fall back to. */
export function clientFor(
  connection: Connection,
  projectId: ProjectId,
  options: ClientForOptions = {},
): ProjectTemporalClient {
  const namespace = projectNamespace(projectId);
  const client = new Client({ connection, namespace });
  const updateTimeoutMs = options.updateTimeoutMs ?? DEFAULT_UPDATE_TIMEOUT_MS;

  function rpc<T>(limit: DeliveryLimit | undefined, send: () => Promise<T>, timeout?: number) {
    if (!limit) return timeout === undefined ? send() : client.withDeadline(Date.now() + timeout, send);
    limit.signal.throwIfAborted();
    const deadline = timeout === undefined ? limit.deadline : Math.min(limit.deadline, Date.now() + timeout);
    return client.withDeadline(deadline, () => client.withAbortSignal(limit.signal, send));
  }

  const checkRoute = (route: WorkflowRoute): void => {
    verifyRoute(route);
    if (route.projectId !== projectId) {
      throw new RouteMismatchError(`route projectId "${route.projectId}" does not match "${projectId}"`);
    }
  };
  const check = (route: WorkflowRoute, kind: ContractKind, name: string, payload: unknown): void => {
    checkRoute(route);
    verifyContract(kind, name, projectId, route.workflowId, payload);
  };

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
        await rpc(limit, () =>
          connection.workflowService.signalWorkflowExecution({
            namespace,
            workflowExecution: { workflowId: route.workflowId },
            requestId: deliveryId,
            identity: deliveryIdentity(deliveryId),
            signalName: signal,
            input: { payloads: [defaultPayloadConverter.toPayload(payload)] },
          }),
        );
        return;
      }
      await rpc(limit, () => client.workflow.getHandle(route.workflowId).signal(signal, payload));
    },

    async signalWithStart(route, workflow, rawInput, signal, rawPayload, deliveryId, limit) {
      const input = snapshot(rawInput);
      const payload = snapshot(rawPayload);
      check(route, "start", workflow, input);
      check(route, "signal", signal, payload);
      if (deliveryId !== undefined) {
        const { workflowId } = route;
        const { runId } = await rpc(limit, () =>
          connection.workflowService.signalWithStartWorkflowExecution({
            namespace,
            workflowId,
            workflowType: { name: workflow },
            taskQueue: { name: route.taskQueue, kind: 1 },
            workflowIdReusePolicy: 3, // Temporal WORKFLOW_ID_REUSE_POLICY_REJECT_DUPLICATE
            requestId: deliveryId,
            identity: deliveryIdentity(deliveryId),
            input: { payloads: [defaultPayloadConverter.toPayload(input)] },
            signalName: signal,
            signalInput: { payloads: [defaultPayloadConverter.toPayload(payload)] },
          }),
        );
        return { workflowId, firstExecutionRunId: runId };
      }
      const handle = await rpc(limit, () =>
        client.workflow.signalWithStart(workflow, {
          workflowId: route.workflowId,
          taskQueue: route.taskQueue,
          workflowIdReusePolicy: "REJECT_DUPLICATE",
          args: [input],
          signal,
          signalArgs: [payload],
        }),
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
        const result = await rpc(
          limit,
          () => client.workflow.getHandle(route.workflowId).executeUpdate(update, { args: [input], updateId }),
          updateTimeoutMs,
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
              // A missing predecessor is a gap in history. It cannot prove absence.
              if (!runId && isMissing(error)) return null;
              throw error;
            });
            if (!history) return "absent";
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
                kind === "update" &&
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

    async inspect(route, limit) {
      checkRoute(route);
      return rpc(
        limit,
        async (): Promise<WorkflowPresence> => {
          const latest = await client.workflow
            .getHandle(route.workflowId)
            .describe()
            .catch((error: unknown) => {
              // A missing namespace has an error of its own, which says nothing about the workflow.
              if (error instanceof WorkflowNotFoundError) return null;
              throw error;
            });
          if (!latest) return { state: "missing" };
          if (!CLOSED.has(latest.status.name)) return { state: "open" };
          const started: string[] = [];
          for (let runId: string | undefined = latest.runId; runId; ) {
            const isLatest: boolean = runId === latest.runId;
            const handle: WorkflowHandle = client.workflow.getHandle(route.workflowId, runId);
            const history = await handle.fetchHistory().catch((error: unknown) => {
              if (!isLatest && isMissing(error)) return null;
              throw error;
            });
            if (!history) break;
            const events = history.events ?? [];
            const start = events[0]?.workflowExecutionStartedEventAttributes;
            if (!start) throw new Error("Missing workflow start");
            for (const event of events) {
              const child = event.childWorkflowExecutionStartedEventAttributes?.workflowExecution?.workflowId;
              if (child) started.push(child);
            }
            runId = start.continuedExecutionRunId || undefined;
          }
          return { state: "closed", started };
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
