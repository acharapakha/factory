import { GIT_BRANCH_NAME, GIT_OBJECT_ID } from "@acharapakha/factory-ports/code-host";

export interface QueueApproval {
  readonly headRevision: string;
  readonly baseRevision: string;
  readonly baseBranch: string;
  readonly prNumber: number;
  readonly mergeMethod: "merge" | "squash";
  readonly requiredChecks: readonly string[] | null;
}

interface MergedPr {
  readonly prNumber: number | null;
  readonly baseBranch: string | null;
  readonly mergedRevision: string | null;
}

interface Commit {
  readonly revision: string | null;
  readonly parents: readonly (string | null)[] | null;
}

export interface QueueObservation {
  readonly queue:
    | { readonly state: "admitted" | "removed" }
    | (MergedPr & {
        readonly state: "merged";
        readonly headRevision: string | null;
        readonly groupRevision: string | null;
      })
    | null;
  readonly landed: (Commit & { readonly tree: string | null }) | null;
  readonly checks: {
    readonly event: "merge_group" | "pull_request" | null;
    readonly headSha: string | null;
    /** The newest attempts of the queue's own run only. Later runs of the base branch have the same commit. */
    readonly entries: readonly { readonly name: string | null; readonly passed: boolean | "unknown" }[] | null;
  } | null;
  /** Tree of the clean automatic join of the actual first parent and the approved head. */
  readonly joinTree: string | null;
  /** Newest first, stopping just before the approved base. */
  readonly history: readonly (Commit & { readonly mergedPr: MergedPr | null })[] | null;
}

type Reason =
  | "merge_unproved"
  | "approval_unproved"
  | "group_unproved"
  | "parents_unproved"
  | "join_unproved"
  | "checks_unproved"
  | "history_unproved";

function refused(reason: Reason, field: string) {
  return { variant: "refused", reason, field } as const;
}

function validPr(number: number | null): number is number {
  return number !== null && Number.isSafeInteger(number) && number > 0;
}

/** Prove what the queue landed without assuming the approved base was still the tip. */
export function queueProof(approved: QueueApproval, observed: QueueObservation) {
  const { queue, landed, joinTree, checks, history } = observed;
  if (queue?.state !== "merged") return refused("merge_unproved", "queue");

  const { prNumber, headRevision, baseBranch, baseRevision, mergeMethod, requiredChecks } = approved;
  if (!validPr(prNumber) || queue.prNumber !== prNumber) return refused("approval_unproved", "prNumber");
  if (!GIT_OBJECT_ID.test(headRevision) || queue.headRevision !== headRevision)
    return refused("approval_unproved", "headRevision");
  if (!GIT_BRANCH_NAME.test(baseBranch) || queue.baseBranch !== baseBranch)
    return refused("approval_unproved", "baseBranch");

  const validId = (id: string | null | undefined): id is string =>
    typeof id === "string" && id.length === headRevision.length && GIT_OBJECT_ID.test(id);
  if (!landed || !validId(landed.revision)) return refused("group_unproved", "landed");
  const mergedRevision = landed.revision;
  if (queue.mergedRevision !== mergedRevision) return refused("group_unproved", "mergedRevision");
  if (queue.groupRevision !== mergedRevision) return refused("group_unproved", "groupRevision");

  const { parents } = landed;
  const firstParent = parents?.[0];
  const fitsMethod =
    (mergeMethod === "merge" && parents?.length === 2 && parents[1] === headRevision) ||
    (mergeMethod === "squash" && parents?.length === 1);
  if (!fitsMethod || !validId(firstParent) || parents.includes(mergedRevision))
    return refused("parents_unproved", "parents");

  if (!validId(joinTree)) return refused("join_unproved", "joinTree");
  if (landed.tree !== joinTree) return refused("join_unproved", "tree");

  if (!requiredChecks?.length) return refused("checks_unproved", "requiredChecks");
  if (!checks) return refused("checks_unproved", "checks");
  if (checks.event !== "merge_group") return refused("checks_unproved", "event");
  if (checks.headSha !== mergedRevision) return refused("checks_unproved", "headSha");
  const missing = new Set(requiredChecks);
  if (!checks.entries) return refused("checks_unproved", "entries");
  for (const { name, passed } of checks.entries) {
    if (name === null) return refused("checks_unproved", "entries");
    if (!requiredChecks.includes(name)) continue;
    if (passed !== true) return refused("checks_unproved", "entries");
    missing.delete(name);
  }
  if (missing.size) return refused("checks_unproved", "entries");

  if (!history || !validId(baseRevision) || mergedRevision === baseRevision)
    return refused("history_unproved", "history");
  const seen = new Set([mergedRevision, baseRevision]);
  const pulls = new Set([prNumber]);
  let expected = firstParent;
  for (const { revision, parents, mergedPr } of history) {
    const parent = parents?.[0];
    if (revision !== expected || seen.has(revision) || !parent || !parents?.every(validId))
      return refused("history_unproved", "history");
    if (
      !mergedPr ||
      mergedPr.mergedRevision !== revision ||
      mergedPr.baseBranch !== baseBranch ||
      !validPr(mergedPr.prNumber) ||
      pulls.has(mergedPr.prNumber)
    )
      return refused("history_unproved", "mergedPr");
    seen.add(revision);
    pulls.add(mergedPr.prNumber);
    expected = parent;
  }
  if (expected !== baseRevision) return refused("history_unproved", "history");
  return { variant: "proved", mergedRevision, firstParent } as const;
}
