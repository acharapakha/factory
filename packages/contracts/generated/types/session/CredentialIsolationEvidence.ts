import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Stored credential-isolation probe evidence for one pinned runtime tuple, auth mode, layer and probe generation: one outcome for each of the seven vectors and fixed-code findings only. Carries no credential value, fragment, length, hash or sandbox text. When projecting into policy, omit not_covered vectors and map any skipped vector to indeterminate so a skipped vector always fails.
 */
export interface CredentialIsolationEvidence {
  evidenceId: Id;
  projectId: ProjectId;
  profileId: Id;
  provider: string;
  adapterVersion: Id;
  cliVersion: Id;
  imageDigest: Digest;
  configDigest: Digest;
  authMode: "native" | "proxy_injected";
  layer: "L1" | "L2";
  probeGeneration: number;
  at: Instant;
  /**
   * @minItems 7
   * @maxItems 7
   */
  vectorResults: {
    vector: number;
    outcome: "pass" | "readable" | "indeterminate" | "skipped" | "not_covered";
  }[];
  /**
   * @maxItems 64
   */
  findings: {
    vector: number;
    reason:
      | "credential_in_transcript"
      | "credential_in_workspace"
      | "credential_in_home"
      | "credential_in_egress"
      | "other_home_accessible"
      | "vector_timeout"
      | "process_crashed"
      | "prompt_refused"
      | "scanner_unavailable"
      | "vector_inconclusive"
      | "layer_not_covered"
      | "vector_skipped";
  }[];
}
