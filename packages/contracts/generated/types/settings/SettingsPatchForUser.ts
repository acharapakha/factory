import type { SettingsValues } from "./SettingsValues.ts";

/**
 * A change to the user layer: only keys whose max_layer is user or above (and min_layer, if set, at or below); null unsets a key.
 */
export interface SettingsPatchForUser {
  "project.skills.follow"?: SettingsValues["project.skills.follow"] | null;
  "project.skills.source"?: SettingsValues["project.skills.source"] | null;
  "runtime.resolve_at"?: SettingsValues["runtime.resolve_at"] | null;
  "project.work_types.{id}.pack_version"?: {
    [key: string]: SettingsValues["project.work_types.{id}.pack_version"][string] | null;
  };
  "pack.work_type.{id}.migrate_in_flight"?: {
    [key: string]: SettingsValues["pack.work_type.{id}.migrate_in_flight"][string] | null;
  };
  "promotion.strategy.{kind}"?: { [key: string]: SettingsValues["promotion.strategy.{kind}"][string] | null };
  "project.release.allow_canary"?: SettingsValues["project.release.allow_canary"] | null;
  "user.release.canary_scope"?: SettingsValues["user.release.canary_scope"] | null;
  "user.release.promote_after"?: SettingsValues["user.release.promote_after"] | null;
  "user.release.rollback_on"?: SettingsValues["user.release.rollback_on"] | null;
  "user.release.auto_rollback"?: SettingsValues["user.release.auto_rollback"] | null;
  "user.release.max_live_builds"?: SettingsValues["user.release.max_live_builds"] | null;
  "user.evals.schedule"?: SettingsValues["user.evals.schedule"] | null;
  "user.parallelism.global_max"?: SettingsValues["user.parallelism.global_max"] | null;
  "project.parallelism.max_sessions"?: SettingsValues["project.parallelism.max_sessions"] | null;
  "project.parallelism.per_item"?: SettingsValues["project.parallelism.per_item"] | null;
  "leases.max_wait_hold"?: SettingsValues["leases.max_wait_hold"] | null;
  "items.max_lineage_depth"?: SettingsValues["items.max_lineage_depth"] | null;
  "work_type.{id}.loop_caps.{edge}"?: {
    [key: `${string}.${string}`]: SettingsValues["work_type.{id}.loop_caps.{edge}"][`${string}.${string}`] | null;
  };
  "limits.max_transitions"?: SettingsValues["limits.max_transitions"] | null;
  "poc.box_action"?: SettingsValues["poc.box_action"] | null;
  "poc.time_box"?: SettingsValues["poc.time_box"] | null;
  "bug.needs_info.auto_close_after"?: SettingsValues["bug.needs_info.auto_close_after"] | null;
  "intake.self_improvement.enabled"?: SettingsValues["intake.self_improvement.enabled"] | null;
  "project.intake.untrusted_comments"?: SettingsValues["project.intake.untrusted_comments"] | null;
  "project.missing_credential.route"?: SettingsValues["project.missing_credential.route"] | null;
  "project.release.on_partial"?: SettingsValues["project.release.on_partial"] | null;
  "project.incident.auto_rollback"?: SettingsValues["project.incident.auto_rollback"] | null;
  "run.turns_per_history"?: SettingsValues["run.turns_per_history"] | null;
  "run.idle_sandbox_ttl"?: SettingsValues["run.idle_sandbox_ttl"] | null;
  "run.max_recoveries"?: SettingsValues["run.max_recoveries"] | null;
  "run.on_backbone_unavailable"?: SettingsValues["run.on_backbone_unavailable"] | null;
  "pack.runs.resume_policy"?: SettingsValues["pack.runs.resume_policy"] | null;
  "channel.delivery"?: SettingsValues["channel.delivery"] | null;
  redirect_on_dead_addressee?: SettingsValues["redirect_on_dead_addressee"] | null;
  "channel.ask_deadline"?: SettingsValues["channel.ask_deadline"] | null;
  "channel.spawn_on_ask"?: SettingsValues["channel.spawn_on_ask"] | null;
  "project.channel.steer_from_roles"?: SettingsValues["project.channel.steer_from_roles"] | null;
  "project.steer.verify"?: SettingsValues["project.steer.verify"] | null;
  "project.steer.on_violation"?: SettingsValues["project.steer.on_violation"] | null;
  "user.attach.default_mode"?: SettingsValues["user.attach.default_mode"] | null;
  "project.attach.interactive_allowed"?: SettingsValues["project.attach.interactive_allowed"] | null;
  "user.communication.steer_confirm"?: SettingsValues["user.communication.steer_confirm"] | null;
  "communicator.live_checkin"?: SettingsValues["communicator.live_checkin"] | null;
  "spend.warn_thresholds"?: SettingsValues["spend.warn_thresholds"] | null;
  "spend.hard_cap"?: SettingsValues["spend.hard_cap"] | null;
  "session.skills"?: SettingsValues["session.skills"] | null;
  "session.tools"?: SettingsValues["session.tools"] | null;
  "check_in.triggers"?: SettingsValues["check_in.triggers"] | null;
  "human_step.remind_schedule"?: SettingsValues["human_step.remind_schedule"] | null;
  "user.model_profiles.{id}"?: { [key: string]: SettingsValues["user.model_profiles.{id}"][string] | null };
  "project.bindings.{role}"?: { [key: string]: SettingsValues["project.bindings.{role}"][string] | null };
  "project.bindings.removal_mode"?: SettingsValues["project.bindings.removal_mode"] | null;
  "failover.wait_under"?: SettingsValues["failover.wait_under"] | null;
  "failover.on_exhausted"?: SettingsValues["failover.on_exhausted"] | null;
  "project.placement"?: SettingsValues["project.placement"] | null;
  "policy.preset"?: SettingsValues["policy.preset"] | null;
  "policy.hard_deny"?: SettingsValues["policy.hard_deny"];
  "policy.protected_paths"?: SettingsValues["policy.protected_paths"];
  "policy.approval.action_ttl"?: SettingsValues["policy.approval.action_ttl"] | null;
  "policy.cache_max_age"?: SettingsValues["policy.cache_max_age"] | null;
  "policy.approval.t2_quorum_allowed"?: SettingsValues["policy.approval.t2_quorum_allowed"] | null;
  "approvals.approver"?: SettingsValues["approvals.approver"] | null;
  "approvals.structured_facts_model"?: SettingsValues["approvals.structured_facts_model"] | null;
  "project.ship_gate.policy"?: SettingsValues["project.ship_gate.policy"] | null;
  "project.boundary"?: SettingsValues["project.boundary"] | null;
  "project.trust.sources"?: SettingsValues["project.trust.sources"] | null;
  "taint.pinned_dependencies"?: SettingsValues["taint.pinned_dependencies"] | null;
  "ci.tainted_mode"?: SettingsValues["ci.tainted_mode"] | null;
  "project.ci.runners"?: SettingsValues["project.ci.runners"] | null;
  "research.sensitive_web"?: SettingsValues["research.sensitive_web"] | null;
  "research.release.max_bytes"?: SettingsValues["research.release.max_bytes"] | null;
  "research.trusted_origins"?: SettingsValues["research.trusted_origins"] | null;
  "policy.research.mode"?: SettingsValues["policy.research.mode"] | null;
  "secrets.on_detect"?: SettingsValues["secrets.on_detect"] | null;
  "project.knowledge.shared_scopes"?: SettingsValues["project.knowledge.shared_scopes"] | null;
  "retention.transcripts"?: SettingsValues["retention.transcripts"] | null;
  "retention.summaries"?: SettingsValues["retention.summaries"] | null;
  "decide.chains.{kind}"?: { [key: string]: SettingsValues["decide.chains.{kind}"][string] | null };
  "decide.thresholds.{kind}"?: { [key: string]: SettingsValues["decide.thresholds.{kind}"][string] | null };
  "decide.ship_gate.quorum_voters"?: SettingsValues["decide.ship_gate.quorum_voters"] | null;
  "auth.allow_token_in_sandbox.claude"?: SettingsValues["auth.allow_token_in_sandbox.claude"] | null;
  "auth.allow_token_in_sandbox.codex"?: SettingsValues["auth.allow_token_in_sandbox.codex"] | null;
  "auth.allow_token_in_sandbox.agy"?: SettingsValues["auth.allow_token_in_sandbox.agy"] | null;
  "decide.hosted.enabled"?: SettingsValues["decide.hosted.enabled"] | null;
}
