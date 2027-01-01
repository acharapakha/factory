// Every reason this workflow can end a round with, and what it means for the ticket. The compiler refuses one that isn't
// here or isn't sorted, and a test in `scripts/` refuses one without words for the owner.

import type { AutomaticReturn, GateReasonCode, Id } from "@acharapakha/factory-contracts";

/** Routine corrections still count as rounds. They do not start a failure streak. */
export function isRoutineReturn(reason: EndReason): boolean {
  const [code] = reason.split(":", 1);
  return (
    code === "sent_back" ||
    code === "review_objection" ||
    code === "review_objected" ||
    code === "plan_review_objected" ||
    code === "ci_failed"
  );
}

type ReturnRefusal = Extract<AutomaticReturn, { variant: "ineligible" }>["reason"];
/**
 * `goes_back`: the writer has something to do. `waits`: nothing is wrong with the change, so the same ticket tries again.
 * `fails`: the ticket can end here, and only once storage has lost its work. `said_no`: the user ended it.
 */
type Meaning = "goes_back" | "waits" | "fails" | "said_no";
type Gate = Record<GateReasonCode | ReturnRefusal, Meaning>;
/** Spelled out, because a type can't be listed. */
const GATE: Gate = {
  ci_failed: "goes_back",
  ci_evidence_changed: "waits",
  ci_wait_exhausted: "waits",
  ci_evidence_unsupported: "goes_back",
  ci_joined_head_unsupported: "goes_back",
  ci_startup_failure: "waits",
  ci_cancelled: "waits",
  ci_timed_out: "goes_back",
  ci_base_failed: "waits",
  ci_base_unknown: "waits",
  ci_no_failed_step: "goes_back",
  ci_log_withheld: "goes_back",
  ci_log_unavailable: "waits",
  contract_unamended: "goes_back",
  head_moved: "goes_back",
  inputs_unbound: "goes_back",
  merge_forbidden: "waits",
  out_of_scope: "goes_back",
  unsupported_gate_kind: "goes_back",
  validation_failed: "goes_back",
};

const REASONS = {
  // Before the first stage.
  access_step_cancelled: "said_no",
  access_step_refused: "waits",
  access_lost_again: "waits",
  // Before shipping.
  change_checks_failed: "goes_back",
  // Before the approval.
  nothing_to_ship: "goes_back",
  non_fast_forward: "goes_back",
  pr_representation_changed: "goes_back",
  unknown_pr: "goes_back",
  ship_not_planned: "goes_back",
  proposal_not_allowed: "goes_back",
  gate_not_assessed: "waits",
  no_approval: "goes_back",
  approval_scope_incomplete: "goes_back",
  approval_reused: "goes_back",
  approvals_exhausted: "waits",
  approval_mismatch: "goes_back",
  answer_unreadable: "waits",
  approval_expired: "waits",
  approval_voided_repeatedly: "waits",
  // While shipping.
  approval_lost_midway: "waits",
  ci_returns_exhausted: "goes_back",
  ci_return_unconfirmed: "waits",
  ci_dispatch_exhausted: "waits",
  base_moved: "goes_back",
  base_moved_after_push: "goes_back",
  base_clash: "goes_back",
  base_rewritten: "goes_back",
  join_failed: "waits",
  merge_refused: "waits",
  access_withdrawn: "waits",
  policy_changed: "waits",
  approval_outdated: "waits",
  acceptance_not_recorded: "waits",
  outside_review_wait_exhausted: "waits",
  main_red: "waits",
  main_red_before: "waits",
  main_red_once: "waits",
  main_unverified: "waits",
  // What the broker says a step waited for.
  ci_never_started: "waits",
  ci_only_skipped: "waits",
  host_unreadable: "waits",
  in_merge_queue: "waits",
  merge_queue_unconfirmed: "waits",
  // Stages and routes.
  runtime_revoked: "waits",
  no_change_summary: "goes_back",
  run_needs_another_provider: "waits",
  spend_limit: "waits",
  spend_unknown: "waits",
  progress_silent: "goes_back",
  progress_loop: "goes_back",
  protected_path: "goes_back",
  preparation_failed: "waits",
  protected_value_shown: "goes_back",
  secret_detected: "goes_back",
  change_unscannable: "waits",
  scan_unavailable: "waits",
  brief_withheld: "goes_back",
  report_withheld: "goes_back",
  task_text_unsafe: "waits",
  task_text_unusable: "waits",
  ticket_unread: "waits",
  invalid_bug_result: "goes_back",
  bug_result_withheld: "goes_back",
  triage_duplicate: "goes_back",
  triage_feature_request: "goes_back",
  triage_insufficient_information: "goes_back",
  triage_non_bug: "goes_back",
  triage_systemic_cause: "goes_back",
  reproduction_refused: "goes_back",
  bug_shipping_unavailable: "goes_back",
  invalid_brief: "goes_back",
  invalid_report: "goes_back",
  plan_review_unavailable: "waits",
  plan_reviewer_missing: "waits",
  plan_ticket_list_invalid: "goes_back",
  plan_publication_disabled: "waits",
  plan_ticket_not_in_team: "waits",
  plan_tickets_quarantined: "waits",
  plan_publication_refused: "waits",
  plan_review_objected: "goes_back",
  direction_declined: "said_no",
  journal_unread: "waits",
  run_end_unproven: "waits",
  stage_assessment_escalated: "goes_back",
  route_needs_a_choice: "goes_back",
  successful_end_without_a_pass: "goes_back",
  no_route: "goes_back",
  max_transitions: "goes_back",
  clean_pass: "goes_back",
  ship_verified: "goes_back",
  remediation_closed: "goes_back",
  conflicting_findings: "goes_back",
  unclassified_finding: "goes_back",
  task_failed_after_retries: "goes_back",
  owner_clearance_required: "goes_back",
  remediation_unresolved: "goes_back",
  ship_unresolved: "goes_back",
  ship_refused: "goes_back",
  not_ready: "goes_back",
  local_fix: "goes_back",
  review_objection: "goes_back",
  systemic_redesign: "goes_back",
  rejected: "said_no",
  sent_back: "goes_back",
  review_after_join: "goes_back",
  second_look: "goes_back",
  review_objected: "goes_back",
  ship_condition_unmet: "goes_back",
  still_active: "waits",
  cleared_false_positive: "goes_back",
  // The end of a cancel or of a broken workflow.
  cancelled_with_ship_operation_in_progress: "said_no",
  cancelled_after_merge: "said_no",
  workflow_failed: "fails",
} as const satisfies Record<string, Meaning>;

/** Reasons that begin like this name their case after it. */
const FAMILIES = {
  "secret_detected:": "goes_back",
  "change_unscannable:": "waits",
  "scan_unavailable:": "waits",
  "base_clash:": "goes_back",
  "ci_check_missing:": "waits",
  "ci_failed:": "goes_back",
  "main_red:": "waits",
  "main_red_before:": "waits",
  "main_red_once:": "waits",
  dispatch_: "waits",
  "join_refused:": "goes_back",
  operation_: "goes_back",
  ship_plan_: "goes_back",
  plan_rejected_: "goes_back",
  "preparation_failed:": "waits",
  "program_mismatch:": "waits",
  route_to_: "goes_back",
  "run_not_resumed:": "waits",
  "runtime_revoked:": "waits",
  "unknown_frame:": "waits",
} as const satisfies Record<string, Meaning>;

export type EndReason = keyof Gate | keyof typeof REASONS | `${keyof typeof FAMILIES}${string}`;

/** The reasons, with one example of every family. */
export const END_REASONS: readonly string[] = [
  ...Object.keys(GATE),
  ...Object.keys(REASONS),
  ...Object.keys(FAMILIES).map((family) => `${family}example`),
];

/** A reason that an activity gave. It crossed a contract, which knows it only as an identifier. */
export const reported = (reason: Id) => reason as EndReason;

/** The target branch went on. That says nothing about the change, however often it happens. */
const TARGET_MOVED = new Set(["base_clash", "base_moved", "base_moved_after_push", "base_rewritten", "head_moved"]);

/** Whether an end counts towards the rounds after which the writer has to look for another approach. */
export function countsAsTry(reason: string): boolean {
  if (TARGET_MOVED.has(reason.split(":")[0] ?? "")) return false;
  const known: Readonly<Record<string, Meaning>> = { ...GATE, ...REASONS };
  const family = Object.entries(FAMILIES).find(([start]) => reason.startsWith(start));
  return (known[reason] ?? family?.[1]) !== "waits";
}
