import type { Id } from "../common/Id.ts";

/**
 * Shared session defaults and the policy floor supplied by the core pack.
 */
export interface CommonPackDefaults {
  schemaVersion: 1;
  commonSkills: Id[];
  commonTools: string[];
  /**
   * @minItems 1
   */
  hardDenyFloor: Id[];
  defaultPolicyPreset: "observe" | "restricted" | "supervised" | "standard";
  defaultSkillsSource: Id;
  defaultTrustSources: Id[];
}
