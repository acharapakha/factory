import { closeSync, constants, fstatSync, openSync, readFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import { formats, type ProjectId, validateProjectId, validateProjectName } from "@acharapakha/factory-contracts";
import { StartError } from "./database.ts";
import { isProjectAdditions, type ProjectAdditions } from "./project-requests.ts";

export type ProjectReady = (projectId: ProjectId) => boolean;
export type ProjectReadiness = ReturnType<typeof projectReadiness>;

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

/** Why the programs of a project ended and what the factory does about it. */
export interface Down {
  readonly notice: string;
  /** What the program said last, which can hold anything. */
  readonly output?: string;
}

export type PublishedNetwork =
  | { readonly internet: "open"; readonly legacyHosts?: readonly string[] }
  | {
      readonly internet: "listed";
      readonly allowedHosts: readonly string[];
      readonly legacyHosts?: readonly string[];
    };

export interface Publication {
  readonly served: readonly ProjectId[];
  readonly ready: readonly ProjectId[];
  /** What the owner calls each project. */
  readonly names: Readonly<Record<string, string>>;
  readonly down: Readonly<Record<string, Down>>;
  readonly network?: Readonly<Record<string, PublishedNetwork>>;
  /** Whether the launcher takes requests for projects. Undefined if it doesn't say so in a way this version knows. */
  readonly additions: ProjectAdditions | undefined;
}

const isHostName = (name: unknown): name is string =>
  typeof name === "string" &&
  name.length <= 253 &&
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(name);

function networkIn(value: object, ready: readonly ProjectId[]): Readonly<Record<string, PublishedNetwork>> {
  if (
    !("network" in value) ||
    typeof value.network !== "object" ||
    value.network === null ||
    Array.isArray(value.network)
  )
    return {};
  return Object.fromEntries(
    Object.entries(value.network).flatMap(([id, entry]: [string, unknown]): [string, PublishedNetwork][] => {
      if (!ready.includes(id as ProjectId) || typeof entry !== "object" || entry === null || Array.isArray(entry))
        return [];
      const rawLegacy = "legacyHosts" in entry ? entry.legacyHosts : undefined;
      const legacyHosts =
        rawLegacy !== undefined && Array.isArray(rawLegacy) && rawLegacy.every(isHostName)
          ? [...new Set(rawLegacy)]
          : undefined;
      const internet = "internet" in entry ? entry.internet : undefined;
      if (internet === "open") {
        if ("allowedHosts" in entry && entry.allowedHosts !== undefined) return [];
        return [[id, { internet, ...(legacyHosts && { legacyHosts }) }]];
      }
      if (internet === "listed") {
        const rawHosts = "allowedHosts" in entry ? entry.allowedHosts : undefined;
        if (!Array.isArray(rawHosts) || !rawHosts.every(isHostName)) return [];
        return [[id, { internet, allowedHosts: [...new Set(rawHosts)], ...(legacyHosts && { legacyHosts }) }]];
      }
      return [];
    }),
  );
}

function namesIn(value: object): Publication["names"] {
  if (!("names" in value) || typeof value.names !== "object" || value.names === null) return {};
  return Object.fromEntries(
    Object.entries(value.names).filter(([id, name]) => validateProjectId(id) && validateProjectName(name)),
  );
}

/** The contract has room for 1000 characters, with what the list adds. */
const MAX_DOWN = 900;

function downIn(value: object): Publication["down"] {
  if (!("down" in value) || typeof value.down !== "object" || value.down === null) return {};
  return Object.fromEntries(
    Object.entries(value.down).flatMap(([id, text]: [string, unknown]) => {
      if (typeof text !== "object" || text === null || !("notice" in text)) return [];
      const { notice } = text;
      const output = "output" in text ? text.output : undefined;
      if (typeof notice !== "string" || !notice || notice.length > MAX_DOWN) return [];
      const fits = typeof output === "string" && output && notice.length + output.length <= MAX_DOWN;
      return [[id, { notice, ...(fits && { output }) }]];
    }),
  );
}

function projectIds(value: unknown): value is ProjectId[] {
  return (
    Array.isArray(value) &&
    value.every((id: unknown) => validateProjectId(id) && formats.uuid(id)) &&
    new Set(value).size === value.length
  );
}

/** Read the supervisor's latest replacement, including while a start holds the project lock. Never reuse a past answer. */
function published(file: string, boot: string): Publication | undefined {
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.uid !== process.getuid?.() || (stat.mode & 0o077) !== 0 || stat.size > 65536)
      return undefined;
    const value: unknown = JSON.parse(readFileSync(fd, "utf8"));
    if (
      typeof value !== "object" ||
      value === null ||
      !("bootId" in value) ||
      value.bootId !== boot ||
      !("served" in value) ||
      !("ready" in value)
    )
      return undefined;
    const { served, ready } = value;
    if (!projectIds(served) || !projectIds(ready) || !ready.every((id) => served.includes(id))) return undefined;
    // Neither field may keep a project from being served, so a bad one only counts as absent.
    const additions = "additions" in value && isProjectAdditions(value.additions) ? value.additions : undefined;
    const network = networkIn(value, ready);
    return {
      served,
      ready,
      names: namesIn(value),
      down: downIn(value),
      ...(Object.keys(network).length && { network }),
      additions,
    };
  } finally {
    closeSync(fd);
  }
}

export function projectReadiness(env: NodeJS.ProcessEnv, passthrough?: ProjectId) {
  const { FACTORY_PROJECTS: list, FACTORY_READINESS_FILE: file, FACTORY_BOOT_ID: boot } = env;
  const legacy = file === undefined && boot === undefined;
  // A standalone program login may name its one project through the switch alone.
  const projects = list !== undefined ? parseRunnerProjects(list) : passthrough ? [passthrough] : [];
  if (passthrough && !projects.includes(passthrough))
    throw new StartError("FACTORY_PASSTHROUGH needs its own project in FACTORY_PROJECTS");
  if (legacy) {
    return {
      configured: projects,
      served: projects.length ? () => projects : undefined,
      ready: (id: ProjectId) => projects.length === 1 && projects[0] === id,
      publication: (): Publication | undefined => ({
        served: projects,
        ready: projects.length === 1 ? projects : [],
        names: {},
        down: {},
        additions: undefined,
      }),
      // Nobody supervises a service that was started by hand.
      launcherGone: () => true,
    };
  }
  if (!boot || !formats.uuid(boot) || !file || !isAbsolute(file))
    throw new StartError("Set FACTORY_BOOT_ID to a UUID and FACTORY_READINESS_FILE to an absolute path");
  // A process whose parent has died gets another one.
  const launcher = process.ppid;
  const publication = (): Publication | undefined => {
    try {
      return published(file, boot);
    } catch {
      return undefined;
    }
  };
  return {
    configured: projects,
    served: () => publication()?.served ?? [],
    ready: (id: ProjectId) => publication()?.ready.includes(id) ?? false,
    publication,
    launcherGone: () => launcher === 1 || process.ppid !== launcher,
  };
}
