import type { Id } from "../common/Id.ts";

/**
 * The signal session.runFenced.v1: fence the receiving run because its release was revoked, its run was contained, or its binding was removed with stop_now. The workflow ID names the run; causeRef names the revocation, containment or settings change.
 */
export interface RunFence {
  reason: "revoked" | "contained" | "binding_removed";
  causeRef?: Id;
}
