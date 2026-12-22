import {
  type Fence,
  type HookSpec,
  type LeaseStatus,
  type LogicalTurn,
  type ResourceStatus,
  type TurnCommit,
  validateFence,
  validateHookSpec,
  validateLeaseStatus,
  validateLogicalTurn,
  validateResourceStatus,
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

export function aHookSpec(overrides: Overrides<HookSpec> = {}): HookSpec {
  return build(
    "HookSpec",
    validateHookSpec,
    {
      hookId: "resource.reset",
      executionSite: "control",
      targetRef: "resource-1",
      declaredReach: "project_active",
      triggersExecutor: false,
      shipping: false,
    },
    overrides,
  );
}

export function aLeaseStatus(overrides: Overrides<LeaseStatus> = {}): LeaseStatus {
  return build(
    "LeaseStatus",
    validateLeaseStatus,
    {
      leaseId: "lease-1",
      resourceIds: ["resource-1"],
      leaseGeneration: 1,
      state: "held_by_run",
      holderKind: "run",
      holderRunId: "run-1",
      itemId: "item-1",
      assignmentId: "assignment-1",
      accessHandleRef: "access-1",
      expiresAt: "2026-01-01T00:01:00.000Z",
      queueDepth: 0,
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
    overrides,
  );
}

export function aResourceStatus(overrides: Overrides<ResourceStatus> = {}): ResourceStatus {
  return build(
    "ResourceStatus",
    validateResourceStatus,
    {
      resourceId: "resource-1",
      name: "test-resource",
      kind: "test",
      capacity: 1,
      status: "active",
      activeLeaseCount: 0,
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
    overrides,
  );
}

/** Matching local turns in separate projects, with distinct canaries for isolation assertions. */
export function aProjectPair() {
  return [
    { turn: aLogicalTurn({ projectId: "10000000-0000-4000-8000-000000000001" }), canary: 1 },
    { turn: aLogicalTurn({ projectId: "20000000-0000-4000-8000-000000000002" }), canary: 2 },
  ] as const;
}
