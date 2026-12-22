import { randomUUID } from "node:crypto";
import type { ProbeFailure, ProbeResult, StepProbeRequest, StepReconciliation } from "@acharapakha/factory-contracts";
import { classifyProbe } from "@acharapakha/factory-domain/effects";
import type { CodeHostProbeObservation, CodeHostProbeOutcome } from "@acharapakha/factory-ports/code-host";
import { settleInvocation } from "./authority.ts";
import { listed } from "./facts.ts";
import { disposition, move, operation, receipt, required, step } from "./records.ts";
import type { BrokerDependencies, BrokerOperation, Observation } from "./types.ts";

function observe(deps: BrokerDependencies, op: BrokerOperation, stepId: string): Promise<CodeHostProbeOutcome> {
  const snapshot = step(op, stepId);
  const { repo, branch, headRevision, baseBranch, baseRevision, mergeMethod, openPr } = op.source;
  if (!listed(deps, op.source) || snapshot.destination.connectorInstanceId !== deps.connectorInstanceId)
    throw new Error("repository_not_allowed");
  if (snapshot.action === "git_push") return deps.host.probeRef({ repo, branch, expectedSha: headRevision });
  const { digest } = required(snapshot.rendered, "missing_render");
  if (snapshot.action === "merge")
    return deps.host.probeMerge({
      repo,
      prNumber: required(op.verifiedPrNumber, "missing_pr_proof"),
      expectedHeadSha: headRevision,
      expectedBaseRef: baseBranch,
      expectedBaseSha: baseRevision,
      expectedPrRepresentationDigest: digest,
      mergeMethod,
    });
  return deps.host.probePr({
    repo,
    head: branch,
    base: baseBranch,
    expectedHeadSha: headRevision,
    expectedRepresentationDigest: digest,
    ...(snapshot.action === "open_pr" ? { operationId: op.operationId } : { prNumber: required(openPr, "missing_pr") }),
  });
}

// Connector IDs are repository coordinates. Only a bound observation can prove an opaque target reference.
function matches(
  op: BrokerOperation,
  stepId: string,
  match: Extract<CodeHostProbeObservation, { variant: "present_matching" }>,
) {
  const { repo, branch, headRevision, baseBranch, baseRevision, openPr } = op.source;
  const { action, rendered } = step(op, stepId);
  const { evidence: e, targetId } = match;
  if (e.headSha !== headRevision) return false;
  if (action === "git_push")
    return e.probe === "ref_equals_sha" && e.branch === branch && targetId === `refs/heads/${branch}`;
  if (
    !e.prNumber ||
    !Number.isSafeInteger(e.prNumber) ||
    e.prNumber < 1 ||
    targetId !== `${repo.owner}/${repo.name}#${e.prNumber}` ||
    e.baseRef !== baseBranch ||
    e.representationDigest !== rendered?.digest
  )
    return false;
  const written = op.attempts.findLast((a) => a.request.stepId === stepId && a.receipt)?.receipt;
  if (written && "prNumber" in written && written.prNumber !== e.prNumber) return false;
  if (action === "merge")
    return (
      e.probe === "pr_merged_at_sha" &&
      e.prNumber === op.verifiedPrNumber &&
      e.merged &&
      (!written || ("mergeCommitSha" in written && written.mergeCommitSha === e.mergeCommitSha)) &&
      e.firstParentSha === baseRevision
    );
  if (action === "update_pr") return e.probe === "pr_matches_digest" && e.prNumber === openPr;
  return e.probe === "pr_exists_matching";
}

function wire(
  op: BrokerOperation,
  stepId: string,
  ref: string,
  outcome: CodeHostProbeOutcome,
): ProbeResult | ProbeFailure {
  if (!outcome.ok) return { code: outcome.failure.code, retryable: outcome.failure.retryable, observationRef: ref };
  const { result } = outcome;
  const { targetRef } = step(op, stepId).destination;
  switch (result.variant) {
    case "absent":
      return {
        variant: "absent",
        authoritative: false,
        observedAt: new Date(result.observedAt).toISOString(),
        evidenceRef: ref,
      };
    case "present_conflicting":
      return { variant: "present_conflicting", targetRef, differenceRef: ref };
    case "present_matching":
      return matches(op, stepId, result)
        ? { variant: "present_matching", targetRef, evidenceRef: ref }
        : { code: "probe_target_mismatch", retryable: false, observationRef: ref };
  }
}

function verify(op: BrokerOperation, observation: Observation) {
  const { stepId } = observation;
  move(op, stepId, { type: "probe_present_matching" });
  const action = step(op, stepId).action;
  if (action === "open_pr" || action === "update_pr")
    op.verifiedPrNumber = required(observation.observation?.evidence.prNumber, "missing_pr_proof");
}

export function probe(deps: BrokerDependencies, input: StepProbeRequest) {
  const { operationId, stepId } = input;
  return deps.store.transaction(operationId, async (tx) => {
    const op = operation(tx, input);
    const previous = op.observations.findLast((o) => o.stepId === stepId);
    const state = receipt(op, stepId);
    if (state.tag === "verified" || state.tag === "needs_owner" || previous?.reconcileAttempt)
      return required(previous, "no_probe").result;
    // The writer may have died before recording either success or ambiguity.
    if (state.tag === "dispatching") move(op, stepId, { type: "call_ambiguous" });
    if (receipt(op, stepId).tag === "uncertain") move(op, stepId, { type: "reconcile_started" });
    const current = receipt(op, stepId);
    if (current.tag !== "observed" && current.tag !== "reconciling") throw new Error("step_not_dispatched");
    if (input.from === "observed" && current.tag === "reconciling" && current.invocation === "reserved")
      throw new Error("reconciliation_required");
    const outcome = await observe(deps, op, stepId).catch(() => null);
    const ref = randomUUID();
    const result = outcome
      ? wire(op, stepId, ref, outcome)
      : { code: "probe_unavailable", retryable: true, observationRef: ref };
    const observation: Observation = { stepId, ref, result, ...(outcome?.ok ? { observation: outcome.result } : {}) };
    op.observations.push(observation);
    const at = deps.clock.now();
    const type = classifyProbe(
      result,
      { absenceAuthoritativeAfter: "never" },
      { lastDispatchAt: current.lastDispatchAt, observedAt: at },
    );
    if (type === "probe_present_matching") {
      // A retry can still say observed after an earlier inconclusive reply was lost.
      if (input.from === "reconciling")
        observation.reconcileAttempt = current.tag === "reconciling" ? current.missedProbes + 1 : 1;
      else verify(op, observation);
    } else if (type === "probe_present_conflicting") move(op, stepId, { type });
    else move(op, stepId, { type, at });
    return result;
  });
}

export function reconcile(deps: BrokerDependencies, input: StepReconciliation) {
  return deps.store.transaction(input.operationId, async (tx) => {
    if (input.variant !== "probe") throw new Error("owner_reconciliation_unsupported");
    const { stepId } = input;
    const op = operation(tx, input);
    const proof = op.observations.findLast((o) => o.stepId === stepId);
    if (
      !proof ||
      proof.ref !== input.probeEvidenceRef ||
      proof.reconcileAttempt !== input.reconcileAttempt ||
      !("variant" in proof.result) ||
      proof.result.variant !== "present_matching"
    )
      throw new Error("probe_evidence_mismatch");
    const current = receipt(op, stepId);
    if (current.tag === "verified") return disposition(op, stepId);
    if (current.tag === "reconciling" && current.invocation === "reserved") {
      const attempt = required(
        op.attempts.findLast((a) => a.request.stepId === stepId && a.authorization?.tag === "authorized"),
        "missing_attempt",
      );
      const key = required(attempt.request.approval, "missing_approval");
      const grant = required(await tx.lockApproval(key.approvalId), "missing_approval");
      settleInvocation(grant, attempt, true);
    }
    verify(op, proof);
    return disposition(op, stepId);
  });
}
