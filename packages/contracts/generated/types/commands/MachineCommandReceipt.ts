import type { CommandDecline } from "../commands/CommandDecline.ts";
import type { CommandDisposition } from "../commands/CommandDisposition.ts";
import type { ActorRef } from "../common/ActorRef.ts";
import type { Causation } from "../common/Causation.ts";
import type { CommandId } from "../common/CommandId.ts";
import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";

/**
 * The stored disposition of an accepted machine command, in a global namespace separate from project receipts. Its key is (instanceId, principalScopeId, commandId); the target machine is part of the normalized input digest, so reusing the key for another target conflicts. Content-free (lint content-free-machine): the request body and any citation are referenced from an authorized tenant, and resultingRef is the resulting operation or workflow as an identifier. A declined receipt records why and the permitted recovery in decline, and only a declined one does; it has no resultingRef (rule receipt-disposition).
 */
export interface MachineCommandReceipt {
  instanceId: Id;
  commandId: CommandId;
  principalScopeId: Id;
  operationName: string;
  normalizedInputDigest: Digest;
  originalSchemaId: string;
  actorRef: ActorRef;
  acceptedAt: Instant;
  disposition: CommandDisposition;
  decline?: CommandDecline;
  resultingRef?: Id;
  causationRef: Causation;
  servingBuild: Id;
}
