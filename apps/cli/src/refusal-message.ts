const MESSAGES = new Map<string, string>([
  ["writer_finished", "There is no active writer. To change finished work, use send-back at approval."],
  ["invalid_request", "The request is invalid."],
  [
    "IDEMPOTENCY_CONFLICT",
    "This command ID was already used for something else. Run the command again with a new --command-id, or without one.",
  ],
  ["stale_revision", "The target revision has changed."],
  ["attempt_superseded", "A later attempt superseded this one."],
  ["access_denied", "The requested resource is unavailable to this login."],
  [
    "agent_login_missing",
    "Set FACTORY_TOKEN_FILE to the file with the agent's own login. FACTORY_TOKEN is not used here, because it can be the owner's. The owner makes the file as deploy/local/README.md says under \"Let an agent use the factory\".",
  ],
  [
    "agent_login_required",
    "This tool needs a chat login. Ask the owner to run login create <device> --chats and put that login in the file named by FACTORY_TOKEN_FILE.",
  ],
  [
    "agent_login_unproven",
    'This login opens no project, so the tool can\'t tell a chat\'s login from the owner\'s and does nothing. If the factory is starting, try again in a minute. Otherwise the owner runs node deploy/local/factory.ts project inventory. It lists every stored project, also archived ones, which are not served. Only if it lists none, the owner sets up the first one as deploy/local/README.md says under "Write the project file" and "Start".',
  ],
  ["project_required", "Choose a project with --project."],
  ["unroutable", "The request has no eligible route."],
  ["client_too_old", "Upgrade the client to continue."],
  ["unsupported_version", "This client and server lack a common API version."],
  ["cursor_expired", "The cursor has expired."],
  ["transcript_expired", "The transcript has expired."],
  ["MIGRATION_REQUIRED", "The target requires migration."],
  ["runtime_revoked", "The runtime's access was revoked."],
  ["AUTH_ISOLATION_UNSUPPORTED", "The required credential isolation is unavailable."],
  ["quarantined", "Remove credentials, key-like examples and repeated encoding. Try again with plain text."],
  ["scan_timeout", "The secret scan timed out. Try again."],
  ["redacted", "The requested material is redacted."],
  [
    "POLICY_STORE_UNAVAILABLE",
    "The service could not read or save its records, or the same command is still being handled. Try again with the same command ID.",
  ],
  ["FORBIDDEN_AGENT_CONFIG_WRITE", "This agent may not change configuration."],
  ["INVARIANT_FLOOR_VIOLATION", "The change violates a required constraint."],
  ["PRIVILEGED_KEY_UNCITED", "The privileged setting requires a citation."],
  ["SETTINGS_VALIDATION_FAILED", "The settings are invalid."],
  ["EMPTY_ACTIVE_BINDING", "The change would leave an active binding empty."],
  ["UNVERIFIED_CLOSING_EVIDENCE", "The closing evidence needs verification."],
  ["rate_limited", "The server is limiting requests."],
  ["client_unconfigured", "Set FACTORY_API_URL to the API address."],
  ["invalid_factory_home", "FACTORY_HOME must be an absolute path."],
  ["spend_unavailable", "This factory does not offer a cost report. Update the factory to see estimated costs."],
  ["operation_unavailable", "This operation is unavailable in the selected project."],
  ["viewer_ended", "The viewer ended unexpectedly."],
  [
    "viewer_unavailable",
    "Run attach from a factory checkout with tmux installed and an xterm, screen or tmux terminal.",
  ],
  ["receipt_store_unavailable", "The local receipt store is unavailable."],
  ["receipt_mismatch", "The receipt does not match the stored command."],
  ["result_unavailable", "The stored research brief could not be verified. Nothing was shown."],
  ["approval_closed", "This approval request is closed."],
  ["approval_unavailable", "The decision is unavailable. Review the current request and its evidence."],
  ["no_change", "This approval has no single change of files to show."],
  [
    "change_unreadable",
    "The stored change could not be read: it is missing or damaged, or the service can't reach it. Nothing of it is shown. Don't approve what you can't read.",
  ],
  [
    "change_differs",
    "What the service sent is not the change that this approval is bound to. Nothing of it is shown. Don't approve it.",
  ],
  ["start_cancelled", "Nothing was started."],
  ["preview_unavailable", "Update the factory before starting a ticket with --seen. Nothing was started."],
  ["approval_cancelled", "Approval cancelled."],
  ["approval_not_given", "This request is not approved, so there is nothing to take back."],
  [
    "approval_already_started",
    "A step of this approval was already sent, or may have been, so it can't be taken back. To end the work, cancel its item.",
  ],
  [
    "return_used_up",
    "This ticket's change was sent back as often as it can be. Nothing was sent. Approve this one, or reject it and start the ticket again.",
  ],
  [
    "return_unsupported",
    "The work on this ticket began in a way that knows no way back. Nothing was sent. Approve the change, or reject it and start the ticket again.",
  ],
  [
    "approval_digest_differs",
    "The digest in the command is not the digest of this request. Nothing was approved. Read the card above first.",
  ],
  ["approval_checks_differ", "Name each rule on the current card exactly once with --checked. Nothing was approved."],
  [
    "approval_asks_you",
    "This change waits for your own answer, for the reasons at the top of the card. Nothing was approved. The --unless-critical option refuses every finding.",
  ],
  [
    "approval_critical",
    "This change is critical, for the reasons at the top of the card. Nothing was approved. The --unless-critical option refuses every finding.",
  ],
  [
    "approval_critical_unknown",
    "Nobody can say whether this change is critical. Nothing was approved. The --unless-critical option refuses every finding.",
  ],
  [
    "approval_code_required",
    "This factory asks for a code, and --yes does not replace it. Nothing was approved. Run the command at a terminal without --yes.",
  ],
  [
    "approval_code_refused",
    "The code was refused. Nothing was approved. Wait for the next code, then approve again. If you gave a --command-id, use a new one.",
  ],
  [
    "approval_challenge_expired",
    "The question has expired after five minutes, or a newer one replaced it. Nothing was approved. Run the same approve command again.",
  ],
  [
    "approval_challenge_unavailable",
    "This login can't answer the approval question now. Nothing was approved. If approvals here need a code: after several wrong codes, wait 15 minutes. Otherwise ask the operator to configure a one-time approval code for your login. Then try again.",
  ],
  ["no_open_run", "The item has no such open run. The status command lists its runs."],
  [
    "no_stopped_run",
    "The item has no such stopped run, so there is nothing to let go on. The status command says what happens now.",
  ],
  ["project_refused", "The factory refused the request. The list of projects says why."],
  ["request_failed", "The API request failed."],
]);

/** With a login from a file it is an agent that reads this. It must not be told to make itself a login. */
const FOR_AGENTS = new Map<string, string>([
  [
    "unauthenticated",
    "The file in FACTORY_TOKEN_FILE holds no valid login. It is missing, others can read it, or the login is more than 30 days old, revoked or replaced. Ask the owner for a new one.",
  ],
  [
    "access_denied",
    "This login may not do that, or there is no such thing. A chat login can read and start tickets in the owner's projects. Ask the owner if a decision or more access is needed.",
  ],
]);

export function refusalMessage(code: string, env: NodeJS.ProcessEnv = process.env): string {
  const own = env.FACTORY_TOKEN_FILE ? FOR_AGENTS.get(code) : undefined;
  if (own) return own;
  if (code === "unauthenticated") {
    const shellHome = env.FACTORY_HOME === undefined ? "$HOME/.factory" : "$FACTORY_HOME";
    return `FACTORY_TOKEN holds no valid login. It is unset, more than 30 days old, revoked or replaced. In the repository's folder, make a new one with: export FACTORY_TOKEN="$(FACTORY_TOKEN= FACTORY_LOGIN_ROOT="${shellHome}/logins" node apps/api/src/main.ts login create terminal)"`;
  }
  return MESSAGES.get(code) ?? "The request was refused.";
}
