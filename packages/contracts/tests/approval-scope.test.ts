// Black-box tests of the approvalScopeDigest rule through the "./digest" entry, against the shared
// vectors in fixtures/digest/approval-scope.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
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

// Why: the vectors pin the cross-language contract for approvalScopeDigest; each accepted vector
// must hash to its listed digest and each rejected vector must throw InvalidApprovalScope.
test("all approval-scope vectors give their expected digest or are rejected", () => {
  const vectors = loadVectors();
  assert.deepEqual(
    [...vectors.keys()],
    [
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
    ],
  );
  for (const v of vectors.values()) {
    if ("rejected" in v.expect) {
      assert.throws(() => approvalScopeDigest(v.input), InvalidApprovalScope, v.vector);
    } else {
      assert.equal(approvalScopeDigest(v.input), v.expect.digest, v.vector);
    }
  }
});

// Why: the vectors prove the digest binds step order, policyRevision and evidenceDigest, ignores
// key order and envelope metadata not in the digest profile, and differs between gate and action.
test("the approval-scope vectors relate as the digest profile requires", () => {
  const vectors = loadVectors();
  const d1 = expected(vectors, "v01-gate-base");
  assert.equal(expected(vectors, "v03-key-order"), d1);
  assert.equal(expected(vectors, "v07-metadata-excluded"), d1);
  assert.equal(expected(vectors, "v12-action-tier-excluded"), expected(vectors, "v02-action-release"));
  for (const differs of ["v02-action-release", "v04-step-order", "v05-changed-policy", "v06-changed-evidence"]) {
    assert.notEqual(expected(vectors, differs), d1, differs);
  }
});

// Why: human-desk and broker trust a stored scopeDigest only after recomputing it and verifying
// each step's stepScopeDigest; a stale aggregate or tampered step must fail verification.
test("verifyApprovalScopeDigest accepts a matching stored scope and refuses stale or tampered ones", () => {
  const vectors = loadVectors();
  const base = scopeInput(vectors, "v01-gate-base");
  const stored: ApprovalScope = { ...base, scopeDigest: expected(vectors, "v01-gate-base") };
  assert.equal(verifyApprovalScopeDigest(stored), true);
  assert.equal(verifyApprovalScopeDigest({ ...stored, policyRevision: "pol-999" }), false);

  const [firstStep, ...restSteps] = stored.steps;
  assert.ok(firstStep !== undefined);
  const tamperedStep = { ...firstStep, conditions: [{ variant: "extra" }] };
  assert.equal(verifyApprovalScopeDigest({ ...stored, steps: [tamperedStep, ...restSteps] }), false);

  // @ts-expect-error: not a Digest; the runtime check matters for untyped callers.
  assert.throws(() => verifyApprovalScopeDigest({ ...stored, scopeDigest: "md5:00" }), InvalidApprovalScope);
});

// Why: an input with undefined fields, unknown properties, or hidden toJSON hooks must fail with
// InvalidApprovalScope rather than hashing divergent data.
test("undefined fields, unknown properties and hidden hooks are refused with InvalidApprovalScope", () => {
  const vectors = loadVectors();
  const base = scopeInput(vectors, "v01-gate-base");
  const withUndefined = { ...base, expiresAt: undefined };
  // @ts-expect-error: undefined is not an absent field.
  assert.throws(() => approvalScopeDigest(withUndefined), InvalidApprovalScope);

  const withExtra = { ...base, extra: "x" };
  assert.throws(() => approvalScopeDigest(withExtra), /must NOT have additional properties: extra/);

  const changedActor = { instanceId: "inst-1", actorId: "other-actor", kind: "service" as const };
  Object.defineProperty(changedActor, "toJSON", { value: () => base.actorRef, enumerable: false });
  const stored: ApprovalScope = {
    ...base,
    actorRef: changedActor,
    scopeDigest: expected(vectors, "v01-gate-base"),
  };
  assert.throws(() => verifyApprovalScopeDigest(stored), InvalidApprovalScope);
});

// Why: a stored ApprovalScope edited after approval keeps a well-formed scopeDigest, so only
// recomputation catches it; the fixture must pass schema and cross-field checks alone.
test("nx-approval-scope-digest-mismatch fails verifyApprovalScopeDigest alone", () => {
  const file = resolve(DIR, "..", "..", "negative", "approval-scope", "nx-approval-scope-digest-mismatch.json");
  const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
  const value = typeof parsed === "object" && parsed !== null && "value" in parsed ? parsed.value : undefined;
  assert.ok(validateApprovalScope(value));
  assert.deepEqual(checkRules(value), []);
  assert.equal(verifyApprovalScopeDigest(value), false);
  const { scopeDigest: _stale, ...scopeOnly } = value;
  assert.equal(verifyApprovalScopeDigest({ ...value, scopeDigest: approvalScopeDigest(scopeOnly) }), true);
});

// Why: scopeDigest deliberately excludes approvalId, approverEligibilityRef, riskTier and
// evidenceRefs; consumers must also call verifyApprovalScopeMetadata so a presented approval
// cannot downgrade tier, swap eligibility, split invocation accounting or substitute evidence refs.
test("verifyApprovalScopeMetadata compares every field excluded from scopeDigest against the stored approval", () => {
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

  assert.equal(verifyApprovalScopeMetadata(gateStored, gateStored), true);
  // evidenceRefs is a set, so order differences match.
  assert.equal(verifyApprovalScopeMetadata({ ...gateStored, evidenceRefs: ["ev-2", "ev-1"] }, gateStored), true);
  // Changing any excluded field must fail even though scopeDigest still verifies.
  assert.equal(verifyApprovalScopeMetadata({ ...gateStored, approvalId: "appr-other" }, gateStored), false);
  assert.equal(verifyApprovalScopeMetadata({ ...gateStored, approverEligibilityRef: "elig-other" }, gateStored), false);
  assert.equal(verifyApprovalScopeMetadata({ ...gateStored, evidenceRefs: ["ev-1"] }, gateStored), false);
  assert.equal(verifyApprovalScopeMetadata({ ...gateStored, evidenceRefs: ["ev-1", "ev-3"] }, gateStored), false);
  assert.equal(verifyApprovalScopeMetadata({ ...actionStored, riskTier: "T2" }, actionStored), false);

  // Malformed or rule-violating scopes (such as a gate downgraded to T2) throw InvalidApprovalScope.
  assert.throws(() => verifyApprovalScopeMetadata({ ...gateStored, riskTier: "T2" }, gateStored), InvalidApprovalScope);
  assert.throws(() => verifyApprovalScopeMetadata(gateStored, { ...gateStored, riskTier: "T2" }), InvalidApprovalScope);
});

// Why: a gate approval must bind every ship step to one common head revision and recognize merge
// steps by their action ("merge" or "vcs.pull_request.merge"), never by stepId spelling.
test("approvalScopeDigest rejects short action: merge missing bindings and mismatched or missing ship heads", () => {
  const vectors = loadVectors();
  const base = scopeInput(vectors, "v01-gate-base");
  const [pushStep, mergeStep] = base.steps;
  assert.ok(pushStep !== undefined && mergeStep !== undefined);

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
  assert.throws(() => approvalScopeDigest({ ...base, steps: [unboundShortMerge] }), InvalidApprovalScope);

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
  assert.throws(() => approvalScopeDigest({ ...base, steps: [pushOtherHead, mergeStep] }), InvalidApprovalScope);

  // Revisionless push step on a gate scope must be rejected even with a valid stepScopeDigest.
  const { artifactRevision: _rev, ...pushNoHeadBody } = pushBody;
  const pushNoHead = {
    ...pushNoHeadBody,
    stepScopeDigest: stepScopeDigest(pushNoHeadBody),
  };
  assert.throws(() => approvalScopeDigest({ ...base, steps: [pushNoHead, mergeStep] }), InvalidApprovalScope);
});
