import type { Content } from "../../../src/generics.ts";
import type { ActorRef } from "../common/ActorRef.ts";
import type { Id } from "../common/Id.ts";
import type { Ref } from "../common/Ref.ts";
import type { MessageKind } from "../messaging/MessageKind.ts";
import type { TypedMessageBody } from "../messaging/TypedMessageBody.ts";

/**
 * A page of mailbox deliveries visible to the caller, newest first, with a cursor if more are available.
 */
export interface DeliveryPage {
  /**
   * @maxItems 50
   */
  items: {
    deliveryId: Id;
    messageId: Id;
    sequence: number;
    from: ActorRef;
    kind: MessageKind;
    body: Content<TypedMessageBody, "urn:factory:messaging:TypedMessageBody:1">;
    correlationId: Id;
    replyTo?: Id;
    artifactRefs: Ref[];
    possibly_seen: boolean;
  }[];
  nextCursor?: string;
}
