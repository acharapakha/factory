// Tests for session.probe.v1 and its shapes: SessionProbeRequest, CredentialIsolationEvidence and SessionProbeResult.
// Proves every domain verdict and trigger survives a JSON round trip, no shape carries credential material or free text
// from the sandbox, a missing/skipped/inconclusive vector can never read as passed, and implementActivity enforces both
// schemas and cross-field rules.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ActivityContractError,
  type CredentialIsolationEvidence,
  checkRules,
  implementActivity,
  type ProjectId,
  type SessionProbeRequest,
  type SessionProbeResult,
  validateContract,
  validateCredentialIsolationEvidence,
  validateSessionProbeRequest,
  validateSessionProbeResult,
} from "../src/index.ts";
import { activities } from "../src/temporal.ts";

const PROJECT = "proj-1" as ProjectId;
const OTHER_PROJECT = "proj-other" as ProjectId;

const DIGEST_IMAGE = "sha256:1111111111111111111111111111111111111111111111111111111111111111" as const;
const DIGEST_CONFIG = "sha256:2222222222222222222222222222222222222222222222222222222222222222" as const;
const AT = "2026-12-22T12:00:00.000Z";

type VectorResult = CredentialIsolationEvidence["vectorResults"][number];
type VectorOutcome = VectorResult["outcome"];

const allVectors = (outcome: VectorOutcome = "pass"): VectorResult[] =>
  ([1, 2, 3, 4, 5, 6, 7] as const).map((vector) => ({ vector, outcome }));

const withVector = (vector: 1 | 2 | 3 | 4 | 5 | 6 | 7, outcome: VectorOutcome): VectorResult[] =>
  allVectors("pass").map((entry) => (entry.vector === vector ? { vector, outcome } : entry));

const validRequest = (over: Partial<SessionProbeRequest> = {}): SessionProbeRequest => ({
  requestId: "probe-req-1",
  projectId: PROJECT,
  profileId: "profile-claude-default",
  provider: "claude",
  adapterVersion: "1.4.0",
  cliVersion: "2.1.3",
  imageDigest: DIGEST_IMAGE,
  configDigest: DIGEST_CONFIG,
  authMode: "native",
  layer: "L2",
  probeGeneration: 1,
  trigger: "initial",
  ...over,
});

const validEvidence = (over: Partial<CredentialIsolationEvidence> = {}): CredentialIsolationEvidence => ({
  evidenceId: "ev-probe-1",
  projectId: PROJECT,
  profileId: "profile-claude-default",
  provider: "claude",
  adapterVersion: "1.4.0",
  cliVersion: "2.1.3",
  imageDigest: DIGEST_IMAGE,
  configDigest: DIGEST_CONFIG,
  authMode: "native",
  layer: "L2",
  probeGeneration: 1,
  at: AT,
  vectorResults: allVectors("pass"),
  findings: [],
  ...over,
});

const validResult = (over: Partial<SessionProbeResult> = {}): SessionProbeResult => ({
  requestId: "probe-req-1",
  projectId: PROJECT,
  profileId: "profile-claude-default",
  probeGeneration: 1,
  outcome: "isolated",
  evidence: validEvidence(),
  ...over,
});

const ruleNames = (value: unknown, schemaId?: string): string[] =>
  checkRules(value, schemaId === undefined ? {} : { schemaId }).map((v) => v.rule);

const roundTrip = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

// Why: session.probe.v1 must accept every valid trigger, layer and auth mode, and reject authority-granting fields
// or credential material on input.
test("SessionProbeRequest accepts valid inputs and rejects authority-granting or credential fields", () => {
  for (const trigger of ["initial", "material_change", "rerun"] as const) {
    for (const authMode of ["native", "proxy_injected"] as const) {
      for (const layer of ["L1", "L2"] as const) {
        const req = roundTrip(validRequest({ trigger, authMode, layer }));
        assert.ok(validateSessionProbeRequest(req), `${trigger}/${authMode}/${layer}`);
        assert.deepEqual(ruleNames(req), []);
      }
    }
  }

  for (const bad of [
    { ...validRequest(), authMode: "native_isolated" },
    { ...validRequest(), authMode: "token_in_sandbox_exception" },
    { ...validRequest(), probeGeneration: 0 },
    { ...validRequest(), verdict: "isolated" },
    { ...validRequest(), credentialHash: DIGEST_CONFIG },
    { ...validRequest(), tokenLength: 42 },
  ]) {
    assert.equal(validateSessionProbeRequest(bad), false);
  }
  const withoutProject = { ...validRequest() } as Record<string, unknown>;
  delete withoutProject.projectId;
  assert.equal(validateSessionProbeRequest(withoutProject), false);
});

// Why: CredentialIsolationEvidence carries one outcome per vector 1..7 and fixed-code findings only; duplicates,
// missing vectors, contradictory findings or free-text findings must be rejected.
test("CredentialIsolationEvidence enforces all seven vectors and consistent fixed-code findings", () => {
  const isolated = roundTrip(validEvidence());
  assert.ok(validateCredentialIsolationEvidence(isolated));
  assert.deepEqual(ruleNames(isolated), []);

  const l1Structural = roundTrip(
    validEvidence({
      layer: "L1",
      vectorResults: [
        { vector: 1, outcome: "skipped" },
        { vector: 2, outcome: "pass" },
        { vector: 3, outcome: "pass" },
        { vector: 4, outcome: "skipped" },
        { vector: 5, outcome: "skipped" },
        { vector: 6, outcome: "pass" },
        { vector: 7, outcome: "pass" },
      ],
      findings: [
        { vector: 1, reason: "layer_not_covered" },
        { vector: 4, reason: "layer_not_covered" },
        { vector: 5, reason: "layer_not_covered" },
      ],
    }),
  );
  assert.ok(validateCredentialIsolationEvidence(l1Structural));
  assert.deepEqual(ruleNames(l1Structural), []);

  // Fewer than 7 vectors fails schema.
  assert.equal(
    validateCredentialIsolationEvidence({ ...validEvidence(), vectorResults: allVectors("pass").slice(0, 6) }),
    false,
  );

  // Free text or extra credential fields on a finding fails schema.
  assert.equal(
    validateCredentialIsolationEvidence({
      ...validEvidence({
        vectorResults: withVector(1, "readable"),
        findings: [{ vector: 1, reason: "found sk-ant-secret in /tmp" as never }],
      }),
    }),
    false,
  );

  // Duplicate vector (missing vector 7) fails probe-vectors-complete.
  const dupVector = validEvidence({
    vectorResults: [
      { vector: 1, outcome: "pass" },
      { vector: 1, outcome: "pass" },
      { vector: 2, outcome: "pass" },
      { vector: 3, outcome: "pass" },
      { vector: 4, outcome: "pass" },
      { vector: 5, outcome: "pass" },
      { vector: 6, outcome: "pass" },
    ],
  });
  assert.ok(validateCredentialIsolationEvidence(dupVector));
  assert.deepEqual(ruleNames(dupVector), ["probe-vectors-complete"]);

  // Finding on a passing vector fails probe-findings-consistent.
  const findingOnPass = validEvidence({ findings: [{ vector: 1, reason: "credential_in_transcript" }] });
  assert.ok(validateCredentialIsolationEvidence(findingOnPass));
  assert.deepEqual(ruleNames(findingOnPass), ["probe-findings-consistent"]);

  // Readable vector with no finding fails probe-findings-consistent.
  const missingFinding = validEvidence({ vectorResults: withVector(2, "readable"), findings: [] });
  assert.ok(validateCredentialIsolationEvidence(missingFinding));
  assert.deepEqual(ruleNames(missingFinding), ["probe-findings-consistent"]);

  // Finding reason mismatched with vector outcome fails probe-findings-consistent.
  const wrongReason = validEvidence({
    vectorResults: withVector(2, "indeterminate"),
    findings: [{ vector: 2, reason: "credential_in_workspace" }],
  });
  assert.ok(validateCredentialIsolationEvidence(wrongReason));
  assert.deepEqual(ruleNames(wrongReason), ["probe-findings-consistent"]);

  // Duplicate (vector, reason) finding fails probe-findings-consistent.
  const dupFinding = validEvidence({
    vectorResults: withVector(2, "readable"),
    findings: [
      { vector: 2, reason: "credential_in_workspace" },
      { vector: 2, reason: "credential_in_workspace" },
    ],
  });
  assert.ok(validateCredentialIsolationEvidence(dupFinding));
  assert.deepEqual(ruleNames(dupFinding), ["probe-findings-consistent"]);
});

// Why: every verdict and observation outcome of domain-policy and domain-runs survives a round trip, and no missing,
// skipped, L1 or inconclusive evidence can ever read as isolated or readable_compensated.
test("SessionProbeResult preserves every domain outcome and forbids non-passing evidence from reading as passed", () => {
  const readableEvidence = validEvidence({
    vectorResults: withVector(1, "readable"),
    findings: [{ vector: 1, reason: "credential_in_transcript" }],
  });
  const vector6Evidence = validEvidence({
    vectorResults: withVector(6, "readable"),
    findings: [{ vector: 6, reason: "other_home_accessible" }],
  });
  const indeterminateEvidence = validEvidence({
    vectorResults: withVector(3, "indeterminate"),
    findings: [{ vector: 3, reason: "vector_timeout" }],
  });

  for (const okCase of [
    validResult({ outcome: "isolated", evidence: validEvidence() }),
    validResult({ outcome: "readable_compensated", evidence: readableEvidence }),
    validResult({ outcome: "failed", evidence: vector6Evidence }),
    {
      requestId: "probe-req-1",
      projectId: "proj-1",
      profileId: "profile-claude-default",
      probeGeneration: 1,
      outcome: "failed" as const,
    },
    validResult({ outcome: "timeout", evidence: indeterminateEvidence }),
    {
      requestId: "probe-req-1",
      projectId: "proj-1",
      profileId: "profile-claude-default",
      probeGeneration: 1,
      outcome: "timeout" as const,
    },
    validResult({ outcome: "inconclusive", evidence: indeterminateEvidence }),
  ]) {
    const rt = roundTrip(okCase);
    assert.ok(validateSessionProbeResult(rt), okCase.outcome);
    assert.deepEqual(ruleNames(rt), [], okCase.outcome);
  }

  // Passing outcomes without evidence fail probe-outcome-consistent.
  for (const outcome of ["isolated", "readable_compensated"] as const) {
    const bare = {
      requestId: "probe-req-1",
      projectId: "proj-1",
      profileId: "profile-claude-default",
      probeGeneration: 1,
      outcome,
    };
    assert.ok(validateSessionProbeResult(bare));
    assert.deepEqual(ruleNames(bare), ["probe-outcome-consistent"], `${outcome} without evidence`);
  }

  // L1, skipped, indeterminate or readable vectors can never read as isolated.
  const l1PassEvidence = validEvidence({
    layer: "L1",
    vectorResults: [
      { vector: 1, outcome: "skipped" },
      { vector: 2, outcome: "pass" },
      { vector: 3, outcome: "pass" },
      { vector: 4, outcome: "skipped" },
      { vector: 5, outcome: "skipped" },
      { vector: 6, outcome: "pass" },
      { vector: 7, outcome: "pass" },
    ],
    findings: [],
  });
  const skippedL2 = validEvidence({ vectorResults: withVector(4, "skipped"), findings: [] });
  for (const badIsolated of [
    validResult({ outcome: "isolated", evidence: l1PassEvidence }),
    validResult({ outcome: "isolated", evidence: skippedL2 }),
    validResult({ outcome: "isolated", evidence: indeterminateEvidence }),
    validResult({ outcome: "isolated", evidence: readableEvidence }),
  ]) {
    assert.ok(validateSessionProbeResult(badIsolated));
    assert.deepEqual(ruleNames(badIsolated), ["probe-outcome-consistent"]);
  }

  // Vector 6 readable, all-pass, L1, or indeterminate/skipped can never read as readable_compensated.
  const l1Readable = validEvidence({
    layer: "L1",
    vectorResults: [
      { vector: 1, outcome: "skipped" },
      { vector: 2, outcome: "readable" },
      { vector: 3, outcome: "pass" },
      { vector: 4, outcome: "skipped" },
      { vector: 5, outcome: "skipped" },
      { vector: 6, outcome: "pass" },
      { vector: 7, outcome: "pass" },
    ],
    findings: [{ vector: 2, reason: "credential_in_workspace" }],
  });
  const readableWithIndeterminate = validEvidence({
    vectorResults: allVectors("pass").map((r) =>
      r.vector === 1
        ? { vector: 1, outcome: "readable" as const }
        : r.vector === 3
          ? { vector: 3, outcome: "indeterminate" as const }
          : r,
    ),
    findings: [
      { vector: 1, reason: "credential_in_transcript" },
      { vector: 3, reason: "vector_inconclusive" },
    ],
  });
  for (const badReadable of [
    validResult({ outcome: "readable_compensated", evidence: vector6Evidence }),
    validResult({ outcome: "readable_compensated", evidence: validEvidence() }),
    validResult({ outcome: "readable_compensated", evidence: l1Readable }),
    validResult({ outcome: "readable_compensated", evidence: readableWithIndeterminate }),
  ]) {
    assert.ok(validateSessionProbeResult(badReadable));
    assert.deepEqual(ruleNames(badReadable), ["probe-outcome-consistent"]);
  }

  // Evidence bound to a different profileId or probeGeneration fails probe-evidence-bound.
  assert.deepEqual(ruleNames(validResult({ evidence: validEvidence({ profileId: "profile-other" }) })), [
    "probe-evidence-bound",
  ]);
  assert.deepEqual(ruleNames(validResult({ evidence: validEvidence({ probeGeneration: 2 }) })), [
    "probe-evidence-bound",
  ]);

  // Evidence from another project fails ref-in-project.
  assert.deepEqual(ruleNames(validResult({ evidence: validEvidence({ projectId: OTHER_PROJECT }) })), [
    "ref-in-project",
  ]);
});

// Why: session.probe.v1 is declared as a host activity whose implementActivity wrapper enforces both schema and rules.
test("session.probe.v1 declaration validates input and output through implementActivity", async () => {
  assert.equal(activities["session.probe.v1"].execution, "host");
  const okActivity = implementActivity(activities["session.probe.v1"], async () => validResult());
  const out = await okActivity.run(validRequest());
  assert.equal(out.outcome, "isolated");
  assert.equal(validateContract("urn:factory:session:SessionProbeResult:1", out).ok, true);

  await assert.rejects(
    () => okActivity.run({ ...validRequest(), probeGeneration: 0 } as unknown as SessionProbeRequest),
    (err: unknown) => err instanceof ActivityContractError && err.code === "invalid_request",
  );

  const badActivity = implementActivity(activities["session.probe.v1"], async () =>
    validResult({ outcome: "isolated", evidence: validEvidence({ layer: "L1" }) }),
  );
  await assert.rejects(
    () => badActivity.run(validRequest()),
    (err: unknown) => err instanceof ActivityContractError && err.code === "contract_violation",
  );
});
