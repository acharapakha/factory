import { isDeepStrictEqual } from "node:util";
import type { StepDispatchRequest, StepDisposition } from "@acharapakha/factory-contracts";
import type { CodeHostResult } from "@acharapakha/factory-ports/code-host";
import { check, covers, invalidate, settleInvocation } from "./authority.ts";
import { inspect, sourceProblem } from "./facts.ts";
import { disposition, move, operation, receipt, required, step } from "./records.ts";
import type {
  Attempt,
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
      if (previous?.status !== "known") throw new Error("unknown_pr");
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

async function reserve(
  deps: BrokerDependencies,
  tx: BrokerTransaction,
  request: StepDispatchRequest,
): Promise<StepDisposition | Send> {
  const op = operation(tx, request);
  const { stepId, dispatchAttemptId, approval: key } = request;
  const planned = step(op, stepId);
  if (request.operationKey !== op.plan.operationKey) throw new Error("scope_mismatch");
  const prior = op.attempts.find((a) => a.request.dispatchAttemptId === dispatchAttemptId);
  if (prior) {
    if (!isDeepStrictEqual(prior.request, request)) throw new Error("idempotency_conflict");
    return prior.answer ?? disposition(op, stepId);
  }
  const attempt: Attempt = { request };
  const refuse = (reason: string, state: "denied" | "proposed" = "denied") => {
    attempt.reason = reason;
    attempt.answer = { ...disposition(op, stepId), receiptState: state, authStateRef: dispatchAttemptId };
    return attempt.answer;
  };
  const state = receipt(op, stepId);
  if (state.tag === "dispatching" || state.tag === "uncertain" || state.tag === "reconciling")
    return disposition(op, stepId);
  op.attempts.push(attempt);
  if (state.tag !== "proposed") return refuse("at_limit");
  const planStep = required(
    op.proposal.steps.find((s) => s.stepId === stepId),
    "unknown_step",
  );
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
  grant.rows = grant.rows.filter((r) => r.approvalId !== key.approvalId || r.stepScopeDigest !== key.stepScopeDigest);
  grant.rows.push({ ...key, state: "reserved" });
  op.approvalId = key.approvalId;
  move(op, stepId, { type: "dispatch_started", at: deps.clock.now() });
  return send;
}

export async function dispatch(deps: BrokerDependencies, request: StepDispatchRequest): Promise<StepDisposition> {
  const { operationId, stepId, dispatchAttemptId } = request;
  const send = await deps.store.transaction(operationId, (tx) => reserve(deps, tx, request));
  if (typeof send !== "function") return send;

  // A thrown error may hide a successful write. Leave the reservation intact.
  const result = await send().catch(() => null);
  return deps.store.transaction(operationId, async (tx) => {
    const op = operation(tx, request);
    const attempt = required(
      op.attempts.find((a) => a.request.dispatchAttemptId === dispatchAttemptId),
      "unknown_attempt",
    );
    if (receipt(op, stepId).tag !== "dispatching") return disposition(op, stepId);
    if (result?.ok) attempt.receipt = result.value;
    else attempt.reason = result?.error.kind ?? "connector_exception";
    if (!result || (!result.ok && (result.error.kind === "ambiguous" || result.error.kind === "unavailable"))) {
      move(op, stepId, { type: "call_ambiguous" });
    } else {
      const key = required(request.approval, "missing_approval");
      const grant = required(await tx.lockApproval(key.approvalId), "missing_approval");
      settleInvocation(grant, attempt, result.ok);
      move(op, stepId, { type: result.ok ? "call_succeeded" : "call_failed_definitely" });
    }
    attempt.answer = { ...disposition(op, stepId), authStateRef: dispatchAttemptId };
    return attempt.answer;
  });
}
