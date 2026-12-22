import type { ActorRef } from "../common/ActorRef.ts";
import type { CommandId } from "../common/CommandId.ts";
import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { Labels } from "../common/Labels.ts";

/**
 * An immutable verbatim text record captured before interpretation: an owner message from an authenticated owner channel (owner_verbatim), or third-party and pasted text (quoted_third_party). textDigest is the SHA-256 digest of the UTF-8 bytes of text, which carries no NUL character.
 */
export interface Citation {
  citationId: Id;
  /**
   * The project the citation belongs to, or the reserved _instance tenant for machine-scope citations.
   */
  projectId: string;
  kind: "owner_verbatim" | "quoted_third_party";
  channel: string;
  text: string;
  textDigest: Digest;
  itemId?: ItemId;
  commandId?: CommandId;
  quotedIn?: Id;
  receivedAt: Instant;
  actor: ActorRef;
  labels: Labels;
  provenanceRef: Id;
}
