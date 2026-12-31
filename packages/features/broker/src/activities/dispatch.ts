import { isDeepStrictEqual } from "node:util";
import type { StepDispatchRequest, StepDisposition } from "@acharapakha/factory-contracts";
import type { Instant } from "@acharapakha/factory-contracts/kernel";
import { operationTransition, partialState } from "@acharapakha/factory-domain/effects";
import {
  BASE_MOVED,
  baseMoved,
  CALL_LEAVES_WITHIN_MS,
  type ChecksSummary,
  CI_FAILED,
  type CodeHostError,
  type CodeHostLiveFacts,
  type CodeHostResult,
  HEAD_SHA_MOVED,
  HOST_REFUSED_MERGE,
  HOST_UNREADABLE,
  host_unreadable,
  type MergeTarget,
  PR_CHANGED,
} from "@acharapakha/factory-ports/code-host";
import { matchesPlan } from "../stored-operation.ts";
import {
  APPROVAL_HELD,
  APPROVAL_WITHDRAWN,
  awaitedChecks,
  awaitedTarget,
  CI_BASE_FAILED,
  CI_PENDING,
  check,
  covers,
  denyRerun,
  failedChecks,
  hasMerged,
  IN_MERGE_QUEUE,
  invalidate,
  noteFailure,
  reservation,
  ruledOut,
  settleInvocation,
  waitingFor,
} from "./authority.ts";
import { bindingOf, snapshotOf, sourceProblem } from "./facts.ts";
import { closeShipment } from "./probe.ts";
import { answered, move, operation, Refusal, receipt, required, step } from "./records.ts";
import type {
  Attempt,
  BrokerAccess,
  BrokerApproval,
  BrokerDependencies,
  BrokerOperation,
  BrokerTransaction,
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
  | "enqueue_unconfirmed"
>;

function prepare(
  deps: BrokerDependencies,
  op: BrokerOperation,
  snapshot: Snapshot,
  mirrorPath: string,
  observed: MergeTarget | undefined,
): Send {
  const { repo, branch, headRevision, baseBranch, expectedOldRevision, openPr, mergeMethod } = op.source;
  if (snapshot.action === "git_push") {
    // When the lease is the approved head, the normal ref probe alone proves it.
    if (expectedOldRevision === headRevision) return async () => ({ ok: true, value: null });
    return () =>
      deps.host.pushBranch({ repo, branch, headSha: headRevision, expectedOldSha: expectedOldRevision, mirrorPath });
  }
  if (snapshot.action === "merge") {
    const prNumber = required(op.verifiedPrNumber, "missing_pr_proof");
    const input = { repo, expectedHeadSha: headRevision, headRef: branch };
    if (!op.viaQueue) return () => deps.host.mergePr({ ...input, prNumber, mergeMethod });
    const { current: queue, pullRequestId, enabled } = required(observed, "missing_pr_proof");
    return async () => {
      if (queue.status === "waiting" || queue.status === "merged") return IN_MERGE_QUEUE;
      if (op.queued && queue.status === "removed") {
        if (queue.reason === "merge_conflict") return BASE_MOVED;
        if (queue.reason !== "failed_checks" || queue.groupHeadSha === null) return "removed";
        const checks = await deps.host.getChecks(repo, queue.groupHeadSha).catch(() => null);
        if (!checks?.ok || checks.value.headSha !== queue.groupHeadSha) return HOST_UNREADABLE;
        if (checks.value.overall === "pending") return CI_PENDING;
        return checks.value.overall === "failed" ? { tested: checks.value } : "removed";
      }
      if (!enabled || (op.queued && queue.status !== "not_queued")) return "removed";
      // An unclear reply can hide a successful enqueue. The next dispatch looks before trying again.
      const put = await deps.host.enqueuePr({ ...input, pullRequestId }).catch(() => null);
      if (put && (put.ok || REJECTIONS.has(put.error.kind))) return put.ok ? IN_MERGE_QUEUE : put;
      // The failure still shown is an earlier change's. It must not count as this one's if nothing was added.
      return queue.status === "removed" && queue.reason === "failed_checks" ? "enqueue_unconfirmed" : IN_MERGE_QUEUE;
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

/** Why the broker itself denied a step. */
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
): Promise<
  StepDisposition | { rerun: () => Promise<"running" | "not"> } | { send: Send; startedAt: Instant; merged: boolean }
> {
  const op = operation(tx, request);
  const { stepId, dispatchAttemptId, approval: key } = request;
  const prior = op.attempts.find((a) => a.request.dispatchAttemptId === dispatchAttemptId);
  if (prior) {
    if (!isDeepStrictEqual(prior.request, request)) throw new Refusal("idempotency_conflict");
    // The sender died or is still at work, so nobody knows whether the call left. A held attempt is only looked at again,
    // so a long hold leaves one attempt behind. It never sends: that takes a new one.
    if (prior.reason === "rerun_sending" && op.rerun) return wait(prior, op.rerun.reason);
    if (prior.reason !== APPROVAL_HELD) return prior.answer ?? answer(request, "uncertain");
    delete prior.snapshot;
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
  let observed: MergeTarget | undefined;
  if (sameSource && resolved && planned.action === "git_push") {
    const { repo, baseBranch, baseRevision } = op.source;
    const read = await deps.host.probeRef({ repo, branch: baseBranch, expectedSha: baseRevision }).catch(() => null);
    if (!read?.ok || read.result.evidence.headSha === undefined) waiting = HOST_UNREADABLE;
    else {
      const { headSha, observedAtMs } = read.result.evidence;
      attempt.snapshot = snapshotOf(deps, op.proposal, planStep, resolved, {
        checkedAtMs: observedAtMs,
        base_ref:
          headSha === null ? { status: "known", state: "absent" } : { status: "known", state: "present", sha: headSha },
        checks_on_head: { status: "not_applicable" },
        pr_state: { status: "not_applicable" },
      });
    }
  } else if (sameSource && resolved && planned.action !== "merge") {
    attempt.snapshot = snapshotOf(deps, op.proposal, planStep, resolved, null);
  } else if (sameSource && resolved && mirror) {
    const { repo, headRevision, baseRevision, previousBaseSha, baseBranch, requiredChecks } = op.source;
    const prNumber = required(op.verifiedPrNumber, "missing_pr_proof");
    // A queued or previously lost merge may already be done, even if a rerun is red.
    const recovering = op.queued || state.attempts > 0;
    const readTarget = await deps.host.readQueue({ repo, prNumber }).catch(() => null);
    if (readTarget?.ok) observed = readTarget.value;
    // A lost enqueue may never have reached the host. A retry needs fresh checks.
    const needsChecks = !op.queued || observed?.current.status === "not_queued";
    let poll: Pick<CodeHostLiveFacts, "checkedAtMs" | "checks_on_head"> | undefined;
    // A conflicting pull request may never get checks.
    if (!observed) waiting = HOST_UNREADABLE;
    else if (needsChecks && !observed.pr.conflict) {
      const read = await deps.host.getChecks(repo, headRevision, requiredChecks, baseBranch).catch(() => null);
      if (!read?.ok) waiting = HOST_UNREADABLE;
      else if (read.value.headSha !== headRevision) return refuse("final_check_condition_unmet");
      else {
        noteFailure(op, read.value);
        waiting = waitingFor(op, read.value);
        if (waiting === CI_PENDING && op.rerun) waiting = op.rerun.reason;
        poll = { checkedAtMs: deps.clock.now(), checks_on_head: { status: "known", checks: read.value } };
      }
    }
    if (!waiting || recovering) {
      if (observed) {
        const { pr, baseTip, enabled, current, publicVisibility } = observed;
        // Preserve the route of an outstanding write for its proof.
        if (!recovering || op.viaQueue === undefined) op.viaQueue = enabled;
        if (!needsChecks && !pr.conflict) {
          // No new write is permitted. Retain the head evidence for a failed queue group.
          const checked = op.attempts.findLast((a) => a.request.stepId === stepId && a.check?.result === "allowed")
            ?.snapshot?.live;
          if (checked) poll = { checkedAtMs: current.observedAtMs, checks_on_head: checked.checks_on_head };
        }
        const direct = !pr.conflict && !op.viaQueue && baseTip === baseRevision && !pr.merged;
        const includesBase = direct
          ? await deps.host.mirrorIncludes(mirror.path, baseRevision, headRevision).catch(() => null)
          : null;
        const live: NonNullable<Snapshot["live"]> = {
          checkedAtMs: poll?.checkedAtMs ?? current.observedAtMs,
          checks_on_head: poll?.checks_on_head ?? { status: "not_applicable" },
          pr_state: { status: "known", pr },
          base_ref:
            baseTip === null
              ? { status: "known", state: "absent" }
              : { status: "known", state: "present", sha: baseTip },
          ...(publicVisibility && { publicVisibility }),
          ...(includesBase !== null && {
            headIncludesBase: {
              status: "known",
              headSha: headRevision,
              baseSha: baseRevision,
              baseBranch,
              includesBase,
            },
          }),
        };
        const snapshot = snapshotOf(deps, op.proposal, planStep, resolved, live);
        if (hasMerged(op, planned, snapshot)) waiting = null;
        else if (
          direct &&
          (includesBase === null || (previousBaseSha !== baseRevision && pr.baseSha === previousBaseSha))
        )
          waiting = HOST_UNREADABLE;
        if (!waiting) attempt.snapshot = snapshot;
      } else waiting = HOST_UNREADABLE;
    }
  }

  const current = attempt.snapshot;
  const grant = await tx.lockApproval(key.approvalId, key.stepScopeDigest);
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
  const access = merged ? forDone(grant) : await tx.access(request, (current ?? planned).decision);
  const { identity, access: right, revocationClear, approverEligible } = access;
  const onlyApprover = identity === "valid" && right === "allow" && revocationClear && !approverEligible;
  const stops = access.policyRevision !== grant.state.scope.policyRevision || (current && ruledOut(op, current));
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
  if (!current && !(onlyApprover && stops)) return wait(attempt, HOST_UNREADABLE);
  // A merge that is seen to be done is adopted by a new attempt, too, whatever its checks say now.
  if (prior && (merged || !stops)) return wait(attempt, CI_PENDING);
  // The host compares only the head when it merges. So two merges at once could land on a target that one wasn't approved for.
  // A change whose own check failed goes on, as `stops` is set. It can't merge, and the target may explain its failure.
  if (planned.action === "merge" && !merged && !stops && (await tx.otherWrite())) return wait(attempt, CI_PENDING);
  // What rules the change out counts also while its approver is missing. Otherwise it could be undone unseen.
  const red = current && !awaitedChecks(op, current) && failedChecks(current);
  const { repo, branch, baseRevision, repairsTarget } = op.source;
  const overtaken = op.viaQueue && current?.live && baseMoved(current.live, baseRevision);
  const target =
    red && (!repairsTarget || overtaken) ? awaitedTarget(current, await deps.host.getChecks(repo, baseRevision)) : null;
  // Only a valid approval and an unchanged pull request can start jobs. A held attempt never sends.
  const fact = current?.live?.checks_on_head;
  const rerun =
    !prior && !onlyApprover && red && fact?.status === "known" && deps.host.rerunFailed
      ? { reason: red, checks: fact.checks, run: deps.host.rerunFailed.bind(deps.host) }
      : null;
  const reason = check(
    op,
    attempt,
    grant,
    onlyApprover ? { ...access, approverEligible: true } : access,
    current ?? planned,
    target,
    false,
    !!rerun,
  );
  if (reason === CI_FAILED && rerun) {
    if (!op.rerun) {
      op.rerun = { state: "due", reason: rerun.reason };
      return wait(attempt, rerun.reason);
    }
    const until = await tx.waitsUntil(request.scope);
    if (until !== null && deps.clock.now() >= Date.parse(until)) return wait(attempt, rerun.reason);
    const prNumber = required(op.verifiedPrNumber, "missing_pr_proof");
    if (op.rerun.state === "due") {
      op.rerun = { state: "sending", reason: rerun.reason };
      attempt.reason = "rerun_sending";
      return { rerun: () => rerun.run(repo, rerun.checks, false, branch, prNumber) };
    }
    const observeOnly = op.rerun.state === "sent" ? true : "reconcile";
    if ((await rerun.run(repo, rerun.checks, observeOnly, branch, prNumber).catch(() => "not")) === "running") {
      op.rerun.state = "sent";
      return wait(attempt, rerun.reason);
    }
    denyRerun(op, attempt);
    return refuse("final_check_condition_unmet", rerun.reason);
  }
  if (reason && current && reason === (awaitedChecks(op, current) ?? target)) return wait(attempt, reason);
  if (reason) {
    const live = current?.live;
    const moved =
      reason === "final_check_reassessment_required" &&
      live &&
      (observed?.pr.conflict ||
        ((!op.viaQueue || target === CI_BASE_FAILED) && baseMoved(live, op.source.baseRevision)));
    const failed = reason === "final_check_condition_unmet" && current ? failedChecks(current) : undefined;
    // A red check can end a merge before its first reservation.
    if (failed) op.approvalId = key.approvalId;
    // A join leaves behind the old merge or a push released before it was sent.
    if (moved && (op.steps.length === 1 || (planned.action === "git_push" && state.attempts === 0)))
      return rejectWrite(op, attempt, reason, BASE_MOVED);
    return refuse(reason, moved ? BASE_MOVED : failed);
  }
  const send = prepare(deps, op, planned, required(mirror, "mirror_not_on_host").path, observed);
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

/** After a proved absence, a late write can still win the lease or close the pull request. */
function landedBefore(op: BrokerOperation, stepId: string, error: CodeHostError) {
  if (receipt(op, stepId).attempts <= 1) return false;
  const { action } = step(op, stepId);
  if (error.kind === "conflict") return action === "git_push" || action === "merge" || action === "open_pr";
  if (error.kind !== "precondition_failed" || error.notSent) return false;
  return action === "git_push" || (action === "merge" && error.reason === HOST_REFUSED_MERGE);
}

// Only fixed diagnostics can cross the workflow boundary. Never relay response bodies or Git output.
function refusalReason(error: CodeHostError) {
  if (error.kind === "conflict" && error.reason === "pr_already_exists") return error.reason;
  if (error.kind === "precondition_failed") {
    switch (error.reason) {
      case HEAD_SHA_MOVED:
      case HOST_REFUSED_MERGE:
      case PR_CHANGED:
      case "remote_rejected":
      case "non_fast_forward":
      case "github_refused_write":
        return error.reason;
      case "Stale ref lease":
        return "stale_lease";
    }
  }
  return error.kind;
}

/** No connector error means the broker stopped the call before send. */
function release(op: BrokerOperation, attempt: Attempt, grant: BrokerApproval, error: CodeHostError | null) {
  settleInvocation(grant, attempt, false);
  const local =
    error === null || (error.kind === "precondition_failed" && (error.notSent || error.reason === HOST_UNREADABLE));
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
  if (read.value.current.status !== "waiting") return;
  const removed = await deps.host.dequeuePr({ ...target, entryId: read.value.current.entry.id });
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
    // A definitive pre-send refusal can close a partial shipment only for its own approval, with no earlier call in doubt.
    if (
      own &&
      "receiptState" in reserved &&
      reserved.receiptState === "denied" &&
      (op.plan.tag === "in_progress" || op.plan.tag === "needs_owner") &&
      (step(op, stepId).action === "open_pr" || step(op, stepId).action === "update_pr") &&
      !partialState(op.plan.steps).unresolved.length &&
      receipt(op, stepId).attempts === 0 &&
      !op.attempts.some((a) => a.request.stepId === stepId && (a.receipt || a.check?.result === "allowed"))
    )
      await closeShipment(tx, op, request.dispatchAttemptId);
    return {
      reserved,
      queue:
        op.viaQueue &&
        (op.queued ||
          op.observations.some((o) => o.stepId === stepId) ||
          op.attempts.some(
            (a) =>
              a.request.stepId === stepId &&
              a.check?.result === "allowed" &&
              a.request.dispatchAttemptId !== request.dispatchAttemptId,
          )) &&
        own &&
        step(op, stepId).action === "merge"
          ? op
          : null,
    };
  });
  /** After a no, the item can go on with other work or wait for its approver. The sweep covers one that ends. */
  const stop = async (reply: StepDisposition) => {
    if (queue && (reply.receiptState === "denied" || reply.recoveryRef === APPROVAL_HELD)) await dequeue(deps, queue);
    return reply;
  };
  if ("rerun" in reserved) {
    // The failed checks and the claim to send are durable before the POST.
    const result = await reserved.rerun().catch(() => "not");
    const reply = await deps.store.transaction(operationId, async (tx) => {
      const op = operation(tx, request);
      const attempt = recordedAttempt(op, request);
      if (attempt.answer) return attempt.answer;
      const rerun = required(op.rerun, "missing_rerun");
      if (result === "running") {
        rerun.state = "sent";
        return wait(attempt, rerun.reason);
      }
      denyRerun(op, attempt);
      attempt.answer = { ...answer(request, "denied"), recoveryRef: rerun.reason };
      return attempt.answer;
    });
    return stop(reply);
  }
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
      if (result === IN_MERGE_QUEUE || result === "enqueue_unconfirmed") {
        if (result === IN_MERGE_QUEUE) op.queued = true;
        return wait(attempt, IN_MERGE_QUEUE);
      }
      if (result === BASE_MOVED) invalidate(grant, "target_changed");
      return rejectWrite(op, attempt, "removed", result === BASE_MOVED ? result : "operation_refused:removed");
    }
    if (result && "tested" in result) {
      const { tested } = result;
      const snapshot = required(attempt.snapshot, "missing_snapshot");
      const grant = required(await tx.lockApproval(key.approvalId), "missing_approval");
      release(op, attempt, grant, null);
      if (grant.state.tag !== "approved") return rejectWrite(op, attempt, "failed_checks", APPROVAL_OUTDATED);
      attempt.refusal = { reason: "failed_checks", snapshot, tested };
      const access = await tx.access(request, snapshot.decision);
      const recheck: Attempt = { request };
      const reason = required(check(op, recheck, grant, access, snapshot, null, true), "missing_denial");
      if (recheck.check) attempt.refusal.check = recheck.check;
      attempt.reason = reason;
      const recoveryRef = reason === "final_check_condition_unmet" ? (tested.awaited ?? CI_FAILED) : denialOf(reason);
      attempt.answer = { ...answer(request, "denied"), recoveryRef };
      return attempt.answer;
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
      release(op, attempt, grant, error);
      if (error.kind === "precondition_failed" && error.reason === HOST_UNREADABLE)
        return wait(attempt, HOST_UNREADABLE);
      const reason = refusalReason(error);
      attempt.refusal = { reason };
      return rejectWrite(op, attempt, error.kind, `operation_refused:${reason}`);
    }
    return succeed(op, attempt, grant);
  });
}
