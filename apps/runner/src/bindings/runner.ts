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

/**
 * Environment variables that a host runner must never receive: database credentials, NATS
 * broker access, service secret roots, or general/admin Temporal logins.
 */
export const FORBIDDEN_RUNNER_ENV = [
  "PGHOST",
  "PGPORT",
  "PGDATABASE",
  "PGUSER",
  "PGPASSWORD",
  "DATABASE_URL",
  "NATS_SERVERS",
  "NATS_URL",
  "NATS_CREDENTIALS",
  "NATS_CREDS",
  "NATS_PROVISIONING",
  "TEMPORAL_API_KEY",
  "TEMPORAL_ADMIN_CREDENTIALS",
  "FACTORY_SECRETS_ROOT",
] as const;

export interface RunnerShellConfig {
  readonly hostId: string;
  readonly temporalAddress: string;
  readonly namespaceMode: SupportedNamespaceMode;
  readonly projectIds: readonly ProjectId[];
  readonly buildId?: string;
}

const HOST_ID = /^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$/;

/** Parses and validates host-runner config. Fails closed on forbidden credentials or `shared` mode. */
export function parseRunnerConfig(env: Readonly<Record<string, string | undefined>>): RunnerShellConfig {
  for (const key of FORBIDDEN_RUNNER_ENV) {
    const value = env[key];
    if (value !== undefined && value.trim() !== "") {
      throw new Error(`runner must not receive ${key}`);
    }
  }

  const namespaceMode = assertNamespaceMode(env.FACTORY_NAMESPACE_MODE?.trim() || NAMESPACE_MODE_PER_PROJECT);
  const hostId = env.FACTORY_HOST_ID?.trim() ?? "";
  if (!HOST_ID.test(hostId) || hostId.includes("..")) {
    throw new Error("FACTORY_HOST_ID must be a valid host identifier");
  }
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
  return { hostId, temporalAddress, namespaceMode, projectIds, ...(buildId !== undefined ? { buildId } : {}) };
}

export interface StartRunnerShellOptions {
  readonly activities: readonly ImplementedActivity[];
  readonly connection?: CreateWorkersConfig["connection"] | undefined;
  readonly workerFactory?: WorkerFactory | undefined;
}

/** Creates one host-activity worker per configured project on `run.<hostId>` with no workflows. */
export async function startRunnerShell(
  config: RunnerShellConfig,
  options: StartRunnerShellOptions,
): Promise<WorkerGroup> {
  return createWorkers({
    connection: options.connection,
    namespaceMode: config.namespaceMode,
    workerFactory: options.workerFactory,
    registrations: config.projectIds.map((projectId) => ({
      role: "host" as const,
      projectId,
      hostId: config.hostId,
      activities: options.activities,
      ...(config.buildId !== undefined ? { buildId: config.buildId } : {}),
    })),
  });
}
