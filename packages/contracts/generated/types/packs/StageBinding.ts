import type { Id } from "../common/Id.ts";

/**
 * Execution roles, checks and permitted effects for one stage of a work definition.
 */
export interface StageBinding {
  stageId: string;
  primaryRole: "lead" | "researcher" | "architect" | "validator" | "communicator";
  allowedDetourRoles: ("lead" | "researcher" | "architect" | "validator" | "communicator")[];
  parallelism: "single" | "fan_out";
  gates: (
    | "intake_readiness"
    | "local_checks"
    | "hosted_ci"
    | "validator"
    | "quorum"
    | "check_in"
    | "ship_gate"
    | "human_checkpoint"
  )[];
  hostedCiPolicy: "none" | "untainted_or_restricted_runner" | "after_ship_approval";
  skills: Id[];
  tools: string[];
  permittedEffectClasses: string[];
  checkInTriggers?: {
    everyTurns: number;
    everyMinutes: number;
    sameFailureRepeats: number;
    spendPercent: number;
  };
}
