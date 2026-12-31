import { isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import {
  type ImplementedActivity,
  type ProjectId,
  validateId,
  validateProjectId,
} from "@acharapakha/factory-contracts";
import type { ActivityName } from "@acharapakha/factory-contracts/temporal";
import { workflowTiming } from "@acharapakha/factory-features/pipeline/activities";
import { criticalPathsIn } from "@acharapakha/factory-features/projects/api";
import type { RunTimingSinks } from "@acharapakha/factory-features/session/workflows";
import {
  assertNamespaceMode,
  bundleWorkflows,
  type InjectedSinks,
  NAMESPACE_MODE_PER_PROJECT,
  projectNamespace,
  type SupportedNamespaceMode,
  type WorkerRegistration,
} from "@acharapakha/factory-platform/temporal";
import type { ProjectContext } from "@acharapakha/factory-platform-db";
import { programsMayApprove, reviewMayApprove } from "./critical.ts";
import type { DatabasePlace } from "./database.ts";

export interface WorkerConfig {
  readonly held?: boolean;
  readonly temporalAddress: string;
  readonly namespaceMode: SupportedNamespaceMode;
  readonly projectId: ProjectId;
  /** Pins the workflows to this build. The project's release names the same one. */
  readonly buildId: string;
  readonly instanceId: string;
  /** Scheduling reserves slots for this machine, and the runner answers under the same name. */
  readonly hostId: string;
  /** The runner's data folder on this machine. The worker reads it and writes only to the file store in it. */
  readonly dataRoot: string;
  readonly image: string;
  /** The program that checks joined changes and failed check logs for secrets. */
  readonly scanner: string;
  readonly accountFile: string;
  /** Paths whose change is critical, whoever approves it. They can only add to the rules. */
  readonly criticalPaths: readonly string[];
  /** Whether an approval by a program with its own login counts. */
  readonly passthrough: boolean;
  readonly reviewApproval: boolean;
  /** Whether the agent that writes a change may split it among helpers. */
  readonly helpers: boolean;
  readonly environment?: boolean;
  /** The user's own folder, whose instructions are added to the rules of a run. */
  readonly ownRoot?: string;
  /** The folder with logins stored for the user's own connectors. */
  readonly ownSecretsRoot?: string;
  /** Where the API answers what only it can find out, such as the current text of a ticket. */
  readonly runnerUrl: string;
  readonly database: DatabasePlace;
}

type Env = Readonly<Record<string, string | undefined>>;

/** Parses and validates the worker's environment. Refuses `shared` mode and anything but one project. */
export function parseWorkerConfig(env: Env): WorkerConfig {
  // The worker arms no fault. Going on would look like a crash test that passed.
  if (env.FACTORY_FAULTS !== undefined) throw new Error("FACTORY_FAULTS is a test switch. Unset it");
  const namespaceMode = assertNamespaceMode(env.FACTORY_NAMESPACE_MODE?.trim() || NAMESPACE_MODE_PER_PROJECT);
  const setting = (name: string) => {
    const value = env[name]?.trim();
    if (!value) throw new Error(`Set ${name}`);
    return value;
  };
  const named = (name: string) => {
    const value = setting(name);
    if (!validateId(value)) throw new Error(`${name} must be a valid identifier`);
    return value;
  };
  const folder = (name: string) => {
    const value = setting(name);
    if (!isAbsolute(value)) throw new Error(`${name} must be an absolute path`);
    return value;
  };
  const projectId = setting("FACTORY_PROJECTS");
  if (projectId.includes(",")) throw new Error("The worker serves exactly one project. Name one in FACTORY_PROJECTS");
  projectNamespace(projectId);
  if (!validateProjectId(projectId)) throw new Error("FACTORY_PROJECTS names an invalid projectId");
  const port = Number(env.PGPORT?.trim() || 5432);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error("PGPORT is not a port");
  return {
    held: env.FACTORY_HAND_BACK_TRIAL === "1",
    temporalAddress: env.TEMPORAL_ADDRESS?.trim() || "127.0.0.1:7233",
    namespaceMode,
    projectId,
    buildId: named("FACTORY_WORKFLOW_BUILD"),
    instanceId: named("FACTORY_INSTANCE_ID"),
    hostId: named("FACTORY_HOST_ID"),
    dataRoot: folder("FACTORY_DATA_ROOT"),
    image: setting("FACTORY_SANDBOX_IMAGE"),
    scanner: folder("FACTORY_SCANNER"),
    accountFile: folder("FACTORY_ACCOUNT_FILE"),
    criticalPaths: criticalPathsIn(env.FACTORY_CRITICAL_PATHS),
    passthrough: programsMayApprove(env, projectId),
    reviewApproval: reviewMayApprove(env, projectId),
    ...(env.FACTORY_ENVIRONMENT === "on" && { environment: true }),
    helpers: env.FACTORY_HELPERS === "on",
    ...(env.FACTORY_OWN_ROOT?.trim() && { ownRoot: folder("FACTORY_OWN_ROOT") }),
    ...(env.FACTORY_OWN_SECRETS_ROOT?.trim() && { ownSecretsRoot: folder("FACTORY_OWN_SECRETS_ROOT") }),
    runnerUrl: setting("FACTORY_RUNNER_URL"),
    database: {
      host: setting("PGHOST"),
      port,
      database: setting("PGDATABASE"),
      secretsRoot: folder("FACTORY_SECRETS_ROOT"),
    },
  };
}

/** Bundles the feature workflows and registers the project's control worker with its deployment build ID. */
export async function controlRegistrations(
  { projectId, buildId }: Pick<WorkerConfig, "projectId" | "buildId">,
  context: ProjectContext,
  activities: readonly ImplementedActivity[],
  calls: readonly ActivityName[],
): Promise<WorkerRegistration[]> {
  const workflowBundle = await bundleWorkflows(fileURLToPath(new URL("./workflows.ts", import.meta.url)));
  const sinks = workflowTiming(context, projectNamespace(projectId)) satisfies InjectedSinks<RunTimingSinks>;
  return [{ role: "control", projectId, workflowBundle, activities, calls, buildId, sinks }];
}
