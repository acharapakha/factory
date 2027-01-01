import type { Fence, LogicalTurn, TurnExecution, TurnExecutionResult, TurnLoss } from "@acharapakha/factory-contracts";
import {
  classifyRuntimeError,
  type TurnExecutionEvent,
  type TurnExecutionState,
  turnExecutionTransition,
} from "@acharapakha/factory-domain/runs";
import { ActivityFailure, ApplicationFailure, patched, TimeoutFailure } from "@temporalio/workflow";
import { type declaredCalls, failure, requireValid, workerShutdown } from "./io.ts";

function validateTurnLoss(value: unknown): value is TurnLoss {
  if (!value || typeof value !== "object") return false;
  return (
    "kind" in value &&
    typeof value.kind === "string" &&
    ["runtime_error", "process_killed", "heartbeat_lost", "timeout", "protocol_mismatch"].includes(value.kind) &&
    "errorClass" in value &&
    typeof value.errorClass === "string" &&
    ["transient", "auth", "adapter_incompatible", "fatal"].includes(value.errorClass) &&
    "submissionPhase" in value &&
    typeof value.submissionPhase === "string" &&
    ["before_input", "submitted", "unknown"].includes(value.submissionPhase) &&
    "reason" in value &&
    typeof value.reason === "string" &&
    /^[a-z][a-z0-9_]{0,63}$/.test(value.reason)
  );
}
export function turnLoss(error: unknown): TurnLoss | undefined {
  const cause = failure(error);
  const detail = cause instanceof ApplicationFailure && cause.type === "turn_lost" ? cause.details?.[0] : undefined;
  return validateTurnLoss(detail) ? detail : undefined;
}

/** Why control refused the text of the turn. The same stored data gets the same answer, so no retry can help. */
export function refusedText(error: unknown): "task_text_unsafe" | "task_text_unusable" | undefined {
  const cause = failure(error);
  if (
    !(error instanceof ActivityFailure) ||
    (error.activityType !== "messaging.bindBatch.v1" && error.activityType !== "messaging.present.v1") ||
    !(cause instanceof ApplicationFailure) ||
    (cause.type !== "invalid_request" && cause.type !== "access_denied")
  )
    return undefined;
  return cause.details?.[0] === "unsafe" ? "task_text_unsafe" : "task_text_unusable";
}
export type Completion = Extract<TurnExecutionResult, { variant: "completed" }>;
export class Turn {
  state: TurnExecutionState;
  batchId?: string;
  objectiveRef?: string;
  stagedPlan = false;
  // A fresh reservation has no host invocation until handoff.
  notLaunched = true;
  stoppedByFactory = false;
  reportedReason: string | undefined;
  constructor(turn: LogicalTurn, fence: Fence) {
    this.state = { tag: "binding_batch", turn, fence };
  }
  step(event: TurnExecutionEvent) {
    const next = turnExecutionTransition(this.state, event);
    requireValid(next.ok);
    this.state = next.value.state;
    return next.value.effects;
  }
  lose(error: unknown) {
    const cause = failure(error);
    const report = turnLoss(error);
    if (
      !report &&
      !(cause instanceof TimeoutFailure || (workerShutdown(error) && patched("recover-turn-on-worker-shutdown")))
    )
      throw error;
    const loss = classifyRuntimeError(report ?? { kind: "timeout" });
    this.stoppedByFactory = workerShutdown(error);
    this.reportedReason = report?.reason;
    this.notLaunched = !loss.inputPossiblySent;
    for (const type of loss.turnEvents) this.step({ type });
    return { ...loss, reason: report?.reason, scanDetail: report?.scanDetail };
  }

  async present(
    io: ReturnType<typeof declaredCalls>,
    interrupted: () => boolean,
    unfinished: boolean,
  ): Promise<TurnExecution | undefined> {
    const { turn: logicalTurn, fence } = this.state;
    const key = { logicalTurn, fence };
    const scan = await io.scanMailbox({ variant: "turn_start", ...key });
    if (interrupted()) return;
    const batch = await io.bindBatch({ ...key, ...(this.objectiveRef ? { objectiveRef: this.objectiveRef } : {}) });
    for (const refused of batch.refused) this.step({ type: "delivery_refused_by_policy", ...refused });
    if (interrupted() || batch.variant === "empty") return;
    const { batchId, objectiveRef } = batch;
    this.batchId = batchId;
    this.objectiveRef = objectiveRef;
    const shown = await io.present({ ...key, batchId });
    for (const refused of shown.refused) this.step({ type: "delivery_refused_by_policy", ...refused });
    if (interrupted() || shown.variant === "nothing_presented") return;
    if (shown.variant === "objective_only") requireValid(shown.objectiveRef === objectiveRef);
    else
      requireValid(
        batch.variant === "bound" && shown.presentedDeliveryIds.every((id) => batch.deliveryIds.includes(id)),
      );
    this.step({ type: "batch_bound", batchId });
    return {
      ...key,
      batchId,
      objectiveRef,
      turnContentDigest: shown.turnContentDigest,
      deliveryIds: shown.variant === "presented" ? shown.presentedDeliveryIds : [],
      possiblySeen: unfinished || batch.possiblySeen || (shown.variant === "objective_only" && shown.possiblySeen),
      abandonedStagedRequests: scan.abandonedStagedRequests,
    };
  }
}
