// The policy side of the cross-machine scenarios, run through the domain's own functions instead of the
// simulator: retry-after-reauthorization, absence-after-observed and final-check-denial-reason. The test
// plays the broker: it keeps the invocation rows, derives approvalValid and the final-check event, and
// applies the effects the machines emit.
import { describe, expect, it } from "bun:test";
import type { ApprovalScope, FinalCheck } from "@acharapakha/factory-contracts";
import {
  type ApprovalEvent,
  type ApprovalState,
  type AuthorizationEffect,
  type AuthorizationEvent,
  type AuthorizationState,
  approval,
  approvalValid,
  authorize,
  finalCheckEvent,
  type InvocationRow,
  matchStepScope,
  openApproval,
  receiveRequest,
  type StepFacts,
} from "../src/index.ts";
import { approvalScope, MERGE, MERGE_ENTRY, OPEN_PR, OPEN_PR_ENTRY, PUSH, PUSH_ENTRY } from "./machine-fixtures.ts";

const OWNER = { eligible: true, stepUpVerified: false };

/** The broker's view: invocation rows keyed (approvalId, stepScopeDigest). */
class Broker {
  attempt = 0;
  rows: InvocationRow[] = [];

  set(approvalId: string, digest: InvocationRow["stepScopeDigest"], state: InvocationRow["state"]): void {
    this.rows = this.rows.filter((r) => !(r.approvalId === approvalId && r.stepScopeDigest === digest));
    this.rows.push({ approvalId, stepScopeDigest: digest, state });
  }

  state(approvalId: string, digest: InvocationRow["stepScopeDigest"]): InvocationRow["state"] | undefined {
    return this.rows.find((r) => r.approvalId === approvalId && r.stepScopeDigest === digest)?.state;
  }

  /** Applies the invocation effects of one authorization transition. */
  apply(effects: readonly AuthorizationEffect[]): void {
    for (const e of effects) {
      if (e.kind === "consume_invocation") this.set(e.invocation.approvalId, e.invocation.stepScopeDigest, "consumed");
      if (e.kind === "release_invocation") this.set(e.invocation.approvalId, e.invocation.stepScopeDigest, "released");
    }
  }
}

function auth(state: AuthorizationState, event: AuthorizationEvent, broker: Broker): AuthorizationState {
  const r = authorize(state, event);
  if (!r.ok) expect.unreachable(`${state.tag} refused ${event.type}`);
  broker.apply(r.value.effects);
  return r.value.state;
}

function apr(state: ApprovalState, event: ApprovalEvent): ApprovalState {
  const r = approval(state, event);
  if (!r.ok) expect.unreachable(`${state.tag} refused ${event.type}: ${r.error.rejected}`);
  return r.value.state;
}

/** request → evaluate → decide (approval needed): the step waits for its approval. */
function pending(step: StepFacts, broker: Broker): AuthorizationState {
  let a = auth(receiveRequest(step), { type: "request", identity: "valid" }, broker);
  a = auth(a, { type: "evaluate", access: "allow", policyRevision: "policy-1" }, broker);
  return auth(a, { type: "decide", need: "approval", floor: true, approverConfigured: true }, broker);
}

/** The broker matches the approved scope for the step and hands it to the waiting authorization. */
function onApproved(a: AuthorizationState, approved: ApprovalState, broker: Broker) {
  return auth(a, { type: "approved", approval: approved, rows: broker.rows }, broker);
}

/** The broker's final check for the request in `state`, bound to its operation, step and approval. */
function check(
  state: AuthorizationState,
  approvalState: ApprovalState,
  broker: Broker,
  overrides: Partial<FinalCheck> = {},
) {
  if (state.tag !== "rechecking") expect.unreachable(`final check outside rechecking: ${state.tag}`);
  const step = state.step;
  const base: FinalCheck = {
    ...(state.invocation === undefined ? {} : { approvalId: state.invocation.approvalId }),
    operationId: step.operationId,
    operationKey: step.operationKey,
    stepId: step.stepId,
    generationValid: true,
    policyRevision: "policy-1",
    targetPreconditionsMatch: true,
    digestMatches: true,
    audienceMatches: true,
    conditionsSatisfied: true,
    revocationClear: true,
    approvalValid: approvalValid(approvalState, step, broker.rows),
    destination: {
      effectClass: step.action,
      targetRef: step.targetRef.object,
      audience: `sha256:${"c".repeat(64)}`,
      reach: "project_active",
      shipping: true,
      triggersExecutor: "no",
      factsRevision: "facts-1",
      checkedAt: "2026-12-22T00:00:00Z",
    },
    result: "allowed",
    evidenceRef: `check-${broker.attempt}`,
    ...overrides,
  };
  const ok = [
    "generationValid",
    "targetPreconditionsMatch",
    "digestMatches",
    "audienceMatches",
    "conditionsSatisfied",
    "revocationClear",
    "approvalValid",
  ] as const;
  return finalCheckEvent(state, { ...base, result: ok.every((f) => base[f]) ? base.result : "denied" });
}

/** dispatch_requested → final check → (if authorized) dispatch.started reserves → observed consumes. */
function dispatch(a: AuthorizationState, approvalState: ApprovalState, broker: Broker) {
  let s = auth(a, { type: "dispatch_requested", evidenceRef: `check-${++broker.attempt}` }, broker);
  s = auth(s, check(s, approvalState, broker), broker);
  if (s.tag !== "authorized") return s;
  if (s.invocation !== undefined) broker.set(s.invocation.approvalId, s.invocation.stepScopeDigest, "reserved");
  return auth(s, { type: "effect_observed" }, broker);
}

const gate = (approvalId: string, steps: ApprovalScope["steps"]): ApprovalState =>
  apr(openApproval(approvalScope({ approvalId, steps })), {
    type: "approve",
    expectedDigest: approvalScope().scopeDigest,
    approver: OWNER,
  });

describe("scenarios", () => {
  // Why: reauthorizing a vanished push must keep the consumed row under the first approval, so its exhausted
  // scope is never reopened, while that approval's unused open_pr scope still works and a replay is denied.
  it("retry-after-reauthorization: a reauthorized step keeps its consumed row; the other scope still runs", () => {
    const broker = new Broker();
    let first = gate("apr-1", [PUSH_ENTRY, OPEN_PR_ENTRY]);

    let push = onApproved(pending(PUSH, broker), first, broker);
    push = dispatch(push, first, broker);
    if (push.tag !== "consumed") expect.unreachable();
    first = apr(first, { type: "step_consumed", rows: broker.rows });
    expect(first.tag, "open_pr is still unused").toBe("approved");

    // The observed push is later found authoritatively absent: the consumed authorization is not reopened.
    if (authorize(push, { type: "dispatch_ended_without_effect", reserved: true }).ok) expect.unreachable();
    expect(matchStepScope(first.scope, PUSH, broker.rows)).toStrictEqual({ ok: false, error: "at_limit" });

    let second = gate("apr-2", [PUSH_ENTRY]);
    const retry = dispatch(onApproved(pending(PUSH, broker), second, broker), second, broker);
    if (retry.tag !== "consumed") expect.unreachable();
    second = apr(second, { type: "step_consumed", rows: broker.rows });
    expect(broker.state("apr-1", PUSH_ENTRY.stepScopeDigest), "the first row stays").toBe("consumed");
    expect(broker.state("apr-2", PUSH_ENTRY.stepScopeDigest)).toBe("consumed");

    // A replay of push under the first approval, from an allowed authorization, is denied at its final check.
    const replay: AuthorizationState = {
      tag: "allowed",
      evidenceRefs: [],
      step: PUSH,
      policyRevision: "policy-1",
      invocation: { approvalId: "apr-1", stepScopeDigest: PUSH_ENTRY.stepScopeDigest },
    };
    const denied = dispatch(replay, first, broker);
    expect(denied.tag === "denied" && denied.denial).toStrictEqual({ reason: "final_check_denied" });

    const pr = dispatch(onApproved(pending(OPEN_PR, broker), first, broker), first, broker);
    if (pr.tag !== "consumed") expect.unreachable();
    first = apr(first, { type: "step_consumed", rows: broker.rows });
    expect([first.tag, second.tag]).toStrictEqual(["consumed", "consumed"]);
  });

  // Why: a dispatch that ended without an effect gives its reservation back and must pass a fresh final check;
  // once observed, the invocation is consumed for good.
  it("absence-after-observed: a release only before observation; a consumed invocation is never given back", () => {
    const broker = new Broker();
    const first = gate("apr-1", [PUSH_ENTRY]);
    let push = onApproved(pending(PUSH, broker), first, broker);
    push = auth(push, { type: "dispatch_requested", evidenceRef: `check-${++broker.attempt}` }, broker);
    push = auth(push, check(push, first, broker), broker);
    broker.set("apr-1", PUSH_ENTRY.stepScopeDigest, "reserved");
    push = auth(push, { type: "dispatch_ended_without_effect", reserved: true }, broker);
    if (push.tag !== "allowed") expect.unreachable();
    expect(broker.state("apr-1", PUSH_ENTRY.stepScopeDigest)).toBe("released");
    push = dispatch(push, first, broker);
    if (push.tag !== "consumed") expect.unreachable();
    expect(broker.state("apr-1", PUSH_ENTRY.stepScopeDigest)).toBe("consumed");
    for (const type of ["dispatch_ended_without_effect", "dispatch_requested", "effect_observed"] as const) {
      const event: AuthorizationEvent =
        type === "dispatch_ended_without_effect"
          ? { type, reserved: true }
          : type === "dispatch_requested"
            ? { type, evidenceRef: "unused" }
            : { type };
      if (authorize(push, event).ok) expect.unreachable(type);
    }
    if (apr(first, { type: "step_consumed", rows: broker.rows }).tag !== "consumed") expect.unreachable();
  });

  // Why: a red CI on the merge head denies the merge as condition_unmet and keeps the approval; a revocation is
  // a plain denial; and a new commit voids the approval for every step.
  it("final-check-denial-reason: an unmet condition keeps the approval; any other failure is a denial", () => {
    const broker = new Broker();
    let gateApproval = gate("apr-1", [MERGE_ENTRY]);
    const merge = auth(
      onApproved(pending(MERGE, broker), gateApproval, broker),
      { type: "dispatch_requested", evidenceRef: `check-${++broker.attempt}` },
      broker,
    );

    const red = authorize(merge, check(merge, gateApproval, broker, { conditionsSatisfied: false }));
    if (!red.ok) expect.unreachable();
    expect(red.value.state.tag === "denied" && red.value.state.denial).toStrictEqual({ reason: "condition_unmet" });
    if (red.value.effects.some((e) => e.kind === "void_approval")) expect.unreachable("the approval stands");

    const revoked = authorize(
      merge,
      check(merge, gateApproval, broker, { conditionsSatisfied: false, revocationClear: false }),
    );
    if (!revoked.ok) expect.unreachable();
    expect(revoked.value.state.tag === "denied" && revoked.value.state.denial).toStrictEqual({
      reason: "final_check_denied",
    });

    const moved = authorize(
      merge,
      check(merge, gateApproval, broker, { result: "reassessment_required", policyRevision: "policy-2" }),
    );
    if (!moved.ok) expect.unreachable();
    expect(moved.value.effects).toStrictEqual([{ kind: "void_approval", approvalId: "apr-1" }]);
    gateApproval = apr(gateApproval, { type: "digest_changed" });
    if (gateApproval.tag !== "voided") expect.unreachable();
    expect(approvalValid(gateApproval, MERGE, broker.rows)).toBe(false);
  });
});
