import { type Id, validateId } from "@acharapakha/factory-contracts";
import { err, ok, type Transition } from "@acharapakha/factory-kernel";
import type { InvalidTransition } from "./machine.ts";
import { type ResourceLifecycleTag, resourceLifecycleStep } from "./machines/resource_lifecycle.generated.ts";

export interface ResourceState {
  readonly tag: ResourceLifecycleTag;
  readonly resourceId: Id;
}

export type ResourceEvent =
  | { readonly type: "setup_succeeded"; readonly executionSite: "control" | "host" }
  | { readonly type: "setup_failed" }
  | { readonly type: "health_failed" }
  | { readonly type: "health_restored" }
  | { readonly type: "retire_requested"; readonly activeLeaseCount: number }
  | { readonly type: "last_lease_cleared"; readonly activeLeaseCount: number };

type ResourceFact =
  | "resource_registered"
  | "resource_registration_failed"
  | "resource_health_changed"
  | "resource_draining"
  | "resource_retired";

export type ResourceEffect =
  | { readonly kind: "record_fact"; readonly fact: ResourceFact }
  | { readonly kind: "promote_next_waiter"; readonly resourceId: Id }
  | { readonly kind: "drain_queue_and_signal_denied"; readonly resourceId: Id; readonly reasonCode: "resource_retired" }
  | { readonly kind: "run_teardown_hook"; readonly resourceId: Id };

export const resourceTransition: Transition<ResourceState, ResourceEvent, ResourceEffect, InvalidTransition> = (
  state,
  event,
) => {
  const { resourceId } = state;
  const reject = () => err({ rejected: "invalid_transition" as const, state, event });
  if (!validateId(resourceId)) return reject();
  if ("activeLeaseCount" in event && (!Number.isSafeInteger(event.activeLeaseCount) || event.activeLeaseCount < 0))
    return reject();
  const edge = resourceLifecycleStep(state.tag, event.type, (guard) =>
    guard === "execution_site_is_control"
      ? event.type === "setup_succeeded" && event.executionSite === "control"
      : "activeLeaseCount" in event && event.activeLeaseCount === 0,
  );
  if (!edge) return reject();

  const next = (...effects: ResourceEffect[]) => ok({ state: { tag: edge.to, resourceId }, effects });
  const fact = (name: ResourceFact): ResourceEffect => ({ kind: "record_fact", fact: name });
  const drain: ResourceEffect = { kind: "drain_queue_and_signal_denied", resourceId, reasonCode: "resource_retired" };
  const teardown: ResourceEffect = { kind: "run_teardown_hook", resourceId };
  switch (edge.id) {
    case "registering.setup_succeeded.active":
      return next(fact("resource_registered"));
    case "registering.setup_failed.registration_failed":
      return next(fact("resource_registration_failed"));
    case "active.health_failed.unhealthy":
      return next(fact("resource_health_changed"));
    case "unhealthy.health_restored.active":
      return next(fact("resource_health_changed"), { kind: "promote_next_waiter", resourceId });
    case "active.retire_requested.draining":
    case "unhealthy.retire_requested.draining":
      return next(drain, fact("resource_draining"));
    case "active.retire_requested.retired":
    case "unhealthy.retire_requested.retired":
      return next(drain, teardown, fact("resource_retired"));
    case "draining.last_lease_cleared.retired":
      return next(teardown, fact("resource_retired"));
  }
};
