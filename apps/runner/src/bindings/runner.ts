import type { ImplementedActivity, ProjectId } from "@acharapakha/factory-contracts";
import type { ActivityName } from "@acharapakha/factory-contracts/temporal";
import {
  assertNamespaceMode,
  NAMESPACE_MODE_PER_PROJECT,
  projectNamespace,
  type SupportedNamespaceMode,
  type WorkerRegistration,
} from "@acharapakha/factory-platform/temporal";

/** The only variables a runner may be started with: its own settings and what a plain login shell sets. */
const ALLOWED_ENV: ReadonlySet<string> = new Set([
  "FACTORY_HOST_ID",
  "FACTORY_NAMESPACE_MODE",
  "FACTORY_PROJECTS",
  "TEMPORAL_ADDRESS",
  "HOME",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
  "LOGNAME",
  "OLDPWD",
  "PATH",
  "PWD",
  "SHELL",
  "SHLVL",
  "TERM",
  "TMPDIR",
  "TZ",
  "USER",
  "_",
  // macOS sets these on every process it starts.
  "__CF_USER_TEXT_ENCODING",
  "XPC_FLAGS",
  "XPC_SERVICE_NAME",
]);

export interface RunnerShellConfig {
  readonly hostId: string;
  readonly temporalAddress: string;
  readonly namespaceMode: SupportedNamespaceMode;
  readonly projectIds: readonly ProjectId[];
}

const HOST_ID = /^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$/;

/** Parses and validates host-runner config. Refuses any variable that isn't on the allowlist, by name only. */
export function parseRunnerConfig(env: Readonly<Record<string, string | undefined>>): RunnerShellConfig {
  const unexpected = Object.keys(env).filter((name) => !ALLOWED_ENV.has(name));
  if (unexpected.length > 0) {
    throw new Error(`runner must not receive ${unexpected.sort().join(", ")}; start it with a clean environment`);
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
  return { hostId, temporalAddress, namespaceMode, projectIds };
}

/** One unversioned host worker per configured project on `run.<hostId>`, with no workflows. */
export function hostRegistrations(
  config: RunnerShellConfig,
  activities: readonly ImplementedActivity[],
  calls: readonly ActivityName[],
): WorkerRegistration[] {
  return config.projectIds.map((projectId) => ({ role: "host", projectId, hostId: config.hostId, activities, calls }));
}
