import type { ProjectId } from "@acharapakha/factory-contracts";
import { Connection } from "@temporalio/client";
import { type DeliveryLimit, type RunningWorkflow, scopedClient, type WorkflowDetails } from "./client.ts";
import {
  projectNamespace,
  RouteMismatchError,
  verifyRoute,
  type WorkflowRoute,
  type WorkflowTarget,
} from "./routes.ts";

export interface ProjectInspectionRequest {
  readonly projectId: ProjectId;
  /** Exact canonical workflow routes to inspect in `proj-<projectId>`. */
  readonly routes?: readonly WorkflowRoute[] | undefined;
}

export interface TemporalInspectionOptions {
  /** Maximum executions requested per page when listing running workflows. */
  readonly pageSize?: number | undefined;
  /** Per-RPC timeout in milliseconds when `limit` is not given. Default: 30 seconds. */
  readonly timeoutMs?: number | undefined;
  /** Shared deadline and cancellation signal for the inspection pass. */
  readonly limit?: DeliveryLimit | undefined;
}

export interface InspectedWorkflow {
  readonly route: WorkflowRoute;
  readonly target: WorkflowTarget;
  readonly presence: WorkflowDetails;
}

interface Observations {
  readonly running: readonly RunningWorkflow[];
  readonly workflows: readonly InspectedWorkflow[];
}

export type ProjectTemporalInspection = {
  readonly projectId: ProjectId;
  readonly namespace: string;
} & (
  | { readonly state: "missing_namespace" }
  | (Observations & { readonly state: "registered" })
  | (Observations & {
      readonly state: "incomplete";
      readonly failed: "namespace" | "running" | WorkflowRoute;
      readonly error: unknown;
    })
);

interface CheckedProjectRequest {
  readonly projectId: ProjectId;
  readonly namespace: string;
  readonly routes: readonly { readonly route: WorkflowRoute; readonly target: WorkflowTarget }[];
}

function checkInspectionOptions(options: TemporalInspectionOptions): void {
  const { pageSize, timeoutMs } = options;
  if (pageSize !== undefined && (!Number.isSafeInteger(pageSize) || pageSize <= 0)) {
    throw new RouteMismatchError("pageSize must be a positive integer");
  }
  if (timeoutMs !== undefined && (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0)) {
    throw new RouteMismatchError("timeoutMs must be a positive integer");
  }
}

function checkProjectRequest(request: ProjectInspectionRequest): CheckedProjectRequest {
  if (typeof request !== "object" || request === null) {
    throw new RouteMismatchError("the inspection request is missing");
  }
  if (request.routes !== undefined && !Array.isArray(request.routes)) {
    throw new RouteMismatchError("the inspection routes list is invalid");
  }
  const namespace = projectNamespace(request.projectId);
  const seen = new Set<string>();
  const routes: { readonly route: WorkflowRoute; readonly target: WorkflowTarget }[] = [];
  for (const stored of request.routes ?? []) {
    const route = Object.freeze({ ...stored });
    const target = verifyRoute(route);
    if (route.projectId !== request.projectId) {
      throw new RouteMismatchError(`route projectId "${route.projectId}" does not match "${request.projectId}"`);
    }
    if (!seen.has(route.workflowId)) {
      seen.add(route.workflowId);
      routes.push({ route, target });
    }
  }
  return { projectId: request.projectId, namespace, routes };
}

async function inspectProject(
  connection: Connection,
  { projectId, namespace, routes }: CheckedProjectRequest,
  { limit, pageSize, timeoutMs }: TemporalInspectionOptions,
): Promise<ProjectTemporalInspection> {
  const client = scopedClient(connection, projectId, timeoutMs === undefined ? {} : { updateTimeoutMs: timeoutMs });
  const running: RunningWorkflow[] = [];
  const workflows: InspectedWorkflow[] = [];
  let failed: "namespace" | "running" | WorkflowRoute = "namespace";
  try {
    if ((await client.namespaceState(limit)) === "missing") return { projectId, namespace, state: "missing_namespace" };
    failed = "running";
    await client.listRunning(running, pageSize, limit);
    for (const { route, target } of routes) {
      failed = route;
      const presence = await client.inspectDetailed(route, limit);
      workflows.push({ route, target, presence });
      if (presence.state !== "missing" && presence.missingPredecessor) throw new Error("Incomplete workflow history");
    }
    return { projectId, namespace, state: "registered", running, workflows };
  } catch (error) {
    return { projectId, namespace, state: "incomplete", running, workflows, failed, error };
  }
}

const DEFAULT_CONNECT_TIMEOUT_MS = 10_000;

async function connectReadOnly(address: string, options: TemporalInspectionOptions): Promise<Connection> {
  const { limit, timeoutMs } = options;
  limit?.signal.throwIfAborted();
  const remaining = limit === undefined ? undefined : limit.deadline - Date.now();
  if (remaining !== undefined && remaining <= 0) {
    throw new Error("Temporal inspection deadline exceeded before connecting");
  }
  const connectTimeout = Math.min(
    DEFAULT_CONNECT_TIMEOUT_MS,
    timeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS,
    remaining ?? DEFAULT_CONNECT_TIMEOUT_MS,
  );
  const connecting = Connection.connect({ address, connectTimeout, interceptors: [] });
  if (!limit) return connecting;
  let onAbort: (() => void) | undefined;
  const aborted = new Promise<never>((_resolve, reject) => {
    onAbort = () => reject(limit.signal.reason ?? new DOMException("The operation was aborted", "AbortError"));
    if (limit.signal.aborted) onAbort();
    else limit.signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    return await Promise.race([connecting, aborted]);
  } catch (error) {
    void connecting.then(
      (late) => late.close(),
      () => {},
    );
    throw error;
  } finally {
    if (onAbort) limit.signal.removeEventListener("abort", onAbort);
  }
}

/** Connects once to `address`, inspects each project without mutating Temporal, and closes the connection. */
export async function inspectTemporal(
  address: string,
  requests: readonly ProjectInspectionRequest[],
  options: TemporalInspectionOptions = {},
): Promise<ProjectTemporalInspection[]> {
  if (typeof address !== "string" || address.trim() === "") {
    throw new RouteMismatchError("the Temporal address is missing");
  }
  checkInspectionOptions(options);
  if (!Array.isArray(requests)) {
    throw new RouteMismatchError("the inspection requests list is missing");
  }
  const checked = requests.map(checkProjectRequest);
  const connection = await connectReadOnly(address, options);
  try {
    const results: ProjectTemporalInspection[] = [];
    for (const project of checked) results.push(await inspectProject(connection, project, options));
    return results;
  } finally {
    await connection.close();
  }
}
