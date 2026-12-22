import type { Content } from "../../../src/generics.ts";
import type { ActorRef } from "../common/ActorRef.ts";
import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { DeliveryView } from "../human-desk/DeliveryView.ts";
import type { DeskAction } from "../human-desk/DeskAction.ts";
import type { DeskBody } from "../human-desk/DeskBody.ts";
import type { DeskLink } from "../human-desk/DeskLink.ts";
import type { DeskThread } from "../human-desk/DeskThread.ts";

/**
 * One correlated entry. The authorized detail read always includes its body inline. An inline approval identifies this entry and revision.
 */
export interface DeskEntry {
  projectId: ProjectId;
  entryId: Id;
  revision: Id;
  createdAt: Instant;
  updatedAt: Instant;
  actor: ActorRef;
  thread?: DeskThread;
  correlationId: Id;
  replyTo?: Id;
  body: Content<DeskBody, "urn:factory:human-desk:DeskBody:1">;
  links: DeskLink[];
  actions: DeskAction[];
  delivery: DeliveryView[];
}
