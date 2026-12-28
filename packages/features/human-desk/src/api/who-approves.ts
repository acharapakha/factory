// Who may answer an approval, and which one. Programs and independent reviews have separate grants.
import { isDeepStrictEqual } from "node:util";
import type { ActorRef, ClientPrincipal } from "@acharapakha/factory-contracts";
import { type CriticalHit, checkedRules, criticalKind } from "@acharapakha/factory-domain/policy";
import type { Reads } from "@acharapakha/factory-platform-db";
import type { StoredApproval } from "./card.ts";
import { agentReview, markOf } from "./mark.ts";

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
async function programHits(read: Reads, stored: StoredApproval): Promise<readonly Omit<CriticalHit, "kind">[] | null> {
  if (stored.state.scope.kind !== "gate" || stored.waiter.kind !== "item") return null;
  const { mark } = await markOf(read, stored);
  if (!mark || stored.bundle?.labels.sensitive) return null;
  const { hits } = mark;
  // An older mark holds an objection without its codes. It could be about private text.
  if (
    hits.some(
      ({ rule, subjectCount }) => criticalKind(rule) !== "check" || (rule === "review_objection" && !subjectCount),
    )
  )
    return null;
  const history = await read.returns(stored.waiter.itemId);
  if (
    history.some(({ kind, program }) =>
      kind === "automatic_return" ? !hits.some(({ rule }) => rule === "changed_after_red_check") : !program,
    )
  )
    return null;
  return hits;
}

export const programOffer = async (read: Reads, stored: StoredApproval) => (await programHits(read, stored)) !== null;

/** Unchanged for send-back and for every program that supplies no list. */
export const programMay = async (read: Reads, stored: StoredApproval) =>
  (await programHits(read, stored))?.length === 0;

/**
 * Whether what a program approved is still what it was asked. An owner's word, question or return since then takes the
 * right away. So does a file that the project's paths name now and the approved mark didn't. `named` are those files.
 */
export async function programApprovalHolds(read: Reads, stored: StoredApproval, named: readonly string[]) {
  const hits = await programHits(read, stored);
  if (!hits || !named.length) return hits !== null;
  const { subjects = [], subjectCount = 0 } = hits.find(({ rule }) => rule === "project_path") ?? {};
  // The mark keeps the first subjects and their number.
  return subjectCount > subjects.length
    ? named.length <= subjectCount && subjects.every((path) => named.includes(path))
    : named.every((path) => subjects.includes(path));
}

/** Scheduling may allow the same provider. Only the attempts that actually ran establish independence. */
export async function reviewMay(read: Reads, stored: StoredApproval) {
  if ((await agentReview(read, stored)) !== "approve") return null;
  const reviewRunId = stored.bundle?.items.find(({ ref }) => ref.kind === "agent_review")?.ref.id;
  if (!reviewRunId) return null;
  const attempts = await read.itemAttemptUsage(stored.waiter.itemId);
  const reviewers = attempts.filter(({ runId }) => runId === reviewRunId);
  const provider = reviewers[0]?.provider;
  if (!provider || reviewers.some((attempt) => attempt.provider !== provider)) return null;
  // A null stageId is an earlier pass. We can't tell it was a review, so it counts as a writer's attempt.
  const writers = attempts.filter(({ stageId }) => stageId !== "review");
  if (!writers.length || writers.some((writer) => !writer.provider || writer.provider === provider)) return null;
  const hits = await programHits(read, stored);
  return hits && { reviewRunId, rules: [...new Set(hits.map(({ rule }) => rule))] };
}

export async function reviewApprovalHolds(read: Reads, stored: StoredApproval, named: readonly string[]) {
  return (await reviewMay(read, stored)) !== null && programApprovalHolds(read, stored, named);
}

/** Run before command admission and again under the approval lock. Never infer the list from the mark. */
export function programDecision(checked: readonly string[] | undefined) {
  if (checked === undefined) return programMay;
  return async (read: Reads, stored: StoredApproval) => {
    const rules = (await programHits(read, stored))?.map(({ rule }) => rule);
    return rules && checkedRules(rules, checked) ? { rules, checked } : false;
  };
}

/** A program takes back only what it approved itself. */
export const programMayWithdraw = ({ actor }: ClientPrincipal, approver: ActorRef | null): boolean =>
  isDeepStrictEqual(approver, actor);
