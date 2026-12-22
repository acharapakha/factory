import type { Id } from "../common/Id.ts";

/**
 * Project settings expanded separately for policy and work, with additional denials and effect tiers.
 */
export interface PolicyPreset {
  schemaVersion: 1;
  presetId: "observe" | "restricted" | "supervised" | "standard";
  description: string;
  /**
   * True for standard and false for every other preset, as checked by pack-preset-widening.
   */
  widenRelativeToSupervised: boolean;
  denyAllExternalWrites: boolean;
  egressProfile: "standard" | "code_host_and_registries_only";
  policyValues: {
    "project.ship_gate.policy": "always_ask" | "two_way_auto";
    "ci.tainted_mode": "deny" | "after_approval" | "restricted_runner";
    "research.sensitive_web": "deny" | "release" | "trusted_origins" | "deterministic_release";
    "policy.research.mode": "code_only" | "code_first" | "web_only";
    "policy.approval.t2_quorum_allowed": boolean;
    "approvals.approver": "owner" | "delegated_role";
    "taint.pinned_dependencies": "untrusted" | "trusted";
    "secrets.on_detect": "quarantine";
  };
  workSettingValues: {
    "project.attach.interactive_allowed": boolean;
    "project.intake.untrusted_comments": "quote_as_data" | "ignore";
  };
  extraHardDeny: Id[];
  /**
   * Effect tier overrides may only tighten. The pack validator must enforce this against the baseline effect tiers.
   */
  tierOverrides: {
    [k: string]: "T1" | "T2" | "T3" | undefined;
  };
}
