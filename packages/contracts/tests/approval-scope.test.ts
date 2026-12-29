// Black-box tests of the approvalScopeDigest rule through the "./digest" entry, against the shared
// vectors in fixtures/digest/approval-scope.

import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { checkRules, validateApprovalScope } from "@acharapakha/factory-contracts";
import {
  type ApprovalScope,
  approvalScopeDigest,
  type Digest,
  InvalidApprovalScope,
  stepScopeDigest,
  verifyApprovalScopeDigest,
  verifyApprovalScopeMetadata,
} from "@acharapakha/factory-contracts/digest";

const DIR = resolve(import.meta.dirname, "..", "fixtures", "digest", "approval-scope");

type ScopeInput = Omit<ApprovalScope, "scopeDigest">;

type Vector = {
  readonly vector: string;
  readonly description: string;
  readonly input: ScopeInput;
  readonly expect: { readonly canonical: string; readonly digest: Digest } | { readonly rejected: true };
};

function loadVectors(): ReadonlyMap<string, Vector> {
  const files = readdirSync(DIR)
    .sort()
    .map((name) => readFileSync(join(DIR, name), "utf8"));
  return new Map(
    files.map((text): [string, Vector] => {
      const v: Vector = JSON.parse(text);
      return [v.vector, v];
    }),
  );
}

function scopeInput(vectors: ReadonlyMap<string, Vector>, name: string): ScopeInput {
  const v = vectors.get(name);
  if (v === undefined) throw new Error(`no vector ${name}`);
  return v.input;
}

function expected(vectors: ReadonlyMap<string, Vector>, name: string): Digest {
  const e = vectors.get(name)?.expect;
  if (e === undefined || "rejected" in e) throw new Error(`${name} has no expected digest`);
  return e.digest;
}

describe("approval scope", () => {
  // Why: the vectors pin the cross-language contract for approvalScopeDigest; each accepted vector
  // must hash to its listed digest and each rejected vector must throw InvalidApprovalScope.
  it("all approval-scope vectors give their expected digest or are rejected", () => {
    const vectors = loadVectors();
    expect([...vectors.keys()]).toStrictEqual([
      "v01-gate-base",
      "v02-action-release",
      "v03-key-order",
      "v04-step-order",
      "v05-changed-policy",
      "v06-changed-evidence",
      "v07-metadata-excluded",
      "v08-includes-own-digest",
      "v09-gate-with-expiry",
      "v10-tampered-step-digest",
      "v11-gate-non-t3",
      "v12-action-tier-excluded",
      "v13-merge-missing-binding",
    ]);
    for (const v of vectors.values()) {
      if ("rejected" in v.expect) {
        expect(() => approvalScopeDigest(v.input), v.vector).toThrow(InvalidApprovalScope);
      } else {
        expect(approvalScopeDigest(v.input), v.vector).toBe(v.expect.digest);
      }
    }
  });

  // Why: the vectors prove the digest binds step order, policyRevision and evidenceDigest, ignores
  // key order and envelope metadata not in the digest profile, and differs between gate and action.
  it("the approval-scope vectors relate as the digest profile requires", () => {
    const vectors = loadVectors();
    const d1 = expected(vectors, "v01-gate-base");
    expect(expected(vectors, "v03-key-order")).toBe(d1);
    expect(expected(vectors, "v07-metadata-excluded")).toBe(d1);
    expect(expected(vectors, "v12-action-tier-excluded")).toBe(expected(vectors, "v02-action-release"));
    for (const differs of ["v02-action-release", "v04-step-order", "v05-changed-policy", "v06-changed-evidence"]) {
      expect(expected(vectors, differs), differs).not.toBe(d1);
    }
  });

  // Why: human-desk and broker trust a stored scopeDigest only after recomputing it and verifying
  // each step's stepScopeDigest; a stale aggregate or tampered step must fail verification.
  it("verifyApprovalScopeDigest accepts a matching stored scope and refuses stale or tampered ones", () => {
    const vectors = loadVectors();
    const base = scopeInput(vectors, "v01-gate-base");
    const stored: ApprovalScope = { ...base, scopeDigest: expected(vectors, "v01-gate-base") };
    expect(verifyApprovalScopeDigest(stored)).toBe(true);
    expect(verifyApprovalScopeDigest({ ...stored, policyRevision: "pol-999" })).toBe(false);

    const [firstStep, ...restSteps] = stored.steps;
    if (!(firstStep !== undefined)) expect.unreachable();
    const tamperedStep = { ...firstStep, conditions: [{ variant: "extra" }] };
    expect(verifyApprovalScopeDigest({ ...stored, steps: [tamperedStep, ...restSteps] })).toBe(false);

    // @ts-expect-error: not a Digest; the runtime check matters for untyped callers.
    expect(() => verifyApprovalScopeDigest({ ...stored, scopeDigest: "md5:00" })).toThrow(InvalidApprovalScope);
  });

  // Why: an input with undefined fields, unknown properties, or hidden toJSON hooks must fail with
  // InvalidApprovalScope rather than hashing divergent data.
  it("undefined fields, unknown properties and hidden hooks are refused with InvalidApprovalScope", () => {
    const vectors = loadVectors();
    const base = scopeInput(vectors, "v01-gate-base");
    const withUndefined = { ...base, expiresAt: undefined };
    // @ts-expect-error: undefined is not an absent field.
    expect(() => approvalScopeDigest(withUndefined)).toThrow(InvalidApprovalScope);

    const withExtra = { ...base, extra: "x" };
    expect(() => approvalScopeDigest(withExtra)).toThrow(/must NOT have additional properties: extra/);

    const changedActor = { instanceId: "inst-1", actorId: "other-actor", kind: "service" as const };
    Object.defineProperty(changedActor, "toJSON", { value: () => base.actorRef, enumerable: false });
    const stored: ApprovalScope = {
      ...base,
      actorRef: changedActor,
      scopeDigest: expected(vectors, "v01-gate-base"),
    };
    expect(() => verifyApprovalScopeDigest(stored)).toThrow(InvalidApprovalScope);
  });

  // Why: a stored ApprovalScope edited after approval keeps a well-formed scopeDigest, so only
  // recomputation catches it; the fixture must pass schema and cross-field checks alone.
  it("nx-approval-scope-digest-mismatch fails verifyApprovalScopeDigest alone", () => {
    const file = resolve(DIR, "..", "..", "negative", "approval-scope", "nx-approval-scope-digest-mismatch.json");
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    const value = typeof parsed === "object" && parsed !== null && "value" in parsed ? parsed.value : undefined;
    if (!validateApprovalScope(value)) expect.unreachable();
    expect(checkRules(value)).toStrictEqual([]);
    expect(verifyApprovalScopeDigest(value)).toBe(false);
    const { scopeDigest: _stale, ...scopeOnly } = value;
    expect(verifyApprovalScopeDigest({ ...value, scopeDigest: approvalScopeDigest(scopeOnly) })).toBe(true);
  });

  // Why: scopeDigest deliberately excludes approvalId, approverEligibilityRef, riskTier and
  // evidenceRefs; consumers must also call verifyApprovalScopeMetadata so a presented approval
  // cannot downgrade tier, swap eligibility, split invocation accounting or substitute evidence refs.
  it("verifyApprovalScopeMetadata compares every field excluded from scopeDigest against the stored approval", () => {
    const vectors = loadVectors();
    const gateStored: ApprovalScope = {
      ...scopeInput(vectors, "v01-gate-base"),
      evidenceRefs: ["ev-1", "ev-2"],
      scopeDigest: expected(vectors, "v01-gate-base"),
    };
    const actionStored: ApprovalScope = {
      ...scopeInput(vectors, "v02-action-release"),
      scopeDigest: expected(vectors, "v02-action-release"),
    };

    expect(verifyApprovalScopeMetadata(gateStored, gateStored)).toBe(true);
    // evidenceRefs is a set, so order differences match.
    expect(verifyApprovalScopeMetadata({ ...gateStored, evidenceRefs: ["ev-2", "ev-1"] }, gateStored)).toBe(true);
    // Changing any excluded field must fail even though scopeDigest still verifies.
    expect(verifyApprovalScopeMetadata({ ...gateStored, approvalId: "appr-other" }, gateStored)).toBe(false);
    expect(verifyApprovalScopeMetadata({ ...gateStored, approverEligibilityRef: "elig-other" }, gateStored)).toBe(
      false,
    );
    expect(verifyApprovalScopeMetadata({ ...gateStored, evidenceRefs: ["ev-1"] }, gateStored)).toBe(false);
    expect(verifyApprovalScopeMetadata({ ...gateStored, evidenceRefs: ["ev-1", "ev-3"] }, gateStored)).toBe(false);
    expect(verifyApprovalScopeMetadata({ ...actionStored, riskTier: "T2" }, actionStored)).toBe(false);

    // Malformed or rule-violating scopes (such as a gate downgraded to T2) throw InvalidApprovalScope.
    expect(() => verifyApprovalScopeMetadata({ ...gateStored, riskTier: "T2" }, gateStored)).toThrow(
      InvalidApprovalScope,
    );
    expect(() => verifyApprovalScopeMetadata(gateStored, { ...gateStored, riskTier: "T2" })).toThrow(
      InvalidApprovalScope,
    );
  });

  // Why: a gate approval must bind every ship step to one common head revision and recognize merge
  // steps by their action ("merge" or "vcs.pull_request.merge"), never by stepId spelling.
  it("approvalScopeDigest rejects short action: merge missing bindings and mismatched or missing ship heads", () => {
    const vectors = loadVectors();
    const base = scopeInput(vectors, "v01-gate-base");
    const [pushStep, mergeStep] = base.steps;
    if (!(pushStep !== undefined && mergeStep !== undefined)) expect.unreachable();

    // action: "merge" with stepId: "step-3" and missing bindings must be rejected even with a valid stepScopeDigest.
    const unboundShortMergeBody = {
      operationKey: mergeStep.operationKey,
      stepId: "step-3",
      action: "merge",
      targetRef: { system: "vcs", object: "example-org/example-repo#42" },
      audience: mergeStep.audience,
      finalRepresentationDigest: mergeStep.finalRepresentationDigest,
      evidenceDigest: mergeStep.evidenceDigest,
      conditions: [],
      maximumInvocations: 1 as const,
    };
    const unboundShortMerge = {
      ...unboundShortMergeBody,
      stepScopeDigest: stepScopeDigest(unboundShortMergeBody),
    };
    expect(() => approvalScopeDigest({ ...base, steps: [unboundShortMerge] })).toThrow(InvalidApprovalScope);

    // Different artifactRevisions across ship steps must be rejected even with valid stepScopeDigests.
    const { stepScopeDigest: _d1, ...pushBody } = pushStep;
    const pushOtherHeadBody = {
      ...pushBody,
      artifactRevision: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    };
    const pushOtherHead = {
      ...pushOtherHeadBody,
      stepScopeDigest: stepScopeDigest(pushOtherHeadBody),
    };
    expect(() => approvalScopeDigest({ ...base, steps: [pushOtherHead, mergeStep] })).toThrow(InvalidApprovalScope);

    // Revisionless push step on a gate scope must be rejected even with a valid stepScopeDigest.
    const { artifactRevision: _rev, ...pushNoHeadBody } = pushBody;
    const pushNoHead = {
      ...pushNoHeadBody,
      stepScopeDigest: stepScopeDigest(pushNoHeadBody),
    };
    expect(() => approvalScopeDigest({ ...base, steps: [pushNoHead, mergeStep] })).toThrow(InvalidApprovalScope);
  });
});
