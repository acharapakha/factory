import fs, { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { type ChangeSummary, foldPlainPath, type Labels } from "@acharapakha/factory-contracts";
import { bare, filesystemFailure, GitFailed, Interrupted, mirror, objectId, ScanOverflow, TooLarge } from "./git.ts";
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
  /** The exact copy, base and commit of the latest completed review. */
  readonly reviewed?: JoinRequest["change"];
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
  | { readonly variant: "joined"; readonly summary: ChangeSummary; readonly apart?: string }
  | { readonly variant: "clash"; readonly files: readonly string[] }
  /** The target branch already holds everything that the change does. */
  | { readonly variant: "contained" }
  /** The target branch dropped commits that the change is built on. A join would bring them back. */
  | { readonly variant: "rewritten" }
  | { readonly variant: "refused"; readonly kind: string };

/** The reviewed commit can be an unsent join, absent from both parents. Read it only for the proof. */
async function apart(git: ReturnType<typeof mirror>, { reviewed, change, main }: JoinRequest, remaining: number) {
  if (!reviewed) return undefined;
  const { baseRevision, headRevision, path } = reviewed;
  if (!objectId(baseRevision, main.revision.length) || !objectId(headRevision, main.revision.length)) return undefined;
  try {
    if (headRevision !== change.headRevision) await git.take(path, headRevision, remaining);
    if (!(await git.descends(baseRevision, main.revision))) return undefined;
    const ours = await git.changes(baseRevision, headRevision);
    // On a disk that ignores case two names can be one file. A name without a folded form proves nothing.
    const paths = new Set(ours.files.map(({ path }) => foldPlainPath(path)));
    if (paths.has(undefined)) return undefined;
    const theirs = await git.changes(baseRevision, main.revision);
    const free = (path: string | undefined) => path !== undefined && !paths.has(path);
    if (theirs.files.every(({ path }) => free(foldPlainPath(path)))) return headRevision;
  } catch {
    // A missing copy or an unreadable comparison leaves the join without proof.
  }
}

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
export async function joinBase(host: Pick<PushHost, "scanner" | "stage">, request: JoinRequest): Promise<Join> {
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
    const git = mirror(dir, headRevision.length);
    await git.init();
    const taken = await git.take(change.path, headRevision, maxBytes);
    let both = taken + (await git.take(main.path, main.revision, maxBytes - taken));
    if (onto?.path) both += await git.take(onto.path, onto.headRevision, maxBytes - both);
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
    const proof = await apart(git, request, maxBytes - both);
    return { variant: "joined", summary, ...(proof && { apart: proof }) };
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
