// Joins a finished change with a target branch that moved before the push or merge, in copies of the repository that belong to the
// factory. The worker fetches the branch with the host's login, as at the start of a ticket. Nothing else has a login.
import { randomUUID } from "node:crypto";
import { mkdir, readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import type { ChangeSummary, Labels, ProjectId } from "@acharapakha/factory-contracts";
import { digestBytes } from "@acharapakha/factory-contracts/digest";
import type { IntakeOptions } from "@acharapakha/factory-features/intake/activities";
import { repositoryPath } from "@acharapakha/factory-features/projects/api";
import { type JoinRequest, joinBase } from "@acharapakha/factory-features/session/activities/host";
import { clashReason, type JoinedChange, type JoinOutcome } from "@acharapakha/factory-features/ship/activities";
import type { Scanner } from "@acharapakha/factory-platform/scan";
import type { Reads } from "@acharapakha/factory-platform-db";
import type { ArtifactStore } from "@acharapakha/factory-ports/artifact-store";

export interface JoiningOptions {
  readonly projectId: ProjectId;
  readonly dataRoot: string;
  readonly repository: { readonly repoId: string; readonly baseRef: string };
  readonly files: Pick<ArtifactStore, "put">;
  readonly scanner: Scanner;
  readonly updateSource: IntakeOptions["updateSource"];
  /** Tells the owner in the factory's output what a short reason has no room for. */
  readonly report: (line: string) => void;
}

/** A finished change, and what the last join put it on. */
export interface FinishedChange {
  readonly itemId: string;
  readonly branch: string;
  readonly mirrorPath: string;
  readonly from: string;
  readonly reviewed?: JoinRequest["reviewed"];
  readonly pushed: boolean;
  readonly baseRevision: string;
  readonly headRevision: string;
  /** Where the target branch stood when the change was last joined, or when it began. */
  readonly latestBase: string;
  /** Whether this writer’s change has been joined already. */
  readonly joined?: boolean;
  readonly labels: Labels;
  readonly protectedPaths: readonly string[];
  /** The last push of an earlier pass, which the joined commit goes on top of. */
  readonly onto?: JoinRequest["onto"];
  /** What earlier joins of the item made. */
  readonly joins?: JoinRequest["joins"];
}

const COPY = /^(.+)\.[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?:\.work)?$/;
export const copiesOf = (dataRoot: string, projectId: string) => join(dataRoot, projectId, "joined");

/** An attempt ends within half an hour. A copy that is older and that no stored join names was left by a dead one. */
const ABANDONED_MS = 2 * 60 * 60_000;

/** A copy here, the item it is of, and whether an attempt could still be at work on it. */
export interface Copy {
  readonly name: string;
  readonly itemId: string;
  readonly old: boolean;
}
export async function copies(dataRoot: string, projectId: string): Promise<Copy[]> {
  const folder = copiesOf(dataRoot, projectId);
  const names = await readdir(folder).catch(() => []);
  const found = await Promise.all(
    names.map(async (name) => {
      const itemId = COPY.exec(name)?.[1];
      const changed = itemId && (await stat(join(folder, name)).catch(() => undefined))?.mtimeMs;
      return itemId && changed ? [{ name, itemId, old: changed < Date.now() - ABANDONED_MS }] : [];
    }),
  );
  return found.flat();
}

/**
 * One pass removes the copies of items that are no longer at work. A removal that fails is reported once and tried
 * again with the next pass.
 */
export function endedCopies({
  dataRoot,
  projectId,
  active,
  report,
  remove = (path) => rm(path, { recursive: true, force: true }),
}: {
  readonly dataRoot: string;
  readonly projectId: string;
  /** The items still at work. */
  readonly active: () => Promise<readonly string[]>;
  readonly report: (line: string) => void;
  readonly remove?: (path: string) => Promise<void>;
}) {
  const reported = new Set<string>();
  return async () => {
    // The copies are read before the items: an item that begins its join in between isn't among the copies.
    const found = await copies(dataRoot, projectId);
    if (found.length === 0) return;
    const atWork = new Set(await active());
    await Promise.all(
      found
        .filter(({ itemId }) => !atWork.has(itemId))
        .map(({ name }) =>
          remove(join(copiesOf(dataRoot, projectId), name)).catch(() => {
            if (reported.has(name)) return;
            reported.add(name);
            report(`Cannot remove the joined copy ${name}. Will retry.`);
          }),
        ),
    );
  };
}

/**
 * What the last review of the item read. A later move may follow several joins since then, and only a comparison with
 * the copy that this run read can keep its approval.
 */
export async function reviewedRange(
  folder: string,
  {
    item,
    itemId,
    headRevision: written,
    summary: own,
    mirrorPath,
  }: {
    readonly item: { readonly route: readonly { readonly stageId: string; readonly traversalId: string }[] };
    readonly itemId: string;
    readonly headRevision: string;
    readonly summary: ChangeSummary;
    readonly mirrorPath: string;
  },
  joins: readonly JoinedChange[],
  read: Pick<Reads, "review" | "changeSummary">,
): Promise<JoinRequest["reviewed"]> {
  const stage = item.route.at(-2);
  if (stage?.stageId !== "review") return undefined;
  const run = await read.review(itemId);
  if (
    run?.traversalId !== stage.traversalId ||
    run.phase !== "completed" ||
    run.answer?.answer !== "approve" ||
    run.answer.headRevision !== run.headRevision
  )
    return undefined;
  const { headRevision } = run;
  const prior = joins.find((j) => j.from === written && j.headRevision === headRevision);
  const summary = headRevision === written ? own : prior && (await read.changeSummary(itemId, headRevision));
  if (!summary || summary.truncated || summary.diffDigest !== run.answer.diffDigest) return undefined;
  return { path: prior ? join(folder, prior.mirror) : mirrorPath, headRevision, baseRevision: summary.baseRevision };
}

/** An error without a stack, which would name folders of this machine. */
function plain(message: string) {
  const error = new Error(message);
  error.stack = message;
  return error;
}

export async function joinChange(
  { projectId, dataRoot, repository, files, scanner, updateSource, report }: JoiningOptions,
  change: FinishedChange,
  leftOver: readonly string[],
): Promise<JoinOutcome> {
  const folder = copiesOf(dataRoot, projectId);
  // Copies that nobody needs any more. One that can't be removed now is tried again with the next join.
  for (const name of leftOver) await rm(join(folder, name), { recursive: true, force: true }).catch(() => {});
  const { repoId, baseRef } = repository;
  const updated = await updateSource();
  if (!updated.ok) return { variant: "refused", reason: "join_failed" };
  const revision = updated.value.baseRevision;
  // A correction lacks what an earlier pass's join added, so its first join is made wherever the branch is now.
  if (revision === change.latestBase && (change.joined || !change.onto?.path)) return { variant: "unmoved" };

  await mkdir(folder, { recursive: true, mode: 0o700 }).catch((error: NodeJS.ErrnoException) => {
    // Node's message names the folder, and the activity's failure is stored.
    throw plain(`The folder for joined changes failed: ${error.code}`);
  });
  const mirror = `${change.itemId}.${randomUUID()}`;
  const { itemId, branch, baseRevision, headRevision, labels, protectedPaths, onto, joins } = change;
  // A verified push must stay in the history, even when it was itself a join.
  const made = await joinBase(
    {
      scanner,
      async stage(_summary, diff) {
        const kept = await files.put(projectId, diff, digestBytes(diff));
        if (!kept.ok) {
          // The join only says that this step failed, and is then tried again.
          report(`${itemId}: the file store did not keep the joined change: ${kept.error.kind}`);
          throw plain("The file store did not keep the joined change");
        }
      },
    },
    {
      workPath: join(folder, `${mirror}.work`),
      mirrorPath: join(folder, mirror),
      repository: repoId,
      branch,
      pushed: change.pushed,
      ...(change.reviewed && { reviewed: change.reviewed }),
      change: { path: change.mirrorPath, baseRevision, headRevision },
      main: { path: repositoryPath(dataRoot, projectId, repoId), revision },
      labels,
      protectedPaths,
      ...(onto && { onto }),
      ...(joins && { joins }),
    },
  );
  switch (made.variant) {
    case "joined":
      return {
        variant: "joined",
        from: change.from,
        previousBase: change.latestBase,
        mirror,
        summary: made.summary,
        ...(made.apart && { apart: made.apart }),
        // The other try's commit counts already. A copy that stays is removed with the next join.
        discard: () => rm(join(folder, mirror), { recursive: true, force: true }).catch(() => {}),
      };
    case "contained":
      return { variant: "refused", reason: "nothing_to_ship" };
    case "clash":
      report(
        `${itemId}: ${baseRef} and the change clash in ${made.files.length} files: ${made.files.map((file) => JSON.stringify(file)).join(", ")}`,
      );
      return { variant: "refused", reason: clashReason(made.files), files: made.files };
    case "rewritten":
      return { variant: "refused", reason: "base_rewritten" };
    case "refused":
      return { variant: "refused", reason: `join_refused:${made.kind}` };
  }
}
