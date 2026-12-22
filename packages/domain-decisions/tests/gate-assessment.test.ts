import assert from "node:assert/strict";
import { test } from "node:test";
import type { GateFinding } from "../src/index.ts";
import * as decisions from "../src/index.ts";
import { cleanFacts } from "./fixtures.ts";

const ownerFinding: Extract<GateFinding, { readonly verdict: "owner_required" }> = {
  verdict: "owner_required",
  reasons: ["policy_always_ask"],
  ci: "green",
  questions: [
    { question: "reversibility", answer: "undetermined", basis: "not_judged", findingIds: [] },
    { question: "risk", answer: "undetermined", basis: "not_judged", findingIds: [] },
    { question: "toggle", answer: "undetermined", basis: "not_judged", findingIds: [] },
  ],
  findings: [
    {
      findingId: "f-1",
      rule: "O1",
      effect: "asks_owner",
      code: "policy_always_ask",
      subjects: [],
      subjectCount: 0,
      evidenceRefs: ["ev-diff"],
    },
  ],
};

const failedFinding: Extract<GateFinding, { readonly verdict: "failed" }> = {
  verdict: "failed",
  reasonCode: "ci_failed",
  ci: "red",
  questions: [
    { question: "reversibility", answer: "undetermined", basis: "not_judged", findingIds: [] },
    { question: "risk", answer: "undetermined", basis: "not_judged", findingIds: [] },
    { question: "toggle", answer: "undetermined", basis: "not_judged", findingIds: [] },
  ],
  findings: [
    {
      findingId: "f-1",
      rule: "B3",
      effect: "blocks",
      code: "ci_failed",
      subjects: [],
      subjectCount: 0,
      evidenceRefs: ["ev-ci"],
    },
    ...ownerFinding.findings,
  ],
};

// Why: unbound inputs must stop assessment before rules run so the owner is never asked to approve an incomplete scope.
test("gateAssessmentTransition fails immediately with inputs_unbound when inputs are not bound", () => {
  const initial = decisions.startGateAssessment();
  assert.deepEqual(initial, { tag: "loading" });

  const unbound = decisions.gateAssessmentTransition(initial, {
    type: "inputs_loaded",
    binding: { bound: false, unboundInputs: ["change_set", "step_scope_facts"] },
  });
  assert.deepEqual(unbound, {
    ok: true,
    value: {
      state: {
        tag: "failed",
        reasonCode: "inputs_unbound",
        unboundInputs: ["change_set", "step_scope_facts"],
      },
      effects: [
        {
          kind: "record_unbound",
          reasonCode: "inputs_unbound",
          unboundInputs: ["change_set", "step_scope_facts"],
        },
      ],
    },
  });
});

// Why: bound inputs advance to ruling, and ruling ends only in failed (on a blocking finding) or owner_required.
test("gateAssessmentTransition moves bound inputs through ruling to failed or owner_required", () => {
  const facts = cleanFacts();
  const loaded = decisions.gateAssessmentTransition(decisions.startGateAssessment(), {
    type: "inputs_loaded",
    binding: { bound: true, facts },
  });
  assert.deepEqual(loaded, {
    ok: true,
    value: {
      state: { tag: "ruling", facts },
      effects: [{ kind: "apply_rules", facts }],
    },
  });
  if (!loaded.ok) return;

  const blocked = decisions.gateAssessmentTransition(loaded.value.state, {
    type: "rules_applied",
    finding: failedFinding,
  });
  assert.deepEqual(blocked, {
    ok: true,
    value: {
      state: { tag: "failed", reasonCode: "ci_failed", finding: failedFinding },
      effects: [{ kind: "record_failed", reasonCode: "ci_failed", finding: failedFinding }],
    },
  });

  const needsOwner = decisions.gateAssessmentTransition(loaded.value.state, {
    type: "rules_applied",
    finding: ownerFinding,
  });
  assert.deepEqual(needsOwner, {
    ok: true,
    value: {
      state: { tag: "owner_required", finding: ownerFinding },
      effects: [
        {
          kind: "record_owner_required",
          reasons: ["policy_always_ask"],
          finding: ownerFinding,
        },
      ],
    },
  });
});

// Why: out-of-order events and events on final assessment states must fail clearly with invalid_transition.
test("gateAssessmentTransition rejects out-of-order events and events after a final state", () => {
  const facts = cleanFacts();
  const loading = decisions.startGateAssessment();
  const ruling = { tag: "ruling", facts } as const;
  const failed = { tag: "failed", reasonCode: "ci_failed", finding: failedFinding } as const;
  const ownerRequired = { tag: "owner_required", finding: ownerFinding } as const;

  const rulesWhileLoading = { type: "rules_applied", finding: ownerFinding } as const;
  assert.deepEqual(decisions.gateAssessmentTransition(loading, rulesWhileLoading), {
    ok: false,
    error: { rejected: "invalid_transition", state: loading, event: rulesWhileLoading },
  });

  const loadWhileRuling = { type: "inputs_loaded", binding: { bound: true, facts } } as const;
  assert.deepEqual(decisions.gateAssessmentTransition(ruling, loadWhileRuling), {
    ok: false,
    error: { rejected: "invalid_transition", state: ruling, event: loadWhileRuling },
  });

  for (const terminal of [failed, ownerRequired] as const) {
    assert.equal(decisions.gateAssessmentTransition(terminal, loadWhileRuling).ok, false);
    assert.equal(decisions.gateAssessmentTransition(terminal, rulesWhileLoading).ok, false);
  }
});
