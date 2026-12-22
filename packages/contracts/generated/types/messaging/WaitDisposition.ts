import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { SpawnRequestedSignal } from "../pipeline/SpawnRequestedSignal.ts";

/**
 * The committed ask state and the references needed to observe or resume it.
 */
export type WaitDisposition =
  | {
      variant: "open";
      askId: Id;
      target:
        | {
            variant: "agent";
            deadline: Instant;
            resolvedAssignmentId?: AssignmentId;
            spawnIntent?: SpawnRequestedSignal;
          }
        | {
            variant: "human";
            reminderRef: Id;
          };
    }
  | {
      variant: "held";
      askId: Id;
      target: {
        variant: "agent";
        deadline: Instant;
        resolvedAssignmentId?: AssignmentId;
        spawnIntent?: SpawnRequestedSignal;
      };
    }
  | {
      variant: "answered";
      askId: Id;
      answerMessageId: Id;
    }
  | {
      variant: "timed_out";
      askId: Id;
      noAnswerMessageId: Id;
      triggerId: Id;
    }
  | {
      variant: "bounced";
      askId: Id;
      noticeMessageId: Id;
    }
  | {
      variant: "cancelled";
      askId: Id;
      reason: "item_cancelled" | "assignment_cancelled" | "withdrawn_authority" | "failed_admission";
    };
