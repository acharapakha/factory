import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * The result of releases.validateProjectOverrides.v1: one validation per following project, by reference only (error paths stay in the project), and whether any of them blocks activation.
 */
export interface OverrideValidationReport {
  blocksActivation: boolean;
  projects: {
    projectId: ProjectId;
    candidateDigest: Digest;
    settingsRevision: Id;
    result: "valid" | "invalid";
    validationRef: Id;
  }[];
}
