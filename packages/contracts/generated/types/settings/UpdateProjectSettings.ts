import type { Id } from "../common/Id.ts";
import type { SettingsPatchForProject } from "./SettingsPatchForProject.ts";

type Forbid<T, K extends PropertyKey> = Omit<T, K> & { readonly [P in K]?: never };

/**
 * A revision-checked project settings update. Proof and grant requirements follow the touched keys.
 */
export type UpdateProjectSettings =
  | {
      expectedRevision: number;
      patch: Forbid<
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
        | "project.configuration"
        | "decide.thresholds.{kind}"
        | "decide.ship_gate.quorum_voters"
        | "policy.widen.{ruleId}"
      >;
      privilegedGrantRef?: Id;
      stepUpProof?: Id;
    }
  | {
      expectedRevision: number;
      patch: Forbid<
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
  | { expectedRevision: number; patch: SettingsPatchForProject; privilegedGrantRef: Id; stepUpProof: Id };
