import assert from "node:assert/strict";
import { test } from "node:test";
import type { Labels } from "@acharapakha/factory-contracts";
import { checkRules, validateGateAssessment } from "@acharapakha/factory-contracts";
import * as decisions from "../src/index.ts";
import { BASE_REV, cleanFacts, HEAD_REV, OTHER_REV, TAINTED_LABELS, toAssessmentRecord } from "./fixtures.ts";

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
  const result = decisions.assessGate(
    cleanFacts({ protectedPaths: [".github/workflows/ci.yml", "packages/domain-policy/CHARTER.md"] }),
  );
  assert.equal(result.verdict, "owner_required");
  if (result.verdict !== "owner_required") return;
  assert.deepEqual(result.reasons, ["policy_always_ask", "protected_path"]);
  const o4 = result.findings.find((f) => f.rule === "O4");
  assert.ok(o4 !== undefined);
  assert.deepEqual(o4.subjects, [".github/workflows/ci.yml", "packages/domain-policy/CHARTER.md"]);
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
  const result = decisions.assessGate(cleanFacts({ oneWayPaths: ["db/migrations/001_init.sql"] }));
  assert.equal(result.verdict, "owner_required");
  if (result.verdict !== "owner_required") return;
  assert.deepEqual(result.reasons, ["policy_always_ask", "one_way_door"]);
  const o5 = result.findings.find((f) => f.rule === "O5");
  assert.ok(o5 !== undefined);
  assert.deepEqual(o5.subjects, ["db/migrations/001_init.sql"]);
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

// Why: missing or running evidence must escalate to the owner naming every gap, while deferred CI for a post-approval push is not missing evidence.
test("O7 names each missing or running evidence source and treats deferred CI as expected", () => {
  const deferredCi = decisions.assessGate(cleanFacts({ ci: { status: "deferred" } }));
  assert.equal(deferredCi.verdict, "owner_required");
  if (deferredCi.verdict !== "owner_required") return;
  assert.deepEqual(deferredCi.reasons, ["policy_always_ask"]);
  assert.equal(deferredCi.ci, "deferred");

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
      branch: { status: "observed", branchHead: OTHER_REV, expectation: { kind: "at_head" } },
    }),
  );
  assert.equal(movedAtHead.verdict, "failed");
  if (movedAtHead.verdict === "failed") assert.equal(movedAtHead.reasonCode, "head_moved");

  const firstPushClean = decisions.assessGate(
    cleanFacts({
      branch: {
        status: "observed",
        branchHead: null,
        expectation: { kind: "before_push", expectedOldRevision: null },
      },
      ci: { status: "deferred" },
    }),
  );
  assert.equal(firstPushClean.verdict, "owner_required");

  const firstPushUnexpectedExists = decisions.assessGate(
    cleanFacts({
      branch: {
        status: "observed",
        branchHead: BASE_REV,
        expectation: { kind: "before_push", expectedOldRevision: null },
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
  const unamended = decisions.assessGate(cleanFacts({ changedPaths }));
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
    const blocked = decisions.assessGate(cleanFacts({ changedPaths, amendments: [invalidAmendment] }));
    assert.equal(blocked.verdict, "failed");
    if (blocked.verdict === "failed") assert.equal(blocked.reasonCode, "contract_unamended");
  }

  for (const role of ["validator", "owner"] as const) {
    const allowed = decisions.assessGate(
      cleanFacts({
        changedPaths,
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

// Why: out-of-scope files fail with B6 unless justified by exact path, non-empty reason, and current head, which turns B6 into O8 and caps subjects at 50.
test("B6 and O8 enforce exact-path current-head justifications and cap recorded subjects at 50", () => {
  const withScope = (outOfScopePaths: readonly string[], justifications: readonly decisions.GatePathJustification[]) =>
    decisions.assessGate(
      cleanFacts({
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

// Why: every rule that fires must be recorded in findings, and the first blocking rule in table order (B1, B2, B7, B3, B4, B5, B6) sets reasonCode.
test("assessGate records all firing rules and selects reasonCode by table priority order", () => {
  const b7BeforeB3 = decisions.assessGate(
    cleanFacts({
      labels: TAINTED_LABELS,
      branch: { status: "observed", branchHead: OTHER_REV, expectation: { kind: "at_head" } },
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

/** Deterministic 32-bit PRNG (mulberry32) so property failures are 100% reproducible without global state. */
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: () => number, values: readonly [T, ...T[]]): T {
  const idx = Math.floor(rng() * values.length);
  return values[idx] ?? values[0];
}

function subset<T>(rng: () => number, pool: readonly T[]): T[] {
  return pool.filter(() => rng() < 0.35);
}

const PATH_POOL = [
  "src/index.ts",
  "packages/domain-policy/CHARTER.md",
  "db/migrations/001.sql",
  "tests/contract.test.ts",
  "routes/[id]/page.ts",
  "",
  "/src/unreadable.ts",
  "src/../escape.ts",
  "src//double.ts",
  "src\\backslash.ts",
  "src/\u0000nul.ts",
] as const;

const LABEL_POOL: readonly [Labels, ...Labels[]] = [
  { untrusted: false, sensitive: false, uSources: [], sSources: [] },
  { untrusted: true, sensitive: false, uSources: ["prov-u"], sSources: [] },
  { untrusted: false, sensitive: true, uSources: [], sSources: ["prov-s"] },
  { untrusted: true, sensitive: true, uSources: ["prov-u"], sSources: ["prov-s"] },
];

function generateFacts(rng: () => number): decisions.GateFacts {
  const headRevision = pick(rng, [HEAD_REV, OTHER_REV, ""]);
  const changedPaths = subset(rng, PATH_POOL);
  const protectedPaths = subset(rng, PATH_POOL);
  const oneWayPaths = subset(rng, PATH_POOL);
  const outOfScopePaths = subset(rng, PATH_POOL);
  const contractTests = subset(rng, ["tests/contract.test.ts", "tests/api.test.ts", "/src/unreadable.ts"]);

  const branch: decisions.GateBranchFacts =
    rng() < 0.2
      ? { status: "missing" }
      : {
          status: "observed",
          branchHead: pick(rng, [HEAD_REV, BASE_REV, OTHER_REV, null]),
          expectation:
            rng() < 0.5
              ? { kind: "at_head" }
              : { kind: "before_push", expectedOldRevision: pick(rng, [null, BASE_REV, OTHER_REV]) },
          ...(rng() < 0.7 ? { headIncludesBase: rng() < 0.7 } : {}),
          evidenceRefs: ["ev-branch"],
        };

  const validation: decisions.GateValidationFacts =
    rng() < 0.2
      ? { status: "missing" }
      : {
          status: "present",
          passed: rng() < 0.7,
          headRevision: pick(rng, [HEAD_REV, OTHER_REV]),
          evidenceRefs: ["ev-val"],
        };

  const scope: decisions.GateScopeFacts =
    rng() < 0.2
      ? { status: "missing" }
      : {
          status: "present",
          outOfScopePaths,
          contractTests,
          evidenceRefs: ["ev-scope"],
        };

  const steers: decisions.GateSteerFacts =
    rng() < 0.2
      ? { status: "missing" }
      : {
          status: "present",
          steers: subset(rng, [
            { steerId: "steer-1", citationRef: "cit-1", state: "open" as const },
            { steerId: "steer-2", citationRef: "cit-2", state: "disputed" as const },
            { steerId: "steer-3", citationRef: "cit-3", state: "satisfied" as const },
            { steerId: "steer-4", citationRef: "cit-4", state: "superseded" as const },
          ]),
          evidenceRefs: ["ev-steers"],
        };

  const amendments: decisions.GateContractAmendment[] =
    rng() < 0.5
      ? []
      : [
          {
            paths: subset(rng, contractTests),
            authorActorId: "author-1",
            ...(rng() < 0.75 ? { approverActorId: pick(rng, ["author-1", "reviewer-1"]) } : {}),
            ...(rng() < 0.75 ? { approverRole: pick(rng, ["owner", "validator", "author", "other"]) } : {}),
            evidenceRef: "ev-amend",
          },
        ];

  const justifications: decisions.GatePathJustification[] = outOfScopePaths
    .filter(() => rng() < 0.6)
    .map((path) => ({
      path: rng() < 0.8 ? path : "src/*",
      reason: pick(rng, ["needed for shared contract", "   ", ""]),
      headRevision: pick(rng, [HEAD_REV, OTHER_REV]),
      evidenceRef: "ev-just",
    }));

  return {
    gateKind: pick(rng, ["ship", "ship", "ship", "deploy"]),
    headRevision,
    policy: pick(rng, ["always_ask", "two_way_auto"]),
    mergePolicy: pick(rng, ["ship_gate", "human_only", "forbidden"]),
    labels: pick(rng, LABEL_POOL),
    changedPaths,
    protectedPaths,
    oneWayPaths,
    branch,
    ci: { status: pick(rng, ["green", "red", "running", "deferred", "missing"]), evidenceRefs: ["ev-ci"] },
    validation,
    scope,
    steers,
    amendments,
    justifications,
    evidenceRefs: ["ev-diff"],
  };
}

// Why: no input may produce a passed verdict before calibrated models exist, every owner_required verdict must name at least one reason, and every output must satisfy the ship contract schema and cross-field rules.
test("property: generated facts never produce passed, owner_required always has reasons, and records satisfy contracts", () => {
  const rng = createRng(0xdec15104);
  for (let i = 0; i < 600; i += 1) {
    const facts = generateFacts(rng);
    const finding = decisions.assessGate(facts);
    const verdict: string = finding.verdict;
    assert.notEqual(verdict, "passed", `iteration ${i} unexpectedly passed`);
    if (finding.verdict === "owner_required") {
      assert.ok(finding.reasons.length >= 1, `iteration ${i} had empty owner reasons`);
      assert.equal(
        finding.findings.some((f) => f.effect === "blocks"),
        false,
        `iteration ${i} owner_required carried a blocking finding`,
      );
    } else {
      assert.ok(
        finding.findings.some((f) => f.effect === "blocks"),
        `iteration ${i} failed without a blocking finding`,
      );
    }

    const record = toAssessmentRecord(facts, finding);
    assert.equal(validateGateAssessment(record), true, `iteration ${i} failed schema validation`);
    assert.deepEqual(checkRules(record), [], `iteration ${i} violated ship cross-field rules`);
  }
});

// Why: agent justifications for out-of-scope files must never improve the verdict over having no out-of-scope files, unreadable paths must never be justifiable, and justified out-of-scope files must always add O8.
test("property: justifications never improve the verdict over in-scope changes, reject unreadable paths, and always record O8 when lifting B6", () => {
  const rng = createRng(0x08b6f11e);
  const rank = (verdict: decisions.GateFinding["verdict"]): number => (verdict === "failed" ? 0 : 1);
  const readableExtraPool = ["extra/a.ts", "extra/nested/b.ts", "routes/[id]/page.ts"] as const;
  const unreadablePool = ["/abs/x.ts", "src/../escape.ts", "src//dup.ts", "src\\win.ts", "src/\u0000nul.ts"] as const;

  for (let i = 0; i < 400; i += 1) {
    const sample = generateFacts(rng);
    const contractTests = sample.scope.status === "present" ? sample.scope.contractTests : [];
    const baseFacts: decisions.GateFacts = {
      ...sample,
      headRevision: HEAD_REV,
      scope: { status: "present", outOfScopePaths: [], contractTests, evidenceRefs: ["ev-scope"] },
      justifications: [],
    };
    const baseResult = decisions.assessGate(baseFacts);

    const outOfScopePaths = [pick(rng, readableExtraPool), ...subset(rng, readableExtraPool)];

    // Arbitrary justifications (partial, blank, wrong head, glob, or valid): verdict is never better than baseResult.
    const arbitraryJustifications = outOfScopePaths
      .filter(() => rng() < 0.7)
      .map((path) => ({
        path: rng() < 0.75 ? path : "extra/*",
        reason: pick(rng, ["shared type move", "  ", ""]),
        headRevision: pick(rng, [HEAD_REV, OTHER_REV]),
      }));
    const withArbitrary = decisions.assessGate({
      ...baseFacts,
      scope: { status: "present", outOfScopePaths, contractTests, evidenceRefs: ["ev-scope"] },
      justifications: arbitraryJustifications,
    });
    assert.ok(
      rank(withArbitrary.verdict) <= rank(baseResult.verdict),
      `iteration ${i} arbitrary justifications improved verdict`,
    );

    // Full valid justifications for every readable out-of-scope path: verdict is never better than baseResult, and O8 is always present.
    const fullJustifications = outOfScopePaths.map((path, j) => ({
      path,
      reason: `reason-${i}-${j}`,
      headRevision: HEAD_REV,
      evidenceRef: "ev-just",
    }));
    const withFull = decisions.assessGate({
      ...baseFacts,
      scope: { status: "present", outOfScopePaths, contractTests, evidenceRefs: ["ev-scope"] },
      justifications: fullJustifications,
    });
    assert.ok(
      rank(withFull.verdict) <= rank(baseResult.verdict),
      `iteration ${i} full justifications improved verdict`,
    );
    assert.ok(
      withFull.findings.some((f) => f.rule === "O8" && f.code === "out_of_scope_justified"),
      `iteration ${i} missing O8 finding`,
    );
    if (withFull.verdict === "owner_required") {
      assert.ok(withFull.reasons.includes("out_of_scope_justified"), `iteration ${i} missing O8 in reasons`);
    }

    // Unreadable out-of-scope paths fail closed: even an identical path string in justifications cannot lift B6.
    const unreadable = pick(rng, unreadablePool);
    const withUnreadable = decisions.assessGate({
      ...baseFacts,
      scope: { status: "present", outOfScopePaths: [unreadable], contractTests, evidenceRefs: ["ev-scope"] },
      justifications: [{ path: unreadable, reason: "attempt to justify unreadable path", headRevision: HEAD_REV }],
    });
    assert.equal(
      withUnreadable.verdict,
      "failed",
      `iteration ${i} unreadable path ${JSON.stringify(unreadable)} did not fail`,
    );
    assert.ok(
      withUnreadable.findings.some((f) => f.rule === "B6" && f.code === "out_of_scope"),
      `iteration ${i} unreadable path ${JSON.stringify(unreadable)} bypassed B6`,
    );
  }
});
