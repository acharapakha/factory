import * as C from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import type { ProjectContext } from "../bindings.ts";
import * as sql from "../statements/observations.ts";
import { repository } from "./activity.ts";
import { invalid, superseded } from "./refusal.ts";
import { bytes, execution, key } from "./runs.ts";

interface Times {
  /** UTC milliseconds, using a monotonic duration for a host sample. */
  startMs: number;
  endMs: number;
}

export interface TurnTiming extends Times {
  logicalTurn: C.LogicalTurn;
  fence: C.Fence;
  toolMs: number;
  callCount: number;
  incomplete: boolean;
}

const isCounter = (value: number) => Number.isSafeInteger(value) && value >= 0;
const isInstant = (value: number) => isCounter(value) && value <= 8_640_000_000_000_000;

/** Keep a sample from the attempt that actually ran, even if its fence has since changed. */
export async function recordTurnTiming(ctx: ProjectContext, sample: TurnTiming): Promise<void> {
  const { logicalTurn, fence, startMs, endMs, toolMs, callCount, incomplete } = sample;
  if (
    !C.validateLogicalTurn(logicalTurn) ||
    logicalTurn.projectId !== ctx.projectId ||
    !C.validateFence(fence) ||
    !isInstant(startMs) ||
    !isInstant(endMs) ||
    !isCounter(toolMs) ||
    !isCounter(callCount) ||
    typeof incomplete !== "boolean"
  )
    invalid("turn timing");
  const turn = key(logicalTurn);
  const attempt = execution(fence);
  const lineage = JSON.stringify(fence);
  await repository(ctx).run(async (tx) => {
    if (!(await tx.query(sql.executedTurn, attempt[0], ...turn, lineage))[0]) superseded();
    await tx.query(
      sql.saveTurnTiming,
      ctx.projectId,
      ...attempt,
      ...turn,
      startMs,
      endMs,
      toolMs,
      callCount,
      incomplete || toolMs > endMs - startMs,
    );
  });
}

type ShipIdentity = { operationKey: C.Id; approvalId: C.Id };
export type WorkInterval = Times & { projectId: C.ProjectId; itemId: C.ItemId; traversalId: C.Id } & (
    | { kind: "slot"; fence: C.Fence; requestId: C.Id }
    | { kind: "preparation"; fence: C.Fence }
    | { kind: "run_turn"; fence: C.Fence; logicalTurnSeq: number }
    | ({ kind: "approval" } & ShipIdentity)
    | ({
        kind: "ci_pending" | "ci_missing" | "ci_failed" | "host_unavailable";
        stepId: C.Id;
        poll: number;
      } & ShipIdentity)
  );

function intervalIdentity(observation: WorkInterval): sql.IntervalIdentity {
  switch (observation.kind) {
    case "slot":
      if (!C.validateFence(observation.fence) || !C.validateId(observation.requestId)) invalid("slot timing");
      return [...execution(observation.fence), null, observation.requestId, null, null, null, null];
    case "preparation":
      if (!C.validateFence(observation.fence)) invalid("preparation timing");
      return [...execution(observation.fence), null, null, null, null, null, null];
    case "run_turn":
      if (!C.validateFence(observation.fence) || !C.validateTurnSeq(observation.logicalTurnSeq))
        invalid("dispatch timing");
      return [...execution(observation.fence), observation.logicalTurnSeq, null, null, null, null, null];
    case "approval":
      if (!C.validateId(observation.operationKey) || !C.validateId(observation.approvalId)) invalid("approval timing");
      return [null, null, null, null, null, observation.operationKey, observation.approvalId, null, null];
    case "ci_pending":
    case "ci_missing":
    case "ci_failed":
    case "host_unavailable":
      if (
        !C.validateId(observation.operationKey) ||
        !C.validateId(observation.approvalId) ||
        !C.validateId(observation.stepId) ||
        !isCounter(observation.poll)
      )
        invalid("ship timing");
      return [
        null,
        null,
        null,
        null,
        null,
        observation.operationKey,
        observation.approvalId,
        observation.stepId,
        observation.poll,
      ];
    default:
      return invalid("work interval kind");
  }
}

/** The identity is derived from the item, traversal and the factory's execution or shipping IDs. */
export async function recordWorkInterval(ctx: ProjectContext, observation: WorkInterval): Promise<void> {
  const { projectId, itemId, traversalId, kind, startMs, endMs } = observation;
  if (
    projectId !== ctx.projectId ||
    !C.validateItemId(itemId) ||
    !C.validateId(traversalId) ||
    !isInstant(startMs) ||
    !isInstant(endMs)
  )
    invalid("work interval");
  const identity = intervalIdentity(observation);
  const attempt =
    kind === "slot" || kind === "preparation" || kind === "run_turn" ? execution(observation.fence) : undefined;
  const turn =
    kind === "run_turn" ? ([observation.logicalTurnSeq, JSON.stringify(observation.fence)] as const) : undefined;
  // The outcome of a poll may conflict, but the poll's identity is the same.
  const observationKey = bytes(digest([itemId, traversalId, ...identity]));
  await repository(ctx).run(async (tx) => {
    if (!(await tx.query(sql.intervalItem, itemId))[0]) invalid("work interval");
    if (attempt) {
      const [assignment] = await tx.query(sql.intervalAttempt, ...attempt, itemId, traversalId);
      if (assignment === undefined || (kind !== "slot" && !assignment)) superseded();
      if (turn && (!assignment || !(await tx.query(sql.executedTurn, attempt[0], assignment, ...turn))[0]))
        superseded();
    }
    await tx.query(
      sql.saveWorkInterval,
      projectId,
      observationKey,
      itemId,
      traversalId,
      kind,
      startMs,
      endMs,
      endMs < startMs,
      ...identity,
    );
  });
}
