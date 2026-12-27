import { closeSync, constants, fstatSync, openSync, readFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import { formats, type ProjectId, validateProjectId } from "@acharapakha/factory-contracts";
import { StartError } from "./database.ts";

export type ProjectReady = (projectId: ProjectId) => boolean;

export function parseRunnerProjects(raw: string | undefined, variable = "FACTORY_PROJECTS"): readonly ProjectId[] {
  const trimmed = raw?.trim() ?? "";
  if (!trimmed) throw new StartError(`${variable} must name at least one project`);
  const projectIds: ProjectId[] = [];
  const seen = new Set<string>();
  for (const part of trimmed.split(",")) {
    const projectId = part.trim();
    if (!validateProjectId(projectId) || !formats.uuid(projectId))
      throw new StartError(`${variable} names an invalid projectId`);
    if (seen.has(projectId)) throw new StartError(`${variable} names a project more than once`);
    seen.add(projectId);
    projectIds.push(projectId);
  }
  return projectIds;
}

/** Read the supervisor's latest replacement, including while a start holds the project lock. Never reuse a past answer. */
function published(file: string, boot: string, projectId: ProjectId): boolean {
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.uid !== process.getuid?.() || (stat.mode & 0o077) !== 0 || stat.size > 65536)
      return false;
    const value: unknown = JSON.parse(readFileSync(fd, "utf8"));
    return (
      typeof value === "object" &&
      value !== null &&
      "bootId" in value &&
      value.bootId === boot &&
      "ready" in value &&
      Array.isArray(value.ready) &&
      value.ready.every((id: unknown) => validateProjectId(id) && formats.uuid(id)) &&
      value.ready.includes(projectId)
    );
  } finally {
    closeSync(fd);
  }
}

export function projectReadiness(env: NodeJS.ProcessEnv, passthrough: ProjectId | undefined): ProjectReady {
  const { FACTORY_PROJECTS: list, FACTORY_READINESS_FILE: file, FACTORY_BOOT_ID: boot } = env;
  const legacy = file === undefined && boot === undefined;
  // A standalone program login used to name its one project through the switch alone.
  const projects = list !== undefined ? parseRunnerProjects(list) : legacy && passthrough ? [passthrough] : [];
  if (passthrough && (projects.length !== 1 || projects[0] !== passthrough))
    throw new StartError("FACTORY_PASSTHROUGH needs exactly its own project in FACTORY_PROJECTS");
  if (legacy) return (projectId) => projects.length === 1 && projects[0] === projectId;
  if (!boot || !formats.uuid(boot) || !file || !isAbsolute(file))
    throw new StartError("Set FACTORY_BOOT_ID to a UUID and FACTORY_READINESS_FILE to an absolute path");
  return (projectId) => {
    if (!projects.includes(projectId)) return false;
    try {
      return published(file, boot, projectId);
    } catch {
      return false;
    }
  };
}
