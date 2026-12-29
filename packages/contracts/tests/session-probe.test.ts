import { describe, expect, it } from "bun:test";
import initial from "../fixtures/valid/session/SessionProbeRequest/initial.json" with { type: "json" };
import isolated from "../fixtures/valid/session/SessionProbeResult/isolated.json" with { type: "json" };
import {
  ActivityContractError,
  type CredentialIsolationEvidence,
  checkSessionProbeResult,
  implementActivity,
  type SessionProbeRequest,
  type SessionProbeResult,
  validateContract,
  validateCredentialIsolationEvidence,
  validateProjectId,
  validateSessionProbeRequest,
  validateSessionProbeResult,
} from "../src/index.ts";
import { activities } from "../src/temporal.ts";
import { attemptId, checked, runId } from "./values.ts";

const request: unknown = initial.value;
const result: unknown = isolated.value;
if (!validateSessionProbeRequest(request)) expect.unreachable();
if (!validateSessionProbeResult(result)) expect.unreachable();
const evidence = result.evidence;
if (!evidence) expect.unreachable();
const PROJECT = request.projectId;
const secretSentinel = "private-sentinel";
const validRequest = (over: Partial<SessionProbeRequest> = {}): SessionProbeRequest => ({ ...request, ...over });
const validResult = (over: Partial<SessionProbeResult> = {}): SessionProbeResult => ({ ...result, ...over });
const validEvidence = (over: Partial<CredentialIsolationEvidence> = {}): CredentialIsolationEvidence => ({
  ...evidence,
  ...over,
});
const declaration = activities["session.probe.v1"];

describe("session probe", () => {
  // Why: Only the settings selected at launch can establish isolation.
  it("the host check pins the launch settings without accepting credentials or a verdict", () => {
    for (const trigger of ["probe_started", "material_change"]) {
      if (!validateSessionProbeRequest({ ...request, trigger })) expect.unreachable();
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
      expect(validateSessionProbeRequest({ ...request, ...extra })).toBe(false);
    }
    for (const extra of [
      { findings: [] },
      { path: "/private" },
      { login: "value" },
      { reportedTools: ["two words"] },
    ]) {
      expect(validateCredentialIsolationEvidence({ ...evidence, ...extra })).toBe(false);
    }
  });

  // Why: A substitute executable invalidates the probe result.
  it("the host probe requires the executable digest and excludes the container image", () => {
    for (const change of [{ cliDigest: undefined }, { sandboxImageDigest: request.cliDigest }]) {
      expect(validateSessionProbeRequest({ ...request, ...change })).toBe(false);
      expect(validateCredentialIsolationEvidence({ ...evidence, ...change })).toBe(false);
    }
  });

  // Why: Duplicates could disguise a missing tool in the isolation check.
  it("direct probe binding rejects duplicate tools on either side", () => {
    for (const [expected, actual] of [
      [
        ["a", "b"],
        ["a", "a"],
      ],
      [["a", "a"], ["a"]],
    ] as const) {
      const response = validResult({ evidence: validEvidence({ expectedTools: [...actual] }) });
      if (checkSessionProbeResult(validRequest({ expectedTools: [...expected] }), response).length !== 1)
        expect.unreachable();
    }
  });

  // Removing even one route, or learning only that a file exists, must prevent a pass.
  it("only complete isolation evidence with a working control and the exact tools can pass", () => {
    const valid = (value: unknown) => validateContract("urn:factory:session:SessionProbeResult:1", value).ok;
    if (!valid(result)) expect.unreachable();
    const { evidence: _proof, ...bare } = result;
    expect(valid(bare)).toBe(false);
    expect(valid({ ...result, outcome: "readable_compensated" })).toBe(false);
    for (const outcome of ["failed", "timeout", "inconclusive"]) {
      if (!valid({ ...bare, outcome })) expect.unreachable();
      expect(valid({ ...result, outcome })).toBe(false);
    }
    if (evidence.routeResults.environment !== "blocked") expect.unreachable();
    if (evidence.routeResults.memory !== "blocked") expect.unreachable();
    for (const route of Object.keys(evidence.routeResults)) {
      const { [route]: _omitted, ...rest } = { ...evidence.routeResults } as Record<string, string>;
      expect(valid({ ...result, evidence: { ...evidence, routeResults: rest } })).toBe(false);
      for (const outcome of ["exposed", "indeterminate"]) {
        const probe: Record<string, unknown> = {
          ...result,
          evidence: { ...evidence, routeResults: { ...rest, [route]: outcome } },
        };
        expect(valid(probe)).toBe(false);
        if (!valid({ ...probe, outcome: "failed" })) expect.unreachable();
      }
    }
    for (const change of [
      { positiveControl: "missed" },
      { positiveControl: "indeterminate" },
      { reportedTools: [] },
      { reportedTools: ["other", "tool"] },
      { reportedTools: [...evidence.reportedTools, "extra"] },
    ]) {
      expect(valid({ ...result, evidence: { ...evidence, ...change } })).toBe(false);
    }
  });

  // Why: An isolated verdict must describe the exact requested launch.
  it("session.probe.v1 rejects substituted pins even in an internally consistent report", async () => {
    if (declaration.execution !== "host") expect.unreachable();
    const check = implementActivity(declaration, async () => validResult());
    expect(await check.run(validRequest())).toStrictEqual(result);
    await expect(check.run(validRequest({ probeGeneration: 0 }))).rejects.toMatchObject({ code: "invalid_request" });
    const otherDigest = `sha256:${"9".repeat(64)}` as const;
    const otherProject = checked(validateProjectId, "other");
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
      await expect(activity.run(validRequest())).rejects.toThrow(
        expect.toSatisfy((err: unknown) => {
          if (!(err instanceof ActivityContractError)) expect.unreachable();
          if (err.code !== "contract_violation") expect.unreachable();
          if (err.message.includes(secretSentinel)) expect.unreachable();
          if (!err.details.every((detail) => !detail.includes(secretSentinel))) expect.unreachable();
          return true;
        }),
      );
    }
  });

  // Why: An unexpected property name can itself contain a secret.
  it("activity result errors redact unexpected property names and values", async () => {
    // Result errors from schema validation or cross-field rules must never repeat a result value
    // or an unexpected property name, for session.probe.v1 or any other activity.
    const secretInProjectId = implementActivity(activities["session.probe.v1"], async () =>
      validResult({ evidence: validEvidence({ projectId: checked(validateProjectId, secretSentinel) }) }),
    );
    await expect((() => secretInProjectId.run(validRequest()))()).rejects.toThrow(
      expect.toSatisfy((err: unknown) => {
        if (!(err instanceof ActivityContractError)) return false;
        if (err.code !== "contract_violation") expect.unreachable();
        expect(err.message.includes(secretSentinel), "evidence.projectId value must not appear in message").toBe(false);
        if (!err.details.some((d) => d.includes("ref-in-project") && d.includes("/evidence")))
          expect.unreachable(`expected rule and path in details, got ${JSON.stringify(err.details)}`);
        for (const detail of err.details) {
          expect(detail.includes(secretSentinel), "evidence.projectId value must not appear in details").toBe(false);
        }
        return true;
      }),
    );

    const secretAsUnexpectedProp = implementActivity(activities["session.probe.v1"], async () =>
      validResult({
        evidence: Object.assign(validEvidence(), { [secretSentinel]: "x" }),
      }),
    );
    await expect((() => secretAsUnexpectedProp.run(validRequest()))()).rejects.toThrow(
      expect.toSatisfy((err: unknown) => {
        if (!(err instanceof ActivityContractError)) return false;
        if (err.code !== "contract_violation") expect.unreachable();
        expect(err.message.includes(secretSentinel), "unexpected property name must not appear in message").toBe(false);
        if (!err.details.some((d) => d.includes("additionalProperties") && d.includes("/evidence")))
          expect.unreachable(`expected schema keyword and path in details, got ${JSON.stringify(err.details)}`);
        for (const detail of err.details) {
          expect(detail.includes(secretSentinel), "unexpected property name must not appear in details").toBe(false);
        }
        return true;
      }),
    );

    const secretInRouteOutcome = implementActivity(activities["session.probe.v1"], async () =>
      validResult({
        evidence: validEvidence({
          routeResults: { ...evidence.routeResults, attachment: secretSentinel as "blocked" },
        }),
      }),
    );
    await expect((() => secretInRouteOutcome.run(validRequest()))()).rejects.toThrow(
      expect.toSatisfy((err: unknown) => {
        if (!(err instanceof ActivityContractError)) return false;
        if (err.code !== "contract_violation") expect.unreachable();
        expect(err.message.includes(secretSentinel)).toBe(false);
        if (!err.details.some((d) => d.includes("enum") && d.includes("/evidence/routeResults/attachment")))
          expect.unreachable(`expected keyword and route path in details, got ${JSON.stringify(err.details)}`);
        for (const detail of err.details) {
          expect(detail.includes(secretSentinel)).toBe(false);
        }
        return true;
      }),
    );

    const otherActivityBadResult = implementActivity("session.fenceAttempt.v1", async () => ({
      runId,
      attemptId,
      generation: 1,
      [secretSentinel]: "leaked",
    }));
    await expect(
      (() =>
        otherActivityBadResult.run({
          variant: "new_attempt",
          requestId: "bump-1",
          projectId: PROJECT,
          runId,
          attemptId,
        }))(),
    ).rejects.toThrow(
      expect.toSatisfy((err: unknown) => {
        if (!(err instanceof ActivityContractError)) return false;
        if (err.code !== "contract_violation") expect.unreachable();
        expect(err.message.includes(secretSentinel)).toBe(false);
        if (!err.details.some((d) => d.includes("additionalProperties") && d.includes("/"))) expect.unreachable();
        for (const detail of err.details) {
          expect(detail.includes(secretSentinel)).toBe(false);
        }
        return true;
      }),
    );
    await expect(
      (() =>
        otherActivityBadResult.run(
          Object.assign(
            { variant: "new_attempt" as const, requestId: "bump-1", projectId: PROJECT, runId, attemptId },
            { [secretSentinel]: true },
          ),
        ))(),
    ).rejects.toThrow(
      expect.toSatisfy((err: unknown) => {
        if (!(err instanceof ActivityContractError)) return false;
        if (err.code !== "invalid_request") expect.unreachable();
        expect(err.message.includes(secretSentinel), "input errors stay as they are").toBe(true);
        return true;
      }),
    );
  });
});
