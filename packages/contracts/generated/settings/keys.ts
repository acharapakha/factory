// Generated from settings/keys.yaml by the contracts generator; never edit by hand.

import type { PolicyWidenDelta } from "../types/settings/PolicyWidenDelta.ts";
import type { SettingsApplyPoint } from "../types/settings/SettingsApplyPoint.ts";
import type { SettingsKey } from "../types/settings/SettingsKey.ts";
import type { SettingsLayer } from "../types/settings/SettingsLayer.ts";
import type { SettingsPatchForMachine } from "../types/settings/SettingsPatchForMachine.ts";
import type { SettingsPatchForProject } from "../types/settings/SettingsPatchForProject.ts";
import type { SettingsPatchForRole } from "../types/settings/SettingsPatchForRole.ts";
import type { SettingsPatchForSession } from "../types/settings/SettingsPatchForSession.ts";
import type { SettingsPatchForStage } from "../types/settings/SettingsPatchForStage.ts";
import type { SettingsPatchForUser } from "../types/settings/SettingsPatchForUser.ts";
import type { SettingsPatchForWorkType } from "../types/settings/SettingsPatchForWorkType.ts";
import type { SettingsValues } from "../types/settings/SettingsValues.ts";

/** Every layer, lowest first. */
export const SETTINGS_LAYERS = [
  "defaults",
  "machine",
  "user",
  "project",
  "work_type",
  "role",
  "stage",
  "session",
] as const satisfies readonly SettingsLayer[];

/** The layers a SettingsWriteCommand may write: every layer but "defaults". */
export type WritableSettingsLayer = Exclude<SettingsLayer, "defaults">;

/** A change at any layer (every key optional; null unsets). The wire carries one layer's patch. */
export type { SettingsPatch } from "../types/settings/SettingsPatch.ts";

/** The patch type of each writable layer. */
export interface SettingsPatchByLayer {
  machine: SettingsPatchForMachine;
  user: SettingsPatchForUser;
  project: SettingsPatchForProject;
  work_type: SettingsPatchForWorkType;
  role: SettingsPatchForRole;
  stage: SettingsPatchForStage;
  session: SettingsPatchForSession;
}

/** The patch a layer accepts: keys above the layer, and policy keys at machine, are type errors. */
export type SettingsPatchFor<L extends WritableSettingsLayer> = SettingsPatchByLayer[L];

/** The policy keys (machine_settable: false); policyHash covers exactly these. */
export type PolicyKey =
  | "session.tools"
  | "policy.preset"
  | "policy.hard_deny"
  | "policy.protected_paths"
  | "policy.approval.action_ttl"
  | "policy.cache_max_age"
  | "policy.approval.t2_quorum_allowed"
  | "approvals.approver"
  | "approvals.structured_facts_model"
  | "project.ship_gate.policy"
  | "project.boundary"
  | "project.trust.sources"
  | "taint.pinned_dependencies"
  | "ci.tainted_mode"
  | "project.ci.runners"
  | "research.sensitive_web"
  | "research.release.max_bytes"
  | "research.trusted_origins"
  | "policy.research.mode"
  | "secrets.on_detect"
  | "project.knowledge.shared_scopes"
  | "policy.widen.{ruleId}";

/** The policy keys a project may widen through policy.widen.{ruleId}. */
export type WidenablePolicyKey = PolicyWidenDelta["targetKey"];

/** Which external input supplies a key's layer-1 default when the catalogue fixes no value of its own. */
export type SettingsDefaultSource = "host" | "user" | "pack" | "project";

/** How one key merges across layers, how high it may be set, its step-up gate and when a change applies. */
export interface SettingsKeyMeta {
  readonly merge: "override" | "min" | "restrict" | "union_deny" | "set_union_minus_deny";
  readonly maxLayer: WritableSettingsLayer;
  /** The lowest layer that may set the key, when not every layer up to maxLayer may. */
  readonly minLayer?: WritableSettingsLayer;
  /** Which external input supplies the layer-1 default when the catalogue fixes no value of its own. */
  readonly defaultSource?: SettingsDefaultSource;
  readonly widenGate: "none" | "t3" | "t3_citation";
  readonly machineSettable: boolean;
  readonly visibility?: "secret" | "private";
  /** Ordered keys apply a tightening and a loosening at their own points; only policy.hard_deny can loosen among union_deny keys. */
  readonly apply:
    | { readonly tighten: readonly SettingsApplyPoint[]; readonly loosen?: readonly SettingsApplyPoint[] }
    | {
        readonly at: SettingsApplyPoint;
        /** The first condition whose key holds `equals` replaces `at` with its own point. */
        readonly when?: readonly {
          readonly key: SettingsKey;
          readonly equals: string;
          readonly at: SettingsApplyPoint;
        }[];
      };
}

/** The catalogue's attributes of every key. */
export const settingsKeyMeta = {
  "project.skills.follow": {
    merge: "override",
    maxLayer: "project",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_stage", when: [{ key: "runtime.resolve_at", equals: "session", at: "next_session" }] },
  },
  "project.skills.source": {
    merge: "override",
    maxLayer: "project",
    defaultSource: "pack",
    widenGate: "t3",
    machineSettable: true,
    apply: { at: "next_stage" },
  },
  "runtime.resolve_at": {
    merge: "override",
    maxLayer: "project",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "new_items" },
  },
  "project.work_types.{id}.pack_version": {
    merge: "override",
    maxLayer: "project",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "new_items" },
  },
  "pack.work_type.{id}.migrate_in_flight": {
    merge: "override",
    maxLayer: "project",
    widenGate: "t3",
    machineSettable: true,
    apply: { at: "next_stage" },
  },
  "promotion.strategy.{kind}": {
    merge: "override",
    maxLayer: "user",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_dispatch" },
  },
  "machine.release.channel": {
    merge: "override",
    maxLayer: "machine",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_dispatch" },
  },
  "project.release.allow_canary": {
    merge: "restrict",
    maxLayer: "project",
    widenGate: "none",
    machineSettable: true,
    apply: { tighten: ["next_dispatch"], loosen: ["next_dispatch"] },
  },
  "user.release.canary_scope": {
    merge: "restrict",
    maxLayer: "project",
    widenGate: "t3",
    machineSettable: true,
    apply: { tighten: ["immediate"], loosen: ["next_dispatch"] },
  },
  "user.release.promote_after": {
    merge: "restrict",
    maxLayer: "user",
    widenGate: "t3",
    machineSettable: true,
    apply: { tighten: ["next_dispatch"], loosen: ["next_dispatch"] },
  },
  "user.release.rollback_on": {
    merge: "min",
    maxLayer: "user",
    widenGate: "none",
    machineSettable: true,
    apply: { tighten: ["immediate"], loosen: ["next_dispatch"] },
  },
  "user.release.auto_rollback": {
    merge: "override",
    maxLayer: "user",
    widenGate: "t3",
    machineSettable: true,
    apply: { at: "next_dispatch" },
  },
  "user.release.max_live_builds": {
    merge: "min",
    maxLayer: "user",
    widenGate: "none",
    machineSettable: true,
    apply: { tighten: ["next_dispatch"], loosen: ["next_dispatch"] },
  },
  "user.evals.schedule": {
    merge: "override",
    maxLayer: "user",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_dispatch" },
  },
  "providers.cli_update_cadence": {
    merge: "override",
    maxLayer: "machine",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_dispatch" },
  },
  "contracts.supported_majors": {
    merge: "override",
    maxLayer: "machine",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_dispatch" },
  },
  "machine.parallelism.max_sessions": {
    merge: "min",
    maxLayer: "machine",
    widenGate: "none",
    machineSettable: true,
    apply: { tighten: ["next_dispatch"], loosen: ["next_dispatch"] },
  },
  "machine.parallelism.provider.claude": {
    merge: "min",
    maxLayer: "machine",
    widenGate: "none",
    machineSettable: true,
    apply: { tighten: ["next_dispatch"], loosen: ["next_dispatch"] },
  },
  "machine.parallelism.provider.codex": {
    merge: "min",
    maxLayer: "machine",
    widenGate: "none",
    machineSettable: true,
    apply: { tighten: ["next_dispatch"], loosen: ["next_dispatch"] },
  },
  "machine.parallelism.provider.agy": {
    merge: "min",
    maxLayer: "machine",
    widenGate: "none",
    machineSettable: true,
    apply: { tighten: ["next_dispatch"], loosen: ["next_dispatch"] },
  },
  "machine.concurrency.communicator_reserve": {
    merge: "min",
    maxLayer: "machine",
    widenGate: "none",
    machineSettable: true,
    apply: { tighten: ["next_dispatch"], loosen: ["next_dispatch"] },
  },
  "user.parallelism.global_max": {
    merge: "min",
    maxLayer: "user",
    widenGate: "none",
    machineSettable: true,
    apply: { tighten: ["next_dispatch"], loosen: ["next_dispatch"] },
  },
  "project.parallelism.max_sessions": {
    merge: "min",
    maxLayer: "project",
    widenGate: "none",
    machineSettable: true,
    apply: { tighten: ["next_dispatch"], loosen: ["next_dispatch"] },
  },
  "project.parallelism.per_item": {
    merge: "min",
    maxLayer: "project",
    widenGate: "none",
    machineSettable: true,
    apply: { tighten: ["next_dispatch"], loosen: ["next_dispatch"] },
  },
  "leases.max_wait_hold": {
    merge: "min",
    maxLayer: "stage",
    widenGate: "none",
    machineSettable: true,
    apply: { tighten: ["next_dispatch"], loosen: ["next_stage"] },
  },
  "items.max_lineage_depth": {
    merge: "override",
    maxLayer: "project",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "new_items" },
  },
  "work_type.{id}.loop_caps.{edge}": {
    merge: "override",
    maxLayer: "project",
    defaultSource: "pack",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "new_items" },
  },
  "limits.max_transitions": {
    merge: "override",
    maxLayer: "project",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "new_items" },
  },
  "poc.box_action": {
    merge: "override",
    maxLayer: "project",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_turn" },
  },
  "poc.time_box": {
    merge: "override",
    maxLayer: "session",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_turn" },
  },
  "bug.needs_info.auto_close_after": {
    merge: "override",
    maxLayer: "project",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_turn" },
  },
  "intake.self_improvement.enabled": {
    merge: "override",
    maxLayer: "user",
    widenGate: "t3",
    machineSettable: true,
    apply: { at: "next_dispatch" },
  },
  "project.intake.untrusted_comments": {
    merge: "restrict",
    maxLayer: "project",
    widenGate: "t3",
    machineSettable: true,
    apply: { tighten: ["next_dispatch"], loosen: ["next_dispatch"] },
  },
  "project.missing_credential.route": {
    merge: "override",
    maxLayer: "project",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_dispatch" },
  },
  "project.release.on_partial": {
    merge: "override",
    maxLayer: "project",
    widenGate: "t3",
    machineSettable: true,
    apply: { at: "next_dispatch" },
  },
  "project.incident.auto_rollback": {
    merge: "override",
    maxLayer: "project",
    widenGate: "t3",
    machineSettable: true,
    apply: { at: "next_dispatch" },
  },
  "run.turns_per_history": {
    merge: "override",
    maxLayer: "project",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_session" },
  },
  "run.idle_sandbox_ttl": {
    merge: "min",
    maxLayer: "project",
    widenGate: "none",
    machineSettable: true,
    apply: { tighten: ["next_dispatch"], loosen: ["next_dispatch"] },
  },
  "run.max_recoveries": {
    merge: "min",
    maxLayer: "project",
    widenGate: "none",
    machineSettable: true,
    apply: { tighten: ["next_turn"], loosen: ["next_session"] },
  },
  "run.on_backbone_unavailable": {
    merge: "override",
    maxLayer: "project",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_turn" },
  },
  "item.history_soft_limit": {
    merge: "override",
    maxLayer: "machine",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_dispatch" },
  },
  "pack.runs.resume_policy": {
    merge: "override",
    maxLayer: "project",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_session" },
  },
  "channel.delivery": {
    merge: "restrict",
    maxLayer: "project",
    widenGate: "none",
    machineSettable: true,
    apply: { tighten: ["next_turn"], loosen: ["next_session"] },
  },
  redirect_on_dead_addressee: {
    merge: "override",
    maxLayer: "project",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_dispatch" },
  },
  "channel.ask_deadline": {
    merge: "override",
    maxLayer: "stage",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_turn" },
  },
  "channel.spawn_on_ask": {
    merge: "restrict",
    maxLayer: "project",
    widenGate: "t3",
    machineSettable: true,
    apply: { tighten: ["next_tool_call"], loosen: ["next_session"] },
  },
  "project.channel.steer_from_roles": {
    merge: "restrict",
    maxLayer: "project",
    widenGate: "t3",
    machineSettable: true,
    apply: { tighten: ["next_tool_call"], loosen: ["next_session"] },
  },
  "project.steer.verify": {
    merge: "override",
    maxLayer: "project",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_session" },
  },
  "project.steer.on_violation": {
    merge: "override",
    maxLayer: "project",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_turn" },
  },
  "user.attach.default_mode": {
    merge: "restrict",
    maxLayer: "user",
    widenGate: "t3",
    machineSettable: true,
    apply: { tighten: ["next_tool_call"], loosen: ["next_session"] },
  },
  "project.attach.interactive_allowed": {
    merge: "restrict",
    maxLayer: "project",
    widenGate: "t3",
    machineSettable: true,
    apply: { tighten: ["next_tool_call"], loosen: ["next_session"] },
  },
  "machine.attach.transport": {
    merge: "override",
    maxLayer: "machine",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_dispatch" },
  },
  "user.communication.steer_confirm": {
    merge: "restrict",
    maxLayer: "user",
    widenGate: "none",
    machineSettable: true,
    apply: { tighten: ["next_turn"], loosen: ["next_session"] },
  },
  "communicator.live_checkin": {
    merge: "override",
    maxLayer: "project",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_turn" },
  },
  "spend.warn_thresholds": {
    merge: "override",
    maxLayer: "project",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_turn" },
  },
  "spend.hard_cap": {
    merge: "min",
    maxLayer: "project",
    widenGate: "none",
    machineSettable: true,
    apply: { tighten: ["next_turn"], loosen: ["next_session"] },
  },
  "session.skills": {
    merge: "set_union_minus_deny",
    maxLayer: "stage",
    defaultSource: "pack",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_session" },
  },
  "session.tools": {
    merge: "set_union_minus_deny",
    maxLayer: "stage",
    defaultSource: "pack",
    widenGate: "t3",
    machineSettable: false,
    apply: { at: "next_session" },
  },
  "check_in.triggers": {
    merge: "override",
    maxLayer: "stage",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_turn" },
  },
  "human_step.remind_schedule": {
    merge: "override",
    maxLayer: "project",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_turn" },
  },
  "machine.providers.claude.cli_version": {
    merge: "override",
    maxLayer: "machine",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_session" },
  },
  "machine.providers.codex.cli_version": {
    merge: "override",
    maxLayer: "machine",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_session" },
  },
  "machine.providers.agy.cli_version": {
    merge: "override",
    maxLayer: "machine",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_session" },
  },
  "machine.providers.claude.self_test": {
    merge: "override",
    maxLayer: "machine",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_session" },
  },
  "machine.providers.codex.self_test": {
    merge: "override",
    maxLayer: "machine",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_session" },
  },
  "machine.providers.agy.self_test": {
    merge: "override",
    maxLayer: "machine",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_session" },
  },
  "machine.providers.claude": {
    merge: "override",
    maxLayer: "machine",
    defaultSource: "host",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_session" },
  },
  "machine.providers.codex": {
    merge: "override",
    maxLayer: "machine",
    defaultSource: "host",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_session" },
  },
  "machine.providers.agy": {
    merge: "override",
    maxLayer: "machine",
    defaultSource: "host",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_session" },
  },
  "machine.capabilities": {
    merge: "override",
    maxLayer: "machine",
    defaultSource: "host",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_dispatch" },
  },
  "user.model_profiles.{id}": {
    merge: "override",
    maxLayer: "user",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_session" },
  },
  "project.bindings.{role}": {
    merge: "override",
    maxLayer: "session",
    defaultSource: "pack",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_session" },
  },
  "project.bindings.removal_mode": {
    merge: "override",
    maxLayer: "project",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "immediate" },
  },
  "failover.wait_under": {
    merge: "override",
    maxLayer: "project",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_turn" },
  },
  "failover.on_exhausted": {
    merge: "override",
    maxLayer: "project",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_turn" },
  },
  "project.placement": {
    merge: "override",
    maxLayer: "project",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_dispatch" },
  },
  "policy.preset": {
    merge: "restrict",
    maxLayer: "project",
    widenGate: "t3",
    machineSettable: false,
    apply: { tighten: ["next_tool_call", "next_egress"], loosen: ["next_session"] },
  },
  "policy.hard_deny": {
    merge: "union_deny",
    maxLayer: "session",
    defaultSource: "pack",
    widenGate: "t3",
    machineSettable: false,
    apply: { tighten: ["immediate"], loosen: ["new_items"] },
  },
  "policy.protected_paths": {
    merge: "union_deny",
    maxLayer: "project",
    widenGate: "t3",
    machineSettable: false,
    apply: { tighten: ["next_tool_call"] },
  },
  "policy.approval.action_ttl": {
    merge: "min",
    maxLayer: "project",
    widenGate: "t3",
    machineSettable: false,
    apply: { tighten: ["next_tool_call"], loosen: ["next_session"] },
  },
  "policy.cache_max_age": {
    merge: "min",
    maxLayer: "user",
    widenGate: "t3",
    machineSettable: false,
    apply: { tighten: ["immediate"], loosen: ["next_session"] },
  },
  "policy.approval.t2_quorum_allowed": {
    merge: "restrict",
    maxLayer: "project",
    widenGate: "t3_citation",
    machineSettable: false,
    apply: { tighten: ["next_tool_call"], loosen: ["next_session"] },
  },
  "approvals.approver": {
    merge: "restrict",
    maxLayer: "project",
    widenGate: "t3",
    machineSettable: false,
    apply: { tighten: ["next_tool_call"], loosen: ["next_session"] },
  },
  "approvals.structured_facts_model": {
    merge: "restrict",
    maxLayer: "user",
    widenGate: "t3_citation",
    machineSettable: false,
    apply: { tighten: ["next_tool_call"], loosen: ["next_session"] },
  },
  "project.ship_gate.policy": {
    merge: "restrict",
    maxLayer: "project",
    widenGate: "t3_citation",
    machineSettable: false,
    apply: { tighten: ["next_tool_call"], loosen: ["next_session"] },
  },
  "project.boundary": {
    merge: "restrict",
    maxLayer: "project",
    defaultSource: "project",
    widenGate: "t3",
    machineSettable: false,
    apply: { tighten: ["next_tool_call", "next_egress"], loosen: ["next_session"] },
  },
  "project.trust.sources": {
    merge: "restrict",
    maxLayer: "project",
    defaultSource: "pack",
    widenGate: "t3",
    machineSettable: false,
    apply: { tighten: ["next_tool_call"], loosen: ["next_session"] },
  },
  "taint.pinned_dependencies": {
    merge: "restrict",
    maxLayer: "project",
    widenGate: "t3",
    machineSettable: false,
    apply: { tighten: ["next_tool_call"], loosen: ["next_session"] },
  },
  "ci.tainted_mode": {
    merge: "restrict",
    maxLayer: "project",
    widenGate: "t3",
    machineSettable: false,
    apply: { tighten: ["next_tool_call"], loosen: ["next_session"] },
  },
  "project.ci.runners": {
    merge: "restrict",
    maxLayer: "project",
    widenGate: "t3",
    machineSettable: false,
    apply: { tighten: ["next_dispatch"], loosen: ["next_dispatch"] },
  },
  "research.sensitive_web": {
    merge: "restrict",
    maxLayer: "project",
    widenGate: "t3",
    machineSettable: false,
    apply: { tighten: ["next_tool_call", "next_egress"], loosen: ["next_session"] },
  },
  "research.release.max_bytes": {
    merge: "min",
    maxLayer: "project",
    widenGate: "t3",
    machineSettable: false,
    apply: { tighten: ["next_tool_call"], loosen: ["next_session"] },
  },
  "research.trusted_origins": {
    merge: "restrict",
    maxLayer: "project",
    widenGate: "t3",
    machineSettable: false,
    apply: { tighten: ["next_tool_call", "next_egress"], loosen: ["next_session"] },
  },
  "policy.research.mode": {
    merge: "restrict",
    maxLayer: "project",
    widenGate: "t3",
    machineSettable: false,
    apply: { tighten: ["next_tool_call"], loosen: ["next_session"] },
  },
  "secrets.on_detect": {
    merge: "restrict",
    maxLayer: "project",
    widenGate: "t3_citation",
    machineSettable: false,
    apply: { tighten: ["immediate"], loosen: ["next_session"] },
  },
  "project.knowledge.shared_scopes": {
    merge: "restrict",
    maxLayer: "project",
    widenGate: "t3",
    machineSettable: false,
    apply: { tighten: ["next_tool_call"], loosen: ["next_session"] },
  },
  "temporal.namespace_mode": {
    merge: "override",
    maxLayer: "machine",
    widenGate: "t3",
    machineSettable: true,
    apply: { at: "new_items" },
  },
  "evidence.commit_timeout": {
    merge: "override",
    maxLayer: "machine",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "immediate" },
  },
  "evidence.journal.max_bytes": {
    merge: "min",
    maxLayer: "machine",
    widenGate: "none",
    machineSettable: true,
    apply: { tighten: ["immediate"], loosen: ["immediate"] },
  },
  "evidence.journal.ingest_interval": {
    merge: "override",
    maxLayer: "machine",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "immediate" },
  },
  "reconcile.interval": {
    merge: "min",
    maxLayer: "machine",
    widenGate: "none",
    machineSettable: true,
    apply: { tighten: ["next_dispatch"], loosen: ["next_dispatch"] },
  },
  "recovery.boot_deadline": {
    merge: "min",
    maxLayer: "machine",
    widenGate: "none",
    machineSettable: true,
    apply: { tighten: ["next_dispatch"], loosen: ["next_dispatch"] },
  },
  "outbox.relay_interval": {
    merge: "override",
    maxLayer: "machine",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "immediate" },
  },
  "outbox.stale_after": {
    merge: "min",
    maxLayer: "machine",
    widenGate: "none",
    machineSettable: true,
    apply: { tighten: ["immediate"], loosen: ["immediate"] },
  },
  "outbox.retention": {
    merge: "override",
    maxLayer: "machine",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_dispatch" },
  },
  "retention.transcripts": {
    merge: "override",
    maxLayer: "project",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_dispatch" },
  },
  "retention.summaries": {
    merge: "override",
    maxLayer: "project",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_dispatch" },
  },
  "observability.capture_content": {
    merge: "restrict",
    maxLayer: "machine",
    widenGate: "t3_citation",
    machineSettable: true,
    apply: { tighten: ["immediate"], loosen: ["immediate"] },
  },
  "observability.trace_retention": {
    merge: "min",
    maxLayer: "machine",
    widenGate: "none",
    machineSettable: true,
    apply: { tighten: ["next_dispatch"], loosen: ["next_dispatch"] },
  },
  "usage.quota.stale_after": {
    merge: "min",
    maxLayer: "machine",
    widenGate: "none",
    machineSettable: true,
    apply: { tighten: ["immediate"], loosen: ["immediate"] },
  },
  "ledger.chain": {
    merge: "override",
    maxLayer: "machine",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_dispatch" },
  },
  "artifacts.root": {
    merge: "override",
    maxLayer: "machine",
    defaultSource: "host",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_dispatch" },
  },
  "project.configuration": {
    merge: "override",
    maxLayer: "project",
    minLayer: "project",
    widenGate: "t3",
    machineSettable: true,
    apply: { at: "next_session" },
  },
  "decide.local.endpoint": {
    merge: "override",
    maxLayer: "machine",
    defaultSource: "host",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_dispatch" },
  },
  "decide.local.model": {
    merge: "override",
    maxLayer: "machine",
    defaultSource: "host",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_dispatch" },
  },
  "decide.chains.{kind}": {
    merge: "override",
    maxLayer: "project",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_dispatch" },
  },
  "decide.thresholds.{kind}": {
    merge: "restrict",
    maxLayer: "project",
    defaultSource: "pack",
    widenGate: "t3",
    machineSettable: true,
    apply: { tighten: ["next_dispatch"], loosen: ["next_session"] },
  },
  "decide.ship_gate.quorum_voters": {
    merge: "restrict",
    maxLayer: "project",
    widenGate: "t3_citation",
    machineSettable: true,
    apply: { tighten: ["next_dispatch"], loosen: ["next_session"] },
  },
  "auth.allow_token_in_sandbox.claude": {
    merge: "override",
    maxLayer: "user",
    minLayer: "user",
    widenGate: "t3_citation",
    machineSettable: true,
    apply: { at: "next_session" },
  },
  "auth.allow_token_in_sandbox.codex": {
    merge: "override",
    maxLayer: "user",
    minLayer: "user",
    widenGate: "t3_citation",
    machineSettable: true,
    apply: { at: "next_session" },
  },
  "auth.allow_token_in_sandbox.agy": {
    merge: "override",
    maxLayer: "user",
    minLayer: "user",
    widenGate: "t3_citation",
    machineSettable: true,
    apply: { at: "next_session" },
  },
  "decide.hosted.enabled": {
    merge: "override",
    maxLayer: "user",
    minLayer: "user",
    widenGate: "t3_citation",
    machineSettable: true,
    apply: { at: "next_dispatch" },
  },
  "policy.widen.{ruleId}": {
    merge: "override",
    maxLayer: "project",
    minLayer: "project",
    widenGate: "t3_citation",
    machineSettable: false,
    apply: { at: "next_session" },
  },
} as const satisfies { readonly [K in SettingsKey]: SettingsKeyMeta };

/** Template keys over open parameters, represented as maps in SettingsValues. */
export type TemplateSettingsKey =
  | "project.work_types.{id}.pack_version"
  | "pack.work_type.{id}.migrate_in_flight"
  | "promotion.strategy.{kind}"
  | "work_type.{id}.loop_caps.{edge}"
  | "user.model_profiles.{id}"
  | "project.bindings.{role}"
  | "decide.chains.{kind}"
  | "decide.thresholds.{kind}"
  | "policy.widen.{ruleId}";

/** The value type of one member entry in a template map key. */
export type SettingsMemberValue<K extends TemplateSettingsKey> = SettingsValues[K][keyof SettingsValues[K]];

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

/** Fixed keys (closed parameters expanded) whose layer-1 default is shipped by the catalogue. */
export type FixedDefaultSettingsKey =
  | "project.skills.follow"
  | "runtime.resolve_at"
  | "machine.release.channel"
  | "project.release.allow_canary"
  | "user.release.canary_scope"
  | "user.release.promote_after"
  | "user.release.rollback_on"
  | "user.release.auto_rollback"
  | "user.release.max_live_builds"
  | "user.evals.schedule"
  | "providers.cli_update_cadence"
  | "contracts.supported_majors"
  | "machine.parallelism.max_sessions"
  | "machine.parallelism.provider.claude"
  | "machine.parallelism.provider.codex"
  | "machine.parallelism.provider.agy"
  | "machine.concurrency.communicator_reserve"
  | "user.parallelism.global_max"
  | "project.parallelism.max_sessions"
  | "project.parallelism.per_item"
  | "leases.max_wait_hold"
  | "items.max_lineage_depth"
  | "limits.max_transitions"
  | "poc.box_action"
  | "poc.time_box"
  | "bug.needs_info.auto_close_after"
  | "intake.self_improvement.enabled"
  | "project.intake.untrusted_comments"
  | "project.missing_credential.route"
  | "project.release.on_partial"
  | "project.incident.auto_rollback"
  | "run.turns_per_history"
  | "run.idle_sandbox_ttl"
  | "run.max_recoveries"
  | "run.on_backbone_unavailable"
  | "item.history_soft_limit"
  | "pack.runs.resume_policy"
  | "channel.delivery"
  | "redirect_on_dead_addressee"
  | "channel.ask_deadline"
  | "channel.spawn_on_ask"
  | "project.channel.steer_from_roles"
  | "project.steer.verify"
  | "project.steer.on_violation"
  | "user.attach.default_mode"
  | "project.attach.interactive_allowed"
  | "machine.attach.transport"
  | "user.communication.steer_confirm"
  | "communicator.live_checkin"
  | "spend.warn_thresholds"
  | "spend.hard_cap"
  | "check_in.triggers"
  | "human_step.remind_schedule"
  | "machine.providers.claude.cli_version"
  | "machine.providers.codex.cli_version"
  | "machine.providers.agy.cli_version"
  | "machine.providers.claude.self_test"
  | "machine.providers.codex.self_test"
  | "machine.providers.agy.self_test"
  | "project.bindings.removal_mode"
  | "failover.wait_under"
  | "failover.on_exhausted"
  | "project.placement"
  | "policy.preset"
  | "policy.protected_paths"
  | "policy.approval.action_ttl"
  | "policy.cache_max_age"
  | "policy.approval.t2_quorum_allowed"
  | "approvals.approver"
  | "approvals.structured_facts_model"
  | "project.ship_gate.policy"
  | "taint.pinned_dependencies"
  | "ci.tainted_mode"
  | "project.ci.runners"
  | "research.sensitive_web"
  | "research.release.max_bytes"
  | "research.trusted_origins"
  | "policy.research.mode"
  | "secrets.on_detect"
  | "project.knowledge.shared_scopes"
  | "temporal.namespace_mode"
  | "evidence.commit_timeout"
  | "evidence.journal.max_bytes"
  | "evidence.journal.ingest_interval"
  | "reconcile.interval"
  | "recovery.boot_deadline"
  | "outbox.relay_interval"
  | "outbox.stale_after"
  | "outbox.retention"
  | "retention.transcripts"
  | "retention.summaries"
  | "observability.capture_content"
  | "observability.trace_retention"
  | "usage.quota.stale_after"
  | "ledger.chain"
  | "project.configuration"
  | "decide.ship_gate.quorum_voters"
  | "auth.allow_token_in_sandbox.claude"
  | "auth.allow_token_in_sandbox.codex"
  | "auth.allow_token_in_sandbox.agy"
  | "decide.hosted.enabled";

/** The catalogue's shipped layer-1 defaults for fixed keys. */
export const settingsDefaults: { readonly [K in FixedDefaultSettingsKey]: SettingsValues[K] } = deepFreeze({
  "project.skills.follow": "promoted",
  "runtime.resolve_at": "stage",
  "machine.release.channel": "stable",
  "project.release.allow_canary": false,
  "user.release.canary_scope": { work_types: ["poc", "exploration"], share: 0.25, soak_runs: 5, reversible_only: true },
  "user.release.promote_after": { exposed_items: 5, max_failures: 0, required_capabilities_exercised: true },
  "user.release.rollback_on": { same_signature_occurrences: 2 },
  "user.release.auto_rollback": false,
  "user.release.max_live_builds": 2,
  "user.evals.schedule": { nightly: true, on_candidate_change: true },
  "providers.cli_update_cadence": "7d",
  "contracts.supported_majors": 2,
  "machine.parallelism.max_sessions": 12,
  "machine.parallelism.provider.claude": 6,
  "machine.parallelism.provider.codex": 4,
  "machine.parallelism.provider.agy": 4,
  "machine.concurrency.communicator_reserve": 1,
  "user.parallelism.global_max": 24,
  "project.parallelism.max_sessions": 8,
  "project.parallelism.per_item": 4,
  "leases.max_wait_hold": "4h",
  "items.max_lineage_depth": 3,
  "limits.max_transitions": 30,
  "poc.box_action": "checkin",
  "poc.time_box": "24h",
  "bug.needs_info.auto_close_after": "off",
  "intake.self_improvement.enabled": false,
  "project.intake.untrusted_comments": "quote_as_data",
  "project.missing_credential.route": "human_step",
  "project.release.on_partial": "complete_forward",
  "project.incident.auto_rollback": false,
  "run.turns_per_history": 50,
  "run.idle_sandbox_ttl": "15m",
  "run.max_recoveries": 3,
  "run.on_backbone_unavailable": "continue_turn",
  "item.history_soft_limit": 10000,
  "pack.runs.resume_policy": "resume_same_session",
  "channel.delivery": "turn_boundary",
  redirect_on_dead_addressee: "role",
  "channel.ask_deadline": "30m",
  "channel.spawn_on_ask": ["researcher"],
  "project.channel.steer_from_roles": ["owner", "validator"],
  "project.steer.verify": "off",
  "project.steer.on_violation": "pause_and_ask",
  "user.attach.default_mode": "read_only",
  "project.attach.interactive_allowed": true,
  "machine.attach.transport": "local",
  "user.communication.steer_confirm": "if_ambiguous",
  "communicator.live_checkin": "on",
  "spend.warn_thresholds": [0.5, 1, 2],
  "spend.hard_cap": { variant: "off" },
  "check_in.triggers": { every_turns: 15, every_minutes: 45, same_failure_repeats: 3, spend_fraction: 1 },
  "human_step.remind_schedule": ["1h", "4h", "24h"],
  "machine.providers.claude.cli_version": "managed",
  "machine.providers.codex.cli_version": "managed",
  "machine.providers.agy.cli_version": "managed",
  "machine.providers.claude.self_test": "on_start",
  "machine.providers.codex.self_test": "on_start",
  "machine.providers.agy.self_test": "on_start",
  "project.bindings.removal_mode": "drain",
  "failover.wait_under": "20m",
  "failover.on_exhausted": "wait",
  "project.placement": {},
  "policy.preset": "supervised",
  "policy.protected_paths": [".github/**", "**/CHARTER.md", "**/policy/**", "**/evals/**"],
  "policy.approval.action_ttl": { t2: "30m", t3: "15m" },
  "policy.cache_max_age": "30s",
  "policy.approval.t2_quorum_allowed": false,
  "approvals.approver": "owner",
  "approvals.structured_facts_model": "off",
  "project.ship_gate.policy": "always_ask",
  "taint.pinned_dependencies": "untrusted",
  "ci.tainted_mode": "after_approval",
  "project.ci.runners": [],
  "research.sensitive_web": "release",
  "research.release.max_bytes": 2000,
  "research.trusted_origins": [],
  "policy.research.mode": "code_first",
  "secrets.on_detect": "quarantine",
  "project.knowledge.shared_scopes": [],
  "temporal.namespace_mode": "per_project",
  "evidence.commit_timeout": "5s",
  "evidence.journal.max_bytes": 268435456,
  "evidence.journal.ingest_interval": "30s",
  "reconcile.interval": "5m",
  "recovery.boot_deadline": "5m",
  "outbox.relay_interval": "1s",
  "outbox.stale_after": "60s",
  "outbox.retention": "7d",
  "retention.transcripts": "12mo",
  "retention.summaries": "forever",
  "observability.capture_content": false,
  "observability.trace_retention": "7d",
  "usage.quota.stale_after": "2m",
  "ledger.chain": "off",
  "project.configuration": "empty",
  "decide.ship_gate.quorum_voters": 2,
  "auth.allow_token_in_sandbox.claude": false,
  "auth.allow_token_in_sandbox.codex": false,
  "auth.allow_token_in_sandbox.agy": false,
  "decide.hosted.enabled": false,
});

/** Template map keys that declare a per-member default value. */
export type MemberDefaultSettingsKey =
  | "project.work_types.{id}.pack_version"
  | "pack.work_type.{id}.migrate_in_flight"
  | "promotion.strategy.{kind}"
  | "decide.chains.{kind}";

/** The catalogue's shipped per-member defaults for template map keys that declare one. */
export const settingsMemberDefaults: { readonly [K in MemberDefaultSettingsKey]: SettingsMemberValue<K> } = deepFreeze({
  "project.work_types.{id}.pack_version": "latest-promoted",
  "pack.work_type.{id}.migrate_in_flight": "never",
  "promotion.strategy.{kind}": "all_at_once",
  "decide.chains.{kind}": ["local"],
});

/** Keys whose layer-1 default comes from an external input (host, user, pack or project). */
export type SourcedSettingsKey =
  | "project.skills.source"
  | "work_type.{id}.loop_caps.{edge}"
  | "session.skills"
  | "session.tools"
  | "machine.providers.claude"
  | "machine.providers.codex"
  | "machine.providers.agy"
  | "machine.capabilities"
  | "project.bindings.{role}"
  | "policy.hard_deny"
  | "project.boundary"
  | "project.trust.sources"
  | "artifacts.root"
  | "decide.local.endpoint"
  | "decide.local.model"
  | "decide.thresholds.{kind}";

/** The external input that supplies each sourced key's layer-1 default. */
export const settingsDefaultSources = {
  "project.skills.source": "pack",
  "work_type.{id}.loop_caps.{edge}": "pack",
  "session.skills": "pack",
  "session.tools": "pack",
  "machine.providers.claude": "host",
  "machine.providers.codex": "host",
  "machine.providers.agy": "host",
  "machine.capabilities": "host",
  "project.bindings.{role}": "pack",
  "policy.hard_deny": "pack",
  "project.boundary": "project",
  "project.trust.sources": "pack",
  "artifacts.root": "host",
  "decide.local.endpoint": "host",
  "decide.local.model": "host",
  "decide.thresholds.{kind}": "pack",
} as const satisfies { readonly [K in SourcedSettingsKey]: SettingsDefaultSource };

/** Top-level keys whose own resolved value is a set (`x-factory-set`). */
export type SetSettingsKey =
  | "channel.spawn_on_ask"
  | "project.channel.steer_from_roles"
  | "session.skills"
  | "session.tools"
  | "machine.capabilities"
  | "policy.hard_deny"
  | "policy.protected_paths"
  | "project.boundary"
  | "project.trust.sources"
  | "project.ci.runners"
  | "research.trusted_origins"
  | "project.knowledge.shared_scopes";

/** One step below a SettingsKey along a path to a set-valued array (`x-factory-set`). */
export type SettingsPathStep =
  string | { readonly map: "*" } | { readonly items: "*" } | { readonly when: string; readonly equals: string };

/** Path from SettingsValues to a set-valued array (`x-factory-set`), anchored at its SettingsKey. */
export type SettingsSetPath = readonly [SettingsKey, ...SettingsPathStep[]];

/** Every set-valued path in SettingsValues, in catalogue order. */
export const settingsSetPaths = [
  ["channel.spawn_on_ask"],
  ["project.channel.steer_from_roles"],
  ["session.skills"],
  ["session.tools"],
  ["machine.capabilities"],
  ["project.placement", "require"],
  ["policy.hard_deny"],
  ["policy.protected_paths"],
  ["project.boundary"],
  ["project.trust.sources"],
  ["project.ci.runners"],
  ["research.trusted_origins"],
  ["project.knowledge.shared_scopes"],
  ["policy.widen.{ruleId}", { map: "*" }, { when: "targetKey", equals: "project.boundary" }, "fromBaseline"],
  ["policy.widen.{ruleId}", { map: "*" }, { when: "targetKey", equals: "project.boundary" }, "toValue"],
  ["policy.widen.{ruleId}", { map: "*" }, { when: "targetKey", equals: "project.trust.sources" }, "fromBaseline"],
  ["policy.widen.{ruleId}", { map: "*" }, { when: "targetKey", equals: "project.trust.sources" }, "toValue"],
  ["policy.widen.{ruleId}", { map: "*" }, { when: "targetKey", equals: "project.ci.runners" }, "fromBaseline"],
  ["policy.widen.{ruleId}", { map: "*" }, { when: "targetKey", equals: "project.ci.runners" }, "toValue"],
  ["policy.widen.{ruleId}", { map: "*" }, { when: "targetKey", equals: "research.trusted_origins" }, "fromBaseline"],
  ["policy.widen.{ruleId}", { map: "*" }, { when: "targetKey", equals: "research.trusted_origins" }, "toValue"],
  [
    "policy.widen.{ruleId}",
    { map: "*" },
    { when: "targetKey", equals: "project.knowledge.shared_scopes" },
    "fromBaseline",
  ],
  ["policy.widen.{ruleId}", { map: "*" }, { when: "targetKey", equals: "project.knowledge.shared_scopes" }, "toValue"],
] as const satisfies readonly SettingsSetPath[];

/** Cross-key constraints: the value of `key` is never shorter than the value of `atLeast`. */
export const settingsConstraints = [] as const satisfies readonly {
  readonly key: SettingsKey;
  readonly atLeast: SettingsKey;
}[];
