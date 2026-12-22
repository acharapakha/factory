import type { Digest } from "../common/Digest.ts";
import type { Fence } from "../common/Fence.ts";
import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { LogicalTurn } from "../common/LogicalTurn.ts";
import type { RequestIdentity } from "../common/RequestIdentity.ts";

/**
 * The result of session.runTurn.v1 (host): a completed turn, with its journal digest, work-in-progress commit, consumed deliveries, staged requests and outcome; or a rate or quota limit hit. A lost turn is an activity failure, not a result.
 */
export type TurnExecutionResult =
  | {
      variant: "completed";
      logicalTurn: LogicalTurn;
      fence: Fence;
      journalRef: Id;
      journalDigest: Digest;
      wipCommit: string;
      consumedDeliveryIds: Id[];
      stagedRequests: RequestIdentity[];
      stopReason: "end" | "waiting" | "max_steps";
      turnOutcome: "continue" | "waiting_for" | "approval_requested" | "result";
      usageRef: Id;
    }
  | {
      variant: "limit_hit";
      logicalTurn: LogicalTurn;
      fence: Fence;
      kind: "rate" | "quota";
      resetsAt?: Instant;
      wipCommit?: string;
    };
