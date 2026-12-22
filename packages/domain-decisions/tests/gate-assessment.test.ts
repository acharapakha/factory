import assert from "node:assert/strict";
import { test } from "node:test";
import type { Labels } from "@acharapakha/factory-contracts";
import * as decisions from "../src/index.ts";
import { cleanFacts, HEAD_REV } from "./fixtures.ts";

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

// Why: empty head revisions, incomplete labels, and classified paths missing from changedPaths must fail binding with inputs_unbound.
test("gateAssessmentTransition rejects empty head, incomplete labels, and inconsistent classified paths as inputs_unbound", () => {
  const initial = decisions.startGateAssessment();
  const cases: readonly { readonly name: string; readonly facts: decisions.GateFacts; readonly expected: string }[] = [
    {
      name: "empty headRevision",
      facts: cleanFacts({ headRevision: "", branch: { status: "missing" }, validation: { status: "missing" } }),
      expected: "headRevision",
    },
    {
      name: "incomplete labels missing sSources",
      facts: cleanFacts({
        labels: { untrusted: false, sensitive: false, uSources: [] } as unknown as Labels,
      }),
      expected: "labels",
    },
    {
      name: "untrusted label without provenance source",
      facts: cleanFacts({
        labels: { untrusted: true, sensitive: false, uSources: [], sSources: [] },
      }),
      expected: "labels",
    },
    {
      name: "protected path absent from changedPaths",
      facts: cleanFacts({ protectedPaths: ["not/changed.ts"] }),
      expected: "protectedPaths",
    },
    {
      name: "one-way path absent from changedPaths",
      facts: cleanFacts({ oneWayPaths: ["db/migrations/001.sql"] }),
      expected: "oneWayPaths",
    },
    {
      name: "unreadable path absent from changedPaths",
      facts: cleanFacts({ unreadablePaths: ["src/a／b.ts"] }),
      expected: "unreadablePaths",
    },
    {
      name: "out-of-scope path absent from changedPaths",
      facts: cleanFacts({
        changedPaths: [],
        scope: { status: "present", outOfScopePaths: ["tests/contract.test.ts"], contractTests: [] },
      }),
      expected: "scope.outOfScopePaths",
    },
    {
      name: "contract test absent from changedPaths",
      facts: cleanFacts({
        changedPaths: [],
        scope: {
          status: "present",
          outOfScopePaths: ["tests/contract.test.ts"],
          contractTests: ["tests/contract.test.ts"],
        },
        justifications: [{ path: "tests/contract.test.ts", reason: "claimed", headRevision: HEAD_REV }],
      }),
      expected: "scope.contractTests",
    },
  ];

  for (const { name, facts, expected } of cases) {
    const res = decisions.gateAssessmentTransition(initial, {
      type: "inputs_loaded",
      binding: { bound: true, facts },
    });
    assert.equal(res.ok, true, `${name}: expected ok transition to failed`);
    if (!res.ok) continue;
    assert.equal(res.value.state.tag, "failed", `${name}: expected failed state`);
    if (res.value.state.tag !== "failed") continue;
    assert.equal(res.value.state.reasonCode, "inputs_unbound", `${name}: expected inputs_unbound`);
    assert.ok(res.value.state.unboundInputs?.includes(expected), `${name}: expected ${expected} in unboundInputs`);
    assert.equal(res.value.effects[0]?.kind, "record_unbound", `${name}: expected record_unbound effect`);
  }
});

// Why: bound inputs advance to ruling, and rules_applied derives the verdict solely from the loaded facts so callers cannot bypass blocking rules.
test("gateAssessmentTransition moves bound inputs through ruling and derives failed or owner_required from loaded facts", () => {
  const blockedFacts = cleanFacts({ mergePolicy: "forbidden" });
  const loadedBlocked = decisions.gateAssessmentTransition(decisions.startGateAssessment(), {
    type: "inputs_loaded",
    binding: { bound: true, facts: blockedFacts },
  });
  assert.deepEqual(loadedBlocked, {
    ok: true,
    value: {
      state: { tag: "ruling", facts: blockedFacts },
      effects: [{ kind: "apply_rules", facts: blockedFacts }],
    },
  });
  if (!loadedBlocked.ok) return;

  const expectedBlocked = decisions.assessGate(blockedFacts);
  assert.equal(expectedBlocked.verdict, "failed");
  if (expectedBlocked.verdict !== "failed") return;

  const blocked = decisions.gateAssessmentTransition(loadedBlocked.value.state, { type: "rules_applied" });
  assert.deepEqual(blocked, {
    ok: true,
    value: {
      state: { tag: "failed", reasonCode: "merge_forbidden", finding: expectedBlocked },
      effects: [{ kind: "record_failed", reasonCode: "merge_forbidden", finding: expectedBlocked }],
    },
  });

  const ownerFacts = cleanFacts();
  const loadedOwner = decisions.gateAssessmentTransition(decisions.startGateAssessment(), {
    type: "inputs_loaded",
    binding: { bound: true, facts: ownerFacts },
  });
  assert.equal(loadedOwner.ok, true);
  if (!loadedOwner.ok) return;

  const expectedOwner = decisions.assessGate(ownerFacts);
  assert.equal(expectedOwner.verdict, "owner_required");
  if (expectedOwner.verdict !== "owner_required") return;

  const needsOwner = decisions.gateAssessmentTransition(loadedOwner.value.state, { type: "rules_applied" });
  assert.deepEqual(needsOwner, {
    ok: true,
    value: {
      state: { tag: "owner_required", finding: expectedOwner },
      effects: [
        {
          kind: "record_owner_required",
          reasons: ["policy_always_ask"],
          finding: expectedOwner,
        },
      ],
    },
  });
});

// Why: out-of-order events and events on final assessment states must fail clearly with invalid_transition.
test("gateAssessmentTransition rejects out-of-order events and events after a final state", () => {
  const facts = cleanFacts();
  const ownerFinding = decisions.assessGate(facts);
  assert.equal(ownerFinding.verdict, "owner_required");
  if (ownerFinding.verdict !== "owner_required") return;
  const failedFinding = decisions.assessGate(cleanFacts({ ci: { status: "red", evidenceRefs: ["ev-ci"] } }));
  assert.equal(failedFinding.verdict, "failed");
  if (failedFinding.verdict !== "failed") return;

  const loading = decisions.startGateAssessment();
  const ruling = { tag: "ruling", facts } as const;
  const failed = { tag: "failed", reasonCode: failedFinding.reasonCode, finding: failedFinding } as const;
  const ownerRequired = { tag: "owner_required", finding: ownerFinding } as const;

  const rulesWhileLoading = { type: "rules_applied" } as const;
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
