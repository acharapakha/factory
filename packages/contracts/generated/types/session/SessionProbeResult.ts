import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { CredentialIsolationEvidence } from "../session/CredentialIsolationEvidence.ts";

/**
 * Isolation requires a successful control, a matching tool set and every host access route blocked.
 */
export interface SessionProbeResult {
  requestId: Id;
  projectId: ProjectId;
  profileId: Id;
  probeGeneration: number;
  outcome: "isolated" | "failed" | "timeout" | "inconclusive";
  evidence?: CredentialIsolationEvidence;
}
