// A ship stage's gate: the owner approves the exact operation, each step is dispatched once under that approval
// and proved by a probe, and the merged revision is recorded as accepted. No other path returns `shipped`.

import type { Id, ProposalReceipt, Scope, StepReconciliation } from "@acharapakha/factory-contracts";
import type { Instant } from "@acharapakha/factory-contracts/kernel";
import {
  applyStepEvent,
  classifyProbe,
  nextStep,
  type OperationPlan,
  planOperation,
  type StepEvent,
} from "@acharapakha/factory-domain/effects";
import { ApplicationFailure, uuid4 } from "@temporalio/workflow";
import { dispatchEvents, effectIntent, type GateExit, gateDecision, stepScopeDigest } from "./decisions.ts";
import { orNull } from "./io.ts";
import { type ItemRun, newCommandId } from "./item-run.ts";
import type { ShipOperation } from "./types.ts";

/** A void sends the operation back to the gate with fresh facts; at this many the owner has to look. */
const MAX_VOIDS = 3;

const now = () => Date.now() as Instant;

export async function ship(run: ItemRun, scope: Scope, shipOperation: ShipOperation): Promise<GateExit> {
  const { state } = run;
  const { mergeStepId, ...operation } = shipOperation;
  const escalated = (reason: string, findingId: Id = operation.operationKey): GateExit => ({
    result: "escalated",
    findingId,
    reason,
  });
  let voids = 0;
  while (voids < MAX_VOIDS) {
    state.approval = null;
    state.operation = null;
    await run.running();

    const proposed: ProposalReceipt | null = await run.during(
      orNull(run.call.proposeEffect({ commandId: newCommandId(), scope, ...operation })),
    );
    const allowed = proposed?.disposition === "allowed" || proposed?.disposition === "approval_pending";
    if (!allowed || proposed.operationId === undefined) return escalated("proposal_not_allowed", proposed?.proposalId);

    const { operationKey } = operation;
    const previousApprovalId = state.usedApprovals.findLast((used) => used.operationKey === operationKey)?.approvalId;
    const verdict = await run.during(
      orNull(
        run.call.assessGate({
          gateKind: "ship",
          scope,
          operationKey,
          ...(previousApprovalId === undefined ? {} : { previousApprovalId }),
        }),
      ),
    );
    if (verdict === null) return escalated("gate_not_assessed");
    const decision = gateDecision(verdict, shipOperation);
    if (decision.next === "leave") return decision.exit;

    // Set before the request: the answer may arrive before the request returns.
    const { approvalId, scopeDigest } = decision.scope;
    if (state.usedApprovals.some((used) => used.approvalId === approvalId)) {
      return escalated("approval_reused", approvalId);
    }
    state.usedApprovals.push({ operationKey, approvalId });
    state.approval = { approvalId, scopeDigest, state: "pending" };
    const opened = await run.during(
      orNull(
        run.call.requestApproval({
          variant: "open",
          scope,
          authorizationRef: verdict.assessmentRef,
          proposalRef: proposed.proposalId,
          approvalScope: decision.scope,
        }),
      ),
    );
    if (opened?.approvalId !== approvalId || opened.scopeDigest !== scopeDigest) {
      return escalated("approval_mismatch", approvalId);
    }
    await run.waitUntil(() => state.approval?.state !== "pending");
    switch (state.approval?.state) {
      case "denied":
        return { result: "finding", findingId: approvalId, kind: "rejected" };
      case "expired":
        return escalated("approval_expired", approvalId);
      case "approved": {
        const end = await dispatchAll(run, scope, shipOperation, {
          operationId: proposed.operationId,
          approvalId,
          digestOf: (stepId) => stepScopeDigest(decision.scope, shipOperation, stepId),
        });
        if (end === "not_started") break;
        if (end !== "complete") return escalated(end, approvalId);
        const accepted = await run.during(
          orNull(run.call.recordAccepted({ scope, operationKey, approvalId, mergeStepId })),
        );
        // A stored revision proves this ship only when it names the approval just used.
        const proven = accepted?.integrityDecisionRef === approvalId;
        return proven
          ? { result: "shipped", revisionRef: accepted.revisionRef }
          : escalated("acceptance_not_recorded", approvalId);
      }
    }
    // Voided, or used up before anything was sent. A revocation is not the operation's fault, so it is free.
    if (state.approval?.voidCause !== "revoked") voids += 1;
  }
  return escalated("approval_voided_repeatedly");
}

interface Authority {
  readonly operationId: Id;
  readonly approvalId: Id;
  digestOf(stepId: Id): `sha256:${string}` | undefined;
}

/** Dispatches the steps in order. `not_started` when the approval went away before any; else why it stopped. */
async function dispatchAll(
  run: ItemRun,
  scope: Scope,
  operation: ShipOperation,
  authority: Authority,
): Promise<string> {
  const { state } = run;
  const { operationId, approvalId } = authority;
  const planned = planOperation(effectIntent(operation), null);
  if (!planned.ok) return planned.error.problem;
  let plan: OperationPlan = planned.value;
  state.operation = plan;
  /** Applies one event and gives the time of the next probe, if the machine asks for one. */
  const apply = (stepId: Id, event: StepEvent): Instant | null => {
    const applied = applyStepEvent(plan, stepId, event);
    if (!applied.ok) throw ApplicationFailure.nonRetryable(`${event.type} was refused`, "invalid_transition");
    plan = applied.value.plan;
    state.operation = plan;
    const probe = applied.value.effects.find((effect) => effect.type === "schedule_probe");
    return probe?.at ?? null;
  };

  for (let next = nextStep(plan); next !== "done"; next = nextStep(plan)) {
    if (next === "blocked") return `operation_${plan.tag}`;
    await run.running();
    const stepId = next.stepKey;
    const digest = authority.digestOf(stepId);
    const lost = plan.tag === "planned" ? "not_started" : "approval_lost_midway";
    const targetRef = operation.steps.find((step) => step.stepId === stepId)?.targetRef;
    if (state.approval?.state !== "approved" || digest === undefined || targetRef === undefined) return lost;
    // Not `during`: a cancel must not leave between the dispatch and what is known of it.
    const answer = await orNull(
      run.call.dispatchStep({
        operationId,
        operationKey: operation.operationKey,
        stepId,
        scope,
        dispatchAttemptId: uuid4(),
        approval: { approvalId, stepScopeDigest: digest },
      }),
    );
    const matches = answer?.operationId === operationId && answer.stepId === stepId;
    const events = dispatchEvents(matches ? answer.receiptState : null, now());
    if (events.length === 0) return lost;
    for (const event of events) apply(stepId, event);
    await prove(run, scope, operationId, { stepId, targetRef }, () => plan, apply);
  }
  return "complete";
}

/** Probes a dispatched step until it is verified or only the owner can say. Only an answer about it counts. */
async function prove(
  run: ItemRun,
  scope: Scope,
  operationId: Id,
  { stepId, targetRef }: Pick<ShipOperation["steps"][number], "stepId" | "targetRef">,
  plan: () => OperationPlan,
  apply: (stepId: Id, event: StepEvent) => Instant | null,
): Promise<void> {
  for (;;) {
    const receipt = plan().steps.find((step) => step.stepKey === stepId)?.receipt;
    if (receipt?.tag !== "observed" && receipt?.tag !== "reconciling") return;
    const probed = await run.during(orNull(run.call.probeStep({ operationId, stepId, scope, from: receipt.tag })));
    const at = now();
    // The workflow is not told the effect's settle time, so no absence counts as proof and nothing is sent twice.
    const ours = probed !== null && (!("targetRef" in probed) || probed.targetRef === targetRef);
    let outcome = classifyProbe(
      ours ? probed : { code: "no_probe_of_this_target", retryable: true },
      { absenceAuthoritativeAfter: "never" },
      { lastDispatchAt: receipt.lastDispatchAt, observedAt: at },
    );
    if (
      receipt.tag === "reconciling" &&
      probed !== null &&
      "evidenceRef" in probed &&
      outcome === "probe_present_matching"
    ) {
      const settle: StepReconciliation = {
        variant: "probe",
        operationId,
        stepId,
        scope,
        probeEvidenceRef: probed.evidenceRef,
        reconcileAttempt: receipt.missedProbes + 1,
      };
      const settled = await run.during(orNull(run.call.reconcileStep(settle)));
      const proven =
        settled?.receiptState === "verified" && settled.operationId === operationId && settled.stepId === stepId;
      if (!proven) outcome = "probe_absent_nonauth_or_unavailable";
    }
    const event: StepEvent =
      outcome === "probe_absent_authoritative" || outcome === "probe_absent_nonauth_or_unavailable"
        ? { type: outcome, at }
        : { type: outcome };
    const probeAt = apply(stepId, event);
    if (probeAt !== null) await run.waitUntil(() => false, probeAt - now());
  }
}
