import type { CodeHostAuthorId, CodeHostRepo, CodeHostResult, GitObjectId } from "@acharapakha/factory-ports/code-host";
import {
  fetchRepoVisibility,
  isNonEmptyString,
  isPositiveInt,
  matchesUrl,
  type OpenReadSession,
  type ReadSession,
} from "./facts.ts";
import { fail, invalid, ok, record, unavailable } from "./http.ts";
import { malformed, readPr, readWith, sha, timestamp } from "./pr-read.ts";
import { author, reviewState } from "./webhook.ts";

/** `blocked` is by a rule of the host, which includes that a draft can't be merged. */
export type PrMergeability = "mergeable" | "conflict" | "behind" | "blocked" | "calculating";
/** What the reviews say. It doesn't tell whether the branch's rules require one. */
export type PrReviewDecision = "approved" | "changes_requested" | "none";

export interface PrRequestedReviewer {
  readonly accountId: CodeHostAuthorId;
  readonly login: string;
}
export interface PrRequestedTeam {
  readonly teamId: number;
  readonly slug: string;
}

export type PrStatus = {
  readonly prNumber: number;
  readonly headSha: GitObjectId;
  /** The branch it is for now. Somebody can change it after the publication. */
  readonly baseRef: string;
  readonly reviewDecision: PrReviewDecision;
  /** The people and teams whose review was asked for and is outstanding. */
  readonly requestedReviewers: readonly PrRequestedReviewer[];
  readonly requestedTeams: readonly PrRequestedTeam[];
} & (
  | { readonly state: "open"; readonly mergeability: PrMergeability }
  | { readonly state: "closed" }
  | { readonly state: "merged"; readonly mergeCommitSha: GitObjectId }
);

/** Holds for every pull request, also a closed or merged one. */
function contradictsDraft(draft: boolean, state: unknown): boolean {
  if (!draft) return state === "draft";
  // "unstable": a check that no rule requires didn't pass, so it could be merged.
  return state === "clean" || state === "has_hooks" || state === "unstable";
}

/** Null if the host's fields are incomplete or contradict each other. */
function mergeability(mergeable: unknown, state: unknown): PrMergeability | null {
  if (mergeable === null) return state === "unknown" ? "calculating" : null;
  if (mergeable === false) return state === "dirty" || state === "draft" ? "conflict" : null;
  if (mergeable !== true) return null;
  switch (state) {
    case "clean":
    case "has_hooks":
    case "unstable":
      return "mergeable";
    case "behind":
      return "behind";
    case "blocked":
    case "draft":
      return "blocked";
    default:
      return null;
  }
}

function requested<T>(rows: unknown, decode: (row: Record<string, unknown>, id: number) => T | undefined) {
  if (!Array.isArray(rows)) return;
  const found = new Map<number, T>();
  for (const row of rows) {
    if (!record(row) || !isPositiveInt(row.id) || found.has(row.id)) return;
    const item = decode(row, row.id);
    if (!item) return;
    found.set(row.id, item);
  }
  return [...found].sort(([a], [b]) => a - b).map(([, item]) => item);
}

/** One read of the pull request. The draft flag isn't part of the answer, but must hold while it is read. */
interface Snapshot {
  readonly status: PrStatus;
  readonly draft: boolean;
}

async function snapshot(s: ReadSession, repo: CodeHostRepo, n: number): Promise<CodeHostResult<Snapshot>> {
  const read = await readPr(s, repo, n);
  if (!read.ok) return read;
  const { pr, raw } = read.value;
  const requestedReviewers = requested<PrRequestedReviewer>(raw.requested_reviewers, (row, id) =>
    isNonEmptyString(row.login) ? { accountId: `github:user:${id}`, login: row.login } : undefined,
  );
  const requestedTeams = requested<PrRequestedTeam>(raw.requested_teams, (row, id) =>
    isNonEmptyString(row.slug) ? { teamId: id, slug: row.slug } : undefined,
  );
  if (!requestedReviewers || !requestedTeams || contradictsDraft(pr.draft, raw.mergeable_state)) return malformed();
  const common = {
    prNumber: n,
    headSha: pr.headSha,
    baseRef: pr.baseRef,
    reviewDecision: "none" as const,
    requestedReviewers,
    requestedTeams,
  };
  if (pr.merged) {
    const commit = raw.merge_commit_sha;
    if (!sha(commit) || commit.length !== pr.headSha.length) return malformed();
    return ok({ draft: pr.draft, status: { ...common, state: "merged", mergeCommitSha: commit } });
  }
  // The host stops working it out for a closed pull request, so there is nothing to report.
  if (pr.state === "closed") return ok({ draft: pr.draft, status: { ...common, state: "closed" } });
  const merge = mergeability(raw.mergeable, raw.mergeable_state);
  return merge ? ok({ draft: pr.draft, status: { ...common, state: "open", mergeability: merge } }) : malformed();
}

/** The last review of a person that isn't a comment or pending. */
interface DecidingReview {
  readonly id: number;
  readonly state: "APPROVED" | "CHANGES_REQUESTED" | "DISMISSED";
  readonly submittedAt: string;
}
type DecidingReviews = ReadonlyMap<CodeHostAuthorId, DecidingReview>;

async function decidingReviews(s: ReadSession, n: number): Promise<CodeHostResult<DecidingReviews>> {
  const pages = await s.getPages(`${s.repoUrl}/pulls/${n}/reviews?per_page=100`);
  if (!pages.ok) return pages;
  // Only the one page of a pull request without reviews may be empty. An empty further page lost its rows.
  if (pages.value.length > 1 && pages.value.some((rows) => Array.isArray(rows) && rows.length === 0))
    return malformed();
  const ids = new Set<number>();
  // GitHub lists reviews from the oldest to the newest, so a later one of the same person replaces the earlier one.
  // The times must agree with that order, or it isn't known which review is the last.
  const last = new Map<CodeHostAuthorId, DecidingReview>();
  for (const rows of pages.value) {
    if (!Array.isArray(rows)) return malformed();
    for (const row of rows) {
      if (!record(row) || !isPositiveInt(row.id) || ids.has(row.id)) return malformed();
      ids.add(row.id);
      const state = reviewState(row.state);
      if (!state) return malformed();
      if (row.pull_request_url !== undefined && !matchesUrl(row.pull_request_url, s.repoUrl, `/pulls/${n}`))
        return malformed();
      if (state === "COMMENTED" || state === "PENDING") continue;
      const by = author(row.user);
      // A dismissed review of a deleted account decides nothing. Any other can't be assigned to a person.
      if (by === null && state === "DISMISSED") continue;
      const at = row.submitted_at;
      // Times of one fixed format sort as text.
      if (!by || !timestamp(at) || at < (last.get(by)?.submittedAt ?? "")) return malformed();
      last.set(by, { id: row.id, state, submittedAt: at });
    }
  }
  return ok(last);
}

function decisionOf(reviews: DecidingReviews): PrReviewDecision {
  const states = new Set([...reviews.values()].map((review) => review.state));
  return states.has("CHANGES_REQUESTED") ? "changes_requested" : states.has("APPROVED") ? "approved" : "none";
}

/** Equal only if both reads rest on the same reviews in the same states. */
const identityOf = (reviews: DecidingReviews) =>
  JSON.stringify([...reviews].map(([by, { id, state }]) => [by, id, state]).sort());

/** What differs between the two reads so that they don't describe one moment, or undefined. */
function difference(before: Snapshot, after: Snapshot): string | undefined {
  const [a, b] = [before.status, after.status];
  if (a.state !== b.state) return "state";
  if (a.baseRef !== b.baseRef) return "target branch";
  if (before.draft !== after.draft) return "draft flag";
  if (a.state === "merged" && b.state === "merged" && a.mergeCommitSha !== b.mergeCommitSha) return "merge commit";
  // The host works it out only after it is asked, so a result may follow "calculating".
  if (a.state === "open" && b.state === "open" && a.mergeability !== "calculating" && a.mergeability !== b.mergeability)
    return "mergeability";
  // A review that arrived in between takes its author off these lists, and the reviews read may not have it.
  const asked = (status: PrStatus) =>
    JSON.stringify([
      status.requestedReviewers.map((reviewer) => reviewer.accountId),
      status.requestedTeams.map((team) => team.teamId),
    ]);
  if (asked(a) !== asked(b)) return "list of requested reviews";
}

const changed = (what: string) =>
  fail({ kind: "conflict", resource: "pr", reason: `The ${what} changed during the read` });

export function prStatusReader(open: OpenReadSession) {
  const read = readWith(open);
  return async (repo: CodeHostRepo, n: number): Promise<CodeHostResult<PrStatus>> => {
    if (!isPositiveInt(n)) return invalid("prNumber");
    return read(repo, async (s, target) => {
      // This also teaches the session the address that GitHub puts into the links to further pages.
      const visibility = await fetchRepoVisibility(s, target.owner, target.name);
      if (visibility.status !== "known") return unavailable("Cannot verify repository");
      const before = await snapshot(s, target, n);
      if (!before.ok) return before;
      const reviews = await decidingReviews(s, n);
      if (!reviews.ok) return reviews;
      const after = await snapshot(s, target, n);
      if (!after.ok) return after;
      const [first, second] = [before.value.status, after.value.status];
      if (second.headSha !== first.headSha)
        return fail({
          kind: "precondition_failed",
          expected: first.headSha,
          actual: second.headSha,
          reason: "The head of the pull request moved while it was read",
        });
      const what = difference(before.value, after.value);
      if (what) return changed(what);
      // A dismissal changes nothing on the pull request, so only the reviews themselves show it.
      const again = await decidingReviews(s, n);
      if (!again.ok) return again;
      if (identityOf(again.value) !== identityOf(reviews.value)) return changed("list of deciding reviews");
      return ok({ ...second, reviewDecision: decisionOf(reviews.value) });
    });
  };
}
