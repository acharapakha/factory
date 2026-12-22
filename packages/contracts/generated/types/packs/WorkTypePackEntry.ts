import type { Duration } from "../common/Duration.ts";
import type { Id } from "../common/Id.ts";
import type { StageBinding } from "../packs/StageBinding.ts";
import type { WorkTypeBudget } from "../packs/WorkTypeBudget.ts";
import type { WorkDefinition } from "../work/WorkDefinition.ts";

/**
 * A work definition with its execution settings and stage bindings.
 */
export interface WorkTypePackEntry {
  schemaVersion: 1;
  description: string;
  definition: WorkDefinition;
  verificationLevel: "minimal" | "standard" | "full";
  humanInteraction: "autonomous" | "gated" | "collaborative";
  mergePolicy: "forbidden" | "ship_gate" | "human_only";
  defaultBudget: WorkTypeBudget;
  workTypeSkills: Id[];
  workTypeTools: string[];
  /**
   * @minItems 1
   */
  stageBindings: StageBinding[];
  /**
   * Work-type values only. Check-in thresholds use whole percentages in stage bindings.
   */
  settingsDefaults?: {
    "leases.max_wait_hold"?: Duration;
    "poc.time_box"?: Duration;
    "channel.ask_deadline"?: Duration;
    "session.skills"?: Id[];
    "session.tools"?: string[];
    "policy.hard_deny"?: Id[];
    "project.bindings.{role}"?: {
      [k: string]:
        | {
            chain: string[];
            distinct_provider_from?: string;
          }
        | undefined;
    };
  };
}
