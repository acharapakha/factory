import { expect } from "bun:test";
import type { GateAssessment, Labels } from "@acharapakha/factory-contracts";
import { validateItemId, validateProjectId } from "@acharapakha/factory-contracts";
import type { GateFacts, GateFinding } from "../src/index.ts";

function projectId(id: string) {
  if (!validateProjectId(id)) expect.unreachable();
  return id;
}

function itemId(id: string) {
  if (!validateItemId(id)) expect.unreachable();
  return id;
}

export const BASE_REV = "1111111111111111111111111111111111111111";
export const HEAD_REV = "2222222222222222222222222222222222222222";
export const OTHER_REV = "3333333333333333333333333333333333333333";
export const DIGEST_A = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
export const DIGEST_B = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

export const CLEAN_LABELS: Labels = {
  untrusted: false,
  sensitive: false,
  uSources: [],
  sSources: [],
};

export const TAINTED_LABELS: Labels = {
  untrusted: true,
  sensitive: false,
  uSources: ["prov-1"],
  sSources: [],
};

export const SENSITIVE_LABELS: Labels = {
  untrusted: false,
  sensitive: true,
  uSources: [],
  sSources: ["prov-s"],
};

export const TAINTED_SENSITIVE_LABELS: Labels = {
  untrusted: true,
  sensitive: true,
  uSources: ["prov-u"],
  sSources: ["prov-s"],
};

/** Baseline bound ship facts where every deterministic check passes and policy asks the owner. */
export function cleanFacts(overrides: Partial<GateFacts> = {}): GateFacts {
  return {
    gateKind: "ship",
    headRevision: HEAD_REV,
    policy: "always_ask",
    mergePolicy: "ship_gate",
    labels: CLEAN_LABELS,
    changedPaths: ["src/service.ts"],
    protectedPaths: [],
    oneWayPaths: [],
    unreadablePaths: [],
    branch: {
      status: "observed",
      branchHead: HEAD_REV,
      expectation: { kind: "at_head" },
      headIncludesBase: true,
      evidenceRefs: ["ev-branch"],
    },
    ci: { status: "green", evidenceRefs: ["ev-ci"] },
    validation: {
      status: "present",
      passed: true,
      headRevision: HEAD_REV,
      evidenceRefs: ["ev-val"],
    },
    scope: {
      status: "present",
      outOfScopePaths: [],
      contractTests: [],
      evidenceRefs: ["ev-contract"],
    },
    steers: {
      status: "present",
      steers: [],
      evidenceRefs: ["ev-steers"],
    },
    amendments: [],
    justifications: [],
    evidenceRefs: ["ev-diff"],
    ...overrides,
  };
}

/** Builds a `GateFacts` fixture with arbitrary untyped overrides for trust-boundary tests. */
export function rawFacts(overrides: Record<string, unknown>): GateFacts {
  return { ...cleanFacts(), ...overrides } as GateFacts;
}

/** Wraps a `GateFinding` in a `GateAssessment` envelope to check against `contracts` validators and rules. */
export function toAssessmentRecord(facts: GateFacts, finding: GateFinding): GateAssessment {
  return {
    assessmentId: "assess-1",
    gateKind: facts.gateKind,
    scope: { projectId: projectId("proj-1"), itemId: itemId("item-1"), traversalId: "trav-1" },
    operationKey: "op-1",
    baseRevision: BASE_REV,
    ...(facts.headRevision.length > 0 ? { headRevision: facts.headRevision } : {}),
    policyVersion: "pol-1",
    inputDigest: DIGEST_A,
    questions: finding.questions,
    findings: finding.findings,
    ci: finding.ci,
    verdict: finding.verdict,
    ...(finding.verdict === "owner_required" ? { approvalId: "appr-1", scopeDigest: DIGEST_B } : {}),
    labels: facts.labels,
  };
}
