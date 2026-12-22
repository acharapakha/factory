import type {
  ImplementedActivity,
  Instant,
  ObservationDisposition,
  QuotaObservation,
  QuotaQuery,
  QuotaState,
} from "@acharapakha/factory-contracts";
import { implementActivity, registerActivities, validateContract } from "@acharapakha/factory-contracts";
import { activities } from "@acharapakha/factory-contracts/temporal";
import { ApplicationFailure } from "@temporalio/activity";

export interface AccountingOptions {
  readonly now?: () => Instant;
}

function invalidRequest(message: string): never {
  throw Object.assign(ApplicationFailure.nonRetryable(message, "invalid_request"), {
    code: "invalid_request" as const,
  });
}

export function quotaState(input: QuotaQuery, options?: AccountingOptions): QuotaState {
  if (!validateContract("urn:factory:usage:QuotaQuery:1", input).ok) {
    invalidRequest("Invalid quota query");
  }
  const observedAt = options?.now ? options.now() : new Date().toISOString();
  if (!validateContract("urn:factory:common:Instant:1", observedAt).ok) {
    invalidRequest("Clock did not produce a canonical UTC instant");
  }
  return {
    schemaVersion: 1,
    provider: input.provider,
    providerAccountRef: input.providerAccountRef,
    revision: 0,
    windows: [],
    observedAt,
    freshness: "unknown",
    measurementQuality: "reported",
    availability: "unknown",
    reservation: "none",
    evidenceRef: "quota-unknown",
  };
}

export function observe(input: QuotaObservation): ObservationDisposition {
  if (!validateContract("urn:factory:usage:QuotaObservation:1", input).ok) {
    invalidRequest("Invalid quota observation");
  }
  return {
    variant: "accepted",
    revision: 0,
  };
}

export function createQuotaStateActivity(options?: AccountingOptions): ImplementedActivity<"usage.quotaState.v1"> {
  return implementActivity(activities["usage.quotaState.v1"], async (input) => quotaState(input, options));
}

export const quotaStateActivity: ImplementedActivity<"usage.quotaState.v1"> = createQuotaStateActivity();

export const observeActivity: ImplementedActivity<"usage.observe.v1"> = implementActivity(
  activities["usage.observe.v1"],
  async (input) => observe(input),
);

export function createAccountingActivities(options?: AccountingOptions) {
  return registerActivities([createQuotaStateActivity(options), observeActivity]);
}

export const accountingActivities = createAccountingActivities();
