import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";

/**
 * What a probe observed about a step's target. absent is authoritative only when the connector can establish absence (no earlier than the class's absenceAuthoritativeAfter); only an authoritative absence permits a retry. A probe that could not observe is a ProbeFailure, never absent.
 */
export type ProbeResult =
  | {
      variant: "absent";
      authoritative: boolean;
      observedAt: Instant;
      evidenceRef: Id;
    }
  | {
      variant: "present_matching";
      targetRef: Id;
      evidenceRef: Id;
    }
  | {
      variant: "present_conflicting";
      targetRef: Id;
      differenceRef: Id;
    };
