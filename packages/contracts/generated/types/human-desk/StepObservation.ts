import type { ObservationDiagnosis } from "../human-desk/ObservationDiagnosis.ts";

/**
 * Result returned by SetupGuide.observe for a human step. Contains only closed check names, pass/fail status, validated identifiers and structured diagnoses; raw external responses are never included.
 */
export type StepObservation =
  | {
      variant: "met";
      /**
       * @minItems 1
       * @maxItems 32
       */
      checks: {
        name: string;
        passed: true;
        subject?: string;
      }[];
    }
  | {
      variant: "unmet";
      /**
       * @minItems 1
       * @maxItems 32
       */
      diagnosis: ObservationDiagnosis[];
    }
  | {
      variant: "not_found";
      resource: string;
    }
  | {
      variant: "unavailable";
      cause: "timeout" | "upstream_error" | "malformed_response" | "access_denied" | "unsafe_response" | "unknown";
    };
