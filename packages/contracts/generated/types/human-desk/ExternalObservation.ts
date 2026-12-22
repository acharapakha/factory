import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";

/**
 * The result of humanDesk.observeStep.v1, the only emitter of external.observed: the target was seen in the expected state, with the recorded observation, or it was not, which emits nothing.
 */
export type ExternalObservation =
  | {
      variant: "observed";
      stepId: Id;
      evidenceRef: Id;
      observedAt: Instant;
    }
  | {
      variant: "not_observed";
      stepId: Id;
      observedAt: Instant;
    };
