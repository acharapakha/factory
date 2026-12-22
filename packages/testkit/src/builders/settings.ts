import { type ResolutionInputs, resolve } from "@acharapakha/factory-domain/settings";

const disabled = { adapter: "disabled", image: "disabled" };
const defaults: ResolutionInputs = {
  host: {
    providers: { claude: disabled, codex: disabled, agy: disabled },
    capabilities: [],
    artifactsRoot: "/tmp/artifacts",
    localDecisionEndpoint: "http://localhost:8080",
    localDecisionModel: "test",
  },
  pack: {
    common: {
      schemaVersion: 1,
      commonSkills: [],
      commonTools: [],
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
    },
    presets: [
      {
        schemaVersion: 1,
        presetId: "supervised",
        description: "Test project",
        widenRelativeToSupervised: false,
        denyAllExternalWrites: false,
        egressProfile: "standard",
        policyValues: {
          "project.ship_gate.policy": "always_ask",
          "ci.tainted_mode": "after_approval",
          "research.sensitive_web": "release",
          "policy.research.mode": "code_first",
          "policy.approval.t2_quorum_allowed": false,
          "approvals.approver": "owner",
          "taint.pinned_dependencies": "untrusted",
          "secrets.on_detect": "quarantine",
        },
        workSettingValues: {
          "project.attach.interactive_allowed": true,
          "project.intake.untrusted_comments": "quote_as_data",
        },
        extraHardDeny: [],
        tierOverrides: {},
      },
    ],
  },
};

export function resolveTestSettings(layers: NonNullable<ResolutionInputs["layers"]>) {
  const result = resolve({ ...defaults, layers });
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.value;
}
