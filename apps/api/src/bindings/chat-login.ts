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
  "GetDeliveryOrder",
  "GetEntryEvidence",
  "GetHumanStep",
  "GetHumanStepDetails",
  "GetInbox",
  "GetItemRunSpend",
  "GetProjectCapabilities",
  "GetProjectSpend",
  "GetResearchResult",
  "GetResult",
  "GetSpend",
  "GetTicket",
  "GetTicketQueue",
  // GetRunOutput and GetWorkPath carry private agent text and stay with the verified owner.
  "GetWorkProgress",
  "GetWorkReason",
  "GetWorkReview",
  "GetWorkRuns",
  "GetWorkStatus",
  // A chat can show the choices. AnswerAsk stays with the verified owner.
  "GetWriterConversation",
  "GetWriterTalk",
  "ListHumanSteps",
  "ListInstanceProjects",
  "ListWork",
  "ListWorkWithTicketUrls",
]);

export const isChat = (caller: ActorRef | ClientPrincipal): boolean => "origin" in caller && caller.origin === "chat";

const TAKEOVER_OPERATIONS = new Set(["GetCapabilities", "GetProjectCapabilities", "GetCommand", "TakeOverWork"]);

/** Every request passes here once. A login of another kind is judged by the operation itself. */
export function mayCall(caller: ClientPrincipal, operationId: string): boolean {
  if (caller.origin === "takeover") return TAKEOVER_OPERATIONS.has(operationId);
  if (operationId === "TakeOverWork") return caller.verifiedOwnerChannel;
  return !isChat(caller) || ALLOWED.has(operationId);
}

type Database = Pick<ReturnType<typeof openRepositories>, "listProjects" | "resolveScope">;

/**
 * Opens what the owner owns to their chats, as a member, so storage still refuses what only the owner may write.
 * `owner` is asked each time, because the first login can come after the start.
 */
export function chatReach(db: Database, owner: () => Promise<ActorRef | undefined>): Database {
  return {
    resolveScope: async (caller, ref, sponsor) =>
      db.resolveScope(
        caller,
        ref,
        isChat(caller) || ("origin" in caller && caller.origin === "takeover") ? await owner() : sponsor,
      ),
    listProjects: async (caller) =>
      db.listProjects(caller, isChat(caller) || caller.origin === "takeover" ? await owner() : undefined),
  };
}
