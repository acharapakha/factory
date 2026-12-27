import assert from "node:assert/strict";
import { test } from "node:test";
import { checkRules, validateGateAssessment } from "@acharapakha/factory-contracts";
import * as decisions from "../src/index.ts";
import { cleanFacts, HEAD_REV, OTHER_REV, rawFacts, toAssessmentRecord } from "./fixtures.ts";

// Why: every malformed or unbound source must fail closed as inputs_unbound in both assessGate and gateAssessmentTransition, and inputs_unbound must be terminal so it can never pass or request owner approval.
test("inputs_unbound fails closed on malformed or unbound sources and never leads to passing or owner approval", () => {
  const hole = new Array<string>(1);
  const sparseRefs = ["ev-1", undefined];
  delete sparseRefs[1];
  const bad = (overrides: Record<string, unknown>) => rawFacts(overrides);

  const cases: readonly (readonly [string, decisions.GateFacts])[] = [
    ["facts", null as unknown as decisions.GateFacts],
    ["review", bad({ review: "passed" })],
    ["gateKind", bad({ gateKind: "unknown" })],
    ["headRevision", bad({ headRevision: "  " })],
    ["policy", bad({ policy: "auto" })],
    ["mergePolicy", bad({ mergePolicy: "auto" })],
    ["labels", bad({ labels: { untrusted: false, sensitive: false, uSources: [] } })],
    ["labels", bad({ labels: { untrusted: true, sensitive: false, uSources: [], sSources: [] } })],
    ["labels", bad({ labels: { untrusted: true, sensitive: false, uSources: hole, sSources: [] } })],
    ["changedPaths", bad({ changedPaths: hole })],
    ["protectedPaths", bad({ protectedPaths: ["absent.ts"] })],
    ["oneWayPaths", bad({ oneWayPaths: ["absent.sql"] })],
    ["unreadablePaths", bad({ unreadablePaths: ["absent\uff0fb.ts"] })],
    ["scope", bad({ scope: { status: "present", contractTests: ["src/service.ts"], outOfScopePaths: null } })],
    ["scope", bad({ scope: { status: "present", contractTests: null, outOfScopePaths: ["src/service.ts"] } })],
    ["scope", bad({ scope: { status: "present", outOfScopePaths: ["absent.ts"], contractTests: [] } })],
    ["scope", bad({ scope: { status: "missing", contractTests: ["src/service.ts"], outOfScopePaths: [] } })],
    ["validation", bad({ validation: { status: "missing", passed: false, headRevision: HEAD_REV } })],
    ["facts", bad({ steers: { status: "present", steers: [{ steerId: "steer-1", state: () => "open" }] } })],
    ["validation", bad({ validation: { status: "present", passed: false } })],
    ["validation", bad({ validation: { status: "present", headRevision: OTHER_REV } })],
    ["branch", bad({ branch: { status: "observed", branchHead: HEAD_REV, headIncludesBase: false } })],
    [
      "branch",
      bad({
        branch: { status: "observed", branchHead: HEAD_REV, expectation: { kind: "at_head" }, headIncludesBase: null },
      }),
    ],
    ["steers", bad({ steers: { status: "present", steers: [{ steerId: "steer-1", state: "open" }, null] } })],
    [
      "amendments",
      bad({ amendments: [{ paths: hole, authorActorId: "a-1", approverActorId: "v-1", approverRole: "validator" }] }),
    ],
    ["amendments", bad({ amendments: [{ paths: ["src/service.ts"], authorActorId: "a-1", approverRole: "admin" }] })],
    [
      "justifications",
      bad({ justifications: [{ path: "src/service.ts", reason: "ok", headRevision: HEAD_REV }, null] }),
    ],
    ["ci", bad({ ci: { status: "unknown" } })],
    ["evidenceRefs", bad({ evidenceRefs: sparseRefs })],
  ];

  const loading = decisions.startGateAssessment();
  const reload = { type: "inputs_loaded", binding: { bound: true, facts: cleanFacts() } } as const;

  for (const [expected, facts] of cases) {
    const finding = decisions.assessGate(facts);
    assert.equal(finding.verdict, "failed", `${expected}: assessGate verdict`);
    assert.equal(finding.reasonCode, "inputs_unbound", `${expected}: assessGate reasonCode`);
    assert.equal(
      finding.findings.some((f) => f.effect === "asks_owner"),
      false,
      `${expected}: no asks_owner`,
    );
    assert.ok(finding.findings[0]?.subjects.includes(expected), `${expected}: subjects`);

    const step = decisions.gateAssessmentTransition(loading, {
      type: "inputs_loaded",
      binding: { bound: true, facts },
    });
    assert.equal(step.ok, true, `${expected}: transition ok`);
    if (!step.ok) continue;
    assert.equal(step.value.state.tag, "failed", `${expected}: failed state`);
    if (step.value.state.tag !== "failed") continue;
    assert.equal(step.value.state.reasonCode, "inputs_unbound", `${expected}: machine reasonCode`);
    assert.ok(step.value.state.unboundInputs?.includes(expected), `${expected}: unboundInputs`);
    assert.equal(step.value.effects[0]?.kind, "record_unbound", `${expected}: record_unbound`);
    assert.equal(decisions.gateAssessmentTransition(step.value.state, { type: "rules_applied" }).ok, false);
    assert.equal(decisions.gateAssessmentTransition(step.value.state, reload).ok, false);
  }

  const unbound = decisions.gateAssessmentTransition(loading, {
    type: "inputs_loaded",
    binding: { bound: false, unboundInputs: ["change_set", "step_scope_facts"] },
  });
  assert.deepEqual(unbound, {
    ok: true,
    value: {
      state: { tag: "failed", reasonCode: "inputs_unbound", unboundInputs: ["change_set", "step_scope_facts"] },
      effects: [
        { kind: "record_unbound", reasonCode: "inputs_unbound", unboundInputs: ["change_set", "step_scope_facts"] },
      ],
    },
  });
  if (unbound.ok)
    assert.equal(decisions.gateAssessmentTransition(unbound.value.state, { type: "rules_applied" }).ok, false);

  const record = toAssessmentRecord(
    cleanFacts({ headRevision: "" }),
    decisions.assessGate(cleanFacts({ headRevision: "" })),
  );
  assert.equal(validateGateAssessment(record), true);
  assert.deepEqual(checkRules(record), []);
});

// Why: binding must snapshot and freeze inputs once into ruling state so post-load mutations cannot alter verdicts and nothing binds twice.
test("gateAssessmentTransition holds an independent frozen snapshot and binds only once", () => {
  const contractTests = ["src/service.ts"];
  let scopeReads = 0;
  const facts = cleanFacts({ changedPaths: ["src/service.ts"] });
  Object.defineProperty(facts, "scope", {
    enumerable: true,
    get() {
      scopeReads += 1;
      return { status: "present", outOfScopePaths: [], contractTests };
    },
  });

  const loaded = decisions.gateAssessmentTransition(decisions.startGateAssessment(), {
    type: "inputs_loaded",
    binding: { bound: true, facts },
  });
  assert.equal(loaded.ok, true);
  assert.equal(scopeReads, 1);
  if (!loaded.ok || loaded.value.state.tag !== "ruling") return;
  assert.equal(Object.isFrozen(loaded.value.state.facts), true);
  assert.equal(Object.isFrozen(loaded.value.state.facts.contractTests), true);
  assert.equal(Object.isFrozen(loaded.value.state.facts.labels), true);

  contractTests.length = 0;
  const ruled = decisions.gateAssessmentTransition(loaded.value.state, { type: "rules_applied" });
  assert.equal(scopeReads, 1);
  assert.equal(ruled.ok, true);
  if (!ruled.ok) return;
  assert.equal(ruled.value.state.tag, "failed");
  if (ruled.value.state.tag === "failed") assert.equal(ruled.value.state.reasonCode, "contract_unamended");
});

// Why: bound inputs advance to ruling, and rules_applied derives failed or owner_required from the bound snapshot while rejecting out-of-order and post-final events.
test("gateAssessmentTransition moves bound inputs through ruling and rejects invalid transitions", () => {
  const loading = decisions.startGateAssessment();
  assert.deepEqual(loading, { tag: "loading" });

  const rulesWhileLoading = { type: "rules_applied" } as const;
  assert.deepEqual(decisions.gateAssessmentTransition(loading, rulesWhileLoading), {
    ok: false,
    error: { rejected: "invalid_transition", state: loading, event: rulesWhileLoading },
  });

  for (const [facts, expectedTag] of [
    [cleanFacts({ mergePolicy: "forbidden" }), "failed"],
    [cleanFacts(), "owner_required"],
  ] as const) {
    const loaded = decisions.gateAssessmentTransition(loading, {
      type: "inputs_loaded",
      binding: { bound: true, facts },
    });
    assert.equal(loaded.ok, true);
    if (!loaded.ok || loaded.value.state.tag !== "ruling") continue;
    assert.deepEqual(loaded.value.effects, [{ kind: "apply_rules", facts: loaded.value.state.facts }]);

    const reloadWhileRuling = { type: "inputs_loaded", binding: { bound: true, facts } } as const;
    assert.equal(decisions.gateAssessmentTransition(loaded.value.state, reloadWhileRuling).ok, false);

    const ruled = decisions.gateAssessmentTransition(loaded.value.state, { type: "rules_applied" });
    assert.equal(ruled.ok, true);
    if (!ruled.ok || (ruled.value.state.tag !== "failed" && ruled.value.state.tag !== "owner_required")) continue;
    assert.equal(ruled.value.state.tag, expectedTag);
    assert.deepEqual(ruled.value.state.finding, decisions.assessGate(facts));
    assert.equal(decisions.gateAssessmentTransition(ruled.value.state, rulesWhileLoading).ok, false);
    assert.equal(decisions.gateAssessmentTransition(ruled.value.state, reloadWhileRuling).ok, false);
  }
});
