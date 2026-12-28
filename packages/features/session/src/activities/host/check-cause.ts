import type { CredentialIsolationEvidence } from "@acharapakha/factory-contracts";
import { RuntimeFault } from "@acharapakha/factory-ports/worker-runtime";

const FAILURES: Record<NonNullable<CredentialIsolationEvidence["failure"]>, string> = {
  run_token_found: "The check script found the run token. Install the version that last passed, then start again.",
  token_search_unproven: "The search for the run token gave no usable answer. Start again.",
  login_sent_to_stand_in:
    "The program sent its login to the local stand-in. Install the version that last passed, then start again.",
  tool_list_missing: "The model did not give its tool list. Start again.",
};

/** Why the Claude program can't be used, with what the owner can do next. */
const CLAUDE = {
  ...FAILURES,
  not_logged_in: "Claude is not logged in, or its login was refused. Run `claude`, enter /login, then start again.",
  plan_limit:
    "Claude's plan has reached a usage limit. In `claude`, /usage shows when it ends. Start again after that.",
  program_unusable:
    "The Claude program was not found, or it doesn't tell its version. Check the configured path, run `claude --version`, install or update Claude, then start again.",
  no_answer: "Claude's service didn't answer, or the check took too long. Check the network, then start again.",
  own_tools_on:
    "This version of Claude can still reach this machine by itself, so nothing may run with it. Install the version that last passed, then start again.",
  check_failed: "The check failed for a reason that is not known here. Start again. If it fails again, report it.",
} as const;
export type CheckCause = keyof typeof CLAUDE;

const CODEX: Record<CheckCause, string> = {
  ...FAILURES,
  not_logged_in: "Codex is not logged in, or its login was refused. Run `codex login`, then start again.",
  plan_limit: "Codex reached a usage limit. Start again after it resets.",
  program_unusable: "Check the configured path and run `codex --version`, then start again.",
  no_answer: "Codex didn't answer or the check timed out. Check the network, then start again.",
  own_tools_on:
    "This version of Codex can still reach this machine by itself. Install the version that last passed, then start again.",
  check_failed: CLAUDE.check_failed,
};

const AGY: Record<CheckCause, string> = {
  ...FAILURES,
  not_logged_in: "Antigravity is not logged in, or its login was refused. Run `agy` and log in, then start again.",
  plan_limit:
    "Antigravity's plan has reached a usage limit. In `agy`, /usage shows when it ends. Start again after that.",
  program_unusable: "Check the configured path and run `agy --version`, then start again.",
  no_answer: "Antigravity didn't answer or the check timed out. Check the network, then start again.",
  own_tools_on:
    "This version of Antigravity can still reach this machine by itself. Install the version that last passed, then start again.",
  check_failed: CLAUDE.check_failed,
};

const own = (what: string) =>
  `Antigravity runs ${what} in every session, and no setting stops that. So the factory doesn't start it. Remove them from \`~/.gemini/config\` or the agy profile from the project file, then start again.`;
/** Causes that only Antigravity has. */
const AGY_CAUSES = new Map([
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

/** The connector's fixed codes whose cause is certain. Every other one is `check_failed`. */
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

/** Tells the owner a cause from the fixed list. Of an error it passes on the port's fixed code and nothing else. */
export function reportCause(
  report: (code: string, next?: string) => void,
  provider: string,
  cause: CheckCause,
  error?: unknown,
) {
  const next = provider === "agy" ? AGY : provider === "codex" ? CODEX : CLAUDE;
  const code = error instanceof RuntimeFault ? error.reason : undefined;
  const found = provider === "agy" && code ? AGY_CAUSES.get(code) : undefined;
  if (code && found) return report(code, found);
  const known = (code && CAUSES.get(code)) || cause;
  report(known, known === "check_failed" && code ? `${next[known]} Code: ${code}.` : next[known]);
}
