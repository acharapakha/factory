import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ActivityContractError,
  validateAssignmentId,
  validateContract,
  validateItemId,
  validateProjectId,
  validateRunId,
} from "@acharapakha/factory-contracts";
import { assessCheckIn, checkInActivities, prepareCheckIn } from "@acharapakha/factory-features/check-in/activities";
import { ApplicationFailure } from "@temporalio/activity";

function projectId(value: string) {
  assert.ok(validateProjectId(value));
  return value;
}
function itemId(value: string) {
  assert.ok(validateItemId(value));
  return value;
}
function assignmentId(value: string) {
  assert.ok(validateAssignmentId(value));
  return value;
}
function runId(value: string) {
  assert.ok(validateRunId(value));
  return value;
}

const PROJECT_1 = projectId("proj-1");
const ITEM_1 = itemId("item-1");
const ASG_1 = assignmentId("asg-1");
const RUN_1 = runId("run-1");

function isNonRetryableCode(error: unknown, code: string): boolean {
  if (error instanceof ActivityContractError) return error.code === code && error.nonRetryable === true;
  if (error instanceof ApplicationFailure) return error.type === code && error.nonRetryable === true;
  return false;
}

// Why: checkIn.prepare.v1 must omit collection offers when no check-in is due while keeping triggerId stable across retries.
test("checkIn.prepare.v1 returns no offer, preserves supplied triggerId, and derives deterministic triggerId on retry", async () => {
  const withTrigger = await checkInActivities["checkIn.prepare.v1"]({
    projectId: PROJECT_1,
    itemId: ITEM_1,
    trigger: "spend_fraction",
    sourceId: "spend-1",
    triggerId: "trig-explicit",
    settingsRevision: "snap-1",
    evidenceCutRef: "cut-1",
  });
  assert.deepEqual(withTrigger, { triggerId: "trig-explicit", revision: 0 });
  assert.equal("offer" in withTrigger, false);

  const occurrence = {
    projectId: PROJECT_1,
    itemId: ITEM_1,
    assignmentId: ASG_1,
    runId: RUN_1,
    traversalId: "trav-1",
    trigger: "every_turns" as const,
    sourceId: "every_turns.15",
    settingsRevision: "snap-1",
    evidenceCutRef: "cp-15",
  };
  const first = await checkInActivities["checkIn.prepare.v1"](occurrence);
  const second = prepareCheckIn(occurrence);
  assert.deepEqual(first, second);
  assert.equal(first.revision, 0);
  assert.equal(first.offer, undefined);
  assert.ok(validateContract("urn:factory:check-in:CheckInPreparation:1", first).ok);
});

// Why: routine triggers and intake depth refusals require checkIn.assess.v1 to answer continue without blocking the caller.
test("checkIn.assess.v1 answers continue for routine and depth_exceeded triggers", async () => {
  for (const trigger of [
    "every_turns",
    "every_minutes",
    "same_failure_repeats",
    "spend_fraction",
    "depth_exceeded",
  ] as const) {
    const outcome = await checkInActivities["checkIn.assess.v1"]({
      projectId: PROJECT_1,
      itemId: ITEM_1,
      triggerId: `trig-${trigger}`,
      trigger,
    });
    assert.equal(outcome, "continue");
    assert.equal(
      assessCheckIn({
        projectId: PROJECT_1,
        itemId: ITEM_1,
        triggerId: `trig-${trigger}`,
        trigger,
      }),
      "continue",
    );
  }
});

// Why: prohibited writes, lease deadlocks, and timed-out asks cannot honestly be waived as continue without storage.
test("checkIn activities refuse unwaivable triggers and malformed inputs with non-retryable invalid_request", async () => {
  await assert.rejects(
    () =>
      checkInActivities["checkIn.assess.v1"]({
        projectId: PROJECT_1,
        itemId: ITEM_1,
        runId: RUN_1,
        triggerId: "trig-1",
        trigger: "forbidden_config_write",
      }),
    (err: unknown) => isNonRetryableCode(err, "invalid_request"),
  );
  await assert.rejects(
    () =>
      checkInActivities["checkIn.assess.v1"]({
        projectId: PROJECT_1,
        itemId: ITEM_1,
        runId: RUN_1,
        triggerId: "trig-2",
        trigger: "wait_cycle",
        denialEvidenceId: "denial-1",
      }),
    (err: unknown) => isNonRetryableCode(err, "invalid_request"),
  );
  await assert.rejects(
    () =>
      checkInActivities["checkIn.assess.v1"]({
        projectId: PROJECT_1,
        itemId: ITEM_1,
        runId: RUN_1,
        triggerId: "trig-3",
        trigger: "no_answer",
        askId: "ask-1",
      }),
    (err: unknown) => isNonRetryableCode(err, "invalid_request"),
  );
  await assert.rejects(
    () =>
      checkInActivities["checkIn.prepare.v1"]({
        projectId: PROJECT_1,
        itemId: ITEM_1,
        trigger: "forbidden_config_write",
        sourceId: "src-1",
        settingsRevision: "snap-1",
        evidenceCutRef: "cut-1",
      }),
    (err: unknown) => isNonRetryableCode(err, "invalid_request"),
  );
  await assert.rejects(
    () =>
      Promise.resolve(
        Reflect.apply(checkInActivities["checkIn.assess.v1"], undefined, [
          {
            projectId: "proj-1",
            itemId: "item-1",
            triggerId: "trig-bad",
            trigger: "every_turns",
            askId: "unexpected-ask",
          },
        ]),
      ),
    (err: unknown) => isNonRetryableCode(err, "invalid_request"),
  );
});
