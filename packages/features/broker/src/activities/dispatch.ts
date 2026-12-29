import { isDeepStrictEqual } from "node:util";
import type { StepDispatchRequest, StepDisposition } from "@acharapakha/factory-contracts";
import type { Instant } from "@acharapakha/factory-contracts/kernel";
import { operationTransition } from "@acharapakha/factory-domain/effects";
import {
  BASE_MOVED,
  BASE_SHA_MOVED,
  baseMoved,
  CALL_LEAVES_WITHIN_MS,
  CHECKS_CHANGED,
  CHECKS_NOT_GREEN,
  type ChecksSummary,
  CI_FAILED,
  type CodeHostError,
  type CodeHostResult,
  HEAD_SHA_MOVED,
  HOST_REFUSED_MERGE,
  HOST_UNREADABLE,
  host_unreadable,
  PR_CHANGED,
  PR_NOT_OPEN,
  unknownForNow,
  unreadForNow,
} from "@acharapakha/factory-ports/code-host";
import { matchesPlan } from "../stored-operation.ts";
import {
  APPROVAL_HELD,
  APPROVAL_WITHDRAWN,
  afterRefusal,
  awaitedChecks,
  awaitedTarget,
  CI_BASE_FAILED,
  CI_PENDING,
  check,
  covers,
  failedChecks,
  hasMerged,
  IN_MERGE_QUEUE,
  invalidate,
  noteFailure,
  reservation,
  ruledOut,
  settleInvocation,
  targetChanged,
  waitingFor,
} from "./authority.ts";
import { bindingOf, inspect, mergeDigest, sourceProblem, unread } from "./facts.ts";
import { refShows } from "./probe.ts";
import { answered, move, operation, Refusal, receipt, required, step } from "./records.ts";
import type {
  Attempt,
  BrokerAccess,
  BrokerApproval,
  BrokerDependencies,
  BrokerOperation,
  BrokerTransaction,
  DispatchSnapshot,
  Snapshot,
  WriteReceipt,
} from "./types.ts";

type Send = () => Promise<
  | CodeHostResult<WriteReceipt | null>
  | { tested: ChecksSummary }
  | typeof IN_MERGE_QUEUE
  | typeof HOST_UNREADABLE
  | typeof CI_PENDING
  | typeof BASE_MOVED
  | "removed"
>;

async function queuePushFacts(
  deps: BrokerDependencies,
  { repo, baseBranch, baseRevision }: BrokerOperation["source"],
  current: Snapshot,
): Promise<DispatchSnapshot | null> {
  const base = current.live?.base_ref;
  if (current.action !== "git_push" || !base) return current;
  if (base.status === "unknown" && unknownForNow(base)) return null;
  if (base.status !== "known" || base.state !== "present" || base.sha === baseRevision) return current;
  const rule = await deps.host.mergeRule(repo, baseBranch).catch(() => null);
  const needed = rule?.ok ? rule.value.requiresMergeQueue : false;
  if (!rule || (rule.ok ? typeof needed === "object" && unknownForNow(needed) : unreadForNow(rule, []))) return null;
  if (needed !== true || !deps.host.includesCommit) return current;
  const includesBase = await deps.host.includesCommit(repo, baseBranch, baseRevision, base.sha).catch(() => null);
  if (includesBase === null) return null;
  return includesBase ? { ...current, queuePushBase: base.sha } : current;
}

function prepare(
  deps: BrokerDependencies,
  op: BrokerOperation,
  snapshot: Snapshot,
  mirrorPath: string,
  movedBase: boolean,
): Send {
  const {
    repo,
    branch,
    headRevision,
    baseBranch,
    baseRevision,
    expectedOldRevision,
    openPr,
    mergeMethod,
    requiredChecks,
  } = op.source;
  if (snapshot.action === "git_push") {
    if (expectedOldRevision === headRevision)
      return async () => {
        const found = await deps.host.probeRef({ repo, branch, expectedSha: headRevision }).catch(() => null);
        if (found?.ok && found.result.variant === "present_matching" && refShows(found.result, branch, headRevision))
          return { ok: true, value: null };
        return {
          ok: false,
          error: {
            kind: "precondition_failed",
            expected: headRevision,
            actual: "unverified",
            notSent: true,
            ...((!found || (!found.ok && found.failure.retryable)) && { reason: HOST_UNREADABLE }),
          },
        };
      };
    return () =>
      deps.host.pushBranch({ repo, branch, headSha: headRevision, expectedOldSha: expectedOldRevision, mirrorPath });
  }
  if (snapshot.action === "merge") {
    const prNumber = required(op.verifiedPrNumber, "missing_pr_proof");
    const expectedPrRepresentationDigest = mergeDigest(op.proposal, op.source, snapshot.rendered);
    const input = {
      repo,
      prNumber,
      expectedHeadSha: headRevision,
      expectedBaseRef: baseBranch,
      expectedPrRepresentationDigest,
      requiredChecksOnHead: requiredChecks,
    };
    if (!op.viaQueue) return () => deps.host.mergePr({ ...input, expectedBaseSha: baseRevision, mergeMethod });
    return async () => {
      const read = await deps.host.readQueue({ repo, prNumber }).catch(() => null);
      if (!read?.ok) return HOST_UNREADABLE;
      const queue = read.value;
      if (queue.status === "waiting" || queue.status === "merged") return IN_MERGE_QUEUE;
      if (op.queued && queue.status === "removed") {
        if (queue.reason === "merge_conflict") return BASE_MOVED;
        if (queue.reason !== "failed_checks" || queue.groupHeadSha === null) return "removed";
        const checks = await deps.host.getChecks(repo, queue.groupHeadSha).catch(() => null);
        if (!checks?.ok) return HOST_UNREADABLE;
        if (checks.value.overall === "pending") return CI_PENDING;
        return checks.value.overall === "failed" ? { tested: checks.value } : "removed";
      }
      if (movedBase && deps.host.prStatus) {
        const pr = await deps.host.prStatus(repo, prNumber).catch(() => null);
        if (!pr || (!pr.ok && unreadForNow(pr, []))) return HOST_UNREADABLE;
        if (pr.ok && pr.value.state === "open" && pr.value.headSha === headRevision) {
          if (pr.value.mergeability === "calculating") return HOST_UNREADABLE;
          if (pr.value.mergeability === "conflict") return BASE_MOVED;
        }
      }
      // An unclear reply can hide a successful enqueue. The next dispatch looks before trying again.
      const put = await deps.host.enqueuePr(input).catch(() => null);
      if (put && (put.ok || REJECTIONS.has(put.error.kind))) return put.ok ? IN_MERGE_QUEUE : put;
      // The failure still shown is an earlier change's. It must not count as this one's if nothing was added.
      return queue.status === "removed" && queue.reason === "failed_checks" ? HOST_UNREADABLE : IN_MERGE_QUEUE;
    };
  }
  const { title, body, digest } = required(snapshot.rendered, "missing_render");
  const pr = {
    repo,
    head: branch,
    base: baseBranch,
    expectedHeadSha: headRevision,
    title,
    body,
    expectedRepresentationDigest: digest,
  };
  switch (snapshot.action) {
    case "open_pr":
      return () => deps.host.openPr({ ...pr, operationId: op.operationId });
    case "update_pr": {
      const prNumber = required(openPr, "missing_pr");
      const expectedPreviousRepresentationDigest = required(
        op.source.expectedPreviousRepresentationDigest,
        "unknown_pr",
      );
      return () => deps.host.updatePr({ ...pr, prNumber, expectedPreviousRepresentationDigest });
    }
  }
}

// Dispatch reports what the workflow can do next. Later probes must never change this reply.
function answer(
  request: StepDispatchRequest,
  receiptState: "proposed" | "denied" | "observed" | "uncertain",
): StepDisposition {
  const { operationId, stepId, dispatchAttemptId } = request;
  return { operationId, stepId, receiptState, authStateRef: dispatchAttemptId, observationRefs: [] };
}

/** Why the broker itself denied a step. The workflow takes a denial without a reason for the code host's. */
const ACCESS_WITHDRAWN = "access_withdrawn";
const POLICY_CHANGED = "policy_changed";
/** The change, its target or its approval is no longer what was approved. */
const APPROVAL_OUTDATED = "approval_outdated";

/** What the final check says when the caller may no longer act for the item. */
const NO_ACCESS: ReadonlySet<string> = new Set([
  "unauthenticated",
  "attempt_superseded",
  "hard_deny",
  "acl_deny",
  "no_approver",
  "final_check_denied",
]);

function denialOf(reason: string) {
  if (NO_ACCESS.has(reason)) return ACCESS_WITHDRAWN;
  return reason === POLICY_CHANGED ? POLICY_CHANGED : APPROVAL_OUTDATED;
}

/**
 * What a merge that is done needs. Nothing is sent for it any more, so nobody's present right counts, and neither do
 * settings that changed since. The attempt only leads to the probe that adopts it.
 */
const forDone = ({ state }: BrokerApproval): BrokerAccess => ({
  identity: "valid",
  access: "allow",
  policyRevision: state.scope.policyRevision,
  revocationClear: true,
  approverEligible: true,
});

/** Nothing is reserved. The workflow asks again under the same approval, and at the end of its time says why. */
function wait(attempt: Attempt, reason: string) {
  attempt.reason = reason;
  const recoveryRef = reason === CI_PENDING ? {} : { recoveryRef: reason };
  attempt.answer = { ...answer(attempt.request, "proposed"), ...recoveryRef };
  return attempt.answer;
}

function noteFailed(op: BrokerOperation, { action, live, facts }: Snapshot) {
  const checks = live?.checks_on_head;
  if (action === "merge" && checks?.status === "known") noteFailure(op, checks.checks, facts.observedAt);
}

/** The change as it is now, or null when it can't be read just now. That says nothing about the change. */
async function resolveNow(tx: BrokerTransaction, op: BrokerOperation) {
  try {
    const fresh = await tx.resolve(op.proposal, op.source);
    // An older approval covers the same source only if the new search found nothing.
    if (
      op.source.published &&
      op.source.published.privatePaths === undefined &&
      fresh.published?.privatePaths?.length === 0
    ) {
      const { privatePaths: _, ...published } = fresh.published;
      return { ...fresh, published };
    }
    return fresh;
  } catch (error) {
    if (error instanceof host_unreadable) return null;
    throw error;
  }
}

async function reserve(
  deps: BrokerDependencies,
  tx: BrokerTransaction,
  request: StepDispatchRequest,
): Promise<StepDisposition | { send: Send; startedAt: Instant; merged: boolean }> {
  const op = operation(tx, request);
  const { stepId, dispatchAttemptId, approval: key } = request;
  const prior = op.attempts.find((a) => a.request.dispatchAttemptId === dispatchAttemptId);
  if (prior) {
    if (!isDeepStrictEqual(prior.request, request)) throw new Refusal("idempotency_conflict");
    // The sender died or is still at work, so nobody knows whether the call left. A held attempt is only looked at again,
    // so a long hold leaves one attempt behind. It never sends: that takes a new one.
    if (prior.reason !== APPROVAL_HELD) return prior.answer ?? answer(request, "uncertain");
    delete prior.snapshot;
    delete prior.waiting;
  }
  if (!matchesPlan(op)) throw new Refusal("invalid_stored_operation");
  if (request.operationKey !== op.plan.operationKey) throw new Refusal("scope_mismatch");
  const attempt: Attempt = prior ?? { request };
  if (!prior) op.attempts.push(attempt);
  const refuse = (reason: string, recoveryRef = denialOf(reason)) => {
    attempt.reason = reason;
    attempt.answer = { ...answer(request, "denied"), recoveryRef };
    return attempt.answer;
  };
  const state = receipt(op, stepId);
  if (op.plan.tag !== "planned" && op.plan.tag !== "in_progress") return refuse("operation_stopped");
  if (
    state.tag === "dispatching" ||
    state.tag === "uncertain" ||
    state.tag === "reconciling" ||
    state.tag === "observed"
  ) {
    attempt.answer = answer(request, state.tag === "observed" ? "observed" : "uncertain");
    return attempt.answer;
  }
  if (state.tag !== "proposed") return refuse("at_limit");
  const planStep = required(
    op.proposal.steps.find((s) => s.stepId === stepId),
    "unknown_step",
  );
  if (planStep.dependsOn.some((id) => receipt(op, id).tag !== "verified"))
    throw new Refusal("dependencies_not_verified");
  const planned = step(op, stepId);
  if (!key) return refuse("approval_not_usable");
  const resolved = await resolveNow(tx, op);
  const { mirror = null, ...source } = resolved ?? {};
  const problem = resolved && sourceProblem(deps, resolved);
  const sameSource = resolved && !problem && isDeepStrictEqual(op.source, source);
  let waiting: string | null = null;
  let failure: Attempt["waiting"];
  // A lost write or an existing queue entry can have landed even if a rerun is red.
  if (sameSource && planned.action === "merge" && !op.queued && !op.observations.some((o) => o.stepId === stepId)) {
    const { repo, headRevision, requiredChecks } = op.source;
    const read = await deps.host.getChecks(repo, headRevision, requiredChecks).catch(() => null);
    if (!read?.ok) waiting = HOST_UNREADABLE;
    else {
      if (read.value.headSha !== headRevision) return refuse("final_check_condition_unmet");
      const checkedAtMs = deps.clock.now();
      const at = new Date(checkedAtMs).toISOString();
      noteFailure(op, read.value, at);
      waiting = waitingFor(op, read.value, at);
      const poll = { checkedAtMs, checks_on_head: { status: "known" as const, checks: read.value } };
      if (waiting) attempt.waiting = poll;
      else if (read.value.overall === "failed") failure = poll;
    }
  }
  if (resolved && sameSource && !waiting) {
    if (planned.action === "merge" && op.viaQueue === undefined) {
      const rule = await deps.host.mergeRule(op.source.repo, op.source.baseBranch).catch(() => null);
      const needed = rule?.ok ? rule.value.requiresMergeQueue : false;
      if (!rule || (rule.ok ? typeof needed === "object" && unknownForNow(needed) : unreadForNow(rule, [])))
        return wait(attempt, HOST_UNREADABLE);
      op.viaQueue = needed === true;
    }
    attempt.snapshot = await inspect(
      deps,
      op.proposal,
      planStep,
      resolved,
      op.verifiedPrNumber ?? resolved.openPr,
      undefined,
      failure,
    );
    noteFailed(op, attempt.snapshot);
  }

  const fresh = attempt.snapshot && (await queuePushFacts(deps, op.source, attempt.snapshot));
  const current = fresh ?? undefined;
  const grant = await tx.lockApproval(key.approvalId);
  if (grant?.state.tag === "voided" && grant.state.cause === "revoked" && op.approvalId === undefined)
    return refuse("approval_not_usable", APPROVAL_WITHDRAWN);
  if (grant?.state.tag !== "approved") return refuse("approval_not_usable");
  if (op.approvalId !== undefined && op.approvalId !== key.approvalId) return refuse("scope_mismatch");
  if (grant.bindingDigest !== op.bindingDigest) {
    invalidate(grant, "digest_changed");
    return refuse("digest_changed");
  }
  if (!covers(op, grant, attempt)) return refuse("scope_mismatch");
  const merged = current !== undefined && hasMerged(op, planned, current);
  // An old approval can prove an earlier write, but cannot authorize a new one without its original checks.
  if (!merged && op.bindingDigest !== bindingOf(op.source, op.steps)) {
    invalidate(grant, "digest_changed");
    return refuse("digest_changed", op.plan.tag === "planned" ? APPROVAL_WITHDRAWN : APPROVAL_OUTDATED);
  }
  if (resolved && !sameSource) {
    invalidate(grant, "target_changed");
    return refuse(problem ?? "source_changed");
  }
  const readable = current && (!unread(current, op) || targetChanged(op, planned, current));
  const access = merged ? forDone(grant) : await tx.access(request, (current ?? planned).decision);
  const { identity, access: right, revocationClear, approverEligible } = access;
  const onlyApprover = identity === "valid" && right === "allow" && revocationClear && !approverEligible;
  const stops = access.policyRevision !== grant.state.scope.policyRevision || (readable && ruledOut(op, current));
  if (onlyApprover && !stops) {
    // The change is still good, so the item doesn't end. Before the first push it is simply asked about again, with the
    // reasons of now. After it no other approval can take over, so the step waits until this one counts again.
    if (op.approvalId !== undefined || op.plan.tag !== "planned") return wait(attempt, APPROVAL_HELD);
    invalidate(grant, "policy_tightened");
    return refuse("no_approver", APPROVAL_WITHDRAWN);
  }
  if (waiting) {
    if (!stops && identity === "valid" && right === "allow" && revocationClear) return wait(attempt, waiting);
    // A withdrawn right or changed policy still denies the request. A poll can never reserve it.
    const reason = check(op, attempt, grant, onlyApprover ? { ...access, approverEligible: true } : access, planned);
    return refuse(required(reason, "missing_denial"));
  }
  if (!readable && !(onlyApprover && stops)) return wait(attempt, HOST_UNREADABLE);
  // A merge that is seen to be done is adopted by a new attempt, too, whatever its checks say now.
  if (prior && (merged || !stops)) return wait(attempt, CI_PENDING);
  // The host compares only the head when it merges. So two merges at once could land on a target that one wasn't approved for.
  if (planned.action === "merge" && !merged && !stops && (await tx.otherWrite())) return wait(attempt, CI_PENDING);
  // What rules the change out counts also while its approver is missing. Otherwise it could be undone unseen.
  const redForGood = current && !awaitedChecks(op, current) && failedChecks(current);
  const { repo, baseRevision, repairsTarget } = op.source;
  const overtaken = op.viaQueue && current?.live && baseMoved(current.live, baseRevision);
  const target =
    redForGood && (!repairsTarget || overtaken)
      ? awaitedTarget(current, await deps.host.getChecks(repo, baseRevision))
      : null;
  const reason = check(
    op,
    attempt,
    grant,
    onlyApprover ? { ...access, approverEligible: true } : access,
    current ?? planned,
    target,
  );
  if (reason && current && reason === (awaitedChecks(op, current) ?? target)) return wait(attempt, reason);
  if (reason) {
    const live = current?.live;
    const moved =
      reason === "final_check_reassessment_required" &&
      live &&
      (!op.viaQueue || target === CI_BASE_FAILED) &&
      current.queuePushBase === undefined &&
      baseMoved(live, op.source.baseRevision);
    const failed = reason === "final_check_condition_unmet" && current ? failedChecks(current) : undefined;
    // A red check can end a merge before its first reservation.
    if (failed) op.approvalId = key.approvalId;
    // The item joins and goes on, and nothing else would close a merge alone that was tried before.
    if (moved && op.steps.length === 1) return rejectWrite(op, attempt, reason, BASE_MOVED);
    return refuse(reason, moved ? BASE_MOVED : failed);
  }
  const send = prepare(deps, op, planned, required(mirror, "mirror_not_on_host").path, overtaken === true);
  // A step has one use. The released one of an earlier attempt is taken again.
  const others = grant.rows.filter((r) => r.stepScopeDigest !== key.stepScopeDigest || r.state !== "released");
  grant.rows = [...others, { ...key, state: "reserved" }];
  op.approvalId = key.approvalId;
  const startedAt = deps.clock.now();
  move(op, stepId, { type: "dispatch_started", at: startedAt });
  return { send, startedAt, merged };
}

// Every other response may follow a mutation, including a rate limit.
const REJECTIONS = new Set<CodeHostError["kind"]>([
  "invalid_spec",
  "policy_violation",
  "auth_failed",
  "permission_denied",
  "not_found",
  "conflict",
  "precondition_failed",
  "unsupported",
]);

/**
 * A push is refused when its branch is no longer as expected, and a merge when the pull request is closed or the target
 * branch moved. If the step was sent before, that is most likely the first call, which landed after all. A probe tells:
 * it adopts the approved commit, and any other one goes to the owner.
 */
function landedBefore(op: BrokerOperation, stepId: string, refusal: CodeHostError) {
  if (refusal.kind === "precondition_failed" && refusal.notSent) return false;
  if (receipt(op, stepId).attempts <= 1) return false;
  const { action } = step(op, stepId);
  if (action === "merge") return reasonOf(refusal) === PR_NOT_OPEN || reasonOf(refusal) === BASE_SHA_MOVED;
  return action === "git_push" && (refusal.kind === "precondition_failed" || refusal.kind === "conflict");
}
const reasonOf = (error: CodeHostError) => (error.kind === "precondition_failed" ? error.reason : undefined);

/** The connector's own reasons. They came before anything was sent, so such an attempt isn't counted. */
const NOT_SENT: ReadonlySet<string> = new Set([HOST_UNREADABLE, CHECKS_NOT_GREEN, CHECKS_CHANGED]);

/** Whether the connector itself refused, because the pull request or its target is no longer as approved. */
function outdated(error: CodeHostError) {
  const reason = reasonOf(error);
  return reason !== undefined && (NOT_SENT.has(reason) || [PR_NOT_OPEN, PR_CHANGED, HEAD_SHA_MOVED].includes(reason));
}

/** Something can fail to be read, or a check can register, between the final check and the write. So look once more. */
async function readAgain(
  deps: BrokerDependencies,
  tx: BrokerTransaction,
  op: BrokerOperation,
  attempt: Attempt,
  error: CodeHostError,
): Promise<{ awaited?: string; failed?: Snapshot; moved?: boolean; landed?: boolean }> {
  const { stepId } = attempt.request;
  if (error.kind !== "precondition_failed" || error.reason === undefined) return {};
  if (!NOT_SENT.has(error.reason) && error.reason !== HOST_REFUSED_MERGE) return {};
  attempt.refusal = { reason: error.reason };
  const planStep = required(
    op.proposal.steps.find((s) => s.stepId === stepId),
    "unknown_step",
  );
  const resolved = await resolveNow(tx, op);
  if (!resolved) return { awaited: HOST_UNREADABLE };
  const { mirror, ...source } = resolved;
  if (sourceProblem(deps, resolved) || !isDeepStrictEqual(source, op.source)) return {};
  const prNumber = op.verifiedPrNumber ?? op.source.openPr;
  const current = await inspect(deps, op.proposal, planStep, resolved, prNumber);
  attempt.refusal.snapshot = current;
  noteFailed(op, current);
  const planned = step(op, stepId);
  // The host refuses a merge that an earlier call did after all.
  if (hasMerged(op, planned, current)) return receipt(op, stepId).attempts > 1 ? { landed: true } : {};
  const fresh = await queuePushFacts(deps, op.source, current);
  return fresh ? afterRefusal(op, planned, fresh, error.reason, error.checks) : { awaited: HOST_UNREADABLE };
}

/** No connector error means the broker stopped the call before send. */
function release(op: BrokerOperation, attempt: Attempt, grant: BrokerApproval, error: CodeHostError | null) {
  settleInvocation(grant, attempt, false);
  const local =
    error === null || (error.kind === "precondition_failed" && (error.notSent || NOT_SENT.has(error.reason ?? "")));
  move(op, attempt.request.stepId, { type: local ? "call_never_left" : "call_failed_definitely" });
}

function rejectWrite(op: BrokerOperation, attempt: Attempt, reason: string, recoveryRef?: string) {
  attempt.reason = reason;
  // Preserve the receipt proving non-mutation for the release. Stop retries at the operation level.
  if (op.plan.tag === "in_progress") {
    const stopped = operationTransition(op.plan, { type: "step_denied" });
    if (!stopped.ok) throw new Refusal(stopped.error.rejected);
    op.plan = stopped.value.state;
  }
  attempt.answer = answer(attempt.request, "denied");
  if (recoveryRef) attempt.answer.recoveryRef = recoveryRef;
  return attempt.answer;
}

function succeed(op: BrokerOperation, attempt: Attempt, grant: BrokerApproval) {
  settleInvocation(grant, attempt, true);
  move(op, attempt.request.stepId, { type: "call_succeeded" });
  attempt.answer = answer(attempt.request, "observed");
  return attempt.answer;
}

/** Whether the step still waits for this attempt. Once its use was settled, a newer attempt may hold the step. */
function inFlight(op: BrokerOperation, attempt: Attempt) {
  return receipt(op, attempt.request.stepId).tag === "dispatching" && attempt.authorization?.tag === "authorized";
}

function recordedAttempt(op: BrokerOperation, request: StepDispatchRequest) {
  return required(
    op.attempts.find((a) => a.request.dispatchAttemptId === request.dispatchAttemptId),
    "unknown_attempt",
  );
}

/** A released reservation cannot stop GitHub. Repeat the read and removal even on replay of the same answer. */
async function dequeue(deps: BrokerDependencies, op: BrokerOperation) {
  const target = { repo: op.source.repo, prNumber: required(op.verifiedPrNumber, "missing_pr_proof") };
  const read = await deps.host.readQueue(target);
  if (!read.ok) throw new Error("Cannot verify the merge queue");
  if (read.value.status !== "waiting") return;
  const removed = await deps.host.dequeuePr({ ...target, entryId: read.value.entry.id });
  if (!removed.ok || removed.value.status === "waiting")
    throw new Error("Cannot remove the pull request from the merge queue");
}

export async function dispatch(deps: BrokerDependencies, request: StepDispatchRequest): Promise<StepDisposition> {
  const { operationId, stepId } = request;
  const { reserved, queue } = await deps.store.transaction(operationId, async (tx) => {
    const reserved = await reserve(deps, tx, request);
    const op = operation(tx, request);
    const own =
      op.approvalId === request.approval?.approvalId &&
      op.attempts.at(-1)?.request.dispatchAttemptId === request.dispatchAttemptId;
    return { reserved, queue: op.viaQueue && own && step(op, stepId).action === "merge" ? op : null };
  });
  /** After a no, the item can go on with other work or wait for its approver. The sweep covers one that ends. */
  const stop = async (reply: StepDisposition) => {
    if (queue && (reply.receiptState === "denied" || reply.recoveryRef === APPROVAL_HELD)) await dequeue(deps, queue);
    return reply;
  };
  if (!("send" in reserved)) return stop(reserved);
  const { send, startedAt, merged } = reserved;
  let until: string | null = null;
  const isOver = () => until !== null && deps.clock.now() >= Date.parse(until);

  const key = required(request.approval, "missing_approval");
  const stopped = await deps.store.transaction(operationId, async (tx) => {
    const op = operation(tx, request);
    const attempt = recordedAttempt(op, request);
    if (!inFlight(op, attempt)) return attempt.answer ?? answer(request, "uncertain");
    const grant = required(await tx.lockApproval(key.approvalId), "missing_approval");
    required(reservation(grant, attempt), "missing_reservation");
    if (grant.state.tag !== "approved" || grant.bindingDigest !== op.bindingDigest || !covers(op, grant, attempt)) {
      release(op, attempt, grant, null);
      return rejectWrite(op, attempt, "approval_not_usable", APPROVAL_OUTDATED);
    }
    // The answer to an earlier attempt came after its use was released. This use stands for that write.
    if (answered(op, stepId)) return succeed(op, attempt, grant);
    // An ask can lie in the queue until the time that the owner was told is over. That says nothing about a merge that is done.
    until = merged ? null : await tx.waitsUntil(request.scope);
    if (isOver()) {
      release(op, attempt, grant, null);
      return wait(attempt, CI_PENDING);
    }
    return null;
  });
  if (stopped) return stop(stopped);

  let result: Awaited<ReturnType<Send>> | undefined;
  // A sender that was held up must not act once its absence may count as proof.
  const late = deps.clock.now() - startedAt > CALL_LEAVES_WITHIN_MS || isOver();
  try {
    if (!late && !merged) result = await send();
  } catch {
    // Even a synchronous connector exception can hide a successful write.
  }
  return deps.store.transaction(operationId, async (tx) => {
    const op = operation(tx, request);
    const attempt = recordedAttempt(op, request);
    // A success is kept even when a probe came first: a write that was answered is never repeated.
    if (typeof result === "object" && "ok" in result && result.ok && result.value !== null)
      attempt.receipt = result.value;
    if (!inFlight(op, attempt)) return attempt.answer ?? answer(request, "uncertain");
    if (typeof result === "string") {
      const grant = required(await tx.lockApproval(key.approvalId), "missing_approval");
      release(op, attempt, grant, null);
      if (result === HOST_UNREADABLE || result === CI_PENDING) return wait(attempt, result);
      if (result === IN_MERGE_QUEUE) {
        op.queued = true;
        return wait(attempt, result);
      }
      if (result === BASE_MOVED) invalidate(grant, "target_changed");
      return rejectWrite(op, attempt, "removed", result === BASE_MOVED ? result : undefined);
    }
    /** The released use is free again. Recheck authority without replacing the allowed check. */
    const denyFailed = async (grant: BrokerApproval, current: Snapshot, tested?: ChecksSummary) => {
      const access = await tx.access(request, current.decision);
      const recheck: Attempt = { request };
      const reason = required(check(op, recheck, grant, access, current, null, !!tested), "missing_denial");
      if (recheck.check) required(attempt.refusal, "missing_refusal").check = recheck.check;
      attempt.reason = reason;
      const failed = tested ? (tested.awaited ?? CI_FAILED) : failedChecks(current);
      const failure = reason === "final_check_condition_unmet" ? failed : undefined;
      attempt.answer = { ...answer(request, "denied"), recoveryRef: failure ?? denialOf(reason) };
      return attempt.answer;
    };
    if (result && "tested" in result) {
      const { tested } = result;
      const snapshot = required(attempt.snapshot, "missing_snapshot");
      const grant = required(await tx.lockApproval(key.approvalId), "missing_approval");
      release(op, attempt, grant, null);
      if (grant.state.tag !== "approved") return rejectWrite(op, attempt, "failed_checks", APPROVAL_OUTDATED);
      attempt.refusal = { reason: "failed_checks", snapshot, tested };
      return denyFailed(grant, snapshot, tested);
    }
    /** Only a probe can tell what became of the call. */
    const unclear = (reason: string) => {
      attempt.reason = reason;
      move(op, stepId, { type: "call_ambiguous" });
      attempt.answer = answer(request, "uncertain");
      return attempt.answer;
    };
    if (!result || (!result.ok && (!REJECTIONS.has(result.error.kind) || landedBefore(op, stepId, result.error)))) {
      return unclear(
        result?.error.kind ?? (merged ? "already_merged" : late ? "sender_held_up" : "connector_exception"),
      );
    }
    const grant = required(await tx.lockApproval(key.approvalId), "missing_approval");
    if (!result.ok) {
      const { error } = result;
      if (error.kind === "precondition_failed" && error.checks)
        noteFailure(op, error.checks, new Date(deps.clock.now()).toISOString());
      const { awaited, failed, moved, landed } = await readAgain(deps, tx, op, attempt, error);
      if (landed) return unclear("already_merged");
      release(op, attempt, grant, error);
      if (moved || reasonOf(error) === BASE_SHA_MOVED) {
        invalidate(grant, "target_changed");
        return rejectWrite(op, attempt, error.kind, BASE_MOVED);
      }
      if (grant.state.tag !== "approved" || grant.bindingDigest !== op.bindingDigest || !covers(op, grant, attempt))
        return rejectWrite(op, attempt, error.kind, APPROVAL_OUTDATED);
      if (!awaited && !failed)
        return rejectWrite(op, attempt, error.kind, outdated(error) ? APPROVAL_OUTDATED : undefined);
      if (receipt(op, stepId).tag === "needs_owner") {
        if (awaited === HOST_UNREADABLE || step(op, stepId).action !== "merge")
          return rejectWrite(op, attempt, error.kind);
        const reason = "ci_dispatch_exhausted";
        return rejectWrite(op, attempt, reason, reason);
      }
      if (awaited) return wait(attempt, awaited);
      return denyFailed(grant, required(failed, "missing_failure"));
    }
    return succeed(op, attempt, grant);
  });
}
