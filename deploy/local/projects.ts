import { closeSync, constants, fstatSync, lstatSync, openSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  type CodeHostList,
  chooseCodeHost,
  codeHostNamed,
  codeHosts,
  noCodeHost,
} from "../../apps/api/src/bindings/code-hosts.ts";
import { isNamedProjectFile, legacyProjectMode } from "../../apps/api/src/bindings/project-requests.ts";
import { validateProjectName } from "../../packages/contracts/src/index.ts";
import { claimsOf, parseProjectFileWithLaunch } from "../../packages/features/projects/src/api/index.ts";
import { mapping, readProjectYaml } from "../../packages/features/projects/src/project-yaml.ts";
import { internetOf, isAllowedHost } from "../../packages/features/projects/src/switches.ts";

const MAX_FILE = 64 * 1024;

function privateFolder(path: string, optional = false): boolean {
  const info = lstatSync(path, { throwIfNoEntry: false });
  if (!info && optional) return false;
  if (
    !info?.isDirectory() ||
    info.uid !== process.getuid?.() ||
    (info.mode & 0o7777) !== 0o700 ||
    realpathSync(path) !== path
  )
    throw new Error(`${path} must be a real folder of yours with mode 0700.`);
  return true;
}

function readProjectFile(file: string, legacy: boolean, notices?: string[]): string {
  const problem = `${file} must be a real file of yours with mode 0600.`;
  // Open the file itself, then check the descriptor before reading. A pipe must not hold up the check.
  let fd: number;
  try {
    fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch {
    throw new Error(problem);
  }
  try {
    const info = fstatSync(fd);
    const mode = info.mode & 0o7777;
    if (!info.isFile() || info.uid !== process.getuid?.()) throw new Error(problem);
    if (mode !== 0o600) {
      if (!legacy || !legacyProjectMode(mode)) throw new Error(problem);
      notices?.push(`Warning: Others may read ${file}. Run: chmod 600 '${file}'`);
    }
    if (info.size > MAX_FILE) throw new Error(`${file} is larger than 64 KiB.`);
    const text = readFileSync(fd);
    if (text.length > MAX_FILE) throw new Error(`${file} is larger than 64 KiB.`);
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(text);
    } catch {
      throw new Error(`${file} must contain UTF-8 text.`);
    }
  } finally {
    closeSync(fd);
  }
}

function withoutNetwork(text: string) {
  const yaml = readProjectYaml(text);
  if (!yaml.ok) return;
  const input: unknown = yaml.value.doc.toJSON();
  if (!mapping(input)) return;
  const { internet, allowedHosts, ...settings } = input;
  if (!internetOf(input)) return;
  if (
    internet !== "open" &&
    allowedHosts !== undefined &&
    (!Array.isArray(allowedHosts) || !allowedHosts.every(isAllowedHost))
  )
    return;
  return { network: { internet, allowedHosts }, settings };
}

type ConflictField = "name" | "repository" | "team" | "projectId" | "profileId";

export class ProjectConflict extends Error {
  readonly field: ConflictField;
  readonly file: string;
  readonly earlier: string;

  constructor(field: ConflictField, file: string, earlier: string) {
    const descriptions = {
      name: "same project name",
      repository: "configuration.repos names the same repository",
      team: "allowedTeamIds overlap in one tracker",
      projectId: "projectId",
      profileId: "profileId has different provider, model, effort or modelClass",
    };
    super(`${file} conflicts with ${earlier}: ${descriptions[field]}.`);
    this.field = field;
    this.file = file;
    this.earlier = earlier;
  }
}

export function projectFileProblem(error: unknown, destination: string) {
  if (error instanceof ProjectConflict) {
    if (error.field === "name") return "name_in_use";
    if (error.file !== destination && error.earlier !== destination) return "project_files_invalid";
    if (error.field === "repository") return "repository_in_use";
    if (error.field === "team") return "team_in_use";
  }
  return "project_files_invalid";
}

/** A file that isn't at its place yet: of a new project, or the next version of a file that is there. */
export type Draft = { readonly file: string } & (
  | { readonly name: string }
  | { readonly replaces: string; readonly archived?: readonly string[] }
);

/** Read the legacy project first, then the named project files in filename order. */
export function readProjects(
  home: string,
  defaults: Parameters<typeof parseProjectFileWithLaunch>[1] & {
    readonly refusedWorkTypes?: ReadonlyMap<string, string>;
    readonly codeHosts?: CodeHostList;
  },
  legacyAllowedHosts = "",
  draft?: Draft,
) {
  privateFolder(home);
  const legacy = join(home, "project.yaml");
  const folder = join(home, "projects");
  const files = lstatSync(legacy, { throwIfNoEntry: false }) ? [{ file: legacy, label: "factory" }] : [];
  if (privateFolder(folder, true)) {
    for (const name of readdirSync(folder).sort()) {
      if (isNamedProjectFile(name)) files.push({ file: join(folder, name), label: name.slice(0, -5) });
    }
  }

  // Check every file, including those skipped at startup. The draft already counts against legacy permissions.
  const name = draft && "name" in draft ? draft.name : undefined;
  if (name !== undefined && !validateProjectName(name)) throw new Error("Invalid project name.");
  const destination = draft && ("replaces" in draft ? draft.replaces : join(folder, `${draft.name}.yaml`));
  if (draft && destination && name !== undefined) {
    const prior = files.find(({ label }) => label.toLowerCase() === name);
    if (prior) throw new ProjectConflict("name", draft.file, prior.file);
    if (lstatSync(destination, { throwIfNoEntry: false })) throw new ProjectConflict("name", draft.file, destination);
    const next = files.findIndex(({ file }) => file !== legacy && file > destination);
    files.splice(next < 0 ? files.length : next, 0, { file: destination, label: name });
  }

  const ids = new Map<string, string>();
  const notices: string[] = [];
  const projects = files.flatMap(({ file, label }) => {
    const single = file === legacy && files.length === 1;
    const source = draft && file === destination ? draft.file : file;
    const text = readProjectFile(source, single, notices);
    const parsed = parseProjectFileWithLaunch(text, defaults, defaults.refusedWorkTypes);
    if (!parsed.ok) {
      const { error } = parsed;
      if (error.code === "refused_work_type" && "message" in error && typeof error.message === "string") {
        if (file === destination) throw new Error(error.message);
        notices.push(`Project ${JSON.stringify(label)} can't start. ${error.message}`);
        return [];
      }
      throw new Error(`${file}, line ${error.line}: ${"message" in error ? error.message : error.code}`);
    }
    const { project, launch } = parsed.value;
    const previous = ids.get(project.projectId);
    if (previous) throw new ProjectConflict("projectId", file, previous);
    ids.set(project.projectId, file);
    const hosts = defaults.codeHosts ?? codeHosts;
    for (const { port, connector } of project.configuration.connectors)
      if (port === "code-host" && !codeHostNamed(hosts, connector))
        throw new Error(`${file}: ${noCodeHost(connector, hosts)}`);
    const { repositories = [], teams } = claimsOf(project, (configuration, repository) => {
      try {
        return chooseCodeHost(configuration, repository, hosts).repositoryName;
      } catch (error) {
        throw new Error(`${file}: ${error instanceof Error ? error.message : String(error)}`);
      }
    });
    if (!teams)
      throw new Error(`${file}: configuration.connectors has a work-source with an invalid connectorInstanceId.`);

    const legacyList = file === legacy ? legacyAllowedHosts.split(",").flatMap((host) => host.trim() || []) : [];
    const legacyHosts = legacyList.length && legacyList.every(isAllowedHost) ? [...new Set(legacyList)] : undefined;
    let allowedHosts = [...new Set(launch.allowedHosts ?? [])];
    if (launch.ignoredAllowedHosts)
      notices.push(`Project ${JSON.stringify(label)} ignores allowedHosts with internet: open.`);
    if (launch.internet !== "open" && file === legacy && launch.allowedHosts === undefined) {
      if (!legacyList.every(isAllowedHost))
        throw new Error(`${file}: FACTORY_ALLOWED_HOSTS contains an invalid hostname.`);
      allowedHosts = legacyHosts ?? [];
      if (!single && allowedHosts.length)
        notices.push(`${file} inherits its allowed hosts from FACTORY_ALLOWED_HOSTS.`);
    }
    // Setup opens this file again. Never serve a different set of switches than the one we checked.
    const checkFile = (allowNetworkEdit = false) => {
      const current = readProjectFile(source, single);
      if (text === current) return;
      if (allowNetworkEdit) {
        const updated = withoutNetwork(current);
        const earlier = withoutNetwork(text);
        if (
          updated &&
          earlier &&
          !isDeepStrictEqual(earlier.network, updated.network) &&
          isDeepStrictEqual(earlier.settings, updated.settings)
        )
          return;
      }
      throw new Error(`${file} changed during startup. Start again.`);
    };
    return {
      file,
      label,
      project,
      claims: { repositories, teams },
      ...launch,
      ...(legacyHosts && { legacyHosts }),
      allowedHosts,
      checkFile,
    };
  });
  if (draft) {
    const archived = "replaces" in draft && draft.archived;
    checkConflicts(archived ? projects.filter(({ project }) => !archived.includes(project.projectId)) : projects);
  }
  return { projects, notices };
}

/** Only projects that will run together can conflict. An automatic review draft skips archived projects. */
export function checkConflicts(
  projects: readonly (Pick<ReturnType<typeof readProjects>["projects"][number], "file" | "project"> & {
    readonly claims: { readonly repositories: readonly string[]; readonly teams: readonly string[] };
  })[],
) {
  const repositories = new Map<string, string>();
  const teams = new Map<string, string>();
  const profiles = new Map<string, { file: string; definition: string }>();
  for (const { file, project, claims } of projects) {
    const unique = (seen: Map<string, string>, key: string, field: ConflictField) => {
      const earlier = seen.get(key);
      if (earlier && earlier !== file) throw new ProjectConflict(field, file, earlier);
      seen.set(key, file);
    };
    for (const name of claims.repositories) unique(repositories, name, "repository");
    for (const team of claims.teams) unique(teams, team, "team");
    for (const [id, { provider, model, effort, modelClass }] of Object.entries(project.profiles)) {
      const definition = JSON.stringify([provider, model, effort, modelClass]);
      const earlier = profiles.get(id);
      if (earlier && earlier.definition !== definition) throw new ProjectConflict("profileId", file, earlier.file);
      profiles.set(id, { file, definition });
    }
  }
}
