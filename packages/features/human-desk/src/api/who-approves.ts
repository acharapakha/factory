// Who may answer an approval, and which one. Besides the owner that is a program with a login of its own, if the owner
// lets programs approve, and only when every required check has been acknowledged.
import { isDeepStrictEqual } from "node:util";
import type { ActorRef, ClientPrincipal } from "@acharapakha/factory-contracts";
import { checkedRules, criticalKind } from "@acharapakha/factory-domain/policy";
import type { Reads } from "@acharapakha/factory-platform-db";
import type { StoredApproval } from "./card.ts";
import { markOf } from "./mark.ts";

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
async function programRules(read: Reads, stored: StoredApproval) {
  if (stored.state.scope.kind !== "gate" || stored.waiter.kind !== "item") return null;
  const { mark } = await markOf(read, stored);
  if (!mark || stored.bundle?.labels.sensitive) return null;
  const rules = mark.hits.map(({ rule }) => rule);
  if (rules.some((rule) => criticalKind(rule) !== "check")) return null;
  const history = await read.returns(stored.waiter.itemId);
  if (
    history.some(({ kind, program }) =>
      kind === "automatic_return" ? !rules.includes("changed_after_red_check") : !program,
    )
  )
    return null;
  return rules;
}

export const programOffer = async (read: Reads, stored: StoredApproval) => (await programRules(read, stored)) !== null;

/** Unchanged for send-back and for every program that supplies no list. */
export const programMay = async (read: Reads, stored: StoredApproval) =>
  (await programRules(read, stored))?.length === 0;

/** Run before command admission and again under the approval lock. Never infer the list from the mark. */
export function programDecision(checked: readonly string[] | undefined) {
  if (checked === undefined) return programMay;
  return async (read: Reads, stored: StoredApproval) => {
    const rules = await programRules(read, stored);
    return rules && checkedRules(rules, checked) ? { rules, checked } : false;
  };
}

/** A program takes back only what it approved itself. */
export const programMayWithdraw = ({ actor }: ClientPrincipal, approver: ActorRef | null): boolean =>
  isDeepStrictEqual(approver, actor);
