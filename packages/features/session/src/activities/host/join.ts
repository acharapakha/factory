import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import type { ChangeSummary, Labels } from "@acharapakha/factory-contracts";
import { mirror } from "./git.ts";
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
  /** The target branch now, in the factory's own bare copy. */
  readonly main: { readonly path: string; readonly branch: string; readonly revision: string };
  readonly labels: Labels;
  readonly protectedPaths: readonly string[];
}

export type Join =
  | { readonly variant: "joined"; readonly summary: ChangeSummary }
  | { readonly variant: "clash"; readonly files: readonly string[] }
  /** The target branch dropped commits that the change is built on. A join would bring them back. */
  | { readonly variant: "rewritten" }
  | { readonly variant: "refused"; readonly kind: string };

/**
 * Joins a finished change with a target branch that has moved, as a merge commit on top of both. Both sides are data:
 * Git runs in an empty repository of its own, without a work tree, a network or anybody's settings.
 */
export async function joinBase(host: Pick<PushHost, "scanner" | "stage">, request: JoinRequest): Promise<Join> {
  const { workPath, mirrorPath, repository, branch, change, main, labels, protectedPaths } = request;
  const { baseRevision, headRevision } = change;
  const dir = join(workPath, ".git");
  await mkdir(workPath, { mode: 0o700 });
  try {
    await mkdir(dir, { mode: 0o700 });
    const git = mirror(dir, headRevision.length);
    await git.init();
    await git.take(change.path, headRevision);
    await git.take(main.path, main.revision);
    if (!(await git.descends(baseRevision, main.revision))) return { variant: "rewritten" };
    const merged = await git.merge(main.revision, headRevision);
    if ("clashes" in merged) return { variant: "clash", files: merged.clashes };
    const joined = await git.commitMerge(
      merged.tree,
      main.revision,
      headRevision,
      `Join the change with the present ${main.branch}\n`,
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
      },
    );
    if (!checked.ok) return { variant: "refused", kind: checked.error.kind };
    if (!summary) throw new Error("The joined change has no summary");
    return { variant: "joined", summary };
  } finally {
    await rm(workPath, { recursive: true, force: true });
  }
}
