import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Observed verification metadata for one enrollment generation and its configuration.
 */
export interface EnrollmentCheck {
  projectId: ProjectId;
  connectorInstanceId: Id;
  generation: number;
  configDigest: Digest;
  status:
    | "ok"
    | "pending_account"
    | "no_credential"
    | "wrong_identity"
    | "scope_mismatch"
    | "unsupported"
    | "unavailable";
  capabilities: Id[];
  observedAt: Instant;
  evidenceRef?: Id;
}
