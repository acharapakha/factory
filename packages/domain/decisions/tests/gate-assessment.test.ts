import { describe, expect, it } from "bun:test";
import { checkRules, validateGateAssessment } from "@acharapakha/factory-contracts";
import * as decisions from "../src/index.ts";
import { cleanFacts, HEAD_REV, OTHER_REV, rawFacts, toAssessmentRecord } from "./fixtures.ts";

describe("gate assessment", () => {
  // Why: every malformed or unbound source must fail closed as inputs_unbound in both assessGate and gateAssessmentTransition, and inputs_unbound must be terminal so it can never pass or request owner approval.
  it("inputs_unbound fails closed on malformed or unbound sources and never leads to passing or owner approval", () => {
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
          branch: {
            status: "observed",
            branchHead: HEAD_REV,
            expectation: { kind: "at_head" },
            headIncludesBase: null,
          },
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
      if (finding.verdict !== "failed") expect.unreachable(`${expected}: assessGate verdict`);
      expect(finding.reasonCode, `${expected}: assessGate reasonCode`).toBe("inputs_unbound");
      expect(
        finding.findings.some((f) => f.effect === "asks_owner"),
        `${expected}: no asks_owner`,
      ).toBe(false);
      if (!finding.findings[0]?.subjects.includes(expected)) expect.unreachable(`${expected}: subjects`);

      const step = decisions.gateAssessmentTransition(loading, {
        type: "inputs_loaded",
        binding: { bound: true, facts },
      });
      expect(step.ok, `${expected}: transition ok`).toBe(true);
      if (!step.ok) continue;
      expect(step.value.state.tag, `${expected}: failed state`).toBe("failed");
      if (step.value.state.tag !== "failed") continue;
      expect(step.value.state.reasonCode, `${expected}: machine reasonCode`).toBe("inputs_unbound");
      if (!step.value.state.unboundInputs?.includes(expected)) expect.unreachable(`${expected}: unboundInputs`);
      expect(step.value.effects[0]?.kind, `${expected}: record_unbound`).toBe("record_unbound");
      if (decisions.gateAssessmentTransition(step.value.state, { type: "rules_applied" }).ok !== false)
        expect.unreachable();
      if (decisions.gateAssessmentTransition(step.value.state, reload).ok !== false) expect.unreachable();
    }

    const unbound = decisions.gateAssessmentTransition(loading, {
      type: "inputs_loaded",
      binding: { bound: false, unboundInputs: ["change_set", "step_scope_facts"] },
    });
    expect(unbound).toStrictEqual({
      ok: true,
      value: {
        state: { tag: "failed", reasonCode: "inputs_unbound", unboundInputs: ["change_set", "step_scope_facts"] },
        effects: [
          { kind: "record_unbound", reasonCode: "inputs_unbound", unboundInputs: ["change_set", "step_scope_facts"] },
        ],
      },
    });
    if (unbound.ok)
      if (decisions.gateAssessmentTransition(unbound.value.state, { type: "rules_applied" }).ok !== false)
        expect.unreachable();

    const record = toAssessmentRecord(
      cleanFacts({ headRevision: "" }),
      decisions.assessGate(cleanFacts({ headRevision: "" })),
    );
    expect(validateGateAssessment(record)).toBe(true);
    expect(checkRules(record)).toStrictEqual([]);
  });

  // Why: binding must snapshot and freeze inputs once into ruling state so post-load mutations cannot alter verdicts and nothing binds twice.
  it("gateAssessmentTransition holds an independent frozen snapshot and binds only once", () => {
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
    if (loaded.ok !== true) expect.unreachable();
    if (scopeReads !== 1) expect.unreachable();
    if (!loaded.ok || loaded.value.state.tag !== "ruling") return;
    expect(Object.isFrozen(loaded.value.state.facts)).toBe(true);
    expect(Object.isFrozen(loaded.value.state.facts.contractTests)).toBe(true);
    expect(Object.isFrozen(loaded.value.state.facts.labels)).toBe(true);

    contractTests.length = 0;
    const ruled = decisions.gateAssessmentTransition(loaded.value.state, { type: "rules_applied" });
    if (scopeReads !== 1) expect.unreachable();
    if (ruled.ok !== true) expect.unreachable();
    if (!ruled.ok) return;
    if (ruled.value.state.tag !== "failed") expect.unreachable();
    if (ruled.value.state.tag === "failed")
      if (ruled.value.state.reasonCode !== "contract_unamended") expect.unreachable();
  });

  // Why: bound inputs advance to ruling, and rules_applied derives failed or owner_required from the bound snapshot while rejecting out-of-order and post-final events.
  it("gateAssessmentTransition moves bound inputs through ruling and rejects invalid transitions", () => {
    const loading = decisions.startGateAssessment();
    expect(loading).toStrictEqual({ tag: "loading" });

    const rulesWhileLoading = { type: "rules_applied" } as const;
    expect(decisions.gateAssessmentTransition(loading, rulesWhileLoading)).toStrictEqual({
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
      if (loaded.ok !== true) expect.unreachable();
      if (!loaded.ok || loaded.value.state.tag !== "ruling") continue;
      expect(loaded.value.effects).toStrictEqual([{ kind: "apply_rules", facts: loaded.value.state.facts }]);

      const reloadWhileRuling = { type: "inputs_loaded", binding: { bound: true, facts } } as const;
      if (decisions.gateAssessmentTransition(loaded.value.state, reloadWhileRuling).ok !== false) expect.unreachable();

      const ruled = decisions.gateAssessmentTransition(loaded.value.state, { type: "rules_applied" });
      if (ruled.ok !== true) expect.unreachable();
      if (!ruled.ok || (ruled.value.state.tag !== "failed" && ruled.value.state.tag !== "owner_required")) continue;
      if (ruled.value.state.tag !== expectedTag) expect.unreachable();
      expect(ruled.value.state.finding).toStrictEqual(decisions.assessGate(facts));
      if (decisions.gateAssessmentTransition(ruled.value.state, rulesWhileLoading).ok !== false) expect.unreachable();
      if (decisions.gateAssessmentTransition(ruled.value.state, reloadWhileRuling).ok !== false) expect.unreachable();
    }
  });
});
