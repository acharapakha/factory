import type { Causation } from "../common/Causation.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { ScannerRuleId } from "../remediation/ScannerRuleId.ts";

/**
 * Input to remediation.quarantine.v1: detect a leaked secret and mark versioned targets or outside copies (at least one of the two lists must be non-empty), contain the incident once runs are fenced and the value is blocked outbound, or clear a false positive under an approved T2 owner approval with a reference to stored evidence.
 */
export type QuarantineRequest =
  | {
      variant: "detect";
      projectId: ProjectId;
      detectionId: string;
      ruleId: ScannerRuleId;
      targets: {
        kind: string;
        id: string;
        version: string;
      }[];
      outsideCopies: string[];
      causation: Causation;
    }
  | {
      variant: "contain";
      projectId: ProjectId;
      detectionId: string;
      causation: Causation;
    }
  | {
      variant: "clear";
      projectId: ProjectId;
      detectionId: string;
      approvalId: string;
      reasonRef: string;
      causation: Causation;
    };
