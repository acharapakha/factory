import type { Id } from "../common/Id.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * The result of session.RunWorkflow.v1: the run machine's final state. A stopped run is not final, so it is no outcome. Supersession with cause successor_started requires the distinct successorRunId confirmed by the owning WorkItemWorkflow. With cause failover_decided, omit successorRunId. The parent still owns starting the successor.
 */
export type RunOutcome =
  | {
      variant: "completed";
      runId: RunId;
      resultRef: Id;
    }
  | {
      variant: "failed";
      runId: RunId;
      cause: "recovery_exhausted" | "provision_failed" | "auth_isolation_unsupported";
    }
  | {
      variant: "superseded";
      runId: RunId;
      cause: "failover_decided" | "successor_started";
      successorRunId?: RunId;
    }
  | {
      variant: "cancelled";
      runId: RunId;
    };
