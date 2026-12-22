import {
  type Fence,
  type LogicalTurn,
  type TurnCommit,
  validateFence,
  validateLogicalTurn,
  validateTurnCommit,
} from "@acharapakha/factory-contracts";
import { build, type Overrides } from "./build.ts";

export type { Overrides } from "./build.ts";

/** A fence at generation 1 of attempt `attempt-1` of run `run-1`. */
export function aFence(overrides: Overrides<Fence> = {}): Fence {
  return build("Fence", validateFence, { runId: "run-1", attemptId: "attempt-1", generation: 1 }, overrides);
}

/** The first logical turn of assignment `assignment-1` in project `project-1`. */
export function aLogicalTurn(overrides: Overrides<LogicalTurn> = {}): LogicalTurn {
  return build(
    "LogicalTurn",
    validateLogicalTurn,
    { projectId: "project-1", assignmentId: "assignment-1", logicalTurnSeq: 1 },
    overrides,
  );
}

/**
 * The checkpoint command of `aLogicalTurn()` under `aFence()`, which consumed no delivery and
 * staged nothing: what `session.commitTurn` receives for a finished turn.
 */
export function aTurnCommit(overrides: Overrides<TurnCommit> = {}): TurnCommit {
  return build(
    "TurnCommit",
    validateTurnCommit,
    {
      logicalTurn: aLogicalTurn(),
      fence: aFence(),
      checkpointId: "checkpoint-1",
      consumedDeliveryIds: [],
      stagedRequestIds: [],
      journalRef: "journal-1",
      evidenceIds: [],
      outcomeRef: "outcome-1",
    },
    overrides,
  );
}
