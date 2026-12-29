// What the checks of a commit mean for a merge. Every host and every reader of one gets the answer here.

import type { CheckEntry, ChecksOverallStatus, ChecksSummary, CodeHostRepo, GitObjectId } from "./index.ts";

/** The checks one app or workflow run brings to a commit. It can exist before its first check does. */
export interface CheckSuite {
  readonly status: string | null;
  readonly conclusion: string | null;
  readonly runs: number;
  /** An app of others may be given a suite and never start it. True once it had time to start, never for the host's own. */
  readonly mayNeverStart: boolean;
}

/** A branch can require a check from one particular app. Skipped and neutral runs count for the branch. */
export interface BranchCheck {
  readonly name: string;
  readonly appId?: number;
}

export interface ChecksRead {
  readonly entries: readonly CheckEntry[];
  readonly suites: readonly CheckSuite[];
  readonly required: readonly string[];
  readonly branchChecks?: readonly BranchCheck[];
  /** False if the suites changed while the entries were read: there may be entries nobody has seen. */
  readonly settled: boolean;
}

export interface ChecksJudgement {
  readonly overall: ChecksOverallStatus;
  /**
   * What a merge waits for, as a plain identifier. Absent while something simply still runs. After a failure it is
   * `ci_failed`, with the names of the failed checks if there are any: `ci_failed:build:unit_test`.
   */
  readonly awaited?: string;
}

/** How the reason begins that says which checks failed. */
export const CI_FAILED = "ci_failed";

const PASSING: ReadonlySet<string | null> = new Set(["success", "neutral", "skipped"]);
const FAILED_CONCLUSIONS = [
  "failure",
  "cancelled",
  "timed_out",
  "action_required",
  "stale",
  "startup_failure",
] as const;
export type FailedCheckConclusion = (typeof FAILED_CONCLUSIONS)[number];

const FAILING: ReadonlySet<string | null> = new Set(FAILED_CONCLUSIONS);
export const isFailedConclusion = (conclusion: string | null): conclusion is FailedCheckConclusion =>
  FAILING.has(conclusion);

const neverStarted = ({ status, runs, mayNeverStart }: CheckSuite) =>
  mayNeverStart && status === "queued" && runs === 0;
/** A conclusion nobody knows here isn't an end. */
const over = ({ status, conclusion }: CheckSuite) =>
  status === "completed" && (PASSING.has(conclusion) || isFailedConclusion(conclusion));
export const finished = ({ status, conclusion }: CheckEntry) =>
  status === "completed" && conclusion !== null && conclusion !== "pending";

export const hasFailed = (entry: CheckEntry) => finished(entry) && isFailedConclusion(entry.conclusion);
export const hasSucceeded = ({ status, conclusion }: CheckEntry) => status === "completed" && conclusion === "success";

/** The name comes from outside, and a reason has to be a plain identifier. */
export const missingCheck = (name: string) =>
  `ci_check_missing:${name.replace(/[^A-Za-z0-9._:~-]+/g, "_")}`.slice(0, 128);

/** Names every failed check that still fits. One that is too long for that is cut only if it would stand alone. */
function failedChecks(entries: readonly CheckEntry[]) {
  const names = new Set(
    entries.map(({ name }) => name.replace(/[^A-Za-z0-9._~-]+/g, "_").replace(/^_+|_+$/g, "")).filter(Boolean),
  );
  let code = CI_FAILED;
  for (const name of names) if (code.length + 1 + name.length <= 128) code += `:${name}`;
  const [first] = names;
  return code === CI_FAILED && first !== undefined ? `${CI_FAILED}:${first}`.slice(0, 128) : code;
}

/**
 * The order matters. An open suite can still replace a failed check in a re-run, and can still bring checks that wait
 * for others. Only when all suites are over do a failure, an empty list or a missing check mean something.
 */
export function judgeChecks({ entries, suites, required, branchChecks = [], settled }: ChecksRead): ChecksJudgement {
  if (!settled || suites.some((suite) => !over(suite) && !neverStarted(suite))) return { overall: "pending" };
  const refused = (entry: CheckEntry) =>
    hasFailed(entry) || (finished(entry) && entry.conclusion !== "success" && required.includes(entry.name));
  if (entries.some(refused) || suites.some(({ conclusion }) => isFailedConclusion(conclusion)))
    return { overall: "failed", awaited: failedChecks(entries.filter(refused)) };
  if (!entries.every(finished)) return { overall: "pending" };
  const absent = branchChecks.find(
    ({ name, appId }) =>
      !entries.some(
        (entry) =>
          entry.name === name && (appId === undefined || (entry.kind === "check_run" && entry.appId === appId)),
      ),
  );
  if (absent) return { overall: "pending", awaited: missingCheck(absent.name) };
  if (entries.length === 0) return { overall: "none", awaited: "ci_never_started" };
  const missing = required.find((name) => !entries.some((entry) => entry.name === name));
  if (missing) return { overall: "pending", awaited: missingCheck(missing) };
  if (!entries.some(({ conclusion }) => conclusion === "success"))
    return { overall: "pending", awaited: "ci_only_skipped" };
  return { overall: "green" };
}

export interface CheckExecution {
  readonly workflowId: number;
  readonly runId: number;
  readonly attempt: number;
  readonly jobId: number;
  readonly checkRunId: number;
  readonly suiteId: number;
  readonly appId: number;
}

export type CheckEvidence =
  | {
      readonly kind: "unavailable";
      readonly reason:
        | "identity_unknown"
        | "base_unknown"
        | "base_failed"
        | "no_failed_step"
        | "log_unavailable"
        | "log_withheld";
    }
  | {
      readonly kind: "available";
      readonly failed: CheckExecution;
      /** The same job on the base commit. Absent if it never ran there or was skipped. */
      readonly passed?: CheckExecution;
      readonly stepNumber: number;
      /** Scanned JSON for an untrusted finding. Never put it in a workflow result or a diagnostic. */
      readonly extract: string;
    };

/** A separate, read-only binding. The checks come from the refusal, the revisions from the approval. */
export interface CheckEvidenceReader {
  readCheckEvidence(input: {
    readonly repo: CodeHostRepo;
    readonly headSha: GitObjectId;
    readonly baseSha: GitObjectId;
    readonly checks: ChecksSummary;
  }): Promise<CheckEvidence>;
}
