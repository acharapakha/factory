import type { CommandId } from "../common/CommandId.ts";
import type { Id } from "../common/Id.ts";
import type { RequestIdentity } from "../common/RequestIdentity.ts";
import type { SystemMessageKind } from "../messaging/SystemMessageKind.ts";

/**
 * The logical identity of a message, independent of the run that presents it. A turn message is identified by its request (assignment-scoped, never run-scoped), a turnless owner submission by its principal scope and command, and a system message by its durable cause (the ask of a no_answer, the delivery of a redirect_notice) and kind, with a recipient scope where one cause can produce several notices. A repeated identity with a different input digest is an IDEMPOTENCY_CONFLICT.
 */
export type MessageIdentity =
  | {
      variant: "turn";
      requestIdentity: RequestIdentity;
    }
  | {
      variant: "owner";
      principalScope: Id;
      commandId: CommandId;
    }
  | {
      variant: "system";
      causeRef: Id;
      kind: SystemMessageKind;
      recipientScope?: Id;
    };
