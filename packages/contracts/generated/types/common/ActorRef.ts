import type { Id } from "../common/Id.ts";

/**
 * Who acted, derived from the authenticated context and never supplied by the caller. Delegation records the originating principal (onBehalfOf) and the intermediary (via) separately.
 */
export interface ActorRef {
  instanceId: Id;
  actorId: Id;
  kind: "human" | "client" | "run" | "connector" | "service" | "instance";
  onBehalfOf?: Id;
  via?: Id;
}
