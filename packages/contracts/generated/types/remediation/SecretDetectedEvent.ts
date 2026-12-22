import type { ScannerRuleId } from "../remediation/ScannerRuleId.ts";

/**
 * The payload of the remediation.secret_detected.v1 event: identifies a secret detection, its rule, and the number of marked targets, with no secret or record content.
 */
export interface SecretDetectedEvent {
  detectionId: string;
  ruleId: ScannerRuleId;
  targetCount: number;
}
