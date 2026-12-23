// What the checks of a commit mean for a merge. Every host and every reader of one gets the answer here.

import type { CheckEntry, ChecksOverallStatus } from "./index.ts";

/** The checks one app or workflow run brings to a commit. It can exist before its first check does. */
export interface CheckSuite {
  readonly status: string | null;
  readonly conclusion: string | null;
  readonly runs: number;
  /** An app of others may be given a suite and never start it. The host's own workflows always start theirs. */
  readonly mayNeverStart: boolean;
}

export interface RequiredCheck {
  readonly name: string;
  /** Only a check run of this app counts. */
  readonly appId?: number;
  /** Skipped or neutral isn't enough. The project's own rule asks for this, a host's rule doesn't. */
  readonly mustSucceed: boolean;
}

export interface ChecksRead {
  readonly entries: readonly CheckEntry[];
  readonly suites: readonly CheckSuite[];
  readonly required: readonly RequiredCheck[];
  /** False if the suites changed while the entries were read: there may be entries nobody has seen. */
  readonly settled: boolean;
}

export interface ChecksJudgement {
  readonly overall: ChecksOverallStatus;
  /** What a merge waits for, as a plain identifier. Absent while something simply still runs. */
  readonly awaited?: string;
}

const PASSING: ReadonlySet<string | null> = new Set(["success", "neutral", "skipped"]);
const FAILING: ReadonlySet<string | null> = new Set([
  "failure",
  "cancelled",
  "timed_out",
  "action_required",
  "stale",
  "startup_failure",
]);

const neverStarted = ({ status, runs, mayNeverStart }: CheckSuite) =>
  mayNeverStart && status === "queued" && runs === 0;
/** A conclusion nobody knows here isn't an end. */
const over = ({ status, conclusion }: CheckSuite) =>
  status === "completed" && (PASSING.has(conclusion) || FAILING.has(conclusion));
const finished = ({ status, conclusion }: CheckEntry) =>
  status === "completed" && conclusion !== null && conclusion !== "pending";

function satisfies(entry: CheckEntry, { name, appId }: RequiredCheck) {
  return entry.name === name && (appId === undefined || (entry.kind === "check_run" && entry.appId === appId));
}

/** The name comes from outside, and a reason has to be a plain identifier. */
const missingCheck = (name: string) => `ci_check_missing:${name.replace(/[^A-Za-z0-9._:~-]+/g, "_")}`.slice(0, 128);

/**
 * The order matters. An open suite can still replace a failed check in a re-run, and can still bring checks that wait
 * for others. Only when all suites are over do a failure, an empty list or a missing check mean something.
 */
export function judgeChecks({ entries, suites, required, settled }: ChecksRead): ChecksJudgement {
  if (!settled || suites.some((suite) => !over(suite) && !neverStarted(suite))) return { overall: "pending" };
  const refused = (entry: CheckEntry) =>
    finished(entry) &&
    (FAILING.has(entry.conclusion) ||
      (entry.conclusion !== "success" && required.some((check) => check.mustSucceed && satisfies(entry, check))));
  if (entries.some(refused) || suites.some(({ conclusion }) => FAILING.has(conclusion))) return { overall: "failed" };
  if (!entries.every(finished)) return { overall: "pending" };
  if (entries.length === 0) return { overall: "none", awaited: "ci_never_started" };
  const missing = required.find((check) => !entries.some((entry) => satisfies(entry, check)));
  if (missing) return { overall: "pending", awaited: missingCheck(missing.name) };
  if (!entries.some(({ conclusion }) => conclusion === "success"))
    return { overall: "pending", awaited: "ci_only_skipped" };
  return { overall: "green" };
}
