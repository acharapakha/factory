import assert from "node:assert/strict";
import { test } from "node:test";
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
  image: "sha256:image-1",
  config: "sha256:cfg-1",
};
const TUPLE_2: ProbeTuple = {
  cliVersion: "1",
  adapter: "claude@1.0.0",
  image: "sha256:image-2",
  config: "sha256:cfg-1",
};

// Why: a probe records one of the three verdicts for the exact runtime tuple and probe generation it started on,
// an exact repeat of that verdict is a no-op, and material_change from any verdict resets to unprobed while
// preserving the probe generation counter so earlier results stay stale.
test("probe lifecycle reaches each verdict, treats exact repeats as no-ops, and resets to unprobed on a material change", () => {
  const initial = createCredentialProbe(TUPLE_1);
  assert.deepEqual(initial, { tag: "unprobed", tuple: TUPLE_1, probeGeneration: 0 });
  assert.equal(sameProbeTuple(TUPLE_1, { ...TUPLE_1 }), true);
  assert.equal(sameProbeTuple(TUPLE_1, TUPLE_2), false);

  const verdicts: readonly [CredentialProbeEvent, CredentialProbeState][] = [
    [
      { type: "result_isolated", tuple: TUPLE_1, probeGeneration: 1, evidenceRef: "ev-iso" },
      { tag: "isolated", tuple: TUPLE_1, probeGeneration: 1, evidenceRef: "ev-iso" },
    ],
    [
      { type: "result_readable", tuple: TUPLE_1, probeGeneration: 1, evidenceRef: "ev-read" },
      { tag: "readable_compensated", tuple: TUPLE_1, probeGeneration: 1, evidenceRef: "ev-read" },
    ],
    [
      { type: "result_failed", tuple: TUPLE_1, probeGeneration: 1, evidenceRef: "ev-fail" },
      { tag: "failed", tuple: TUPLE_1, probeGeneration: 1, evidenceRef: "ev-fail" },
    ],
  ];
  const changedTuples = [
    { ...TUPLE_1, adapter: "claude@2.0.0" },
    { ...TUPLE_1, cliVersion: "2" },
    TUPLE_2,
    { ...TUPLE_1, config: "sha256:cfg-2" },
  ];

  const probing = accept(credentialProbeTransition, initial, { type: "probe_started", tuple: TUPLE_1 }).state;
  assert.deepEqual(probing, { tag: "probing", tuple: TUPLE_1, probeGeneration: 1 });
  for (const [resultEvent, expected] of verdicts) {
    const settled = accept(credentialProbeTransition, probing, resultEvent).state;
    assert.deepEqual(settled, expected);
    // Exact repeat is a no-op.
    const repeated = accept(credentialProbeTransition, settled, resultEvent);
    assert.deepEqual(repeated, { state: settled, effects: [] });
    for (const tuple of changedTuples) {
      const reset = accept(credentialProbeTransition, settled, { type: "material_change", tuple }).state;
      assert.deepEqual(reset, { tag: "unprobed", tuple, probeGeneration: 1 });
    }
  }

  const unchanged = { type: "material_change", tuple: { ...TUPLE_1 } } as const;
  for (const state of [...verdicts.map(([, state]) => state), initial, probing]) {
    const snapshot = structuredClone(state);
    assert.deepEqual(credentialProbeTransition(state, unchanged), {
      ok: false,
      error: { rejected: "invalid_transition", state: snapshot, event: unchanged },
    });
    assert.deepEqual(state, snapshot);
  }
});

// Why: an image, adapter or config change while a probe is running starts a new tuple; returning to the original
// tuple and starting a new probe increments probeGeneration so the earlier isolated result is discarded as
// late_completion instead of approving the newer attempt.
test("a material change during a probe moves to the new tuple and discards old results as late_completion even after returning to the same tuple", () => {
  const probingOld = accept(credentialProbeTransition, createCredentialProbe(TUPLE_1), {
    type: "probe_started",
    tuple: TUPLE_1,
  }).state;
  const unprobedNew = accept(credentialProbeTransition, probingOld, { type: "material_change", tuple: TUPLE_2 }).state;
  assert.deepEqual(unprobedNew, { tag: "unprobed", tuple: TUPLE_2, probeGeneration: 1 });

  const probingNew = accept(credentialProbeTransition, unprobedNew, { type: "probe_started", tuple: TUPLE_2 }).state;
  const staleEvents: readonly CredentialProbeEvent[] = [
    { type: "result_isolated", tuple: TUPLE_1, probeGeneration: 1, evidenceRef: "ev-old" },
    { type: "result_readable", tuple: TUPLE_1, probeGeneration: 1, evidenceRef: "ev-old" },
    { type: "result_failed", tuple: TUPLE_1, probeGeneration: 1 },
  ];
  for (const current of [unprobedNew, probingNew]) {
    for (const stale of staleEvents) {
      assert.deepEqual(credentialProbeTransition(current, stale), {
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
  assert.deepEqual(credentialProbeTransition(returnedToFirst, oldIsolated), {
    ok: false,
    error: { rejected: "late_completion", state: returnedToFirst, event: oldIsolated },
  });

  const probingAgain = accept(credentialProbeTransition, returnedToFirst, {
    type: "probe_started",
    tuple: TUPLE_1,
  }).state;
  assert.deepEqual(probingAgain, { tag: "probing", tuple: TUPLE_1, probeGeneration: 2 });
  assert.deepEqual(credentialProbeTransition(probingAgain, oldIsolated), {
    ok: false,
    error: { rejected: "late_completion", state: probingAgain, event: oldIsolated },
  });

  const currentFailed = accept(credentialProbeTransition, probingAgain, {
    type: "result_failed",
    tuple: TUPLE_1,
    probeGeneration: 2,
    evidenceRef: "ev-gen-2",
  }).state;
  assert.deepEqual(currentFailed, {
    tag: "failed",
    tuple: TUPLE_1,
    probeGeneration: 2,
    evidenceRef: "ev-gen-2",
  });
});

// Why: missing evidence, timeouts and inconclusive probe runs must fail closed; an isolated or readable result
// without an evidence reference cannot authorize admission.
test("missing evidence, timeouts and inconclusive probe runs fail closed", () => {
  assert.deepEqual(
    probeOutcomeEvent({ tuple: TUPLE_1, probeGeneration: 1, outcome: "isolated", evidenceRef: "ev-1" }),
    { type: "result_isolated", tuple: TUPLE_1, probeGeneration: 1, evidenceRef: "ev-1" },
  );
  assert.deepEqual(
    probeOutcomeEvent({ tuple: TUPLE_1, probeGeneration: 2, outcome: "readable_compensated", evidenceRef: "ev-2" }),
    { type: "result_readable", tuple: TUPLE_1, probeGeneration: 2, evidenceRef: "ev-2" },
  );
  for (const bad of [
    { tuple: TUPLE_1, probeGeneration: 1, outcome: "isolated" as const },
    { tuple: TUPLE_1, probeGeneration: 1, outcome: "readable_compensated" as const, evidenceRef: "" },
    { tuple: TUPLE_1, probeGeneration: 1, outcome: "timeout" as const, evidenceRef: "ev-3" },
    { tuple: TUPLE_1, probeGeneration: 1, outcome: "inconclusive" as const, evidenceRef: "ev-4" },
    { tuple: TUPLE_1, probeGeneration: 1, outcome: "failed" as const },
  ]) {
    assert.equal(probeOutcomeEvent(bad).type, "result_failed");
    assert.equal(probeOutcomeEvent(bad).probeGeneration, 1);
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
  assert.deepEqual(missingRef, { tag: "failed", tuple: TUPLE_1, probeGeneration: 1 });
});

// Why: unaccepted events, future or non-positive probe generations, conflicting same-generation verdicts,
// mismatched start tuples and incomplete tuples must be rejected rather than silently mutating the probe state.
test("unaccepted events, future or conflicting generations and malformed tuples are rejected", () => {
  assert.throws(
    () => createCredentialProbe({ cliVersion: "1", adapter: "", image: "sha256:1", config: "sha256:2" }),
    RangeError,
  );
  const unprobed = createCredentialProbe(TUPLE_1);
  const resultBeforeStart: CredentialProbeEvent = {
    type: "result_isolated",
    tuple: TUPLE_1,
    probeGeneration: 1,
    evidenceRef: "ev-1",
  };
  assert.deepEqual(credentialProbeTransition(unprobed, resultBeforeStart), {
    ok: false,
    error: { rejected: "invalid_transition", state: unprobed, event: resultBeforeStart },
  });
  const wrongStart: CredentialProbeEvent = { type: "probe_started", tuple: TUPLE_2 };
  assert.deepEqual(credentialProbeTransition(unprobed, wrongStart), {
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
  assert.deepEqual(credentialProbeTransition(probing, futureGen), {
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
  assert.deepEqual(credentialProbeTransition(isolated, conflicting), {
    ok: false,
    error: { rejected: "invalid_transition", state: isolated, event: conflicting },
  });
});

// A skipped registration may already have reserved a generation without launching its probe.
test("a reserved generation can skip unused attempts but never return", () => {
  const start = { type: "probe_started", tuple: TUPLE_1, probeGeneration: 3 } as const;
  const probing = accept(credentialProbeTransition, createCredentialProbe(TUPLE_1), start).state;
  assert.equal(probing.probeGeneration, 3);
  const reset = accept(credentialProbeTransition, probing, { type: "material_change", tuple: TUPLE_2 }).state;
  assert.equal(credentialProbeTransition(reset, { ...start, tuple: TUPLE_2 }).ok, false);
  assert.equal(credentialProbeTransition(reset, { ...start, tuple: TUPLE_2, probeGeneration: 2 }).ok, false);
});
