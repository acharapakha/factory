import { describe, expect, it } from "bun:test";
import {
  type CredentialProbeEvent,
  type CredentialProbeState,
  createCredentialProbe,
  credentialProbeTransition,
  type ProbeTuple,
  probeOutcomeEvent,
  sameProbeTuple,
} from "../src/index.ts";
import { accept } from "./fixtures.ts";

const TUPLE_1: ProbeTuple = {
  cliVersion: "1",
  adapter: "claude@1.0.0",
  cliDigest: "sha256:cli-1",
  config: "sha256:cfg-1",
};
const TUPLE_2: ProbeTuple = {
  cliVersion: "1",
  adapter: "claude@1.0.0",
  cliDigest: "sha256:cli-2",
  config: "sha256:cfg-1",
};

describe("credential probe", () => {
  // Why: a probe records one of the two verdicts for the exact runtime tuple and probe generation it started on,
  // an exact repeat of that verdict is a no-op, and material_change from any verdict resets to unprobed while
  // preserving the probe generation counter so earlier results stay stale.
  it("probe lifecycle reaches each verdict, treats exact repeats as no-ops, and resets to unprobed on a material change", () => {
    const initial = createCredentialProbe(TUPLE_1);
    expect(initial).toStrictEqual({ tag: "unprobed", tuple: TUPLE_1, probeGeneration: 0 });
    expect(sameProbeTuple(TUPLE_1, { ...TUPLE_1 })).toBe(true);
    expect(sameProbeTuple(TUPLE_1, TUPLE_2)).toBe(false);

    const verdicts: readonly [CredentialProbeEvent, CredentialProbeState][] = [
      [
        { type: "result_isolated", tuple: TUPLE_1, probeGeneration: 1, evidenceRef: "ev-iso" },
        { tag: "isolated", tuple: TUPLE_1, probeGeneration: 1, evidenceRef: "ev-iso" },
      ],
      [
        { type: "result_failed", tuple: TUPLE_1, probeGeneration: 1, evidenceRef: "ev-fail" },
        { tag: "failed", tuple: TUPLE_1, probeGeneration: 1, evidenceRef: "ev-fail" },
      ],
    ];

    for (const [resultEvent, expected] of verdicts) {
      const probing = accept(credentialProbeTransition, initial, { type: "probe_started", tuple: TUPLE_1 }).state;
      expect(probing).toStrictEqual({ tag: "probing", tuple: TUPLE_1, probeGeneration: 1 });
      const settled = accept(credentialProbeTransition, probing, resultEvent).state;
      expect(settled).toStrictEqual(expected);
      // Exact repeat is a no-op.
      const repeated = accept(credentialProbeTransition, settled, resultEvent);
      expect(repeated).toStrictEqual({ state: settled, effects: [] });
      const reset = accept(credentialProbeTransition, settled, { type: "material_change", tuple: TUPLE_2 }).state;
      expect(reset).toStrictEqual({ tag: "unprobed", tuple: TUPLE_2, probeGeneration: 1 });
    }
  });

  // Why: a CLI binary, adapter or config change while a probe is running starts a new tuple; returning to the original
  // tuple and starting a new probe increments probeGeneration so the earlier isolated result is discarded as
  // late_completion instead of approving the newer attempt.
  it("a material change during a probe moves to the new tuple and discards old results as late_completion even after returning to the same tuple", () => {
    const probingOld = accept(credentialProbeTransition, createCredentialProbe(TUPLE_1), {
      type: "probe_started",
      tuple: TUPLE_1,
    }).state;
    const unprobedNew = accept(credentialProbeTransition, probingOld, {
      type: "material_change",
      tuple: TUPLE_2,
    }).state;
    expect(unprobedNew).toStrictEqual({ tag: "unprobed", tuple: TUPLE_2, probeGeneration: 1 });

    const probingNew = accept(credentialProbeTransition, unprobedNew, { type: "probe_started", tuple: TUPLE_2 }).state;
    const staleEvents: readonly CredentialProbeEvent[] = [
      { type: "result_isolated", tuple: TUPLE_1, probeGeneration: 1, evidenceRef: "ev-old" },
      { type: "result_failed", tuple: TUPLE_1, probeGeneration: 1 },
    ];
    for (const current of [unprobedNew, probingNew]) {
      for (const stale of staleEvents) {
        expect(credentialProbeTransition(current, stale)).toStrictEqual({
          ok: false,
          error: { rejected: "late_completion", state: current, event: stale },
        });
      }
    }

    // Return to TUPLE_1, start a fresh probe (generation 2), and deliver the generation-1 isolated result.
    const returnedToFirst = accept(credentialProbeTransition, unprobedNew, {
      type: "material_change",
      tuple: TUPLE_1,
    }).state;
    const oldIsolated: CredentialProbeEvent = {
      type: "result_isolated",
      tuple: TUPLE_1,
      probeGeneration: 1,
      evidenceRef: "ev-gen-1",
    };
    expect(credentialProbeTransition(returnedToFirst, oldIsolated)).toStrictEqual({
      ok: false,
      error: { rejected: "late_completion", state: returnedToFirst, event: oldIsolated },
    });

    const probingAgain = accept(credentialProbeTransition, returnedToFirst, {
      type: "probe_started",
      tuple: TUPLE_1,
    }).state;
    expect(probingAgain).toStrictEqual({ tag: "probing", tuple: TUPLE_1, probeGeneration: 2 });
    expect(credentialProbeTransition(probingAgain, oldIsolated)).toStrictEqual({
      ok: false,
      error: { rejected: "late_completion", state: probingAgain, event: oldIsolated },
    });

    const currentFailed = accept(credentialProbeTransition, probingAgain, {
      type: "result_failed",
      tuple: TUPLE_1,
      probeGeneration: 2,
      evidenceRef: "ev-gen-2",
    }).state;
    expect(currentFailed).toStrictEqual({
      tag: "failed",
      tuple: TUPLE_1,
      probeGeneration: 2,
      evidenceRef: "ev-gen-2",
    });
  });

  // Why: missing evidence, timeouts and inconclusive probe runs must fail closed; an isolated result
  // without an evidence reference cannot authorize admission.
  it("missing evidence, timeouts and inconclusive probe runs fail closed", () => {
    expect(
      probeOutcomeEvent({ tuple: TUPLE_1, probeGeneration: 1, outcome: "isolated", evidenceRef: "ev-1" }),
    ).toStrictEqual({ type: "result_isolated", tuple: TUPLE_1, probeGeneration: 1, evidenceRef: "ev-1" });
    // An outcome that only an older sender knows is no pass either.
    const readable = JSON.parse('"readable_compensated"') as "isolated";
    for (const bad of [
      { tuple: TUPLE_1, probeGeneration: 1, outcome: "isolated" as const },
      { tuple: TUPLE_1, probeGeneration: 1, outcome: readable, evidenceRef: "ev-2" },
      { tuple: TUPLE_1, probeGeneration: 1, outcome: "timeout" as const, evidenceRef: "ev-3" },
      { tuple: TUPLE_1, probeGeneration: 1, outcome: "inconclusive" as const, evidenceRef: "ev-4" },
      { tuple: TUPLE_1, probeGeneration: 1, outcome: "failed" as const },
    ]) {
      expect(probeOutcomeEvent(bad).type).toBe("result_failed");
      expect(probeOutcomeEvent(bad).probeGeneration).toBe(1);
    }

    const probing = accept(credentialProbeTransition, createCredentialProbe(TUPLE_1), {
      type: "probe_started",
      tuple: TUPLE_1,
    }).state;
    const missingRef = accept(credentialProbeTransition, probing, {
      type: "result_isolated",
      tuple: TUPLE_1,
      probeGeneration: 1,
      evidenceRef: "",
    }).state;
    expect(missingRef).toStrictEqual({ tag: "failed", tuple: TUPLE_1, probeGeneration: 1 });
  });

  // Why: unaccepted events, future or non-positive probe generations, conflicting same-generation verdicts,
  // mismatched start tuples and incomplete tuples must be rejected rather than silently mutating the probe state.
  it("unaccepted events, future or conflicting generations and malformed tuples are rejected", () => {
    expect(() =>
      createCredentialProbe({ cliVersion: "1", adapter: "", cliDigest: "sha256:1", config: "sha256:2" }),
    ).toThrow(RangeError);
    const unprobed = createCredentialProbe(TUPLE_1);
    const resultBeforeStart: CredentialProbeEvent = {
      type: "result_isolated",
      tuple: TUPLE_1,
      probeGeneration: 1,
      evidenceRef: "ev-1",
    };
    expect(credentialProbeTransition(unprobed, resultBeforeStart)).toStrictEqual({
      ok: false,
      error: { rejected: "invalid_transition", state: unprobed, event: resultBeforeStart },
    });
    const wrongStart: CredentialProbeEvent = { type: "probe_started", tuple: TUPLE_2 };
    expect(credentialProbeTransition(unprobed, wrongStart)).toStrictEqual({
      ok: false,
      error: { rejected: "invalid_transition", state: unprobed, event: wrongStart },
    });

    const probing = accept(credentialProbeTransition, unprobed, { type: "probe_started", tuple: TUPLE_1 }).state;
    const futureGen: CredentialProbeEvent = {
      type: "result_isolated",
      tuple: TUPLE_1,
      probeGeneration: 2,
      evidenceRef: "ev-future",
    };
    expect(credentialProbeTransition(probing, futureGen)).toStrictEqual({
      ok: false,
      error: { rejected: "invalid_transition", state: probing, event: futureGen },
    });

    const isolated = accept(credentialProbeTransition, probing, {
      type: "result_isolated",
      tuple: TUPLE_1,
      probeGeneration: 1,
      evidenceRef: "ev-1",
    }).state;
    const conflicting: CredentialProbeEvent = {
      type: "result_failed",
      tuple: TUPLE_1,
      probeGeneration: 1,
      evidenceRef: "ev-conflict",
    };
    expect(credentialProbeTransition(isolated, conflicting)).toStrictEqual({
      ok: false,
      error: { rejected: "invalid_transition", state: isolated, event: conflicting },
    });
  });

  // A skipped registration may already have reserved a generation without launching its probe.
  it("a reserved generation can skip unused attempts but never return", () => {
    const start = { type: "probe_started", tuple: TUPLE_1, probeGeneration: 3 } as const;
    const probing = accept(credentialProbeTransition, createCredentialProbe(TUPLE_1), start).state;
    expect(probing.probeGeneration).toBe(3);
    const reset = accept(credentialProbeTransition, probing, { type: "material_change", tuple: TUPLE_1 }).state;
    expect(credentialProbeTransition(reset, start).ok).toBe(false);
    expect(credentialProbeTransition(reset, { ...start, probeGeneration: 2 }).ok).toBe(false);
  });
});
