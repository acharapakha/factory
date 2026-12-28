// The approval machine through its seam, `approval(state, event)`: every row fires with the design's state
// and notice, every guard is checked holding and failing, late answers and unlisted events are refused.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type ApprovalEffect,
  type ApprovalEvent,
  type ApprovalRejection,
  type ApprovalState,
  type Approver,
  approval,
  type InvocationRow,
  openApproval,
} from "../src/index.ts";
import { machineRows } from "./machine-file.ts";
import {
  approvalScope,
  MERGE_ENTRY,
  OPEN_PR_ENTRY,
  OTHER_DIGEST,
  PUSH_ENTRY,
  row,
  SCOPE_DIGEST,
} from "./machine-fixtures.ts";

const scope = approvalScope();
const OWNER: Approver = { eligible: true, stepUpVerified: false };

const STATES = {
  pending: { tag: "pending", scope },
  approved: { tag: "approved", scope },
  denied: { tag: "denied", scope },
  expired: { tag: "expired", scope },
  voided: { tag: "voided", scope, cause: "revoked" },
  consumed: { tag: "consumed", scope },
} as const satisfies { readonly [T in ApprovalState["tag"]]: Extract<ApprovalState, { tag: T }> };

const EVENTS = {
  approve: { type: "approve", expectedDigest: SCOPE_DIGEST, approver: OWNER },
  approve_without_owner: { type: "approve_without_owner", expectedDigest: SCOPE_DIGEST, nothingCritical: true },
  deny: { type: "deny" },
  ttl_elapsed: { type: "ttl_elapsed" },
  digest_changed: { type: "digest_changed" },
  policy_tightened: { type: "policy_tightened" },
  revoked: { type: "revoked" },
  item_cancelled: { type: "item_cancelled" },
  step_consumed: { type: "step_consumed", rows: [row("apr-1", PUSH_ENTRY, "consumed")] },
  target_changed: { type: "target_changed" },
} as const satisfies { readonly [T in ApprovalEvent["type"]]: Extract<ApprovalEvent, { type: T }> };

const ALL_CONSUMED: ApprovalEvent = {
  type: "step_consumed",
  rows: [PUSH_ENTRY, OPEN_PR_ENTRY, MERGE_ENTRY].map((e) => row("apr-1", e, "consumed")),
};

const notify = (event: ApprovalEffect["event"]): readonly ApprovalEffect[] => [
  { kind: "notify_authorizations", approvalId: "apr-1", event },
];
const voided = (cause: Extract<ApprovalState, { tag: "voided" }>["cause"]) => ({
  to: { tag: "voided", scope, cause } as const,
  effects: notify("approval_voided"),
});

interface Row {
  readonly from: ApprovalState;
  readonly event: ApprovalEvent;
  readonly to: ApprovalState;
  readonly effects: readonly ApprovalEffect[];
}

const actionScope = approvalScope({ kind: "action", actionKind: "ordinary", steps: [PUSH_ENTRY] });

/** Every transition of the machine file, keyed `from.event.to`. */
const ROWS: Readonly<Record<string, Row>> = {
  "pending.approve.approved": {
    from: STATES.pending,
    event: EVENTS.approve,
    to: STATES.approved,
    effects: notify("approved"),
  },
  "pending.approve_without_owner.approved": {
    from: STATES.pending,
    event: EVENTS.approve_without_owner,
    to: STATES.approved,
    effects: notify("approved"),
  },
  "pending.deny.denied": {
    from: STATES.pending,
    event: EVENTS.deny,
    to: STATES.denied,
    effects: notify("approval_denied"),
  },
  "pending.ttl_elapsed.expired": {
    from: { tag: "pending", scope: actionScope },
    event: EVENTS.ttl_elapsed,
    to: { tag: "expired", scope: actionScope },
    effects: notify("approval_expired"),
  },
  "pending.digest_changed.voided": { from: STATES.pending, event: EVENTS.digest_changed, ...voided("digest_changed") },
  "pending.policy_tightened.voided": {
    from: STATES.pending,
    event: EVENTS.policy_tightened,
    ...voided("policy_tightened"),
  },
  "pending.revoked.voided": { from: STATES.pending, event: EVENTS.revoked, ...voided("revoked") },
  "pending.item_cancelled.voided": { from: STATES.pending, event: EVENTS.item_cancelled, ...voided("item_cancelled") },
  "approved.step_consumed.approved": {
    from: STATES.approved,
    event: EVENTS.step_consumed,
    to: STATES.approved,
    effects: [],
  },
  "approved.step_consumed.consumed": { from: STATES.approved, event: ALL_CONSUMED, to: STATES.consumed, effects: [] },
  "approved.digest_changed.voided": {
    from: STATES.approved,
    event: EVENTS.digest_changed,
    ...voided("digest_changed"),
  },
  "approved.target_changed.voided": {
    from: STATES.approved,
    event: EVENTS.target_changed,
    ...voided("target_changed"),
  },
  "approved.revoked.voided": { from: STATES.approved, event: EVENTS.revoked, ...voided("revoked") },
  "approved.item_cancelled.voided": {
    from: STATES.approved,
    event: EVENTS.item_cancelled,
    ...voided("item_cancelled"),
  },
  "approved.policy_tightened.voided": {
    from: STATES.approved,
    event: EVENTS.policy_tightened,
    ...voided("policy_tightened"),
  },
};

function next(state: ApprovalState, event: ApprovalEvent) {
  const r = approval(state, event);
  if (!r.ok) assert.fail(`${state.tag} refused ${event.type}: ${r.error.rejected}`);
  return r.value;
}

function refusal(state: ApprovalState, event: ApprovalEvent): ApprovalRejection {
  const r = approval(state, event);
  if (r.ok) assert.fail(`${state.tag} accepted ${event.type}`);
  assert.deepEqual(r.error.state, state);
  return r.error.rejected;
}

// Why: the rows below are the design's whole table; a transition added to the machine file without a row
// here would go untested.
test("the rows are exactly the transitions of the machine file", () => {
  assert.deepEqual(
    Object.keys(ROWS)
      .map((id) => id.replace(/\.when_.*$/, ""))
      .sort(),
    machineRows("approval"),
  );
});

// Why: each row is what the human desk persists and what every waiting authorization is told; a missing
// notice leaves a step waiting forever.
test("every transition of the machine enters its state and emits its notice", () => {
  for (const [id, r] of Object.entries(ROWS)) {
    const got = next(r.from, r.event);
    assert.deepEqual(got.state, r.to, id);
    assert.deepEqual(got.effects, r.effects, id);
  }
});

// Why: consent counts only from an eligible approver who saw this exact digest, with step-up at T3; each
// failing condition must refuse the answer and name why, and the approval stays pending.
test("approve: the digest, eligibility and T3 step-up each hold or refuse", () => {
  const t3 = { tag: "pending", scope: approvalScope({ riskTier: "T3" }) } as const;
  const up: Approver = { eligible: true, stepUpVerified: true };
  assert.equal(next(t3, { ...EVENTS.approve, approver: up }).state.tag, "approved");
  assert.equal(refusal(t3, EVENTS.approve), "step_up_required");
  assert.equal(next(STATES.pending, EVENTS.approve).state.tag, "approved", "below T3 no step-up is needed");
  assert.equal(refusal(STATES.pending, { ...EVENTS.approve, expectedDigest: OTHER_DIGEST }), "digest_mismatch");
  assert.equal(refusal(t3, { ...EVENTS.approve, expectedDigest: OTHER_DIGEST, approver: up }), "digest_mismatch");
  assert.equal(
    refusal(STATES.pending, { ...EVENTS.approve, approver: { eligible: false, stepUpVerified: true } }),
    "ineligible_approver",
  );
});

// Why: approver facts arrive as data; a truthy non-boolean or a missing flag must not count as eligible or as a
// verified step-up, and an unknown risk tier needs step-up like T3.
test("approve: malformed approver flags and unknown tiers fail closed", () => {
  const answer = (approver: unknown): ApprovalEvent =>
    JSON.parse(JSON.stringify({ type: "approve", expectedDigest: SCOPE_DIGEST, approver }));
  assert.equal(refusal(STATES.pending, answer({ eligible: "true", stepUpVerified: true })), "ineligible_approver");
  assert.equal(refusal(STATES.pending, answer({ stepUpVerified: true })), "ineligible_approver");
  const t3 = { tag: "pending", scope: approvalScope({ riskTier: "T3" }) } as const;
  assert.equal(refusal(t3, answer({ eligible: true, stepUpVerified: 1 })), "step_up_required");
  const unknownTier: ApprovalState = JSON.parse(
    JSON.stringify({ tag: "pending", scope: { ...scope, riskTier: "T9" } }),
  );
  assert.equal(refusal(unknownTier, answer({ eligible: true })), "step_up_required");
});

// Why: only an action approval expires to deny; a gate has no time transition and must wait for its answer.
// Why: this answer has no person and no code behind it. Anything but a clear yes of the rules must leave it to the owner.
test("without the owner only a gate with nothing critical is approved, and only for its own digest", () => {
  const event = EVENTS.approve_without_owner;
  for (const flag of [false, undefined, "true", 1])
    assert.equal(
      refusal(STATES.pending, Object.assign({ ...event }, { nothingCritical: flag })),
      "ineligible_approver",
    );
  assert.equal(refusal(STATES.pending, { ...event, expectedDigest: OTHER_DIGEST }), "digest_mismatch");
  const action = approvalScope({ kind: "action", riskTier: "T3" });
  assert.equal(refusal({ tag: "pending", scope: action }, event), "ineligible_approver");
  for (const tag of ["denied", "expired", "voided", "consumed"] as const)
    assert.equal(refusal(STATES[tag], event), "late_answer", tag);
});

test("ttl_elapsed expires an action approval and is refused for a gate", () => {
  for (const actionKind of ["ordinary", "release"] as const) {
    const s = approvalScope({ kind: "action", actionKind, steps: [PUSH_ENTRY] });
    assert.equal(next({ tag: "pending", scope: s }, EVENTS.ttl_elapsed).state.tag, "expired", actionKind);
  }
  assert.equal(refusal(STATES.pending, EVENTS.ttl_elapsed), "invalid_transition");
});

// Why: the approval finalizes only when every scope is consumed to its limit; a reservation that may still be
// released, a released row, or another approval's row must not finalize it, or a retry would lose its scope.
test("step_consumed: only consumed rows of this approval, on every scope, finalize it", () => {
  const all = [PUSH_ENTRY, OPEN_PR_ENTRY, MERGE_ENTRY];
  const tagAfter = (rows: readonly InvocationRow[]) => next(STATES.approved, { type: "step_consumed", rows }).state.tag;
  assert.equal(tagAfter(all.map((e) => row("apr-1", e, "consumed"))), "consumed");
  assert.equal(
    tagAfter([...all.slice(0, 2).map((e) => row("apr-1", e, "consumed")), row("apr-1", MERGE_ENTRY, "reserved")]),
    "approved",
  );
  assert.equal(
    tagAfter([...all.slice(0, 2).map((e) => row("apr-1", e, "consumed")), row("apr-1", MERGE_ENTRY, "released")]),
    "approved",
  );
  assert.equal(
    tagAfter([...all.slice(0, 2).map((e) => row("apr-1", e, "consumed")), row("apr-2", MERGE_ENTRY, "consumed")]),
    "approved",
  );
  assert.equal(tagAfter([]), "approved");
});

// Why: an answer to a closed approval is evidence, not a decision; it must be refused as a late answer in
// every final state, and any other unlisted event refused as invalid.
test("late answers and unlisted events are refused, and final states accept nothing", () => {
  for (const tag of ["denied", "expired", "voided", "consumed"] as const) {
    assert.equal(refusal(STATES[tag], EVENTS.approve), "late_answer", tag);
    assert.equal(refusal(STATES[tag], EVENTS.deny), "late_answer", tag);
  }
  assert.equal(refusal(STATES.approved, EVENTS.approve), "invalid_transition", "approved is not a final state");
  const accepted = new Set(Object.keys(ROWS).map((id) => id.split(".").slice(0, 2).join(".")));
  for (const state of Object.values(STATES)) {
    for (const event of Object.values(EVENTS)) {
      const listed = accepted.has(`${state.tag}.${event.type}`);
      if (!listed) assert.ok(!approval(state, event).ok, `${state.tag} + ${event.type}`);
    }
  }
});

// Why: the scope is fixed when the approval opens; the entry point starts it pending with that scope.
test("openApproval starts pending with the scope it was given", () => {
  assert.deepEqual(openApproval(scope), STATES.pending);
});

// Why: repeated findings need one acknowledgement per rule, and a new rule invalidates the answer.
test("program review covers precisely this gate's current check rules", () => {
  const rules = [
    "stored_data",
    "published_contract",
    "published_package",
    "package_commands",
    "outside_effect",
    "project_path",
    "unreadable",
    "mode_guard",
    "changed_after_red_check",
    "ticket_command",
    "missing_review",
    "review_objection",
    "owner_answer",
    "open_finding",
  ];
  const reviewed = (checked: string[], current = [...rules, "open_finding"]) => ({
    ...EVENTS.approve_without_owner,
    nothingCritical: false,
    review: { rules: current, checked },
  });
  const answer = reviewed(rules.toReversed());
  assert.equal(next(STATES.pending, answer).state.tag, "approved");
  for (const checked of [[], rules.slice(1), [...rules, "another"], [...rules, rules[0] ?? ""]])
    assert.equal(refusal(STATES.pending, reviewed(checked)), "ineligible_approver");
  for (const owner of ["private_text", "taken_back", "sent_back", "open_question", "unknown_rule"]) {
    const mixed = [...rules, owner];
    assert.equal(refusal(STATES.pending, reviewed(mixed, mixed)), "ineligible_approver");
  }
  assert.equal(refusal(STATES.pending, { ...answer, expectedDigest: OTHER_DIGEST }), "digest_mismatch");
  assert.equal(refusal({ tag: "pending", scope: approvalScope({ kind: "action" }) }, answer), "ineligible_approver");
});
