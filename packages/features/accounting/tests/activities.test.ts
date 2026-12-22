import assert from "node:assert/strict";
import { test } from "node:test";
import { ActivityContractError, validateContract } from "@acharapakha/factory-contracts";
import {
  accountingActivities,
  createAccountingActivities,
  observe,
  quotaState,
} from "@acharapakha/factory-features/accounting/activities";
import { ApplicationFailure } from "@temporalio/activity";

const AT = "2026-12-22T12:00:00.000Z";

function isNonRetryableCode(error: unknown, code: string): boolean {
  if (error instanceof ActivityContractError) return error.code === code && error.nonRetryable === true;
  if (error instanceof ApplicationFailure) return error.type === code && error.nonRetryable === true;
  return false;
}

// Why: RunWorkflow requires quotaState to echo provider and account while reporting unknown availability with no numbers.
test("usage.quotaState.v1 returns unknown quota state with no window numbers and passes contract validation", async () => {
  const activities = createAccountingActivities({ now: () => AT });
  const answer = await activities["usage.quotaState.v1"]({
    provider: "claude",
    providerAccountRef: "acct-1",
  });

  assert.deepEqual(answer, {
    schemaVersion: 1,
    provider: "claude",
    providerAccountRef: "acct-1",
    revision: 0,
    windows: [],
    observedAt: AT,
    freshness: "unknown",
    measurementQuality: "reported",
    availability: "unknown",
    reservation: "none",
    evidenceRef: "quota-unknown",
  });
  assert.ok(validateContract("urn:factory:usage:QuotaState:1", answer).ok);
});

// Why: RunWorkflow forwards observed and unavailable readings after turns and polls; observe must accept at revision 0.
test("usage.observe.v1 accepts observed and unavailable readings at revision 0 without storing numbers", async () => {
  const unavailable = await accountingActivities["usage.observe.v1"]({
    variant: "unavailable",
    provider: "claude",
    providerAccountRef: "acct-1",
    observedAt: AT,
  });
  const observed = await accountingActivities["usage.observe.v1"]({
    variant: "observed",
    provider: "claude",
    providerAccountRef: "acct-1",
    observedAt: AT,
    origin: "rpc",
    windows: [{ kind: "5h", remaining: 50, unit: "percent", limitReached: false }],
    measurementQuality: "reported",
    evidenceRef: "ev-1",
  });

  assert.deepEqual(unavailable, { variant: "accepted", revision: 0 });
  assert.deepEqual(observed, { variant: "accepted", revision: 0 });
  assert.deepEqual(
    observe({
      variant: "unavailable",
      provider: "claude",
      providerAccountRef: "acct-1",
      observedAt: AT,
    }),
    { variant: "accepted", revision: 0 },
  );
  assert.ok(validateContract("urn:factory:usage:ObservationDisposition:1", observed).ok);
});

// Why: a non-canonical clock or malformed quota input must fail immediately as non-retryable invalid_request, never hang.
test("accounting activities reject invalid clock instants and malformed wire payloads non-retryably", async () => {
  assert.throws(
    () => quotaState({ provider: "claude", providerAccountRef: "acct-1" }, { now: () => "not-an-instant" }),
    (err: unknown) => isNonRetryableCode(err, "invalid_request"),
  );

  const badClockActivities = createAccountingActivities({ now: () => "2026-12-22" });
  await assert.rejects(
    () => badClockActivities["usage.quotaState.v1"]({ provider: "claude", providerAccountRef: "acct-1" }),
    (err: unknown) => isNonRetryableCode(err, "invalid_request"),
  );
  await assert.rejects(
    () =>
      Promise.resolve(
        Reflect.apply(accountingActivities["usage.quotaState.v1"], undefined, [
          { provider: "BAD PROVIDER", providerAccountRef: "acct-1" },
        ]),
      ),
    (err: unknown) => isNonRetryableCode(err, "invalid_request"),
  );
  await assert.rejects(
    () =>
      Promise.resolve(
        Reflect.apply(accountingActivities["usage.observe.v1"], undefined, [
          {
            variant: "observed",
            provider: "claude",
            providerAccountRef: "acct-1",
            observedAt: AT,
            origin: "rpc",
            windows: [{ kind: "5h", remaining: 50, unit: "unknown", limitReached: false }],
            measurementQuality: "reported",
            evidenceRef: "ev-1",
          },
        ]),
      ),
    (err: unknown) => isNonRetryableCode(err, "invalid_request"),
  );
});
