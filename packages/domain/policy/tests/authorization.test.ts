// The authorization machine through its seam, `authorize(state, event)`: every row of the machine fires
// with the state and effects the design gives it, every guard is checked holding and failing, every
// event a state does not list is refused, and a final check maps to exactly one event.
import { describe, expect, it } from "bun:test";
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

/** A passing final check run for the approved push of this request. */
const CHECK: FinalCheck = {
  approvalId: "apr-1",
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

const bound = (fields: Partial<FinalCheck> = {}): FinalCheck => ({ ...CHECK, ...fields });
/** The same check run for a request that needed no approval. */
const unapproved = (fields: Partial<FinalCheck> = {}): FinalCheck => {
  const { approvalId: _, ...rest } = bound(fields);
  return rest;
};
const LIVE = { tag: "approved", scope: approvalScope() } as const;

/** One state per tag; the cleared ones hold the invocation of an approved push. */
const STATES = {
  received: { tag: "received", step },
  rejected: { tag: "rejected", step, reason: "unauthenticated" },
  identified: { tag: "identified", step },
  evaluated: { tag: "evaluated", step, evidenceRefs: [], policyRevision: REV },
  det_checking: { tag: "det_checking", step, evidenceRefs: [], policyRevision: REV },
  approval_pending: { tag: "approval_pending", step, evidenceRefs: [], policyRevision: REV },
  allowed: { tag: "allowed", step, evidenceRefs: [], policyRevision: REV, invocation: INV },
  rechecking: { tag: "rechecking", step, evidenceRefs: ["ev-1"], policyRevision: REV, invocation: INV },
  authorized: { tag: "authorized", step, evidenceRefs: ["ev-1"], policyRevision: REV, invocation: INV },
  consumed: { tag: "consumed", step, evidenceRefs: ["ev-1"], policyRevision: REV, invocation: INV },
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
  approved: { type: "approved", approval: LIVE, rows: [] },
  approval_denied: { type: "approval_denied" },
  approval_expired: { type: "approval_expired" },
  approval_voided: { type: "approval_voided" },
  dispatch_requested: { type: "dispatch_requested", evidenceRef: "ev-1" },
  final_check_allowed: { type: "final_check_allowed", check: bound() },
  final_check_reassessment_required: {
    type: "final_check_reassessment_required",
    check: bound({ result: "reassessment_required", policyRevision: "policy-2" }),
  },
  final_check_denied: { type: "final_check_denied", check: bound({ result: "denied", digestMatches: false }) },
  final_check_condition_unmet: {
    type: "final_check_condition_unmet",
    check: bound({ result: "denied", conditionsSatisfied: false }),
  },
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
const NO_INV = { step, evidenceRefs: [], policyRevision: REV } as const;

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
  "allowed.dispatch_requested.denied": {
    from: { ...STATES.allowed, evidenceRefs: ["ev-1"] },
    event: EVENTS.dispatch_requested,
    ...denied({ reason: "invalid_dispatch" }),
  },
  "allowed.dispatch_requested.rechecking": {
    from: STATES.allowed,
    event: EVENTS.dispatch_requested,
    to: STATES.rechecking,
    effects: [{ kind: "run_final_check", evidenceRef: "ev-1" }],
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
    to: { ...STATES.evaluated, evidenceRefs: ["ev-1"], policyRevision: "policy-2" },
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
    to: { ...STATES.allowed, evidenceRefs: ["ev-1"] },
    effects: [{ kind: "release_invocation", invocation: INV }],
  },
  "approval_pending.approved.denied": {
    from: STATES.approval_pending,
    event: {
      type: "approved",
      approval: { tag: "approved", scope: approvalScope({ steps: [OTHER_PAYLOAD] }) },
      rows: [],
    },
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
  if (!r.ok) expect.unreachable(`${state.tag} refused ${event.type}: ${r.error.rejected}`);
  return r.value;
}

/** A value as it may arrive across a trust boundary: parsed JSON, which the types cannot vouch for. */
function untrusted<T>(value: unknown): T {
  const parsed: T = JSON.parse(JSON.stringify(value));
  return parsed;
}

describe("authorization", () => {
  // Why: the rows below are the design's whole table; a transition added to the machine file without a row
  // here would go untested.
  it("the rows are exactly the transitions of the machine file", () => {
    expect<unknown>(
      Object.keys(ROWS)
        .map((id) => id.replace(/\.when_.*$/, ""))
        .sort(),
    ).toStrictEqual(machineRows("authorization"));
  });

  // Why: each row is the design's contract for the broker and gateway; a wrong next state or a missing effect
  // (an unreleased reservation, an approval not voided) breaks the step-scope accounting.
  it("every transition of the machine enters its state and emits its effects", () => {
    for (const [id, row] of Object.entries(ROWS)) {
      const got = next(row.from, row.event);
      expect(got.state, id).toStrictEqual(row.to);
      expect(got.effects, id).toStrictEqual(row.effects);
    }
  });

  // Why: a superseded or unauthenticated caller must never reach evaluation, and only a valid identity passes.
  it("request: only a valid identity is identified; each invalid one is rejected with its reason", () => {
    if (next(STATES.received, { type: "request", identity: "valid" }).state.tag !== "identified") expect.unreachable();
    const cases = [
      ["invalid_token", "unauthenticated"],
      ["project_mismatch", "unauthenticated"],
      ["fence_stale", "attempt_superseded"],
    ] as const;
    for (const [identity, reason] of cases) {
      expect(next(STATES.received, { type: "request", identity }).state).toStrictEqual({
        tag: "rejected",
        step,
        reason,
      });
    }
  });

  // Why: a hard-deny floor or ACL denial must end the request with no prompt; only an ACL allow goes on.
  it("evaluate: only an allow is evaluated, under the revision it names", () => {
    expect(
      next(STATES.identified, { type: "evaluate", access: "allow", policyRevision: "policy-9" }).state,
    ).toStrictEqual({
      tag: "evaluated",
      step,
      evidenceRefs: [],
      policyRevision: "policy-9",
    });
    for (const access of ["hard_deny", "acl_deny"] as const) {
      expect(next(STATES.identified, { type: "evaluate", access, policyRevision: REV }).state).toStrictEqual({
        tag: "denied",
        step,
        denial: { reason: access },
      });
    }
  });

  // Why: the decide guards are tried in order and a floor must never be passed without a human; every
  // combination of need, floor and approver is checked against the design's outcome, so each guard is seen
  // holding and failing.
  it("decide: every requirement reaches the design's outcome, and a floor always needs an approver", () => {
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
      expect(got, `need=${n} floor=${floor} approver=${approver}`).toBe(outcome);
    }
  });

  // Why: an approval allows only through its own free entry for this exact step; another digest, step, target
  // or an entry at its limit must be denied, or one approval could be spent twice or on a different effect.
  it("approved: only a free entry of this approval for exactly this step allows it", () => {
    const only = (e: ApprovalStepScope) => approvalScope({ steps: [e] });
    const cases: readonly [ApprovalScope, readonly InvocationRow[], string][] = [
      [only(PUSH_ENTRY), [], "allowed"],
      [only(OTHER_PAYLOAD), [], "digest_changed"],
      [only(entry(MERGE, PUSH_ENTRY.stepScopeDigest)), [], "scope_mismatch"],
      [only(entry(OPEN_PR, PUSH_ENTRY.stepScopeDigest)), [], "scope_mismatch"],
      [
        only(
          entry({ ...PUSH, targetRef: { ...PUSH.targetRef, object: "refs/heads/main" } }, PUSH_ENTRY.stepScopeDigest),
        ),
        [],
        "scope_mismatch",
      ],
      [only(entry({ ...PUSH, operationKey: "op-head-2" }, PUSH_ENTRY.stepScopeDigest)), [], "scope_mismatch"],
      [only(PUSH_ENTRY), [row("apr-1", PUSH_ENTRY, "consumed")], "at_limit"],
      [only(PUSH_ENTRY), [row("apr-1", PUSH_ENTRY, "reserved")], "at_limit"],
      [only(PUSH_ENTRY), [row("apr-1", PUSH_ENTRY, "released"), row("apr-9", PUSH_ENTRY, "consumed")], "allowed"],
    ];
    for (const [approval, rows, outcome] of cases) {
      const s = next(STATES.approval_pending, {
        type: "approved",
        approval: { tag: "approved", scope: approval },
        rows,
      }).state;
      expect<unknown>(s.tag === "denied" ? s.denial.reason : s.tag, JSON.stringify([approval.steps[0], rows])).toBe(
        outcome,
      );
    }
    const other = next(STATES.approval_pending, {
      type: "approved",
      approval: { tag: "approved", scope: approvalScope({ approvalId: "apr-7" }) },
      rows: [],
    });
    expect(
      other.state.tag === "allowed" && other.state.invocation,
      "the invocation is keyed by the approval that allowed it",
    ).toStrictEqual({
      approvalId: "apr-7",
      stepScopeDigest: PUSH_ENTRY.stepScopeDigest,
    });
  });

  // Why: a reservation is given back only when the attempt reserved one under an approval; releasing one that
  // was never reserved, or none at all, would let a scope be used twice.
  it("dispatch_ended_without_effect releases an invocation only when one was reserved under an approval", () => {
    expect(next(STATES.authorized, { type: "dispatch_ended_without_effect", reserved: false }).effects).toStrictEqual(
      [],
    );
    const malformed = JSON.parse(JSON.stringify({ type: "dispatch_ended_without_effect", reserved: "true" }));
    expect(next(STATES.authorized, malformed).effects, "only reserved === true releases").toStrictEqual([]);
    const free: AuthorizationState = { tag: "authorized", ...NO_INV };
    expect(next(free, { type: "dispatch_ended_without_effect", reserved: true }).effects).toStrictEqual([]);
    expect(next(free, EVENTS.effect_observed).effects, "nothing to consume without an approval").toStrictEqual([]);
    const reassess = unapproved({ result: "reassessment_required" });
    expect(
      next(
        { tag: "rechecking", ...NO_INV, evidenceRefs: ["ev-1"] },
        { type: "final_check_reassessment_required", check: reassess },
      ).effects,
    ).toStrictEqual([]);
  });

  // Why: an event a state does not list must fail with a typed refusal naming the state and event, never be
  // ignored; final states accept nothing, so a denied or consumed authorization is never reused.
  it("every event a state does not list is refused, and final states accept none", () => {
    const accepted = new Set(Object.keys(ROWS).map((id) => id.split(".").slice(0, 2).join(".")));
    for (const state of Object.values(STATES)) {
      for (const event of Object.values(EVENTS)) {
        const r = authorize(state, event);
        expect(r.ok, `${state.tag} + ${event.type}`).toBe(accepted.has(`${state.tag}.${event.type}`));
        if (!r.ok) expect(r.error).toStrictEqual({ rejected: "invalid_transition", state, event });
      }
    }
    for (const tag of ["rejected", "denied", "consumed"] as const) {
      if (!Object.values(EVENTS).every((e) => !authorize(STATES[tag], e).ok)) expect.unreachable(tag);
    }
  });

  // Why: a red CI must not void the approval and must route the operation, while any other denial is a plain
  // denial; an `allowed` result with a failed field must never authorize.
  it("finalCheckEvent: one event per check; condition_unmet only when conditionsSatisfied alone fails", () => {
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
      expect(finalCheckEvent(STATES.rechecking, bound(fields)).type, JSON.stringify(fields)).toBe(event);
  });

  // Why: a reassessment re-evaluates under the revision the final check ran against, not the stale one; and a
  // passing check run under another revision than the request was evaluated against must not authorize.
  it("finalCheckEvent: a check under another policy revision is a reassessment, never allowed", () => {
    const newer = finalCheckEvent(STATES.rechecking, bound({ policyRevision: "policy-5" }));
    if (newer.type !== "final_check_reassessment_required") expect.unreachable();
    expect(next(STATES.rechecking, newer).state).toStrictEqual({
      tag: "evaluated",
      step,
      evidenceRefs: ["ev-1"],
      policyRevision: "policy-5",
    });
    const stale = authorize(STATES.rechecking, {
      type: "final_check_allowed",
      check: bound({ policyRevision: "policy-5" }),
    });
    expect(stale.ok ? stale.value.state.tag : stale.error.rejected).toStrictEqual("final_check_mismatch");
  });

  // Why: allowed needs every check field to hold; each field false on its own, with an `allowed` result, must deny.
  it("finalCheckEvent: an allowed result with any one field false is denied", () => {
    const fields = [
      "generationValid",
      "targetPreconditionsMatch",
      "digestMatches",
      "audienceMatches",
      "conditionsSatisfied",
      "revocationClear",
      "approvalValid",
    ] as const;
    for (const f of fields) {
      expect(finalCheckEvent(STATES.rechecking, bound({ [f]: false })).type, f).toBe("final_check_denied");
    }
  });

  // Why: check fields arrive as data; a truthy non-boolean ("true", 1) or a missing field must fail, never pass.
  it("finalCheckEvent: malformed or missing check fields fail closed", () => {
    for (const bad of ["true", 1, null, undefined]) {
      const check = untrusted<FinalCheck>({ ...CHECK, digestMatches: bad });
      expect(finalCheckEvent(STATES.rechecking, check).type, String(bad)).toBe("final_check_denied");
      const revoked = untrusted<FinalCheck>({ ...CHECK, result: "reassessment_required", revocationClear: bad });
      expect(finalCheckEvent(STATES.rechecking, revoked).type, `revocation ${String(bad)}`).toBe("final_check_denied");
    }
  });

  // Why: a final check is the authority for one dispatch attempt of one request; a bare event, another request's
  // check, a check for another approval, or an event that disagrees with its check must never authorize.
  it("final-check events are accepted only with this request's check, and only as the event it derives", () => {
    const refused = (event: AuthorizationEvent, state: AuthorizationState = STATES.rechecking) => {
      const r = authorize(state, event);
      return r.ok ? `accepted as ${r.value.state.tag}` : r.error.rejected;
    };
    expect(refused(untrusted<AuthorizationEvent>({ type: "final_check_allowed" }))).toBe("final_check_not_bound");
    expect(refused(untrusted<AuthorizationEvent>({ type: "final_check_allowed", check: null }))).toBe(
      "final_check_not_bound",
    );
    const allowed = (check: FinalCheck): AuthorizationEvent => ({ type: "final_check_allowed", check });
    expect(refused(allowed(bound({ operationId: "op-2" })))).toBe("final_check_not_bound");
    expect(refused(allowed(bound({ stepId: "merge" })))).toBe("final_check_not_bound");
    expect(refused(allowed(bound({ operationKey: "op-head-2" })))).toBe("final_check_not_bound");
    expect(refused(allowed(bound({ approvalId: "apr-9" })))).toBe("final_check_not_bound");
    expect(refused(allowed(unapproved())), "a check without the approval").toBe("final_check_not_bound");
    expect(refused(allowed(bound()), { tag: "rechecking", ...NO_INV, evidenceRefs: ["ev-1"] })).toBe(
      "final_check_not_bound",
    );
    expect(refused(allowed(bound({ result: "denied" })))).toBe("final_check_mismatch");
    expect(refused(allowed(bound({ digestMatches: false })))).toBe("final_check_mismatch");
    expect(
      refused({ type: "final_check_denied", check: bound() }),
      "a passing check cannot be replayed as another outcome",
    ).toBe("final_check_mismatch");
    expect(refused(allowed(bound()))).toBe("accepted as authorized");
  });

  // Why: an approval authorizes only while it is live and under the request's policy; a revoked, voided, consumed
  // or pending approval, or one opened under another revision, must deny even with a matching entry.
  it("approved: only a live approval under this request's policy revision allows the step", () => {
    const scope = approvalScope();
    const cases: readonly [Parameters<typeof authorize>[1], string][] = [
      [{ type: "approved", approval: { tag: "voided", scope, cause: "revoked" }, rows: [] }, "approval_not_live"],
      [{ type: "approved", approval: { tag: "consumed", scope }, rows: [] }, "approval_not_live"],
      [{ type: "approved", approval: { tag: "pending", scope }, rows: [] }, "approval_not_live"],
      [{ type: "approved", approval: { tag: "expired", scope }, rows: [] }, "approval_not_live"],
      [
        {
          type: "approved",
          approval: { tag: "approved", scope: approvalScope({ policyRevision: "policy-0" }) },
          rows: [],
        },
        "policy_changed",
      ],
      [{ type: "approved", approval: LIVE, rows: [] }, "allowed"],
    ];
    for (const [event, outcome] of cases) {
      const s = next(STATES.approval_pending, event).state;
      expect<unknown>(s.tag === "denied" ? s.denial.reason : s.tag, JSON.stringify(event)).toBe(outcome);
    }
  });

  // Why: a floor or an approver flag that is missing or malformed must never open an automatic route.
  it("decide: a missing or malformed floor counts as a floor; a missing approver as none", () => {
    const decide = (value: unknown) => untrusted<AuthorizationEvent>(value);
    const outcome = (e: AuthorizationEvent) => {
      const s = next(STATES.evaluated, e).state;
      return s.tag === "denied" ? `denied:${s.denial.reason}` : s.tag;
    };
    for (const floor of [undefined, "false", 0, null]) {
      expect(outcome(decide({ type: "decide", need: "none", floor, approverConfigured: true }))).toBe(
        "approval_pending",
      );
      expect(outcome(decide({ type: "decide", need: "deterministic", floor, approverConfigured: false }))).toBe(
        "denied:no_approver",
      );
    }
    for (const approverConfigured of [undefined, "true", 1]) {
      expect(
        outcome(decide({ type: "decide", need: "approval", floor: false, approverConfigured })),
        `no floor, approver ${String(approverConfigured)}`,
      ).toBe("denied:undecidable");
      expect(outcome(decide({ type: "decide", need: "approval", floor: true, approverConfigured }))).toBe(
        "denied:no_approver",
      );
    }
  });

  // Why: the entry point builds the only legal start, so no caller can open an authorization mid-way.
  it("receiveRequest starts at received with the step it was given", () => {
    expect(receiveRequest(OPEN_PR)).toStrictEqual({ tag: "received", step: OPEN_PR });
  });

  it("a retry cannot hand the same final check to receipt twice", () => {
    const first = next(STATES.allowed, EVENTS.dispatch_requested).state;
    const sent = next(first, EVENTS.final_check_allowed);
    if (sent.effects[0]?.kind !== "hand_to_receipt") expect.unreachable();
    const retry = next(sent.state, EVENTS.dispatch_ended_without_effect).state;
    expect(next(retry, EVENTS.dispatch_requested).state).toStrictEqual(denied({ reason: "invalid_dispatch" }).to);
    const second = next(retry, { type: "dispatch_requested", evidenceRef: "ev-2" }).state;
    const replay = authorize(second, EVENTS.final_check_allowed);
    if ((replay.ok ? "accepted" : replay.error.rejected) !== "final_check_not_bound") expect.unreachable();
    if (next(second, { type: "final_check_allowed", check: bound({ evidenceRef: "ev-2" }) }).state.tag !== "authorized")
      expect.unreachable();
  });

  it("reassessment keeps previous attempt references even after another dispatch", () => {
    const reassessed = next(STATES.rechecking, EVENTS.final_check_reassessment_required).state;
    const allowed = next(reassessed, need("none")).state;
    const second = next(allowed, { type: "dispatch_requested", evidenceRef: "ev-2" }).state;
    const check = unapproved({ evidenceRef: "ev-2", policyRevision: "policy-2" });
    const sent = next(second, { type: "final_check_allowed", check }).state;
    const retry = next(sent, EVENTS.dispatch_ended_without_effect).state;
    for (const evidenceRef of ["ev-1", "ev-2", " ", undefined]) {
      const event = untrusted<AuthorizationEvent>({ type: "dispatch_requested", evidenceRef });
      expect(next(retry, event).state).toStrictEqual(denied({ reason: "invalid_dispatch" }).to);
    }
  });

  it("a legacy raw approval scope or malformed live state gets a typed denial", () => {
    for (const approval of [
      approvalScope(),
      null,
      { tag: "approved" },
      { ...LIVE, scope: { ...LIVE.scope, steps: [null] } },
    ]) {
      const event = untrusted<AuthorizationEvent>({ type: "approved", approval, rows: [] });
      expect(next(STATES.approval_pending, event).state).toStrictEqual(denied({ reason: "approval_not_live" }).to);
    }
  });
});
