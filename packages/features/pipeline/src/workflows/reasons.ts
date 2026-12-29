// Every reason this workflow can end a round with. The compiler refuses one that isn't here, and a test in `scripts/`
// refuses one without words for the owner.

import type { AutomaticReturn, GateReasonCode, Id } from "@acharapakha/factory-contracts";

type ReturnRefusal = Extract<AutomaticReturn, { variant: "ineligible" }>["reason"];
type Gate = Record<GateReasonCode | ReturnRefusal, true>;
/** Spelled out, because a type can't be listed. */
const GATE: Gate = {
  ci_failed: true,
  ci_evidence_changed: true,
  ci_wait_exhausted: true,
  ci_evidence_unsupported: true,
  ci_joined_head_unsupported: true,
  ci_startup_failure: true,
  ci_cancelled: true,
  ci_timed_out: true,
  ci_base_failed: true,
  ci_base_unknown: true,
  ci_no_failed_step: true,
  ci_log_withheld: true,
  ci_log_unavailable: true,
  contract_unamended: true,
  head_moved: true,
  inputs_unbound: true,
  merge_forbidden: true,
  out_of_scope: true,
  unsupported_gate_kind: true,
  validation_failed: true,
};

const REASONS = [
  // Before shipping.
  "change_checks_failed",
  // Before the approval.
  "nothing_to_ship",
  "non_fast_forward",
  "pr_representation_changed",
  "unknown_pr",
  "ship_not_planned",
  "proposal_not_allowed",
  "gate_not_assessed",
  "no_approval",
  "approval_scope_incomplete",
  "approval_reused",
  "approvals_exhausted",
  "approval_mismatch",
  "answer_unreadable",
  "approval_expired",
  "approval_voided_repeatedly",
  // While shipping.
  "approval_lost_midway",
  "ci_returns_exhausted",
  "ci_return_unconfirmed",
  "ci_dispatch_exhausted",
  "base_moved",
  "base_moved_after_push",
  "base_clash",
  "base_rewritten",
  "join_failed",
  "merge_refused",
  "access_withdrawn",
  "policy_changed",
  "approval_outdated",
  "acceptance_not_recorded",
  "outside_review_wait_exhausted",
  "main_red",
  "main_red_before",
  "main_red_once",
  "main_unverified",
  // What the broker says a step waited for.
  "ci_never_started",
  "ci_only_skipped",
  "host_unreadable",
  "in_merge_queue",
  // Stages and routes.
  "runtime_revoked",
  "no_change_summary",
  "run_needs_another_provider",
  "spend_limit",
  "spend_unknown",
  "progress_silent",
  "progress_loop",
  "protected_value_shown",
  "brief_withheld",
  "report_withheld",
  "invalid_bug_result",
  "bug_result_withheld",
  "triage_duplicate",
  "triage_feature_request",
  "triage_insufficient_information",
  "triage_non_bug",
  "triage_systemic_cause",
  "reproduction_refused",
  "bug_shipping_unavailable",
  "invalid_brief",
  "invalid_report",
  "direction_declined",
  "journal_unread",
  "run_end_unproven",
  "stage_assessment_escalated",
  "route_needs_a_choice",
  "successful_end_without_a_pass",
  "no_route",
  "max_transitions",
  "clean_pass",
  "ship_verified",
  "remediation_closed",
  "conflicting_findings",
  "unclassified_finding",
  "task_failed_after_retries",
  "owner_clearance_required",
  "remediation_unresolved",
  "ship_unresolved",
  "ship_refused",
  "not_ready",
  "local_fix",
  "systemic_redesign",
  "rejected",
  "sent_back",
  "review_after_join",
  "second_look",
  "review_objected",
  "ship_condition_unmet",
  "still_active",
  "cleared_false_positive",
  // The end of a cancel or of a broken workflow.
  "cancelled_with_ship_operation_in_progress",
  "cancelled_after_merge",
  "workflow_failed",
] as const;

/** Reasons that begin like this name their case after it. */
const FAMILIES = [
  "base_clash:",
  "ci_check_missing:",
  "ci_failed:",
  "main_red:",
  "main_red_before:",
  "main_red_once:",
  "dispatch_",
  "join_refused:",
  "operation_",
  "ship_plan_",
  "plan_rejected_",
  "program_mismatch:",
  "route_to_",
  "run_not_resumed:",
  "runtime_revoked:",
  "unknown_frame:",
] as const;

export type EndReason = keyof Gate | (typeof REASONS)[number] | `${(typeof FAMILIES)[number]}${string}`;

/** The reasons, with one example of every family. */
export const END_REASONS: readonly string[] = [
  ...Object.keys(GATE),
  ...REASONS,
  ...FAMILIES.map((family) => `${family}example`),
];

/** A reason that an activity gave. It crossed a contract, which knows it only as an identifier. */
export const reported = (reason: Id) => reason as EndReason;
