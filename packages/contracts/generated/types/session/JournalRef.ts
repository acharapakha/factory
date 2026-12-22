import type { Digest } from "../common/Digest.ts";
import type { Fence } from "../common/Fence.ts";
import type { Id } from "../common/Id.ts";
import type { LogicalTurn } from "../common/LogicalTurn.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";
import type { TurnExecutionResult } from "../session/TurnExecutionResult.ts";
import type { TurnLoss } from "../session/TurnLoss.ts";

/**
 * A found turn journal includes its original fence, batch and phase, a resume reference when confirmed and the checked projection for a sealed completion or limit. The envelope supplies the digest. Evidence journals carry no turn execution details.
 */
export type JournalRef =
  | {
      variant: "found";
      kind: "turn" | "evidence";
      projectId: ProjectId;
      runId: RunId;
      logicalTurn?: LogicalTurn;
      fence?: Fence;
      batchId?: Id;
      phase?: "started" | "completed" | "limit_hit" | "lost";
      resumeRef?: Id;
      loss?: TurnLoss;
      result?: TurnExecutionResult;
      journalId: Id;
      digest: Digest;
    }
  | {
      variant: "missing";
      kind: "turn" | "evidence";
      projectId: ProjectId;
      runId: RunId;
      logicalTurn?: LogicalTurn;
    };
