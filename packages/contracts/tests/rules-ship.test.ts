// Black-box tests of the ship gate and pipeline approval resolution cross-field rules through
// checkRules in the "." entry.

import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  type AcceptedRevision,
  checkAcceptedRevisionLabels,
  checkGateVerdict,
  checkRules,
  type GateAssessmentInput,
  type GateVerdict,
  type StepScopeFacts,
  validateGateAssessment,
  validateStepScopeFacts,
} from "@acharapakha/factory-contracts";
import { digest, verifyApprovalScopeDigest } from "@acharapakha/factory-contracts/digest";
import { validateApprovalScope } from "../src/index.ts";
import { checked, itemId, projectId } from "./values.ts";

const DIGEST_A = "sha256:1111111111111111111111111111111111111111111111111111111111111111";
const DIGEST_B = "sha256:2222222222222222222222222222222222222222222222222222222222222222";
const DIGEST_C = "sha256:3333333333333333333333333333333333333333333333333333333333333333";
const DIGEST_D = "sha256:4444444444444444444444444444444444444444444444444444444444444444";

const CLEAN_LABELS = { untrusted: false, sensitive: false, uSources: [], sSources: [] };

const GATE_STEP = {
  operationKey: "op-1",
  stepId: "merge",
  action: "vcs.pull_request.merge",
  targetRef: {
    system: "vcs",
    object: "example-org/example-repo#42",
    revision: "0000000000000000000000000000000000000001",
  },
  audience: DIGEST_A,
  finalRepresentationDigest: DIGEST_B,
  artifactRevision: "0000000000000000000000000000000000000002",
  evidenceDigest: DIGEST_C,
  conditions: [
    { variant: "base_precondition", parameters: { base: "0000000000000000000000000000000000000001" } },
    { variant: "ci_green", parameters: { head: "0000000000000000000000000000000000000002" } },
  ],
  maximumInvocations: 1,
  stepScopeDigest: DIGEST_D,
};

const PASSING_QUESTIONS = [
  { question: "reversibility", answer: "two_way", basis: "judged", findingIds: [], ballotSetRef: "ballots-1" },
  { question: "risk", answer: "low", basis: "judged", findingIds: [], ballotSetRef: "ballots-1" },
  { question: "toggle", answer: "toggled", basis: "judged", findingIds: [], ballotSetRef: "ballots-1" },
];

const GATE_APPROVAL_SCOPE = {
  approvalId: "appr-1",
  kind: "gate",
  actorRef: { instanceId: "inst-1", actorId: "ship-service", kind: "service" },
  approverEligibilityRef: "elig-1",
  policyRevision: "pol-1",
  riskTier: "T3",
  evidenceRefs: ["ev-1"],
  evidenceDigest: DIGEST_C,
  steps: [GATE_STEP],
  scopeDigest: DIGEST_D,
};

const ACTION_APPROVAL_SCOPE = {
  ...GATE_APPROVAL_SCOPE,
  kind: "action",
  actionKind: "ordinary",
  expiresAt: "2026-12-23T00:00:00.000Z",
};

function baseAssessment(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    assessmentId: "assess-1",
    gateKind: "ship",
    scope: { projectId: "proj-1", itemId: "item-1", traversalId: "trav-1" },
    operationKey: "op-1",
    baseRevision: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    headRevision: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    policyVersion: "pol-1",
    inputDigest: DIGEST_A,
    questions: [
      { question: "reversibility", answer: "undetermined", basis: "not_judged", findingIds: [] },
      { question: "risk", answer: "high", basis: "fact", findingIds: ["f-2"] },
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
        evidenceRefs: ["ev-1"],
      },
      {
        findingId: "f-2",
        rule: "O4",
        effect: "asks_owner",
        code: "protected_path",
        subjects: [".github/workflows/ci.yml"],
        subjectCount: 1,
        evidenceRefs: ["ev-1"],
      },
    ],
    ci: "green",
    verdict: "owner_required",
    approvalId: "appr-1",
    scopeDigest: DIGEST_D,
    labels: CLEAN_LABELS,
    ...overrides,
  };
}

describe("rules ship", () => {
  // Why: a ship assessment must bind to one work item and traversal; without gate-scope, an unbound
  // ship input or assessment would pass schema checks and lose its item context.
  it("gate-scope requires itemId and traversalId for ship gates but not deploy gates", () => {
    const validShip = {
      gateKind: "ship",
      scope: { projectId: "proj-1", itemId: "item-1", traversalId: "trav-1" },
      operationKey: "op-1",
    };
    expect(checkRules(validShip)).toStrictEqual([]);

    const missingTraversal = {
      gateKind: "ship",
      scope: { projectId: "proj-1", itemId: "item-1" },
      operationKey: "op-1",
    };
    expect(checkRules(missingTraversal).map((v) => v.rule)).toStrictEqual(["gate-scope"]);

    const validDeploy = {
      gateKind: "deploy",
      scope: { projectId: "proj-1" },
      operationKey: "op-1",
    };
    expect(checkRules(validDeploy)).toStrictEqual([]);
  });

  // Why: a gate verdict that asks the owner must carry a non-expiring gate ApprovalScope; without
  // gate-approval-bound, a valid action scope with a TTL could be attached to a gate verdict.
  it("gate-approval-bound rejects an action approval scope on an owner_required verdict", () => {
    const validVerdict = {
      variant: "owner_required",
      assessmentRef: "assess-1",
      reasons: ["policy_always_ask"],
      approvalScope: GATE_APPROVAL_SCOPE,
    };
    expect(checkRules(validVerdict)).toStrictEqual([]);

    const wrongKind = {
      variant: "owner_required",
      assessmentRef: "assess-1",
      reasons: ["policy_always_ask"],
      approvalScope: ACTION_APPROVAL_SCOPE,
    };
    expect(checkRules(wrongKind).map((v) => v.rule)).toStrictEqual(["gate-approval-bound"]);
  });

  // Why: each gate question has its own answer domain and not_judged may only pair with undetermined;
  // without gate-question-answer, mismatched answers or unjudged safe claims would pass validation.
  it("gate-question-answer rejects mismatched question answers and non-undetermined not_judged", () => {
    expect(checkRules(baseAssessment())).toStrictEqual([]);

    const wrongDomain = baseAssessment({
      questions: [
        { question: "reversibility", answer: "high", basis: "fact", findingIds: [] },
        { question: "risk", answer: "undetermined", basis: "not_judged", findingIds: [] },
        { question: "toggle", answer: "undetermined", basis: "not_judged", findingIds: [] },
      ],
    });
    expect(checkRules(wrongDomain).map((v) => v.rule)).toStrictEqual(["gate-question-answer"]);

    const notJudgedSafe = baseAssessment({
      questions: [
        { question: "reversibility", answer: "two_way", basis: "not_judged", findingIds: [] },
        { question: "risk", answer: "undetermined", basis: "not_judged", findingIds: [] },
        { question: "toggle", answer: "undetermined", basis: "not_judged", findingIds: [] },
      ],
    });
    expect(checkRules(notJudgedSafe).map((v) => v.rule)).toStrictEqual(["gate-question-answer"]);
  });

  // Why: a gate assessment's verdict must satisfy the verdict table across findings, CI states,
  // revisions and labels; inputs_unbound must be an explicit blocking finding, never inferred from
  // absent revisions.
  it("gate-verdict-findings enforces every combination of verdict, findings, CI, revisions and labels", () => {
    const ownerFinding = {
      findingId: "f-o1",
      rule: "O1",
      effect: "asks_owner",
      code: "policy_always_ask",
      subjects: [],
      subjectCount: 0,
      evidenceRefs: ["ev-1"],
    };
    const blockingFinding = {
      findingId: "f-b3",
      rule: "B3",
      effect: "blocks",
      code: "ci_failed",
      subjects: [],
      subjectCount: 0,
      evidenceRefs: ["ev-1"],
    };
    const unboundFinding = {
      findingId: "f-u1",
      rule: "inputs_unbound",
      effect: "blocks",
      code: "inputs_unbound",
      subjects: ["change_set"],
      subjectCount: 1,
      evidenceRefs: [],
    };
    const fakeUnboundOwner = {
      findingId: "f-uo",
      rule: "O7",
      effect: "asks_owner",
      code: "inputs_unbound",
      subjects: ["change_set"],
      subjectCount: 1,
      evidenceRefs: [],
    };

    const findingCases = [
      { name: "none", findings: [], hasBlock: false, hasOwner: false, hasUnbound: false },
      { name: "owner", findings: [ownerFinding], hasBlock: false, hasOwner: true, hasUnbound: false },
      { name: "block", findings: [blockingFinding], hasBlock: true, hasOwner: false, hasUnbound: false },
      { name: "unbound", findings: [unboundFinding], hasBlock: true, hasOwner: false, hasUnbound: true },
      {
        name: "owner+block",
        findings: [ownerFinding, blockingFinding],
        hasBlock: true,
        hasOwner: true,
        hasUnbound: false,
      },
      { name: "fake-unbound-owner", findings: [fakeUnboundOwner], hasBlock: false, hasOwner: true, hasUnbound: false },
    ] as const;

    const ciCases = ["green", "deferred", "running", "missing", "red"] as const;

    const revCases = [
      {
        name: "both",
        baseRevision: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        headRevision: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
        both: true,
      },
      {
        name: "no-base",
        baseRevision: undefined,
        headRevision: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
        both: false,
      },
      {
        name: "no-head",
        baseRevision: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        headRevision: undefined,
        both: false,
      },
      { name: "neither", baseRevision: undefined, headRevision: undefined, both: false },
    ] as const;

    const labelCases = [
      { name: "clean", labels: CLEAN_LABELS, untrusted: false },
      {
        name: "sensitive",
        labels: { untrusted: false, sensitive: true, uSources: [], sSources: ["s-1"] },
        untrusted: false,
      },
      {
        name: "untrusted",
        labels: { untrusted: true, sensitive: false, uSources: ["u-1"], sSources: [] },
        untrusted: true,
      },
    ] as const;

    const verdicts = ["passed", "owner_required", "failed"] as const;

    let checked = 0;
    for (const verdict of verdicts) {
      for (const f of findingCases) {
        for (const ci of ciCases) {
          for (const rev of revCases) {
            for (const lbl of labelCases) {
              const assessment = baseAssessment({
                verdict,
                questions: verdict === "passed" ? PASSING_QUESTIONS : undefined,
                findings: f.findings,
                ci,
                baseRevision: rev.baseRevision,
                headRevision: rev.headRevision,
                labels: lbl.labels,
                approvalId: verdict === "owner_required" ? "appr-1" : undefined,
                scopeDigest: verdict === "owner_required" ? DIGEST_D : undefined,
              });
              let expectedValid: boolean;
              if (verdict === "passed") {
                expectedValid =
                  !f.hasBlock && !f.hasOwner && (ci === "green" || ci === "deferred") && rev.both && !lbl.untrusted;
              } else if (verdict === "owner_required") {
                expectedValid = !f.hasBlock && f.hasOwner && ci !== "red" && rev.both;
              } else {
                expectedValid = f.hasBlock && (rev.both || f.hasUnbound);
              }
              const violations = checkRules(assessment);
              const label = `${verdict} / findings=${f.name} / ci=${ci} / rev=${rev.name} / labels=${lbl.name}`;
              if (expectedValid) {
                expect(violations, `expected valid: ${label}`).toStrictEqual([]);
              } else {
                if (!(violations.length > 0)) expect.unreachable(`expected rejection: ${label}`);
                if (!violations.every((v) => v.rule === "gate-verdict-findings"))
                  expect.unreachable(
                    `expected only gate-verdict-findings for ${label}, got ${violations.map((v) => v.rule).join(", ")}`,
                  );
              }
              checked += 1;
            }
          }
        }
      }
    }
    expect(checked).toBe(3 * 6 * 5 * 4 * 3);

    // Passed gates must carry exactly one passing answer per question (two_way, low, toggled or
    // not_toggled with triviallyRevertible evidence); owner_required keeps undetermined/high/one_way
    // because the owner replaces the model's judgment.
    const passedBase = (questions: unknown[], extra: Record<string, unknown> = {}) =>
      baseAssessment({
        verdict: "passed",
        findings: [],
        ci: "green",
        questions,
        approvalId: undefined,
        scopeDigest: undefined,
        ...extra,
      });
    expect(checkRules(passedBase(PASSING_QUESTIONS))).toStrictEqual([]);
    const notToggledQuestions = [
      { question: "reversibility", answer: "two_way", basis: "judged", findingIds: [] },
      { question: "risk", answer: "low", basis: "judged", findingIds: [] },
      { question: "toggle", answer: "not_toggled", basis: "judged", findingIds: [] },
    ];
    // not_toggled passes only with triviallyRevertible: true (one squash commit, no one-way path).
    expect(checkRules(passedBase(notToggledQuestions, { triviallyRevertible: true }))).toStrictEqual([]);
    for (const [label, extra] of [
      ["not-toggled-without-evidence", {}],
      ["not-toggled-false", { triviallyRevertible: false }],
    ] as const) {
      const v = checkRules(passedBase(notToggledQuestions, extra));
      if (!(v.length > 0)) expect.unreachable(`expected ${label} to fail`);
      if (!v.every((x) => x.rule === "gate-verdict-findings"))
        expect.unreachable(`expected gate-verdict-findings for ${label}, got ${v.map((x) => x.rule).join(", ")}`);
    }
    // triviallyRevertible: true contradicts a one_way answer or one_way_door finding.
    if (
      !checkRules(
        baseAssessment({
          triviallyRevertible: true,
          questions: [
            { question: "reversibility", answer: "one_way", basis: "fact", findingIds: [] },
            { question: "risk", answer: "undetermined", basis: "not_judged", findingIds: [] },
            { question: "toggle", answer: "undetermined", basis: "not_judged", findingIds: [] },
          ],
        }),
      ).some((v) => v.rule === "gate-verdict-findings")
    )
      expect.unreachable();
    if (
      !checkRules(
        baseAssessment({
          triviallyRevertible: true,
          findings: [
            {
              findingId: "f-ow",
              rule: "O5",
              effect: "asks_owner",
              code: "one_way_door",
              subjects: ["migrations/001.sql"],
              subjectCount: 1,
              evidenceRefs: ["ev-1"],
            },
          ],
        }),
      ).some((v) => v.rule === "gate-verdict-findings")
    )
      expect.unreachable();
    // Unsupported gateKind (deploy) must end as failed with an unsupported_gate_kind blocking finding.
    expect(
      checkRules(
        baseAssessment({
          gateKind: "deploy",
          scope: { projectId: "proj-1" },
          verdict: "failed",
          findings: [
            {
              findingId: "f-b1",
              rule: "B1",
              effect: "blocks",
              code: "unsupported_gate_kind",
              subjects: ["deploy"],
              subjectCount: 1,
              evidenceRefs: [],
            },
          ],
          baseRevision: undefined,
          headRevision: undefined,
          approvalId: undefined,
          scopeDigest: undefined,
        }),
      ),
    ).toStrictEqual([]);
    for (const badDeploy of [
      baseAssessment({ gateKind: "deploy", scope: { projectId: "proj-1" }, verdict: "owner_required" }),
      passedBase(PASSING_QUESTIONS, { gateKind: "deploy", scope: { projectId: "proj-1" } }),
      baseAssessment({
        gateKind: "deploy",
        scope: { projectId: "proj-1" },
        verdict: "failed",
        findings: [blockingFinding],
        approvalId: undefined,
        scopeDigest: undefined,
      }),
    ]) {
      if (!checkRules(badDeploy).some((v) => v.rule === "gate-verdict-findings"))
        expect.unreachable(
          `deploy assessment with verdict ${String(badDeploy.verdict)} must fail gate-verdict-findings`,
        );
    }
    const badPassedQuestionSets: readonly (readonly [string, unknown[]])[] = [
      ["empty", []],
      [
        "high-risk",
        [
          { question: "reversibility", answer: "two_way", basis: "judged", findingIds: [] },
          { question: "risk", answer: "high", basis: "fact", findingIds: [] },
          { question: "toggle", answer: "toggled", basis: "judged", findingIds: [] },
        ],
      ],
      [
        "one-way",
        [
          { question: "reversibility", answer: "one_way", basis: "fact", findingIds: [] },
          { question: "risk", answer: "low", basis: "judged", findingIds: [] },
          { question: "toggle", answer: "toggled", basis: "judged", findingIds: [] },
        ],
      ],
      [
        "toggle-undetermined",
        [
          { question: "reversibility", answer: "two_way", basis: "judged", findingIds: [] },
          { question: "risk", answer: "low", basis: "judged", findingIds: [] },
          { question: "toggle", answer: "undetermined", basis: "not_judged", findingIds: [] },
        ],
      ],
      [
        "missing-toggle",
        [
          { question: "reversibility", answer: "two_way", basis: "judged", findingIds: [] },
          { question: "risk", answer: "low", basis: "judged", findingIds: [] },
        ],
      ],
      ["duplicate-risk", [...PASSING_QUESTIONS, { question: "risk", answer: "low", basis: "judged", findingIds: [] }]],
    ];
    for (const [name, questions] of badPassedQuestionSets) {
      const v = checkRules(passedBase(questions));
      if (!(v.length > 0)) expect.unreachable(`expected passed with ${name} questions to fail`);
      if (!v.every((x) => x.rule === "gate-verdict-findings"))
        expect.unreachable(`expected gate-verdict-findings for ${name}, got ${v.map((x) => x.rule).join(", ")}`);
    }
  });

  // Why: pipeline approval resolution carries voidCause if and only if state is voided, while
  // releases.ApprovalResolved and human-desk.ApprovalRef share the same fields and have no voidCause.
  it("approval-void-cause requires voidCause on voided pipeline resolutions only and forbids it on non-voided states", () => {
    const pipelineSchema = { schemaId: "urn:factory:pipeline:PipelineApprovalResolved:1" };
    const releaseSchema = { schemaId: "urn:factory:releases:ApprovalResolved:1" };
    const refSchema = { schemaId: "urn:factory:human-desk:ApprovalRef:1" };

    expect(
      checkRules(
        { approvalId: "appr-1", scopeDigest: DIGEST_D, state: "voided", voidCause: "revoked" },
        pipelineSchema,
      ),
    ).toStrictEqual([]);
    expect(
      checkRules({ approvalId: "appr-1", scopeDigest: DIGEST_D, state: "approved" }, pipelineSchema),
    ).toStrictEqual([]);

    // Voided release resolution and human-desk ApprovalRef carry no voidCause and must pass.
    expect(checkRules({ approvalId: "appr-1", scopeDigest: DIGEST_D, state: "voided" }, releaseSchema)).toStrictEqual(
      [],
    );
    expect(checkRules({ approvalId: "appr-1", scopeDigest: DIGEST_D, state: "voided" }, refSchema)).toStrictEqual([]);
    expect(checkRules({ approvalId: "appr-1", scopeDigest: DIGEST_D, state: "voided" })).toStrictEqual([]);

    expect(
      checkRules({ approvalId: "appr-1", scopeDigest: DIGEST_D, state: "voided" }, pipelineSchema).map((v) => v.rule),
    ).toStrictEqual(["approval-void-cause"]);
    expect(
      checkRules({ approvalId: "appr-1", scopeDigest: DIGEST_D, state: "approved", voidCause: "revoked" }).map(
        (v) => v.rule,
      ),
    ).toStrictEqual(["approval-void-cause"]);
  });

  // Why: an accepted revision never clears labels; its snapshotLabels must keep every label and
  // source of its parents and changeSetLabels, and unknown ancestry (empty or missing parent) must
  // count as both untrusted and sensitive.
  it("accepted-revision-labels enforces label join with parents and change set, and conservative unknown ancestry", () => {
    const makeRevision = (overrides: Partial<AcceptedRevision> = {}): AcceptedRevision => ({
      revisionRef: "rev-2",
      target: {
        system: "vcs",
        object: "example-org/example-repo:main",
        revision: "0000000000000000000000000000000000000002",
      },
      revisionDigest: DIGEST_A,
      integrityDecisionRef: "appr-1",
      approver: { instanceId: "inst-1", actorId: "owner-1", kind: "human" },
      policyRevision: "pol-3",
      evidenceRefs: ["ev-1", "ev-merge-1", "assess-1"],
      changeSetLabels: CLEAN_LABELS,
      parents: ["rev-1"],
      snapshotLabels: CLEAN_LABELS,
      ...overrides,
    });

    const untrustedChange = { untrusted: true, sensitive: false, uSources: ["u-1"], sSources: [] };
    const sensitiveParentLabels = { untrusted: false, sensitive: true, uSources: [], sSources: ["s-1"] };
    const joinedLabels = { untrusted: true, sensitive: true, uSources: ["u-1"], sSources: ["s-1"] };
    const unknownBaselineLabels = {
      untrusted: true,
      sensitive: true,
      uSources: ["ev-merge-1"],
      sSources: ["ev-merge-1"],
    };

    // Single-value: dropping changeSetLabels flag or source is rejected.
    expect(
      checkRules(makeRevision({ changeSetLabels: untrustedChange, snapshotLabels: CLEAN_LABELS })).map((v) => v.rule),
    ).toStrictEqual(["accepted-revision-labels"]);
    expect(
      checkRules(
        makeRevision({
          changeSetLabels: { untrusted: true, sensitive: false, uSources: ["u-1", "u-2"], sSources: [] },
          snapshotLabels: { untrusted: true, sensitive: false, uSources: ["u-1"], sSources: [] },
        }),
      ).map((v) => v.rule),
    ).toStrictEqual(["accepted-revision-labels"]);

    // Single-value: parentless (unknown ancestry) must carry both untrusted and sensitive.
    expect(checkRules(makeRevision({ parents: [], snapshotLabels: CLEAN_LABELS })).map((v) => v.rule)).toStrictEqual([
      "accepted-revision-labels",
    ]);
    expect(checkRules(makeRevision({ parents: [], snapshotLabels: untrustedChange })).map((v) => v.rule)).toStrictEqual(
      ["accepted-revision-labels"],
    );
    expect(
      checkRules(makeRevision({ parents: [], snapshotLabels: sensitiveParentLabels })).map((v) => v.rule),
    ).toStrictEqual(["accepted-revision-labels"]);
    expect(checkRules(makeRevision({ parents: [], snapshotLabels: unknownBaselineLabels }))).toStrictEqual([]);

    // Multi-value: checkAcceptedRevisionLabels checks parent snapshotLabels join and missing parents.
    const parent = makeRevision({
      revisionRef: "rev-1",
      parents: [],
      snapshotLabels: sensitiveParentLabels,
    });
    const goodChild = makeRevision({
      changeSetLabels: untrustedChange,
      parents: ["rev-1"],
      snapshotLabels: joinedLabels,
    });
    expect(checkAcceptedRevisionLabels(goodChild, [parent])).toStrictEqual([]);

    // Child drops parent's sensitive label.
    const droppedParent = makeRevision({
      changeSetLabels: untrustedChange,
      parents: ["rev-1"],
      snapshotLabels: untrustedChange,
    });
    expect(checkAcceptedRevisionLabels(droppedParent, [parent]).map((v) => v.rule)).toStrictEqual([
      "accepted-revision-labels",
    ]);

    // Missing parent record counts as unknown ancestry -> must be untrusted and sensitive.
    const missingParentClean = makeRevision({
      parents: ["rev-missing"],
      snapshotLabels: CLEAN_LABELS,
    });
    expect(checkAcceptedRevisionLabels(missingParentClean, []).map((v) => v.rule)).toStrictEqual([
      "accepted-revision-labels",
    ]);
    const missingParentConservative = makeRevision({
      parents: ["rev-missing"],
      snapshotLabels: unknownBaselineLabels,
    });
    expect(checkAcceptedRevisionLabels(missingParentConservative, [])).toStrictEqual([]);

    // Conflicting parent records for the same revisionRef are refused in every order.
    const taintedParent = makeRevision({
      revisionRef: "rev-1",
      parents: [],
      snapshotLabels: unknownBaselineLabels,
    });
    const cleanParent = makeRevision({
      revisionRef: "rev-1",
      parents: ["rev-0"],
      snapshotLabels: CLEAN_LABELS,
    });
    const cleanChild = makeRevision({ parents: ["rev-1"], snapshotLabels: CLEAN_LABELS });
    for (const order of [
      [taintedParent, cleanParent],
      [cleanParent, taintedParent],
    ] as const) {
      const violations = checkAcceptedRevisionLabels(cleanChild, order);
      if (!violations.some((v) => v.rule === "accepted-revision-labels"))
        expect.unreachable("conflicting parent records must be refused regardless of order");
    }

    // A parent on a different target system or object (e.g. another branch) is refused.
    const otherBranchParent = makeRevision({
      revisionRef: "rev-1",
      target: {
        system: "vcs",
        object: "example-org/example-repo:other-branch",
        revision: "0000000000000000000000000000000000000001",
      },
      parents: ["rev-0"],
      snapshotLabels: CLEAN_LABELS,
    });
    const otherSystemParent = makeRevision({
      revisionRef: "rev-1",
      target: {
        system: "oci",
        object: "example-org/example-repo:main",
        revision: "0000000000000000000000000000000000000001",
      },
      parents: ["rev-0"],
      snapshotLabels: CLEAN_LABELS,
    });
    expect(checkAcceptedRevisionLabels(cleanChild, [otherBranchParent]).map((v) => v.rule)).toStrictEqual([
      "accepted-revision-labels",
    ]);
    expect(checkAcceptedRevisionLabels(cleanChild, [otherSystemParent]).map((v) => v.rule)).toStrictEqual([
      "accepted-revision-labels",
    ]);
  });

  // Why: a green CI check observation in StepScopeFacts must carry an evidenceRef so the gate never
  // trusts an unbacked green status; non-green statuses may omit evidenceRef.
  it("step-checks-evidence requires evidenceRef when checks.status is green", () => {
    const baseFacts: StepScopeFacts = {
      operationKey: "op-1",
      stepId: "merge",
      action: "vcs.pull_request.merge",
      targetRef: {
        system: "vcs",
        object: "example-org/example-repo#42",
        revision: "0000000000000000000000000000000000000001",
      },
      audience: DIGEST_A,
      finalRepresentationDigest: DIGEST_B,
      artifactRevision: "0000000000000000000000000000000000000002",
      conditions: [
        { variant: "base_precondition", parameters: { base: "0000000000000000000000000000000000000001" } },
        { variant: "ci_green", parameters: { head: "0000000000000000000000000000000000000002" } },
      ],
      checks: { status: "green", evidenceRef: "ev-ci-1" },
      observedAt: "2026-12-22T12:00:00.000Z",
    };
    expect(checkRules(baseFacts)).toStrictEqual([]);
    expect(checkRules({ ...baseFacts, checks: { status: "green" } }).map((v) => v.rule)).toStrictEqual([
      "step-checks-evidence",
    ]);
    for (const status of ["red", "running", "missing"] as const) {
      expect(checkRules({ ...baseFacts, checks: { status } }), status).toStrictEqual([]);
    }

    // StepScopeFacts accepts optional boolean headIncludesBase (false = stale, absent = unknown).
    expect(validateStepScopeFacts(baseFacts)).toBe(true);
    expect(validateStepScopeFacts({ ...baseFacts, headIncludesBase: false })).toBe(true);
    expect(validateStepScopeFacts({ ...baseFacts, headIncludesBase: true })).toBe(true);
    expect(validateStepScopeFacts({ ...baseFacts, headIncludesBase: "false" })).toBe(false);
  });

  // Why: a merge step without artifactRevision, base_precondition or ci_green — or with conditions
  // that disagree with the merge's own revisions — must be refused in both StepScopeFacts and ApprovalScope.
  it("merge-step-bound requires merge revisions and matching base_precondition and ci_green conditions", () => {
    const validFacts: StepScopeFacts = {
      operationKey: "op-1",
      stepId: "merge",
      action: "vcs.pull_request.merge",
      targetRef: {
        system: "vcs",
        object: "example-org/example-repo#42",
        revision: "0000000000000000000000000000000000000001",
      },
      audience: DIGEST_A,
      finalRepresentationDigest: DIGEST_B,
      artifactRevision: "0000000000000000000000000000000000000002",
      conditions: [
        { variant: "base_precondition", parameters: { base: "0000000000000000000000000000000000000001" } },
        { variant: "ci_green", parameters: { head: "0000000000000000000000000000000000000002" } },
      ],
      observedAt: "2026-12-22T12:00:00.000Z",
    };
    expect(checkRules(validFacts)).toStrictEqual([]);
    expect(checkRules(GATE_APPROVAL_SCOPE)).toStrictEqual([]);

    const badSteps: readonly (readonly [string, Record<string, unknown>])[] = [
      ["no-base-revision", { ...GATE_STEP, targetRef: { system: "vcs", object: "example-org/example-repo#42" } }],
      ["no-artifact-revision", { ...GATE_STEP, artifactRevision: undefined }],
      [
        "no-base-condition",
        {
          ...GATE_STEP,
          conditions: [{ variant: "ci_green", parameters: { head: GATE_STEP.artifactRevision } }],
        },
      ],
      [
        "no-ci-condition",
        {
          ...GATE_STEP,
          conditions: [{ variant: "base_precondition", parameters: { base: GATE_STEP.targetRef.revision } }],
        },
      ],
      [
        "mismatched-base-condition",
        {
          ...GATE_STEP,
          conditions: [
            { variant: "base_precondition", parameters: { base: "ffffffffffffffffffffffffffffffffffffffff" } },
            { variant: "ci_green", parameters: { head: GATE_STEP.artifactRevision } },
          ],
        },
      ],
      [
        "mismatched-ci-condition",
        {
          ...GATE_STEP,
          conditions: [
            { variant: "base_precondition", parameters: { base: GATE_STEP.targetRef.revision } },
            { variant: "ci_green", parameters: { head: "ffffffffffffffffffffffffffffffffffffffff" } },
          ],
        },
      ],
    ];
    for (const [name, step] of badSteps) {
      const scopeViolations = checkRules({ ...GATE_APPROVAL_SCOPE, steps: [step] });
      if (!scopeViolations.some((v) => v.rule === "merge-step-bound"))
        expect.unreachable(`ApprovalScope merge step (${name}) must fail merge-step-bound`);
    }
    const factsNoBaseCond = {
      ...validFacts,
      conditions: [{ variant: "ci_green", parameters: { head: validFacts.artifactRevision } }],
    };
    expect(checkRules(factsNoBaseCond).map((v) => v.rule)).toStrictEqual(["merge-step-bound"]);

    // A merge step is recognised by its action, whatever connector names it, never by its stepId.
    const shortMergeMissingBinding = {
      ...GATE_STEP,
      stepId: "step-3",
      action: "merge",
      targetRef: { system: "vcs", object: "example-org/example-repo#42" },
      artifactRevision: undefined,
      conditions: [],
    };
    if (
      !checkRules({ ...GATE_APPROVAL_SCOPE, steps: [shortMergeMissingBinding] }).some(
        (v) => v.rule === "merge-step-bound",
      )
    )
      expect.unreachable("action: merge with arbitrary stepId must fail merge-step-bound when missing bindings");
    if (
      !checkRules({
        ...validFacts,
        stepId: "step-3",
        action: "merge",
        conditions: [],
      }).some((v) => v.rule === "merge-step-bound")
    )
      expect.unreachable("StepScopeFacts with action: merge and arbitrary stepId must fail merge-step-bound");
    // A non-merge action whose stepId happens to be "merge" is NOT treated as a merge step.
    const pushNamedMerge = {
      ...GATE_STEP,
      stepId: "merge",
      action: "git_push",
      targetRef: { system: "vcs", object: "example-org/example-repo:refs/heads/task-1" },
      conditions: [],
    };
    expect(checkRules({ ...GATE_APPROVAL_SCOPE, steps: [pushNamedMerge] })).toStrictEqual([]);
    // An unknown connector's merge must not slip past the binding check.
    const customMergeAction = {
      ...GATE_STEP,
      stepId: "step-3",
      action: "custom.merge",
      targetRef: { system: "vcs", object: "example-org/example-repo#42" },
      conditions: [],
    };
    if (!checkRules({ ...GATE_APPROVAL_SCOPE, steps: [customMergeAction] }).some((v) => v.rule === "merge-step-bound"))
      expect.unreachable();

    // Every ship step in a gate ApprovalScope must carry a present, common artifactRevision.
    const pushWithSameHead = {
      ...GATE_STEP,
      stepId: "step-1",
      action: "git_push",
      targetRef: { system: "vcs", object: "example-org/example-repo:refs/heads/task-1" },
      conditions: [],
    };
    expect(checkRules({ ...GATE_APPROVAL_SCOPE, steps: [pushWithSameHead, GATE_STEP] })).toStrictEqual([]);

    const pushWithoutHead = { ...pushWithSameHead, artifactRevision: undefined };
    if (
      !checkRules({ ...GATE_APPROVAL_SCOPE, steps: [pushWithoutHead, GATE_STEP] }).some(
        (v) => v.rule === "merge-step-bound",
      )
    )
      expect.unreachable("gate ApprovalScope with a revisionless push step must fail merge-step-bound");

    const pushDifferentHead = {
      ...pushWithSameHead,
      artifactRevision: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    };
    if (
      !checkRules({ ...GATE_APPROVAL_SCOPE, steps: [pushDifferentHead, GATE_STEP] }).some(
        (v) => v.rule === "merge-step-bound",
      )
    )
      expect.unreachable("gate ApprovalScope whose steps name different artifactRevisions must fail merge-step-bound");
  });

  // Why: a gate verdict may only grant operations requested by its own input, including after a proved join.
  it("checkGateVerdict rejects cross-operation grants even for a previous approval", () => {
    const input: GateAssessmentInput = {
      gateKind: "ship",
      scope: {
        projectId,
        itemId,
        traversalId: "trav-1",
      },
      operationKey: "op-1",
      previousApprovalId: "appr-prev",
    };
    const validVerdict: GateVerdict = {
      variant: "owner_required",
      assessmentRef: "assess-1",
      reasons: ["policy_always_ask"],
      approvalScope: checked(validateApprovalScope, GATE_APPROVAL_SCOPE),
    };
    expect(checkGateVerdict(input, validVerdict)).toStrictEqual([]);

    const [firstStep] = validVerdict.approvalScope.steps;
    if (!(firstStep !== undefined)) expect.unreachable();
    const wrongOp: GateVerdict = {
      ...validVerdict,
      approvalScope: {
        ...validVerdict.approvalScope,
        steps: [{ ...firstStep, operationKey: "op-other" }],
      },
    };
    expect(checkGateVerdict(input, wrongOp).map((v) => v.rule)).toStrictEqual(["gate-approval-bound"]);

    const reusedPrev: GateVerdict = {
      ...validVerdict,
      approvalScope: { ...validVerdict.approvalScope, approvalId: "appr-prev" },
    };
    expect(checkGateVerdict(input, reusedPrev)).toStrictEqual([]);
    expect(
      checkGateVerdict(input, { ...wrongOp, approvalScope: { ...wrongOp.approvalScope, approvalId: "appr-prev" } })
        .length,
    ).toBe(1);

    // Unsupported gateKind (deploy) must fail with unsupported_gate_kind and never accept an approval.
    const deployInput: GateAssessmentInput = {
      gateKind: "deploy",
      scope: { projectId },
      operationKey: "op-1",
    };
    expect(
      checkGateVerdict(deployInput, {
        variant: "failed",
        assessmentRef: "assess-1",
        reasonCode: "unsupported_gate_kind",
      }),
    ).toStrictEqual([]);
    for (const badVerdict of [
      validVerdict,
      { variant: "passed", assessmentRef: "assess-1" } as GateVerdict,
      { variant: "failed", assessmentRef: "assess-1", reasonCode: "ci_failed" } as GateVerdict,
    ]) {
      expect(
        checkGateVerdict(deployInput, badVerdict).map((v) => v.rule),
        `deploy gate must reject verdict ${badVerdict.variant}`,
      ).toStrictEqual(["gate-approval-bound"]);
    }
  });

  // Why: valid merge fixtures and accepted-revision fixtures must carry real bindings (artifact
  // revision, base precondition and ci_green) and real computed digests, never hand-typed stand-ins.
  it("valid merge and accepted-revision fixtures carry real bindings and verified digests", () => {
    const fixturesRoot = resolve(import.meta.dirname, "..", "fixtures", "valid");

    const stepFacts = (
      JSON.parse(readFileSync(resolve(fixturesRoot, "effects", "StepScopeFacts", "merge.json"), "utf8")) as {
        value: StepScopeFacts;
      }
    ).value;
    if (!(stepFacts.targetRef.revision !== undefined && stepFacts.targetRef.revision.length > 0)) expect.unreachable();
    if (!(stepFacts.artifactRevision.length > 0)) expect.unreachable();
    if (
      !stepFacts.conditions.some(
        (c) => c.variant === "base_precondition" && c.parameters?.base === stepFacts.targetRef.revision,
      )
    )
      expect.unreachable();
    if (
      !stepFacts.conditions.some((c) => c.variant === "ci_green" && c.parameters?.head === stepFacts.artifactRevision)
    )
      expect.unreachable();
    if (stepFacts.checks?.status !== "green") expect.unreachable();
    if (!(typeof stepFacts.checks?.evidenceRef === "string" && stepFacts.checks.evidenceRef.length > 0))
      expect.unreachable();

    const ownerVerdict = (
      JSON.parse(readFileSync(resolve(fixturesRoot, "ship", "GateVerdict", "owner.json"), "utf8")) as {
        value: GateVerdict;
      }
    ).value;
    if (ownerVerdict.variant !== "owner_required") expect.unreachable();
    const mergeStep = ownerVerdict.approvalScope.steps.find(
      (s) => s.action === "merge" || s.action === "vcs.pull_request.merge",
    );
    if (!(mergeStep !== undefined)) expect.unreachable();
    if (!(mergeStep.targetRef.revision !== undefined && mergeStep.targetRef.revision.length > 0)) expect.unreachable();
    if (!(mergeStep.artifactRevision !== undefined && mergeStep.artifactRevision.length > 0)) expect.unreachable();
    if (
      !mergeStep.conditions.some(
        (c) => c.variant === "base_precondition" && c.parameters?.base === mergeStep.targetRef.revision,
      )
    )
      expect.unreachable();
    if (
      !mergeStep.conditions.some((c) => c.variant === "ci_green" && c.parameters?.head === mergeStep.artifactRevision)
    )
      expect.unreachable();
    expect(verifyApprovalScopeDigest(ownerVerdict.approvalScope)).toBe(true);

    for (const name of ["basic.json", "unrecorded-baseline.json"]) {
      const rev = (
        JSON.parse(readFileSync(resolve(fixturesRoot, "security", "AcceptedRevision", name), "utf8")) as {
          value: AcceptedRevision;
        }
      ).value;
      expect(rev.revisionDigest, name).toBe(digest(rev.target));
    }
  });

  // Why: GateAssessment carries optional previousApprovalId to link replacement assessments after a
  // void or withdrawal, while keeping documented wire bounds (1-64 char rule, snake_case code,
  // non-empty revisions and unique ID sets).
  it("GateAssessment accepts previousApprovalId and enforces its documented wire bounds", () => {
    const withPrevious = baseAssessment({ previousApprovalId: "appr-prev-1" });
    expect(validateGateAssessment(withPrevious)).toBe(true);

    const longRule = baseAssessment({
      findings: [
        {
          findingId: "f-1",
          rule: "r".repeat(65),
          effect: "asks_owner",
          code: "policy_always_ask",
          subjects: [],
          subjectCount: 0,
          evidenceRefs: ["ev-1"],
        },
      ],
    });
    expect(validateGateAssessment(longRule)).toBe(false);
  });
});
