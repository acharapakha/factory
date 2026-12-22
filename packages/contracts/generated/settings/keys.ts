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

/** How one key merges across layers, how high it may be set, its step-up gate and when a change applies. */
export interface SettingsKeyMeta {
  readonly merge: "override" | "min" | "restrict" | "union_deny" | "set_union_minus_deny";
  readonly maxLayer: WritableSettingsLayer;
  /** The lowest layer that may set the key, when not every layer up to maxLayer may. */
  readonly minLayer?: WritableSettingsLayer;
  readonly widenGate: "none" | "t3" | "t3_citation";
  readonly machineSettable: boolean;
  /** Ordered keys apply a tightening and a loosening at their own points; union_deny only tightens. */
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
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_session" },
  },
  "session.tools": {
    merge: "set_union_minus_deny",
    maxLayer: "stage",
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
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_session" },
  },
  "machine.providers.codex": {
    merge: "override",
    maxLayer: "machine",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_session" },
  },
  "machine.providers.agy": {
    merge: "override",
    maxLayer: "machine",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_session" },
  },
  "machine.capabilities": {
    merge: "override",
    maxLayer: "machine",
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
    widenGate: "t3",
    machineSettable: false,
    apply: { tighten: ["immediate"] },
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
    widenGate: "t3",
    machineSettable: false,
    apply: { tighten: ["next_tool_call", "next_egress"], loosen: ["next_session"] },
  },
  "project.trust.sources": {
    merge: "restrict",
    maxLayer: "project",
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
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_dispatch" },
  },
  "decide.local.endpoint": {
    merge: "override",
    maxLayer: "machine",
    widenGate: "none",
    machineSettable: true,
    apply: { at: "next_dispatch" },
  },
  "decide.local.model": {
    merge: "override",
    maxLayer: "machine",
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
    widenGate: "t3_citation",
    machineSettable: true,
    apply: { at: "next_session" },
  },
  "auth.allow_token_in_sandbox.codex": {
    merge: "override",
    maxLayer: "user",
    widenGate: "t3_citation",
    machineSettable: true,
    apply: { at: "next_session" },
  },
  "auth.allow_token_in_sandbox.agy": {
    merge: "override",
    maxLayer: "user",
    widenGate: "t3_citation",
    machineSettable: true,
    apply: { at: "next_session" },
  },
  "decide.hosted.enabled": {
    merge: "override",
    maxLayer: "user",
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

/** Cross-key constraints: the value of `key` is never shorter than the value of `atLeast`. */
export const settingsConstraints = [] as const satisfies readonly {
  readonly key: SettingsKey;
  readonly atLeast: SettingsKey;
}[];
