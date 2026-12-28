import {
  ActivityContractError,
  type PrObservation,
  type PrObservationRequest,
  validatePrObservation,
  validatePrObservationRequest,
} from "@acharapakha/factory-contracts";
import { type MergeChoice, mergeRoute } from "@acharapakha/factory-domain/decisions";
import type { Reads } from "@acharapakha/factory-platform-db";
import {
  type CheckEntry,
  type ChecksSummary,
  type CodeHostError,
  type CodeHostResult,
  type CodeHostUnknownFact,
  isFailedConclusion,
} from "@acharapakha/factory-ports/code-host";
import type { GateHost } from "./bind.ts";
import { fingerprint, IDEMPOTENCY_CONFLICT, recordId } from "./identity.ts";
import type { FailedChecks, Publication, ShipStore } from "./types.ts";

type Observed = Extract<PrObservation, { variant: "observed" }>;
type Open = Extract<Observed["status"], { variant: "open" }>;
type Status = { headSha: string; baseRef: string } & (
  | { state: "open"; mergeability: Open["mergeability"]; reviewDecision: "approved" | "none" | "changes_requested" }
  | { state: "closed" }
  | { state: "merged"; mergeCommitSha: string }
);
interface Rules {
  requiresMergeQueue: boolean | CodeHostUnknownFact;
  requiredApprovals: number | CodeHostUnknownFact;
  requiresCodeOwnerReview: boolean | CodeHostUnknownFact;
  requiresUpToDate?: boolean | null;
}

export interface ObservationHost extends GateHost {
  readonly choice?: MergeChoice;
  prStatus(repo: Publication["repo"], number: number): Promise<CodeHostResult<Status>>;
  mergeRule(repo: Publication["repo"], branch: string): Promise<CodeHostResult<Rules>>;
}

const activity = "gate.observePr.v1";
export const observationRecordId = (requestId: string) => recordId([activity, requestId]);

function stored(body: unknown, requestId: string) {
  if (
    !body ||
    typeof body !== "object" ||
    !("request" in body) ||
    !("result" in body) ||
    !validatePrObservationRequest(body.request) ||
    body.request.requestId !== requestId ||
    !validatePrObservation(body.result) ||
    body.result.variant !== "observed" ||
    body.result.observationId !== requestId
  )
    throw new ActivityContractError("invalid_request", activity, ["stored_observation"]);
  return { request: body.request, result: body.result, evidence: "evidence" in body ? body.evidence : undefined };
}

const isId = (id: unknown) => Number.isSafeInteger(id) && Number(id) > 0;
const STATUSES: ReadonlySet<unknown> = new Set<CheckEntry["status"]>(["queued", "in_progress", "completed"]);
const UNFAILED: ReadonlySet<unknown> = new Set<CheckEntry["conclusion"]>([null, "pending", "success"]);
/** A required check also stands in the way of a merge by being skipped or neutral. */
const stops = (conclusion: string | null = "") =>
  conclusion === "neutral" || conclusion === "skipped" || isFailedConclusion(conclusion);
const isEntry = (entry: Partial<CheckEntry> | null) =>
  typeof entry?.name === "string" &&
  (entry.kind === "check_run" || entry.kind === "commit_status") &&
  STATUSES.has(entry.status) &&
  (UNFAILED.has(entry.conclusion) || stops(entry.conclusion)) &&
  [entry.checkRunId, entry.suiteId, entry.appId].every((id) => id === undefined || isId(id));

function isFailed(evidence: unknown, headSha: string): evidence is FailedChecks {
  const { checks, publicVisibility } = (evidence ?? {}) as { [K in keyof FailedChecks]?: Partial<FailedChecks[K]> };
  if (typeof publicVisibility !== "boolean" || checks?.headSha !== headSha || checks.overall !== "failed") return false;
  const { entries, failedSuites = [] } = checks;
  return (
    Array.isArray(entries) &&
    entries.every(isEntry) &&
    Array.isArray(failedSuites) &&
    failedSuites.every((suite) => isId(suite?.id) && isFailedConclusion(suite.conclusion)) &&
    // A suite can fail without a run. Without any of them nothing failed.
    (failedSuites.length > 0 || entries.some(({ status, conclusion }) => status === "completed" && stops(conclusion)))
  );
}

/** Only what is declared, so nothing else that a host gives gets into storage. */
const kept = ({ headSha, overall, awaited, entries, failedSuites }: ChecksSummary): ChecksSummary => ({
  headSha,
  overall,
  ...(awaited !== undefined && { awaited }),
  entries: entries.map(({ name, kind, status, conclusion, checkRunId, suiteId, appId }) => ({
    name,
    kind,
    status,
    conclusion,
    ...(checkRunId !== undefined && { checkRunId }),
    ...(suiteId !== undefined && { suiteId }),
    ...(appId !== undefined && { appId }),
  })),
  ...(failedSuites && { failedSuites: failedSuites.map(({ id, conclusion }) => ({ id, conclusion })) }),
});

export async function readObservation(read: Reads, { itemId, requestId }: { itemId: string; requestId: string }) {
  const found = await read.shipRecord("observed", observationRecordId(requestId));
  if (!found) return null;
  const { request, result } = stored(found.body, requestId);
  return request.itemId === itemId ? result : null;
}

/** The failed checks of an observation, or null if none failed at that look. */
export async function readFailedChecks(
  read: Pick<Reads, "shipRecord">,
  { itemId, requestId }: { itemId: string; requestId: string },
) {
  const found = await read.shipRecord("observed", observationRecordId(requestId));
  if (!found) return null;
  const { request, result, evidence } = stored(found.body, requestId);
  if (request.itemId !== itemId || result.status.variant !== "open" || result.status.checks !== "failed") return null;
  if (!isFailed(evidence, result.headRevision))
    throw new ActivityContractError("invalid_request", activity, ["stored_observation"]);
  return { observation: result, checks: evidence.checks, publicVisibility: evidence.publicVisibility };
}

function review(pr: Extract<Status, { state: "open" }>, baseBranch: string, rules?: Rules): Open["review"] {
  const { reviewDecision, mergeability, baseRef } = pr;
  if (reviewDecision === "changes_requested") return "changes_requested";
  if (rules?.requiredApprovals === 0 && rules.requiresCodeOwnerReview === false) return "enough";
  // The host judges the approval by the rules of the branch that the pull request points at now.
  if (reviewDecision === "approved")
    return mergeability === "mergeable" && baseRef === baseBranch ? "enough" : "unknown";
  return rules?.requiresCodeOwnerReview === true ||
    (typeof rules?.requiredApprovals === "number" && rules.requiredApprovals > 0)
    ? "missing"
    : "unknown";
}

interface Look {
  readonly result: PrObservation;
  readonly evidence?: FailedChecks;
}
const withdrawn = (error: CodeHostError) =>
  error.kind === "auth_failed" || (error.kind === "not_found" && error.resource === "repo");
const denied: Look = { result: { variant: "unavailable", reason: "access_withdrawn" } };
const unreadable: Look = { result: { variant: "unavailable", reason: "host_unreadable" } };
const checks = { green: "passed", failed: "failed", pending: "running", none: "none" } as const;

// A null answer means the reads disagree. Start again with the status, including all its reviews.
async function look(host: ObservationHost, publication: Publication, observationId: string): Promise<Look | null> {
  const { repo, branch, prNumber, baseBranch, requiredChecks } = publication;
  const status = await host.prStatus(repo, prNumber);
  if (!status.ok) {
    const { error } = status;
    if (error.kind === "precondition_failed" || (error.kind === "conflict" && error.resource === "pr")) return null;
    return withdrawn(error) || error.kind === "permission_denied" ? denied : unreadable;
  }
  const pr = status.value;
  const headRevision = pr.headSha;
  const answer = (status: Observed["status"]): Observed => ({
    variant: "observed",
    observationId,
    observedAt: new Date().toISOString(),
    operationId: publication.operationId,
    prNumber,
    publishedRevision: publication.headRevision,
    headRevision,
    baseBranch,
    targetBranch: pr.baseRef,
    status,
  });
  if (pr.state === "closed") return { result: answer({ variant: "closed" }) };
  if (pr.state === "merged") return { result: answer({ variant: "merged", mergedRevision: pr.mergeCommitSha }) };

  const rule = await host.mergeRule(repo, baseBranch);
  if (!rule.ok && withdrawn(rule.error)) return denied;
  const rules = rule.ok ? rule.value : undefined;
  const target = { repo, branch, baseBranch, prNumber, headSha: headRevision, effectClass: "merge" } as const;
  const live = await host.liveFacts({
    ...target,
    skipWorkflows: true,
    ...(requiredChecks !== undefined && { requiredChecks }),
  });
  if (!live.ok) return withdrawn(live.error) || live.error.kind === "permission_denied" ? denied : unreadable;
  const { ref_state: ref, pr_state: pull, checks_on_head: onHead, base_ref: base, headIncludesBase } = live.value;
  const { repo_visibility: visibility } = live.value;
  const summary = onHead.status === "known" ? onHead.checks : undefined;
  if (
    (ref.status === "known" && ref.state === "present" && ref.sha !== headRevision) ||
    (pull.status === "known" &&
      (pull.pr.state !== "open" || pull.pr.headSha !== headRevision || pull.pr.baseRef !== pr.baseRef)) ||
    (summary && summary.headSha !== headRevision) ||
    (headIncludesBase.status === "known" && headIncludesBase.headSha !== headRevision)
  )
    return null;
  const result = answer({
    variant: "open",
    mergeability: pr.mergeability,
    review: review(pr, baseBranch, rules),
    checks: summary ? checks[summary.overall] : "unknown",
    ...(summary?.awaited !== undefined && { awaited: summary.awaited }),
    baseRevision: base.status === "known" && base.state === "present" ? base.sha : null,
    requiresUpToDate: rules?.requiresUpToDate ?? "unknown",
    route: mergeRoute(rules ?? { requiresMergeQueue: { status: "unknown", reason: "unreadable" } }, host.choice).route,
  });
  if (summary?.overall !== "failed") return { result };
  const publicVisibility = visibility.status === "known" && visibility.visibility === "public";
  return { result, evidence: { checks: kept(summary), publicVisibility } };
}

export async function observePr(store: ShipStore, host: ObservationHost, input: PrObservationRequest) {
  const before = await store.readObservation(input);
  const replay = (body: unknown) => {
    const { request, result } = stored(body, input.requestId);
    if (fingerprint(request) !== fingerprint(input))
      throw new IDEMPOTENCY_CONFLICT("IDEMPOTENCY_CONFLICT: another request made this observation");
    return result;
  };
  if ("body" in before) return replay(before.body);
  const { publication } = before;
  if (!publication || publication.itemId !== input.itemId)
    throw new ActivityContractError("invalid_request", activity, ["publication"]);
  const read = () => look(host, publication, input.requestId);
  const { result, evidence } = (await read()) ?? (await read()) ?? unreadable;
  if (result.variant === "unavailable") return result;
  if (!validatePrObservation(result)) return unreadable.result;
  return replay(await store.recordObservation(input, result, evidence));
}
