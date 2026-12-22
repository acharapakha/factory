import type { Id } from "../common/Id.ts";

/**
 * Signal session.runCancelled.v1: cancel the receiving run immediately and abandon its active logical turn.
 */
export interface RunCancelSignal {
  reason: string;
  causeRef?: Id;
}
