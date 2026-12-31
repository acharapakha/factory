import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  type BaseJoinRequest,
  type ProbeFailure,
  type ProbeResult,
  type RecordAcceptedInput,
  type RoundSettlementRequest,
  type StepProbeRequest,
  type StepReconciliation,
  validateDigest,
  validateFinalCheck,
  validateId,
  validateProbeResult,
  validateStepDispatchRequest,
} from "@acharapakha/factory-contracts";
import {
  absenceSettlesAt,
  classifyProbe,
  judgedProbe,
  operationTransition,
  partialState,
  type StepState,
} from "@acharapakha/factory-domain/effects";
import { type ProjectContext, readTogether, recordActivity } from "@acharapakha/factory-platform-db";
import {
  BASE_MOVED,
  type CodeHostProbeObservation,
  type CodeHostProbeOutcome,
  HOST_UNREADABLE,
  unreadForNow,
} from "@acharapakha/factory-ports/code-host";
import { ApplicationFailure } from "@temporalio/activity";
import { isOperation } from "../stored-operation.ts";
import { invalidate, pushStands, settleInvocation } from "./authority.ts";
import { fingerprint, isBoundOperation, listed, mergeDigest } from "./facts.ts";
import { answered, disposition, move, operation, Refusal, receipt, required, step } from "./records.ts";
import { recoveryStore } from "./store.ts";
import type {
  BrokerDependencies,
  BrokerOperation,
  BrokerTransaction,
  FactoryResolution,
  Observation,
} from "./types.ts";

export type Probes = Pick<BrokerDependencies, "clock" | "repositories" | "host" | "connectorInstanceId">;

function observe(deps: Probes, op: BrokerOperation, stepId: string): Promise<CodeHostProbeOutcome> {
  const snapshot = step(op, stepId);
  const { repo, branch, headRevision, baseBranch, baseRevision, mergeMethod, openPr } = op.source;
  if (!listed(deps, op.source) || snapshot.destination.connectorInstanceId !== deps.connectorInstanceId)
    throw new Refusal("repository_not_allowed");
  if (snapshot.action === "git_push") return deps.host.probeRef({ repo, branch, expectedSha: headRevision });
  if (snapshot.action === "merge")
    return deps.host.probeMerge({
      repo,
      prNumber: required(op.verifiedPrNumber, "missing_pr_proof"),
      expectedHeadSha: headRevision,
      expectedBaseRef: baseBranch,
      ...(!op.viaQueue && { expectedBaseSha: baseRevision }),
      expectedPrRepresentationDigest: mergeDigest(op.proposal, op.source, snapshot.rendered),
      mergeMethod,
    });
  const written = op.attempts.findLast((a) => a.request.stepId === stepId && a.receipt)?.receipt;
  return deps.host.probePr({
    repo,
    head: branch,
    base: baseBranch,
    expectedHeadSha: headRevision,
    expectedRepresentationDigest: required(snapshot.rendered, "missing_render").digest,
    ...(snapshot.action === "open_pr"
      ? { operationId: op.operationId, ...(written && "prNumber" in written && { prNumber: written.prNumber }) }
      : { prNumber: required(openPr, "missing_pr") }),
  });
}

function refShows(observation: Extract<CodeHostProbeObservation, { targetId: string }>, branch: string, sha: string) {
  const { evidence, targetId } = observation;
  return (
    targetId === `refs/heads/${branch}` &&
    evidence.probe === "ref_equals_sha" &&
    evidence.branch === branch &&
    evidence.headSha === sha
  );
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
  if (action === "git_push") return refShows(match, branch, headRevision);
  if (e.headSha !== headRevision) return false;
  if (
    !e.prNumber ||
    !Number.isSafeInteger(e.prNumber) ||
    e.prNumber < 1 ||
    targetId !== `${repo.owner}/${repo.name}#${e.prNumber}` ||
    e.baseRef !== baseBranch ||
    e.representationDigest !== (action === "merge" ? mergeDigest(op.proposal, op.source, rendered) : rendered?.digest)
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
      (op.viaQueue === true || e.firstParentSha === baseRevision)
    );
  if (action === "update_pr") return e.probe === "pr_matches_digest" && e.prNumber === openPr;
  return e.probe === "pr_exists_matching";
}

/** Both approved steps must have matching probe evidence for the same published change. */
export function readPublication(body: unknown) {
  if (!isBoundOperation(body) || body.plan.tag !== "complete" || body.proposal.effectClass !== "open_pr") return null;
  const { source, approvalId, verifiedPrNumber: prNumber, steps, proposal } = body;
  const { repo, branch, headRevision, baseBranch, baseRevision } = source;
  const pull = steps[1];
  const representationDigest = pull?.rendered?.digest;
  if (
    !prNumber ||
    !validateId(approvalId) ||
    !validateDigest(representationDigest) ||
    pull?.facts.finalRepresentationDigest !== representationDigest ||
    pull.action !== (source.openPr === null ? "open_pr" : "update_pr") ||
    (source.openPr !== null && source.openPr !== prNumber)
  )
    return null;
  for (const { stepId, targetRef, probeContract, completionContract } of proposal.steps) {
    const state = receipt(body, stepId);
    const used = body.attempts.find((a) => a.request.stepId === stepId && a.authorization?.tag === "consumed");
    const proof = body.observations.findLast((o) => o.stepId === stepId);
    if (
      state.tag !== "verified" ||
      (state.how !== "probe" && state.how !== "owner_adopted") ||
      !used ||
      !validateStepDispatchRequest(used.request) ||
      used.request.operationId !== body.operationId ||
      used.request.operationKey !== proposal.operationKey ||
      !isDeepStrictEqual(used.request.scope, proposal.scope) ||
      used.request.approval?.approvalId !== approvalId ||
      !validateFinalCheck(used.check) ||
      used.check.result !== "allowed" ||
      used.check.approvalId !== approvalId ||
      used.check.operationId !== body.operationId ||
      used.check.operationKey !== proposal.operationKey ||
      used.check.stepId !== stepId ||
      used.check.evidenceRef !== used.request.dispatchAttemptId ||
      !proof ||
      !validateProbeResult(proof.result) ||
      proof.result.variant !== "present_matching" ||
      proof.result.targetRef !== targetRef ||
      proof.result.evidenceRef !== proof.ref ||
      proof.observation?.variant !== "present_matching" ||
      proof.observation.evidence.probe !== probeContract ||
      probeContract !== completionContract ||
      !matches(body, stepId, proof.observation) ||
      (stepId === "pr" && proof.observation.evidence.prNumber !== prNumber)
    )
      return null;
  }
  return { repo, branch, headRevision, baseBranch, baseRevision, prNumber, representationDigest };
}

function wire(
  op: BrokerOperation,
  stepId: string,
  ref: string,
  outcome: CodeHostProbeOutcome,
  canSettle: boolean,
): ProbeResult | ProbeFailure {
  if (!outcome.ok) return { code: outcome.failure.code, retryable: outcome.failure.retryable, observationRef: ref };
  const { result } = outcome;
  const { targetRef } = step(op, stepId).destination;
  switch (result.variant) {
    case "absent":
      return {
        variant: "absent",
        authoritative: result.authoritative,
        observedAt: new Date(result.observedAt).toISOString(),
        evidenceRef: ref,
      };
    case "present_conflicting":
      // A moved base or closed PR can still prove that the merge did not happen.
      if (
        canSettle &&
        step(op, stepId).action === "merge" &&
        result.evidence.probe === "pr_merged_at_sha" &&
        result.evidence.merged === false &&
        result.evidence.prNumber === op.verifiedPrNumber &&
        result.targetId === `${op.source.repo.owner}/${op.source.repo.name}#${op.verifiedPrNumber}`
      )
        return {
          variant: "absent",
          authoritative: true,
          observedAt: new Date(result.evidence.observedAtMs).toISOString(),
          evidenceRef: ref,
        };
      // The exact approved lease proves the absence of the push's effect. Keep the actual ref observation in storage.
      if (canSettle && step(op, stepId).action === "git_push") {
        const { expectedOldRevision, headRevision, branch } = op.source;
        if (
          expectedOldRevision !== null &&
          expectedOldRevision !== headRevision &&
          refShows(result, branch, expectedOldRevision)
        )
          return {
            variant: "absent",
            authoritative: true,
            observedAt: new Date(result.evidence.observedAtMs).toISOString(),
            evidenceRef: ref,
          };
      }
      return { variant: "present_conflicting", targetRef, differenceRef: ref };
    case "present_matching":
      return matches(op, stepId, result)
        ? { variant: "present_matching", targetRef, evidenceRef: ref }
        : { code: "probe_target_mismatch", retryable: false, observationRef: ref };
  }
}

const openAttempt = (op: BrokerOperation, stepId: string) =>
  op.attempts.findLast((a) => a.request.stepId === stepId && a.authorization?.tag === "authorized");

export async function settle(tx: BrokerTransaction, op: BrokerOperation, stepId: string, consumed: boolean) {
  const attempt = required(openAttempt(op, stepId), "missing_attempt");
  const key = required(attempt.request.approval, "missing_approval");
  settleInvocation(required(await tx.lockApproval(key.approvalId), "missing_approval"), attempt, consumed);
}

/**
 * The connector's settle time for the step. A write that was answered as done is never repeated, so its absence proves
 * nothing, however long ago it was. A push can land after its worker died. That is harmless only on the item's own branch,
 * so on any other branch its absence proves nothing either.
 */
function settleTime(deps: Probes, op: BrokerOperation, stepId: string, state: StepState) {
  if (
    state.tag === "verified" ||
    state.tag === "observed" ||
    ("invocation" in state && state.invocation === "consumed") ||
    answered(op, stepId)
  )
    return { absenceAuthoritativeAfter: "never" };
  const { action } = step(op, stepId);
  const { itemId } = op.proposal.scope;
  if (action === "git_push" && (itemId === undefined || op.source.branch !== `factory/${itemId}`))
    return { absenceAuthoritativeAfter: "never" };
  return required(
    deps.host.manifest().find(({ effectClass }) => effectClass === action),
    "undeclared_effect",
  );
}

async function verify(tx: BrokerTransaction, op: BrokerOperation, observation: Observation) {
  const { stepId } = observation;
  const current = receipt(op, stepId);
  if (current.tag === "verified") return;
  if (current.tag === "reconciling" && current.invocation === "reserved") await settle(tx, op, stepId, true);

  move(op, stepId, { type: "probe_present_matching" });
  const action = step(op, stepId).action;
  if (action === "open_pr" || action === "update_pr")
    op.verifiedPrNumber = required(observation.observation?.evidence.prNumber, "missing_pr_proof");
}

/**
 * Looks for the step's effect and records what that means. When an absence will count as proof before the next probe is
 * due, the activity fails once with that time as its retry, so the proof doesn't wait for the longer pause.
 */
export async function probe(deps: BrokerDependencies, input: StepProbeRequest): Promise<ProbeResult | ProbeFailure> {
  return probeResult(await deps.store.transaction(input.operationId, (tx) => checkStep(deps, input, tx)));
}

export async function settleRound(
  deps: BrokerDependencies,
  input: RoundSettlementRequest,
): Promise<ProbeResult | ProbeFailure> {
  const { stepId } = input;
  return probeResult(
    await deps.store.transaction(input.operationId, (tx) => {
      const op = operation(tx, input);
      const previous = op.observations.findLast((o) => o.stepId === stepId);
      return checkRound(deps, tx, op, stepId, previous);
    }),
  );
}

function probeResult({ result, retryInMs }: Awaited<ReturnType<typeof checkStep>>) {
  if (retryInMs === undefined) return result;
  throw ApplicationFailure.create({
    message: "The step was not found. Its absence is no proof yet.",
    type: "absence_not_settled",
    nextRetryDelay: retryInMs,
  });
}

async function observeStep(
  deps: Probes,
  op: BrokerOperation,
  stepId: string,
  current: StepState,
  at = deps.clock.now(),
) {
  // The whole read has to come after the settle time. What appears while it runs may be missing from it.
  const lastDispatchAt = required(current.lastDispatchAt, "missing_dispatch_time");
  const declaration = settleTime(deps, op, stepId, current);
  const settlesAt = absenceSettlesAt(declaration, lastDispatchAt);
  const outcome = await observe(deps, op, stepId).catch(() => null);
  const ref = randomUUID();
  const found = outcome
    ? wire(op, stepId, ref, outcome, settlesAt !== null)
    : { code: "probe_unavailable", retryable: true, observationRef: ref };
  const type = classifyProbe(found, declaration, { lastDispatchAt, observedAt: at });
  // The workflow is told the judgment, not what the connector claims.
  const result =
    "variant" in found && found.variant === "absent"
      ? { ...found, authoritative: type === "probe_absent_authoritative" }
      : found;
  const observation: Observation = { stepId, ref, result, ...(outcome?.ok ? { observation: outcome.result } : {}) };
  return { observation, at, type, settlesAt };
}

export async function readProbe(deps: Probes, op: BrokerOperation, stepId: string, current: StepState) {
  const proof = await observeStep(deps, op, stepId, current);
  op.observations.push(proof.observation);
  return proof;
}

async function checkStep(
  deps: Probes,
  input: StepProbeRequest,
  tx: BrokerTransaction,
): Promise<{
  result: ProbeResult | ProbeFailure;
  retryInMs?: number;
}> {
  const { stepId } = input;
  const op = operation(tx, input);
  const previous = op.observations.findLast((o) => o.stepId === stepId);
  const state = receipt(op, stepId);
  if (state.tag === "verified" || state.tag === "needs_owner") return { result: required(previous, "no_probe").result };
  // The step was released, but the reply that said so got lost.
  if (state.tag === "proposed" && previous && judgedProbe(previous.result) === "probe_absent_authoritative")
    return { result: previous.result };
  if (previous && "variant" in previous.result && previous.result.variant === "present_matching") {
    if (input.from === "observed") await verify(tx, op, previous);
    return { result: previous.result };
  }
  const current = beginProbe(op, stepId);
  if (current.tag !== "observed" && current.tag !== "reconciling") throw new Refusal("step_not_dispatched");
  const proof = await observeStep(deps, op, stepId, current);
  if (proof.type === "probe_absent_authoritative" && op.viaQueue && step(op, stepId).action === "merge") {
    const prNumber = required(op.verifiedPrNumber, "missing_pr_proof");
    const queue = await deps.host.readQueue({ repo: op.source.repo, prNumber }).catch(() => null);
    if (!queue?.ok || queue.value.current.status === "waiting" || queue.value.current.status === "merged")
      return { result: { code: "queue_unsettled", retryable: true } };
  }
  op.observations.push(proof.observation);
  return recordProbe(deps, tx, op, proof, input.from === "observed");
}

/** A round has no further write to retry while the last one is unproved. */
async function checkRound(
  deps: Probes,
  tx: BrokerTransaction,
  op: BrokerOperation,
  stepId: string,
  previous: Observation | undefined,
): ReturnType<typeof checkStep> {
  const saved = receipt(op, stepId);
  if (saved.tag === "verified" || saved.tag === "abandoned") return { result: required(previous, "no_probe").result };
  const startedAt = deps.clock.now();
  let queuedMerge: string | undefined;
  if (op.viaQueue && step(op, stepId).action === "merge") {
    const prNumber = required(op.verifiedPrNumber, "missing_pr_proof");
    const target = { repo: op.source.repo, prNumber };
    const pending = { result: { code: saved.tag === "proposed" ? "pending" : "queue_unsettled", retryable: true } };
    const queue = await deps.host.readQueue(target).catch(() => null);
    if (!queue?.ok) return pending;
    let { current } = queue.value;
    const until = await tx.waitsUntil(op.proposal.scope);
    const expired = until !== null && startedAt >= Date.parse(until);
    const allowed = op.attempts.some((a) => a.request.stepId === stepId && a.check?.result === "allowed");
    const released = saved.tag === "proposed" && !partialState(op.plan.steps).unresolved.length;
    if (expired && allowed && current.status !== "merged") {
      // A lost enqueue can still be in flight. Wait for the connector's usual absence horizon before removing it.
      if (!released) {
        if (saved.lastDispatchAt === undefined) return pending;
        const settlesAt = absenceSettlesAt(settleTime(deps, op, stepId, saved), saved.lastDispatchAt);
        if (settlesAt === null || startedAt < settlesAt) return pending;
      }
      if (current.status === "waiting") {
        const { headRevision, baseBranch } = op.source;
        if (
          !isBoundOperation(op) ||
          !listed(deps, op.source) ||
          step(op, stepId).destination.connectorInstanceId !== deps.connectorInstanceId ||
          current.headSha !== headRevision ||
          current.entry.headSha !== headRevision ||
          current.baseRef !== baseBranch
        )
          return pending;
        const removed = await deps.host.dequeuePr({ ...target, entryId: current.entry.id }).catch(() => null);
        if (!removed?.ok || removed.value.status === "waiting") return pending;
        current = removed.value;
      }
      if (released && current.status !== "merged") {
        await closeShipment(tx, op, randomUUID());
        return { result: { code: "shipment_refused", retryable: false } };
      }
    }
    if (current.status === "waiting") return pending;
    if (current.status === "merged") queuedMerge = current.mergeCommitSha;
  }

  const attempts = op.attempts.filter(({ request }) => request.stepId === stepId);
  const refused = attempts.findLast(({ answer, reason }) => answer?.receiptState === "denied" && reason);
  if (
    refused &&
    !queuedMerge &&
    !op.queued &&
    !previous &&
    !partialState(op.plan.steps).unresolved.length &&
    attempts.every(
      (attempt) =>
        !attempt.receipt &&
        (attempt.check?.result !== "allowed" || (attempt === refused && attempt.authorization?.tag === "allowed")),
    )
  ) {
    const { dispatchAttemptId } = refused.request;
    await closeShipment(tx, op, dispatchAttemptId);
    return { result: { code: "shipment_refused", retryable: false, observationRef: dispatchAttemptId } };
  }

  const previousType = previous && judgedProbe(previous.result);
  const released =
    (saved.tag === "denied" || (saved.tag === "needs_owner" && saved.invocation === "released")) &&
    saved.applied === "not_applied";
  if (saved.lastDispatchAt === undefined) return { result: { code: "step_not_dispatched", retryable: true } };
  const { observation, type } =
    previous && previousType === "probe_present_matching"
      ? { observation: previous, type: previousType }
      : await observeStep(deps, op, stepId, saved, startedAt);

  const needsQueueProof = saved.tag === "proposed" || released;
  if (queuedMerge || (needsQueueProof && type === "probe_present_matching")) {
    const evidence = observation.observation?.evidence;
    if (
      type !== "probe_present_matching" ||
      !queuedMerge ||
      evidence?.probe !== "pr_merged_at_sha" ||
      evidence.mergeCommitSha !== queuedMerge ||
      !attempts.some(({ check }) => check?.result === "allowed")
    )
      return { result: { code: "queue_unsettled", retryable: true } };
  }
  if (type !== "probe_present_matching" && type !== "probe_absent_authoritative") return { result: observation.result };

  if (type === "probe_present_matching" && needsQueueProof) {
    move(op, stepId, { type: "queued_merge_verified" });
  } else {
    if (saved.tag === "needs_owner" && saved.invocation !== "released") move(op, stepId, { type: "round_reconcile" });
    const current = beginProbe(op, stepId);
    if (type === "probe_present_matching") await verify(tx, op, observation);
    else {
      if (current.tag === "reconciling" && current.invocation === "reserved") await settle(tx, op, stepId, false);
      if (current.tag === "reconciling" || current.tag === "needs_owner")
        move(op, stepId, { type: "round_absence_proved", evidenceRef: observation.ref });
      await closeShipment(tx, op, observation.ref);
    }
  }
  if (observation !== previous) op.observations.push(observation);
  return { result: observation.result };
}

function beginProbe(op: BrokerOperation, stepId: string) {
  const state = receipt(op, stepId);
  // The writer may have died before recording either success or ambiguity.
  if (state.tag === "dispatching") move(op, stepId, { type: "call_ambiguous" });
  if (receipt(op, stepId).tag === "uncertain") move(op, stepId, { type: "reconcile_started" });
  return receipt(op, stepId);
}

async function recordProbe(
  deps: Probes,
  tx: BrokerTransaction,
  op: BrokerOperation,
  { observation, at, type, settlesAt }: Awaited<ReturnType<typeof readProbe>>,
  verifyMatch: boolean,
) {
  const { result, stepId } = observation;
  if (type === "probe_present_matching") {
    // An observed dispatch can also be a lost reply. Prove and consume it in the same transaction.
    if (verifyMatch) await verify(tx, op, observation);
  } else if (type === "probe_present_conflicting") move(op, stepId, { type });
  else {
    if (type === "probe_absent_authoritative") await settle(tx, op, stepId, false);
    const next = move(op, stepId, { type, at }).find((effect) => effect.type === "schedule_probe");
    if (next && settlesAt !== null && at < settlesAt && settlesAt < next.at)
      return { result, retryInMs: Math.max(1, settlesAt - deps.clock.now()) };
  }
  return { result };
}

export function reconcile(deps: BrokerDependencies, input: StepReconciliation) {
  return deps.store.transaction(input.operationId, async (tx) => {
    if (input.variant !== "probe") throw new Refusal("owner_reconciliation_unsupported");
    const { stepId } = input;
    const op = operation(tx, input);
    const proof = op.observations.findLast((o) => o.stepId === stepId);
    if (
      !proof ||
      proof.ref !== input.probeEvidenceRef ||
      !("variant" in proof.result) ||
      proof.result.variant !== "present_matching"
    )
      throw new Refusal("probe_evidence_mismatch");
    await verify(tx, op, proof);
    return disposition(op, stepId);
  });
}

function deliverySteps({ steps }: BrokerOperation) {
  return {
    push: steps.find((s) => s.action === "git_push"),
    pull: steps.find((s) => s.action === "open_pr" || s.action === "update_pr"),
    merge: steps.find((s) => s.action === "merge"),
  };
}

/** After a verified push, the pull request whose update never left, so it still has the text from before the push. */
function untouchedPr(op: BrokerOperation) {
  const { source, plan, attempts, observations } = op;
  const { push, pull } = deliverySteps(op);
  const receiptOf = (of: typeof push) => plan.steps.find((s) => s.stepKey === of?.facts.stepId)?.receipt;
  const state = receiptOf(pull);
  if (
    receiptOf(push)?.tag !== "verified" ||
    pull?.action !== "update_pr" ||
    (state?.tag !== "proposed" && state?.tag !== "denied") ||
    state.applied !== "not_applied" ||
    state.attempts !== 0 ||
    attempts.some(
      (a) =>
        a.request.stepId === pull.facts.stepId &&
        (a.receipt || (a.answer?.receiptState !== "denied" && a.answer?.receiptState !== "proposed")),
    ) ||
    observations.some((o) => o.stepId === pull.facts.stepId)
  )
    return undefined;
  const { openPr, expectedPreviousRepresentationDigest: digest } = source;
  return openPr && digest ? { prNumber: openPr, digest } : undefined;
}

/** A released use alone cannot distinguish a refusal from a call that was judged absent. */
async function checkDelivery(
  deps: Probes,
  tx: BrokerTransaction,
  op: BrokerOperation,
  decisionRef: string,
  joining = false,
): Promise<FactoryResolution | "pending" | "needs_owner"> {
  const { push, pull, merge } = deliverySteps(op);
  const { approvalId } = op;
  if (op.steps.length !== 3 && !isBoundOperation(op)) return "needs_owner";
  const untouched = joining ? undefined : untouchedPr(op);
  if (!merge && (op.steps.length !== 2 || !untouched || op.verifiedPrNumber !== undefined)) return "needs_owner";
  if (op.steps.length !== 1) {
    if (!push || !pull || receipt(op, push.facts.stepId).tag !== "verified") return "needs_owner";
    if (!untouched && receipt(op, pull.facts.stepId).tag !== "verified") return "needs_owner";
  }

  const remaining = merge ?? pull;
  const prNumber = op.verifiedPrNumber ?? untouched?.prNumber;
  const text = pull
    ? (untouched?.digest ?? pull.rendered?.digest)
    : mergeDigest(op.proposal, op.source, merge?.rendered);
  if (
    op.resolution ||
    op.pushAnswer ||
    !approvalId ||
    !prNumber ||
    !remaining ||
    !text ||
    !listed(deps, op.source) ||
    op.steps.some((s) => s.destination.connectorInstanceId !== deps.connectorInstanceId)
  )
    return "needs_owner";

  const { stepId } = remaining.facts;
  const state = receipt(op, stepId);
  if (
    state.applied !== "not_applied" ||
    !(
      state.tag === "proposed" ||
      state.tag === "denied" ||
      (state.tag === "needs_owner" && state.cause === "retry_budget_spent" && state.invocation === "released")
    ) ||
    op.observations.some(
      (o) =>
        o.stepId === stepId ||
        (o.stepId === push?.facts.stepId && judgedProbe(o.result) === "probe_absent_authoritative"),
    )
  )
    return "needs_owner";

  // Only an allowed final check claims the invocation. A call that never left is taken out of the receipt count, so there
  // can be more claims than counted calls. Each one must have ended before it could change anything.
  const attempts = op.attempts.filter((a) => a.request.stepId === stepId);
  const claims = attempts.filter((a) => a.check?.result === "allowed");
  if (
    claims.length < state.attempts ||
    attempts.some((a) => a.receipt || (a.answer?.receiptState !== "denied" && a.answer?.receiptState !== "proposed")) ||
    claims.some((a) => a.authorization?.tag !== "allowed")
  )
    return "needs_owner";

  const { repo, branch, headRevision, baseBranch } = op.source;
  const read = await deps.host
    .liveFacts({ repo, branch, baseBranch, headSha: headRevision, prNumber, effectClass: "merge" })
    .catch(() => null);
  // Another sweep helps only against what can be gone by then.
  if (!read?.ok) return !read || unreadForNow(read, []) ? "pending" : "needs_owner";
  const { checkedAtMs, ref_state: ref, pr_state: found } = read.value;
  if (ref.status === "known" && (ref.state !== "present" || ref.sha !== headRevision)) return "needs_owner";
  if (found.status === "not_applicable") return "needs_owner";
  const pr = found.status === "known" ? found.pr : null;
  if (
    pr &&
    (pr.prNumber !== prNumber ||
      pr.merged !== false ||
      (joining && (pr.state !== "open" || pr.draft !== false)) ||
      (pr.state !== "open" && pr.state !== "closed") ||
      pr.headRef !== branch ||
      pr.headSha !== headRevision ||
      pr.baseRef !== baseBranch ||
      pr.representationDigest !== text)
  )
    return "needs_owner";
  if (ref.status === "unknown" && !unreadForNow(read, ["ref_state"])) return "needs_owner";
  if (found.status === "unknown" && !unreadForNow(read, ["pr_state"])) return "needs_owner";
  if (ref.status !== "known" || !pr) return "pending";

  const grant = await tx.lockApproval(approvalId);
  const entry = grant?.state.scope.steps.find((s) => s.stepId === stepId && s.operationKey === op.plan.operationKey);
  if (!grant || !entry) return "needs_owner";
  const use = grant.rows.find((row) => row.stepScopeDigest === entry.stepScopeDigest);
  if (claims.length ? use?.state !== "released" : use !== undefined) return "needs_owner";

  if (joining) invalidate(grant, "target_changed");
  const { state: status, merged, headRef, headSha, baseRef, representationDigest } = pr;
  return {
    factory: true,
    decisionRef,
    evidence: {
      checkedAtMs,
      branchSha: ref.sha,
      ...(joining && { baseSha: pr.baseSha }),
      prNumber,
      state: status,
      merged,
      headRef,
      headSha,
      baseRef,
      representationDigest,
    },
  };
}

/** Close an unanswered merge approval under the same lock used by owner decisions and dispatch. */
export function closeConflictedMerge(
  store: BrokerDependencies["store"],
  operationId: string,
  { scope, operationKey, approvalId, mergeStepId }: RecordAcceptedInput,
) {
  return store.transaction(operationId, async (tx) => {
    const op = tx.operation;
    if (
      op?.plan.tag !== "planned" ||
      op.proposal.operationKey !== operationKey ||
      !isDeepStrictEqual(op.proposal.scope, scope) ||
      op.proposal.steps.length !== 1 ||
      op.proposal.steps[0]?.stepId !== mergeStepId ||
      op.proposal.steps[0].actionContract !== "merge"
    )
      return false;
    const grant = await tx.lockApproval(approvalId);
    if (!grant || grant.bindingDigest !== op.bindingDigest || grant.state.scope.kind !== "gate") return false;
    invalidate(grant, "target_changed", "pending");
    return grant.state.tag === "voided" && grant.state.cause === "target_changed";
  });
}

/** Close only the delivery whose merge was denied for a moved base. A retry uses the same proof. */
export async function closeForJoin(deps: Probes & Pick<BrokerDependencies, "store">, input: BaseJoinRequest) {
  const { pushed, projectId, itemId, traversalId } = input;
  if (!pushed) return null;
  const { operationId, approvalId } = pushed;
  const decisionRef = fingerprint(input);
  return deps.store.transaction(operationId, async (tx) => {
    const op = tx.operation;
    if (
      !op ||
      op.operationId !== operationId ||
      op.approvalId !== approvalId ||
      fingerprint(op.proposal.scope) !== fingerprint({ projectId, itemId, traversalId })
    )
      return null;
    const { merge } = deliverySteps(op);
    if (!merge) return null;
    const last = op.attempts.findLast((a) => a.request.stepId === merge.facts.stepId);
    if (!op.resolution) {
      if (
        (op.plan.tag !== "in_progress" && op.plan.tag !== "needs_owner") ||
        last?.answer?.receiptState !== "denied" ||
        last.answer.recoveryRef !== BASE_MOVED ||
        last.request.approval?.approvalId !== approvalId
      )
        return null;
      const checked = await checkDelivery(deps, tx, op, decisionRef, true);
      if (checked === "pending") throw new Error("Cannot verify the pushed change");
      if (checked === "needs_owner") return null;
      abandonDelivery(op, checked);
    }
    const proof = op.resolution;
    if (!proof || !("factory" in proof) || proof.decisionRef !== decisionRef || !deliveryClosed(op)) return null;
    const { headSha, baseSha, prNumber, representationDigest } = proof.evidence;
    return baseSha ? { headRevision: headSha, baseSha, prNumber, representationDigest } : null;
  });
}

// Cancelling an unsent merge alone leaves no applied steps, so the machine ends it as refused.
function deliveryClosed(op: BrokerOperation) {
  return op.plan.tag === "abandoned" || (op.steps.length === 1 && op.plan.tag === "refused");
}

function abandonDelivery(op: BrokerOperation, resolution: FactoryResolution) {
  const { decisionRef } = resolution;
  for (const { stepKey, receipt } of op.plan.steps) {
    if (receipt.tag === "needs_owner") move(op, stepKey, { type: "owner_abandon", decisionRef });
  }
  op.resolution = resolution;
  closePartial(op, decisionRef);
  if (!deliveryClosed(op)) throw new Refusal("invalid_transition");
}

/** Cancel the rest of the shipment and its approval using the stored refusal or absence proof. */
export async function closeShipment(tx: BrokerTransaction, op: BrokerOperation, decisionRef: string) {
  closePartial(op, decisionRef);
  if (op.approvalId !== undefined) {
    const grant = required(await tx.lockApproval(op.approvalId), "missing_approval");
    invalidate(grant, "item_cancelled");
  }
}

function closePartial(op: BrokerOperation, decisionRef: string) {
  if (partialState(op.plan.steps).unresolved.length) throw new Refusal("shipment_unresolved");
  stopPartial(op);
  if (op.plan.tag === "needs_owner") abandon(op, decisionRef);
}

function stopPartial(op: BrokerOperation) {
  if (op.plan.tag === "in_progress") {
    const stopped = operationTransition(op.plan, { type: "item_cancelled" });
    if (!stopped.ok) throw new Refusal("invalid_transition");
    op.plan = stopped.value.state;
  }
}

function abandon(op: BrokerOperation, decisionRef: string) {
  const end = operationTransition(op.plan, { type: "owner_resolved", decision: "abandon", decisionRef });
  if (!end.ok) throw new Refusal("invalid_transition");
  op.plan = end.value.state;
}

/** Only for ended items. The project's store checks the item status. A substitute store must do the same. */
export async function recoverShipment(
  deps: Probes & ({ context: ProjectContext } | { endedItems: BrokerDependencies["store"] }),
  operationId: string,
) {
  const store = "endedItems" in deps ? deps.endedItems : recoveryStore(deps.context);
  const { status, target, itemId } = await store.transaction(operationId, async (tx) => {
    const status = await recover(deps, tx);
    const op = required(tx.operation, "unknown_operation");
    return {
      status,
      target: status === "settled" ? publishedPull(deps, op, "open_pr") : null,
      itemId: op.proposal.scope.itemId,
    };
  });
  if (!target) return status;

  if ("context" in deps) {
    const heads = await readTogether(deps.context, async (read) => {
      if (!(await read.canClosePublication(operationId))) return null;
      const heads = new Set([target.headSha]);
      if (itemId) {
        for (const body of await read.publicationUpdates(itemId)) {
          if (
            !isOperation(body) ||
            body.proposal.scope.itemId !== itemId ||
            body.proposal.scope.projectId !== deps.context.projectId
          )
            throw new Refusal("invalid_stored_operation");
          const update = publishedPull(deps, body, "update_pr");
          if (
            update &&
            update.prNumber === target.prNumber &&
            update.branch === target.branch &&
            isDeepStrictEqual(update.repo, target.repo)
          )
            heads.add(update.headSha);
        }
      }
      return heads;
    });
    if (heads && (await closeEndedPull(deps, target, heads))) {
      await recordActivity(
        deps.context,
        {
          workflowId: `publication-cleanup/${operationId}`,
          effectSeq: 0,
          operation: "publication-cleanup",
          input: operationId,
        },
        async () => ({ result: true }),
      );
    }
  } else {
    await closeEndedPull(deps, target, new Set([target.headSha]));
  }
  return status;
}

function publishedPull(deps: Probes, op: BrokerOperation, action: "open_pr" | "update_pr") {
  const { push, pull, merge } = deliverySteps(op);
  const prNumber = op.verifiedPrNumber;
  if (
    !push ||
    pull?.action !== action ||
    (action === "open_pr" ? op.source.openPr !== null : op.source.openPr !== prNumber) ||
    !prNumber ||
    !isBoundOperation(op) ||
    !listed(deps, op.source) ||
    [push, pull].some((s) => s.destination.connectorInstanceId !== deps.connectorInstanceId) ||
    (merge && !partialState(op.plan.steps).notApplied.includes(merge.facts.stepId))
  )
    return null;

  for (const {
    facts: { stepId },
  } of [push, pull]) {
    const proof = op.observations.findLast((o) => o.stepId === stepId)?.observation;
    if (
      receipt(op, stepId).tag !== "verified" ||
      proof?.variant !== "present_matching" ||
      !matches(op, stepId, proof) ||
      (stepId === pull.facts.stepId && proof.evidence.prNumber !== prNumber)
    )
      return null;
  }

  const { repo, branch, headRevision: headSha, baseBranch } = op.source;
  return { repo, branch, headSha, baseBranch, prNumber };
}

/** A temporary host failure leaves the cleanup eligible for the next sweep. */
async function closeEndedPull(
  deps: Probes,
  target: NonNullable<ReturnType<typeof publishedPull>>,
  heads: ReadonlySet<string>,
): Promise<boolean> {
  const { repo, branch, prNumber } = target;
  const read = await deps.host.liveFacts({ ...target, effectClass: "open_pr" }).catch(() => null);
  if (!read?.ok || read.value.pr_state.status === "unknown" || read.value.ref_state.status === "unknown") {
    console.warn("Could not read the pull request or branch for ended shipment cleanup.");
    return read !== null && !unreadForNow(read, ["pr_state", "ref_state"]);
  }
  const { pr_state: found, ref_state: ref } = read.value;
  if (found.status !== "known" || ref.status !== "known" || ref.state !== "present" || !heads.has(ref.sha)) return true;
  const { pr } = found;
  if (pr.prNumber !== prNumber || pr.state !== "open" || pr.merged !== false || pr.headRef !== branch) return true;
  if (pr.headSha !== ref.sha) {
    console.warn("The pull request head and branch disagree during ended shipment cleanup.");
    return false;
  }

  const comment = "The factory closed this pull request after the work item ended without merging the change.";
  const closed = await deps.host.closePr({ repo, prNumber, expectedHeadSha: ref.sha, comment }).catch(() => null);
  if (closed?.ok) return true;
  const error = closed?.error;
  console.warn("Could not close the pull request for an ended shipment.", error?.kind ?? "unreadable");
  return (
    error !== undefined &&
    error.kind !== "ambiguous" &&
    error.kind !== "rate_limited" &&
    !(error.kind === "unavailable" && error.retryable) &&
    !(error.kind === "precondition_failed" && error.reason === HOST_UNREADABLE)
  );
}

export async function recover(deps: Probes, tx: BrokerTransaction): Promise<"pending" | "needs_owner" | "settled"> {
  const op = required(tx.operation, "unknown_operation");
  const owner = tx.verifiedOwner;
  const decisionRef = randomUUID();
  const merge = op.steps.find((s) => s.action === "merge");
  // An ended item takes its entry out.
  if (op.viaQueue && op.verifiedPrNumber && merge && receipt(op, merge.facts.stepId).tag !== "verified") {
    const target = { repo: op.source.repo, prNumber: op.verifiedPrNumber };
    const queue = await deps.host.readQueue(target).catch(() => null);
    if (!queue?.ok) return !queue || unreadForNow(queue, []) ? "pending" : "needs_owner";
    if (queue.value.current.status === "waiting") {
      await deps.host.dequeuePr({ ...target, entryId: queue.value.current.entry.id }).catch(() => null);
      return "pending";
    }
  }
  // Recheck released writes for late arrivals. Later edits cannot undo a verified step.
  const probes = [];
  for (const { stepKey, receipt: state } of op.plan.steps) {
    if (!state.attempts || state.tag === "verified" || state.tag === "abandoned") continue;
    // A write that a probe judged absent may still land, even if a later attempt was refused.
    const probed = op.observations.some((o) => o.stepId === stepKey);
    if (
      owner &&
      !probed &&
      state.tag === "needs_owner" &&
      state.cause === "retry_budget_spent" &&
      state.applied === "not_applied"
    ) {
      move(op, stepKey, { type: "owner_abandon", decisionRef });
      op.resolution = { owner, decisionRef };
      continue;
    }
    // Without any probe, only a definite refusal can have released the write. Where an absence is never proof, no probe
    // can add to that.
    if (
      owner &&
      (state.tag === "proposed" || state.tag === "denied") &&
      state.applied === "not_applied" &&
      settleTime(deps, op, stepKey, state).absenceAuthoritativeAfter === "never" &&
      !answered(op, stepKey) &&
      !probed
    )
      continue;
    if (!owner && !["dispatching", "observed", "uncertain", "reconciling"].includes(state.tag)) continue;
    probes.push(await readProbe(deps, op, stepKey, beginProbe(op, stepKey)));
  }
  if (
    owner &&
    probes.some(({ type, observation }) => {
      if (type === "probe_absent_authoritative") return false;
      // A late match contradicts a prior release. Abandoning would record that write as absent.
      const { tag } = receipt(op, observation.stepId);
      return type !== "probe_present_matching" || tag === "proposed" || tag === "denied";
    })
  ) {
    // The owner can answer about another commit on the branch. Without the worker nobody else would record it.
    for (const { type, observation } of probes) {
      const { stepId } = observation;
      const { tag } = receipt(op, stepId);
      const open = step(op, stepId).action === "git_push" && (tag === "observed" || tag === "reconciling");
      if (open && type === "probe_present_conflicting") move(op, stepId, { type });
    }
    return "needs_owner";
  }
  for (const probe of probes) {
    const { observation, type } = probe;
    const stepKey = observation.stepId;
    const current = receipt(op, stepKey);
    if (current.tag === "observed" || current.tag === "reconciling") await recordProbe(deps, tx, op, probe, true);
    const state = receipt(op, stepKey);
    if (state.tag !== "needs_owner") continue;
    if (!owner) return "needs_owner";
    const matched = type === "probe_present_matching";
    // A push that was given up and found later is adopted without a question only while its approval stands.
    if (matched && step(op, stepKey).action === "git_push" && !(await pushStands(tx, op, stepKey)))
      return "needs_owner";
    if (state.invocation === "reserved") await settle(tx, op, stepKey, matched);
    move(
      op,
      stepKey,
      matched ? { type: "owner_adopt", decisionRef } : { type: "owner_abandon", decisionRef, absenceProved: true },
    );
    op.resolution = { owner, decisionRef, evidenceRef: observation.ref };
  }
  const { unresolved } = partialState(op.plan.steps);
  if (
    !owner &&
    (op.verifiedPrNumber || untouchedPr(op)) &&
    !unresolved.length &&
    (op.plan.tag === "in_progress" || op.plan.tag === "needs_owner")
  ) {
    const checked = await checkDelivery(deps, tx, op, decisionRef);
    if (typeof checked === "string") return checked;
    abandonDelivery(op, checked);
    return "settled";
  }
  if (op.plan.steps.some(({ receipt }) => receipt.tag === "needs_owner")) return "needs_owner";
  // What the owner dealt with by hand stays unknown, and nobody waits for it.
  const handled = new Set(
    op.plan.steps.flatMap(({ stepKey, receipt }) => ("handled" in receipt && receipt.handled ? [stepKey] : [])),
  );
  if (unresolved.some((stepKey) => !handled.has(stepKey))) return "pending";
  // A verified push can leave a partial operation when the item ends before the merge.
  stopPartial(op);
  if (op.plan.tag === "needs_owner") {
    if (!owner) return "needs_owner";
    abandon(op, decisionRef);
    const proof = probes.at(-1)?.observation ?? op.observations.at(-1);
    op.resolution = { owner, decisionRef, ...(proof && { evidenceRef: proof.ref }) };
  }
  return "settled";
}
