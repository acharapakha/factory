import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ObservationDiagnosis } from "../human-desk/ObservationDiagnosis.ts";

/**
 * The result of humanDesk.observeStep.v1, the only emitter of external.observed: met (with evidence), unmet (with diagnosis and a digest for deduplicating repeated findings), not_found (with evidence), or unavailable (when the external system could not be checked, which never counts as failure).
 */
export type ExternalObservation =
  | {
      variant: "met";
      stepId: Id;
      evidenceRef: Id;
      observedAt: Instant;
    }
  | {
      variant: "unmet";
      stepId: Id;
      evidenceRef: Id;
      /**
       * @minItems 1
       * @maxItems 32
       */
      diagnosis: ObservationDiagnosis[];
      digest: Digest;
      observedAt: Instant;
    }
  | {
      variant: "not_found";
      stepId: Id;
      evidenceRef: Id;
      observedAt: Instant;
    }
  | {
      variant: "unavailable";
      stepId: Id;
      cause: "timeout" | "upstream_error" | "malformed_response" | "access_denied" | "unsafe_response" | "unknown";
      observedAt: Instant;
    };
