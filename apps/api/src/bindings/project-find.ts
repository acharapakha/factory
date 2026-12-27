import { randomUUID } from "node:crypto";
import { open, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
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
import { isOwner, readProjectSetup } from "@acharapakha/factory-platform-db";
import { databaseLogin, openDatabase } from "./database.ts";
import { type Env, ownerLogin, SetupProblem } from "./project-operator.ts";
import {
  isProjectRequestFound,
  type ProjectRequestFound,
  type ProjectRequestProblem,
  readRequest,
  requestKey,
  requestPaths,
} from "./project-requests.ts";
import { linearAgentSettings } from "./project-source.ts";

type Lookup = ({ ok: true } & ProjectRequestFound) | ({ ok: false } & Pick<ProjectRequestProblem, "code" | "matches">);

export interface Discovery {
  repository: typeof findGitHubRepository;
  team: (query: string) => ReturnType<typeof findLinearTeam>;
}

async function team(query: string, env: Env) {
  try {
    const agent = linearAgentSettings(env);
    if (agent) return await findLinearTeam(query, { agent });
  } catch {
    // The local plugin may be absent or unreadable.
  }
  return { ok: false, code: "linear_login" } as const;
}

// Only the checking step may replace a draft. Never write through a link left at either destination.
async function replace(file: string, text: string) {
  const temp = `${file}.${randomUUID()}`;
  try {
    await writeFile(temp, text, { flag: "wx", mode: 0o600, flush: true });
    await rename(temp, file);
    await using folder = await open(dirname(file));
    await folder.sync();
  } finally {
    await rm(temp, { force: true });
  }
}

export const findUsage = "project find <request> <first file> <project ID> <draft> <found>";

export async function findProject(
  args: readonly string[],
  env: Env,
  readFile: (path: string) => Promise<string>,
  outside: Partial<Discovery>,
) {
  const [file, first, projectId, draft, found] = args;
  if (args.length !== 5 || !file || !first || !projectId || !formats.uuid(projectId) || !draft || !found)
    throw new SetupProblem(`Use ${findUsage}`);
  const owner = await ownerLogin(env);
  const request = readRequest(file);
  if (!request || request.instanceId !== owner.actor.instanceId) throw new SetupProblem("Invalid project request.");
  const answer = async (result: Lookup) => {
    // Checking can run again after a crash. A refusal must not leave the earlier candidate in the queue.
    if (!result.ok && draft === requestPaths(dirname(file), requestKey(request)).draft)
      await rm(draft, { force: true });
    await replace(found, JSON.stringify(result));
    return "Project lookup complete.";
  };
  const invalid = { ok: false, code: "project_files_invalid" } as const;
  const defaults = machineDefaults({ image: "none", dataRoot: "/" }, await loadPacks());
  const text = await readFile(first).catch(() => undefined);
  if (!text) return answer(invalid);
  const parsed = parseProjectFileWithLaunch(text, defaults);
  if (!parsed.ok) return answer(invalid);
  const { project, launch } = parsed.value;
  if (launch.passthrough) return answer({ ok: false, code: "passthrough_on" });

  const github = await (outside.repository ?? findGitHubRepository)(request.repository);
  if (!github.ok) return answer(github);
  const linear = await (outside.team ?? team)(request.linearTeam, env);
  if (!linear.ok) return answer(linear);

  // Read after discovery so additions to the first project's protections during the lookups are included.
  await using closing = new AsyncDisposableStack();
  const { db, close } = await openDatabase(await databaseLogin(env), 1);
  closing.defer(close);
  const scope = await db.resolveScope(owner, project.projectId);
  if (!scope.ok || !isOwner(scope.value)) return answer(invalid);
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
    model: project.model.model,
    workType: project.workType,
    allowedHosts: [],
    skippedPaths: result.skippedPaths,
  };
  if (!isProjectRequestFound(summary)) return answer(invalid);
  await replace(draft, result.text);
  return answer({ ok: true, ...summary });
}
