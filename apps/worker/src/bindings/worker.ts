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
  /** Paths whose change always waits for the owner. They can only add to the rules. */
  readonly criticalPaths: readonly string[];
  /** Whether an approval by a program with its own login counts. */
  readonly passthrough: boolean;
  readonly reviewApproval: boolean;
  /** Whether the agent that writes a change may split it among helpers. */
  readonly helpers: boolean;
  readonly database: DatabasePlace;
}

type Env = Readonly<Record<string, string | undefined>>;

function pathList(text = "[]"): string[] {
  try {
    const paths: unknown = JSON.parse(text);
    if (Array.isArray(paths) && paths.every((path) => typeof path === "string" && path !== "")) return paths;
  } catch {
    // Refused below, like every other wrong value.
  }
  throw new Error("FACTORY_CRITICAL_PATHS must be a JSON list of paths");
}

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
    criticalPaths: pathList(env.FACTORY_CRITICAL_PATHS),
    passthrough: programsMayApprove(env, projectId),
    reviewApproval: reviewMayApprove(env, projectId),
    helpers: env.FACTORY_HELPERS === "on",
    database: {
      host: setting("PGHOST"),
      port,
      database: setting("PGDATABASE"),
      secretsRoot: folder("FACTORY_SECRETS_ROOT"),
    },
  };
}

/** Bundles the feature workflows and registers the project's control worker, pinned to its build. */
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
