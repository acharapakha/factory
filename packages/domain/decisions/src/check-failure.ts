/** One observation of the job the host resolved on the head or the pinned base. */
export interface CheckResult {
  readonly appId: number;
  readonly workflowId: number;
  readonly runId: number;
  readonly attempt: number;
  readonly jobId: number;
  readonly name: string;
  readonly conclusion: string | null;
}

function sameJob(a: CheckResult, b: CheckResult) {
  return a.appId === b.appId && a.workflowId === b.workflowId && a.name === b.name;
}

const validId = (id: number) => Number.isSafeInteger(id) && id > 0;

/** One workflow run, one execution per attempt. Repeated observations must agree. */
function executions(results: readonly CheckResult[]) {
  const first = results[0];
  if (!first?.name || ![first.appId, first.workflowId, first.runId].every(validId)) return;
  const attempts = new Map<number, CheckResult>();
  const jobs = new Set<number>();
  for (const result of results) {
    if (!sameJob(first, result) || first.runId !== result.runId || !validId(result.attempt) || !validId(result.jobId))
      return;
    const previous = attempts.get(result.attempt);
    if (previous) {
      if (previous.jobId !== result.jobId || previous.conclusion !== result.conclusion) return;
      continue;
    }
    if (jobs.has(result.jobId)) return;
    attempts.set(result.attempt, result);
    jobs.add(result.jobId);
  }
  return { first, jobs };
}

/**
 * The host binds the revisions and selects the job, including its matrix name. The broker owns the wait.
 * A later attempt number alone says nothing about whether this job ran in an earlier attempt.
 * An empty base means that the job never ran there, so it wasn't red there either.
 */
export function classifyCheckFailure(head: readonly CheckResult[], base: readonly CheckResult[]) {
  const current = executions(head);
  if (!current) return "ci_evidence_changed";
  const conclusions = new Set(head.map((result) => result.conclusion));
  if (conclusions.has("success")) return "ci_evidence_changed";
  if (conclusions.has("startup_failure")) return "ci_startup_failure";
  if (conclusions.has("cancelled")) return "ci_cancelled";
  if (conclusions.has("timed_out")) return "ci_timed_out";
  if (conclusions.size !== 1 || !conclusions.has("failure")) return "ci_evidence_unsupported";

  const kind = current.jobs.size > 1 ? "repeated_failure" : "single_failure";
  if (!base.length) return kind;
  const before = executions(base);
  if (
    before?.jobs.size !== 1 ||
    !sameJob(current.first, before.first) ||
    current.first.runId === before.first.runId ||
    current.jobs.has(before.first.jobId)
  )
    return "ci_base_unknown";
  if (before.first.conclusion === "failure") return "ci_base_failed";
  if (before.first.conclusion !== "success") return "ci_base_unknown";
  return kind;
}
