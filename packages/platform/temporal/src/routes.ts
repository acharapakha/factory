import type { ProjectId } from "@acharapakha/factory-contracts";
import { CONTROL_QUEUE } from "@acharapakha/factory-contracts/temporal";

export const NAMESPACE_MODE_PER_PROJECT = "per_project" as const;
export type SupportedNamespaceMode = typeof NAMESPACE_MODE_PER_PROJECT;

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

export function assertSegment(label: string, value: unknown): string {
  if (typeof value !== "string" || !ID_SEGMENT.test(value) || value.includes("..")) {
    throw new RouteMismatchError(`invalid ${label}: "${String(value)}"`);
  }
  return value;
}

/** Per-project Temporal namespace: `proj-<projectId>`, with no fallback namespace. */
export function projectNamespace(projectId: string): string {
  return `proj-${assertSegment("projectId", projectId)}`;
}

/** The workflows that have a canonical ID, with the prefix of that ID. */
const PREFIX = { work_item: "wi/", run: "run/", human_step: "hs/", reconciler: "reconciler/" } as const;
export type WorkflowKind = keyof typeof PREFIX;

/** The type each kind of workflow runs as. No reconciler exists yet, so nothing can claim to be one. */
export const WORKFLOW_TYPE: Readonly<Record<WorkflowKind, string | undefined>> = {
  work_item: "WorkItemWorkflow",
  run: "session.RunWorkflow.v1",
  human_step: "humanDesk.HumanStepWorkflow.v1",
  reconciler: undefined,
};

/** The one workflow a route or an activity call names. A reconciler's local ID is its project ID. */
export interface WorkflowTarget {
  readonly kind: WorkflowKind;
  readonly id: string;
}

/** Reads the target out of a canonical workflow ID and refuses any other ID. */
export function parseWorkflowId(workflowId: unknown): WorkflowTarget {
  if (typeof workflowId !== "string") throw new RouteMismatchError("the workflow ID is missing");
  for (const kind of Object.keys(PREFIX) as WorkflowKind[]) {
    if (workflowId.startsWith(PREFIX[kind])) {
      return { kind, id: assertSegment(`${kind} ID`, workflowId.slice(PREFIX[kind].length)) };
    }
  }
  throw new RouteMismatchError(`"${workflowId}" is not a canonical workflow ID`);
}

export type RouteTarget =
  | { readonly kind: "work_item"; readonly projectId: ProjectId; readonly itemId: string }
  | { readonly kind: "run"; readonly projectId: ProjectId; readonly runId: string }
  | { readonly kind: "human_step"; readonly projectId: ProjectId; readonly stepId: string }
  | { readonly kind: "reconciler"; readonly projectId: ProjectId };

/** Immutable per-project workflow route, frozen once when an item starts. The workflow ID names its target. */
export interface WorkflowRoute {
  readonly mode: SupportedNamespaceMode;
  readonly projectId: ProjectId;
  readonly namespace: string;
  readonly workflowId: string;
  readonly taskQueue: string;
}

function localId(target: RouteTarget): string {
  switch (target.kind) {
    case "work_item":
      return target.itemId;
    case "run":
      return target.runId;
    case "human_step":
      return target.stepId;
    case "reconciler":
      return target.projectId;
  }
}

/** Derives an immutable per-project {@link WorkflowRoute}. Every workflow runs on the control queue. */
export function buildRoute(target: RouteTarget): WorkflowRoute {
  return Object.freeze({
    mode: NAMESPACE_MODE_PER_PROJECT,
    projectId: target.projectId,
    namespace: projectNamespace(target.projectId),
    workflowId: `${PREFIX[target.kind]}${assertSegment(`${target.kind} ID`, localId(target))}`,
    taskQueue: CONTROL_QUEUE,
  });
}

/** Checks a stored {@link WorkflowRoute} against what its project and workflow ID derive, and returns its target. */
export function verifyRoute(route: WorkflowRoute): WorkflowTarget {
  // A stored route is data, so its type proves nothing.
  if (typeof route !== "object" || route === null) throw new RouteMismatchError("the route is missing");
  assertNamespaceMode(route.mode);
  const namespace = projectNamespace(route.projectId);
  if (route.namespace !== namespace) {
    throw new RouteMismatchError(`route namespace "${route.namespace}" does not match "${namespace}"`);
  }
  if (route.taskQueue !== CONTROL_QUEUE) {
    throw new RouteMismatchError(`route taskQueue "${route.taskQueue}" is not the control queue`);
  }
  const target = parseWorkflowId(route.workflowId);
  if (target.kind === "reconciler" && target.id !== route.projectId) {
    throw new RouteMismatchError(`reconciler "${target.id}" does not belong to project "${route.projectId}"`);
  }
  return target;
}
