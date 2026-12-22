import type { Id } from "../common/Id.ts";

/**
 * A role and the limits on its context, access and effects.
 */
export interface RoleDefinition {
  schemaVersion: 1;
  roleId: "lead" | "researcher" | "architect" | "validator" | "communicator";
  description: string;
  modelClass: "coding" | "research" | "deep_reasoning" | "review" | "fast";
  writeAccess: "none" | "task_branch" | "artifacts_only";
  independentContext: boolean;
  quorumEligible: boolean;
  distinctProviderFrom?: ("lead" | "researcher" | "architect" | "validator" | "communicator")[];
  discretionaryEgress: "forbidden" | "mode_dependent";
  /**
   * @minItems 1
   */
  modes: ("default" | "code" | "web")[];
  skills: Id[];
  tools: string[];
  permittedEffectClasses: string[];
}
