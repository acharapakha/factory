import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { CredentialIsolationEvidence } from "../session/CredentialIsolationEvidence.ts";

/**
 * The result of session.probe.v1 (host): the probe outcome bound to the request, profile and generation, with recorded credential-isolation evidence whenever isolation or compensated readability is claimed.
 */
export interface SessionProbeResult {
  requestId: Id;
  projectId: ProjectId;
  profileId: Id;
  probeGeneration: number;
  outcome: "isolated" | "readable_compensated" | "failed" | "timeout" | "inconclusive";
  evidence?: CredentialIsolationEvidence;
}
