// The authorization machine through its seam, `authorize(state, event)`: every row of the machine fires
// with the state and effects the design gives it, every guard is checked holding and failing, every
// event a state does not list is refused, and a final check maps to exactly one event.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ApprovalScope, ApprovalStepScope, FinalCheck } from "@acharapakha/factory-contracts";
import {
  type AuthorizationEffect,
  type AuthorizationEvent,
  type AuthorizationState,
  authorize,
  type FinalCheckEventType,
  finalCheckEvent,
  type InvocationKey,
  type InvocationRow,
  type Requirement,
  receiveRequest,
} from "../src/index.ts";
import { machineRows } from "./machine-file.ts";
import { approvalScope, entry, MERGE, OPEN_PR, PUSH, PUSH_ENTRY, row } from "./machine-fixtures.ts";

const REV = "policy-1";
const OTHER_PAYLOAD = entry(
  { ...PUSH, finalRepresentationDigest: `sha256:${"9".repeat(64)}` },
  PUSH_ENTRY.stepScopeDigest,
);
const INV: InvocationKey = { approvalId: "apr-1", stepScopeDigest: PUSH_ENTRY.stepScopeDigest };
const step = PUSH;

/** One state per tag; the cleared ones hold the invocation of an approved push. */
const STATES = {
  received: { tag: "received", step },
  rejected: { tag: "rejected", step, reason: "unauthenticated" },
  identified: { tag: "identified", step },
  evaluated: { tag: "evaluated", step, policyRevision: REV },
  det_checking: { tag: "det_checking", step, policyRevision: REV },
  approval_pending: { tag: "approval_pending", step, policyRevision: REV },
  allowed: { tag: "allowed", step, policyRevision: REV, invocation: INV },
  rechecking: { tag: "rechecking", step, policyRevision: REV, invocation: INV },
  authorized: { tag: "authorized", step, policyRevision: REV, invocation: INV },
  consumed: { tag: "consumed", step, policyRevision: REV, invocation: INV },
  denied: { tag: "denied", step, denial: { reason: "approval_denied" } },
} as const satisfies { readonly [T in AuthorizationState["tag"]]: Extract<AuthorizationState, { tag: T }> };

const need = (
  n: Requirement["need"],
  floor = false,
  approverConfigured = true,
): Extract<AuthorizationEvent, { type: "decide" }> => ({
  type: "decide",
  need: n,
  floor,
  approverConfigured,
});

/** One event per type, each the variant that fires the unguarded row when there is one. */
const EVENTS = {
  request: { type: "request", identity: "valid" },
  evaluate: { type: "evaluate", access: "allow", policyRevision: REV },
  decide: need("approval", false, false),
  checks_pass: { type: "checks_pass" },
  checks_fail_reviewable: { type: "checks_fail_reviewable", check: "secret_scan" },
  checks_fail_final: { type: "checks_fail_final", check: "destination" },
  approved: { type: "approved", approval: approvalScope(), rows: [] },
  approval_denied: { type: "approval_denied" },
  approval_expired: { type: "approval_expired" },
  approval_voided: { type: "approval_voided" },
  dispatch_requested: { type: "dispatch_requested" },
  final_check_allowed: { type: "final_check_allowed" },
  final_check_reassessment_required: { type: "final_check_reassessment_required", policyRevision: "policy-2" },
  final_check_denied: { type: "final_check_denied" },
  final_check_condition_unmet: { type: "final_check_condition_unmet" },
  dispatch_ended_without_effect: { type: "dispatch_ended_without_effect", reserved: true },
  effect_observed: { type: "effect_observed" },
} as const satisfies { readonly [T in AuthorizationEvent["type"]]: Extract<AuthorizationEvent, { type: T }> };

interface Row {
  readonly from: AuthorizationState;
  readonly event: AuthorizationEvent;
  readonly to: AuthorizationState;
  readonly effects: readonly AuthorizationEffect[];
}

const denied = (denial: Extract<AuthorizationState, { tag: "denied" }>["denial"]): Pick<Row, "to" | "effects"> => ({
  to: { tag: "denied", step, denial },
  effects: [{ kind: "denied", denial }],
});
const NO_INV = { step, policyRevision: REV } as const;

/** Every transition of the machine file, keyed `from.event.to`. Expected values are the design table's. */
const ROWS: Readonly<Record<string, Row>> = {
  "received.request.rejected": {
    from: STATES.received,
    event: { type: "request", identity: "fence_stale" },
    to: { tag: "rejected", step, reason: "attempt_superseded" },
    effects: [{ kind: "rejected", reason: "attempt_superseded" }],
  },
  "received.request.identified": {
    from: STATES.received,
    event: EVENTS.request,
    to: STATES.identified,
    effects: [],
  },
  "identified.evaluate.denied": {
    from: STATES.identified,
    event: { type: "evaluate", access: "hard_deny", policyRevision: REV },
    ...denied({ reason: "hard_deny" }),
  },
  "identified.evaluate.evaluated": {
    from: STATES.identified,
    event: EVENTS.evaluate,
    to: STATES.evaluated,
    effects: [],
  },
  "evaluated.decide.allowed": {
    from: STATES.evaluated,
    event: need("none"),
    to: { tag: "allowed", ...NO_INV },
    effects: [{ kind: "record_decision", decision: "allowed" }],
  },
  "evaluated.decide.det_checking": {
    from: STATES.evaluated,
    event: need("deterministic"),
    to: STATES.det_checking,
    effects: [{ kind: "run_deterministic_checks" }],
  },
  "evaluated.decide.denied.when_floor_no_approver": {
    from: STATES.evaluated,
    event: need("approval", true, false),
    ...denied({ reason: "no_approver" }),
  },
  "evaluated.decide.approval_pending": {
    from: STATES.evaluated,
    event: need("approval"),
    to: STATES.approval_pending,
    effects: [{ kind: "open_approval" }],
  },
  "evaluated.decide.denied": { from: STATES.evaluated, event: EVENTS.decide, ...denied({ reason: "undecidable" }) },
  "det_checking.checks_pass.allowed": {
    from: STATES.det_checking,
    event: EVENTS.checks_pass,
    to: { tag: "allowed", ...NO_INV },
    effects: [{ kind: "record_decision", decision: "allowed" }],
  },
  "det_checking.checks_fail_reviewable.approval_pending": {
    from: STATES.det_checking,
    event: EVENTS.checks_fail_reviewable,
    to: STATES.approval_pending,
    effects: [{ kind: "open_approval" }],
  },
  "det_checking.checks_fail_final.denied": {
    from: STATES.det_checking,
    event: EVENTS.checks_fail_final,
    ...denied({ reason: "check_failed", check: "destination" }),
  },
  "approval_pending.approved.allowed": {
    from: STATES.approval_pending,
    event: EVENTS.approved,
    to: STATES.allowed,
    effects: [{ kind: "record_decision", decision: "allowed" }],
  },
  "approval_pending.approval_denied.denied": {
    from: STATES.approval_pending,
    event: EVENTS.approval_denied,
    ...denied({ reason: "approval_denied" }),
  },
  "approval_pending.approval_expired.denied": {
    from: STATES.approval_pending,
    event: EVENTS.approval_expired,
    ...denied({ reason: "approval_expired" }),
  },
  "approval_pending.approval_voided.denied": {
    from: STATES.approval_pending,
    event: EVENTS.approval_voided,
    ...denied({ reason: "approval_voided" }),
  },
  "allowed.dispatch_requested.rechecking": {
    from: STATES.allowed,
    event: EVENTS.dispatch_requested,
    to: STATES.rechecking,
    effects: [{ kind: "run_final_check" }],
  },
  "rechecking.final_check_allowed.authorized": {
    from: STATES.rechecking,
    event: EVENTS.final_check_allowed,
    to: STATES.authorized,
    effects: [{ kind: "hand_to_receipt" }],
  },
  "rechecking.final_check_reassessment_required.evaluated": {
    from: STATES.rechecking,
    event: EVENTS.final_check_reassessment_required,
    to: { ...STATES.evaluated, policyRevision: "policy-2" },
    effects: [{ kind: "void_approval", approvalId: "apr-1" }],
  },
  "rechecking.final_check_denied.denied": {
    from: STATES.rechecking,
    event: EVENTS.final_check_denied,
    ...denied({ reason: "final_check_denied" }),
  },
  "authorized.dispatch_ended_without_effect.allowed": {
    from: STATES.authorized,
    event: EVENTS.dispatch_ended_without_effect,
    to: STATES.allowed,
    effects: [{ kind: "release_invocation", invocation: INV }],
  },
  "approval_pending.approved.denied": {
    from: STATES.approval_pending,
    event: { type: "approved", approval: approvalScope({ steps: [OTHER_PAYLOAD] }), rows: [] },
    ...denied({ reason: "digest_changed" }),
  },
  "authorized.effect_observed.consumed": {
    from: STATES.authorized,
    event: EVENTS.effect_observed,
    to: STATES.consumed,
    effects: [{ kind: "consume_invocation", invocation: INV }],
  },
  "rechecking.final_check_condition_unmet.denied": {
    from: STATES.rechecking,
    event: EVENTS.final_check_condition_unmet,
    ...denied({ reason: "condition_unmet" }),
  },
};

function next(state: AuthorizationState, event: AuthorizationEvent) {
  const r = authorize(state, event);
  if (!r.ok) assert.fail(`${state.tag} refused ${event.type}: ${r.error.rejected}`);
  return r.value;
}

// Why: the rows below are the design's whole table; a transition added to the machine file without a row
// here would go untested.
test("the rows are exactly the transitions of the machine file", () => {
  assert.deepEqual(
    Object.keys(ROWS)
      .map((id) => id.replace(/\.when_.*$/, ""))
      .sort(),
    machineRows("authorization"),
  );
});

// Why: each row is the design's contract for the broker and gateway; a wrong next state or a missing effect
// (an unreleased reservation, an approval not voided) breaks the step-scope accounting.
test("every transition of the machine enters its state and emits its effects", () => {
  for (const [id, row] of Object.entries(ROWS)) {
    const got = next(row.from, row.event);
    assert.deepEqual(got.state, row.to, id);
    assert.deepEqual(got.effects, row.effects, id);
  }
});

// Why: a superseded or unauthenticated caller must never reach evaluation, and only a valid identity passes.
test("request: only a valid identity is identified; each invalid one is rejected with its reason", () => {
  assert.equal(next(STATES.received, { type: "request", identity: "valid" }).state.tag, "identified");
  const cases = [
    ["invalid_token", "unauthenticated"],
    ["project_mismatch", "unauthenticated"],
    ["fence_stale", "attempt_superseded"],
  ] as const;
  for (const [identity, reason] of cases) {
    assert.deepEqual(next(STATES.received, { type: "request", identity }).state, { tag: "rejected", step, reason });
  }
});

// Why: a hard-deny floor or ACL denial must end the request with no prompt; only an ACL allow goes on.
test("evaluate: only an allow is evaluated, under the revision it names", () => {
  assert.deepEqual(next(STATES.identified, { type: "evaluate", access: "allow", policyRevision: "policy-9" }).state, {
    tag: "evaluated",
    step,
    policyRevision: "policy-9",
  });
  for (const access of ["hard_deny", "acl_deny"] as const) {
    assert.deepEqual(next(STATES.identified, { type: "evaluate", access, policyRevision: REV }).state, {
      tag: "denied",
      step,
      denial: { reason: access },
    });
  }
});

// Why: the decide guards are tried in order and a floor must never be passed without a human; every
// combination of need, floor and approver is checked against the design's outcome, so each guard is seen
// holding and failing.
test("decide: every requirement reaches the design's outcome, and a floor always needs an approver", () => {
  const expected: readonly [Requirement["need"], boolean, boolean, string][] = [
    ["none", false, true, "allowed"],
    ["none", false, false, "allowed"],
    ["deterministic", false, true, "det_checking"],
    ["deterministic", false, false, "det_checking"],
    ["approval", false, true, "approval_pending"],
    ["approval", false, false, "denied:undecidable"],
    ["none", true, true, "approval_pending"],
    ["deterministic", true, true, "approval_pending"],
    ["approval", true, true, "approval_pending"],
    ["none", true, false, "denied:no_approver"],
    ["deterministic", true, false, "denied:no_approver"],
    ["approval", true, false, "denied:no_approver"],
  ];
  for (const [n, floor, approver, outcome] of expected) {
    const s = next(STATES.evaluated, need(n, floor, approver)).state;
    const got = s.tag === "denied" ? `denied:${s.denial.reason}` : s.tag;
    assert.equal(got, outcome, `need=${n} floor=${floor} approver=${approver}`);
  }
});

// Why: an approval allows only through its own free entry for this exact step; another digest, step, target
// or an entry at its limit must be denied, or one approval could be spent twice or on a different effect.
test("approved: only a free entry of this approval for exactly this step allows it", () => {
  const only = (e: ApprovalStepScope) => approvalScope({ steps: [e] });
  const cases: readonly [ApprovalScope, readonly InvocationRow[], string][] = [
    [only(PUSH_ENTRY), [], "allowed"],
    [only(OTHER_PAYLOAD), [], "digest_changed"],
    [only(entry(MERGE, PUSH_ENTRY.stepScopeDigest)), [], "scope_mismatch"],
    [only(entry(OPEN_PR, PUSH_ENTRY.stepScopeDigest)), [], "scope_mismatch"],
    [
      only(entry({ ...PUSH, targetRef: { ...PUSH.targetRef, object: "refs/heads/main" } }, PUSH_ENTRY.stepScopeDigest)),
      [],
      "scope_mismatch",
    ],
    [only(entry({ ...PUSH, operationKey: "op-head-2" }, PUSH_ENTRY.stepScopeDigest)), [], "scope_mismatch"],
    [only(PUSH_ENTRY), [row("apr-1", PUSH_ENTRY, "consumed")], "at_limit"],
    [only(PUSH_ENTRY), [row("apr-1", PUSH_ENTRY, "reserved")], "at_limit"],
    [only(PUSH_ENTRY), [row("apr-1", PUSH_ENTRY, "released"), row("apr-9", PUSH_ENTRY, "consumed")], "allowed"],
  ];
  for (const [approval, rows, outcome] of cases) {
    const s = next(STATES.approval_pending, { type: "approved", approval, rows }).state;
    assert.equal(s.tag === "denied" ? s.denial.reason : s.tag, outcome, JSON.stringify([approval.steps[0], rows]));
  }
  const other = next(STATES.approval_pending, {
    type: "approved",
    approval: approvalScope({ approvalId: "apr-7" }),
    rows: [],
  });
  assert.deepEqual(
    other.state.tag === "allowed" && other.state.invocation,
    {
      approvalId: "apr-7",
      stepScopeDigest: PUSH_ENTRY.stepScopeDigest,
    },
    "the invocation is keyed by the approval that allowed it",
  );
});

// Why: a reservation is given back only when the attempt reserved one under an approval; releasing one that
// was never reserved, or none at all, would let a scope be used twice.
test("dispatch_ended_without_effect releases an invocation only when one was reserved under an approval", () => {
  assert.deepEqual(next(STATES.authorized, { type: "dispatch_ended_without_effect", reserved: false }).effects, []);
  const free: AuthorizationState = { tag: "authorized", ...NO_INV };
  assert.deepEqual(next(free, { type: "dispatch_ended_without_effect", reserved: true }).effects, []);
  assert.deepEqual(next(free, EVENTS.effect_observed).effects, [], "nothing to consume without an approval");
  assert.deepEqual(next({ tag: "rechecking", ...NO_INV }, EVENTS.final_check_reassessment_required).effects, []);
});

// Why: an event a state does not list must fail with a typed refusal naming the state and event, never be
// ignored; final states accept nothing, so a denied or consumed authorization is never reused.
test("every event a state does not list is refused, and final states accept none", () => {
  const accepted = new Set(Object.keys(ROWS).map((id) => id.split(".").slice(0, 2).join(".")));
  for (const state of Object.values(STATES)) {
    for (const event of Object.values(EVENTS)) {
      const r = authorize(state, event);
      assert.equal(r.ok, accepted.has(`${state.tag}.${event.type}`), `${state.tag} + ${event.type}`);
      if (!r.ok) assert.deepEqual(r.error, { rejected: "invalid_transition", state, event });
    }
  }
  for (const tag of ["rejected", "denied", "consumed"] as const) {
    assert.ok(
      Object.values(EVENTS).every((e) => !authorize(STATES[tag], e).ok),
      tag,
    );
  }
});

const CHECK: FinalCheck = {
  operationId: "op-1",
  operationKey: PUSH.operationKey,
  stepId: PUSH.stepId,
  generationValid: true,
  policyRevision: REV,
  targetPreconditionsMatch: true,
  digestMatches: true,
  audienceMatches: true,
  conditionsSatisfied: true,
  revocationClear: true,
  approvalValid: true,
  destination: {
    effectClass: "push",
    targetRef: "refs/heads/task-1",
    audience: `sha256:${"c".repeat(64)}`,
    reach: "project_active",
    shipping: true,
    triggersExecutor: "no",
    factsRevision: "facts-1",
    checkedAt: "2026-12-22T00:00:00Z",
  },
  result: "allowed",
  evidenceRef: "ev-1",
};

// Why: a red CI must not void the approval and must route the operation, while any other denial is a plain
// denial; an `allowed` result with a failed field must never authorize.
test("finalCheckEvent: one event per check; condition_unmet only when conditionsSatisfied alone fails", () => {
  const cases: readonly [Partial<FinalCheck>, FinalCheckEventType][] = [
    [{}, "final_check_allowed"],
    [{ result: "reassessment_required", digestMatches: false }, "final_check_reassessment_required"],
    [{ result: "reassessment_required", revocationClear: false }, "final_check_denied"],
    [{ result: "reassessment_required", generationValid: false }, "final_check_denied"],
    [{ result: "denied" }, "final_check_denied"],
    [{ result: "denied", conditionsSatisfied: false }, "final_check_condition_unmet"],
    [{ result: "denied", conditionsSatisfied: false, revocationClear: false }, "final_check_denied"],
    [{ result: "denied", approvalValid: false }, "final_check_denied"],
    [{ result: "allowed", digestMatches: false }, "final_check_denied"],
    [{ result: "allowed", generationValid: false }, "final_check_denied"],
    [{ result: "allowed", conditionsSatisfied: false }, "final_check_denied"],
  ];
  for (const [fields, event] of cases)
    assert.equal(finalCheckEvent({ ...CHECK, ...fields }).type, event, JSON.stringify(fields));
});

// Why: a reassessment re-evaluates under the revision the final check ran against, not the stale one.
test("finalCheckEvent: a reassessment carries the check's policy revision", () => {
  assert.deepEqual(finalCheckEvent({ ...CHECK, result: "reassessment_required", policyRevision: "policy-5" }), {
    type: "final_check_reassessment_required",
    policyRevision: "policy-5",
  });
});

// Why: the entry point builds the only legal start, so no caller can open an authorization mid-way.
test("receiveRequest starts at received with the step it was given", () => {
  assert.deepEqual(receiveRequest(OPEN_PR), { tag: "received", step: OPEN_PR });
});
