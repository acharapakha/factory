import { closeSync, constants, fstatSync, lstatSync, openSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { githubRepository, parseProjectFileWithLaunch } from "../../packages/features/projects/src/api/index.ts";
import { isAllowedHost } from "../../packages/features/projects/src/switches.ts";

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
      if (!legacy || (mode & ~0o044) !== 0o600) throw new Error(problem);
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

/** Read the legacy project first, then the named project files in filename order. */
export function readProjects(
  home: string,
  defaults: Parameters<typeof parseProjectFileWithLaunch>[1],
  legacyAllowedHosts = "",
) {
  privateFolder(home);
  const legacy = join(home, "project.yaml");
  const folder = join(home, "projects");
  const files = lstatSync(legacy, { throwIfNoEntry: false }) ? [{ file: legacy, label: "factory" }] : [];
  if (privateFolder(folder, true)) {
    for (const name of readdirSync(folder).sort()) {
      if (!name.startsWith(".") && name.endsWith(".yaml"))
        files.push({ file: join(folder, name), label: name.slice(0, -5) });
    }
  }

  const ids = new Map<string, string>();
  const notices: string[] = [];
  const projects = files.map(({ file, label }) => {
    const single = file === legacy && files.length === 1;
    const text = readProjectFile(file, single, notices);
    const parsed = parseProjectFileWithLaunch(text, defaults);
    if (!parsed.ok) throw new Error(`${file}, line ${parsed.error.line}: ${parsed.error.code}`);
    const { project, launch } = parsed.value;
    const previous = ids.get(project.projectId);
    if (previous) throw new Error(`${file} conflicts with ${previous}: projectId.`);
    ids.set(project.projectId, file);

    let allowedHosts = launch.allowedHosts ?? [];
    if (file === legacy && launch.allowedHosts === undefined) {
      allowedHosts = legacyAllowedHosts.split(",").flatMap((host) => host.trim() || []);
      if (!allowedHosts.every(isAllowedHost))
        throw new Error(`${file}: FACTORY_ALLOWED_HOSTS contains an invalid hostname.`);
      if (!single && allowedHosts.length)
        notices.push(`${file} inherits its allowed hosts from FACTORY_ALLOWED_HOSTS.`);
    }
    // Setup opens this file again. Never serve a different set of switches than the one we checked.
    const checkFile = () => {
      if (text !== readProjectFile(file, single)) throw new Error(`${file} changed during startup. Start again.`);
    };
    return { file, label, project, ...launch, allowedHosts, checkFile };
  });
  return { projects, notices };
}

export function checkConflicts(
  projects: readonly Pick<ReturnType<typeof readProjects>["projects"][number], "file" | "project">[],
) {
  const repositories = new Map<string, string>();
  const teams = new Map<string, string>();
  const profiles = new Map<string, { file: string; definition: string }>();
  for (const { file, project } of projects) {
    const conflict = (field: string, earlier: string) => {
      throw new Error(`${file} conflicts with ${earlier}: ${field}.`);
    };
    const unique = (seen: Map<string, string>, key: string, field: string) => {
      const earlier = seen.get(key);
      if (earlier && earlier !== file) conflict(field, earlier);
      seen.set(key, file);
    };
    for (const entry of project.configuration.repos) {
      const remote = githubRepository(entry);
      if (!remote) throw new Error(`${file}: configuration.repos must name GitHub repositories.`);
      const {
        hostname,
        repo: { owner, name },
      } = remote;
      unique(
        repositories,
        `${hostname}/${owner}/${name}`.toLowerCase(),
        "configuration.repos names the same repository",
      );
    }
    // Setup uses the first work-source binding. Its organization ID also survives a change of Linear address.
    const tracker = project.configuration.connectors.find(({ port }) => port === "work-source");
    if (tracker) {
      const organization = /^linear:agent:([A-Za-z0-9_-]{1,64}):[A-Za-z0-9_-]{1,64}$/.exec(
        tracker.connectorInstanceId,
      )?.[1];
      if (!organization) throw new Error(`${file}: configuration.connectors must name a Linear organization.`);
      for (const team of project.allowedTeamIds)
        unique(teams, JSON.stringify([organization, team]), "allowedTeamIds overlap in one Linear organization");
    }
    for (const [id, { provider, model, effort, modelClass }] of Object.entries(project.profiles)) {
      const definition = JSON.stringify([provider, model, effort, modelClass]);
      const earlier = profiles.get(id);
      if (earlier && earlier.definition !== definition)
        conflict("profileId has different provider, model, effort or modelClass", earlier.file);
      profiles.set(id, { file, definition });
    }
  }
}
