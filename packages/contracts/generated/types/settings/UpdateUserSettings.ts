import type { Id } from "../common/Id.ts";
import type { SettingsPatchForUser } from "./SettingsPatchForUser.ts";

type Forbid<T, K extends PropertyKey> = Omit<T, K> & { readonly [P in K]?: never };

/**
 * A revision-checked user settings update. Proof and grant requirements follow the touched keys.
 */
export type UpdateUserSettings =
  | {
      expectedRevision: number;
      patch: Forbid<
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
      expectedRevision: number;
      patch: Forbid<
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
  | { expectedRevision: number; patch: SettingsPatchForUser; privilegedGrantRef: Id; stepUpProof: Id };
