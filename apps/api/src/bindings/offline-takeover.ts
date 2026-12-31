import { constants } from "node:fs";
import { access, cp, lstat, mkdir, mkdtemp, readdir, realpath, rm } from "node:fs/promises";
import { basename, join } from "node:path";
import { cloneAtRevision } from "@acharapakha/factory-connectors/workspace-clone";
import {
  formats,
  validateCommandId,
  validateItemId,
  validateProjectId,
  type WorkRuns,
} from "@acharapakha/factory-contracts";
import {
  mirrorPath,
  parkedFolders,
  savedChanges,
  savedConversationId,
} from "@acharapakha/factory-features/session/activities/host";
import { buildRoute, connectProject, type WorkflowRoute } from "@acharapakha/factory-platform/temporal";
import { confirmLost, type ProjectContext, readTogether, takeOverWork } from "@acharapakha/factory-platform-db";
import { commandRequest, openForOwner } from "./commands.ts";
import { databaseLogin, openDatabase } from "./database.ts";
import { type Env, ownerLogin, SetupProblem, setting } from "./project-operator.ts";

interface KeptFolder {
  path: string;
  transcripts?: string;
  conversation?: { program: "claude" | "codex"; id: string };
}

async function folder(path: string) {
  const info = await lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (!info) return false;
  if (!info.isDirectory() || (await realpath(path)) !== path) throw new Error("Unsafe folder");
  await access(path, constants.R_OK | constants.X_OK);
  return true;
}

/** Copy beyond the runner's cleanup roots, leaving its original workspace available if the command fails. */
export async function keepOfflineWork(
  home: string,
  data: string,
  projectId: string,
  itemId: string,
  runs: readonly WorkRuns["runs"][number][],
  { alreadyEnded = false, checkout = cloneAtRevision } = {},
) {
  const root = join(data, "projects", projectId, "runs");
  const host = join(data, projectId, "host");
  const parent = join(home, "takeovers");
  let copy: string | undefined;
  try {
    if (/[\p{Cc}\p{Cf}]/u.test(home))
      throw new SetupProblem("Use a factory home whose path has no control characters.");
    const hasRuns = await folder(root);
    const kept = hasRuns ? await parkedFolders(root) : undefined;
    if (!(await folder(host))) throw new SetupProblem("The host records are missing. Check the factory data disk.");
    const workers = new Set(runs.filter(({ part }) => part === "worked").map(({ runId }) => runId));
    const changes = await savedChanges(host, projectId, workers).catch(() => {
      throw new SetupProblem(
        "A saved turn journal is missing or unreadable. Check the host journals and Git mirrors on the factory data disk.",
      );
    });
    const sources: { path: string; name: string; conversation?: KeptFolder["conversation"]; revision?: string }[] = [];
    for (const { runId, program, part } of runs) {
      if (part !== "worked") continue;
      const active = join(root, runId, "workspace");
      const paths = [...((await folder(active)) ? [active] : []), ...(kept?.get(runId) ?? [])];
      for (const path of paths) {
        if (!(await folder(path)) || !(await folder(join(path, ".git"))))
          throw new SetupProblem("A saved Git workspace is missing. Check the factory data disk.");
        const id =
          program === "claude" || program === "codex"
            ? await savedConversationId(host, runId, path, { strict: true })
            : undefined;
        const conversation: KeptFolder["conversation"] =
          id && formats.uuid(id) && (program === "claude" || program === "codex") ? { program, id } : undefined;
        sources.push({ path, name: path === active ? runId : basename(path), conversation });
      }
    }
    const unavailableChanges: { runId: string; revision: string }[] = [];
    for (const { runId, journalId, revision } of changes) {
      const path = mirrorPath(host, journalId);
      const mirrorProblem = () =>
        new SetupProblem(
          `The saved Git mirror for run ${runId} is missing or unreadable. Check the factory data disk.`,
        );
      const exists = await folder(path).catch(() => {
        throw mirrorProblem();
      });
      if (!exists) {
        if (!alreadyEnded) throw mirrorProblem();
        // Runner cleanup can remove an ended item's mirror while its parked workspace still exists.
        unavailableChanges.push({ runId, revision });
        continue;
      }
      sources.push({ path, name: runId, revision });
    }
    if (!sources.length)
      throw new SetupProblem(
        hasRuns
          ? "This item has no saved Git workspace. Check the factory data disk."
          : "The run folders are missing. Check the factory data disk.",
      );
    await mkdir(parent, { mode: 0o700 }).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "EEXIST") throw error;
    });
    const target = await lstat(parent);
    if (!(await folder(parent)) || target.uid !== process.getuid?.() || (target.mode & 0o077) !== 0)
      throw new SetupProblem("Make the takeovers directory private and try again.");
    copy = await mkdtemp(join(parent, `${itemId}-`));
    const result: KeptFolder[] = [];
    for (const [index, source] of sources.entries()) {
      const path = join(copy, `${index + 1}-${source.name}`);
      if (source.revision) {
        await mkdir(path, { mode: 0o700 });
        if (!(await checkout(path, { path: source.path, baseRevision: source.revision })).ok)
          throw new SetupProblem(
            `The saved Git mirror for run ${source.name} could not be restored. Check Git and the factory data disk.`,
          );
      } else {
        await cp(source.path, path, { recursive: true, verbatimSymlinks: true, preserveTimestamps: true });
      }
      result.push({ path, ...(source.conversation && { conversation: source.conversation }) });
    }
    const output = join(host, "outputs");
    if (await folder(output)) {
      const byRun = new Set(runs.map(({ runId }) => String(runId)));
      const transcripts = [];
      for (const name of await readdir(output)) {
        const match = /^(.*)-transcript-([a-f0-9-]{36})$/.exec(name);
        if (!match?.[1] || !byRun.has(match[1]) || !match[2] || !formats.uuid(match[2])) continue;
        const path = join(output, name);
        if (!(await lstat(path)).isFile())
          throw new SetupProblem("A saved transcript is unreadable. Check the factory data disk.");
        transcripts.push(path);
      }
      if (transcripts.length && result[0]) {
        const logs = join(copy, "transcripts");
        await mkdir(logs, { mode: 0o700 });
        for (const path of transcripts) await cp(path, join(logs, basename(path)));
        result[0].transcripts = logs;
      }
    }
    return { folders: result, unavailableChanges };
  } catch (error) {
    if (copy) await rm(copy, { recursive: true, force: true }).catch(() => {});
    if (error instanceof SetupProblem) throw error;
    throw new SetupProblem(
      "A workspace could not be read or copied. Check permissions and free space, then try again.",
    );
  }
}

async function prepareEnd(
  ctx: ProjectContext,
  itemId: string,
  workRuns: readonly WorkRuns["runs"][number][],
  client: Awaited<ReturnType<typeof connectProject>>["client"],
) {
  const knownRuns = new Set<string>(workRuns.map(({ runId }) => runId));
  const executions = new Map<string, { route: WorkflowRoute; id: string }>();
  const limit = { signal: AbortSignal.timeout(30_000), deadline: Date.now() + 30_000 };
  const problem = () => new SetupProblem("Cannot verify all item workflows. Check Temporal and try again.");
  const item = await confirmLost(
    ctx,
    itemId,
    false,
    async (target) => {
      if (target.kind === "run" && !knownRuns.has(target.runId))
        throw new SetupProblem("A workflow has no confirmed item. Start the factory and check its status.");
      const route = buildRoute({ ...target, projectId: ctx.projectId });
      const found = await client.inspectDetailed(route, limit).catch(() => {
        throw problem();
      });
      if (found.state === "missing" || found.missingPredecessor) throw problem();
      const runs = found.started.filter((id) => id.startsWith("run/")).map((id) => id.slice(4));
      for (const id of runs) knownRuns.add(id);
      for (const child of new Set(found.started.filter((id) => id.startsWith("hs/")))) {
        const human = buildRoute({ kind: "human_step", projectId: ctx.projectId, stepId: child.slice(3) });
        const step = await client.inspect(human, limit).catch(() => {
          throw problem();
        });
        if (step.state !== "closed")
          throw new SetupProblem("A human step may still be open. Start the factory and take over from there.");
      }
      // A human step can be shared by several items. Only the normal cancellation can withdraw one waiter.
      if (target.kind === "human_step" && found.state === "open")
        throw new SetupProblem("A human step is still open. Start the factory and take over from the running factory.");
      if (found.state === "open") executions.set(route.workflowId, { route, id: found.runId });
      // Plan the existing lost-work cancellation against the executions we will close before committing.
      return { state: "closed", execution: found.runId, runs };
    },
    { signal: limit.signal, canAbandon: undefined, reports: undefined },
  );
  if (typeof item === "string") throw problem();
  return {
    item,
    async close() {
      const stops = { signal: AbortSignal.timeout(20_000), deadline: Date.now() + 20_000 };
      for (const { route, id } of executions.values()) {
        try {
          await client.terminate(route, id, stops);
        } catch {
          const state = await client.inspectDetailed(route, stops).catch(() => undefined);
          if (state?.state !== "closed" || state.runId !== id)
            throw new SetupProblem(
              "Could not stop an item workflow. Keep the factory stopped and repeat the takeover.",
            );
        }
      }
    },
  };
}

/** The local launcher holds its start lock and has checked that the earlier processes have ended. */
export async function offlineTakeover(
  { itemId, commandId, project }: { itemId: string; commandId: string; project?: string },
  home: string,
  env: Env,
) {
  if (
    !validateItemId(itemId) ||
    !validateCommandId(commandId) ||
    (project !== undefined && (!validateProjectId(project) || !formats.uuid(project)))
  )
    throw new SetupProblem("Use take-over with a valid item, project and command ID.");
  const owner = await ownerLogin(env);
  if (owner.channel !== "api" && owner.channel !== "cli") throw new SetupProblem("Use the owner's terminal login.");
  await using closing = new AsyncDisposableStack();
  const { db, close } = await openDatabase(await databaseLogin(env), 1);
  closing.defer(close);
  const ctx = await openForOwner(db, owner, project);
  if (!ctx)
    throw new SetupProblem("Cannot open the project as its owner. Check the login and select it with --project.");
  const [stored, runs] = await readTogether(ctx, async (read) =>
    Promise.all([read.item(itemId), read.workRuns(itemId)]),
  );
  if (!stored) throw new SetupProblem("The item is missing from this project. Check the item ID and --project.");
  if (stored.status === "closed" || stored.status === "delivered")
    throw new SetupProblem("This item has already been delivered. Open its delivered change.");
  const data = setting(env, "FACTORY_DATA_ROOT");
  let end: Awaited<ReturnType<typeof prepareEnd>> | undefined;
  const alreadyEnded = stored.status === "cancelled" || stored.status === "failed";
  if (!alreadyEnded) {
    const temporal = await connectProject(setting(env, "TEMPORAL_ADDRESS"), ctx.projectId).catch(() => {
      throw new SetupProblem("Temporal is unavailable. Check the local stack and try again.");
    });
    closing.defer(temporal.close);
    end = await prepareEnd(ctx, itemId, runs, temporal.client);
  }
  const work = await keepOfflineWork(home, data, ctx.projectId, itemId, runs, { alreadyEnded });
  const first = work.folders[0];
  if (!first) throw new SetupProblem("No workspace was copied. Check the factory data disk.");
  if ((await ownerLogin(env)).sessionId !== owner.sessionId) {
    await rm(join(first.path, ".."), { recursive: true, force: true }).catch(() => {});
    throw new SetupProblem("The owner login changed. Sign in again and repeat the takeover.");
  }
  const request = commandRequest(
    "TakeOverWork",
    itemId,
    { commandId, schemaId: "urn:factory:work:TakeOverWork:1", expectedRevision: undefined, payload: {} },
    {},
    "local-operator",
  );
  const receipt = await takeOverWork(ctx, request, end);
  if (receipt.disposition !== "applied") {
    await rm(join(first.path, ".."), { recursive: true, force: true }).catch(() => {});
    const recovery = receipt.decline?.recovery;
    if (recovery?.variant === "ref" && recovery.recoveryRef === "takeover_pending_shipment")
      throw new SetupProblem("A shipment is unsettled. Start the factory and check the item before taking over.");
    throw new SetupProblem("The item changed or could not be ended. Check its status before taking over.");
  }
  return { project: ctx.projectId, ...work };
}
