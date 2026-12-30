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
} from "@acharapakha/factory-domain/policy";
import {
  baseMoved,
  type CheckEntry,
  type ChecksSummary,
  CI_FAILED,
  type CodeHostResult,
  finished,
  HOST_UNREADABLE,
  hasFailed,
  hasSucceeded,
  missingCheck,
} from "@acharapakha/factory-ports/code-host";
import { redUntil } from "../stored-operation.ts";
import { mergeDigest } from "./facts.ts";
import { move, Refusal, receipt, required, step } from "./records.ts";
import type { Attempt, BrokerAccess, BrokerApproval, BrokerOperation, BrokerTransaction, Snapshot } from "./types.ts";

/** A check still runs. */
export const CI_PENDING = "ci_pending";
export const IN_MERGE_QUEUE = "in_merge_queue";
/** The checks of the merge that failed also failed on the target commit it builds on. */
export const CI_BASE_FAILED = "ci_base_failed";
/** The approval was taken back before anything was sent. The workflow then asks again. */
export const APPROVAL_WITHDRAWN = "approval_withdrawn";
/** What a step waits for when something was sent and whoever approved it may no longer do so. */
export const APPROVAL_HELD = "approval_held";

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

export function invalidate(grant: BrokerApproval, cause: VoidCause, expected: "pending" | "approved" = "approved") {
  if (grant.state.tag === expected) change(grant, { type: cause });
}

/** The code host or its connector refused such a call by a rule. */
const FORBIDDEN: ReadonlySet<string | undefined> = new Set(["policy_violation", "permission_denied"]);

/**
 * Whether the push was approved and nothing spoke against it since: no owner, no changed setting, no moved target and no
 * rule. The end of the item closes every approval, which says nothing about what was approved.
 */
export async function pushStands(tx: BrokerTransaction, op: BrokerOperation, stepId: string) {
  if (op.approvalId === undefined || receipt(op, stepId).tag === "denied") return false;
  if (op.attempts.some((a) => a.request.stepId === stepId && FORBIDDEN.has(a.reason))) return false;
  const state = (await tx.lockApproval(op.approvalId))?.state;
  if (state?.tag === "voided") return state.cause === "item_cancelled";
  return state?.tag === "approved" || state?.tag === "consumed";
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

/** Only a prior attempt or queue entry can be settled as our merge. Its probe still has to match. */
export function hasMerged(op: BrokerOperation, planned: Snapshot, { live }: Snapshot) {
  if (planned.action !== "merge" || (!op.queued && receipt(op, planned.facts.stepId).attempts === 0)) return false;
  const pull = live?.pr_state;
  return (
    pull?.status === "known" &&
    pull.pr.merged &&
    pull.pr.prNumber === op.verifiedPrNumber &&
    pull.pr.headSha === op.source.headRevision
  );
}

function sameTarget(op: BrokerOperation, planned: Snapshot, current: Snapshot, target: string | null) {
  if (!isDeepStrictEqual(current.facts.targetRef, planned.facts.targetRef)) return false;
  const { source } = op;
  const { live } = current;
  if (current.action === "git_push") return live?.base_ref.status === "known" && !baseMoved(live, source.baseRevision);
  if (current.action !== "merge" || hasMerged(op, planned, current)) return true;
  if (live?.pr_state.status !== "known" || live.base_ref.status !== "known" || live.base_ref.state !== "present")
    return false;
  const { pr } = live.pr_state;
  return (
    pr.prNumber === op.verifiedPrNumber &&
    pr.state === "open" &&
    !pr.merged &&
    !pr.draft &&
    !pr.conflict &&
    pr.headRef === source.branch &&
    pr.headSha === source.headRevision &&
    pr.baseRef === source.baseBranch &&
    pr.representationDigest === mergeDigest(op.proposal, source, planned.rendered) &&
    (op.viaQueue
      ? target !== CI_BASE_FAILED || !baseMoved(live, source.baseRevision)
      : pr.baseSha === source.baseRevision &&
        !baseMoved(live, source.baseRevision) &&
        current.facts.headIncludesBase === true)
  );
}

const sameCheck = (a: Pick<CheckEntry, "name" | "kind" | "appId">) => (b: CheckEntry) =>
  a.name === b.name && a.kind === b.kind && a.appId === b.appId;

/**
 * Keeps which checks of the merge failed, also while others still run, whatever else that look found. The time counts
 * only from when all are over, because before that nobody could tell the result.
 */
export function noteFailure(op: BrokerOperation, { headSha, overall, entries }: ChecksSummary, at: string) {
  if (headSha !== op.source.headRevision) return;
  if (overall === "failed") op.redSince ??= at;
  const checks = new Map(
    (op.failedChecks ?? []).map((check) => [JSON.stringify([check.name, check.kind, check.appId]), check]),
  );
  for (const entry of entries.filter(hasFailed)) {
    const { name, kind, appId } = entry;
    const key = JSON.stringify([name, kind, appId]);
    // One that still runs may fail as well. Only a skipped or neutral one never has to pass.
    const alike = entries.filter(
      (each) => sameCheck(entry)(each) && (each.status !== "completed" || hasFailed(each) || hasSucceeded(each)),
    );
    const times = Math.max(alike.length, checks.get(key)?.times ?? 0);
    checks.set(key, { name, kind, ...(appId !== undefined && { appId }), times });
  }
  if (checks.size > 0) op.failedChecks = [...checks.values()];
}

/** A check that failed before and has not passed since. It can be gone from the list, which then looks green. */
const notPassedSince = ({ failedChecks = [] }: BrokerOperation, entries: readonly CheckEntry[]) =>
  failedChecks.find((check) => entries.filter((e) => sameCheck(check)(e) && hasSucceeded(e)).length < check.times);

/**
 * What the checks of a merge still wait for, or null if they are green or failed for good. A failure waits for a while,
 * because a person may run the check again. A check that failed has to be seen as passed itself. A wait that needs more words than "a check runs" goes to the workflow as
 * `recoveryRef`, so its end can be explained.
 */
export function awaitedChecks(op: BrokerOperation, { facts, live }: Snapshot): string | null {
  const fact = live?.checks_on_head;
  if (facts.action !== "merge" || !facts.checks || fact?.status !== "known") return null;
  return waitingFor(op, fact.checks, facts.observedAt);
}

export function waitingFor(op: BrokerOperation, checks: ChecksSummary, at: string): string | null {
  const { overall, awaited, entries } = checks;
  if (overall === "green") {
    const open = notPassedSince(op, entries);
    return open ? missingCheck(open.name) : null;
  }
  if (overall === "failed") {
    const until = redUntil(op, { status: "known", checks });
    return until !== undefined && Date.parse(at) < until ? (awaited ?? CI_FAILED) : null;
  }
  return awaited ?? CI_PENDING;
}

/** Which checks of a merge failed, for the answer that denies it. */
export function failedChecks({ facts, live }: Snapshot): string | undefined {
  const fact = live?.checks_on_head;
  if (
    facts.checks?.status !== "red" ||
    facts.action !== "merge" ||
    fact?.status !== "known" ||
    fact.checks.overall !== "failed"
  )
    return undefined;
  return fact.checks.awaited ?? CI_FAILED;
}

/**
 * What a merge that failed for good still waits for because of its target commit, or null if only the change can be at
 * fault. The approval names that commit, so a target that moves on ends the wait.
 */
export function awaitedTarget({ live }: Snapshot, target: CodeHostResult<ChecksSummary>): string | null {
  const fact = live?.checks_on_head;
  if (!target.ok) return HOST_UNREADABLE;
  // One failed check makes the whole run "failed" while others still run.
  if (target.value.overall === "pending" || !target.value.entries.every(finished)) return CI_PENDING;
  const failed = fact?.status === "known" ? fact.checks.entries.filter(hasFailed) : [];
  const before = target.value.entries.filter(hasFailed);
  return failed.length > 0 && failed.every((check) => before.some(sameCheck(check))) ? CI_BASE_FAILED : null;
}

/** Whether what the owner approved is no longer what the step would do. */
function changes(op: BrokerOperation, planned: Snapshot, current: Snapshot, target: string | null = null) {
  return {
    targetPreconditionsMatch: sameTarget(op, planned, current, target),
    digestMatches: current.facts.finalRepresentationDigest === planned.facts.finalRepresentationDigest,
    audienceMatches: hasMerged(op, planned, current) || current.facts.audience === planned.facts.audience,
  };
}

/** Whether the change can't be merged as approved, whoever approved it: it or its target changed, or its checks failed for good. */
export function ruledOut(op: BrokerOperation, current: Snapshot) {
  const same = changes(op, step(op, current.facts.stepId), current);
  return Object.values(same).includes(false) || (!awaitedChecks(op, current) && failedChecks(current) !== undefined);
}

/** Gate approval is compulsory even where the per-effect minimum is lower. */
export function check(
  op: BrokerOperation,
  attempt: Attempt,
  grant: BrokerApproval,
  access: BrokerAccess,
  current: Snapshot,
  target: string | null = null,
  failedInQueue = false,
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

  const same = changes(op, planned, current, target);
  const { targetPreconditionsMatch, digestMatches, audienceMatches } = same;
  // A merge that is done needs no check any more. The connector sends nothing then, and a probe adopts it.
  const conditionsSatisfied =
    action !== "merge" ||
    hasMerged(op, planned, current) ||
    (!failedInQueue && current.facts.checks?.status === "green" && awaitedChecks(op, current) === null);
  const changed = Object.values(same).includes(false);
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
  // The workflow waits for running or failed checks before making another attempt.
  if (event.type === "final_check_condition_unmet") {
    const awaited = awaitedChecks(op, current) ?? target;
    if (awaited) return awaited;
  }
  attempt.authorization = advance(auth, event);
  move(op, stepId, { type: event.type });
  if (event.type === "final_check_reassessment_required") {
    const base = current.live?.base_ref;
    const moved = base?.status === "known" && base.state === "present" && base.sha !== op.source.baseRevision;
    // Keep an unused decision available to the gate. This operation still cannot send the step.
    if (!moved || !digestMatches || !audienceMatches || op.approvalId !== undefined)
      invalidate(grant, targetPreconditionsMatch ? "digest_changed" : "target_changed");
  }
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
  if (consumed && !grant.republish && grant.state.tag === "approved")
    change(grant, { type: "step_consumed", rows: grant.rows });
}
