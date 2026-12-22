import type { ProjectId } from "@acharapakha/factory-contracts";
import { CONTROL_QUEUE, hostQueue } from "@acharapakha/factory-contracts/temporal";

export const NAMESPACE_MODE_PER_PROJECT = "per_project" as const;
export type SupportedNamespaceMode = typeof NAMESPACE_MODE_PER_PROJECT;

/** Worker deployment name used for pinned workflow builds. */
export const DEPLOYMENT_NAME = "factory-worker" as const;

/** Safe opaque identifier grammar matching the common ID contract (ASCII, no slashes or spaces). */
const ID_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$/;

/** Raised when a route, namespace, queue, workflow ID or payload ID does not match the bound target. */
export class RouteMismatchError extends Error {
  readonly code = "route_mismatch" as const;
  readonly nonRetryable = true as const;

  constructor(message: string) {
    super(message);
    this.name = "RouteMismatchError";
  }
}

/** Validates `temporal.namespace_mode`. Refuses `shared` and unknown modes at start. */
export function assertNamespaceMode(mode: string): SupportedNamespaceMode {
  if (mode === NAMESPACE_MODE_PER_PROJECT) return mode;
  if (mode === "shared") {
    throw new RouteMismatchError("temporal.namespace_mode 'shared' is not supported yet; use 'per_project'");
  }
  throw new RouteMismatchError(`unsupported temporal.namespace_mode "${mode}"; expected "per_project"`);
}

function assertSegment(label: string, value: string): string {
  if (!ID_SEGMENT.test(value) || value === "." || value === ".." || value.includes("..")) {
    throw new RouteMismatchError(`invalid ${label}: "${value}"`);
  }
  return value;
}

/** Per-project Temporal namespace: `proj-<projectId>`, with no fallback namespace. */
export function projectNamespace(projectId: string): string {
  return `proj-${assertSegment("projectId", projectId)}`;
}

export function workItemWorkflowId(itemId: string): string {
  return `wi/${assertSegment("itemId", itemId)}`;
}

export function runWorkflowId(runId: string): string {
  return `run/${assertSegment("runId", runId)}`;
}

export function humanStepWorkflowId(stepId: string): string {
  return `hs/${assertSegment("stepId", stepId)}`;
}

export function reconcilerWorkflowId(projectId: string): string {
  return `reconciler/${assertSegment("projectId", projectId)}`;
}

export type RouteTarget =
  | { readonly kind: "work_item"; readonly projectId: ProjectId; readonly itemId: string; readonly mode?: string }
  | {
      readonly kind: "run";
      readonly projectId: ProjectId;
      readonly runId: string;
      readonly hostId?: string;
      readonly mode?: string;
    }
  | { readonly kind: "human_step"; readonly projectId: ProjectId; readonly stepId: string; readonly mode?: string }
  | { readonly kind: "reconciler"; readonly projectId: ProjectId; readonly mode?: string };

/** Immutable per-project workflow route frozen once when an item starts. */
export interface WorkflowRoute {
  readonly mode: SupportedNamespaceMode;
  readonly projectId: ProjectId;
  readonly namespace: string;
  readonly workflowId: string;
  readonly taskQueue: string;
  readonly itemId?: string;
  readonly runId?: string;
  readonly stepId?: string;
}

/** Derives an immutable per-project {@link WorkflowRoute}. Refuses `shared` mode and invalid IDs. */
export function buildRoute(target: RouteTarget): WorkflowRoute {
  const mode = assertNamespaceMode(target.mode ?? NAMESPACE_MODE_PER_PROJECT);
  const namespace = projectNamespace(target.projectId);
  switch (target.kind) {
    case "work_item": {
      const itemId = assertSegment("itemId", target.itemId);
      return Object.freeze({
        mode,
        projectId: target.projectId,
        namespace,
        workflowId: workItemWorkflowId(itemId),
        taskQueue: CONTROL_QUEUE,
        itemId,
      });
    }
    case "run": {
      const runId = assertSegment("runId", target.runId);
      const taskQueue = target.hostId === undefined ? CONTROL_QUEUE : hostQueue(assertSegment("hostId", target.hostId));
      return Object.freeze({
        mode,
        projectId: target.projectId,
        namespace,
        workflowId: runWorkflowId(runId),
        taskQueue,
        runId,
      });
    }
    case "human_step": {
      const stepId = assertSegment("stepId", target.stepId);
      return Object.freeze({
        mode,
        projectId: target.projectId,
        namespace,
        workflowId: humanStepWorkflowId(stepId),
        taskQueue: CONTROL_QUEUE,
        stepId,
      });
    }
    case "reconciler": {
      return Object.freeze({
        mode,
        projectId: target.projectId,
        namespace,
        workflowId: reconcilerWorkflowId(target.projectId),
        taskQueue: CONTROL_QUEUE,
      });
    }
  }
}

export interface RouteExpectation {
  readonly projectId?: string;
  readonly namespace?: string;
  readonly taskQueue?: string;
  readonly workflowId?: string;
  readonly payload?: unknown;
}

function stringField(value: unknown, key: string): string | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const field = Reflect.get(value, key);
  return typeof field === "string" ? field : undefined;
}

/** Compares any identity fields present in a payload against the expected route/target. */
export function verifyPayloadIds(
  payload: unknown,
  expected: {
    readonly projectId: string;
    readonly itemId?: string | undefined;
    readonly runId?: string | undefined;
    readonly stepId?: string | undefined;
  },
): void {
  const payloadProjectId = stringField(payload, "projectId");
  if (payloadProjectId !== undefined && payloadProjectId !== expected.projectId) {
    throw new RouteMismatchError(
      `payload projectId "${payloadProjectId}" does not match bound projectId "${expected.projectId}"`,
    );
  }
  if (expected.itemId !== undefined) {
    const payloadItemId = stringField(payload, "itemId");
    if (payloadItemId !== undefined && payloadItemId !== expected.itemId) {
      throw new RouteMismatchError(
        `payload itemId "${payloadItemId}" does not match route itemId "${expected.itemId}"`,
      );
    }
  }
  if (expected.runId !== undefined) {
    const payloadRunId = stringField(payload, "runId");
    if (payloadRunId !== undefined && payloadRunId !== expected.runId) {
      throw new RouteMismatchError(`payload runId "${payloadRunId}" does not match route runId "${expected.runId}"`);
    }
  }
  if (expected.stepId !== undefined) {
    const payloadStepId = stringField(payload, "stepId");
    if (payloadStepId !== undefined && payloadStepId !== expected.stepId) {
      throw new RouteMismatchError(
        `payload stepId "${payloadStepId}" does not match route stepId "${expected.stepId}"`,
      );
    }
  }
}

/** Extracts expected local target ID from a canonical per-project workflow ID (`wi/<id>`, `run/<id>`, `hs/<id>`). */
export function parseWorkflowIdTarget(workflowId: string): {
  readonly itemId?: string;
  readonly runId?: string;
  readonly stepId?: string;
} {
  if (workflowId.startsWith("wi/")) return { itemId: workflowId.slice(3) };
  if (workflowId.startsWith("run/")) return { runId: workflowId.slice(4) };
  if (workflowId.startsWith("hs/")) return { stepId: workflowId.slice(3) };
  return {};
}

/**
 * Verifies a {@link WorkflowRoute} against its own invariants and any caller/worker expectations.
 * Throws {@link RouteMismatchError} before any Temporal call or user code runs.
 */
export function verifyRoute(route: WorkflowRoute, expected: RouteExpectation = {}): void {
  assertNamespaceMode(route.mode);
  const derivedNamespace = projectNamespace(route.projectId);
  if (route.namespace !== derivedNamespace) {
    throw new RouteMismatchError(`route namespace "${route.namespace}" does not match "${derivedNamespace}"`);
  }
  if (route.taskQueue !== CONTROL_QUEUE && !route.taskQueue.startsWith("run.")) {
    throw new RouteMismatchError(`invalid route taskQueue "${route.taskQueue}"`);
  }
  if (route.taskQueue.startsWith("run.")) {
    assertSegment("hostId", route.taskQueue.slice(4));
  }
  if (route.itemId !== undefined && route.workflowId !== workItemWorkflowId(route.itemId)) {
    throw new RouteMismatchError(`route workflowId "${route.workflowId}" does not match itemId "${route.itemId}"`);
  }
  if (route.runId !== undefined && route.workflowId !== runWorkflowId(route.runId)) {
    throw new RouteMismatchError(`route workflowId "${route.workflowId}" does not match runId "${route.runId}"`);
  }
  if (route.stepId !== undefined && route.workflowId !== humanStepWorkflowId(route.stepId)) {
    throw new RouteMismatchError(`route workflowId "${route.workflowId}" does not match stepId "${route.stepId}"`);
  }

  if (expected.projectId !== undefined && route.projectId !== expected.projectId) {
    throw new RouteMismatchError(
      `route projectId "${route.projectId}" does not match expected "${expected.projectId}"`,
    );
  }
  if (expected.namespace !== undefined && route.namespace !== expected.namespace) {
    throw new RouteMismatchError(
      `route namespace "${route.namespace}" does not match expected "${expected.namespace}"`,
    );
  }
  if (expected.taskQueue !== undefined && route.taskQueue !== expected.taskQueue) {
    throw new RouteMismatchError(
      `route taskQueue "${route.taskQueue}" does not match expected "${expected.taskQueue}"`,
    );
  }
  if (expected.workflowId !== undefined && route.workflowId !== expected.workflowId) {
    throw new RouteMismatchError(
      `route workflowId "${route.workflowId}" does not match expected "${expected.workflowId}"`,
    );
  }
  if (expected.payload !== undefined) {
    verifyPayloadIds(expected.payload, {
      projectId: route.projectId,
      itemId: route.itemId,
      runId: route.runId,
      stepId: route.stepId,
    });
  }
}
