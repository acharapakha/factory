// Test-only workflow bundle entry: exports the real WorkItemWorkflow alongside lightweight child
// stubs for session.RunWorkflow.v1 and humanDesk.HumanStepWorkflow.v1 (which other tickets own).

import type {
  HumanStepStart,
  HumanStepWithdrawnSignal,
  RunCancelSignal,
  RunFence,
  RunOutcome,
  RunStart,
  RunStopSignal,
  VerifiedHumanOutcome,
} from "@acharapakha/factory-contracts";
import { condition, defineSignal, setHandler, sleep } from "@temporalio/workflow";

export { WorkItemWorkflow } from "../src/workflows/index.ts";

/**
 * Stub for session.RunWorkflow.v1 used only in black-box WorkItemWorkflow tests.
 * Behavior is controlled by `input.profileId` prefix:
 * - "wait-cancel": waits until cancelled or fenced
 * - "slow": sleeps briefly so concurrent fan-out tasks overlap
 * - default: completes immediately with a deterministic resultRef
 */
async function stubRunWorkflow(input: RunStart): Promise<RunOutcome> {
  let cancelled = false;
  let fenced = false;

  setHandler(defineSignal<[RunCancelSignal]>("session.runCancelled.v1"), () => {
    cancelled = true;
  });
  setHandler(defineSignal<[RunFence]>("session.runFenced.v1"), () => {
    fenced = true;
  });
  setHandler(defineSignal<[RunStopSignal]>("session.stopAuthorized.v1"), () => {
    cancelled = true;
  });

  if (input.profileId === "wait-cancel") {
    await condition(() => cancelled || fenced);
    return { variant: "cancelled", runId: input.runId };
  }

  if (input.profileId === "slow") {
    await sleep(50);
  }

  return {
    variant: "completed",
    runId: input.runId,
    resultRef: `res_${input.assignmentId}`,
  };
}

/**
 * Stub for humanDesk.HumanStepWorkflow.v1 used only in black-box WorkItemWorkflow tests.
 * Waits until withdrawn or cancelled.
 */
async function stubHumanStepWorkflow(input: HumanStepStart): Promise<VerifiedHumanOutcome> {
  let withdrawn = false;
  setHandler(defineSignal<[HumanStepWithdrawnSignal]>("humanDesk.stepWithdrawn.v1"), () => {
    withdrawn = true;
  });
  await condition(() => withdrawn);
  return {
    variant: "cancelled",
    stepId: input.stepId,
    reason: "item_cancelled",
  };
}

export { stubHumanStepWorkflow as "humanDesk.HumanStepWorkflow.v1", stubRunWorkflow as "session.RunWorkflow.v1" };
