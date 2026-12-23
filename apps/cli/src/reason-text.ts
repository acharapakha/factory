/** What a stored reason means for the owner. The code itself is always shown with it. */
const REASONS = new Map<string, string>([
  // Why an item ended.
  ["ci_wait_exhausted", "CI did not finish in time. Nothing was merged."],
  ["ci_never_started", "No check ever appeared for this commit. Nothing was merged. Does the repository run CI?"],
  ["ci_check_missing", "A check that is required for the merge never appeared. Nothing was merged."],
  ["ci_failed", "CI failed. Nothing was merged."],
  ["head_moved", "The code or its target changed after the approval. Nothing was merged."],
  ["nothing_to_ship", "The work left no commit to ship."],
  ["no_change_summary", "The agent ended without a stored change."],
  ["rejected", "You rejected the change. Nothing was merged."],
  ["approval_expired", "The approval expired before it was answered."],
  ["approval_lost_midway", "The approval was withdrawn after shipping had begun."],
  ["approval_voided_repeatedly", "The approval lost its validity too often."],
  ["approvals_exhausted", "The item asked for too many approvals."],
  ["ship_not_planned", "The change could not be planned for shipping."],
  ["proposal_not_allowed", "The project's rules do not allow this change to ship."],
  ["gate_not_assessed", "The check before the approval gave no answer."],
  ["acceptance_not_recorded", "The change was merged, but this could not be recorded. Check the repository."],
  ["stage_assessment_escalated", "The result of a stage could not be confirmed. Check the repository."],
  ["task_failed_after_retries", "The agent failed too often."],
  [
    "protected_value_shown",
    "The agent met a value that must stay secret, such as a login or the address of your account. The output was withheld, and the work was stopped. Find out how the value got into the repository or the commands before you start the ticket again.",
  ],
  ["run_needs_another_provider", "The run had to change its provider, which is not supported yet."],
  ["workflow_failed", "The factory failed while it worked on this item."],
  ["owner_cancelled", "You cancelled it."],
  ["cancelled_with_ship_operation_in_progress", "You cancelled it while it was shipping. Check the repository."],
  ["cancelled_after_merge", "You cancelled it after the change was merged."],
  // Why a start was refused.
  ["source_update_failed", "The repository could not be updated, so the work had no current state to start from."],
  ["ticket_not_stored", "The text of the ticket could not be stored. Check the factory's file folder."],
  ["start_not_delivered", "The start could not be delivered. Start the ticket again."],
  ["open_item", "Another ticket of this project is still at work. Wait for its end or cancel it."],
  ["project_not_set_up", "This project is not set up for tickets."],
  ["closed_ticket", "The ticket is closed or archived."],
  ["outside_project", "The ticket belongs to a team outside this project."],
  ["not_found", "The tracker has no such ticket."],
  ["ticket_too_large", "The ticket and its comments are too long."],
  ["work_type_mismatch", "This project uses another work type."],
  ["unsupported_work_type", "The project's work type needs steps that are not supported yet."],
]);

export function reasonText(code: string): string {
  // What a reason names, such as an item, follows its code after a colon.
  const text = REASONS.get(code.split(":")[0] ?? code);
  return text === undefined ? code : `${text} (${code})`;
}
