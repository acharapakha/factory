import { closeSync, constants, fstatSync, openSync, readFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import { formats, type ProjectId, validateProjectId } from "@acharapakha/factory-contracts";
import { StartError } from "./database.ts";

export type ProjectReady = (projectId: ProjectId) => boolean;
export type ProjectReadiness = ReturnType<typeof projectReadiness>;

export function parseRunnerProjects(raw: string | undefined): readonly ProjectId[] {
  const trimmed = raw?.trim() ?? "";
  if (!trimmed) throw new StartError("FACTORY_PROJECTS must name at least one project");
  const projectIds: ProjectId[] = [];
  const seen = new Set<string>();
  for (const part of trimmed.split(",")) {
    const projectId = part.trim();
    if (!validateProjectId(projectId) || !formats.uuid(projectId))
      throw new StartError("FACTORY_PROJECTS names an invalid projectId");
    if (seen.has(projectId)) throw new StartError("FACTORY_PROJECTS names a project more than once");
    seen.add(projectId);
    projectIds.push(projectId);
  }
  return projectIds;
}

interface Publication {
  readonly served: readonly ProjectId[];
  readonly ready: readonly ProjectId[];
}

const none: Publication = { served: [], ready: [] };

function projectIds(value: unknown): value is ProjectId[] {
  return (
    Array.isArray(value) &&
    value.every((id: unknown) => validateProjectId(id) && formats.uuid(id)) &&
    new Set(value).size === value.length
  );
}

/** Read the supervisor's latest replacement, including while a start holds the project lock. Never reuse a past answer. */
function published(file: string, boot: string): Publication {
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.uid !== process.getuid?.() || (stat.mode & 0o077) !== 0 || stat.size > 65536)
      return none;
    const value: unknown = JSON.parse(readFileSync(fd, "utf8"));
    if (
      typeof value !== "object" ||
      value === null ||
      !("bootId" in value) ||
      value.bootId !== boot ||
      !("served" in value) ||
      !("ready" in value)
    )
      return none;
    const { served, ready } = value;
    if (!projectIds(served) || !projectIds(ready) || !ready.every((id) => served.includes(id))) return none;
    return { served, ready };
  } finally {
    closeSync(fd);
  }
}

export function projectReadiness(env: NodeJS.ProcessEnv, passthrough?: ProjectId) {
  const { FACTORY_PROJECTS: list, FACTORY_READINESS_FILE: file, FACTORY_BOOT_ID: boot } = env;
  const legacy = file === undefined && boot === undefined;
  // A standalone program login may name its one project through the switch alone.
  const projects = list !== undefined ? parseRunnerProjects(list) : passthrough ? [passthrough] : [];
  if (passthrough && (projects.length !== 1 || projects[0] !== passthrough))
    throw new StartError("FACTORY_PASSTHROUGH needs exactly its own project in FACTORY_PROJECTS");
  if (legacy) {
    return {
      configured: projects,
      served: projects.length ? () => projects : undefined,
      ready: (id: ProjectId) => projects.length === 1 && projects[0] === id,
    };
  }
  if (!boot || !formats.uuid(boot) || !file || !isAbsolute(file))
    throw new StartError("Set FACTORY_BOOT_ID to a UUID and FACTORY_READINESS_FILE to an absolute path");
  const current = () => {
    try {
      const result = published(file, boot);
      if (passthrough && (result.served.length !== 1 || result.served[0] !== passthrough)) return none;
      return result;
    } catch {
      return none;
    }
  };
  return {
    configured: projects,
    served: () => current().served,
    ready: (id: ProjectId) => current().ready.includes(id),
  };
}
