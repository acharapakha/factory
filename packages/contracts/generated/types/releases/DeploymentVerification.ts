import type { Id } from "../common/Id.ts";
import type { ComponentRef } from "../releases/ComponentRef.ts";

/**
 * The result of releases.verifyDeployment.v1: the serving build matches, with its health evidence; it does not; or the outcome is uncertain and goes to reconciliation.
 */
export type DeploymentVerification =
  | {
      variant: "verified";
      servingBuild: ComponentRef;
      healthEvidenceRef: Id;
    }
  | {
      variant: "failed";
      evidenceRef: Id;
    }
  | {
      variant: "uncertain";
      evidenceRef: Id;
    };
