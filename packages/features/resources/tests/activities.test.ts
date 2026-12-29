import { describe, expect, it } from "bun:test";
import type { LeaseReleaseActivityInput } from "@acharapakha/factory-contracts";
import {
  ActivityContractError,
  validateAssignmentId,
  validateContract,
  validateRunId,
} from "@acharapakha/factory-contracts";
import { releaseLeases, resourcesActivities } from "@acharapakha/factory-features/resources/activities";
import { ApplicationFailure } from "@temporalio/activity";

function assignmentId(value: string) {
  if (!validateAssignmentId(value)) expect.unreachable();
  return value;
}
function runId(value: string) {
  if (!validateRunId(value)) expect.unreachable();
  return value;
}

const ASG_1 = assignmentId("asg-1");
const RUN_1 = runId("run-1");

function isNonRetryableCode(error: unknown, code: string): boolean {
  if (error instanceof ActivityContractError) return error.code === code && error.nonRetryable === true;
  if (error instanceof ApplicationFailure) return error.type === code && error.nonRetryable === true;
  return false;
}

const EMPTY_RELEASE = {
  releasedLeaseIds: [],
  alreadyReleasedLeaseIds: [],
  heldForVerificationLeaseIds: [],
  cancelledRequestIds: [],
  quarantinedResourceIds: [],
};

describe("activities", () => {
  // Why: WorkItemWorkflow calls lease.release.v1 after every task transition; with no leases acquired, nothing is held.
  it("lease.release.v1 returns empty disjoint lists for untargeted run, task, and verification releases", async () => {
    const inputs: readonly LeaseReleaseActivityInput[] = [
      { reason: "run_ended", runId: RUN_1, stageDeclaresHold: false },
      { reason: "task_cancelled", assignmentId: ASG_1, runId: RUN_1, stageDeclaresHold: false },
      { reason: "run_enters_wait", assignmentId: ASG_1, runId: RUN_1, stageDeclaresHold: false },
      {
        reason: "run_enters_wait",
        assignmentId: ASG_1,
        runId: RUN_1,
        verificationRef: "step-1",
        stageDeclaresHold: true,
        holdMaxMs: 60_000,
      },
      { reason: "holder_fenced", runId: RUN_1, stageDeclaresHold: false },
      { reason: "verification_done", verificationRef: "step-1", stageDeclaresHold: false },
    ];

    for (const input of inputs) {
      const answer = await resourcesActivities["lease.release.v1"](input);
      expect(answer).toStrictEqual(EMPTY_RELEASE);
      expect(releaseLeases(input)).toStrictEqual(EMPTY_RELEASE);
      if (!validateContract("urn:factory:resources:LeaseReleaseDisposition:1", answer).ok) expect.unreachable();
    }
  });

  // Why: targeted releases naming a leaseId cannot honestly verify generation fencing or revocation when no lease store exists.
  it("lease.release.v1 refuses targeted leaseId releases and malformed inputs with non-retryable invalid_request", async () => {
    await expect(
      (() =>
        resourcesActivities["lease.release.v1"]({
          reason: "holder_released",
          leaseId: "lease-1",
          leaseGeneration: 1,
          stageDeclaresHold: false,
        }))(),
    ).rejects.toThrow(expect.toSatisfy((err: unknown) => isNonRetryableCode(err, "invalid_request")));
    await expect(
      (() =>
        resourcesActivities["lease.release.v1"]({
          reason: "run_ended",
          runId: RUN_1,
          leaseId: "lease-1",
          leaseGeneration: 1,
          stageDeclaresHold: false,
        }))(),
    ).rejects.toThrow(expect.toSatisfy((err: unknown) => isNonRetryableCode(err, "invalid_request")));
    await expect(
      (() =>
        Promise.resolve(
          Reflect.apply(resourcesActivities["lease.release.v1"], undefined, [
            { reason: "verification_done", stageDeclaresHold: false },
          ]),
        ))(),
    ).rejects.toThrow(expect.toSatisfy((err: unknown) => isNonRetryableCode(err, "invalid_request")));
  });
});
