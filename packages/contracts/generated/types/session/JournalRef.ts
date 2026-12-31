import type { Digest } from "../common/Digest.ts";
import type { Fence } from "../common/Fence.ts";
import type { Id } from "../common/Id.ts";
import type { LogicalTurn } from "../common/LogicalTurn.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";
import type { TurnExecutionResult } from "../session/TurnExecutionResult.ts";
import type { TurnLoss } from "../session/TurnLoss.ts";

/**
 * A found turn journal includes its original fence, batch and phase, a resume reference when confirmed and the checked projection for a sealed completion or limit. The envelope supplies the digest. A missing journal still identifies the requested turn. For a missing or started journal, stoppedByFactory reports the original attempt's stop marker separately from the sealed record.
 */
export type JournalRef =
  | {
      variant: "found";
      projectId: ProjectId;
      runId: RunId;
      logicalTurn: LogicalTurn;
      fence: Fence;
      batchId: Id;
      phase: "started" | "completed" | "limit_hit" | "lost";
      stoppedByFactory?: true;
      resumeRef?: Id;
      loss?: TurnLoss;
      result?: TurnExecutionResult;
      journalId: Id;
      digest: Digest;
    }
  | {
      variant: "missing";
      stoppedByFactory?: true;
      projectId: ProjectId;
      runId: RunId;
      logicalTurn: LogicalTurn;
    };
