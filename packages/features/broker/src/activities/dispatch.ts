import { isDeepStrictEqual } from "node:util";
import type { StepDispatchRequest, StepDisposition } from "@acharapakha/factory-contracts";
import type { Instant } from "@acharapakha/factory-contracts/kernel";
import { operationTransition } from "@acharapakha/factory-domain/effects";
import { CALL_LEAVES_WITHIN_MS, type CodeHostError, type CodeHostResult } from "@acharapakha/factory-ports/code-host";
import { awaitedChecks, check, covers, invalidate, reservation, settleInvocation, waitRef } from "./authority.ts";
import { inspect, sourceProblem } from "./facts.ts";
import { answered, move, operation, Refusal, receipt, required, step } from "./records.ts";
import type {
  Attempt,
  BrokerApproval,
  BrokerDependencies,
  BrokerOperation,
  BrokerTransaction,
  Snapshot,
  WriteReceipt,
} from "./types.ts";

type Send = () => Promise<CodeHostResult<WriteReceipt>>;

function prepare(deps: BrokerDependencies, op: BrokerOperation, snapshot: Snapshot, mirrorPath: string): Send {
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
  if (snapshot.action === "git_push")
    return () =>
      deps.host.pushBranch({ repo, branch, headSha: headRevision, expectedOldSha: expectedOldRevision, mirrorPath });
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
      const previous = snapshot.live?.pr_state;
      if (previous?.status !== "known") throw new Refusal("unknown_pr");
      return () =>
        deps.host.updatePr({ ...pr, prNumber, expectedPreviousRepresentationDigest: previous.pr.representationDigest });
    }
    case "merge": {
      const prNumber = required(op.verifiedPrNumber, "missing_pr_proof");
      return () =>
        deps.host.mergePr({
          repo,
          prNumber,
          expectedHeadSha: headRevision,
          expectedBaseRef: baseBranch,
          expectedBaseSha: baseRevision,
          expectedPrRepresentationDigest: digest,
          mergeMethod,
          requiredChecksOnHead: requiredChecks,
        });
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

async function reserve(
  deps: BrokerDependencies,
  tx: BrokerTransaction,
  request: StepDispatchRequest,
): Promise<StepDisposition | { send: Send; startedAt: Instant }> {
  const op = operation(tx, request);
  const { stepId, dispatchAttemptId, approval: key } = request;
  const prior = op.attempts.find((a) => a.request.dispatchAttemptId === dispatchAttemptId);
  if (prior) {
    if (!isDeepStrictEqual(prior.request, request)) throw new Refusal("idempotency_conflict");
    // The sender died or is still at work, so nobody knows whether the call left.
    return prior.answer ?? answer(request, "uncertain");
  }
  if (request.operationKey !== op.plan.operationKey) throw new Refusal("scope_mismatch");
  const attempt: Attempt = { request };
  op.attempts.push(attempt);
  const refuse = (reason: string, state: "denied" | "proposed" = "denied") => {
    attempt.reason = reason;
    attempt.answer = answer(request, state);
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
  const resolved = await tx.resolve(op.proposal);
  const { mirror, ...source } = resolved;
  const problem = sourceProblem(deps, resolved);
  if (!problem && isDeepStrictEqual(op.source, source))
    attempt.snapshot = await inspect(deps, op.proposal, planStep, resolved, op.verifiedPrNumber ?? source.openPr);

  const grant = await tx.lockApproval(key.approvalId);
  if (grant?.state.tag !== "approved") return refuse("approval_not_usable");
  if (op.approvalId !== undefined && op.approvalId !== key.approvalId) return refuse("scope_mismatch");
  if (grant.bindingDigest !== op.bindingDigest) {
    invalidate(grant, "digest_changed");
    return refuse("digest_changed");
  }
  if (!covers(op, grant, attempt)) return refuse("scope_mismatch");
  if (!attempt.snapshot) {
    invalidate(grant, "target_changed");
    return refuse(problem ?? "source_changed");
  }
  const access = await tx.access(request, attempt.snapshot.decision);
  const reason = check(op, attempt, grant, access, attempt.snapshot);
  if (reason && reason === awaitedChecks(op, attempt.snapshot)) {
    attempt.answer = { ...refuse(reason, "proposed"), ...waitRef(reason) };
    return attempt.answer;
  }
  if (reason) return refuse(reason);
  const send = prepare(deps, op, planned, required(mirror, "mirror_not_on_host").path);
  // A step has one use. The released one of an earlier attempt is taken again.
  const others = grant.rows.filter((r) => r.stepScopeDigest !== key.stepScopeDigest || r.state !== "released");
  grant.rows = [...others, { ...key, state: "reserved" }];
  op.approvalId = key.approvalId;
  const startedAt = deps.clock.now();
  move(op, stepId, { type: "dispatch_started", at: startedAt });
  return { send, startedAt };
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
 * The host refuses a push whose branch is no longer as expected. If the step was sent before, that is most likely the
 * first push, which landed after all. A probe tells: it adopts the approved commit, and any other one goes to the owner.
 */
function landedBefore(op: BrokerOperation, stepId: string, refusal: CodeHostError["kind"]) {
  const { action } = step(op, stepId);
  return (
    action === "git_push" &&
    receipt(op, stepId).attempts > 1 &&
    (refusal === "precondition_failed" || refusal === "conflict")
  );
}

/**
 * A check can register between the final check and the merge, and then the host refuses. The refusal itself doesn't
 * say why, so the checks are read again: only if they are awaited now does the approval stay for another attempt.
 */
async function awaitedAfterRefusal(
  deps: BrokerDependencies,
  tx: BrokerTransaction,
  op: BrokerOperation,
  stepId: string,
) {
  if (step(op, stepId).action !== "merge") return null;
  const planStep = required(
    op.proposal.steps.find((s) => s.stepId === stepId),
    "unknown_step",
  );
  const { mirror } = await tx.resolve(op.proposal);
  if (!mirror) return null;
  const current = await inspect(deps, op.proposal, planStep, { ...op.source, mirror }, op.verifiedPrNumber);
  return awaitedChecks(op, current);
}

function rejectWrite(op: BrokerOperation, attempt: Attempt, grant: BrokerApproval, reason: string) {
  const { stepId } = attempt.request;
  attempt.reason = reason;
  settleInvocation(grant, attempt, false);
  move(op, stepId, { type: "call_failed_definitely" });
  // Preserve the receipt proving non-mutation for the release. Stop retries at the operation level.
  if (op.plan.tag === "in_progress") {
    const stopped = operationTransition(op.plan, { type: "step_denied" });
    if (!stopped.ok) throw new Refusal(stopped.error.rejected);
    op.plan = stopped.value.state;
  }
  attempt.answer = answer(attempt.request, "denied");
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

export async function dispatch(deps: BrokerDependencies, request: StepDispatchRequest): Promise<StepDisposition> {
  const { operationId, stepId } = request;
  const reserved = await deps.store.transaction(operationId, (tx) => reserve(deps, tx, request));
  if (!("send" in reserved)) return reserved;
  const { send, startedAt } = reserved;

  const key = required(request.approval, "missing_approval");
  const stopped = await deps.store.transaction(operationId, async (tx) => {
    const op = operation(tx, request);
    const attempt = recordedAttempt(op, request);
    if (!inFlight(op, attempt)) return attempt.answer ?? answer(request, "uncertain");
    const grant = required(await tx.lockApproval(key.approvalId), "missing_approval");
    required(reservation(grant, attempt), "missing_reservation");
    if (grant.state.tag !== "approved" || grant.bindingDigest !== op.bindingDigest || !covers(op, grant, attempt))
      return rejectWrite(op, attempt, grant, "approval_not_usable");
    // The answer to an earlier attempt came after its use was released. This use stands for that write.
    if (answered(op, stepId)) return succeed(op, attempt, grant);
    return null;
  });
  if (stopped) return stopped;

  let result: CodeHostResult<WriteReceipt> | undefined;
  // A sender that was held up must not act once its absence may count as proof.
  const late = deps.clock.now() - startedAt > CALL_LEAVES_WITHIN_MS;
  try {
    if (!late) result = await send();
  } catch {
    // Even a synchronous connector exception can hide a successful write.
  }
  return deps.store.transaction(operationId, async (tx) => {
    const op = operation(tx, request);
    const attempt = recordedAttempt(op, request);
    // A success is kept even when a probe came first: a write that was answered is never repeated.
    if (result?.ok) attempt.receipt = result.value;
    if (!inFlight(op, attempt)) return attempt.answer ?? answer(request, "uncertain");
    if (
      !result ||
      (!result.ok && (!REJECTIONS.has(result.error.kind) || landedBefore(op, stepId, result.error.kind)))
    ) {
      attempt.reason = result?.error.kind ?? (late ? "sender_held_up" : "connector_exception");
      move(op, stepId, { type: "call_ambiguous" });
      attempt.answer = answer(request, "uncertain");
      return attempt.answer;
    }
    const grant = required(await tx.lockApproval(key.approvalId), "missing_approval");
    if (!result.ok) {
      const { kind } = result.error;
      const awaited = kind === "precondition_failed" ? await awaitedAfterRefusal(deps, tx, op, stepId) : null;
      if (awaited === null) return rejectWrite(op, attempt, grant, kind);
      settleInvocation(grant, attempt, false);
      move(op, stepId, { type: "call_failed_definitely" });
      attempt.reason = kind;
      // Past the limit of attempts the step is with the owner.
      const again = receipt(op, stepId).tag === "proposed";
      attempt.answer = again ? { ...answer(request, "proposed"), ...waitRef(awaited) } : answer(request, "denied");
      return attempt.answer;
    }
    return succeed(op, attempt, grant);
  });
}
