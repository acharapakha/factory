const STARTED_OTHERWISE =
  "The agent's program started with something this factory switches off, such as a hook, a skill, a tool, a tool server " +
  "or another permission mode. Settings that an organization manages can do that. Run `claude` and enter /status: the " +
  'line "Setting sources" names them. If there are none, update the factory. Then start the ticket again.';
const NOT_AS_CHECKED =
  "The agent's program is not as the factory's check found it, or it doesn't tell its version. Start the factory " +
  "again: it checks the program and says how to go on. Then start the ticket again.";

/** What a stored reason means for the owner. The code itself is always shown with it. */
export const REASONS = new Map<string, string>([
  ["writer_finished", "The writer has finished. Use send-back at approval."],
  ["conversation_full", "The conversation is full."],
  // Why an item ended.
  [
    "ci_wait_exhausted",
    "Time ran out before the checks and merge finished. Check the pull request before starting the ticket again.",
  ],
  [
    "ci_returns_exhausted",
    "Checks failed after the ticket used both returns. Review the open pull request and fix the remaining failure there.",
  ],
  [
    "ci_return_unconfirmed",
    "The factory could not confirm whether it saved the failed check for the agent. Check the pull request and the worker before starting again.",
  ],
  [
    "ci_evidence_changed",
    "The factory could not match the failed check to the approved change. Check the latest commit and runs on the pull request.",
  ],
  [
    "ci_evidence_unsupported",
    "The factory could not identify a supported GitHub Actions failure. Review the failed checks on the pull request.",
  ],
  [
    "ci_joined_head_unsupported",
    "The failed commit includes a change to the target branch or differs from the agent's commit. Review the pull request and start again from the current target branch.",
  ],
  [
    "ci_startup_failure",
    "The check could not start. Check the workflow configuration in GitHub Actions and run it again.",
  ],
  ["ci_cancelled", "The check was cancelled. Look for a newer run or rerun the check on the pull request."],
  ["ci_timed_out", "The check ran out of time. Check the job log for a stalled step before running it again."],
  [
    "ci_base_failed",
    "The same job also failed on the base commit. Fix the failure on the target branch before starting the ticket again.",
  ],
  [
    "ci_base_unknown",
    "The factory could not verify that the same job passed on the base commit. Check the runs for that commit in GitHub Actions.",
  ],
  [
    "ci_no_failed_step",
    "The job failed, but the factory could not identify a failed step. Review the job log in GitHub Actions.",
  ],
  [
    "ci_log_withheld",
    "The factory could not safely share the failed check's log with the agent. Review it in GitHub Actions and keep sensitive details out of the ticket.",
  ],
  [
    "ci_log_unavailable",
    "The factory could not read the failed check's log. Check that the log is still available and the factory has access to GitHub Actions.",
  ],
  [
    "ci_dispatch_exhausted",
    "The factory used its last merge attempt. Nothing was merged. Check the pull request and the repository's merge rules.",
  ],
  ["ci_never_started", "No check ever appeared for this commit. Nothing was merged. Does the repository run CI?"],
  [
    "ci_check_missing",
    "A check that the merge needs never came or never passed, or came from another app than the one that has to report it. Nothing was merged.",
  ],
  ["ci_only_skipped", "No check passed: all were skipped or neutral. Nothing was merged."],
  [
    "host_unreadable",
    "The code host could not be read until the time was up. Check the connection and the login's rights.",
  ],
  [
    "merge_refused",
    "The code host refused the merge, and no failed check or moved branch was found that explains it. Check the repository's merge rules and the rights of the login that the factory uses there.",
  ],
  [
    "access_withdrawn",
    "The item no longer had the right to merge, for example because it was paused just before. Nothing was merged. Start the ticket again.",
  ],
  [
    "policy_changed",
    "The project's settings changed after you approved, so your approval no longer counted. Nothing was merged. Start the ticket again and approve the new request.",
  ],
  [
    "approval_outdated",
    "The change, its pull request or the approval was no longer as you approved it, so the factory stopped. Look at the pull request before you start the ticket again.",
  ],
  ["ci_failed", "CI failed. Nothing was merged."],
  [
    "base_moved",
    "The target branch has moved since the work began, so the change no longer fits it. Nothing was merged. Start the ticket again.",
  ],
  [
    "base_moved_after_push",
    "The target branch moved after a push. Nothing was merged. Review the pull request before starting the ticket again.",
  ],
  [
    "base_clash",
    "The target branch has moved, and it changed the same places as this work. The names after the colon are the files, with a sign like / as _. The factory's output names all of them in full. Nothing was pushed. Start the ticket again.",
  ],
  [
    "base_rewritten",
    "The target branch no longer holds the commit this work began with, so somebody rewrote it. Nothing was pushed. Start the ticket again.",
  ],
  [
    "join_failed",
    "The target branch has moved, and the factory could not join this work with it. Nothing was pushed. Start the ticket again.",
  ],
  [
    "join_refused",
    "The target branch has moved. This work joined with it did not pass the check that every change needs before a push. Nothing was pushed. Start the ticket again.",
  ],
  [
    "head_moved",
    "The target branch has moved since the work began, or somebody changed the pushed code. Nothing was merged. Start the ticket again.",
  ],
  ["nothing_to_ship", "The work left no commit to ship."],
  ["no_change_summary", "The agent ended without a stored change."],
  ["rejected", "You rejected the change. Nothing was merged."],
  ["sent_back", "You sent the change back more often than this ticket allows. Nothing was merged."],
  ["approval_expired", "The approval expired before it was answered."],
  ["approval_lost_midway", "The approval was withdrawn after shipping had begun."],
  ["approval_mismatch", "The stored approval was not the one that was asked for."],
  [
    "answer_unreadable",
    "The factory could not read your stored answer to an approval, so it stopped. Nothing was merged. Look at the approval, then start the ticket again.",
  ],
  ["approval_reused", "An approval that was already used came back. Nothing more was sent."],
  ["approval_scope_incomplete", "The approval did not cover every step of shipping."],
  ["no_approval", "The change would have shipped without asking you, so it was stopped."],
  ["approval_voided_repeatedly", "The approval lost its validity too often."],
  ["approvals_exhausted", "The item asked for too many approvals."],
  ["ship_not_planned", "The change could not be planned for shipping."],
  [
    "non_fast_forward",
    "The correction would replace a commit the factory already pushed. Check the branch history and put the correction on top of the pushed commit.",
  ],
  [
    "pr_representation_changed",
    "The pull request changed or was closed after the factory pushed it. Review its status, commits and edits before starting the ticket again.",
  ],
  [
    "unknown_pr",
    "The factory could not find the earlier pull request. Check that it still exists and that the factory can read it before starting the ticket again.",
  ],
  ["proposal_not_allowed", "The project's rules do not allow this change to ship."],
  ["gate_not_assessed", "The factory's own check of the change gave no answer."],
  ["inputs_unbound", "The facts for the approval were incomplete or did not fit together."],
  ["merge_forbidden", "This kind of work must not be merged."],
  ["unsupported_gate_kind", "The factory can't do the check this step needs."],
  ["validation_failed", "The change did not pass its validation."],
  ["contract_unamended", "The change touches contract tests that nobody agreed to change."],
  ["out_of_scope", "The change touches files outside the agreed scope."],
  ["acceptance_not_recorded", "The change was merged, but this could not be recorded. Check the repository."],
  ["stage_assessment_escalated", "The result of a stage could not be confirmed. Check the repository."],
  ["task_failed_after_retries", "The agent's run failed, or could not begin. Look at what the runner printed."],
  [
    "protected_value_shown",
    "The agent met a value that must stay secret, such as a login or the address of your account. The output was withheld, and the work was stopped. Find out how the value got into the repository or the commands before you start the ticket again.",
  ],
  ["invalid_bug_result", "The triage finding or test is missing, invalid or from another run."],
  ["bug_result_withheld", "The secret scan withheld the triage finding or test."],
  ["triage_duplicate", "The triage agent reported a duplicate."],
  ["triage_feature_request", "The triage agent classified this as a feature request."],
  ["triage_insufficient_information", "The triage agent needs more information."],
  ["triage_non_bug", "The triage agent found no bug."],
  ["triage_systemic_cause", "The triage agent found a systemic cause that needs separate work."],
  [
    "reproduction_refused",
    "The test did not yield a usable failure report from untrusted code. Check the finding before retrying.",
  ],
  ["bug_shipping_unavailable", "The writer finished. Shipping bug fixes is unavailable."],
  ["invalid_brief", "The research brief is missing or invalid."],
  ["invalid_report", "The research report is missing, incomplete or has an invalid repository reference."],
  ["direction_declined", "The owner declined further research."],
  [
    "report_withheld",
    "The factory withheld the report because the secret scan found a possible secret or could not finish.",
  ],
  [
    "brief_withheld",
    "The factory withheld the research brief and stopped the run. The secret scan found a possible secret or could not finish. Check the source files and the scanner before you try again.",
  ],
  [
    "journal_unread",
    "After five minutes the factory still could not read how the agent's last turn ended. Check the runner and the agent's work before you start the ticket again.",
  ],
  [
    "run_end_unproven",
    "An agent's run ended, but it could not be shown that nothing of it goes on and that the agent met no value that must stay secret. So the work was stopped, too. Check that the factory's runner works, and look for such a value in the repository before you start the ticket again.",
  ],
  ["no_route", "The plan has no way on from this result."],
  ["route_needs_a_choice", "The plan has several ways on from this result, and nothing could choose."],
  ["max_transitions", "The item went through too many stages."],
  ["successful_end_without_a_pass", "The plan ended without a proved result."],
  ["clean_pass", "The work passed, but the plan does not count that as a delivery."],
  ["ship_verified", "The change was shipped, but the plan does not count that as a delivery. Check the repository."],
  ["remediation_closed", "The problem was solved, but the plan does not count that as a delivery."],
  ["conflicting_findings", "The findings about the change contradict each other."],
  ["unclassified_finding", "A finding about the change could not be judged."],
  ["owner_clearance_required", "Only you can clear this finding."],
  ["remediation_unresolved", "It is not known whether the problem was solved."],
  ["ship_unresolved", "It is not known what shipping did. Check the repository."],
  ["ship_refused", "Shipping was refused."],
  ["ship_condition_unmet", "A condition for shipping was not met."],
  ["not_ready", "The work was not ready."],
  ["local_fix", "The change needs a fix."],
  ["systemic_redesign", "The change needs a new design."],
  ["still_active", "The problem still exists."],
  ["cleared_false_positive", "The problem turned out to be none."],
  ["run_needs_another_provider", "The run had to change its provider, which is not supported yet."],
  [
    "run_not_resumed",
    "The stopped run could not go on, because no new sandbox could be set up for it. Check that the factory runs with its runner, then start the ticket again.",
  ],
  [
    "unknown_frame",
    "The agent's program printed something this factory doesn't know. Update the factory, then start the ticket again.",
  ],
  [
    "program_mismatch",
    "The agent's program worked in a way this factory doesn't know. Update the factory, then start the ticket again.",
  ],
  ["program_mismatch:hook_ran", STARTED_OTHERWISE],
  ["program_mismatch:commands_or_skills_loaded", STARTED_OTHERWISE],
  ["program_mismatch:permission_mode_mismatch", STARTED_OTHERWISE],
  ["program_mismatch:tool_server_mismatch", STARTED_OTHERWISE],
  ["program_mismatch:tool_list_mismatch", STARTED_OTHERWISE],
  ["program_mismatch:program_version_mismatch", NOT_AS_CHECKED],
  ["program_mismatch:program_version_unknown", NOT_AS_CHECKED],
  ["program_mismatch:host_tool_answered", NOT_AS_CHECKED],
  ["program_mismatch:subagent_started", NOT_AS_CHECKED],
  [
    "runtime_revoked",
    "The version of the factory that this ticket began with was withdrawn, so the ticket could not go on. Nothing was merged. Start the ticket again.",
  ],
  [
    "runtime_revoked:sent_back",
    "You sent the change back. Before the agent could go on, the version of the factory that this ticket began with was withdrawn. Nothing was merged. Your words are kept with the approval. Start the ticket again.",
  ],
  [
    "runtime_revoked:rejected",
    "You rejected the change, and the version of the factory that this ticket began with was withdrawn. Nothing was merged.",
  ],
  ["workflow_failed", "The factory failed while it worked on this item."],
  ["owner_cancelled", "You cancelled it."],
  ["cancelled_with_ship_operation_in_progress", "You cancelled it while it was shipping. Check the repository."],
  ["cancelled_after_merge", "You cancelled it after the change was merged."],
  [
    "workflow_gone",
    "You ended it after its workflow had stopped without storing an end. What it had done is lost, and nothing was merged.",
  ],
  [
    "workflow_gone_while_shipping",
    "You ended it after its workflow had stopped without storing an end. It was shipping, so the change may be merged. Check the repository.",
  ],
  [
    "workflow_end_unproven",
    "You ended the item without proof that all its workflows stopped. They may still run and publish changes. Check the repository before starting more work.",
  ],
  // Why a cancel was refused.
  [
    "workflow_missing",
    "The factory could not find a workflow or part of its history. The item stays open. Check the original server and namespace and restore missing data if possible. Its workflows may still run and publish changes.",
  ],
  // Why a start was refused.
  ["access_lost_again", "The repository became unreadable again. Check the GitHub login before starting again."],
  ["access_step_refused", "The factory could not prepare the GitHub instructions. Check the project setup."],
  ["access_step_cancelled", "The wait for GitHub read access was cancelled."],
  ["ticket_changed", "The ticket has changed since you saw it. Nothing was started."],
  ["source_update_failed", "The repository could not be updated, so the work had no current state to start from."],
  ["ticket_not_stored", "The text of the ticket could not be stored. Check the factory's file folder."],
  ["start_not_delivered", "The start could not be delivered. Start the ticket again."],
  ["open_item", "Another ticket of this project is still at work. Wait for its end or cancel it."],
  ["project_changed", "The project got another file while the ticket was read. Start the ticket again."],
  ["project_not_ready", "Nothing started. Check the project file and wait for its worker and runner to be ready."],
  ["profile_missing", "The release lacks the chosen profile. Check the program and run project setup again."],
  [
    "profile_not_checked",
    "The runner has no matching check for the chosen profile. Check the runner log and restart the factory.",
  ],
  ["project_not_set_up", "This project is not set up for tickets."],
  ["closed_ticket", "The ticket is closed or archived."],
  ["outside_project", "The ticket belongs to a team outside this project."],
  [
    "admission_draining",
    "New starts are closed while this project drains. Existing work continues. Try again when starts reopen.",
  ],
  ["not_found", "The tracker has no such ticket."],
  ["ticket_too_large", "The ticket and its comments are too long."],
  [
    "work_type_release_mismatch",
    "Let any open ticket finish or cancel it. Then stop the factory and run pnpm factory:up again so setup can activate the installed version.",
  ],
  ["review_weakened", "This work type weakens the review that the project requires for a change."],
  ["work_type_mismatch", "This ticket is already at work under another work type. Wait for its end or cancel it."],
  ["unsupported_work_type", "Choose a ticket type with or without a validator."],
]);

/** What is said when only the beginning of a code is known. */
export const FAMILIES = [
  ["dispatch_", "The factory does not know whether a step of shipping was sent. Check the repository."],
  ["operation_", "A step of shipping was refused, or its result could not be proved. Check the repository."],
  ["ship_plan_", "The plan for shipping was not usable."],
  ["plan_rejected_", "The plan for the work was not usable."],
  ["route_to_", "The plan leads to something that is not supported yet."],
] as const;

export const acceptMissingReason = (itemId: string) =>
  `End ${itemId} even though its workflows may still run and publish`;

export function reasonText(code: string): string {
  // What a reason names, such as an item, follows its code after a colon. Some of these have words of their own.
  const text =
    REASONS.get(code) ??
    REASONS.get(code.split(":")[0] ?? code) ??
    FAMILIES.find(([start]) => code.startsWith(start))?.[1];
  return text === undefined ? code : `${text} (${code})`;
}
