import type {
  CommonPackDefaults,
  PolicyPreset,
  RoleDefinition,
  StageBinding,
  WorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import { validateProjectId } from "@acharapakha/factory-contracts";
import type { ProjectId, Result } from "@acharapakha/factory-contracts/kernel";
import type { HostDefaultsInput } from "../src/index.ts";

/** Fires an event and returns the accepted step; fails the test with the rejection otherwise. */
export function accept<S, E, F>(
  transition: (state: S, event: E) => Result<{ state: S; effects: readonly F[] }, { rejected: string }>,
  state: S,
  event: E,
): { state: S; effects: readonly F[] } {
  const result = transition(state, event);
  if (!result.ok) throw new Error(`rejected ${JSON.stringify(event)} in ${JSON.stringify(state)}`);
  return result.value;
}

/** The refusal of an event: the state and event come back unchanged, with the one rejection name. */
export function refusal<S, E, F>(
  transition: (
    state: S,
    event: E,
  ) => Result<{ state: S; effects: readonly F[] }, { rejected: string; state: S; event: E }>,
  state: S,
  event: E,
): { rejected: string; state: S; event: E } | undefined {
  const result = transition(state, event);
  return result.ok ? undefined : result.error;
}

export function projectId(value: string): ProjectId {
  if (!validateProjectId(value)) throw new Error("invalid test project ID");
  return value;
}

export const COMMON_DEFAULTS: CommonPackDefaults = {
  schemaVersion: 1,
  commonSkills: ["evidence-discipline", "clarify"],
  commonTools: ["record_evidence", "pipeline_read"],
  hardDenyFloor: [
    "agent_config_write",
    "agent_policy_modify",
    "agent_hook_modify",
    "agent_evaluator_modify",
    "poc_merge_to_protected",
    "unamended_contract_test_edit",
    "tool:lease_force_release",
    "tool:resource_register",
  ],
  defaultPolicyPreset: "supervised",
  defaultSkillsSource: "core-skills",
  defaultTrustSources: ["owner_auth_channel"],
};

const WRITE_EFFECTS = [
  "git_push",
  "open_pr",
  "update_pr",
  "merge",
  "deploy",
  "plan_publication",
  "artifact_publish",
  "tracker_update",
  "release",
];
const WRITE_DENIES = [...WRITE_EFFECTS.map((e) => `effect:${e}`), "tool:propose_git_push", "tool:propose_open_pr"];
const SUP_POLICY: PolicyPreset["policyValues"] = {
  "project.ship_gate.policy": "always_ask",
  "ci.tainted_mode": "after_approval",
  "research.sensitive_web": "release",
  "policy.research.mode": "code_first",
  "policy.approval.t2_quorum_allowed": false,
  "approvals.approver": "owner",
  "taint.pinned_dependencies": "untrusted",
  "secrets.on_detect": "quarantine",
};
function mkPre(
  presetId: PolicyPreset["presetId"],
  policy: Partial<PolicyPreset["policyValues"]>,
  interactive: boolean,
  comments: "ignore" | "quote_as_data",
  extraHardDeny: string[],
): PolicyPreset {
  return {
    schemaVersion: 1,
    presetId,
    description: presetId,
    widenRelativeToSupervised: presetId === "standard",
    denyAllExternalWrites: presetId === "observe" || presetId === "restricted",
    egressProfile: presetId === "restricted" ? "code_host_and_registries_only" : "standard",
    policyValues: { ...SUP_POLICY, ...policy },
    workSettingValues: {
      "project.attach.interactive_allowed": interactive,
      "project.intake.untrusted_comments": comments,
    },
    extraHardDeny,
    tierOverrides: {},
  };
}
const OBS_POL: Partial<PolicyPreset["policyValues"]> = { "ci.tainted_mode": "deny", "research.sensitive_web": "deny" };
export const PRESETS: readonly PolicyPreset[] = [
  mkPre("observe", OBS_POL, false, "quote_as_data", WRITE_DENIES),
  mkPre("restricted", { ...OBS_POL, "policy.research.mode": "code_only" }, false, "ignore", [
    ...WRITE_DENIES,
    "decide:hosted",
    "egress:discretionary",
  ]),
  mkPre("supervised", {}, true, "quote_as_data", []),
  mkPre("standard", { "project.ship_gate.policy": "two_way_auto" }, true, "quote_as_data", []),
];

function mkRole(
  roleId: RoleDefinition["roleId"],
  modelClass: RoleDefinition["modelClass"],
  writeAccess: RoleDefinition["writeAccess"],
  quorumEligible: boolean,
  skill: string,
  permittedEffectClasses: RoleDefinition["permittedEffectClasses"],
): RoleDefinition {
  return {
    schemaVersion: 1,
    roleId,
    description: roleId,
    modelClass,
    writeAccess,
    independentContext: roleId !== "lead",
    quorumEligible,
    discretionaryEgress: roleId === "researcher" ? "mode_dependent" : "forbidden",
    modes: roleId === "researcher" ? ["code", "web"] : ["default"],
    skills: [skill],
    tools: ["pipeline_send"],
    permittedEffectClasses,
  };
}
export const CORE_ROLES: readonly RoleDefinition[] = [
  mkRole("lead", "coding", "task_branch", true, "implement", [
    "git_push",
    "open_pr",
    "update_pr",
    "merge",
    "tracker_update",
  ]),
  mkRole("researcher", "research", "none", false, "research", []),
  mkRole("architect", "deep_reasoning", "artifacts_only", true, "to-spec", ["plan_publication"]),
  mkRole("validator", "review", "none", true, "code-review", []),
  mkRole("communicator", "fast", "none", false, "handoff", []),
];

export const HOST_DEFAULTS: HostDefaultsInput = {
  providers: {
    claude: { adapter: "claude", image: "registry.example/claude:1" },
    codex: { adapter: "codex", image: "registry.example/codex:1" },
    agy: { adapter: "disabled", image: "disabled" },
  },
  capabilities: ["local_decision_models"],
  artifactsRoot: "/srv/factory/artifacts",
  localDecisionEndpoint: "http://127.0.0.1:8080",
  localDecisionModel: "local-judge",
};

type Edge = WorkTypePackEntry["definition"]["edges"][number];
const toStage = (
  edgeId: string,
  from: string,
  onOutcome: Edge["onOutcome"],
  stageId: string,
  cap?: number,
  onCap?: string,
): Edge => ({
  edgeId,
  from,
  onOutcome,
  to: { variant: "stage", stageId },
  ...(cap !== undefined ? { cap } : {}),
  ...(onCap !== undefined ? { onCap } : {}),
});
const toEnd = (edgeId: string, from: string, onOutcome: Edge["onOutcome"], outcomeId: string): Edge => ({
  edgeId,
  from,
  onOutcome,
  to: { variant: "terminate", outcomeId },
});
const mkSt = (
  stageId: string,
  primaryRole: StageBinding["primaryRole"],
  gates: StageBinding["gates"],
  skills: string[],
  tools: string[],
  permittedEffectClasses: StageBinding["permittedEffectClasses"],
): StageBinding => ({
  stageId,
  primaryRole,
  allowedDetourRoles: [],
  parallelism: "single",
  gates,
  hostedCiPolicy: stageId === "ship" ? "after_ship_approval" : "none",
  skills,
  tools,
  permittedEffectClasses,
});

export const SAMPLE_WORK_TYPE: WorkTypePackEntry = {
  schemaVersion: 1,
  description: "Implement and verify a ticket.",
  definition: {
    schemaVersion: 1,
    typeId: "ticket",
    version: "0.1.0",
    initialStage: "implement",
    stages: [{ stageId: "implement" }, { stageId: "validate" }, { stageId: "ship" }],
    edges: [
      toStage("impl_done", "implement", "passed", "validate"),
      toEnd("impl_esc", "implement", "escalated", "escalated"),
      toStage("val_done", "validate", "passed", "ship"),
      toStage("val_fix", "validate", "local_fix", "implement", 3, "val_esc"),
      toEnd("val_esc", "validate", "escalated", "escalated"),
      toEnd("ship_done", "ship", "passed", "delivered"),
    ],
    requiredOutputs: [{ outputId: "change_set", stageId: "implement" }],
    humanCheckpoints: [{ checkpointId: "ship_approval", stageId: "ship" }],
    permittedEffectClasses: ["git_push", "open_pr", "merge"],
    completionPredicates: [
      { variant: "output_committed", outputId: "change_set" },
      { variant: "checkpoint_passed", checkpointId: "ship_approval" },
    ],
    terminationOutcomes: [
      { outcomeId: "delivered", successful: true },
      { outcomeId: "escalated", successful: false },
    ],
    linkedAdmissionRules: [],
    limits: { maxTransitions: 10 },
    lineageRules: { maximumDepth: 2 },
  },
  verificationLevel: "full",
  humanInteraction: "gated",
  mergePolicy: "ship_gate",
  defaultBudget: { softTokenBudget: 100000, warnPercent: [50, 100], maxDurationMs: 86400000 },
  workTypeSkills: ["tdd"],
  workTypeTools: ["check_in"],
  stageBindings: [
    mkSt("implement", "lead", ["local_checks"], ["least-change"], ["propose_git_push"], ["git_push"]),
    mkSt("validate", "validator", ["validator"], [], [], []),
    mkSt("ship", "lead", ["ship_gate", "human_checkpoint"], [], ["propose_open_pr"], ["open_pr", "merge"]),
  ],
};
