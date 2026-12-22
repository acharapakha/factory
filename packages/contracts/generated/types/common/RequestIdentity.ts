import type { LogicalTurn } from "../common/LogicalTurn.ts";

/**
 * The identity of a request a turn publishes; the gateway allocates the slot and persists it before acknowledging.
 */
export interface RequestIdentity {
  logicalTurn: LogicalTurn;
  publicationSlot: number;
}
