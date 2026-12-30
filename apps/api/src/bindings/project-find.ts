import { randomUUID } from "node:crypto";
import { constants, open, realpath, rename, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { findGitHubProject, findGitHubRepository } from "@acharapakha/factory-connectors/github";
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
import { loadTrackers, type TrackerEntry, type TrackerLookup, trackerNamed, trackers } from "./trackers.ts";

type Lookup = ({ ok: true } & ProjectRequestFound) | (TeamProblem & Pick<ProjectRequestProblem, "missingHosts">);
export type TeamProblem = { ok: false; step?: "ticket_tracker" } & Pick<ProjectRequestProblem, "code" | "matches">;
type TeamSearch = TrackerLookup & { step?: "ticket_tracker" };

// Leave room in the state record for its ID, timestamp, digest and setup problem.
const lookupLimit = stateLimit - 1024;

export interface Discovery {
  repository: typeof findGitHubProject;
  team: (query: string) => Promise<TrackerFindResult>;
  trackers: readonly TrackerEntry[];
}

const login = { ok: false, code: "linear_login" } as const;
const validTeam = (team: TrackerTeam) => validateContract("urn:factory:projects:ProjectTeamMatch:1", team).ok;

export async function searchTeam(entry: TrackerEntry, name: string): Promise<TrackerLookup> {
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
        return found;
    } else if (found?.code === "tracker_unreadable") return found;
    else if (found && "matches" in found && found.matches.every(validTeam)) {
      return { ...found, matches: found.matches.map(({ key, name }) => ({ key, name })) };
    }
  } catch {
    // A connector's error can contain its login. Other trackers can still answer.
  }
  return login;
}

export async function findTrackerTeam(query: string, list: readonly TrackerEntry[]): Promise<TeamSearch> {
  const colon = query.indexOf(": ");
  const prefix = colon < 0 ? undefined : query.slice(0, colon).toLowerCase();
  const qualified = list.filter(({ title }) => title.toLowerCase() === prefix);
  const entries = qualified.length ? qualified : list.filter(({ qualifiedOnly }) => !qualifiedOnly);
  const name = qualified.length ? query.slice(colon + 2) : query;
  const answers = await Promise.all(entries.map(async (entry) => ({ entry, found: await searchTeam(entry, name) })));
  const exact = answers.flatMap(({ found }) => (found.ok ? [found] : []));
  const ambiguous = answers.some(({ found }) => !found.ok && found.code === "team_ambiguous");
  if (!ambiguous && exact.length === 1 && exact[0]) return exact[0];
  if (!ambiguous && !exact.length) {
    if (answers.some(({ found }) => !found.ok && found.code === "tracker_unreadable"))
      return { ok: false, code: "tracker_unreadable", step: "ticket_tracker" };
    const matches = answers.flatMap(({ found }) =>
      !found.ok && found.code === "team_not_found" && "matches" in found ? found.matches : [],
    );
    return answers.some(({ found }) => !found.ok && found.code === "team_not_found")
      ? { ok: false, code: "team_not_found", matches }
      : login;
  }

  const groups = answers
    .map(({ entry, found }) => ({
      entry,
      teams: found.ok ? [found.team] : found.code === "team_ambiguous" && "matches" in found ? found.matches : [],
    }))
    .filter(({ teams }) => teams.length);
  if (groups.length < 2) return { ok: false, code: "team_ambiguous", matches: groups.flatMap(({ teams }) => teams) };

  const choices = (
    await Promise.all(
      groups.flatMap(({ entry, teams }) =>
        teams.map(async ({ key, name }) => {
          // A different team matching this name or key may be absent from the original search.
          for (const word of new Set([name, key])) {
            const shown = `${entry.title}: ${word}`;
            if (!validTeam({ key, name: shown })) continue;
            const found = await searchTeam(entry, word);
            if (found.ok && found.team.key === key) return { key, name: shown };
          }
        }),
      ),
    )
  ).filter((choice) => choice !== undefined);
  const reserved = new Set(choices.map(({ key }) => key));
  const used = new Set<string>();
  const matches = choices.map(({ key, name }) => {
    // The published match list requires distinct keys, even when two trackers use the same one.
    let distinct = key;
    for (let suffix = 2; used.has(distinct) || (distinct !== key && reserved.has(distinct)); suffix++) {
      const ending = `-${suffix}`;
      distinct = key.slice(0, 64 - ending.length) + ending;
    }
    used.add(distinct);
    return { key: distinct, name };
  });
  return { ok: false, code: "team_ambiguous", step: "ticket_tracker", matches };
}

export function addTeamSummary(
  found: Extract<TrackerFindResult, { ok: true }>,
  list: readonly TrackerEntry[],
  short = false,
) {
  const { key, name } = found.team;
  const { connector } = found.settings;
  const entry = trackerNamed(list, connector);
  if (!entry || (!entry.qualifiedOnly && trackerNamed(trackers({}), connector))) return { key, name };
  const qualified = { key, name: `${entry.title}: ${name}` };
  return !short && validTeam(qualified) ? qualified : { key, name: `${entry.title}: ${key}` };
}

export function teamProblem(result: Extract<TeamSearch, { ok: false }>): TeamProblem {
  if (!("matches" in result)) return result;
  // The best matches come first. Drop from the end what the state record cannot hold.
  const { code, step } = result;
  const matches = [...result.matches];
  while (Buffer.byteLength(JSON.stringify({ code, matches })) > lookupLimit) matches.pop();
  if (isProjectRequestProblem({ step: step ?? "checking", code, matches }))
    return { ok: false, code, ...(step && { step }), matches };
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

  const allowedHosts = request.internet === "open" ? undefined : (request.allowedHosts ?? []);
  const lookup = allowedHosts === undefined ? findGitHubRepository : findGitHubProject;
  const repository = await (outside.repository ?? lookup)(request.repository);
  if (!repository.ok) return answer(repository);
  const packageHosts = "packageHosts" in repository ? repository.packageHosts : [];
  if (allowedHosts) {
    const missingHosts = packageHosts.filter((host) => !allowedHosts.includes(host));
    if (missingHosts.length) return answer({ ok: false, code: "package_hosts_missing", missingHosts });
  }
  const list = outside.team ? [] : (outside.trackers ?? (await loadTrackers(env)));
  const team = outside.team ? await outside.team(request.linearTeam) : await findTrackerTeam(request.linearTeam, list);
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
  const { settings: tracker } = team;
  const result = draftProjectFile(
    parsed.value,
    defaults,
    { digest: stored.digest, values: stored.snapshot.values },
    {
      projectId,
      ...(allowedHosts && { allowedHosts }),
      ...(request.providers && { providers: request.providers }),
      ...connections(codeHost, tracker),
    },
  );
  if (!result || Buffer.byteLength(result.text) > 64 * 1024) return answer(invalid);
  const automatic = request.providers !== undefined;
  const summary: ProjectRequestFound = {
    repository: `${repo.owner}/${repo.name}`,
    account,
    baseBranch,
    team: addTeamSummary(team, list),
    profile: automatic ? "main" : project.profileId,
    model: (automatic ? undefined : project.model?.model) ?? "automatic",
    effort: (automatic ? undefined : project.model?.effort) ?? "automatic",
    workType: project.workType,
    allowedHosts: [],
    ...(allowedHosts && { approvedHosts: allowedHosts }),
    ...(packageHosts.length && { packageHosts }),
    skippedPaths: result.skippedPaths,
    ...(result.questionNotice && { questionNotice: result.questionNotice }),
  };
  if (Buffer.byteLength(JSON.stringify(summary)) > lookupLimit) summary.team = addTeamSummary(team, list, true);
  if (!isProjectRequestFound(summary) || Buffer.byteLength(JSON.stringify(summary)) > lookupLimit)
    return answer(invalid);
  await replace(draft, result.text);
  return answer({ ok: true, ...summary });
}
