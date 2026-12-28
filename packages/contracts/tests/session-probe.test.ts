import assert from "node:assert/strict";
import { test } from "node:test";
import initial from "../fixtures/valid/session/SessionProbeRequest/initial.json" with { type: "json" };
import isolated from "../fixtures/valid/session/SessionProbeResult/isolated.json" with { type: "json" };
import {
  ActivityContractError,
  type AttemptId,
  type CredentialIsolationEvidence,
  checkSessionProbeResult,
  implementActivity,
  type ProjectId,
  type RunId,
  type SessionProbeRequest,
  type SessionProbeResult,
  validateContract,
  validateCredentialIsolationEvidence,
  validateSessionProbeRequest,
  validateSessionProbeResult,
} from "../src/index.ts";
import { activities } from "../src/temporal.ts";

const request: unknown = initial.value;
const result: unknown = isolated.value;
assert.ok(validateSessionProbeRequest(request));
assert.ok(validateSessionProbeResult(result));
const evidence = result.evidence;
assert.ok(evidence);
const PROJECT = request.projectId;
const secretSentinel = "private-sentinel";
const validRequest = (over: Partial<SessionProbeRequest> = {}): SessionProbeRequest => ({ ...request, ...over });
const validResult = (over: Partial<SessionProbeResult> = {}): SessionProbeResult => ({ ...result, ...over });
const validEvidence = (over: Partial<CredentialIsolationEvidence> = {}): CredentialIsolationEvidence => ({
  ...evidence,
  ...over,
});
const declaration = activities["session.probe.v1"];

test("the host check pins the launch settings without accepting credentials or a verdict", () => {
  for (const trigger of ["probe_started", "material_change"]) {
    assert.ok(validateSessionProbeRequest({ ...request, trigger }));
  }
  for (const extra of [
    { trigger: "rerun" },
    { authMode: "native" },
    { layer: "L2" },
    { probeGeneration: 0 },
    { verdict: "isolated" },
    { credentialHash: evidence.configDigest },
    { tokenLength: 42 },
    { expectedTools: [] },
  ]) {
    assert.equal(validateSessionProbeRequest({ ...request, ...extra }), false);
  }
  for (const extra of [{ findings: [] }, { path: "/private" }, { login: "value" }, { reportedTools: ["two words"] }]) {
    assert.equal(validateCredentialIsolationEvidence({ ...evidence, ...extra }), false);
  }
});

test("the host probe requires the executable digest and excludes the container image", () => {
  for (const change of [{ cliDigest: undefined }, { sandboxImageDigest: request.cliDigest }]) {
    assert.equal(validateSessionProbeRequest({ ...request, ...change }), false);
    assert.equal(validateCredentialIsolationEvidence({ ...evidence, ...change }), false);
  }
});

test("direct probe binding rejects duplicate tools on either side", () => {
  for (const [expected, actual] of [
    [
      ["a", "b"],
      ["a", "a"],
    ],
    [["a", "a"], ["a"]],
  ] as const) {
    const response = validResult({ evidence: validEvidence({ expectedTools: [...actual] }) });
    assert.equal(checkSessionProbeResult(validRequest({ expectedTools: [...expected] }), response).length, 1);
  }
});

// Removing even one route, or learning only that a file exists, must prevent a pass.
test("only complete isolation evidence with a working control and the exact tools can pass", () => {
  const valid = (value: unknown) => validateContract("urn:factory:session:SessionProbeResult:1", value).ok;
  assert.ok(valid(result));
  const { evidence: _proof, ...bare } = result;
  assert.equal(valid(bare), false);
  assert.equal(valid({ ...result, outcome: "readable_compensated" }), false);
  for (const outcome of ["failed", "timeout", "inconclusive"]) {
    assert.ok(valid({ ...bare, outcome }));
    assert.equal(valid({ ...result, outcome }), false);
  }
  assert.equal(evidence.routeResults.environment, "blocked");
  assert.equal(evidence.routeResults.memory, "blocked");
  for (const route of Object.keys(evidence.routeResults)) {
    const { [route]: _omitted, ...rest } = { ...evidence.routeResults } as Record<string, string>;
    assert.equal(valid({ ...result, evidence: { ...evidence, routeResults: rest } }), false);
    for (const outcome of ["exposed", "indeterminate"]) {
      const probe: Record<string, unknown> = {
        ...result,
        evidence: { ...evidence, routeResults: { ...rest, [route]: outcome } },
      };
      assert.equal(valid(probe), false);
      assert.ok(valid({ ...probe, outcome: "failed" }));
    }
  }
  for (const change of [
    { failure: "run_token_found" },
    { failure: secretSentinel },
    { positiveControl: "missed" },
    { positiveControl: "indeterminate" },
    { reportedTools: [] },
    { reportedTools: ["other", "tool"] },
    { reportedTools: [...evidence.reportedTools, "extra"] },
  ]) {
    assert.equal(valid({ ...result, evidence: { ...evidence, ...change } }), false);
  }
});

test("session.probe.v1 rejects substituted pins even in an internally consistent report", async () => {
  assert.equal(declaration.execution, "host");
  const check = implementActivity(declaration, async () => validResult());
  assert.deepEqual(await check.run(validRequest()), result);
  await assert.rejects(check.run(validRequest({ probeGeneration: 0 })), { code: "invalid_request" });
  const otherDigest = `sha256:${"9".repeat(64)}` as const;
  const otherProject = "other" as ProjectId;
  for (const response of [
    validResult({ requestId: secretSentinel }),
    validResult({ projectId: otherProject, evidence: validEvidence({ projectId: otherProject }) }),
    validResult({ profileId: secretSentinel, evidence: validEvidence({ profileId: secretSentinel }) }),
    validResult({ probeGeneration: 2, evidence: validEvidence({ probeGeneration: 2 }) }),
    ...[
      { provider: "other" },
      { adapterVersion: secretSentinel },
      { cliVersion: secretSentinel },
      { cliDigest: otherDigest },
      { configDigest: otherDigest },
      { expectedTools: ["extra"], reportedTools: ["extra"] },
    ].map((change) => validResult({ evidence: validEvidence(change) })),
    validResult({ evidence: validEvidence({ positiveControl: "missed" }) }),
    {
      requestId: secretSentinel,
      projectId: PROJECT,
      profileId: request.profileId,
      probeGeneration: 1,
      outcome: "failed" as const,
    },
  ]) {
    const activity = implementActivity(declaration, async () => response);
    await assert.rejects(activity.run(validRequest()), (err: unknown) => {
      assert.ok(err instanceof ActivityContractError);
      assert.equal(err.code, "contract_violation");
      assert.ok(!err.message.includes(secretSentinel));
      assert.ok(err.details.every((detail) => !detail.includes(secretSentinel)));
      return true;
    });
  }
});

test("activity result errors redact unexpected property names and values", async () => {
  // Result errors from schema validation or cross-field rules must never repeat a result value
  // or an unexpected property name, for session.probe.v1 or any other activity.
  const secretInProjectId = implementActivity(activities["session.probe.v1"], async () =>
    validResult({ evidence: validEvidence({ projectId: secretSentinel as ProjectId }) }),
  );
  await assert.rejects(
    () => secretInProjectId.run(validRequest()),
    (err: unknown) => {
      if (!(err instanceof ActivityContractError)) return false;
      assert.equal(err.code, "contract_violation");
      assert.equal(err.message.includes(secretSentinel), false, "evidence.projectId value must not appear in message");
      assert.ok(
        err.details.some((d) => d.includes("ref-in-project") && d.includes("/evidence")),
        `expected rule and path in details, got ${JSON.stringify(err.details)}`,
      );
      for (const detail of err.details) {
        assert.equal(detail.includes(secretSentinel), false, "evidence.projectId value must not appear in details");
      }
      return true;
    },
  );

  const secretAsUnexpectedProp = implementActivity(activities["session.probe.v1"], async () =>
    validResult({
      evidence: { ...validEvidence(), [secretSentinel]: "x" } as unknown as CredentialIsolationEvidence,
    }),
  );
  await assert.rejects(
    () => secretAsUnexpectedProp.run(validRequest()),
    (err: unknown) => {
      if (!(err instanceof ActivityContractError)) return false;
      assert.equal(err.code, "contract_violation");
      assert.equal(err.message.includes(secretSentinel), false, "unexpected property name must not appear in message");
      assert.ok(
        err.details.some((d) => d.includes("additionalProperties") && d.includes("/evidence")),
        `expected schema keyword and path in details, got ${JSON.stringify(err.details)}`,
      );
      for (const detail of err.details) {
        assert.equal(detail.includes(secretSentinel), false, "unexpected property name must not appear in details");
      }
      return true;
    },
  );

  const secretInRouteOutcome = implementActivity(activities["session.probe.v1"], async () =>
    validResult({
      evidence: validEvidence({
        routeResults: { ...evidence.routeResults, attachment: secretSentinel as "blocked" },
      }),
    }),
  );
  await assert.rejects(
    () => secretInRouteOutcome.run(validRequest()),
    (err: unknown) => {
      if (!(err instanceof ActivityContractError)) return false;
      assert.equal(err.code, "contract_violation");
      assert.equal(err.message.includes(secretSentinel), false);
      assert.ok(
        err.details.some((d) => d.includes("enum") && d.includes("/evidence/routeResults/attachment")),
        `expected keyword and route path in details, got ${JSON.stringify(err.details)}`,
      );
      for (const detail of err.details) {
        assert.equal(detail.includes(secretSentinel), false);
      }
      return true;
    },
  );

  const otherActivityBadResult = implementActivity("session.fenceAttempt.v1", (async () => ({
    runId: "run-1",
    attemptId: "att-1",
    generation: 1,
    [secretSentinel]: "leaked",
  })) as unknown as Parameters<typeof implementActivity<"session.fenceAttempt.v1">>[1]);
  await assert.rejects(
    () =>
      otherActivityBadResult.run({
        variant: "new_attempt",
        requestId: "bump-1",
        projectId: PROJECT,
        runId: "run-1" as RunId,
        attemptId: "att-1" as AttemptId,
      }),
    (err: unknown) => {
      if (!(err instanceof ActivityContractError)) return false;
      assert.equal(err.code, "contract_violation");
      assert.equal(err.message.includes(secretSentinel), false);
      assert.ok(err.details.some((d) => d.includes("additionalProperties") && d.includes("/")));
      for (const detail of err.details) {
        assert.equal(detail.includes(secretSentinel), false);
      }
      return true;
    },
  );
  await assert.rejects(
    () =>
      otherActivityBadResult.run({
        variant: "new_attempt",
        requestId: "bump-1",
        projectId: PROJECT,
        runId: "run-1",
        attemptId: "att-1",
        [secretSentinel]: true,
      } as unknown as Parameters<typeof otherActivityBadResult.run>[0]),
    (err: unknown) => {
      if (!(err instanceof ActivityContractError)) return false;
      assert.equal(err.code, "invalid_request");
      assert.equal(err.message.includes(secretSentinel), true, "input errors stay as they are");
      return true;
    },
  );
});
