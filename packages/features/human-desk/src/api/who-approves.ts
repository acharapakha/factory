// Who may answer an approval, and which one. Programs and independent reviews have separate grants.
import { isDeepStrictEqual } from "node:util";
import type { ActorRef, ClientPrincipal } from "@acharapakha/factory-contracts";
import { checkedRules, criticalKind } from "@acharapakha/factory-domain/policy";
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

/** A return can be newer than the mark. An automatic return needs the comparison with the first failed head. */
async function programHits(read: Reads, stored: StoredApproval) {
  if (stored.state.scope.kind !== "gate" || stored.waiter.kind !== "item" || stored.bundle?.labels.sensitive)
    return null;
  const { mark } = await markOf(read, stored);
  const kept = await storedMark(read, stored);
  if (!mark || !kept) return null;
  const { hits } = mark;
  const { projectPaths } = kept;
  if (hits.some(({ rule }) => criticalKind(rule) !== "check") || (hits.length && !projectPaths)) return null;
  const history = await read.returns(stored.waiter.itemId);
  if (
    history.some(({ kind, program }) =>
      kind === "automatic_return" ? !hits.some(({ rule }) => rule === "changed_after_red_check") : !program,
    )
  )
    return null;
  return { rules: hits.map(({ rule }) => rule), projectPaths: projectPaths ?? [] };
}

export const programOffer = async (read: Reads, stored: StoredApproval) => (await programHits(read, stored)) !== null;

/** Unchanged for send-back and for every program that supplies no list. */
export const programMay = async (read: Reads, stored: StoredApproval) =>
  (await programHits(read, stored))?.rules.length === 0;

/**
 * Whether what a program approved is still what it was asked. An owner's word, question or return since then takes the
 * right away. So does a file that the project's paths name now and the approved mark didn't. `named` are those files.
 */
export async function programApprovalHolds(read: Reads, stored: StoredApproval, named: readonly string[]) {
  const covered = await programHits(read, stored);
  return covered !== null && named.every((path) => covered.projectPaths.includes(path));
}

/** Scheduling may allow the same provider. Only the attempts that actually ran establish independence. */
export async function reviewMay(read: Reads, stored: StoredApproval) {
  if ((await agentReview(read, stored)) !== "approve") return null;
  const reviewRunId = stored.bundle?.items.find(({ ref }) => ref.kind === "agent_review")?.ref.id;
  if (!reviewRunId) return null;
  const attempts = await read.itemAttemptUsage(stored.waiter.itemId);
  const reviewers = attempts.filter(({ runId }) => runId === reviewRunId);
  const provider = reviewers[0]?.provider;
  if (!provider || reviewers.some((attempt) => !attempt.review || attempt.provider !== provider)) return null;
  // An earlier pass has left the route. What the attempt was started for still says whether it only read the change.
  const writers = attempts.filter(({ review }) => !review);
  if (!writers.length || writers.some((writer) => !writer.provider || writer.provider === provider)) return null;
  const covered = await programHits(read, stored);
  return covered && { reviewRunId, rules: [...new Set(covered.rules)] };
}

export async function reviewApprovalHolds(read: Reads, stored: StoredApproval, named: readonly string[]) {
  return (await reviewMay(read, stored)) !== null && programApprovalHolds(read, stored, named);
}

/** Run before command admission and again under the approval lock. Never infer the list from the mark. */
export function programDecision(checked: readonly string[] | undefined) {
  if (checked === undefined) return programMay;
  return async (read: Reads, stored: StoredApproval) => {
    const rules = (await programHits(read, stored))?.rules;
    return rules && checkedRules(rules, checked) ? { rules, checked } : false;
  };
}

/** A program takes back only what it approved itself. */
export const programMayWithdraw = ({ actor }: ClientPrincipal, approver: ActorRef | null): boolean =>
  isDeepStrictEqual(approver, actor);
