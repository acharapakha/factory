import type {
  AssessmentInput,
  AssessmentOutcome,
  CheckInOccurrence,
  CheckInPreparation,
  CheckInTrigger,
  ImplementedActivity,
} from "@acharapakha/factory-contracts";
import { implementActivity, registerActivities, validateContract } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { activities } from "@acharapakha/factory-contracts/temporal";
import { ApplicationFailure } from "@temporalio/activity";

const UNWAIVABLE_TRIGGERS: ReadonlySet<CheckInTrigger> = new Set(["forbidden_config_write", "wait_cycle", "no_answer"]);

function invalidRequest(message: string): never {
  throw Object.assign(ApplicationFailure.nonRetryable(message, "invalid_request"), {
    code: "invalid_request" as const,
  });
}

export function prepareCheckIn(input: CheckInOccurrence): CheckInPreparation {
  if (!validateContract("urn:factory:check-in:CheckInOccurrence:1", input).ok) {
    invalidRequest("Invalid check-in occurrence");
  }
  if (UNWAIVABLE_TRIGGERS.has(input.trigger)) {
    invalidRequest(`Check-in trigger "${input.trigger}" cannot be waived without stored check-in handling`);
  }
  const triggerId =
    input.triggerId ??
    `checkin-${digest({
      projectId: input.projectId,
      itemId: input.itemId,
      assignmentId: input.assignmentId ?? null,
      runId: input.runId ?? null,
      traversalId: input.traversalId ?? null,
      trigger: input.trigger,
      sourceId: input.sourceId,
    }).slice(7, 39)}`;
  return {
    triggerId,
    revision: 0,
  };
}

export function assessCheckIn(input: AssessmentInput): AssessmentOutcome {
  if (!validateContract("urn:factory:check-in:AssessmentInput:1", input).ok) {
    invalidRequest("Invalid check-in assessment input");
  }
  if (UNWAIVABLE_TRIGGERS.has(input.trigger)) {
    invalidRequest(`Check-in trigger "${input.trigger}" cannot be assessed as continue without stored evidence`);
  }
  return "continue";
}

export const prepareCheckInActivity: ImplementedActivity<"checkIn.prepare.v1"> = implementActivity(
  activities["checkIn.prepare.v1"],
  async (input) => prepareCheckIn(input),
);

export const assessCheckInActivity: ImplementedActivity<"checkIn.assess.v1"> = implementActivity(
  activities["checkIn.assess.v1"],
  async (input) => assessCheckIn(input),
);

export const checkInActivities = registerActivities([prepareCheckInActivity, assessCheckInActivity]);
