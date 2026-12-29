import type { AutomaticReturn, AutomaticReturnRequest, Labels } from "@acharapakha/factory-contracts";
import { type CheckResult, classifyCheckFailure } from "@acharapakha/factory-domain/decisions";
import {
  type CheckEvidence,
  type CheckExecution,
  type ChecksSummary,
  hasFailed,
} from "@acharapakha/factory-ports/code-host";
import { asyncLocalStorage } from "@temporalio/activity";

type Reason = Extract<AutomaticReturn, { variant: "ineligible" }>["reason"];
type Attempt = CheckExecution & CheckResult;
type Log = Extract<CheckEvidence, { kind: "available" }> & {
  labels: Labels;
  head: readonly Attempt[];
  base: readonly Attempt[];
};
type Unavailable = Extract<CheckEvidence, { kind: "unavailable" }>;

interface Denial {
  checks: ChecksSummary;
  readLog(): Promise<Log | Unavailable>;
  record(log: Log, classification: "single_failure" | "repeated_failure"): Promise<AutomaticReturn>;
}

export interface CiReturns {
  prior(request: AutomaticReturnRequest): Promise<AutomaticReturn | null>;
  prepare(request: AutomaticReturnRequest): Promise<Denial | Reason>;
  decline(request: AutomaticReturnRequest, reason: Reason): Promise<AutomaticReturn>;
}

// A suite may have failed before it produced a job. A successful job alongside it cannot explain that failure.
function unsupported({ entries, failedSuites = [] }: ChecksSummary): Reason | undefined {
  const failures = entries.filter(hasFailed);
  const conclusions = new Set([...failures, ...failedSuites].map(({ conclusion }) => conclusion));
  if (conclusions.has("startup_failure")) return "ci_startup_failure";
  if (conclusions.has("cancelled")) return "ci_cancelled";
  if (conclusions.has("timed_out")) return "ci_timed_out";
  if (
    conclusions.size !== 1 ||
    !conclusions.has("failure") ||
    !failures.length ||
    failures.some((e) => e.kind !== "check_run" || !e.appId || !e.suiteId || !e.checkRunId)
  )
    return "ci_evidence_unsupported";
}

function observed(execution: CheckExecution, attempt: Attempt | undefined) {
  return (
    attempt &&
    execution.workflowId === attempt.workflowId &&
    execution.runId === attempt.runId &&
    execution.jobId === attempt.jobId &&
    execution.attempt === attempt.attempt &&
    execution.appId === attempt.appId &&
    execution.checkRunId === attempt.checkRunId &&
    execution.suiteId === attempt.suiteId
  );
}

export async function returnCi(ci: CiReturns, request: AutomaticReturnRequest): Promise<AutomaticReturn> {
  const prior = await ci.prior(request);
  if (prior) return prior;
  const denial = await ci.prepare(request);
  if (typeof denial === "string") return ci.decline(request, denial);
  const reason = unsupported(denial.checks);
  if (reason) return ci.decline(request, reason);

  // A thrown read is still retryable. Only a definite answer may close this request.
  const log = await denial.readLog();
  const activity = asyncLocalStorage.getStore();
  activity?.cancellationSignal.throwIfAborted();
  if (log.kind === "unavailable") {
    // The host can also answer this way after a temporary download failure.
    const info = activity?.info;
    if (log.reason === "log_unavailable" && info && info.attempt < (info.retryPolicy?.maximumAttempts ?? 1))
      throw new Error("Check log unavailable");
    return ci.decline(request, log.reason === "identity_unknown" ? "ci_evidence_changed" : `ci_${log.reason}`);
  }
  const classification = classifyCheckFailure(log.head, log.base);
  if (classification !== "single_failure" && classification !== "repeated_failure")
    return ci.decline(request, classification);

  const { appId, suiteId, checkRunId } = log.failed;
  const match = denial.checks.entries.find(
    (e) => hasFailed(e) && e.appId === appId && e.suiteId === suiteId && e.checkRunId === checkRunId,
  );
  if (
    !match ||
    !observed(log.failed, log.head[0]) ||
    (log.passed ? !observed(log.passed, log.base[0]) : log.base.length > 0) ||
    match.name !== log.head[0]?.name
  )
    return ci.decline(request, "ci_evidence_changed");
  return denial.record(log, classification);
}
