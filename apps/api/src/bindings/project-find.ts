import { randomUUID } from "node:crypto";
import { constants, open, realpath, rename, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { findGitHubRepository } from "@acharapakha/factory-connectors/github";
import { formats, validateContract, validateId } from "@acharapakha/factory-contracts";
import { whyOwnWorkTypeCannotRun } from "@acharapakha/factory-features/intake/api";
import {
  connections,
  draftProjectFile,
  machineDefaults,
  parseProjectFileWithLaunch,
} from "@acharapakha/factory-features/projects/api";
import { loadOwnWorkTypes } from "@acharapakha/factory-platform/own";
import { loadPacks } from "@acharapakha/factory-platform/packs";
import { isOwner, isProjectActive, readProjectSetup } from "@acharapakha/factory-platform-db";
import type { TrackerFindResult, TrackerTeam } from "@acharapakha/factory-ports/work-source";
import { databaseLogin, openDatabase } from "./database.ts";
import { type Env, ownerLogin, SetupProblem } from "./project-operator.ts";
import {
  isChange,
  isProjectRequestFound,
  isProjectRequestProblem,
  type ProjectRequestFound,
  type ProjectRequestProblem,
  readRequest,
  requestKey,
  requestPaths,
  stateLimit,
} from "./project-requests.ts";
import { loadTrackers, type TrackerEntry } from "./trackers.ts";

type Lookup = ({ ok: true } & ProjectRequestFound) | ({ ok: false } & Pick<ProjectRequestProblem, "code" | "matches">);

// Leave room in the state record for its ID, timestamp, digest and setup problem.
const lookupLimit = stateLimit - 1024;

export interface Discovery {
  repository: typeof findGitHubRepository;
  team: (query: string) => Promise<TrackerFindResult>;
  trackers: readonly TrackerEntry[];
}

const login = { ok: false, code: "linear_login" } as const;
const validTeam = (team: TrackerTeam) => validateContract("urn:factory:projects:ProjectTeamMatch:1", team).ok;

export async function findTrackerTeam(query: string, list: readonly TrackerEntry[]): Promise<TrackerFindResult> {
  const colon = query.indexOf(": ");
  const prefix = colon < 0 ? undefined : query.slice(0, colon).toLowerCase();
  const qualified = list.filter(({ title }) => title.toLowerCase() === prefix);
  const entries = qualified.length ? qualified : list;
  const name = qualified.length ? query.slice(colon + 2) : query;
  const answers = await Promise.all(
    entries.map(async (entry) => {
      try {
        const found = await entry.find?.(name);
        if (found?.ok) {
          const { team, settings } = found;
          if (
            validTeam(team) &&
            validateId(team.id) &&
            settings.connector === entry.id &&
            validateId(settings.connectorInstanceId) &&
            Array.isArray(settings.allowedTeamIds) &&
            settings.allowedTeamIds.length === 1 &&
            settings.allowedTeamIds[0] === team.id
          )
            return { entry, found };
        } else if (found && "matches" in found && found.matches.every(validTeam)) {
          const matches = found.matches.map(({ key, name }) => ({ key, name }));
          return { entry, found: { ...found, matches } };
        }
      } catch {
        // A connector's error can contain its login. Other trackers can still answer.
      }
      return { entry, found: login };
    }),
  );
  const exact = answers.flatMap(({ found }) => (found.ok ? [found] : []));
  const ambiguous = answers.some(({ found }) => !found.ok && found.code === "team_ambiguous");
  if (!ambiguous && exact.length === 1 && exact[0]) return exact[0];
  if (!ambiguous && !exact.length) {
    const matches = answers.flatMap(({ found }) =>
      !found.ok && found.code === "team_not_found" && "matches" in found ? found.matches : [],
    );
    return answers.some(({ found }) => !found.ok && found.code === "team_not_found")
      ? { ok: false, code: "team_not_found", matches }
      : login;
  }

  const choices = answers.flatMap(({ entry, found }) => {
    const teams = found.ok ? [found.team] : found.code === "team_ambiguous" && "matches" in found ? found.matches : [];
    return teams.map(({ key, name }) => ({
      title: entry.title,
      key,
      name: teams.some((other) => other.key !== key && other.name.toLowerCase() === name.toLowerCase()) ? key : name,
    }));
  });
  const reserved = new Set(choices.map(({ key }) => key));
  const used = new Set<string>();
  const matches = choices.map(({ title, key, name }) => {
    const qualified = `${title}: ${name}`;
    const shown = validTeam({ key, name: qualified }) ? qualified : `${title}: ${key}`;
    // The published match list requires distinct keys, even when two trackers use the same one.
    let distinct = key;
    for (let suffix = 2; used.has(distinct) || (distinct !== key && reserved.has(distinct)); suffix++) {
      const ending = `-${suffix}`;
      distinct = key.slice(0, 64 - ending.length) + ending;
    }
    used.add(distinct);
    return { key: distinct, name: shown };
  });
  return { ok: false, code: "team_ambiguous", matches };
}

export function teamProblem(result: Extract<TrackerFindResult, { ok: false }>): Extract<Lookup, { ok: false }> {
  if (!("matches" in result)) return result;
  // The best matches come first. Drop from the end what the state record cannot hold.
  const { code } = result;
  const matches = [...result.matches];
  while (Buffer.byteLength(JSON.stringify({ code, matches })) > lookupLimit) matches.pop();
  if (isProjectRequestProblem({ step: "checking", code, matches })) return { ok: false, code, matches };
  // A missing team stays true without the list. An ambiguous one says nothing without it.
  return code === "team_not_found" ? { ok: false, code } : login;
}

// Only the checking step may replace a draft. Never write through a link left at either destination.
export async function replace(file: string, text: string | null) {
  await using folder = await open(dirname(file), constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
  if (text === null) return rm(file, { force: true });
  const temp = `${file}.${randomUUID()}`;
  try {
    await writeFile(temp, text, { flag: "wx", mode: 0o600, flush: true });
    await rename(temp, file);
    await folder.sync();
  } finally {
    await rm(temp, { force: true });
  }
}

export const findUsage = "project find <request> <first file> <project ID>";

export async function findProject(
  args: readonly string[],
  env: Env,
  readFile: (path: string) => Promise<string>,
  outside: Partial<Discovery>,
) {
  const [file, first, projectId] = args;
  if (args.length !== 3 || !file || !first || !projectId || !formats.uuid(projectId))
    throw new SetupProblem(`Use ${findUsage}`);
  const owner = await ownerLogin(env);
  const request = readRequest(file);
  // Any login that may ask can be named in it: the API checked that. Only the owner can have it carried out.
  if (!request || isChange(request) || request.instanceId !== owner.actor.instanceId)
    throw new SetupProblem("Invalid project request.");
  const { draft, found } = requestPaths(dirname(file), requestKey(request));
  const source = await realpath(first).catch(() => undefined);
  if ([draft, found].some((path) => path === resolve(first) || path === source))
    throw new SetupProblem("Invalid project request.");
  const answer = async (result: Lookup) => {
    // Checking can run again after a crash. A refusal must not leave the earlier candidate in the queue.
    if (!result.ok) await replace(draft, null);
    await replace(found, JSON.stringify(result));
    return "Project lookup complete.";
  };
  const invalid = { ok: false, code: "project_files_invalid" } as const;
  const packs = await loadPacks();
  const { entries } = await loadOwnWorkTypes(env.FACTORY_OWN_ROOT, packs, whyOwnWorkTypeCannotRun, console.error);
  const defaults = machineDefaults(
    { image: "none", dataRoot: "/" },
    { ...packs, workTypes: [...packs.workTypes, ...entries] },
  );
  const text = await readFile(first).catch(() => undefined);
  if (!text) return answer(invalid);
  const parsed = parseProjectFileWithLaunch(text, defaults);
  if (!parsed.ok) return answer(invalid);
  const { project } = parsed.value;

  const repository = await (outside.repository ?? findGitHubRepository)(request.repository);
  if (!repository.ok) return answer(repository);
  const team = outside.team
    ? await outside.team(request.linearTeam)
    : await findTrackerTeam(request.linearTeam, outside.trackers ?? (await loadTrackers(env)));
  if (!team.ok) return answer(teamProblem(team));

  // Read after discovery so additions to the first project's protections during the lookups are included.
  await using closing = new AsyncDisposableStack();
  const { db, close } = await openDatabase(await databaseLogin(env), 1);
  closing.defer(() => close().catch(() => {}));
  const scope = await db.resolveScope(owner, project.projectId);
  if (!scope.ok || !isOwner(scope.value) || !(await isProjectActive(scope.value))) return answer(invalid);
  const stored = await readProjectSetup(scope.value);
  if (!stored?.snapshot) return answer(invalid);

  const { account, repo, baseBranch, settings: codeHost } = repository;
  const {
    team: { key, name },
    settings: tracker,
  } = team;
  const result = draftProjectFile(
    parsed.value,
    defaults,
    { digest: stored.digest, values: stored.snapshot.values },
    {
      projectId,
      ...connections(codeHost, tracker),
    },
  );
  if (!result || Buffer.byteLength(result.text) > 64 * 1024) return answer(invalid);
  const summary: ProjectRequestFound = {
    repository: `${repo.owner}/${repo.name}`,
    account,
    baseBranch,
    team: { key, name },
    profile: project.profileId,
    model: project.model?.model ?? "automatic",
    effort: project.model?.effort ?? "automatic",
    workType: project.workType,
    allowedHosts: [],
    skippedPaths: result.skippedPaths,
    ...(result.questionNotice && { questionNotice: result.questionNotice }),
  };
  if (!isProjectRequestFound(summary) || Buffer.byteLength(JSON.stringify(summary)) > lookupLimit)
    return answer(invalid);
  await replace(draft, result.text);
  return answer({ ok: true, ...summary });
}
