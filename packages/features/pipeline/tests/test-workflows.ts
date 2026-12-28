// The test worker's workflows: the real WorkItemWorkflow, and stand-ins for the two children other packages own.

import type {
  CheckInGateSignal,
  HumanStepStart,
  HumanStepWithdrawnSignal,
  RunCommandSignal,
  RunOutcome,
  RunStart,
  RunWaitSignal,
  VerifiedHumanOutcome,
} from "@acharapakha/factory-contracts";
import {
  ApplicationFailure,
  condition,
  defineSignal,
  getExternalWorkflowHandle,
  setHandler,
  sleep,
} from "@temporalio/workflow";

export { WorkItemWorkflow } from "../src/workflows/index.ts";

/** Sent by a test to a `held` run or an open step to let it finish. */
const finish = defineSignal("test.finish");

/**
 * `profileId` picks the behaviour: `held` runs until told, `checks_in` until its check-in is released, `gives_up` and
 * `breaks` fail, `lingers` runs until told even when it is cancelled, `moves` needs another provider, `shows` met a
 * protected value, `shows_late` says so only when it is cancelled, `stays_down` got no session after a resume, and
 * `stays_down_late` says so only when it is cancelled. With `quota_` before it, a profile first waits three days for
 * quota. It says twice when that begins and ends, and once more that it begins. `quota_lost` ends without the second. Any other completes. With `unproven_` before it, a
 * profile does the same but can't show that work may go on without the run.
 */
async function run(start: RunStart): Promise<RunOutcome> {
  const waiting = /^quota_(?!reset)(.*)$/.exec(start.profileId ?? "")?.[1];
  if (waiting !== undefined) {
    const { projectId, itemId, assignmentId, runId } = start;
    // A test can hold up the item before the wait begins.
    await sleep("1 second");
    const since = Date.now();
    const days = 3 * 24 * 60 * 60_000;
    const tell = (variant: "binding_exhausted" | "quota_reset") =>
      getExternalWorkflowHandle(`wi/${itemId}`).signal(defineSignal<[RunWaitSignal]>("pipeline.runWait.v1"), {
        projectId,
        itemId,
        assignmentId,
        runId,
        waitId: "wait",
        requestId: variant,
        at: new Date(variant === "quota_reset" ? since + days : since).toISOString(),
        event: { variant },
      });
    await tell("binding_exhausted");
    await tell("binding_exhausted");
    await sleep(days);
    if (waiting === "lost") return { variant: "failed", runId, cause: "provision_failed" };
    await tell("quota_reset");
    await tell("quota_reset");
    await tell("binding_exhausted");
    return ends(start, waiting, { safe: true });
  }
  if (start.role === "keeps_moving") return ends(start, "moves", {});
  // A replacement finishes the work, or waits for the review deadline. The first run can lose a race to cancel.
  if (start.role && start.predecessor) return ends(start, start.role === "validator" ? "held" : "default", {});
  if (start.role && start.role !== "unproven_moves") {
    const { runId } = start;
    if (start.role === "other")
      return { variant: "superseded", runId: "other" as typeof runId, cause: "failover_decided" };
    if (start.role === "claimed")
      return { variant: "superseded", runId, cause: "successor_started", successorRunId: "other" as typeof runId };
    if (start.role === "lead" || start.role === "validator") await ends(start, "held", {});
    return { variant: "superseded", runId, cause: "failover_decided" };
  }
  const name = start.profileId ?? start.role;
  if (!name) throw ApplicationFailure.nonRetryable("Expected a role or an exact profile");
  const profileId = name.replace(/^unproven_/, "");
  if (profileId === name) return ends(start, profileId, { safe: true });
  const outcome = await ends(start, profileId, {});
  throw ApplicationFailure.nonRetryable("not shown", "run_end_unproven", outcome);
}

async function ends({ runId, assignmentId }: RunStart, profileId: string, proof: object): Promise<RunOutcome> {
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
  if (profileId === "brief_withheld") throw ApplicationFailure.nonRetryable("withheld", "brief_withheld");
  if (profileId === "journal_unread") throw ApplicationFailure.nonRetryable("unread", "journal_unread");
  if (profileId === "breaks") throw ApplicationFailure.nonRetryable("the run broke");
  if (profileId === "shows") throw ApplicationFailure.nonRetryable("shown", "protected_value_shown");
  if (profileId === "puzzles")
    throw ApplicationFailure.nonRetryable("unknown", "unknown_frame", "system_mystery", proof);
  if (profileId === "progress_silent" || profileId === "progress_loop")
    throw ApplicationFailure.nonRetryable("stalled", profileId, null, proof);
  if (profileId === "misfits") throw ApplicationFailure.nonRetryable("unfit", "program_mismatch", "hook_ran", proof);
  if (profileId === "stays_down_late") await condition(() => told === "cancel");
  if (profileId.startsWith("stays_down"))
    throw ApplicationFailure.nonRetryable("no session", "provision_failed", null, proof);
  if (profileId === "quota_reset_too_far") throw ApplicationFailure.nonRetryable("limit", profileId, null, proof);
  if (profileId === "out_of_scope" || profileId === "spend_limit")
    throw ApplicationFailure.nonRetryable("stopped", profileId, null, proof);
  if (profileId === "gives_up") return { variant: "failed", runId, cause: "recovery_exhausted" };
  if (profileId === "held") await condition(() => told !== null);
  if (profileId === "three_hours") await condition(() => told !== null, "3 hours");
  if (profileId === "lingers") await condition(() => told === "finish");
  if (profileId === "shows_late") {
    await condition(() => told === "cancel");
    throw ApplicationFailure.nonRetryable("shown", "protected_value_shown");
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
