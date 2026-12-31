import { copyFile, lstat, mkdir, mkdtemp, readdir, realpath, rename, rm } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { cloneAtRevision } from "@acharapakha/factory-connectors/workspace-clone";
import { validateCommandId, validateItemId } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { mirrorPath } from "@acharapakha/factory-features/session/activities/host";
import { readItemIntake, readProjectSetup, readTogether, resolveTakenOverWork } from "@acharapakha/factory-platform-db";
import { chatReach } from "./chat-login.ts";
import { chooseCodeHost, loadCodeHosts } from "./code-hosts.ts";
import { commandRequest, open, openForOwner } from "./commands.ts";
import { databaseLogin, openDatabase } from "./database.ts";
import { loginsFor } from "./logins.ts";
import { type Env, ownerLogin, SetupProblem, setting } from "./project-operator.ts";

const revision = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
type RunGit = (args: readonly string[], env: Readonly<Record<string, string>>) => Promise<string | undefined>;
type CopyTarget = (path: string) => Promise<string>;
const targetProblem = () =>
  new SetupProblem(
    "The project's target branch could not be verified. Check its repository and login before retrying.",
  );
const pendingGit = new Set([
  "index.lock",
  "MERGE_HEAD",
  "CHERRY_PICK_HEAD",
  "REVERT_HEAD",
  "SQUASH_MSG",
  "rebase-apply",
  "rebase-merge",
  "sequencer",
]);
const folderProblem = () =>
  new SetupProblem(
    "The Git folder could not be copied on the original base. Resolve any pending Git operation and check its permissions and history before retrying.",
  );

/** Run Git only inside the private clone. Publish its snapshot before the receipt can enqueue work. */
export async function keepReturnedChange(
  root: string,
  itemId: string,
  folder: string,
  baseRevision: string,
  runGit: RunGit,
  copyTarget: CopyTarget,
  commandId: string,
  clone = cloneAtRevision,
) {
  if (!isAbsolute(folder) || !revision.test(baseRevision) || !validateItemId(itemId)) throw folderProblem();
  let temporary: string | undefined;
  try {
    const sourceGit = join(folder, ".git");
    if ((await realpath(folder)) !== folder || !(await lstat(sourceGit)).isDirectory()) throw folderProblem();
    const checkPendingGit = async () => {
      if ((await readdir(sourceGit)).some((name) => pendingGit.has(name)))
        throw new SetupProblem("Finish the pending Git operation in the folder before retrying the return.");
    };
    await checkPendingGit();
    await mkdir(root, { mode: 0o700, recursive: true });
    const storage = await lstat(root);
    if ((await realpath(root)) !== root || storage.uid !== process.getuid?.() || (storage.mode & 0o077) !== 0)
      throw folderProblem();
    temporary = await mkdtemp(join(root, "copy-"));
    const work = join(temporary, "work");
    await mkdir(work, { mode: 0o700 });
    const git = async (args: string[], index?: string) => {
      const out = await runGit(
        [
          "-C",
          work,
          "-c",
          "core.hooksPath=/dev/null",
          "-c",
          "core.fsmonitor=false",
          "-c",
          "submodule.recurse=false",
          ...args,
        ],
        {
          PATH: "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin",
          GIT_CONFIG_NOSYSTEM: "1",
          GIT_CONFIG_GLOBAL: "/dev/null",
          GIT_ATTR_NOSYSTEM: "1",
          GIT_ALLOW_PROTOCOL: "file",
          GIT_NO_REPLACE_OBJECTS: "1",
          ...(index && { GIT_INDEX_FILE: index }),
          GIT_AUTHOR_NAME: "Factory owner",
          GIT_AUTHOR_EMAIL: "factory@example.invalid",
          GIT_AUTHOR_DATE: "2000-01-01T00:00:00Z",
          GIT_COMMITTER_NAME: "Factory owner",
          GIT_COMMITTER_EMAIL: "factory@example.invalid",
          GIT_COMMITTER_DATE: "2000-01-01T00:00:00Z",
        },
      );
      if (out === undefined) throw folderProblem();
      return out;
    };
    const sourceHead = async () => (await git(["ls-remote", "--", folder, "HEAD"])).trim().split("\t")[0];
    const commit = await sourceHead();
    if (
      !commit ||
      !revision.test(commit) ||
      commit.length !== baseRevision.length ||
      !(await clone(work, { path: folder, baseRevision: commit })).ok
    )
      throw folderProblem();
    await git(["merge-base", "--is-ancestor", baseRevision, commit]);
    const targetCopy = join(temporary, "target.git");
    const targetRevision = await copyTarget(targetCopy);
    if (!revision.test(targetRevision) || targetRevision.length !== baseRevision.length) throw targetProblem();
    await git([
      "fetch",
      "--quiet",
      "--no-tags",
      "--no-write-fetch-head",
      "--no-auto-maintenance",
      "--",
      targetCopy,
      targetRevision,
    ]);
    if ((await git(["merge-base", "--all", targetRevision, commit])).trim() !== baseRevision)
      throw new SetupProblem(
        "The folder and target no longer meet at the takeover base. Return a copy of the change on the takeover base or finish it manually.",
      );
    const exclude = join(sourceGit, "info", "exclude");
    const localExclude = await lstat(exclude).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      return undefined;
    });
    if (localExclude) {
      if (!localExclude.isFile() || (await realpath(exclude)) !== exclude) throw folderProblem();
      const info = join(work, ".git", "info");
      await mkdir(info, { recursive: true, mode: 0o700 });
      await copyFile(exclude, join(info, "exclude"));
    }
    const capture = async () => {
      await git(["read-tree", commit]);
      await git([`--work-tree=${folder}`, "add", "-A"]);
      return (await git(["write-tree"])).trim();
    };
    const tree = await capture();

    // Only check paths changed in the index relative to HEAD. Other working edits belong in the snapshot.
    const sourceIndex = join(sourceGit, "index");
    const index = join(temporary, "owner-index");
    const originalIndex = await lstat(sourceIndex, { bigint: true });
    if (!originalIndex.isFile()) throw folderProblem();
    await copyFile(sourceIndex, index);
    const stagedPaths = (against: string) =>
      git(["diff", "--cached", "--no-ext-diff", "--no-textconv", "--no-renames", "--name-only", "-z", against], index);
    const staged = new Set((await stagedPaths(commit)).split("\0").filter(Boolean));
    const unmerged = await git(["ls-files", "--unmerged"], index);
    if (unmerged) throw new SetupProblem("Resolve the Git conflicts in the folder before retrying the return.");
    if ((await stagedPaths(tree)).split("\0").some((path) => staged.has(path)))
      throw new SetupProblem("Reconcile the staged edits missing from the working files before retrying the return.");
    const sameTree = tree === (await capture());
    const sameHead = commit === (await sourceHead());
    await checkPendingGit();
    const currentIndex = await lstat(sourceIndex, { bigint: true });
    if (
      !sameTree ||
      !sameHead ||
      originalIndex.ino !== currentIndex.ino ||
      originalIndex.ctimeNs !== currentIndex.ctimeNs
    )
      throw new SetupProblem(
        "The folder changed while it was being copied. Finish editing before retrying the return.",
      );
    if (tree === (await git(["rev-parse", `${baseRevision}^{tree}`])).trim())
      throw new SetupProblem(
        "The folder has no change on the original base. Select a changed folder or record a manual completion.",
      );
    // Carry the tree and its original base without carrying intermediate commits or messages into the worker.
    const headRevision = (await git(["commit-tree", tree, "-p", baseRevision, "-m", "Owner returned change"])).trim();
    if (!revision.test(headRevision)) throw folderProblem();
    const journalId = `returned-${digest([itemId, commandId, headRevision]).slice(7)}`;
    const target = mirrorPath(root, journalId);
    const clean = join(temporary, "snapshot");
    await mkdir(clean, { mode: 0o700 });
    if (!(await clone(clean, { path: work, baseRevision: headRevision })).ok) throw folderProblem();
    await rename(join(clean, ".git"), target).catch(async (error: NodeJS.ErrnoException) => {
      // A repeated copy of this exact tree may already be available.
      if ((error.code !== "EEXIST" && error.code !== "ENOTEMPTY") || !(await lstat(target)).isDirectory()) throw error;
    });
    return { baseRevision, headRevision, journalId };
  } catch (error) {
    if (error instanceof SetupProblem) throw error;
    throw folderProblem();
  } finally {
    if (temporary) await rm(temporary, { recursive: true, force: true }).catch(() => {});
  }
}

const refusals: Record<string, string> = {
  return_requires_takeover: "This item has no unresolved takeover. Check the item status.",
  return_requires_latest: "A newer attempt already exists for this ticket. Check its status.",
  return_no_place: "The project has no free work place. Repeat the return when a place opens.",
  return_project_unavailable: "The project is unavailable for new work. Open admission and repeat the return.",
  return_missing_start: "The original start cannot continue on this base. Check the factory data and selected commit.",
  return_missing_intake: "The original intake could not be read. Check the factory data.",
  return_sensitive: "The earlier work carries protected information. Finish it manually and record completion.",
  takeover_pending_shipment: "A shipment is unsettled. Start the factory and check the item before returning it.",
  tracker_write_unsettled:
    "A tracker update is unsettled. Start the factory and let it settle before returning the item.",
};

export async function mcpReturnLogin(env: Env) {
  const login = await loginsFor(env)
    .clientAuth(env.FACTORY_TOKEN ?? "")
    .authenticate();
  if (!login.ok || login.value.origin !== "mcp-takeover")
    throw new SetupProblem("Use the MCP takeover login that took over this item.");
  return login.value;
}

export async function returnWork(
  {
    itemId,
    commandId,
    project,
    source,
  }: {
    itemId: string;
    commandId: string;
    project: string;
    source: "done" | { folder: string };
  },
  env: Env,
  runGit: RunGit,
  mcp = false,
) {
  if (!validateItemId(itemId) || !validateCommandId(commandId))
    throw new SetupProblem("Supply a valid item ID and command ID.");
  const login = mcp ? mcpReturnLogin : ownerLogin;
  const caller = await login(env);
  if (mcp ? source === "done" : caller.channel !== "api" && caller.channel !== "cli")
    throw new SetupProblem(mcp ? "Supply the working folder to return." : "Use the owner's terminal login.");
  await using closing = new AsyncDisposableStack();
  const { db, close } = await openDatabase(await databaseLogin(env), 1);
  closing.defer(close);
  const ctx = mcp
    ? await open(chatReach(db, loginsFor(env).owner), caller, project)
    : await openForOwner(db, caller, project);
  if (!ctx) throw new SetupProblem("Cannot open the project. Check the login and project.");
  const stored = await readTogether(ctx, (read) => read.item(itemId));
  if (!stored?.takenOverAt || stored.takeoverResolution || (mcp && stored.takeoverActorId !== caller.actor.actorId))
    throw new SetupProblem(refusals.return_requires_takeover);
  const intake = source === "done" ? undefined : await readItemIntake(ctx, itemId);
  const base = stored.route.findLast((step) => step.round)?.round?.baseRevision ?? intake?.baseRevision;
  let payload: "done" | (Awaited<ReturnType<typeof keepReturnedChange>> & { repository: string }) = "done";
  const root = join(setting(env, "FACTORY_DATA_ROOT"), ctx.projectId, "host", "returned");
  if (source !== "done") {
    if (!base || !intake?.repository) throw new SetupProblem(refusals.return_missing_start);
    const configuration = (await readProjectSetup(ctx))?.setup.configuration;
    const repository = configuration?.repos.find(({ repoId }) => repoId === intake.repository);
    if (!configuration || !repository) throw targetProblem();
    const copyTarget: CopyTarget = async (path) => {
      try {
        const { repo, open } = chooseCodeHost(configuration, repository, await loadCodeHosts(env));
        const host = open();
        const copied = await host
          .mirrorRepository({ repo, branch: repository.baseRef, path })
          .finally(() => host.dispose?.());
        if (copied.ok) return copied.value.revision;
      } catch {
        throw targetProblem();
      }
      throw targetProblem();
    };
    payload = {
      ...(await keepReturnedChange(root, itemId, source.folder, base, runGit, copyTarget, commandId)),
      repository: intake.repository,
    };
  }
  const checkLogin = async () => {
    if ((await login(env)).sessionId !== caller.sessionId)
      throw new SetupProblem("The login changed. Sign in again and repeat the return.");
  };
  const request = commandRequest(
    "ReturnWork",
    itemId,
    { commandId, schemaId: "urn:factory:work:ReturnWork:1", expectedRevision: undefined, payload },
    typeof payload === "string" ? { done: true } : payload,
    "local-operator",
  );
  const receipt = await resolveTakenOverWork(ctx, { ...request, payload }, checkLogin);
  if (receipt.disposition === "declined") {
    if (typeof payload !== "string")
      await rm(mirrorPath(root, payload.journalId), { recursive: true, force: true }).catch(() => {});
    const recovery = receipt.decline?.recovery;
    const message = recovery?.variant === "ref" ? refusals[recovery.recoveryRef] : undefined;
    throw new SetupProblem(
      message ?? "The return could not be recorded. Check the item status and repeat the command.",
    );
  }
  if (receipt.disposition !== "applied")
    throw new SetupProblem("The return could not be confirmed. Check the item status before retrying.");
  return { project: ctx.projectId, itemId: receipt.resultingRef?.id, status: source === "done" ? "closed" : "queued" };
}
