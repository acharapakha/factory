import { fileURLToPath } from "node:url";
import type { ImplementedActivity, ProjectId } from "@acharapakha/factory-contracts";
import type { ActivityName } from "@acharapakha/factory-contracts/temporal";
import {
  assertNamespaceMode,
  bundleWorkflows,
  NAMESPACE_MODE_PER_PROJECT,
  projectNamespace,
  type SupportedNamespaceMode,
  type WorkerRegistration,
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

/**
 * Bundles the feature workflows and registers one control worker per configured project. A build ID
 * pins its workflows to this build; new items start on it once it is the deployment's current version.
 */
export async function controlRegistrations(
  config: WorkerShellConfig,
  activities: readonly ImplementedActivity[],
  calls: readonly ActivityName[],
): Promise<WorkerRegistration[]> {
  const workflowBundle = await bundleWorkflows(fileURLToPath(new URL("./workflows.ts", import.meta.url)));
  return config.projectIds.map((projectId) => ({
    role: "control",
    projectId,
    workflowBundle,
    activities,
    calls,
    ...(config.buildId !== undefined ? { buildId: config.buildId } : {}),
  }));
}
