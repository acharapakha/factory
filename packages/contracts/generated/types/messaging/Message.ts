import type { Content } from "../../../src/generics.ts";
import type { ActorRef } from "../common/ActorRef.ts";
import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { Ref } from "../common/Ref.ts";
import type { MessageIdentity } from "../messaging/MessageIdentity.ts";
import type { MessageKind } from "../messaging/MessageKind.ts";
import type { TypedMessageBody } from "../messaging/TypedMessageBody.ts";

/**
 * A posted message. Its kind and sender match its identity (a run speaks only through a turn identity, the owner from a human or client session, and only the platform sends a system kind, whose cause is the body's ask or delivery; a steer or human step report comes only under an owner identity, and a relay is only from.via: rule message-identity) and its body (rule message-body-kind). Its body's labels keep the labels and sources of every artifact it references (rule message-labels-retained). An agent-addressed question has an absolute ask deadline, and only a question has one (rule ask-deadline). The whole message, including every reference, belongs to its project (rule ref-in-project).
 */
export interface Message {
  projectId: ProjectId;
  messageId: Id;
  identity: MessageIdentity;
  pipelineId: Id;
  sequence: number;
  from: ActorRef;
  address: "role" | "run" | "pipeline" | "human";
  targetRef?: Id;
  resolvedAssignmentIds: AssignmentId[];
  kind: MessageKind;
  body: Content<TypedMessageBody, "urn:factory:messaging:TypedMessageBody:1">;
  correlationId: Id;
  replyTo?: Id;
  ask_deadline?: Instant;
  artifactRefs: Ref[];
  independenceScope?: Id;
  createdAt: Instant;
}
