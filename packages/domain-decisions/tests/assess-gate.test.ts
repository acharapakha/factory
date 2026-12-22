import assert from "node:assert/strict";
import { test } from "node:test";
import type { Labels } from "@acharapakha/factory-contracts";
import { checkRules, validateGateAssessment } from "@acharapakha/factory-contracts";
import * as decisions from "../src/index.ts";
import {
  BASE_REV,
  CLEAN_LABELS,
  cleanFacts,
  HEAD_REV,
  OTHER_REV,
  SENSITIVE_LABELS,
  TAINTED_LABELS,
  TAINTED_SENSITIVE_LABELS,
  toAssessmentRecord,
} from "./fixtures.ts";

// Why: under always_ask or a human_only merge policy, the gate must ask the owner with policy_always_ask and leave unproved questions undetermined.
test("O1 asks the owner under always_ask or human_only merge policy with undetermined questions", () => {
  const result = decisions.assessGate(cleanFacts({ policy: "always_ask", mergePolicy: "ship_gate" }));
  assert.equal(result.verdict, "owner_required");
  if (result.verdict !== "owner_required") return;
  assert.deepEqual(result.reasons, ["policy_always_ask"]);
  assert.deepEqual(result.questions, [
    { question: "reversibility", answer: "undetermined", basis: "not_judged", findingIds: [] },
    { question: "risk", answer: "undetermined", basis: "not_judged", findingIds: [] },
    { question: "toggle", answer: "undetermined", basis: "not_judged", findingIds: [] },
  ]);
  assert.deepEqual(
    result.findings.map((f) => ({ rule: f.rule, effect: f.effect, code: f.code })),
    [{ rule: "O1", effect: "asks_owner", code: "policy_always_ask" }],
  );
});

// Why: before calibrated decision models exist, two_way_auto must still ask the owner with auto_ship_unavailable, and combine with O1 when mergePolicy is human_only.
test("O2 asks the owner with auto_ship_unavailable when policy is two_way_auto", () => {
  const autoOnly = decisions.assessGate(cleanFacts({ policy: "two_way_auto", mergePolicy: "ship_gate" }));
  assert.equal(autoOnly.verdict, "owner_required");
  if (autoOnly.verdict !== "owner_required") return;
  assert.deepEqual(autoOnly.reasons, ["auto_ship_unavailable"]);

  const both = decisions.assessGate(cleanFacts({ policy: "two_way_auto", mergePolicy: "human_only" }));
  assert.equal(both.verdict, "owner_required");
  if (both.verdict !== "owner_required") return;
  assert.deepEqual(both.reasons, ["policy_always_ask", "auto_ship_unavailable"]);
});

// Why: an untrusted change set must always escalate to the owner with tainted_change so content-reading models never clear taint.
test("O3 adds tainted_change when the change set is untrusted", () => {
  const result = decisions.assessGate(cleanFacts({ labels: TAINTED_LABELS }));
  assert.equal(result.verdict, "owner_required");
  if (result.verdict !== "owner_required") return;
  assert.deepEqual(result.reasons, ["policy_always_ask", "tainted_change"]);
  assert.ok(result.findings.some((f) => f.rule === "O3" && f.code === "tainted_change" && f.effect === "asks_owner"));
});

// Why: touching a protected path must report protected_path and prove high risk factually.
test("O4 reports protected paths and marks risk as high from fact", () => {
  const paths = [".github/workflows/ci.yml", "packages/domain-policy/CHARTER.md"];
  const result = decisions.assessGate(cleanFacts({ changedPaths: paths, protectedPaths: paths }));
  assert.equal(result.verdict, "owner_required");
  if (result.verdict !== "owner_required") return;
  assert.deepEqual(result.reasons, ["policy_always_ask", "protected_path"]);
  const o4 = result.findings.find((f) => f.rule === "O4");
  assert.ok(o4 !== undefined);
  assert.deepEqual(o4.subjects, paths);
  assert.equal(o4.subjectCount, 2);
  assert.deepEqual(result.questions[1], {
    question: "risk",
    answer: "high",
    basis: "fact",
    findingIds: [o4.findingId],
  });
});

// Why: matching the one-way path list must report one_way_door and prove one_way reversibility factually.
test("O5 reports one-way paths and marks reversibility as one_way from fact", () => {
  const paths = ["db/migrations/001_init.sql"];
  const result = decisions.assessGate(cleanFacts({ changedPaths: paths, oneWayPaths: paths }));
  assert.equal(result.verdict, "owner_required");
  if (result.verdict !== "owner_required") return;
  assert.deepEqual(result.reasons, ["policy_always_ask", "one_way_door"]);
  const o5 = result.findings.find((f) => f.rule === "O5");
  assert.ok(o5 !== undefined);
  assert.deepEqual(o5.subjects, paths);
  assert.equal(o5.subjectCount, 1);
  assert.deepEqual(result.questions[0], {
    question: "reversibility",
    answer: "one_way",
    basis: "fact",
    findingIds: [o5.findingId],
  });
});

// Why: open and disputed owner steers must reach the owner at the ship gate, while satisfied and superseded steers do not.
test("O6 reports open and disputed steers and ignores satisfied or superseded steers", () => {
  const resolvedOnly = decisions.assessGate(
    cleanFacts({
      steers: {
        status: "present",
        steers: [
          { steerId: "steer-1", citationRef: "cit-1", state: "satisfied" },
          { steerId: "steer-2", citationRef: "cit-2", state: "superseded" },
        ],
      },
    }),
  );
  assert.equal(resolvedOnly.verdict, "owner_required");
  if (resolvedOnly.verdict !== "owner_required") return;
  assert.deepEqual(resolvedOnly.reasons, ["policy_always_ask"]);

  const unresolved = decisions.assessGate(
    cleanFacts({
      steers: {
        status: "present",
        steers: [
          { steerId: "steer-1", citationRef: "cit-1", state: "satisfied" },
          { steerId: "steer-2", citationRef: "cit-2", state: "open" },
          { steerId: "steer-3", citationRef: "cit-3", state: "disputed" },
        ],
        evidenceRefs: ["ev-steers"],
      },
    }),
  );
  assert.equal(unresolved.verdict, "owner_required");
  if (unresolved.verdict !== "owner_required") return;
  assert.deepEqual(unresolved.reasons, ["policy_always_ask", "steer_unresolved"]);
  const o6 = unresolved.findings.find((f) => f.rule === "O6");
  assert.ok(o6 !== undefined);
  assert.deepEqual(o6.subjects, ["steer-2", "steer-3"]);
  assert.equal(o6.subjectCount, 2);
  assert.deepEqual(o6.evidenceRefs, ["ev-steers", "cit-2", "cit-3"]);
});

// Why: missing, running, or unreadable evidence must escalate via O7, deferred CI counts only for before_push, and an observed branch without headIncludesBase counts as missing branch_state.
test("O7 reports missing, running, unreadable sources, missing headIncludesBase, and deferred CI outside before_push", () => {
  const deferredBeforePush = decisions.assessGate(
    cleanFacts({
      branch: {
        status: "observed",
        branchHead: null,
        expectation: { kind: "before_push", expectedOldRevision: null },
        headIncludesBase: true,
      },
      ci: { status: "deferred" },
    }),
  );
  assert.equal(deferredBeforePush.verdict, "owner_required");
  if (deferredBeforePush.verdict !== "owner_required") return;
  assert.deepEqual(deferredBeforePush.reasons, ["policy_always_ask"]);
  assert.equal(deferredBeforePush.ci, "deferred");

  const deferredAtHead = decisions.assessGate(cleanFacts({ ci: { status: "deferred" } }));
  assert.equal(deferredAtHead.verdict, "owner_required");
  if (deferredAtHead.verdict !== "owner_required") return;
  assert.equal(deferredAtHead.ci, "missing");
  assert.deepEqual(deferredAtHead.reasons, ["policy_always_ask", "evidence_missing"]);
  assert.deepEqual(deferredAtHead.findings.find((f) => f.rule === "O7")?.subjects, ["ci_result"]);

  const missingBaseProof = decisions.assessGate(
    cleanFacts({
      branch: { status: "observed", branchHead: HEAD_REV, expectation: { kind: "at_head" } },
    }),
  );
  assert.equal(missingBaseProof.verdict, "owner_required");
  if (missingBaseProof.verdict !== "owner_required") return;
  assert.deepEqual(missingBaseProof.reasons, ["policy_always_ask", "evidence_missing"]);
  assert.deepEqual(missingBaseProof.findings.find((f) => f.rule === "O7")?.subjects, ["branch_state"]);

  const missingAll = decisions.assessGate(
    cleanFacts({
      validation: { status: "missing" },
      scope: { status: "missing" },
      steers: { status: "missing" },
      branch: { status: "missing" },
      ci: { status: "missing" },
    }),
  );
  const o7Missing = missingAll.findings.find((f) => f.rule === "O7");
  assert.ok(o7Missing !== undefined);
  assert.deepEqual(o7Missing.subjects, [
    "validation_report",
    "declared_scope",
    "steer_list",
    "branch_state",
    "ci_result",
  ]);
  assert.equal(o7Missing.subjectCount, 5);

  const runningCi = decisions.assessGate(cleanFacts({ ci: { status: "running", evidenceRefs: ["ev-ci-run"] } }));
  const o7Running = runningCi.findings.find((f) => f.rule === "O7");
  assert.ok(o7Running !== undefined);
  assert.deepEqual(o7Running.subjects, ["ci_running"]);
  assert.equal(o7Running.subjectCount, 1);

  const unreadableSources = decisions.assessGate(
    cleanFacts({
      validation: { status: "present" } as unknown as decisions.GateValidationFacts,
      scope: { status: "present" } as unknown as decisions.GateScopeFacts,
      steers: { status: "present", steers: [null as unknown as decisions.GateSteer] },
      branch: { status: "observed" } as unknown as decisions.GateBranchFacts,
      ci: { status: "deferred" },
    }),
  );
  assert.equal(unreadableSources.verdict, "owner_required");
  const o7Unreadable = unreadableSources.findings.find((f) => f.rule === "O7");
  assert.ok(o7Unreadable !== undefined);
  assert.deepEqual(o7Unreadable.subjects, [
    "validation_report",
    "declared_scope",
    "steer_list",
    "branch_state",
    "ci_result",
  ]);
});

// Why: deploy gates are not supported yet and must fail clearly with unsupported_gate_kind rather than asking for a ship approval.
test("B1 fails unsupported gate kinds with unsupported_gate_kind", () => {
  const result = decisions.assessGate(cleanFacts({ gateKind: "deploy" }));
  assert.equal(result.verdict, "failed");
  if (result.verdict !== "failed") return;
  assert.equal(result.reasonCode, "unsupported_gate_kind");
  assert.ok(
    result.findings.some((f) => f.rule === "B1" && f.effect === "blocks" && f.code === "unsupported_gate_kind"),
  );
});

// Why: work types whose merge policy is forbidden must never open a ship approval.
test("B2 fails when the work type mergePolicy is forbidden", () => {
  const result = decisions.assessGate(cleanFacts({ mergePolicy: "forbidden" }));
  assert.equal(result.verdict, "failed");
  if (result.verdict !== "failed") return;
  assert.equal(result.reasonCode, "merge_forbidden");
  assert.ok(result.findings.some((f) => f.rule === "B2" && f.effect === "blocks" && f.code === "merge_forbidden"));
});

// Why: a task branch that moved from its expected head or pre-push revision, or no longer includes the live base branch, must fail with head_moved.
test("B7 checks at_head, before_push expectations, and base-branch inclusion", () => {
  const movedAtHead = decisions.assessGate(
    cleanFacts({
      branch: { status: "observed", branchHead: OTHER_REV, expectation: { kind: "at_head" }, headIncludesBase: true },
    }),
  );
  assert.equal(movedAtHead.verdict, "failed");
  if (movedAtHead.verdict === "failed") assert.equal(movedAtHead.reasonCode, "head_moved");
  assert.equal(
    movedAtHead.findings.some((f) => f.rule === "O7"),
    false,
  );

  const movedWithoutBaseProof = decisions.assessGate(
    cleanFacts({
      branch: { status: "observed", branchHead: OTHER_REV, expectation: { kind: "at_head" } },
    }),
  );
  assert.equal(movedWithoutBaseProof.verdict, "failed");
  if (movedWithoutBaseProof.verdict === "failed") assert.equal(movedWithoutBaseProof.reasonCode, "head_moved");
  assert.deepEqual(movedWithoutBaseProof.findings.find((f) => f.rule === "O7")?.subjects, ["branch_state"]);

  const firstPushClean = decisions.assessGate(
    cleanFacts({
      branch: {
        status: "observed",
        branchHead: null,
        expectation: { kind: "before_push", expectedOldRevision: null },
        headIncludesBase: true,
      },
      ci: { status: "deferred" },
    }),
  );
  assert.equal(firstPushClean.verdict, "owner_required");
  if (firstPushClean.verdict === "owner_required") assert.deepEqual(firstPushClean.reasons, ["policy_always_ask"]);

  const firstPushUnexpectedExists = decisions.assessGate(
    cleanFacts({
      branch: {
        status: "observed",
        branchHead: BASE_REV,
        expectation: { kind: "before_push", expectedOldRevision: null },
        headIncludesBase: true,
      },
    }),
  );
  assert.equal(firstPushUnexpectedExists.verdict, "failed");
  if (firstPushUnexpectedExists.verdict === "failed") {
    assert.equal(firstPushUnexpectedExists.reasonCode, "head_moved");
  }

  const updatePushMatching = decisions.assessGate(
    cleanFacts({
      branch: {
        status: "observed",
        branchHead: BASE_REV,
        expectation: { kind: "before_push", expectedOldRevision: BASE_REV },
        headIncludesBase: true,
      },
      ci: { status: "deferred" },
    }),
  );
  assert.equal(updatePushMatching.verdict, "owner_required");

  const updatePushMoved = decisions.assessGate(
    cleanFacts({
      branch: {
        status: "observed",
        branchHead: OTHER_REV,
        expectation: { kind: "before_push", expectedOldRevision: BASE_REV },
        headIncludesBase: true,
      },
    }),
  );
  assert.equal(updatePushMoved.verdict, "failed");
  if (updatePushMoved.verdict === "failed") assert.equal(updatePushMoved.reasonCode, "head_moved");

  const staleAgainstBase = decisions.assessGate(
    cleanFacts({
      branch: {
        status: "observed",
        branchHead: HEAD_REV,
        expectation: { kind: "at_head" },
        headIncludesBase: false,
      },
    }),
  );
  assert.equal(staleAgainstBase.verdict, "failed");
  if (staleAgainstBase.verdict === "failed") assert.equal(staleAgainstBase.reasonCode, "head_moved");
});

// Why: red hosted CI on the assessed head must block shipping with ci_failed without misreporting CI as missing.
test("B3 fails when hosted CI is red", () => {
  const result = decisions.assessGate(cleanFacts({ ci: { status: "red", evidenceRefs: ["ev-ci-red"] } }));
  assert.equal(result.verdict, "failed");
  if (result.verdict !== "failed") return;
  assert.equal(result.reasonCode, "ci_failed");
  assert.equal(result.ci, "red");
  assert.equal(
    result.findings.some((f) => f.rule === "O7"),
    false,
  );
});

// Why: a failing validation report, or a passing report produced for an older head revision, must block shipping.
test("B4 fails when validation failed or was recorded for another head revision", () => {
  const failedReport = decisions.assessGate(
    cleanFacts({
      validation: { status: "present", passed: false, headRevision: HEAD_REV },
    }),
  );
  assert.equal(failedReport.verdict, "failed");
  if (failedReport.verdict === "failed") assert.equal(failedReport.reasonCode, "validation_failed");

  const staleReport = decisions.assessGate(
    cleanFacts({
      validation: { status: "present", passed: true, headRevision: OTHER_REV },
    }),
  );
  assert.equal(staleReport.verdict, "failed");
  if (staleReport.verdict === "failed") assert.equal(staleReport.reasonCode, "validation_failed");
});

// Why: editing a contract test requires an amendment approved by the owner or an independent validator, never its own author.
test("B5 blocks unamended or self-approved contract test edits and allows independently approved amendments", () => {
  const changedPaths = ["src/service.ts", "tests/contract.test.ts"];
  const scope = {
    status: "present" as const,
    outOfScopePaths: [],
    contractTests: ["tests/contract.test.ts"],
    evidenceRefs: ["ev-contract"],
  };
  const unamended = decisions.assessGate(cleanFacts({ changedPaths, scope }));
  assert.equal(unamended.verdict, "failed");
  if (unamended.verdict === "failed") assert.equal(unamended.reasonCode, "contract_unamended");
  const b5 = unamended.findings.find((f) => f.rule === "B5");
  assert.ok(b5 !== undefined);
  assert.deepEqual(b5.subjects, ["tests/contract.test.ts"]);

  for (const invalidAmendment of [
    { paths: ["tests/contract.test.ts"], authorActorId: "lead-1" },
    {
      paths: ["tests/contract.test.ts"],
      authorActorId: "lead-1",
      approverActorId: "lead-1",
      approverRole: "validator" as const,
    },
    {
      paths: ["tests/contract.test.ts"],
      authorActorId: "lead-1",
      approverActorId: "peer-1",
      approverRole: "other" as const,
    },
  ]) {
    const blocked = decisions.assessGate(cleanFacts({ changedPaths, scope, amendments: [invalidAmendment] }));
    assert.equal(blocked.verdict, "failed");
    if (blocked.verdict === "failed") assert.equal(blocked.reasonCode, "contract_unamended");
  }

  for (const role of ["validator", "owner"] as const) {
    const allowed = decisions.assessGate(
      cleanFacts({
        changedPaths,
        scope,
        amendments: [
          {
            paths: ["tests/contract.test.ts"],
            authorActorId: "lead-1",
            approverActorId: "reviewer-1",
            approverRole: role,
            evidenceRef: "ev-amend-1",
          },
        ],
      }),
    );
    assert.equal(allowed.verdict, "owner_required");
  }
});

// Why: out-of-scope files fail with B6 unless justified by exact path, non-empty reason, and current head, never lifting policy-unreadable paths, and capping subjects at 50.
test("B6 and O8 enforce exact-path current-head justifications, block unreadable paths, and cap subjects at 50", () => {
  const withScope = (
    outOfScopePaths: readonly string[],
    justifications: readonly decisions.GatePathJustification[],
    unreadablePaths: readonly string[] = [],
  ) =>
    decisions.assessGate(
      cleanFacts({
        changedPaths: ["src/service.ts", ...outOfScopePaths],
        unreadablePaths,
        scope: { status: "present", outOfScopePaths, contractTests: [] },
        justifications,
      }),
    );

  for (const badJustification of [
    [],
    [{ path: "scripts/helper.ts", reason: "   ", headRevision: HEAD_REV }],
    [{ path: "scripts/helper.ts", reason: "shared type", headRevision: OTHER_REV }],
    [{ path: "scripts/*", reason: "glob claim", headRevision: HEAD_REV }],
    [{ path: "scripts/", reason: "folder claim", headRevision: HEAD_REV }],
    [{ path: "scripts", reason: "parent folder claim", headRevision: HEAD_REV }],
  ]) {
    const blocked = withScope(["scripts/helper.ts"], badJustification);
    assert.equal(blocked.verdict, "failed");
    if (blocked.verdict === "failed") assert.equal(blocked.reasonCode, "out_of_scope");
  }

  const fullwidthSlash = "src/a\uff0fb.ts";
  const unreadableBlocked = withScope(
    [fullwidthSlash],
    [{ path: fullwidthSlash, reason: "exact string attempt", headRevision: HEAD_REV }],
    [fullwidthSlash],
  );
  assert.equal(unreadableBlocked.verdict, "failed");
  if (unreadableBlocked.verdict === "failed") assert.equal(unreadableBlocked.reasonCode, "out_of_scope");
  assert.deepEqual(unreadableBlocked.findings.find((f) => f.rule === "B6")?.subjects, [fullwidthSlash]);
  assert.equal(
    unreadableBlocked.findings.some((f) => f.rule === "O8"),
    false,
  );

  const manyPaths = Array.from({ length: 55 }, (_, i) => `extra/file-${i + 1}.ts`);
  const validJustifications = manyPaths.map((path) => ({
    path,
    reason: "moved shared helper",
    headRevision: HEAD_REV,
    evidenceRef: "ev-just",
  }));
  const justified = withScope(manyPaths, validJustifications);
  assert.equal(justified.verdict, "owner_required");
  if (justified.verdict !== "owner_required") return;
  assert.deepEqual(justified.reasons, ["policy_always_ask", "out_of_scope_justified"]);
  const o8 = justified.findings.find((f) => f.rule === "O8");
  assert.ok(o8 !== undefined);
  assert.equal(o8.subjects.length, 50);
  assert.equal(o8.subjectCount, 55);
  assert.equal(
    justified.findings.some((f) => f.rule === "B6"),
    false,
  );
});

// Why: direct calls to assessGate with empty head, incomplete labels, or classified paths absent from changedPaths must fail closed with inputs_unbound.
test("assessGate fails closed with inputs_unbound on unbound facts", () => {
  const cases: readonly decisions.GateFacts[] = [
    cleanFacts({ headRevision: "", branch: { status: "missing" }, validation: { status: "missing" } }),
    cleanFacts({ labels: { untrusted: false, sensitive: false, uSources: ["prov-1"], sSources: [] } }),
    cleanFacts({ labels: { untrusted: false, sensitive: false } as unknown as Labels }),
    cleanFacts({
      changedPaths: [],
      scope: {
        status: "present",
        outOfScopePaths: ["tests/contract.test.ts"],
        contractTests: ["tests/contract.test.ts"],
      },
      justifications: [{ path: "tests/contract.test.ts", reason: "claimed", headRevision: HEAD_REV }],
    }),
    cleanFacts({ protectedPaths: ["absent.ts"] }),
    cleanFacts({ oneWayPaths: ["absent.sql"] }),
    cleanFacts({ unreadablePaths: ["absent\uff0fpath.ts"] }),
  ];

  for (const facts of cases) {
    const finding = decisions.assessGate(facts);
    assert.equal(finding.verdict, "failed");
    if (finding.verdict === "failed") {
      assert.equal(finding.reasonCode, "inputs_unbound");
    }
  }
});

// Why: every rule that fires must be recorded in findings, and the first blocking rule in table order (B1, B2, B7, B3, B4, B5, B6) sets reasonCode.
test("assessGate records all firing rules and selects reasonCode by table priority order", () => {
  const b7BeforeB3 = decisions.assessGate(
    cleanFacts({
      labels: TAINTED_LABELS,
      branch: { status: "observed", branchHead: OTHER_REV, expectation: { kind: "at_head" }, headIncludesBase: true },
      ci: { status: "red" },
      validation: { status: "present", passed: false, headRevision: HEAD_REV },
      changedPaths: ["tests/contract.test.ts", "extra.ts"],
      scope: { status: "present", outOfScopePaths: ["extra.ts"], contractTests: ["tests/contract.test.ts"] },
    }),
  );
  assert.equal(b7BeforeB3.verdict, "failed");
  if (b7BeforeB3.verdict !== "failed") return;
  assert.equal(b7BeforeB3.reasonCode, "head_moved");
  assert.deepEqual(
    b7BeforeB3.findings.map((f) => f.rule),
    ["B7", "B3", "B4", "B5", "B6", "O1", "O3"],
  );
});

// Why: no bound combination may produce passed, owner_required always names at least one reason without blocking findings, and every output satisfies the ship contract schema and cross-field rules.
test("focused cases: bound combinations never produce passed and every record satisfies contracts", () => {
  const gateKinds = ["ship", "deploy"] as const;
  const policies = ["always_ask", "two_way_auto"] as const;
  const mergePolicies = ["ship_gate", "human_only", "forbidden"] as const;
  const labelCases: readonly Labels[] = [CLEAN_LABELS, TAINTED_LABELS, SENSITIVE_LABELS, TAINTED_SENSITIVE_LABELS];
  const branchCiCases: readonly {
    readonly branch: decisions.GateBranchFacts;
    readonly ci: decisions.GateCiFacts;
  }[] = [
    {
      branch: { status: "observed", branchHead: HEAD_REV, expectation: { kind: "at_head" }, headIncludesBase: true },
      ci: { status: "green", evidenceRefs: ["ev-ci"] },
    },
    {
      branch: { status: "observed", branchHead: HEAD_REV, expectation: { kind: "at_head" }, headIncludesBase: true },
      ci: { status: "red", evidenceRefs: ["ev-ci"] },
    },
    {
      branch: { status: "observed", branchHead: HEAD_REV, expectation: { kind: "at_head" }, headIncludesBase: true },
      ci: { status: "running", evidenceRefs: ["ev-ci"] },
    },
    {
      branch: { status: "observed", branchHead: HEAD_REV, expectation: { kind: "at_head" }, headIncludesBase: true },
      ci: { status: "deferred" },
    },
    {
      branch: {
        status: "observed",
        branchHead: null,
        expectation: { kind: "before_push", expectedOldRevision: null },
        headIncludesBase: true,
      },
      ci: { status: "deferred" },
    },
    {
      branch: { status: "observed", branchHead: HEAD_REV, expectation: { kind: "at_head" } },
      ci: { status: "green", evidenceRefs: ["ev-ci"] },
    },
    {
      branch: { status: "observed", branchHead: HEAD_REV, expectation: { kind: "at_head" }, headIncludesBase: false },
      ci: { status: "green", evidenceRefs: ["ev-ci"] },
    },
    {
      branch: { status: "missing" },
      ci: { status: "missing" },
    },
  ];
  const evidenceCases: readonly Partial<decisions.GateFacts>[] = [
    {},
    { validation: { status: "missing" }, scope: { status: "missing" }, steers: { status: "missing" } },
    {
      changedPaths: ["src/service.ts", ".github/workflows/ci.yml", "db/migrations/001.sql"],
      protectedPaths: [".github/workflows/ci.yml"],
      oneWayPaths: ["db/migrations/001.sql"],
      steers: { status: "present", steers: [{ steerId: "steer-1", citationRef: "cit-1", state: "open" }] },
    },
    {
      changedPaths: ["src/service.ts", "tests/contract.test.ts"],
      scope: { status: "present", outOfScopePaths: [], contractTests: ["tests/contract.test.ts"] },
    },
  ];

  let checked = 0;
  for (const gateKind of gateKinds) {
    for (const policy of policies) {
      for (const mergePolicy of mergePolicies) {
        for (const labels of labelCases) {
          for (const { branch, ci } of branchCiCases) {
            for (const extra of evidenceCases) {
              const facts = cleanFacts({ gateKind, policy, mergePolicy, labels, branch, ci, ...extra });
              const finding = decisions.assessGate(facts);
              checked += 1;

              const verdict: string = finding.verdict;
              assert.notEqual(verdict, "passed");
              if (finding.verdict === "owner_required") {
                assert.ok(finding.reasons.length >= 1);
                assert.equal(
                  finding.findings.some((f) => f.effect === "blocks"),
                  false,
                );
              } else {
                assert.ok(finding.findings.some((f) => f.effect === "blocks"));
              }

              const record = toAssessmentRecord(facts, finding);
              assert.equal(validateGateAssessment(record), true);
              assert.deepEqual(checkRules(record), []);
            }
          }
        }
      }
    }
  }
  assert.ok(checked > 500);
});

// Why: out-of-scope justifications must emit B6 for every remaining unjustified path and O8 for every justified path, never justify unreadable paths, and never improve a failed verdict.
test("focused cases: justifications assert exact B6 and O8 partitions, block unreadable paths, and preserve verdict monotonicity", () => {
  const readablePaths = ["extra/a.ts", "extra/b.ts", "routes/[id]/page.ts"] as const;
  const fullwidth = "src/a\uff0fb.ts";
  const unreadableCases = [fullwidth, "/abs/x.ts", "src/../escape.ts"] as const;

  const baselines: readonly { readonly name: string; readonly overrides: Partial<decisions.GateFacts> }[] = [
    { name: "clean owner_required", overrides: {} },
    { name: "two_way_auto owner_required", overrides: { policy: "two_way_auto" } },
    { name: "ci_failed baseline", overrides: { ci: { status: "red", evidenceRefs: ["ev-ci"] } } },
  ];

  // Every subset of readablePaths receives valid justifications; remaining readablePaths stay unjustified.
  for (const baseline of baselines) {
    const baseResult = decisions.assessGate(cleanFacts(baseline.overrides));
    for (let mask = 0; mask < 1 << readablePaths.length; mask += 1) {
      const justifiedPaths = readablePaths.filter((_, bit) => (mask & (1 << bit)) !== 0);
      const unjustifiedPaths = readablePaths.filter((_, bit) => (mask & (1 << bit)) === 0);

      const justifications: decisions.GatePathJustification[] = [
        ...justifiedPaths.map((path) => ({
          path,
          reason: `needed for ${path}`,
          headRevision: HEAD_REV,
          evidenceRef: "ev-just",
        })),
        // Invalid justifications targeting the unjustified paths must not lift B6.
        ...unjustifiedPaths.map((path) => ({
          path,
          reason: "   ",
          headRevision: HEAD_REV,
        })),
        ...unjustifiedPaths.map((path) => ({
          path,
          reason: "wrong head",
          headRevision: OTHER_REV,
        })),
      ];

      const result = decisions.assessGate(
        cleanFacts({
          ...baseline.overrides,
          changedPaths: ["src/service.ts", ...readablePaths],
          scope: { status: "present", outOfScopePaths: readablePaths, contractTests: [] },
          justifications,
        }),
      );

      const b6 = result.findings.find((f) => f.rule === "B6");
      const o8 = result.findings.find((f) => f.rule === "O8");

      if (unjustifiedPaths.length > 0) {
        assert.equal(result.verdict, "failed", `${baseline.name} mask ${mask}: unjustified paths must fail`);
        assert.deepEqual(b6?.subjects, unjustifiedPaths, `${baseline.name} mask ${mask}: B6 must list all unjustified`);
      } else {
        assert.equal(b6, undefined, `${baseline.name} mask ${mask}: no B6 when all readable paths justified`);
      }

      if (justifiedPaths.length > 0) {
        assert.deepEqual(o8?.subjects, justifiedPaths, `${baseline.name} mask ${mask}: O8 must list all justified`);
        if (result.verdict === "owner_required") {
          assert.ok(result.reasons.includes("out_of_scope_justified"));
        }
      } else {
        assert.equal(o8, undefined, `${baseline.name} mask ${mask}: no O8 when nothing justified`);
      }

      if (baseResult.verdict === "failed") {
        assert.equal(result.verdict, "failed", `${baseline.name} mask ${mask}: justifications must not improve failed`);
      }
    }
  }

  // Policy-unreadable paths (including normalization-changing fullwidth slash) can never be justified alongside readable paths.
  for (const unreadable of unreadableCases) {
    const outOfScopePaths = ["extra/a.ts", unreadable];
    const result = decisions.assessGate(
      cleanFacts({
        changedPaths: ["src/service.ts", ...outOfScopePaths],
        unreadablePaths: [unreadable],
        scope: { status: "present", outOfScopePaths, contractTests: [] },
        justifications: outOfScopePaths.map((path) => ({
          path,
          reason: "exact path justification",
          headRevision: HEAD_REV,
          evidenceRef: "ev-just",
        })),
      }),
    );
    assert.equal(result.verdict, "failed", `${unreadable} must block even with exact justification`);
    assert.deepEqual(result.findings.find((f) => f.rule === "B6")?.subjects, [unreadable]);
    assert.deepEqual(result.findings.find((f) => f.rule === "O8")?.subjects, ["extra/a.ts"]);
  }
});
