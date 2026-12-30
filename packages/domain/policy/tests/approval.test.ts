// The approval machine through its seam, `approval(state, event)`: every row fires with the design's state
// and notice, every guard is checked holding and failing, late answers and unlisted events are refused.
import { describe, expect, it } from "bun:test";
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
  "pending.target_changed.voided": { from: STATES.pending, event: EVENTS.target_changed, ...voided("target_changed") },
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
  if (!r.ok) expect.unreachable(`${state.tag} refused ${event.type}: ${r.error.rejected}`);
  return r.value;
}

function refusal(state: ApprovalState, event: ApprovalEvent): ApprovalRejection {
  const r = approval(state, event);
  if (r.ok) expect.unreachable(`${state.tag} accepted ${event.type}`);
  expect(r.error.state).toStrictEqual(state);
  return r.error.rejected;
}

describe("approval", () => {
  // Why: the rows below are the design's whole table; a transition added to the machine file without a row
  // here would go untested.
  it("the rows are exactly the transitions of the machine file", () => {
    expect<unknown>(
      Object.keys(ROWS)
        .map((id) => id.replace(/\.when_.*$/, ""))
        .sort(),
    ).toStrictEqual(machineRows("approval"));
  });

  // Why: each row is what the human desk persists and what every waiting authorization is told; a missing
  // notice leaves a step waiting forever.
  it("every transition of the machine enters its state and emits its notice", () => {
    for (const [id, r] of Object.entries(ROWS)) {
      const got = next(r.from, r.event);
      expect(got.state, id).toStrictEqual(r.to);
      expect(got.effects, id).toStrictEqual(r.effects);
    }
  });

  // Why: consent counts only from an eligible approver who saw this exact digest, with step-up at T3; each
  // failing condition must refuse the answer and name why, and the approval stays pending.
  it("approve: the digest, eligibility and T3 step-up each hold or refuse", () => {
    const t3 = { tag: "pending", scope: approvalScope({ riskTier: "T3" }) } as const;
    const up: Approver = { eligible: true, stepUpVerified: true };
    if (next(t3, { ...EVENTS.approve, approver: up }).state.tag !== "approved") expect.unreachable();
    expect(refusal(t3, EVENTS.approve)).toBe("step_up_required");
    expect(next(STATES.pending, EVENTS.approve).state.tag, "below T3 no step-up is needed").toBe("approved");
    expect(refusal(STATES.pending, { ...EVENTS.approve, expectedDigest: OTHER_DIGEST })).toBe("digest_mismatch");
    expect(refusal(t3, { ...EVENTS.approve, expectedDigest: OTHER_DIGEST, approver: up })).toBe("digest_mismatch");
    expect(refusal(STATES.pending, { ...EVENTS.approve, approver: { eligible: false, stepUpVerified: true } })).toBe(
      "ineligible_approver",
    );
  });

  // Why: approver facts arrive as data; a truthy non-boolean or a missing flag must not count as eligible or as a
  // verified step-up, and an unknown risk tier needs step-up like T3.
  it("approve: malformed approver flags and unknown tiers fail closed", () => {
    const answer = (approver: unknown): ApprovalEvent =>
      JSON.parse(JSON.stringify({ type: "approve", expectedDigest: SCOPE_DIGEST, approver }));
    expect(refusal(STATES.pending, answer({ eligible: "true", stepUpVerified: true }))).toBe("ineligible_approver");
    expect(refusal(STATES.pending, answer({ stepUpVerified: true }))).toBe("ineligible_approver");
    const t3 = { tag: "pending", scope: approvalScope({ riskTier: "T3" }) } as const;
    expect(refusal(t3, answer({ eligible: true, stepUpVerified: 1 }))).toBe("step_up_required");
    const unknownTier: ApprovalState = JSON.parse(
      JSON.stringify({ tag: "pending", scope: { ...scope, riskTier: "T9" } }),
    );
    expect(refusal(unknownTier, answer({ eligible: true }))).toBe("step_up_required");
  });

  // Why: only an action approval expires to deny; a gate has no time transition and must wait for its answer.
  // Why: this answer has no person and no code behind it. Anything but a clear yes of the rules must leave it to the owner.
  it("without the owner only a gate with nothing critical is approved, and only for its own digest", () => {
    const event = EVENTS.approve_without_owner;
    for (const flag of [false, undefined, "true", 1])
      expect(refusal(STATES.pending, Object.assign({ ...event }, { nothingCritical: flag }))).toBe(
        "ineligible_approver",
      );
    expect(refusal(STATES.pending, { ...event, expectedDigest: OTHER_DIGEST })).toBe("digest_mismatch");
    const action = approvalScope({ kind: "action", riskTier: "T3" });
    expect(refusal({ tag: "pending", scope: action }, event)).toBe("ineligible_approver");
    for (const tag of ["denied", "expired", "voided", "consumed"] as const)
      expect(refusal(STATES[tag], event), tag).toBe("late_answer");
  });

  it("ttl_elapsed expires an action approval and is refused for a gate", () => {
    for (const actionKind of ["ordinary", "release"] as const) {
      const s = approvalScope({ kind: "action", actionKind, steps: [PUSH_ENTRY] });
      expect(next({ tag: "pending", scope: s }, EVENTS.ttl_elapsed).state.tag, actionKind).toBe("expired");
    }
    expect(refusal(STATES.pending, EVENTS.ttl_elapsed)).toBe("invalid_transition");
  });

  // Why: the approval finalizes only when every scope is consumed to its limit; a reservation that may still be
  // released, a released row, or another approval's row must not finalize it, or a retry would lose its scope.
  it("step_consumed: only consumed rows of this approval, on every scope, finalize it", () => {
    const all = [PUSH_ENTRY, OPEN_PR_ENTRY, MERGE_ENTRY];
    const tagAfter = (rows: readonly InvocationRow[]) =>
      next(STATES.approved, { type: "step_consumed", rows }).state.tag;
    expect(tagAfter(all.map((e) => row("apr-1", e, "consumed")))).toBe("consumed");
    expect(
      tagAfter([...all.slice(0, 2).map((e) => row("apr-1", e, "consumed")), row("apr-1", MERGE_ENTRY, "reserved")]),
    ).toBe("approved");
    expect(
      tagAfter([...all.slice(0, 2).map((e) => row("apr-1", e, "consumed")), row("apr-1", MERGE_ENTRY, "released")]),
    ).toBe("approved");
    expect(
      tagAfter([...all.slice(0, 2).map((e) => row("apr-1", e, "consumed")), row("apr-2", MERGE_ENTRY, "consumed")]),
    ).toBe("approved");
    expect(tagAfter([])).toBe("approved");
  });

  // Why: an answer to a closed approval is evidence, not a decision; it must be refused as a late answer in
  // every final state, and any other unlisted event refused as invalid.
  it("late answers and unlisted events are refused, and final states accept nothing", () => {
    for (const tag of ["denied", "expired", "voided", "consumed"] as const) {
      expect(refusal(STATES[tag], EVENTS.approve), tag).toBe("late_answer");
      expect(refusal(STATES[tag], EVENTS.deny), tag).toBe("late_answer");
    }
    expect(refusal(STATES.approved, EVENTS.approve), "approved is not a final state").toBe("invalid_transition");
    const accepted = new Set(Object.keys(ROWS).map((id) => id.split(".").slice(0, 2).join(".")));
    for (const state of Object.values(STATES)) {
      for (const event of Object.values(EVENTS)) {
        const listed = accepted.has(`${state.tag}.${event.type}`);
        if (!listed) if (approval(state, event).ok) expect.unreachable(`${state.tag} + ${event.type}`);
      }
    }
  });

  // Why: the scope is fixed when the approval opens; the entry point starts it pending with that scope.
  it("openApproval starts pending with the scope it was given", () => {
    expect(openApproval(scope)).toStrictEqual(STATES.pending);
  });

  // Why: repeated findings need one acknowledgement per rule, and a new rule invalidates the answer.
  it("program review covers precisely this gate's current check rules", () => {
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
    if (next(STATES.pending, answer).state.tag !== "approved") expect.unreachable();
    for (const checked of [[], rules.slice(1), [...rules, "another"], [...rules, rules[0] ?? ""]])
      expect(refusal(STATES.pending, reviewed(checked))).toBe("ineligible_approver");
    for (const owner of ["private_text", "taken_back", "sent_back", "open_question", "unknown_rule"]) {
      const mixed = [...rules, owner];
      expect(refusal(STATES.pending, reviewed(mixed, mixed))).toBe("ineligible_approver");
    }
    expect(refusal(STATES.pending, { ...answer, expectedDigest: OTHER_DIGEST })).toBe("digest_mismatch");
    expect(refusal({ tag: "pending", scope: approvalScope({ kind: "action" }) }, answer)).toBe("ineligible_approver");
  });
});
