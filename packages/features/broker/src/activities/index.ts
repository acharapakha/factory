import { implementActivity, registerActivities } from "@acharapakha/factory-contracts";
import { dispatch } from "./dispatch.ts";
import { probe, reconcile } from "./probe.ts";
import { propose } from "./propose.ts";
import type { BrokerDependencies } from "./types.ts";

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

export function brokerActivities(bindings: BrokerDependencies) {
  const deps = { ...bindings, repositories: structuredClone(bindings.repositories) };
  return registerActivities([
    implementActivity("effect.propose.v1", (input) => propose(deps, input)),
    implementActivity("effect.dispatch.v1", (input) => dispatch(deps, input)),
    implementActivity("effect.probe.v1", (input) => probe(deps, input)),
    implementActivity("effect.reconcile.v1", (input) => reconcile(deps, input)),
  ]);
}
