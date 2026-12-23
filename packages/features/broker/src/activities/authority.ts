import { isDeepStrictEqual } from "node:util";
import type { ApprovalStepScope, FinalCheck } from "@acharapakha/factory-contracts";
import { verifyApprovalScopeDigest } from "@acharapakha/factory-contracts/digest";
import {
  type ApprovalEvent,
  type AuthorizationEvent,
  type AuthorizationState,
  approval,
  approvalValid,
  authorize,
  finalCheckEvent,
  receiveRequest,
  type VoidCause,
  widerReach,
} from "@acharapakha/factory-domain/policy";
import { move, Refusal, receipt, required, step } from "./records.ts";
import type { Attempt, BrokerAccess, BrokerApproval, BrokerOperation, Snapshot } from "./types.ts";

function advance(state: AuthorizationState, event: AuthorizationEvent) {
  const result = authorize(state, event);
  if (!result.ok) throw new Refusal(result.error.rejected);
  return result.value.state;
}

function change(grant: BrokerApproval, event: ApprovalEvent) {
  const result = approval(grant.state, event);
  if (!result.ok) throw new Refusal(result.error.rejected);
  grant.state = result.value.state;
  grant.notifications.push(...result.value.effects);
}

export function invalidate(grant: BrokerApproval, cause: VoidCause) {
  if (grant.state.tag === "approved") change(grant, { type: cause });
}

export function covers(op: BrokerOperation, grant: BrokerApproval, attempt: Attempt) {
  const { scope } = grant.state;
  const request = attempt.request;
  if (
    scope.kind !== "gate" ||
    scope.riskTier !== "T3" ||
    scope.approvalId !== request.approval?.approvalId ||
    scope.steps.length !== op.steps.length ||
    !verifyApprovalScopeDigest(scope)
  )
    return false;
  const entry = scope.steps.find((s) => s.stepId === request.stepId);
  return (
    entry &&
    entry.stepScopeDigest === request.approval.stepScopeDigest &&
    scope.steps.every((s, i) => {
      const expected = op.steps[i]?.facts;
      return expected !== undefined && matches(s, expected) && s.evidenceDigest === scope.evidenceDigest;
    })
  );
}

function matches(entry: ApprovalStepScope, facts: Snapshot["facts"]) {
  const { stepScopeDigest, maximumInvocations, evidenceDigest, ...approved } = entry;
  const { observedAt, checks, branchHead, headIncludesBase, ...planned } = facts;
  return isDeepStrictEqual(approved, planned);
}

function targetMatches(op: BrokerOperation, planned: Snapshot, current: Snapshot) {
  const { source } = op;
  const { live, action, facts } = current;
  if (
    live?.repo_visibility.status !== "known" ||
    live.repo_visibility.defaultBranch === source.branch ||
    live.ref_state.status !== "known" ||
    facts.headIncludesBase !== true ||
    !isDeepStrictEqual(facts.targetRef, planned.facts.targetRef)
  )
    return false;
  if (action === "git_push") {
    // An earlier push can land after its absence was proved. The host then refuses this one, and a probe adopts that one.
    const landed = receipt(op, planned.facts.stepId).attempts > 0 && facts.branchHead === source.headRevision;
    const expected = landed ? source.headRevision : source.expectedOldRevision;
    if ((facts.branchHead ?? null) !== expected) return false;
    if (source.openPr === null) return true;
    if (live.pr_state.status !== "known" || planned.live?.pr_state.status !== "known") return false;
    const { pr } = live.pr_state;
    return (
      pr.prNumber === source.openPr &&
      pr.state === "open" &&
      !pr.merged &&
      pr.headRef === source.branch &&
      pr.headSha === expected &&
      pr.baseRef === source.baseBranch &&
      pr.baseSha === source.baseRevision &&
      pr.representationDigest === planned.live.pr_state.pr.representationDigest
    );
  }
  if (facts.branchHead !== source.headRevision) return false;
  if (action === "open_pr") return live.pr_state.status === "not_applicable";
  if (live.pr_state.status !== "known") return false;
  const { pr } = live.pr_state;
  if (
    pr.state !== "open" ||
    pr.merged ||
    pr.headRef !== source.branch ||
    pr.headSha !== source.headRevision ||
    pr.baseRef !== source.baseBranch ||
    pr.baseSha !== source.baseRevision
  )
    return false;
  if (action === "update_pr")
    return (
      pr.prNumber === source.openPr &&
      planned.live?.pr_state.status === "known" &&
      pr.representationDigest === planned.live.pr_state.pr.representationDigest
    );
  return !pr.draft && pr.prNumber === op.verifiedPrNumber && pr.representationDigest === planned.rendered?.digest;
}

const CI_PENDING = "ci_pending";

/**
 * Why a merge waits for its checks, or null if there is nothing to wait for. An answer that names more than
 * `ci_pending` goes to the workflow as `recoveryRef`, so the end of the wait can be explained.
 */
export function awaitedChecks({ source }: BrokerOperation, { facts, live }: Snapshot): string | null {
  const fact = live?.checks_on_head;
  if (facts.action !== "merge" || !facts.checks || fact?.status !== "known") return null;
  const { overall, entries, missingRequired = [] } = fact.checks;
  // A new pull request has no check for some seconds. That is no result, neither a good nor a bad one.
  if (overall === "none") return "ci_never_started";
  if (facts.checks.status !== "running" && facts.checks.status !== "missing") return null;
  // While others still run, a check that isn't there yet is nothing special.
  const missing =
    overall === "green"
      ? source.requiredChecks.filter((name) => !entries.some((e) => e.name === name))
      : missingRequired;
  // The name comes from outside, and the reason has to be a plain identifier.
  if (missing[0] !== undefined)
    return `ci_check_missing:${missing[0].replace(/[^A-Za-z0-9._:~-]+/g, "_")}`.slice(0, 128);
  return facts.checks.status === "running" ? CI_PENDING : null;
}

/** The answer to an attempt that waits: nothing is reserved, and the workflow asks again. */
export const waitRef = (reason: string) => (reason === CI_PENDING ? {} : { recoveryRef: reason });

/** Gate approval is compulsory even where the per-effect minimum is lower. */
export function check(
  op: BrokerOperation,
  attempt: Attempt,
  grant: BrokerApproval,
  access: BrokerAccess,
  current: Snapshot,
) {
  const { stepId, dispatchAttemptId } = attempt.request;
  const planned = step(op, stepId);
  const { operationKey, action, targetRef, finalRepresentationDigest } = planned.facts;
  const subject = { operationId: op.operationId, operationKey, action, targetRef, finalRepresentationDigest, stepId };
  let auth = advance(receiveRequest(subject), { type: "request", identity: access.identity });
  if (auth.tag === "identified")
    auth = advance(auth, { type: "evaluate", access: access.access, policyRevision: access.policyRevision });
  if (auth.tag === "evaluated")
    auth = advance(auth, {
      type: "decide",
      need: "approval",
      floor: current.decision.untaintedApprover,
      approverConfigured: access.approverEligible,
    });
  if (auth.tag === "approval_pending")
    auth = advance(auth, { type: "approved", approval: grant.state, rows: grant.rows });
  if (auth.tag === "allowed") auth = advance(auth, { type: "dispatch_requested", evidenceRef: dispatchAttemptId });
  attempt.authorization = auth;
  if (auth.tag === "rejected") return auth.reason;
  if (auth.tag === "denied") {
    if (auth.denial.reason === "policy_changed") invalidate(grant, "policy_tightened");
    move(op, stepId, { type: "authorization_denied" });
    return auth.denial.reason;
  }
  if (auth.tag !== "rechecking") throw new Refusal("authorization_incomplete");

  const targetPreconditionsMatch = targetMatches(op, planned, current);
  const digestMatches = current.facts.finalRepresentationDigest === finalRepresentationDigest;
  const audienceMatches =
    current.facts.audience === planned.facts.audience &&
    widerReach(current.destination.reach, planned.destination.reach) === planned.destination.reach;
  const conditionsSatisfied = action !== "merge" || current.facts.checks?.status === "green";
  const changed = !targetPreconditionsMatch || !digestMatches || !audienceMatches;
  const result =
    access.revocationClear !== true
      ? "denied"
      : changed
        ? "reassessment_required"
        : conditionsSatisfied
          ? "allowed"
          : "denied";
  const final: FinalCheck = {
    operationId: op.operationId,
    operationKey,
    stepId,
    approvalId: grant.state.scope.approvalId,
    generationValid: access.identity === "valid",
    policyRevision: access.policyRevision,
    revocationClear: access.revocationClear,
    approvalValid: approvalValid(grant.state, subject, grant.rows),
    targetPreconditionsMatch,
    digestMatches,
    audienceMatches,
    conditionsSatisfied,
    result,
    destination: current.destination,
    evidenceRef: dispatchAttemptId,
  };
  attempt.check = final;
  const event = finalCheckEvent(auth, final);
  // The workflow waits for running checks before making another attempt.
  if (event.type === "final_check_condition_unmet") {
    const awaited = awaitedChecks(op, current);
    if (awaited) return awaited;
  }
  attempt.authorization = advance(auth, event);
  move(op, stepId, { type: event.type });
  if (event.type === "final_check_reassessment_required")
    invalidate(grant, targetPreconditionsMatch ? "digest_changed" : "target_changed");
  if (event.type !== "final_check_allowed") return event.type;
  return null;
}

export function reservation(grant: BrokerApproval, attempt: Attempt) {
  const key = required(attempt.request.approval, "missing_approval");
  return grant.rows.find(
    (r) => r.state === "reserved" && r.approvalId === key.approvalId && r.stepScopeDigest === key.stepScopeDigest,
  );
}

export function settleInvocation(grant: BrokerApproval, attempt: Attempt, consumed: boolean) {
  const auth = required(attempt.authorization, "missing_authorization");
  const row = required(reservation(grant, attempt), "missing_reservation");
  attempt.authorization = advance(
    auth,
    consumed ? { type: "effect_observed" } : { type: "dispatch_ended_without_effect", reserved: true },
  );
  grant.rows = grant.rows.map((r) => (r === row ? { ...row, state: consumed ? "consumed" : "released" } : r));
  if (consumed && grant.state.tag === "approved") change(grant, { type: "step_consumed", rows: grant.rows });
}
