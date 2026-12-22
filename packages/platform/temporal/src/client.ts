import type { ProjectId } from "@acharapakha/factory-contracts";
import { CONTROL_QUEUE, type SignalName, type UpdateName } from "@acharapakha/factory-contracts/temporal";
import { Client, type Connection } from "@temporalio/client";
import {
  assertNamespaceMode,
  NAMESPACE_MODE_PER_PROJECT,
  projectNamespace,
  verifyRoute,
  type WorkflowRoute,
} from "./routes.ts";

/** Handle returned by `start` and `signalWithStart`. */
export interface StartedWorkflow {
  readonly workflowId: string;
  readonly firstExecutionRunId: string;
}

/** Low-level Temporal operations adapter bound to a single namespace. */
export interface TemporalClientAdapter {
  start(params: {
    readonly namespace: string;
    readonly workflowType: string;
    readonly workflowId: string;
    readonly taskQueue: string;
    readonly args: readonly unknown[];
  }): Promise<StartedWorkflow>;
  signal(params: {
    readonly namespace: string;
    readonly workflowId: string;
    readonly signalName: string;
    readonly args: readonly unknown[];
  }): Promise<void>;
  signalWithStart(params: {
    readonly namespace: string;
    readonly workflowType: string;
    readonly workflowId: string;
    readonly taskQueue: string;
    readonly args: readonly unknown[];
    readonly signalName: string;
    readonly signalArgs: readonly unknown[];
  }): Promise<StartedWorkflow>;
  update(params: {
    readonly namespace: string;
    readonly workflowId: string;
    readonly updateName: string;
    readonly args: readonly unknown[];
  }): Promise<unknown>;
  describe(params: { readonly namespace: string; readonly workflowId: string }): Promise<unknown>;
  result(params: { readonly namespace: string; readonly workflowId: string }): Promise<unknown>;
}

/** Creates a real {@link TemporalClientAdapter} backed by `@temporalio/client` for one exact namespace. */
export function temporalClientAdapter(connection: Connection, namespace: string): TemporalClientAdapter {
  const client = new Client({ connection, namespace });
  return {
    async start(params) {
      const handle = await client.workflow.start(params.workflowType, {
        workflowId: params.workflowId,
        taskQueue: params.taskQueue,
        args: [...params.args],
      });
      return { workflowId: handle.workflowId, firstExecutionRunId: handle.firstExecutionRunId };
    },
    async signal(params) {
      await client.workflow.getHandle(params.workflowId).signal(params.signalName, ...params.args);
    },
    async signalWithStart(params) {
      const handle = await client.workflow.signalWithStart(params.workflowType, {
        workflowId: params.workflowId,
        taskQueue: params.taskQueue,
        args: [...params.args],
        signal: params.signalName,
        signalArgs: [...params.signalArgs],
      });
      return { workflowId: handle.workflowId, firstExecutionRunId: handle.signaledRunId };
    },
    async update(params) {
      const args =
        params.args.length > 0 ? ([params.args[0], ...params.args.slice(1)] as [unknown, ...unknown[]]) : undefined;
      if (args === undefined) {
        return client.workflow.getHandle(params.workflowId).executeUpdate(params.updateName);
      }
      return client.workflow.getHandle(params.workflowId).executeUpdate(params.updateName, { args });
    },
    async describe(params) {
      return client.workflow.getHandle(params.workflowId).describe();
    },
    async result(params) {
      return client.workflow.getHandle(params.workflowId).result();
    },
  };
}

/** Project-scoped Temporal client that verifies route, namespace, queue and IDs before every call. */
export interface ProjectTemporalClient {
  readonly projectId: ProjectId;
  readonly namespace: string;
  start(route: WorkflowRoute, workflowType: string, input: unknown): Promise<StartedWorkflow>;
  signal(route: WorkflowRoute, signalName: SignalName, payload: unknown): Promise<void>;
  signalWithStart(
    route: WorkflowRoute,
    workflowType: string,
    input: unknown,
    signalName: SignalName,
    signalPayload: unknown,
  ): Promise<StartedWorkflow>;
  update(route: WorkflowRoute, updateName: UpdateName, input: unknown): Promise<unknown>;
  describe(route: WorkflowRoute): Promise<unknown>;
  result(route: WorkflowRoute): Promise<unknown>;
}

export interface ClientForOptions {
  readonly namespaceMode?: string;
}

function isConnection(source: Connection | TemporalClientAdapter): source is Connection {
  return "workflowService" in source;
}

/**
 * Returns a Temporal client pinned to `proj-<projectId>` with no fallback namespace.
 * Every operation verifies project, namespace, queue, workflow ID and payload IDs before calling Temporal.
 */
export function clientFor(
  source: Connection | TemporalClientAdapter,
  projectId: ProjectId,
  options: ClientForOptions = {},
): ProjectTemporalClient {
  assertNamespaceMode(options.namespaceMode ?? NAMESPACE_MODE_PER_PROJECT);
  const namespace = projectNamespace(projectId);
  const adapter = isConnection(source) ? temporalClientAdapter(source, namespace) : source;

  const check = (route: WorkflowRoute, payload?: unknown, requireControlQueue = false): void => {
    verifyRoute(route, {
      projectId,
      namespace,
      ...(requireControlQueue ? { taskQueue: CONTROL_QUEUE } : {}),
      ...(payload !== undefined ? { payload } : {}),
    });
  };

  return {
    projectId,
    namespace,

    async start(route, workflowType, input) {
      check(route, input, true);
      return adapter.start({
        namespace,
        workflowType,
        workflowId: route.workflowId,
        taskQueue: route.taskQueue,
        args: [input],
      });
    },

    async signal(route, signalName, payload) {
      check(route, payload);
      await adapter.signal({
        namespace,
        workflowId: route.workflowId,
        signalName,
        args: [payload],
      });
    },

    async signalWithStart(route, workflowType, input, signalName, signalPayload) {
      check(route, input, true);
      check(route, signalPayload, true);
      return adapter.signalWithStart({
        namespace,
        workflowType,
        workflowId: route.workflowId,
        taskQueue: route.taskQueue,
        args: [input],
        signalName,
        signalArgs: [signalPayload],
      });
    },

    async update(route, updateName, input) {
      check(route, input);
      return adapter.update({
        namespace,
        workflowId: route.workflowId,
        updateName,
        args: [input],
      });
    },

    async describe(route) {
      check(route);
      return adapter.describe({ namespace, workflowId: route.workflowId });
    },

    async result(route) {
      check(route);
      return adapter.result({ namespace, workflowId: route.workflowId });
    },
  };
}
