import { describe, expect, it } from "bun:test";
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

describe("assess gate", () => {
  // Only an objection speaks for the reviewer. A missing review must explain why.
  it("O9 distinguishes an objection from a missing review", () => {
    for (const [review, code, subjects] of [
      ["ask_owner", "unfavourable", ["unsure", "private_text"]],
      ["not_started", "abstention", ["not_started"]],
    ] as const) {
      // What the objection is about decides who may answer it, so its codes stay with the finding.
      const reviewReasons = review === "ask_owner" ? ["unsure", "private_text", "unsure"] : [];
      const result = decisions.assessGate(cleanFacts({ review, reviewReasons }));
      if (result.verdict !== "owner_required") expect.unreachable();
      expect(result.findings.find((f) => f.rule === "O9")).toMatchObject({ effect: "asks_owner", code, subjects });
    }
  });

  it("O9 names each unanswered review, also beside an objection", () => {
    for (const [review, codes] of [
      ["unanswered", ["abstention"]],
      ["ask_owner", ["unfavourable", "abstention"]],
      ["joined", ["abstention", "abstention"]],
      ["spend_unknown", ["abstention", "abstention"]],
    ] as const) {
      const result = decisions.assessGate(cleanFacts({ review, reviewsUnanswered: ["design"] }));
      const found = result.findings.filter(({ rule }) => rule === "O9");
      expect(found.map(({ code }) => code)).toStrictEqual([...codes]);
      expect(found.at(-1)?.subjects).toStrictEqual(["unanswered", "design"]);
    }
  });

  // Why: under always_ask or a human_only merge policy, the gate must ask the owner with policy_always_ask and leave unproved questions undetermined.
  it("O1 asks the owner under always_ask or human_only merge policy with undetermined questions", () => {
    const result = decisions.assessGate(cleanFacts({ policy: "always_ask", mergePolicy: "ship_gate" }));
    if (result.verdict !== "owner_required") expect.unreachable();
    if (result.verdict !== "owner_required") return;
    expect(result.reasons).toStrictEqual(["policy_always_ask"]);
    expect(result.questions).toStrictEqual([
      { question: "reversibility", answer: "undetermined", basis: "not_judged", findingIds: [] },
      { question: "risk", answer: "undetermined", basis: "not_judged", findingIds: [] },
      { question: "toggle", answer: "undetermined", basis: "not_judged", findingIds: [] },
    ]);
    expect(result.findings.map((f) => ({ rule: f.rule, effect: f.effect, code: f.code }))).toStrictEqual([
      { rule: "O1", effect: "asks_owner", code: "policy_always_ask" },
    ]);
  });

  // Why: before calibrated decision models exist, two_way_auto must still ask the owner with auto_ship_unavailable, and combine with O1 when mergePolicy is human_only.
  it("O2 asks the owner with auto_ship_unavailable when policy is two_way_auto", () => {
    const autoOnly = decisions.assessGate(cleanFacts({ policy: "two_way_auto", mergePolicy: "ship_gate" }));
    if (autoOnly.verdict !== "owner_required") expect.unreachable();
    if (autoOnly.verdict === "owner_required") expect(autoOnly.reasons).toStrictEqual(["auto_ship_unavailable"]);

    const both = decisions.assessGate(cleanFacts({ policy: "two_way_auto", mergePolicy: "human_only" }));
    if (both.verdict !== "owner_required") expect.unreachable();
    if (both.verdict === "owner_required") {
      expect(both.reasons).toStrictEqual(["policy_always_ask", "auto_ship_unavailable"]);
    }
  });

  // Why: an untrusted change set must always escalate to the owner with tainted_change so content-reading models never clear taint.
  it("O3 adds tainted_change when the change set is untrusted", () => {
    const result = decisions.assessGate(cleanFacts({ labels: TAINTED_LABELS }));
    if (result.verdict !== "owner_required") expect.unreachable();
    if (result.verdict !== "owner_required") return;
    expect(result.reasons).toStrictEqual(["policy_always_ask", "tainted_change"]);
    if (!result.findings.some((f) => f.rule === "O3" && f.code === "tainted_change" && f.effect === "asks_owner"))
      expect.unreachable();
  });

  // Why: touching a protected path must report protected_path and prove high risk factually.
  it("O4 reports protected paths and marks risk as high from fact", () => {
    const paths = [".github/workflows/ci.yml", "packages/domain/policy/CHARTER.md"];
    const result = decisions.assessGate(cleanFacts({ changedPaths: paths, protectedPaths: paths }));
    if (result.verdict !== "owner_required") expect.unreachable();
    if (result.verdict !== "owner_required") return;
    expect(result.reasons).toStrictEqual(["policy_always_ask", "protected_path"]);
    const o4 = result.findings.find((f) => f.rule === "O4");
    if (!(o4 !== undefined)) expect.unreachable();
    expect(o4.subjects).toStrictEqual(paths);
    if (o4.subjectCount !== 2) expect.unreachable();
    expect(result.questions[1]).toStrictEqual({
      question: "risk",
      answer: "high",
      basis: "fact",
      findingIds: [o4.findingId],
    });
  });

  // Why: matching the one-way path list must report one_way_door and prove one_way reversibility factually.
  it("O5 reports one-way paths and marks reversibility as one_way from fact", () => {
    const paths = ["db/migrations/001_init.sql"];
    const result = decisions.assessGate(cleanFacts({ changedPaths: paths, oneWayPaths: paths }));
    if (result.verdict !== "owner_required") expect.unreachable();
    if (result.verdict !== "owner_required") return;
    expect(result.reasons).toStrictEqual(["policy_always_ask", "one_way_door"]);
    const o5 = result.findings.find((f) => f.rule === "O5");
    if (!(o5 !== undefined)) expect.unreachable();
    expect(o5.subjects).toStrictEqual(paths);
    expect(result.questions[0]).toStrictEqual({
      question: "reversibility",
      answer: "one_way",
      basis: "fact",
      findingIds: [o5.findingId],
    });
  });

  // Why: open and disputed owner steers must reach the owner at the ship gate, while satisfied and superseded steers do not.
  it("O6 reports open and disputed steers and ignores satisfied or superseded steers", () => {
    const resolved = decisions.assessGate(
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
    if (resolved.verdict !== "owner_required") expect.unreachable();
    if (resolved.verdict === "owner_required") expect(resolved.reasons).toStrictEqual(["policy_always_ask"]);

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
    if (unresolved.verdict !== "owner_required") expect.unreachable();
    if (unresolved.verdict !== "owner_required") return;
    expect(unresolved.reasons).toStrictEqual(["policy_always_ask", "steer_unresolved"]);
    const o6 = unresolved.findings.find((f) => f.rule === "O6");
    expect(o6?.subjects).toStrictEqual(["steer-2", "steer-3"]);
    expect(o6?.evidenceRefs).toStrictEqual(["ev-steers", "cit-2", "cit-3"]);
  });

  // Why: a published change is judged while its checks still run, and whoever merges waits for them.
  it("before_merge accepts deferred CI and expects the branch at the head", () => {
    const at = (branchHead: string) =>
      decisions.assessGate(
        cleanFacts({
          ci: { status: "deferred" },
          branch: { status: "observed", branchHead, expectation: { kind: "before_merge" }, headIncludesBase: true },
        }),
      );
    const published = at(HEAD_REV);
    expect([published.verdict, published.ci]).toStrictEqual(["owner_required", "deferred"]);
    if (published.findings.some((f) => f.rule === "O7")) expect.unreachable();
    const moved = at(OTHER_REV);
    if ((moved.verdict === "failed" && moved.reasonCode) !== "head_moved") expect.unreachable();
  });

  // Why: explicit missing or running evidence, observed branch without headIncludesBase, and deferred CI outside before_push must escalate via O7.
  it("O7 reports explicit missing/running evidence, absent headIncludesBase, and deferred CI outside before_push", () => {
    const beforePush = decisions.assessGate(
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
    if (beforePush.verdict !== "owner_required") expect.unreachable();
    if (beforePush.ci !== "deferred") expect.unreachable();
    if (beforePush.verdict === "owner_required") expect(beforePush.reasons).toStrictEqual(["policy_always_ask"]);

    const cases: readonly {
      readonly overrides: Partial<decisions.GateFacts>;
      readonly subjects: readonly string[];
      readonly ci?: string;
    }[] = [
      { overrides: { ci: { status: "deferred" } }, subjects: ["ci_result"], ci: "missing" },
      {
        overrides: { branch: { status: "observed", branchHead: HEAD_REV, expectation: { kind: "at_head" } } },
        subjects: ["branch_state"],
      },
      { overrides: { ci: { status: "running", evidenceRefs: ["ev-ci-run"] } }, subjects: ["ci_running"] },
      {
        overrides: {
          validation: { status: "missing" },
          scope: { status: "missing" },
          steers: { status: "missing" },
          branch: { status: "missing" },
          ci: { status: "missing" },
        },
        subjects: ["validation_report", "declared_scope", "steer_list", "branch_state", "ci_result"],
      },
    ];
    for (const { overrides, subjects, ci } of cases) {
      const result = decisions.assessGate(cleanFacts(overrides));
      if (result.verdict !== "owner_required") expect.unreachable();
      if (ci !== undefined) if (result.ci !== ci) expect.unreachable();
      if (result.verdict === "owner_required")
        expect(result.reasons).toStrictEqual(["policy_always_ask", "evidence_missing"]);
      expect<unknown>(result.findings.find((f) => f.rule === "O7")?.subjects).toStrictEqual(subjects);
    }
  });

  // Why: deploy gates, forbidden merge policies, red CI, and failed or stale validation must fail with their blocking reason codes.
  it("B1, B2, B3 and B4 fail with unsupported_gate_kind, merge_forbidden, ci_failed, and validation_failed", () => {
    const cases: readonly {
      readonly overrides: Partial<decisions.GateFacts>;
      readonly rule: string;
      readonly code: string;
    }[] = [
      { overrides: { gateKind: "deploy" }, rule: "B1", code: "unsupported_gate_kind" },
      { overrides: { mergePolicy: "forbidden" }, rule: "B2", code: "merge_forbidden" },
      { overrides: { ci: { status: "red", evidenceRefs: ["ev-ci-red"] } }, rule: "B3", code: "ci_failed" },
      {
        overrides: { validation: { status: "present", passed: false, headRevision: HEAD_REV } },
        rule: "B4",
        code: "validation_failed",
      },
      {
        overrides: { validation: { status: "present", passed: true, headRevision: OTHER_REV } },
        rule: "B4",
        code: "validation_failed",
      },
    ];
    for (const { overrides, rule, code } of cases) {
      const result = decisions.assessGate(cleanFacts(overrides));
      if (result.verdict !== "failed") expect.unreachable();
      if (result.verdict === "failed") if (result.reasonCode !== code) expect.unreachable();
      if (!result.findings.some((f) => f.rule === rule && f.effect === "blocks" && f.code === code))
        expect.unreachable();
      expect(result.findings.some((f) => f.rule === "O7")).toBe(false);
    }
  });

  // Why: a task branch that moved from its expected head or pre-push revision, or no longer includes the live base branch, must fail with head_moved.
  it("B7 checks at_head, before_push expectations, and base-branch inclusion", () => {
    const cases: readonly {
      readonly branch: decisions.GateBranchFacts;
      readonly ci?: decisions.GateCiFacts;
      readonly verdict: "failed" | "owner_required";
      readonly o7?: readonly string[];
    }[] = [
      {
        branch: { status: "observed", branchHead: OTHER_REV, expectation: { kind: "at_head" }, headIncludesBase: true },
        verdict: "failed",
      },
      {
        branch: { status: "observed", branchHead: OTHER_REV, expectation: { kind: "at_head" } },
        verdict: "failed",
        o7: ["branch_state"],
      },
      {
        branch: {
          status: "observed",
          branchHead: null,
          expectation: { kind: "before_push", expectedOldRevision: null },
          headIncludesBase: true,
        },
        ci: { status: "deferred" },
        verdict: "owner_required",
      },
      {
        branch: {
          status: "observed",
          branchHead: BASE_REV,
          expectation: { kind: "before_push", expectedOldRevision: null },
          headIncludesBase: true,
        },
        verdict: "failed",
      },
      {
        branch: {
          status: "observed",
          branchHead: BASE_REV,
          expectation: { kind: "before_push", expectedOldRevision: BASE_REV },
          headIncludesBase: true,
        },
        ci: { status: "deferred" },
        verdict: "owner_required",
      },
      {
        branch: {
          status: "observed",
          branchHead: OTHER_REV,
          expectation: { kind: "before_push", expectedOldRevision: BASE_REV },
          headIncludesBase: true,
        },
        verdict: "failed",
      },
      {
        branch: { status: "observed", branchHead: HEAD_REV, expectation: { kind: "at_head" }, headIncludesBase: false },
        verdict: "failed",
      },
      ...[HEAD_REV, OTHER_REV].map((branchHead) => ({
        branch: {
          status: "observed" as const,
          branchHead,
          expectation: { kind: "before_merge" as const },
          headIncludesBase: false,
          queueTestsAdvancedBase: true as const,
        },
        verdict: branchHead === HEAD_REV ? ("owner_required" as const) : ("failed" as const),
      })),
    ];
    for (const c of cases) {
      const result = decisions.assessGate(cleanFacts({ branch: c.branch, ...(c.ci ? { ci: c.ci } : {}) }));
      expect(result.verdict).toBe(c.verdict);
      if (result.verdict === "failed") if (result.reasonCode !== "head_moved") expect.unreachable();
      expect<unknown>(result.findings.find((f) => f.rule === "O7")?.subjects).toStrictEqual(c.o7);
    }
  });

  // Why: editing a contract test requires an amendment approved by the owner or an independent validator, never its own author.
  it("B5 blocks unamended or self-approved contract test edits and allows independently approved amendments", () => {
    const changedPaths = ["src/service.ts", "tests/contract.test.ts"];
    const scope = {
      status: "present" as const,
      outOfScopePaths: [],
      contractTests: ["tests/contract.test.ts"],
      evidenceRefs: ["ev-contract"],
    };

    const blockedCases: readonly (readonly decisions.GateContractAmendment[])[] = [
      [],
      [{ paths: ["tests/contract.test.ts"], authorActorId: "lead-1" }],
      [
        {
          paths: ["tests/contract.test.ts"],
          authorActorId: "lead-1",
          approverActorId: "lead-1",
          approverRole: "validator",
        },
      ],
      [
        {
          paths: ["tests/contract.test.ts"],
          authorActorId: "lead-1",
          approverActorId: "peer-1",
          approverRole: "other",
        },
      ],
    ];
    for (const amendments of blockedCases) {
      const blocked = decisions.assessGate(cleanFacts({ changedPaths, scope, amendments }));
      if (blocked.verdict !== "failed") expect.unreachable();
      if (blocked.verdict === "failed") if (blocked.reasonCode !== "contract_unamended") expect.unreachable();
      expect(blocked.findings.find((f) => f.rule === "B5")?.subjects).toStrictEqual(["tests/contract.test.ts"]);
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
      if (allowed.verdict !== "owner_required") expect.unreachable();
    }
  });

  // Why: out-of-scope files fail with B6 unless justified by exact path, non-empty reason, and current head; unreadable paths are always derived as protected and out of scope and subjects cap at 50.
  it("B6 and O8 enforce exact-path justifications, derive unreadable paths as protected and out of scope, and cap subjects at 50", () => {
    const withScope = (
      outOfScopePaths: readonly string[],
      justifications: readonly decisions.GatePathJustification[],
      unreadablePaths: readonly string[] = [],
    ) =>
      decisions.assessGate(
        cleanFacts({
          changedPaths: ["src/service.ts", ...outOfScopePaths, ...unreadablePaths],
          unreadablePaths,
          scope: { status: "present", outOfScopePaths, contractTests: [] },
          justifications,
        }),
      );

    for (const bad of [
      [],
      [{ path: "scripts/helper.ts", reason: "   ", headRevision: HEAD_REV }],
      [{ path: "scripts/helper.ts", reason: "shared type", headRevision: OTHER_REV }],
      [{ path: "scripts/*", reason: "glob claim", headRevision: HEAD_REV }],
      [{ path: "scripts/", reason: "folder claim", headRevision: HEAD_REV }],
      [{ path: "scripts", reason: "parent folder claim", headRevision: HEAD_REV }],
    ]) {
      const blocked = withScope(["scripts/helper.ts"], bad);
      if (blocked.verdict !== "failed") expect.unreachable();
      if (blocked.verdict === "failed") if (blocked.reasonCode !== "out_of_scope") expect.unreachable();
    }

    // Unreadable paths must be derived as both protected (O4) and out of scope (B6) even when caller lists are empty or scope is missing.
    const fullwidthSlash = "src/a\uff0fb.ts";
    for (const scope of [
      { status: "present" as const, outOfScopePaths: [], contractTests: [] },
      { status: "missing" as const },
    ]) {
      const unreadable = decisions.assessGate(
        cleanFacts({
          changedPaths: [fullwidthSlash],
          unreadablePaths: [fullwidthSlash],
          scope,
          justifications: [{ path: fullwidthSlash, reason: "exact string attempt", headRevision: HEAD_REV }],
        }),
      );
      if (unreadable.verdict !== "failed") expect.unreachable();
      if (unreadable.verdict === "failed") if (unreadable.reasonCode !== "out_of_scope") expect.unreachable();
      expect(unreadable.findings.find((f) => f.rule === "B6")?.subjects).toStrictEqual([fullwidthSlash]);
      const o4 = unreadable.findings.find((f) => f.rule === "O4");
      expect(o4?.subjects).toStrictEqual([fullwidthSlash]);
      expect<unknown>(unreadable.questions[1]).toStrictEqual({
        question: "risk",
        answer: "high",
        basis: "fact",
        findingIds: [o4?.findingId],
      });
      expect(unreadable.findings.some((f) => f.rule === "O8")).toBe(false);
    }

    const manyPaths = Array.from({ length: 55 }, (_, i) => `extra/file-${i + 1}.ts`);
    const justified = withScope(
      manyPaths,
      manyPaths.map((path) => ({
        path,
        reason: "moved shared helper",
        headRevision: HEAD_REV,
        evidenceRef: "ev-just",
      })),
    );
    if (justified.verdict !== "owner_required") expect.unreachable();
    if (justified.verdict !== "owner_required") return;
    expect(justified.reasons).toStrictEqual(["policy_always_ask", "out_of_scope_justified"]);
    const o8 = justified.findings.find((f) => f.rule === "O8");
    if (o8?.subjects.length !== 50) expect.unreachable();
    if (o8?.subjectCount !== 55) expect.unreachable();
    expect(justified.findings.some((f) => f.rule === "B6")).toBe(false);
  });

  // Why: every rule that fires must be recorded in findings, and the first blocking rule in table order (B1, B2, B7, B3, B4, B5, B6) sets reasonCode.
  it("assessGate records all firing rules and selects reasonCode by table priority order", () => {
    const result = decisions.assessGate(
      cleanFacts({
        labels: TAINTED_LABELS,
        branch: { status: "observed", branchHead: OTHER_REV, expectation: { kind: "at_head" }, headIncludesBase: true },
        ci: { status: "red" },
        validation: { status: "present", passed: false, headRevision: HEAD_REV },
        changedPaths: ["tests/contract.test.ts", "extra.ts"],
        scope: { status: "present", outOfScopePaths: ["extra.ts"], contractTests: ["tests/contract.test.ts"] },
      }),
    );
    if (result.verdict !== "failed") expect.unreachable();
    if (result.verdict !== "failed") return;
    if (result.reasonCode !== "head_moved") expect.unreachable();
    expect(result.findings.map((f) => f.rule)).toStrictEqual(["B7", "B3", "B4", "B5", "B6", "O1", "O3"]);
  });

  // Why: no bound combination may produce passed, owner_required always names at least one reason without blocking findings, and every output satisfies the ship contract schema and cross-field rules.
  it("focused cases: bound combinations never produce passed and every record satisfies contracts", () => {
    const atHead = (headIncludesBase?: boolean): decisions.GateBranchFacts => ({
      status: "observed",
      branchHead: HEAD_REV,
      expectation: { kind: "at_head" },
      ...(headIncludesBase !== undefined ? { headIncludesBase } : {}),
    });
    const branchCiCases: readonly { readonly branch: decisions.GateBranchFacts; readonly ci: decisions.GateCiFacts }[] =
      [
        { branch: atHead(true), ci: { status: "green", evidenceRefs: ["ev-ci"] } },
        { branch: atHead(true), ci: { status: "red", evidenceRefs: ["ev-ci"] } },
        { branch: atHead(true), ci: { status: "running", evidenceRefs: ["ev-ci"] } },
        { branch: atHead(true), ci: { status: "deferred" } },
        {
          branch: {
            status: "observed",
            branchHead: null,
            expectation: { kind: "before_push", expectedOldRevision: null },
            headIncludesBase: true,
          },
          ci: { status: "deferred" },
        },
        { branch: atHead(), ci: { status: "green", evidenceRefs: ["ev-ci"] } },
        { branch: atHead(false), ci: { status: "green", evidenceRefs: ["ev-ci"] } },
        { branch: { status: "missing" }, ci: { status: "missing" } },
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
    for (const gateKind of ["ship", "deploy"] as const) {
      for (const policy of ["always_ask", "two_way_auto"] as const) {
        for (const mergePolicy of ["ship_gate", "human_only", "forbidden"] as const) {
          for (const labels of [
            CLEAN_LABELS,
            TAINTED_LABELS,
            SENSITIVE_LABELS,
            TAINTED_SENSITIVE_LABELS,
          ] as readonly Labels[]) {
            for (const { branch, ci } of branchCiCases) {
              for (const extra of evidenceCases) {
                const facts = cleanFacts({ gateKind, policy, mergePolicy, labels, branch, ci, ...extra });
                const finding = decisions.assessGate(facts);
                checked += 1;
                expect(finding.verdict as string).not.toBe("passed");
                if (finding.verdict === "owner_required") {
                  if (!(finding.reasons.length >= 1)) expect.unreachable();
                  expect(finding.findings.some((f) => f.effect === "blocks")).toBe(false);
                } else {
                  if (!finding.findings.some((f) => f.effect === "blocks")) expect.unreachable();
                }
                const record = toAssessmentRecord(facts, finding);
                expect(validateGateAssessment(record)).toBe(true);
                expect(checkRules(record)).toStrictEqual([]);
              }
            }
          }
        }
      }
    }
    if (!(checked > 500)) expect.unreachable();
  });

  // Why: out-of-scope justifications must emit B6 for every remaining unjustified path and O8 for every justified path, never justify unreadable paths, and never improve a failed verdict.
  it("focused cases: justifications assert exact B6 and O8 partitions, block unreadable paths, and preserve verdict monotonicity", () => {
    const readablePaths = ["extra/a.ts", "extra/b.ts", "routes/[id]/page.ts"] as const;
    const baselines: readonly Partial<decisions.GateFacts>[] = [
      {},
      { policy: "two_way_auto" },
      { ci: { status: "red", evidenceRefs: ["ev-ci"] } },
    ];

    for (const overrides of baselines) {
      const baseResult = decisions.assessGate(cleanFacts(overrides));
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
          ...unjustifiedPaths.map((path) => ({ path, reason: "   ", headRevision: HEAD_REV })),
          ...unjustifiedPaths.map((path) => ({ path, reason: "wrong head", headRevision: OTHER_REV })),
        ];
        const result = decisions.assessGate(
          cleanFacts({
            ...overrides,
            changedPaths: ["src/service.ts", ...readablePaths],
            scope: { status: "present", outOfScopePaths: readablePaths, contractTests: [] },
            justifications,
          }),
        );
        const b6 = result.findings.find((f) => f.rule === "B6");
        const o8 = result.findings.find((f) => f.rule === "O8");
        if (unjustifiedPaths.length > 0) {
          if (result.verdict !== "failed") expect.unreachable();
          expect(b6?.subjects).toStrictEqual(unjustifiedPaths);
        } else {
          if (b6 !== undefined) expect.unreachable();
        }
        if (justifiedPaths.length > 0) {
          expect(o8?.subjects).toStrictEqual(justifiedPaths);
          if (result.verdict === "owner_required")
            if (!result.reasons.includes("out_of_scope_justified")) expect.unreachable();
        } else {
          if (o8 !== undefined) expect.unreachable();
        }
        if (baseResult.verdict === "failed") if (result.verdict !== "failed") expect.unreachable();
      }
    }

    for (const unreadable of ["src/a\uff0fb.ts", "/abs/x.ts", "src/../escape.ts"] as const) {
      const outOfScopePaths = ["extra/a.ts", unreadable];
      const result = decisions.assessGate(
        cleanFacts({
          changedPaths: ["src/service.ts", ...outOfScopePaths],
          unreadablePaths: [unreadable],
          scope: { status: "present", outOfScopePaths, contractTests: [] },
          justifications: outOfScopePaths.map((path) => ({
            path,
            reason: "exact justification",
            headRevision: HEAD_REV,
            evidenceRef: "ev-just",
          })),
        }),
      );
      if (result.verdict !== "failed") expect.unreachable();
      expect(result.findings.find((f) => f.rule === "B6")?.subjects).toStrictEqual([unreadable]);
      expect(result.findings.find((f) => f.rule === "O8")?.subjects).toStrictEqual(["extra/a.ts"]);
    }
  });
});
