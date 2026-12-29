import { randomUUID } from "node:crypto";
import { constants, open, realpath, rename, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { findGitHubRepository } from "@acharapakha/factory-connectors/github";
import { findLinearTeam } from "@acharapakha/factory-connectors/linear-agent";
import { formats } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import {
  draftProjectFile,
  machineDefaults,
  parseProjectFileWithLaunch,
} from "@acharapakha/factory-features/projects/api";
import { loadPacks } from "@acharapakha/factory-platform/packs";
import { isOwner, isProjectActive, readProjectSetup } from "@acharapakha/factory-platform-db";
import { databaseLogin, openDatabase } from "./database.ts";
import { linearAgentSettings } from "./linear-tracker.ts";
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

type Lookup = ({ ok: true } & ProjectRequestFound) | ({ ok: false } & Pick<ProjectRequestProblem, "code" | "matches">);

// Leave room in the state record for its ID, timestamp, digest and setup problem.
const lookupLimit = stateLimit - 1024;

export interface Discovery {
  repository: typeof findGitHubRepository;
  team: (query: string) => ReturnType<typeof findLinearTeam>;
}

export async function team(query: string, env: Env) {
  try {
    const agent = linearAgentSettings(env);
    if (agent) return await findLinearTeam(query, { agent });
  } catch {
    // The local plugin may be absent or unreadable.
  }
  return { ok: false, code: "linear_login" } as const;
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
  const defaults = machineDefaults({ image: "none", dataRoot: "/" }, await loadPacks());
  const text = await readFile(first).catch(() => undefined);
  if (!text) return answer(invalid);
  const parsed = parseProjectFileWithLaunch(text, defaults);
  if (!parsed.ok) return answer(invalid);
  const { project } = parsed.value;

  const github = await (outside.repository ?? findGitHubRepository)(request.repository);
  if (!github.ok) return answer(github);
  const linear = await (outside.team ?? team)(request.linearTeam, env);
  if (!linear.ok) {
    if (!("matches" in linear)) return answer(linear);
    // The best matches come first. Drop from the end what the state record cannot hold.
    const matches = [...linear.matches];
    while (Buffer.byteLength(JSON.stringify({ ...linear, matches })) > lookupLimit) matches.pop();
    const { ok, code } = linear;
    if (isProjectRequestProblem({ step: "checking", code, matches })) return answer({ ok, code, matches });
    // A missing team stays true without the list. An ambiguous one says nothing without it.
    return answer({ ok, code: isProjectRequestProblem({ step: "checking", code }) ? code : "linear_login" });
  }

  // Read after discovery so additions to the first project's protections during the lookups are included.
  await using closing = new AsyncDisposableStack();
  const { db, close } = await openDatabase(await databaseLogin(env), 1);
  closing.defer(() => close().catch(() => {}));
  const scope = await db.resolveScope(owner, project.projectId);
  if (!scope.ok || !isOwner(scope.value) || !(await isProjectActive(scope.value))) return answer(invalid);
  const stored = await readProjectSetup(scope.value);
  if (!stored?.snapshot) return answer(invalid);

  const { hostname, account, repo, baseBranch } = github;
  const {
    organization,
    team: { id, key, name },
  } = linear;
  const codeHostInstanceId = `github:gh:${hostname}:${account}`;
  const tracker = `linear:agent:${organization.id}:${organization.slug}`;
  const connector = (connectorInstanceId: string) => ({
    connectorInstanceId,
    slot: "main",
    requiredCapabilities: [],
    enrollmentGeneration: 1,
    configDigest: digest({ connectorInstanceId }),
  });
  const result = draftProjectFile(
    parsed.value,
    defaults,
    { digest: stored.digest, values: stored.snapshot.values },
    {
      projectId,
      allowedTeamIds: [id],
      configuration: {
        configId: "main",
        repos: [
          { repoId: "main", codeHostInstanceId, externalRepoId: `${repo.owner}:${repo.name}`, baseRef: baseBranch },
        ],
        connectors: [
          { port: "code-host", connector: "connector-github", ...connector(codeHostInstanceId) },
          { port: "work-source", connector: "connector-linear", ...connector(tracker) },
        ],
        profileImports: [],
      },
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
