import type { Id } from "../common/Id.ts";

/**
 * Signal session.stopAuthorized.v1: stop the receiving run immediately through the control channel.
 */
export interface RunStopSignal {
  reason: string;
  causeRef?: Id;
}
