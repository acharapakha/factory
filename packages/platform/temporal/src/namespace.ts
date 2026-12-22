import type { Connection } from "@temporalio/client";
import { projectNamespace, RouteMismatchError } from "./routes.ts";

export interface EnsureNamespaceOptions {
  /** Retention period in seconds. Default: 7 days (604800 seconds). */
  readonly retentionSeconds?: number;
  /** Optional description recorded on the Temporal namespace. */
  readonly description?: string;
}

const DEFAULT_RETENTION_SECONDS = 7 * 24 * 60 * 60;
/** temporal.api.enums.v1.NamespaceState.NAMESPACE_STATE_REGISTERED */
const NAMESPACE_STATE_REGISTERED = 1;

function isAlreadyExists(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const code = Reflect.get(error, "code");
  const details = Reflect.get(error, "details");
  const message = error instanceof Error ? error.message : "";
  return (
    code === 6 || (typeof details === "string" && /already exists/i.test(details)) || /already exists/i.test(message)
  );
}

/**
 * Idempotently registers the per-project Temporal namespace `proj-<projectId>` and verifies
 * that it is in the registered state.
 */
export async function ensureProjectNamespace(
  connection: Pick<Connection, "workflowService">,
  projectId: string,
  options: EnsureNamespaceOptions = {},
): Promise<string> {
  const namespace = projectNamespace(projectId);
  const retentionSeconds = options.retentionSeconds ?? DEFAULT_RETENTION_SECONDS;
  if (!Number.isInteger(retentionSeconds) || retentionSeconds <= 0) {
    throw new RouteMismatchError("retentionSeconds must be a positive integer");
  }

  type RetentionPeriod = NonNullable<
    Parameters<Connection["workflowService"]["registerNamespace"]>[0]["workflowExecutionRetentionPeriod"]
  >;
  const retention = { seconds: retentionSeconds, nanos: 0 } as unknown as RetentionPeriod;

  try {
    await connection.workflowService.registerNamespace({
      namespace,
      description: options.description ?? `Project namespace for ${projectId}`,
      workflowExecutionRetentionPeriod: retention,
    });
  } catch (error) {
    if (!isAlreadyExists(error)) throw error;
  }

  const described = await connection.workflowService.describeNamespace({ namespace });
  const state = described.namespaceInfo?.state;
  if (state !== NAMESPACE_STATE_REGISTERED) {
    throw new RouteMismatchError(`namespace "${namespace}" is not registered (state=${String(state)})`);
  }
  return namespace;
}
