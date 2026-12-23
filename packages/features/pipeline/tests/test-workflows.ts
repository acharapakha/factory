// The test worker's workflows: the real WorkItemWorkflow, and stand-ins for the two children other packages own.

import type {
  CheckInGateSignal,
  HumanStepStart,
  HumanStepWithdrawnSignal,
  RunCommandSignal,
  RunOutcome,
  RunStart,
  VerifiedHumanOutcome,
} from "@acharapakha/factory-contracts";
import { ApplicationFailure, condition, defineSignal, setHandler } from "@temporalio/workflow";

export { WorkItemWorkflow } from "../src/workflows/index.ts";

/** Sent by a test to a `held` run or an open step to let it finish. */
const finish = defineSignal("test.finish");

/**
 * `profileId` picks the behaviour: `held` runs until told, `checks_in` until its check-in is released, `gives_up` and
 * `breaks` fail, `lingers` runs until told even when it is cancelled, `moves` needs another provider, `shows` met a
 * protected value, `shows_late` and `unchecked` say so only when they are cancelled, any other completes.
 */
async function run({ runId, profileId, assignmentId }: RunStart): Promise<RunOutcome> {
  let told: "finish" | "cancel" | null = null;
  setHandler(defineSignal<[RunCommandSignal]>("session.runCommand.v1"), ({ kind }) => {
    if (kind === "cancel") told = "cancel";
  });
  setHandler(finish, () => {
    told = "finish";
  });
  let released = false;
  setHandler(defineSignal<[CheckInGateSignal]>("session.checkInGate.v1"), ({ variant }) => {
    released = variant === "release";
  });
  if (profileId === "checks_in") await condition(() => released);
  if (profileId === "moves") return { variant: "superseded", runId, cause: "failover_decided" };
  if (profileId === "breaks") throw ApplicationFailure.nonRetryable("the run broke");
  if (profileId === "shows") throw ApplicationFailure.nonRetryable("shown", "protected_value_shown");
  if (profileId === "puzzles") throw ApplicationFailure.nonRetryable("unknown", "unknown_frame", "system_mystery");
  if (profileId === "misfits") throw ApplicationFailure.nonRetryable("unfit", "program_mismatch", "hook_ran");
  if (profileId === "gives_up") return { variant: "failed", runId, cause: "recovery_exhausted" };
  if (profileId === "held") await condition(() => told !== null);
  if (profileId === "lingers") await condition(() => told === "finish");
  if (profileId === "shows_late" || profileId === "unchecked") {
    await condition(() => told === "cancel");
    throw ApplicationFailure.nonRetryable(
      "ended",
      profileId === "unchecked" ? "protected_value_unchecked" : "protected_value_shown",
    );
  }
  if (told === "cancel") return { variant: "cancelled", runId };
  return { variant: "completed", runId, resultRef: `res_${assignmentId}` };
}

/** Open until every waiter it was told of withdraws: `hs_shared` has two, any other step one. */
async function humanStep({ stepId }: HumanStepStart): Promise<VerifiedHumanOutcome> {
  const withdrawn = new Set<string>();
  setHandler(defineSignal<[HumanStepWithdrawnSignal]>("humanDesk.stepWithdrawn.v1"), ({ assignmentId }) => {
    withdrawn.add(assignmentId);
  });
  let finished = false;
  setHandler(finish, () => {
    finished = true;
  });
  await condition(() => finished || withdrawn.size === (stepId.startsWith("hs_shared") ? 2 : 1));
  return { variant: "cancelled", stepId, reason: "item_cancelled" };
}

export { humanStep as "humanDesk.HumanStepWorkflow.v1", run as "session.RunWorkflow.v1" };
