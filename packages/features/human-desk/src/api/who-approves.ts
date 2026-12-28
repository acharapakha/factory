// Who may answer an approval, and which one. Besides the owner that is a program with a login of its own, if the owner
// lets programs approve, and only while no rule calls the change critical.
import { isDeepStrictEqual } from "node:util";
import type { ActorRef, ApprovalScope, ClientPrincipal } from "@acharapakha/factory-contracts";
import type { Reads } from "@acharapakha/factory-platform-db";
import type { StoredApproval } from "./card.ts";
import { type Mark, markOf } from "./mark.ts";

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

/** A program answers for a merge only. A mark that is missing or belongs to something else is a reason to ask the owner. */
const programMayApprove = ({ kind }: Pick<ApprovalScope, "kind">, { state }: Mark): boolean =>
  kind === "gate" && state === "not_critical";

/**
 * The same for the approval as `read` finds it. The decision asks this again inside its own transaction. A change that
 * was sent back can be newer than the mark, so it is looked up each time.
 */
export const programMay = async (read: Reads, stored: StoredApproval): Promise<boolean> =>
  programMayApprove(stored.state.scope, await markOf(read, stored)) &&
  (await read.returns(stored.waiter.itemId)).every(({ program }) => program !== undefined);

/** A program takes back only what it approved itself. */
export const programMayWithdraw = ({ actor }: ClientPrincipal, approver: ActorRef | null): boolean =>
  isDeepStrictEqual(approver, actor);
