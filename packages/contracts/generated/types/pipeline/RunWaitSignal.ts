import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * A run reports a wait change to its parent once per requestId. Match the live assignment, run and waitId before applying the event. Lease, approval, human step and linked outcomes come from their own dispatchers. A wake never grants access. at is when the wait changed, so that both sides measure the same time.
 */
export interface RunWaitSignal {
  projectId: ProjectId;
  itemId: ItemId;
  assignmentId: AssignmentId;
  runId: RunId;
  waitId: Id;
  requestId: Id;
  at?: Instant;
  event:
    | {
        variant: "slot_unavailable";
      }
    | {
        variant: "slots_granted";
      }
    | {
        variant: "ask_sent";
        askRef: Id;
      }
    | {
        variant: "answer";
      }
    | {
        variant: "no_answer";
      }
    | {
        variant: "binding_exhausted";
      }
    | {
        variant: "quota_reset";
      }
    | {
        variant: "failover_decided";
      }
    | {
        variant: "no_credential";
      }
    | {
        variant: "credential_provided";
      };
}
