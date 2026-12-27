import { closeSync, constants, fstatSync, openSync, readFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import { formats, type ProjectId, validateProjectId } from "@acharapakha/factory-contracts";
import { StartError } from "./database.ts";
import { parseRunnerProjects } from "./runner.ts";

export type ProjectReady = (projectId: ProjectId) => boolean;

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
  const projects = list ? parseRunnerProjects(list) : legacy && passthrough && list === undefined ? [passthrough] : [];
  if (passthrough && (projects.length !== 1 || projects[0] !== passthrough))
    throw new StartError("FACTORY_PASSTHROUGH needs exactly its own project in FACTORY_PROJECTS");
  return (projectId) => {
    if (!projects.includes(projectId)) return false;
    if (legacy) return projects.length === 1;
    if (!file || !isAbsolute(file) || !boot || !formats.uuid(boot)) return false;
    try {
      return published(file, boot, projectId);
    } catch {
      return false;
    }
  };
}
