import type { ActorRef } from "../common/ActorRef.ts";
import type { Destination } from "../common/Destination.ts";
import type { Fence } from "../common/Fence.ts";
import type { Id } from "../common/Id.ts";
import type { Labels } from "../common/Labels.ts";
import type { Scope } from "../common/Scope.ts";

/**
 * The authority a request runs under, derived from the authenticated context and never supplied by the caller: who, in what scope and fence, with which labels, under which policy revision, towards which destination.
 */
export interface AuthorityContext {
  actor: ActorRef;
  scope: Scope;
  fence?: Fence;
  effectiveAccessRef: Id;
  authorityCeilingRef?: Id;
  labels: Labels;
  policyRevision: Id;
  destination: Destination;
}
