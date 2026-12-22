import type {
  CommonPackDefaults,
  PolicyPreset,
  RoleDefinition,
  WorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import { validateProjectId } from "@acharapakha/factory-contracts";
import type { ProjectId, Result } from "@acharapakha/factory-kernel";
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

const EXTERNAL_WRITE_DENIES = [
  "effect:git_push",
  "effect:open_pr",
  "effect:update_pr",
  "effect:merge",
  "effect:deploy",
  "effect:plan_publication",
  "effect:artifact_publish",
  "effect:tracker_update",
  "effect:release",
  "tool:propose_git_push",
  "tool:propose_open_pr",
];

const SUPERVISED_POLICY: PolicyPreset["policyValues"] = {
  "project.ship_gate.policy": "always_ask",
  "ci.tainted_mode": "after_approval",
  "research.sensitive_web": "release",
  "policy.research.mode": "code_first",
  "policy.approval.t2_quorum_allowed": false,
  "approvals.approver": "owner",
  "taint.pinned_dependencies": "untrusted",
  "secrets.on_detect": "quarantine",
};

export const PRESETS: readonly PolicyPreset[] = [
  {
    schemaVersion: 1,
    presetId: "observe",
    description: "Read-only observation.",
    widenRelativeToSupervised: false,
    denyAllExternalWrites: true,
    egressProfile: "standard",
    policyValues: { ...SUPERVISED_POLICY, "ci.tainted_mode": "deny", "research.sensitive_web": "deny" },
    workSettingValues: {
      "project.attach.interactive_allowed": false,
      "project.intake.untrusted_comments": "quote_as_data",
    },
    extraHardDeny: EXTERNAL_WRITE_DENIES,
    tierOverrides: {},
  },
  {
    schemaVersion: 1,
    presetId: "restricted",
    description: "Restricted egress and writes.",
    widenRelativeToSupervised: false,
    denyAllExternalWrites: true,
    egressProfile: "code_host_and_registries_only",
    policyValues: {
      ...SUPERVISED_POLICY,
      "ci.tainted_mode": "deny",
      "research.sensitive_web": "deny",
      "policy.research.mode": "code_only",
    },
    workSettingValues: { "project.attach.interactive_allowed": false, "project.intake.untrusted_comments": "ignore" },
    extraHardDeny: [...EXTERNAL_WRITE_DENIES, "decide:hosted", "egress:discretionary"],
    tierOverrides: {},
  },
  {
    schemaVersion: 1,
    presetId: "supervised",
    description: "Supervised implementation.",
    widenRelativeToSupervised: false,
    denyAllExternalWrites: false,
    egressProfile: "standard",
    policyValues: SUPERVISED_POLICY,
    workSettingValues: {
      "project.attach.interactive_allowed": true,
      "project.intake.untrusted_comments": "quote_as_data",
    },
    extraHardDeny: [],
    tierOverrides: {},
  },
  {
    schemaVersion: 1,
    presetId: "standard",
    description: "Standard shipping.",
    widenRelativeToSupervised: true,
    denyAllExternalWrites: false,
    egressProfile: "standard",
    policyValues: { ...SUPERVISED_POLICY, "project.ship_gate.policy": "two_way_auto" },
    workSettingValues: {
      "project.attach.interactive_allowed": true,
      "project.intake.untrusted_comments": "quote_as_data",
    },
    extraHardDeny: [],
    tierOverrides: {},
  },
];

export const CORE_ROLES: readonly RoleDefinition[] = [
  {
    schemaVersion: 1,
    roleId: "lead",
    description: "Primary implementer.",
    modelClass: "coding",
    writeAccess: "task_branch",
    independentContext: false,
    quorumEligible: true,
    discretionaryEgress: "forbidden",
    modes: ["default"],
    skills: ["implement"],
    tools: ["pipeline_send"],
    permittedEffectClasses: ["git_push", "open_pr", "update_pr", "merge", "tracker_update"],
  },
  {
    schemaVersion: 1,
    roleId: "researcher",
    description: "Read-only researcher.",
    modelClass: "research",
    writeAccess: "none",
    independentContext: true,
    quorumEligible: false,
    discretionaryEgress: "mode_dependent",
    modes: ["code", "web"],
    skills: ["research"],
    tools: ["pipeline_send"],
    permittedEffectClasses: [],
  },
  {
    schemaVersion: 1,
    roleId: "architect",
    description: "Planner.",
    modelClass: "deep_reasoning",
    writeAccess: "artifacts_only",
    independentContext: true,
    quorumEligible: true,
    discretionaryEgress: "forbidden",
    modes: ["default"],
    skills: ["to-spec"],
    tools: ["pipeline_send"],
    permittedEffectClasses: ["plan_publication"],
  },
  {
    schemaVersion: 1,
    roleId: "validator",
    description: "Independent reviewer.",
    modelClass: "review",
    writeAccess: "none",
    independentContext: true,
    quorumEligible: true,
    discretionaryEgress: "forbidden",
    modes: ["default"],
    skills: ["code-review"],
    tools: ["pipeline_send"],
    permittedEffectClasses: [],
  },
  {
    schemaVersion: 1,
    roleId: "communicator",
    description: "Owner liaison.",
    modelClass: "fast",
    writeAccess: "none",
    independentContext: true,
    quorumEligible: false,
    discretionaryEgress: "forbidden",
    modes: ["default"],
    skills: ["handoff"],
    tools: ["pipeline_send"],
    permittedEffectClasses: [],
  },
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
      { edgeId: "impl_done", from: "implement", onOutcome: "passed", to: { variant: "stage", stageId: "validate" } },
      {
        edgeId: "impl_esc",
        from: "implement",
        onOutcome: "escalated",
        to: { variant: "terminate", outcomeId: "escalated" },
      },
      { edgeId: "val_done", from: "validate", onOutcome: "passed", to: { variant: "stage", stageId: "ship" } },
      {
        edgeId: "val_fix",
        from: "validate",
        onOutcome: "local_fix",
        to: { variant: "stage", stageId: "implement" },
        cap: 3,
        onCap: "val_esc",
      },
      {
        edgeId: "val_esc",
        from: "validate",
        onOutcome: "escalated",
        to: { variant: "terminate", outcomeId: "escalated" },
      },
      { edgeId: "ship_done", from: "ship", onOutcome: "passed", to: { variant: "terminate", outcomeId: "delivered" } },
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
    {
      stageId: "implement",
      primaryRole: "lead",
      allowedDetourRoles: [],
      parallelism: "single",
      gates: ["local_checks"],
      hostedCiPolicy: "none",
      skills: ["least-change"],
      tools: ["propose_git_push"],
      permittedEffectClasses: ["git_push"],
    },
    {
      stageId: "validate",
      primaryRole: "validator",
      allowedDetourRoles: [],
      parallelism: "single",
      gates: ["validator"],
      hostedCiPolicy: "none",
      skills: [],
      tools: [],
      permittedEffectClasses: [],
    },
    {
      stageId: "ship",
      primaryRole: "lead",
      allowedDetourRoles: [],
      parallelism: "single",
      gates: ["ship_gate", "human_checkpoint"],
      hostedCiPolicy: "after_ship_approval",
      skills: [],
      tools: ["propose_open_pr"],
      permittedEffectClasses: ["open_pr", "merge"],
    },
  ],
};
