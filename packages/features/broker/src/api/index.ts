import { CI_FAILED, HOST_UNREADABLE } from "@acharapakha/factory-ports/code-host";
import { APPROVAL_HELD } from "../activities/authority.ts";
import type { BrokerOperation } from "../activities/types.ts";
import { isOperation } from "../stored-operation.ts";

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
  /** A denied merge can still be on its way back to the writer. */
  readonly step: "proposed" | "sent" | "denied";
  readonly kind: "checks" | "code_host" | "approval";
  /** What is missing, when it is more than a check that still runs. */
  readonly reason?: string;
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
  const { receiptState, recoveryRef: reason } = last?.answer ?? {};
  if (receiptState === "denied" && reason?.split(":")[0] === CI_FAILED)
    return { step: "denied", kind: "checks", reason: reason.replace(CI_FAILED, "ci_return") };
  if (last && receiptState === "proposed") {
    if (last.reason === HOST_UNREADABLE) return { step: "proposed", kind: "code_host" };
    if (last.reason === APPROVAL_HELD) return { step: "proposed", kind: "approval" };
    return { step: "proposed", kind: "checks", ...(reason !== undefined && { reason }) };
  }
  const sent = plan.steps.find(({ receipt: { tag } }) => tag === "observed" || tag === "reconciling");
  const probe = observations.findLast(({ stepId }) => stepId === sent?.stepKey)?.result;
  return probe && "code" in probe && probe.retryable ? { step: "sent", kind: "code_host" } : undefined;
}

/** What the owner is told of a stored operation. A body that can't be read says so, and never passes for "none". */
export function readChange(body: unknown): {
  readonly pullRequest: StoredPullRequest;
  readonly wait?: StoredWait;
  /** The code host's merge queue has the change. */
  readonly queued?: true;
  readonly branch?: string;
} {
  if (!isOperation(body)) return { pullRequest: { variant: "unknown" } };
  const wait = waitOf(body);
  return {
    pullRequest: pullRequestOf(body),
    branch: body.source.branch,
    ...(wait && { wait }),
    ...(body.queued && { queued: body.queued }),
  };
}

export interface StoredFailedCheck {
  readonly inQueue: boolean;
  readonly names: readonly string[];
  /** All names as the code host gave them, for a scan. Those in `names` can be cut. */
  readonly hostNames: readonly string[];
  /** Whether the repository was seen to be public when the merge was denied. */
  readonly isPublic: boolean;
}

/** Which checks denied this merge attempt of a stored operation, or its last one if none is named. */
export function readFailedCheck(body: unknown, dispatchAttemptId?: unknown): StoredFailedCheck | undefined {
  if (!isOperation(body)) return undefined;
  const attempt =
    dispatchAttemptId === undefined
      ? body.attempts.at(-1)
      : body.attempts.find(({ request }) => request.dispatchAttemptId === dispatchAttemptId);
  const [code, ...names] = attempt?.answer?.recoveryRef?.split(":") ?? [];
  if (code !== CI_FAILED) return undefined;
  const live = (attempt?.refusal ?? attempt)?.snapshot?.live;
  const tested = attempt?.refusal?.tested;
  const fact = live?.checks_on_head;
  const checks = tested ?? (fact?.status === "known" ? fact.checks : undefined);
  return {
    inQueue: tested !== undefined,
    names,
    hostNames: checks?.entries.map(({ name }) => name) ?? [],
    isPublic: live?.publicVisibility === true,
  };
}

export function readChecks(body: unknown) {
  if (!isOperation(body)) return;
  const attempt = body.attempts.findLast((a) => a.request.stepId === "merge");
  const live = (attempt?.refusal ?? attempt)?.snapshot?.live;
  const head = body.source.headRevision;
  if (live?.pr_state?.status !== "known" || live.pr_state.pr.headSha !== head) return;
  const fact = live.checks_on_head;
  const checks = body.queued ? attempt?.refusal?.tested : fact?.status === "known" ? fact.checks : undefined;
  if (!checks || (body.queued ? checks.headSha === head : checks.headSha !== head)) return;
  const { overall, headSha, entries, awaited } = checks;
  if (overall === "failed" && !body.queued && body.rerun) return;
  if (overall !== "green" && !(overall === "failed" && attempt?.reason === "final_check_condition_unmet")) return;
  return {
    at: new Date(live.checkedAtMs).toISOString(),
    overall,
    headSha,
    awaited,
    entries: entries.map(({ name, status, conclusion }) => ({ name, status, conclusion })),
  };
}
