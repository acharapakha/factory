// What a login for the owner's chats may do. An operation that isn't named here is refused, also one added later.
import type { ActorRef, ClientPrincipal } from "@acharapakha/factory-contracts";
import type { openRepositories } from "@acharapakha/factory-platform-db";

const ALLOWED: ReadonlySet<string> = new Set([
  // The only ones that write.
  "RequestProject",
  "SubmitIntake",
  // What the terminal program reads.
  "GetAdmission",
  "GetApproval",
  "GetApprovalMark",
  "GetCapabilities",
  "GetCommand",
  "GetEntryEvidence",
  "GetHumanStep",
  "GetHumanStepDetails",
  "GetInbox",
  "GetProjectCapabilities",
  "GetProjectSpend",
  "GetResearchResult",
  "GetResult",
  "GetSpend",
  "GetTicket",
  "GetTicketQueue",
  "GetWorkProgress",
  "GetWorkReason",
  "GetWorkReview",
  "GetWorkStatus",
  "GetWriterConversation",
  "GetWriterTalk",
  "ListHumanSteps",
  "ListInstanceProjects",
  "ListWork",
]);

export const isChat = (caller: ActorRef | ClientPrincipal): boolean => "origin" in caller && caller.origin === "chat";

/** Every request passes here once. A login of another kind is judged by the operation itself. */
export const mayCall = (caller: ClientPrincipal, operationId: string): boolean =>
  !isChat(caller) || ALLOWED.has(operationId);

type Database = Pick<ReturnType<typeof openRepositories>, "listProjects" | "resolveScope">;

/** Opens what `owner` owns to their chats, as a member, so storage still refuses what only the owner may write. */
export function chatReach(db: Database, owner: ActorRef | undefined): Database {
  const resolveScope: Database["resolveScope"] = (caller, ref, sponsor) =>
    db.resolveScope(caller, ref, isChat(caller) ? owner : sponsor);
  return {
    resolveScope,
    async listProjects(caller) {
      if (!isChat(caller)) return db.listProjects(caller);
      const found = await db.listProjects(caller, owner);
      const opened = await Promise.all(found.map(async (id) => (await resolveScope(caller, id)).ok));
      return found.filter((_, index) => opened[index]);
    },
  };
}
