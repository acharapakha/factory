import { ActivityContractError, implementActivity, registerActivities } from "@acharapakha/factory-contracts";
import { alive } from "@acharapakha/factory-platform/temporal/heartbeat";
import { dispatch } from "./dispatch.ts";
import { probe, reconcile, settleRound } from "./probe.ts";
import { propose } from "./propose.ts";
import { Refusal } from "./records.ts";
import type { BrokerDependencies } from "./types.ts";

/** What a resolver throws when the change can't be read just now. The step then waits, and nothing is refused. */
export { host_unreadable } from "@acharapakha/factory-ports/code-host";
export { answerFoundPush, type FoundPush, type PushAnswer, readRecovery } from "./found-push.ts";
export { closeConflictedMerge, closeForJoin, readPublication, recoverShipment } from "./probe.ts";
export { type PublishedChange, publishedChange, type TicketPlace } from "./published.ts";
export { type PullRequestText, pullRequestText } from "./request-text.ts";
export { type BrokerResolver, brokerStore, readFailedMerge, readShipment } from "./store.ts";
export { publicationFindings } from "./ticket-named.ts";
export type {
  BrokerAccess,
  BrokerApproval,
  BrokerDependencies,
  BrokerHost,
  BrokerOperation,
  BrokerStore,
  BrokerTransaction,
  ShipSource,
} from "./types.ts";

// Only permanent refusals cross the worker boundary as final failures. Store outages remain retryable.
async function run<T>(name: ActivityContractError["activity"], call: Promise<T>) {
  try {
    return await call;
  } catch (error) {
    if (
      error instanceof Refusal ||
      (error instanceof Error && ["idempotency_conflict", "scope_mismatch"].includes(error.message))
    )
      throw new ActivityContractError("invalid_request", name, [error.message]);
    throw error;
  }
}

export function brokerActivities(bindings: BrokerDependencies) {
  const deps = { ...bindings, repositories: structuredClone(bindings.repositories) };
  return registerActivities([
    implementActivity("effect.propose.v1", (input) => run("effect.propose.v1", propose(deps, input))),
    implementActivity("effect.dispatch.v1", (input) => alive(() => run("effect.dispatch.v1", dispatch(deps, input)))),
    implementActivity("effect.probe.v1", (input) => run("effect.probe.v1", probe(deps, input))),
    implementActivity("effect.reconcile.v1", (input) => run("effect.reconcile.v1", reconcile(deps, input))),
    implementActivity("effect.settleRound.v1", (input) => run("effect.settleRound.v1", settleRound(deps, input))),
  ]);
}
