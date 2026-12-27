import { RuntimeFault } from "@acharapakha/factory-ports/worker-runtime";

/** Why the Claude program can't be used, with what the owner can do next. */
const CLAUDE = {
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
  not_logged_in: "Codex is not logged in, or its login was refused. Run `codex login`, then start again.",
  plan_limit: "Codex reached a usage limit. Start again after it resets.",
  program_unusable: "Check the configured path and run `codex --version`, then start again.",
  no_answer: "Codex didn't answer or the check timed out. Check the network, then start again.",
  own_tools_on:
    "This version of Codex can still reach this machine by itself. Install the version that last passed, then start again.",
  check_failed: CLAUDE.check_failed,
};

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
  const next = provider === "codex" ? CODEX : CLAUDE;
  const code = error instanceof RuntimeFault ? error.reason : undefined;
  const known = (code && CAUSES.get(code)) || cause;
  report(known, known === "check_failed" && code ? `${next[known]} Code: ${code}.` : next[known]);
}
