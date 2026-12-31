import { RuntimeFault } from "@acharapakha/factory-ports/worker-runtime";

/** Why the Claude program can't be used, with what the owner can do next. */
const CLAUDE = {
  not_logged_in: "Claude is not logged in, or its login was refused. Run `claude`, enter /login, then start again.",
  plan_limit:
    "Claude's plan has reached a usage limit. In `claude`, /usage shows when it ends. Start again after that.",
  program_unusable:
    "The Claude program was not found, or it doesn't tell its version. Check the configured path, run `claude --version`, install or update Claude, then start again.",
  no_answer: "Claude's service didn't answer. Check the network, then start again.",
  own_tools_on:
    "This version of Claude can still reach this machine by itself, so nothing may run with it. Install a supported version, then start again.",
  check_failed: "The program could not be used. Start again. If it fails again, report it.",
} as const;
export type CheckCause = keyof typeof CLAUDE;

const CODEX: Record<CheckCause, string> = {
  not_logged_in: "Codex is not logged in, or its login was refused. Run `codex login`, then start again.",
  plan_limit: "Codex reached a usage limit. Start again after it resets.",
  program_unusable: "Check the configured path and run `codex --version`, then start again.",
  no_answer: "Codex didn't answer. Check the network, then start again.",
  own_tools_on:
    "This version of Codex can still reach this machine by itself. Install a supported version, then start again.",
  check_failed: CLAUDE.check_failed,
};

const AGY: Record<CheckCause, string> = {
  not_logged_in: "Antigravity is not logged in, or its login was refused. Run `agy` and log in, then start again.",
  plan_limit:
    "Antigravity's plan has reached a usage limit. In `agy`, /usage shows when it ends. Start again after that.",
  program_unusable: "Check the configured path and run `agy --version`, then start again.",
  no_answer: "Antigravity didn't answer or the check timed out. Check the network, then start again.",
  own_tools_on:
    "This version of Antigravity can still reach this machine by itself. Install the version that last passed, then start again.",
  check_failed: "The check failed for a reason that is not known here. Start again. If it fails again, report it.",
};

/** For a provider that has no words of its own here. */
const OTHER: Record<CheckCause, string> = {
  not_logged_in: "The provider's program is not logged in, or its login was refused. Log in there, then start again.",
  plan_limit: "The provider's plan has reached a usage limit. Start again after it resets.",
  program_unusable:
    "The provider's program can't be used. Check that it is installed and tells its version, then start again.",
  no_answer: "The provider didn't answer. Check the network, then start again.",
  own_tools_on:
    "This version of the program can still reach this machine by itself. Install a supported version, then start again.",
  check_failed: CLAUDE.check_failed,
};
const TEXTS = new Map<string, Record<CheckCause, string>>([
  ["claude", CLAUDE],
  ["codex", CODEX],
  ["agy", AGY],
]);

const own = (what: string) =>
  `Antigravity runs ${what} in every session, and no setting stops that. So the factory doesn't start it. Remove them from \`~/.gemini/config\` or the agy profile from the project file, then start again.`;
/** Causes that only one provider has. */
const OWN_CAUSES = new Map([
  [
    "account_kind_unsupported",
    "Claude uses an API key, which bills each token. The factory works only on a plan. Remove the key, then start again.",
  ],
  ["user_hooks_present", own("your hooks")],
  ["user_tool_servers_present", own("your tool servers")],
  ["user_plugins_present", own("the hooks and tool servers of your plugins")],
  ["curl_missing", "The check of Antigravity needs the program /usr/bin/curl. Install it, then start again."],
  [
    "program_too_old",
    "Antigravity before version 1.6.1 can lose its login when two of it run at once. Update it, then start again.",
  ],
  [
    "user_programs_unknown",
    "Antigravity didn't say which tool servers and plugins you have. Run `agy mcp list` and `agy plugin list`, then start again.",
  ],
]);

/** Only these fixed codes have a known cause during a turn. */
const CAUSES = new Map<string, CheckCause>([
  ["login_missing", "not_logged_in"],
  ["login_refused", "not_logged_in"],
  ["provider_limit", "plan_limit"],
  ["program_missing", "program_unusable"],
  ["program_path_invalid", "program_unusable"],
  ["program_version_unknown", "program_unusable"],
  ["launch_failed", "program_unusable"],
  ["provider_unavailable", "no_answer"],
  ["host_tool_answered", "own_tools_on"],
]);

const UNUSABLE = [
  "answer_without_call",
  "call_repeated",
  "frame_after_result",
  "frame_before_start",
  "frame_too_large",
  "output_cut_off",
  "output_not_utf8",
  "second_start",
  "second_turn",
  "session_changed",
  "session_mismatch",
  "turn_too_large",
];
/**
 * The program printed what the connector doesn't know or can't read. The connectors name only the types on their own
 * lists, so the code holds nothing else of the line.
 */
const notUnderstood = (code: string) => /^unknown_frame(?:_|$)/.test(code) || UNUSABLE.includes(code);

/** Tells the owner a cause from the fixed list. Of an error it passes on the port's fixed code and nothing else. */
export function reportCause(
  report: (code: string, next?: string) => void,
  provider: string,
  cause: CheckCause | undefined,
  error?: unknown,
) {
  const next = TEXTS.get(provider) ?? OTHER;
  const code = error instanceof RuntimeFault ? error.reason : typeof error === "string" ? error : undefined;
  const found = code ? OWN_CAUSES.get(code) : undefined;
  if (code && found) return report(code, found);
  const known = (code && CAUSES.get(code)) || cause;
  if (!known) {
    if (code && notUnderstood(code))
      report(
        code,
        "The agent's program printed something that the factory doesn't know or can't read. The code says what it was",
      );
    return;
  }
  report(
    known,
    known === "check_failed" && error instanceof RuntimeFault ? `${next[known]} Code: ${error.reason}.` : next[known],
  );
}
