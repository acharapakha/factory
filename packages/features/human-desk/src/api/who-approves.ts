// Who may answer an approval, and which one. Programs and independent reviews have separate grants.
import { isDeepStrictEqual } from "node:util";
import type { ActorRef, ClientPrincipal } from "@acharapakha/factory-contracts";
import { checkedRules, criticalKind, matchProtected, mayPublish } from "@acharapakha/factory-domain/policy";
import { soleProviderForReview } from "@acharapakha/factory-domain/runs";
import type { Reads } from "@acharapakha/factory-platform-db";
import type { StoredApproval } from "./card.ts";
import { agentReview, markOf, storedMark } from "./mark.ts";

export type Role = "owner" | "program";

/** Whether this is a chat of the owner. It reads what waits and has no role, so nothing it sends can answer. */
export const readsFor = ({ actor, origin }: ClientPrincipal, owner: ActorRef): boolean =>
  origin === "chat" && actor.onBehalfOf === owner.actorId && actor.instanceId === owner.instanceId;

export function roleOf(principal: ClientPrincipal, owner: ActorRef, passthrough: boolean): Role | null {
  const { actor, origin, verifiedOwnerChannel } = principal;
  if (verifiedOwnerChannel) return isDeepStrictEqual(actor, owner) ? "owner" : null;
  const theirs = actor.onBehalfOf === owner.actorId && actor.instanceId === owner.instanceId;
  return passthrough && origin === "connector" && actor.kind === "client" && actor.via && theirs ? "program" : null;
}

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The gate carries withdrawals and uncertain history in the mark. A question may have opened since. */
export async function publicationApprovalHolds(read: Reads, stored: StoredApproval) {
  const { state, bundle, waiter } = stored;
  if (state.tag !== "pending" && state.tag !== "approved") return false;
  if (!bundle || waiter.kind !== "item" || state.scope.kind !== "gate" || state.scope.steps.length !== 2) return false;
  const kept = await storedMark(read, stored);
  if (!kept) return false;
  const actions = state.scope.steps.map(({ action }) => action);
  if (!mayPublish(kept.mark.hits, bundle.labels, actions).allowed) return false;
  // A clean mark can predate the search. Check the source covered by this approval, even on a repeat.
  const [operationKey, ...others] = new Set(state.scope.steps.map((step) => step.operationKey));
  if (!operationKey || others.length) return false;
  const effect = await read.effect({ operationKey });
  if (!effect || effect.bindingDigest !== stored.bindingDigest) return false;
  const { body } = effect;
  if (!record(body) || !record(body.source) || !record(body.source.published)) return false;
  const { privatePaths } = body.source.published;
  return (
    Array.isArray(privatePaths) && privatePaths.length === 0 && (await read.openQuestions(waiter.itemId)).length === 0
  );
}

/**
 * Whether the mark had every file that the project's paths name now. The owner can have added a path while the card was
 * open. Then the card doesn't name its reason, and the worker wouldn't ship what a program approved.
 */
async function coversPaths(
  read: Reads,
  { waiter, state }: StoredApproval,
  covered: readonly string[],
  paths: readonly string[],
) {
  if (!paths.length) return true;
  const [head, ...others] = new Set(state.scope.steps.map((step) => step.artifactRevision));
  const summary = head && !others.length ? await read.changeSummary(waiter.itemId, head) : null;
  if (!summary || summary.truncated) return false;
  const files = summary.files.map(({ path }) => path);
  return matchProtected(files, paths).every(({ path }) => covered.includes(path));
}

/**
 * The rules that a program has to name, or null when it may not answer. `paths` are those that the project calls critical
 * now. A return can be newer than the mark. An automatic return needs the comparison with the first failed head.
 */
async function programHits(
  read: Reads,
  stored: StoredApproval,
  paths: readonly string[],
  review?: Awaited<ReturnType<typeof agentReview>>,
) {
  if (stored.state.scope.kind !== "gate" || stored.waiter.kind !== "item" || stored.bundle?.labels.sensitive)
    return null;
  // Publishing alone is decided elsewhere. An answer here is about a merge.
  if (!stored.state.scope.steps.some(({ action }) => action === "merge")) return null;
  const { mark } = await markOf(read, stored, review);
  const kept = await storedMark(read, stored);
  if (!mark || !kept) return null;
  const { hits } = mark;
  const { projectPaths } = kept;
  if (hits.some(({ rule }) => criticalKind(rule) !== "check") || (hits.length && !projectPaths)) return null;
  if (!(await coversPaths(read, stored, projectPaths ?? [], paths))) return null;
  const history = await read.returns(stored.waiter.itemId);
  for (const { kind } of history) {
    if (kind === "automatic_return" && !hits.some(({ rule }) => rule === "changed_after_red_check")) return null;
    // The reviewer read the correction. Only its yes to exactly this change says that the mistake is gone.
    if (kind === "review_return" && (review ?? (await agentReview(read, stored))) !== "approve") return null;
  }
  if (history.some(({ kind, program }) => kind === "sent_back" && !program)) {
    // Only a yes to exactly this change, from a review that was given the owner's words, says that they were followed.
    if ((review ?? (await agentReview(read, stored))) !== "approve") return null;
    const { itemId } = stored.waiter;
    if ((await read.ownerReturn(itemId, await read.review(itemId, true))) !== "read") return null;
  }
  return hits.map(({ rule }) => rule);
}

export const programOffer = async (read: Reads, stored: StoredApproval, paths: readonly string[]) =>
  (await programHits(read, stored, paths)) !== null;

/** Unchanged for send-back and for every program that supplies no list. */
export const programMay = (paths: readonly string[]) => async (read: Reads, stored: StoredApproval) =>
  (await programHits(read, stored, paths))?.length === 0;

/**
 * Whether what a program approved is still what it was asked. An owner's word, question or return since then takes the
 * right away. So does a file that the project's paths name now and the approved mark didn't. The review that the
 * approval is bound to counts as it was given: that its runtime was withdrawn later says nothing about this change. A
 * newer review, or another answer, does.
 */
export async function programApprovalHolds(read: Reads, stored: StoredApproval, paths: readonly string[]) {
  const review = await agentReview(read, stored, undefined, true);
  return (await programHits(read, stored, paths, review)) !== null;
}

/** Only the attempts that actually ran establish independence. */
async function reviewAnswer(read: Reads, stored: StoredApproval, paths: readonly string[], given: boolean) {
  const review = await agentReview(read, stored, undefined, given);
  const reviewRunId = stored.bundle?.items.find(({ ref }) => ref.kind === "agent_review")?.ref.id;
  if (review !== "approve" || !reviewRunId) return null;
  const attempts = await read.itemAttemptUsage(stored.waiter.itemId);
  const completed = await read.review(stored.waiter.itemId, given);
  if (!completed) return null;
  const { other, traversalId } = completed;
  const providers = new Set<string>();
  for (const id of other ? [reviewRunId, other.runId] : [reviewRunId]) {
    const reviewers = attempts.filter(({ runId }) => runId === id);
    const provider = reviewers[0]?.provider;
    if (!provider || reviewers.some((attempt) => !attempt.review || attempt.provider !== provider)) return null;
    providers.add(provider);
  }
  // An earlier pass has left the route. What the attempt was started for still says whether it only read the change.
  const writers = attempts.filter(({ review }) => !review);
  if (!writers.length || writers.some((writer) => !writer.provider)) return null;
  const sameProvider = writers.some(({ provider }) => providers.has(provider));
  if (sameProvider) {
    const runtime = await read.stageRuntime(stored.waiter.itemId, traversalId);
    if (!runtime) return null;
    const release = await read.runtimeRelease(runtime.runtimeManifestRef);
    const settings = await read.settingsSnapshotByRef(runtime.settingsSnapshotRef);
    if (!release || !settings) return null;
    const sole = soleProviderForReview(
      release.manifest,
      settings.values,
      writers.map(({ provider }) => provider),
    );
    if (!sole || providers.size !== 1 || !providers.has(sole)) return null;
  }
  const rules = await programHits(read, stored, paths, review);
  return rules && { reviewRunId, rules: [...new Set(rules)], ...(sameProvider && { sameProvider }) };
}

/** Whether the review may answer now. `paths` are those that the project calls critical now. */
export const reviewMay = (paths: readonly string[]) => (read: Reads, stored: StoredApproval) =>
  reviewAnswer(read, stored, paths, false);

/** As for a program's approval: a runtime that was withdrawn since doesn't take back the review that was given. */
export const reviewApprovalHolds = async (read: Reads, stored: StoredApproval, paths: readonly string[]) =>
  (await reviewAnswer(read, stored, paths, true)) !== null;

/** Run before command admission and again under the approval lock. Never infer the list from the mark. */
export function programDecision(checked: readonly string[] | undefined, paths: readonly string[]) {
  if (checked === undefined) return programMay(paths);
  return async (read: Reads, stored: StoredApproval) => {
    const rules = await programHits(read, stored, paths);
    return rules && checkedRules(rules, checked) ? { rules, checked } : false;
  };
}

/** A program takes back only what it approved itself. */
export const programMayWithdraw = ({ actor }: ClientPrincipal, approver: ActorRef | null): boolean =>
  isDeepStrictEqual(approver, actor);
