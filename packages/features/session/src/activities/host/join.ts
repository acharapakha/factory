import fs, { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { ChangeSummary, Labels } from "@acharapakha/factory-contracts";
import { bare, filesystemFailure, GitFailed, Interrupted, mirror, ScanOverflow, TooLarge } from "./git.ts";
import { checkJoin, type PushHost } from "./push.ts";

export interface JoinRequest {
  /** A folder that doesn't exist yet. It is gone afterwards. */
  readonly workPath: string;
  /** Where the checked copy with the joined commit goes. It doesn't exist yet either. */
  readonly mirrorPath: string;
  readonly repository: string;
  readonly branch: string;
  /** The finished change in its sealed mirror, and where it began. */
  readonly change: { readonly path: string; readonly baseRevision: string; readonly headRevision: string };
  /** The last unsent join, when its tree is being rebuilt from the same writer. */
  readonly previous?: JoinRequest["change"];
  /** The target branch now, in the factory's own bare copy. */
  readonly main: { readonly path: string; readonly revision: string };
  /** A verified push must stay the first parent so the next push is a fast-forward. */
  readonly pushed?: boolean;
  /**
   * The last push, when the change goes on from the agent's own commit and so doesn't hold what was pushed. `from` is the
   * agent's commit in that push. Without a `path` the change itself has to hold the pushed commit.
   */
  readonly onto?: {
    readonly path?: string;
    readonly baseRevision: string;
    readonly headRevision: string;
    readonly from: string;
  };
  /** Every commit that an earlier join of this item made. */
  readonly joins?: readonly string[];
  readonly labels: Labels;
  readonly protectedPaths: readonly string[];
  /** How large the objects of both sides together may be. A join copies them up to three times. */
  readonly maxBytes?: number;
}

const MAX_BYTES = 4 * 1024 ** 3;

export type Join =
  | {
      readonly variant: "joined";
      readonly summary: ChangeSummary;
      readonly proof?: { approved: string; target: string; joined: string };
    }
  | { readonly variant: "clash"; readonly files: readonly string[] }
  /** The target branch already holds everything that the change does. */
  | { readonly variant: "contained" }
  /** The target branch dropped commits that the change is built on. A join would bring them back. */
  | { readonly variant: "rewritten" }
  | { readonly variant: "refused"; readonly kind: string };

/**
 * Joins a finished change with a target branch that has moved, as one commit on top of the branch. Both sides are data:
 * Git runs in an empty repository of its own, without a work tree, a network or anybody's settings.
 *
 * Before a push the change's own commits stay behind. They would be published with a merge commit, and could hold what a later one
 * took out again, which no diff of the joined commit shows. Their messages go on, as one.
 *
 * A corrected change is joined by its own content too, and only the new commit goes on top of the last push. Merged with
 * the pushed commit instead, the correction would clash with the lines that it corrects.
 */
export async function joinBase(
  host: Pick<PushHost, "runGit" | "scanner" | "stage">,
  request: JoinRequest,
): Promise<Join> {
  const {
    workPath,
    mirrorPath,
    repository,
    branch,
    change,
    main,
    onto,
    joins,
    labels,
    protectedPaths,
    maxBytes = MAX_BYTES,
  } = request;
  const { baseRevision, headRevision } = change;
  const dir = join(workPath, ".git");
  await mkdir(workPath, { mode: 0o700 }).catch(filesystemFailure);
  try {
    await mkdir(dir, { mode: 0o700 }).catch(filesystemFailure);
    const git = mirror(dir, headRevision.length, host.runGit);
    await git.init();
    const taken = await git.take(change.path, headRevision, maxBytes);
    const both = taken + (await git.take(main.path, main.revision, maxBytes - taken));
    let remaining = maxBytes - both;
    if (onto?.path) remaining -= await git.take(onto.path, onto.headRevision, remaining);
    else if (onto && !(await git.isAncestor(onto.headRevision, headRevision)))
      return { variant: "refused", kind: "non_fast_forward" };
    for (const began of [baseRevision, ...(onto ? [onto.baseRevision] : [])])
      if (!(await git.descends(began, main.revision))) return { variant: "rewritten" };
    // The agent added nothing to what was pushed.
    if (onto?.from === headRevision) return { variant: "contained" };
    const merged = await git.merge(main.revision, headRevision);
    if ("clashes" in merged) return { variant: "clash", files: merged.clashes };
    if (merged.tree === (await git.treeOf(main.revision))) return { variant: "contained" };
    // The messages of the first commits went out with the last push.
    const before = async () => (onto && (await git.isAncestor(onto.from, headRevision)) ? onto.from : baseRevision);
    const message = request.pushed
      ? "Join the updated target branch"
      : (await git.messages(await before(), headRevision)).join("\n\n");
    const joined = await git.commitOn(
      main.revision,
      merged.tree,
      `${message}\n`,
      request.pushed ? headRevision : onto?.headRevision,
    );
    let summary: ChangeSummary | undefined;
    const checked = await checkJoin(
      {
        runGit: host.runGit,
        scanner: host.scanner,
        async stage(found, diff) {
          await host.stage(found, diff);
          summary = found;
        },
      },
      {
        runPath: workPath,
        mirrorPath,
        repository,
        baseRevision: main.revision,
        headRevision: joined,
        sourceBranch: "work",
        branch,
        labels,
        diffRef: `diff-${joined}`,
        protectedPaths,
        // Nothing records these yet, as for the turn that made the change.
        maskedPaths: [],
        contractTests: [],
        amendedTests: [],
        poc: [],
        ...(joins && { joins }),
      },
    );
    if (!checked.ok) return { variant: "refused", kind: checked.error.kind };
    if (!summary) throw new Error("The joined change has no summary");
    // Bind the actual sealed commit, including every byte and mode, to Git's conflict-free result.
    // An unsent join stays out of the history, but can itself be the reviewed or approved head.
    const { previous } = request;
    if (previous) {
      try {
        await git.take(previous.path, previous.headRevision, remaining);
      } catch (error) {
        if (error instanceof TooLarge) return { variant: "joined", summary };
        throw error;
      }
    }
    const approved = previous?.headRevision ?? headRevision;
    const expected = previous ? await git.merge(main.revision, approved) : merged;
    const exact =
      !("clashes" in expected) &&
      summary.headRevision === joined &&
      summary.baseRevision === main.revision &&
      (await git.treeOf(joined)) === expected.tree &&
      // A target that touched one of these files can give the same lines another meaning.
      (await git.changedEntries(previous?.baseRevision ?? baseRevision, approved)) ===
        (await git.changedEntries(main.revision, joined));
    return {
      variant: "joined",
      summary,
      ...(exact && { proof: { approved, target: main.revision, joined } }),
    };
  } catch (error) {
    if (error instanceof TooLarge) return { variant: "refused", kind: "too_large" };
    if (error instanceof Interrupted) throw error;
    // The activity's failure is stored, so neither what Git wrote nor a folder may be in it.
    const known = error instanceof GitFailed || error instanceof ScanOverflow;
    throw bare(known ? error.message : "The join failed");
  } finally {
    // What was found counts more than a folder that stays. The caller removes old ones.
    await fs.rm(workPath, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  }
}
