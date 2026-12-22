import type { Digest } from "../common/Digest.ts";
import type { Fence } from "../common/Fence.ts";
import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { LogicalTurn } from "../common/LogicalTurn.ts";
import type { RequestIdentity } from "../common/RequestIdentity.ts";
import type { FailureObservations } from "../session/FailureObservations.ts";
import type { QuotaObservation } from "../usage/QuotaObservation.ts";

/**
 * The checked host result. Verify WIP or unchanged HEAD for a clone and forbid WIP without a workspace using the authenticated mount plan. Preserve the latest quota reading on either path. Report a lost turn as the turn_lost activity failure with TurnLoss details. An SDK timeout remains a timeout. Handle cancellation as an interrupt.
 */
export type TurnExecutionResult =
  | {
      variant: "completed";
      logicalTurn: LogicalTurn;
      fence: Fence;
      journalRef: Id;
      journalDigest: Digest;
      quotaObservation?: QuotaObservation;
      wipCommit?: string;
      consumedDeliveryIds: Id[];
      stagedRequests: RequestIdentity[];
      failureObservations: FailureObservations;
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
      quotaObservation?: QuotaObservation;
      wipCommit?: string;
    };
