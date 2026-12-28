import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";
import type { StageRuntime } from "../releases/StageRuntime.ts";

/**
 * Request either an exact provider and profileId or the role whose binding to resolve. Control checks the request against the recorded assignment and runtime selection. A successor identifies its predecessor. Allocate fresh attempt and session IDs deterministically in workflow history. A native resume keeps the original session ID. This contract does not authorize native transfer across runs. Such a transfer requires a verified predecessor link. Without one, use fresh failover. In a stage with a time limit, askUntil is when an open question to the owner has to end, so that time is left to use the answer. With quotaWaitExtends, the stage's limit leaves out the time that the run waits for a provider's quota before its first turn. The run then tells its item when such a wait begins and ends, and moves askUntil by its length. The wait for a slot, for a runtime or for a provider that is down isn't one.
 */
export interface RunStart {
  projectId: ProjectId;
  itemId: ItemId;
  traversalId: Id;
  assignmentId: AssignmentId;
  runId: RunId;
  role?: string;
  provider?: string;
  profileId?: Id;
  roleMode: "default" | "code" | "web";
  purpose: "standard" | "released_question" | "check_in_validator";
  stageRuntime: StageRuntime;
  askUntil?: Instant;
  quotaWaitExtends?: true;
  predecessor?: {
    runId: RunId;
    reason: "redirect" | "failover" | "revoke" | "resume";
  };
  /**
   * Identifies a run started for a published delegation in this traversal: a helper for one part, a closing run after all parts ended, or a writer continuing alone after a refusal.
   */
  delegation?:
    | {
        variant: "helper";
        parentRunId: RunId;
        partIndex: number;
      }
    | {
        variant: "closing";
        parentRunId: RunId;
      }
    | {
        variant: "alone";
        parentRunId: RunId;
      };
}
