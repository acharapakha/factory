import type { Id } from "@acharapakha/factory-contracts";
import type { Instant } from "@acharapakha/factory-contracts/kernel";

/** The logical key of an operation; independent of its input digest. */
export type OperationKey = Id;
/** A step's key, unique within its operation and stable across its attempts. */
export type StepKey = Id;

/** Which steps an operation that stopped short applied, did not apply, or cannot tell. */
export interface PartialState {
  readonly applied: readonly StepKey[];
  readonly notApplied: readonly StepKey[];
  readonly unresolved: readonly StepKey[];
}

/**
 * What the caller must do after a transition. Data only: the workflow or the broker executes it,
 * and its result comes back as an event.
 */
export type EffectsEffect =
  /** Call the connector once for this attempt; one invocation of the step's approval scope is reserved with the fact. */
  | { readonly type: "call_connector"; readonly stepKey: StepKey; readonly attempt: number }
  /** Run the step's probe now. */
  | { readonly type: "run_probe"; readonly stepKey: StepKey }
  /** Run the step's probe at `at` (an absolute instant, so a restart keeps the deadline). */
  | { readonly type: "schedule_probe"; readonly stepKey: StepKey; readonly at: Instant }
  /** Record completion evidence and how it was established. */
  | { readonly type: "record_completion"; readonly stepKey: StepKey; readonly how: "probe" | "owner_adopted" }
  /** The attempt ended without consuming authority: the authorization returns to allowed, and any reservation is released. */
  | { readonly type: "release_authority"; readonly stepKey: StepKey }
  /**
   * The step may not be dispatched again under its old authority: open a new authorization request (and a fresh
   * approval where the scope is spent). `prior` is what the last attempt's invocation holds: `consumed` and
   * `reserved` stay counted against the old scope.
   */
  | {
      readonly type: "request_authorization";
      readonly stepKey: StepKey;
      readonly prior: "released" | "reserved" | "consumed";
    }
  /** Ask the owner to decide, with the exact partial state. */
  | { readonly type: "notify_owner"; readonly operationKey: OperationKey; readonly partial: PartialState }
  /** Dispatch no further step of the operation. */
  | { readonly type: "stop_dispatching"; readonly operationKey: OperationKey };
