import type {
  ImplementedActivity,
  LeaseReleaseActivityInput,
  LeaseReleaseDisposition,
} from "@acharapakha/factory-contracts";
import { implementActivity, registerActivities, validateContract } from "@acharapakha/factory-contracts";
import { activities } from "@acharapakha/factory-contracts/temporal";
import { ApplicationFailure } from "@temporalio/activity";

function invalidRequest(message: string): never {
  throw Object.assign(ApplicationFailure.nonRetryable(message, "invalid_request"), {
    code: "invalid_request" as const,
  });
}

export function releaseLeases(input: LeaseReleaseActivityInput): LeaseReleaseDisposition {
  if (!validateContract("urn:factory:resources:LeaseReleaseActivityInput:1", input).ok) {
    invalidRequest("Invalid lease release request");
  }
  if (input.leaseId !== undefined || input.reason === "holder_released") {
    invalidRequest("Targeted lease release cannot be verified while no leases are stored");
  }
  return {
    releasedLeaseIds: [],
    alreadyReleasedLeaseIds: [],
    heldForVerificationLeaseIds: [],
    cancelledRequestIds: [],
    quarantinedResourceIds: [],
  };
}

export const releaseLeasesActivity: ImplementedActivity<"lease.release.v1"> = implementActivity(
  activities["lease.release.v1"],
  async (input) => releaseLeases(input),
);

export const resourcesActivities = registerActivities([releaseLeasesActivity]);
