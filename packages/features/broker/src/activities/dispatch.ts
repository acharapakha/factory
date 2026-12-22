import { isDeepStrictEqual } from "node:util";
import type { StepDispatchRequest, StepDisposition } from "@acharapakha/factory-contracts";
import { operationTransition } from "@acharapakha/factory-domain/effects";
import type { CodeHostError, CodeHostResult } from "@acharapakha/factory-ports/code-host";
import { check, covers, invalidate, reservation, settleInvocation } from "./authority.ts";
import { inspect, sourceProblem } from "./facts.ts";
import { move, operation, Refusal, receipt, required, step } from "./records.ts";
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
function answer(request: StepDispatchRequest, receiptState: "proposed" | "denied" | "observed"): StepDisposition {
  const { operationId, stepId, dispatchAttemptId } = request;
  return { operationId, stepId, receiptState, authStateRef: dispatchAttemptId, observationRefs: [] };
}

async function reserve(
  deps: BrokerDependencies,
  tx: BrokerTransaction,
  request: StepDispatchRequest,
): Promise<StepDisposition | Send> {
  const op = operation(tx, request);
  const { stepId, dispatchAttemptId, approval: key } = request;
  const prior = op.attempts.find((a) => a.request.dispatchAttemptId === dispatchAttemptId);
  if (prior) {
    if (!isDeepStrictEqual(prior.request, request)) throw new Refusal("idempotency_conflict");
    return prior.answer ?? answer(request, "observed");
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
    attempt.answer = answer(request, "observed");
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
  if (reason) return refuse(reason, reason === "ci_pending" ? "proposed" : "denied");
  const send = prepare(deps, op, planned, required(mirror, "mirror_not_on_host").path);
  grant.rows.push({ ...key, state: "reserved" });
  op.approvalId = key.approvalId;
  move(op, stepId, { type: "dispatch_started", at: deps.clock.now() });
  return send;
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

function recordedAttempt(op: BrokerOperation, request: StepDispatchRequest) {
  return required(
    op.attempts.find((a) => a.request.dispatchAttemptId === request.dispatchAttemptId),
    "unknown_attempt",
  );
}

export async function dispatch(deps: BrokerDependencies, request: StepDispatchRequest): Promise<StepDisposition> {
  const { operationId, stepId } = request;
  const send = await deps.store.transaction(operationId, (tx) => reserve(deps, tx, request));
  if (typeof send !== "function") return send;

  const key = required(request.approval, "missing_approval");
  const stopped = await deps.store.transaction(operationId, async (tx) => {
    const op = operation(tx, request);
    const attempt = recordedAttempt(op, request);
    if (receipt(op, stepId).tag !== "dispatching") return attempt.answer ?? answer(request, "observed");
    const grant = required(await tx.lockApproval(key.approvalId), "missing_approval");
    required(reservation(grant, attempt), "missing_reservation");
    if (grant.state.tag !== "approved" || grant.bindingDigest !== op.bindingDigest || !covers(op, grant, attempt))
      return rejectWrite(op, attempt, grant, "approval_not_usable");
    return null;
  });
  if (stopped) return stopped;

  let result: CodeHostResult<WriteReceipt> | undefined;
  try {
    result = await send();
  } catch {
    // Even a synchronous connector exception can hide a successful write.
  }
  return deps.store.transaction(operationId, async (tx) => {
    const op = operation(tx, request);
    const attempt = recordedAttempt(op, request);
    if (receipt(op, stepId).tag !== "dispatching") return attempt.answer ?? answer(request, "observed");
    if (!result || (!result.ok && !REJECTIONS.has(result.error.kind))) {
      attempt.reason = result?.error.kind ?? "connector_exception";
      move(op, stepId, { type: "call_ambiguous" });
    } else {
      const grant = required(await tx.lockApproval(key.approvalId), "missing_approval");
      if (!result.ok) return rejectWrite(op, attempt, grant, result.error.kind);
      attempt.receipt = result.value;
      settleInvocation(grant, attempt, true);
      move(op, stepId, { type: "call_succeeded" });
    }
    attempt.answer = answer(request, "observed");
    return attempt.answer;
  });
}
