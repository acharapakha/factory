import type { CommandDecline } from "../commands/CommandDecline.ts";
import type { CommandDisposition } from "../commands/CommandDisposition.ts";
import type { ActorRef } from "../common/ActorRef.ts";
import type { Causation } from "../common/Causation.ts";
import type { CommandId } from "../common/CommandId.ts";
import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { Ref } from "../common/Ref.ts";

/**
 * The stored disposition of an accepted project command, read with GET /commands/{commandId} or followed on the event stream. Its key is (instanceId, projectId, principalScopeId, commandId); the commandKey derived from that whole key (./digest commandKey) is the command's delivery identity, never the bare commandId. normalizedInputDigest is over { operationName, target, preconditions, payload } after defaults, without transport details, credentials, trace headers or retry counters. A declined receipt records why and the permitted recovery in decline, and only a declined one does; it has no resultingRef (rule receipt-disposition).
 */
export interface CommandReceipt {
  instanceId: Id;
  projectId: ProjectId;
  commandId: CommandId;
  principalScopeId: Id;
  operationName: string;
  normalizedInputDigest: Digest;
  originalSchemaId: string;
  actor: ActorRef;
  acceptedAt: Instant;
  disposition: CommandDisposition;
  decline?: CommandDecline;
  resultingRef?: Ref;
  causation: Causation;
  servingBuild: Id;
}
