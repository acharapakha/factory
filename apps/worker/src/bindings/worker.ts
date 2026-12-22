import type { ImplementedActivity, ProjectId } from "@acharapakha/factory-contracts";
import {
  assertNamespaceMode,
  type CreateWorkersConfig,
  createWorkers,
  NAMESPACE_MODE_PER_PROJECT,
  projectNamespace,
  type SupportedNamespaceMode,
  type WorkerFactory,
  type WorkerGroup,
} from "@acharapakha/factory-platform/temporal";

export interface WorkerShellConfig {
  readonly temporalAddress: string;
  readonly namespaceMode: SupportedNamespaceMode;
  readonly projectIds: readonly ProjectId[];
  readonly buildId?: string;
}

/** Parses and validates control-worker environment variables. Refuses `shared` mode and empty project lists. */
export function parseWorkerConfig(env: Readonly<Record<string, string | undefined>>): WorkerShellConfig {
  const namespaceMode = assertNamespaceMode(env.FACTORY_NAMESPACE_MODE?.trim() || NAMESPACE_MODE_PER_PROJECT);
  const temporalAddress = env.TEMPORAL_ADDRESS?.trim() || "127.0.0.1:7233";
  const rawProjects = env.FACTORY_PROJECTS?.trim() ?? "";
  const projectIds = rawProjects
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0) as ProjectId[];

  if (projectIds.length === 0) {
    throw new Error("FACTORY_PROJECTS must name at least one project ID");
  }
  for (const projectId of projectIds) {
    projectNamespace(projectId);
  }
  const buildId = env.FACTORY_WORKFLOW_BUILD?.trim() || undefined;
  return { temporalAddress, namespaceMode, projectIds, ...(buildId !== undefined ? { buildId } : {}) };
}

export interface StartWorkerShellOptions {
  readonly activities: readonly ImplementedActivity[];
  readonly connection?: CreateWorkersConfig["connection"] | undefined;
  readonly workerFactory?: WorkerFactory | undefined;
}

/** Creates one control worker per configured project on `CONTROL_QUEUE`. */
export async function startWorkerShell(
  config: WorkerShellConfig,
  options: StartWorkerShellOptions,
): Promise<WorkerGroup> {
  return createWorkers({
    connection: options.connection,
    namespaceMode: config.namespaceMode,
    workerFactory: options.workerFactory,
    registrations: config.projectIds.map((projectId) => ({
      role: "control" as const,
      projectId,
      activities: options.activities,
      ...(config.buildId !== undefined ? { buildId: config.buildId } : {}),
    })),
  });
}
