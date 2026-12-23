// Who may answer an approval, and which one. Besides the owner that is a program with a login of its own, if the owner
// lets programs approve, and only while no rule calls the change critical.
import { isDeepStrictEqual } from "node:util";
import type { ActorRef, ApprovalScope, ClientPrincipal } from "@acharapakha/factory-contracts";
import type { Mark } from "./mark.ts";

export type Role = "owner" | "program";

export function roleOf(principal: ClientPrincipal, owner: ActorRef, passthrough: boolean): Role | null {
  const { actor, origin, verifiedOwnerChannel } = principal;
  if (verifiedOwnerChannel) return isDeepStrictEqual(actor, owner) ? "owner" : null;
  const theirs = actor.onBehalfOf === owner.actorId && actor.instanceId === owner.instanceId;
  return passthrough && origin === "connector" && actor.kind === "client" && actor.via && theirs ? "program" : null;
}

/** A program answers for a merge only. A mark that is missing or belongs to something else is a reason to ask the owner. */
export const programMayApprove = ({ kind }: Pick<ApprovalScope, "kind">, { state }: Mark): boolean =>
  kind === "gate" && state === "not_critical";

/** A program takes back only what it approved itself. */
export const programMayWithdraw = ({ actor }: ClientPrincipal, approver: ActorRef | null): boolean =>
  isDeepStrictEqual(approver, actor);
