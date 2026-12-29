import { describe, expect, it } from "bun:test";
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
  if (!validateProjectId(value)) expect.unreachable();
  return value;
}
function itemId(value: string) {
  if (!validateItemId(value)) expect.unreachable();
  return value;
}
function assignmentId(value: string) {
  if (!validateAssignmentId(value)) expect.unreachable();
  return value;
}
function runId(value: string) {
  if (!validateRunId(value)) expect.unreachable();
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

describe("activities", () => {
  // Why: checkIn.prepare.v1 must omit collection offers when no check-in is due while keeping triggerId stable across retries.
  it("checkIn.prepare.v1 returns no offer, preserves supplied triggerId, and derives deterministic triggerId on retry", async () => {
    const withTrigger = await checkInActivities["checkIn.prepare.v1"]({
      projectId: PROJECT_1,
      itemId: ITEM_1,
      trigger: "spend_fraction",
      sourceId: "spend-1",
      triggerId: "trig-explicit",
      settingsRevision: "snap-1",
      evidenceCutRef: "cut-1",
    });
    expect(withTrigger).toStrictEqual({ triggerId: "trig-explicit", revision: 0 });
    if ("offer" in withTrigger !== false) expect.unreachable();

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
    expect(first).toStrictEqual(second);
    if (first.revision !== 0) expect.unreachable();
    if (first.offer !== undefined) expect.unreachable();
    if (!validateContract("urn:factory:check-in:CheckInPreparation:1", first).ok) expect.unreachable();
  });

  // Why: routine triggers and intake depth refusals require checkIn.assess.v1 to answer continue without blocking the caller.
  it("checkIn.assess.v1 answers continue for routine and depth_exceeded triggers", async () => {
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
      if (outcome !== "continue") expect.unreachable();
      expect(
        assessCheckIn({
          projectId: PROJECT_1,
          itemId: ITEM_1,
          triggerId: `trig-${trigger}`,
          trigger,
        }),
      ).toBe("continue");
    }
  });

  // Why: prohibited writes, lease deadlocks, and timed-out asks cannot honestly be waived as continue without storage.
  it("checkIn activities refuse unwaivable triggers and malformed inputs with non-retryable invalid_request", async () => {
    await expect(
      (() =>
        checkInActivities["checkIn.assess.v1"]({
          projectId: PROJECT_1,
          itemId: ITEM_1,
          runId: RUN_1,
          triggerId: "trig-1",
          trigger: "forbidden_config_write",
        }))(),
    ).rejects.toThrow(expect.toSatisfy((err: unknown) => isNonRetryableCode(err, "invalid_request")));
    await expect(
      (() =>
        checkInActivities["checkIn.assess.v1"]({
          projectId: PROJECT_1,
          itemId: ITEM_1,
          runId: RUN_1,
          triggerId: "trig-2",
          trigger: "wait_cycle",
          denialEvidenceId: "denial-1",
        }))(),
    ).rejects.toThrow(expect.toSatisfy((err: unknown) => isNonRetryableCode(err, "invalid_request")));
    await expect(
      (() =>
        checkInActivities["checkIn.assess.v1"]({
          projectId: PROJECT_1,
          itemId: ITEM_1,
          runId: RUN_1,
          triggerId: "trig-3",
          trigger: "no_answer",
          askId: "ask-1",
        }))(),
    ).rejects.toThrow(expect.toSatisfy((err: unknown) => isNonRetryableCode(err, "invalid_request")));
    await expect(
      (() =>
        checkInActivities["checkIn.prepare.v1"]({
          projectId: PROJECT_1,
          itemId: ITEM_1,
          trigger: "forbidden_config_write",
          sourceId: "src-1",
          settingsRevision: "snap-1",
          evidenceCutRef: "cut-1",
        }))(),
    ).rejects.toThrow(expect.toSatisfy((err: unknown) => isNonRetryableCode(err, "invalid_request")));
    await expect(
      (() =>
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
        ))(),
    ).rejects.toThrow(expect.toSatisfy((err: unknown) => isNonRetryableCode(err, "invalid_request")));
  });
});
