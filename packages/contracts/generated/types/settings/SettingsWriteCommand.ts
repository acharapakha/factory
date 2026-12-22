import type { CommandId } from "../common/CommandId.ts";
import type { Id } from "../common/Id.ts";
import type { SettingsPatchForMachine } from "./SettingsPatchForMachine.ts";
import type { SettingsPatchForProject } from "./SettingsPatchForProject.ts";
import type { SettingsPatchForRole } from "./SettingsPatchForRole.ts";
import type { SettingsPatchForSession } from "./SettingsPatchForSession.ts";
import type { SettingsPatchForStage } from "./SettingsPatchForStage.ts";
import type { SettingsPatchForUser } from "./SettingsPatchForUser.ts";
import type { SettingsPatchForWorkType } from "./SettingsPatchForWorkType.ts";

/**
 * A write of one settings layer (settings.write.v1); the patch type follows the layer. Human and client identities only. stepUpProof is required when the patch touches a key with widen gate t3 or t3_citation, privilegedGrantRef when it touches a t3_citation key.
 */
export type SettingsWriteCommand =
  | {
      commandId: CommandId;
      layer: "machine";
      scopeId: Id;
      expectedRevision: number;
      patch: Omit<
        SettingsPatchForMachine,
        | "project.skills.source"
        | "pack.work_type.{id}.migrate_in_flight"
        | "user.release.canary_scope"
        | "user.release.promote_after"
        | "user.release.auto_rollback"
        | "intake.self_improvement.enabled"
        | "project.intake.untrusted_comments"
        | "project.release.on_partial"
        | "project.incident.auto_rollback"
        | "channel.spawn_on_ask"
        | "project.channel.steer_from_roles"
        | "user.attach.default_mode"
        | "project.attach.interactive_allowed"
        | "temporal.namespace_mode"
        | "observability.capture_content"
        | "decide.thresholds.{kind}"
        | "decide.ship_gate.quorum_voters"
        | "auth.allow_token_in_sandbox.claude"
        | "auth.allow_token_in_sandbox.codex"
        | "auth.allow_token_in_sandbox.agy"
        | "decide.hosted.enabled"
      >;
      privilegedGrantRef?: Id;
      stepUpProof?: Id;
    }
  | {
      commandId: CommandId;
      layer: "machine";
      scopeId: Id;
      expectedRevision: number;
      patch: Omit<
        SettingsPatchForMachine,
        | "observability.capture_content"
        | "decide.ship_gate.quorum_voters"
        | "auth.allow_token_in_sandbox.claude"
        | "auth.allow_token_in_sandbox.codex"
        | "auth.allow_token_in_sandbox.agy"
        | "decide.hosted.enabled"
      >;
      privilegedGrantRef?: Id;
      stepUpProof: Id;
    }
  | {
      commandId: CommandId;
      layer: "machine";
      scopeId: Id;
      expectedRevision: number;
      patch: SettingsPatchForMachine;
      privilegedGrantRef: Id;
      stepUpProof: Id;
    }
  | {
      commandId: CommandId;
      layer: "user";
      scopeId: "_instance";
      expectedRevision: number;
      patch: Omit<
        SettingsPatchForUser,
        | "project.skills.source"
        | "pack.work_type.{id}.migrate_in_flight"
        | "user.release.canary_scope"
        | "user.release.promote_after"
        | "user.release.auto_rollback"
        | "intake.self_improvement.enabled"
        | "project.intake.untrusted_comments"
        | "project.release.on_partial"
        | "project.incident.auto_rollback"
        | "channel.spawn_on_ask"
        | "project.channel.steer_from_roles"
        | "user.attach.default_mode"
        | "project.attach.interactive_allowed"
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
        | "decide.thresholds.{kind}"
        | "decide.ship_gate.quorum_voters"
        | "auth.allow_token_in_sandbox.claude"
        | "auth.allow_token_in_sandbox.codex"
        | "auth.allow_token_in_sandbox.agy"
        | "decide.hosted.enabled"
      >;
      privilegedGrantRef?: Id;
      stepUpProof?: Id;
    }
  | {
      commandId: CommandId;
      layer: "user";
      scopeId: "_instance";
      expectedRevision: number;
      patch: Omit<
        SettingsPatchForUser,
        | "policy.approval.t2_quorum_allowed"
        | "approvals.structured_facts_model"
        | "project.ship_gate.policy"
        | "secrets.on_detect"
        | "decide.ship_gate.quorum_voters"
        | "auth.allow_token_in_sandbox.claude"
        | "auth.allow_token_in_sandbox.codex"
        | "auth.allow_token_in_sandbox.agy"
        | "decide.hosted.enabled"
      >;
      privilegedGrantRef?: Id;
      stepUpProof: Id;
    }
  | {
      commandId: CommandId;
      layer: "user";
      scopeId: "_instance";
      expectedRevision: number;
      patch: SettingsPatchForUser;
      privilegedGrantRef: Id;
      stepUpProof: Id;
    }
  | {
      commandId: CommandId;
      layer: "project";
      scopeId: Id;
      expectedRevision: number;
      patch: Omit<
        SettingsPatchForProject,
        | "project.skills.source"
        | "pack.work_type.{id}.migrate_in_flight"
        | "user.release.canary_scope"
        | "project.intake.untrusted_comments"
        | "project.release.on_partial"
        | "project.incident.auto_rollback"
        | "channel.spawn_on_ask"
        | "project.channel.steer_from_roles"
        | "project.attach.interactive_allowed"
        | "session.tools"
        | "policy.preset"
        | "policy.hard_deny"
        | "policy.protected_paths"
        | "policy.approval.action_ttl"
        | "policy.approval.t2_quorum_allowed"
        | "approvals.approver"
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
        | "decide.thresholds.{kind}"
        | "decide.ship_gate.quorum_voters"
        | "policy.widen.{ruleId}"
      >;
      privilegedGrantRef?: Id;
      stepUpProof?: Id;
    }
  | {
      commandId: CommandId;
      layer: "project";
      scopeId: Id;
      expectedRevision: number;
      patch: Omit<
        SettingsPatchForProject,
        | "policy.approval.t2_quorum_allowed"
        | "project.ship_gate.policy"
        | "secrets.on_detect"
        | "decide.ship_gate.quorum_voters"
        | "policy.widen.{ruleId}"
      >;
      privilegedGrantRef?: Id;
      stepUpProof: Id;
    }
  | {
      commandId: CommandId;
      layer: "project";
      scopeId: Id;
      expectedRevision: number;
      patch: SettingsPatchForProject;
      privilegedGrantRef: Id;
      stepUpProof: Id;
    }
  | {
      commandId: CommandId;
      layer: "work_type";
      scopeId: Id;
      expectedRevision: number;
      patch: Omit<SettingsPatchForWorkType, "session.tools" | "policy.hard_deny">;
      privilegedGrantRef?: Id;
      stepUpProof?: Id;
    }
  | {
      commandId: CommandId;
      layer: "work_type";
      scopeId: Id;
      expectedRevision: number;
      patch: SettingsPatchForWorkType;
      privilegedGrantRef?: Id;
      stepUpProof: Id;
    }
  | {
      commandId: CommandId;
      layer: "role";
      scopeId: Id;
      expectedRevision: number;
      patch: Omit<SettingsPatchForRole, "session.tools" | "policy.hard_deny">;
      privilegedGrantRef?: Id;
      stepUpProof?: Id;
    }
  | {
      commandId: CommandId;
      layer: "role";
      scopeId: Id;
      expectedRevision: number;
      patch: SettingsPatchForRole;
      privilegedGrantRef?: Id;
      stepUpProof: Id;
    }
  | {
      commandId: CommandId;
      layer: "stage";
      scopeId: Id;
      expectedRevision: number;
      patch: Omit<SettingsPatchForStage, "session.tools" | "policy.hard_deny">;
      privilegedGrantRef?: Id;
      stepUpProof?: Id;
    }
  | {
      commandId: CommandId;
      layer: "stage";
      scopeId: Id;
      expectedRevision: number;
      patch: SettingsPatchForStage;
      privilegedGrantRef?: Id;
      stepUpProof: Id;
    }
  | {
      commandId: CommandId;
      layer: "session";
      scopeId: Id;
      expectedRevision: number;
      patch: Omit<SettingsPatchForSession, "policy.hard_deny">;
      privilegedGrantRef?: Id;
      stepUpProof?: Id;
    }
  | {
      commandId: CommandId;
      layer: "session";
      scopeId: Id;
      expectedRevision: number;
      patch: SettingsPatchForSession;
      privilegedGrantRef?: Id;
      stepUpProof: Id;
    };
