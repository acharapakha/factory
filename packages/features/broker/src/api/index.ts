import { CI_FAILED, HOST_UNREADABLE } from "@acharapakha/factory-ports/code-host";
import { APPROVAL_HELD } from "../activities/authority.ts";
import type { BrokerOperation } from "../activities/types.ts";
import { isOperation, redUntil } from "../stored-operation.ts";

/** The pull request of an operation, as the broker's own calls and probes recorded it. */
export type StoredPullRequest =
  | { readonly variant: "none" | "unknown" }
  | {
      readonly variant: "known";
      readonly connectorInstanceId: string;
      readonly repo: { readonly owner: string; readonly name: string };
      readonly number: number;
      /** The commit that the merge made. Absent while no merge is recorded. */
      readonly mergeRevision?: string;
    };

/** What the last answer about a step waits for. */
export interface StoredWait {
  /** `proposed` was never sent and is asked for again. `sent` went out, and only the host can tell what became of it. */
  readonly step: "proposed" | "sent";
  readonly kind: "checks" | "code_host" | "approval";
  /** What is missing, when it is more than a check that still runs. */
  readonly reason?: string;
  /** Until when a new run of the failed checks counts. The item's own wait may end before. */
  readonly until?: string;
}

function pullRequestOf(op: BrokerOperation): StoredPullRequest {
  const { attempts, observations, plan, source, steps } = op;
  const step = steps.find(({ action }) => action === "open_pr" || action === "update_pr");
  const merge = steps.find(({ action }) => action === "merge");
  const receiptOf = (stepId: string | undefined) =>
    attempts.findLast(({ request, receipt }) => request.stepId === stepId && receipt)?.receipt;
  const opened = receiptOf(step?.facts.stepId);
  /** What the last probe that found the step's own effect saw. */
  const seenOf = (key: string | undefined) =>
    observations.findLast(
      ({ stepId, result }) => stepId === key && "variant" in result && result.variant === "present_matching",
    )?.observation?.evidence;
  const number =
    op.verifiedPrNumber ??
    (opened && "prNumber" in opened ? opened.prNumber : undefined) ??
    seenOf(step?.facts.stepId)?.prNumber ??
    source.openPr;
  const target = step ?? (steps.length === 1 && source.openPr === op.verifiedPrNumber ? merge : undefined);
  if (!target || number === null) {
    const receipt = plan.steps.find(({ stepKey }) => stepKey === step?.facts.stepId)?.receipt;
    // A call under way has no answer yet, so it may have opened one.
    return { variant: receipt?.applied === "not_applied" && receipt.tag !== "dispatching" ? "none" : "unknown" };
  }
  const merged = receiptOf(merge?.facts.stepId);
  const mergeRevision =
    merged && "mergeCommitSha" in merged ? merged.mergeCommitSha : seenOf(merge?.facts.stepId)?.mergeCommitSha;
  const { owner, name } = source.repo;
  return {
    variant: "known",
    connectorInstanceId: target.facts.targetRef.system,
    repo: { owner, name },
    number,
    ...(mergeRevision && { mergeRevision }),
  };
}

function waitOf(op: BrokerOperation): StoredWait | undefined {
  const { attempts, observations, plan } = op;
  const last = attempts.at(-1);
  if (last?.answer?.receiptState === "proposed") {
    if (last.reason === HOST_UNREADABLE) return { step: "proposed", kind: "code_host" };
    if (last.reason === APPROVAL_HELD) return { step: "proposed", kind: "approval" };
    const { recoveryRef: reason } = last.answer;
    const until =
      reason?.split(":")[0] === CI_FAILED
        ? redUntil(op, last.waiting?.checks_on_head ?? (last.refusal ?? last).snapshot?.live?.checks_on_head)
        : undefined;
    return {
      step: "proposed",
      kind: "checks",
      ...(reason !== undefined && { reason }),
      ...(until !== undefined && { until: new Date(until).toISOString() }),
    };
  }
  const sent = plan.steps.find(({ receipt: { tag } }) => tag === "observed" || tag === "reconciling");
  const probe = observations.findLast(({ stepId }) => stepId === sent?.stepKey)?.result;
  return probe && "code" in probe && probe.retryable ? { step: "sent", kind: "code_host" } : undefined;
}

/** What the owner is told of a stored operation. A body that can't be read says so, and never passes for "none". */
export function readChange(body: unknown): { readonly pullRequest: StoredPullRequest; readonly wait?: StoredWait } {
  if (!isOperation(body)) return { pullRequest: { variant: "unknown" } };
  const wait = waitOf(body);
  return { pullRequest: pullRequestOf(body), ...(wait && { wait }) };
}

export function readChecks(body: unknown) {
  if (!isOperation(body)) return;
  for (const attempt of body.attempts.toReversed()) {
    const live = attempt.waiting ?? (attempt.refusal ?? attempt).snapshot?.live;
    const fact = live?.checks_on_head;
    if (live && fact?.status === "known") {
      const { overall, headSha, entries, awaited } = fact.checks;
      return {
        at: new Date(live.checkedAtMs).toISOString(),
        overall,
        headSha,
        awaited,
        entries: entries.map(({ name, status, conclusion }) => ({ name, status, conclusion })),
      };
    }
  }
}
