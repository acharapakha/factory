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

const TUPLE_1: ProbeTuple = { adapter: "claude@1.0.0", image: "sha256:image-1", config: "sha256:cfg-1" };
const TUPLE_2: ProbeTuple = { adapter: "claude@1.0.0", image: "sha256:image-2", config: "sha256:cfg-1" };

// Why: a probe records one of the three verdicts for the exact runtime tuple it started on, and material_change
// from any verdict resets the probe to unprobed on the new tuple so the changed runtime cannot run unprobed.
test("probe lifecycle reaches each verdict and resets to unprobed on a material change", () => {
  const initial = createCredentialProbe(TUPLE_1);
  assert.deepEqual(initial, { tag: "unprobed", tuple: TUPLE_1 });
  assert.equal(sameProbeTuple(TUPLE_1, { ...TUPLE_1 }), true);
  assert.equal(sameProbeTuple(TUPLE_1, TUPLE_2), false);

  const verdicts: readonly [CredentialProbeEvent, CredentialProbeState][] = [
    [
      { type: "result_isolated", tuple: TUPLE_1, evidenceRef: "ev-iso" },
      { tag: "isolated", tuple: TUPLE_1, evidenceRef: "ev-iso" },
    ],
    [
      { type: "result_readable", tuple: TUPLE_1, evidenceRef: "ev-read" },
      { tag: "readable_compensated", tuple: TUPLE_1, evidenceRef: "ev-read" },
    ],
    [
      { type: "result_failed", tuple: TUPLE_1, evidenceRef: "ev-fail" },
      { tag: "failed", tuple: TUPLE_1, evidenceRef: "ev-fail" },
    ],
  ];

  for (const [resultEvent, expected] of verdicts) {
    const probing = accept(credentialProbeTransition, initial, { type: "probe_started", tuple: TUPLE_1 }).state;
    assert.deepEqual(probing, { tag: "probing", tuple: TUPLE_1 });
    const settled = accept(credentialProbeTransition, probing, resultEvent).state;
    assert.deepEqual(settled, expected);
    const reset = accept(credentialProbeTransition, settled, { type: "material_change", tuple: TUPLE_2 }).state;
    assert.deepEqual(reset, { tag: "unprobed", tuple: TUPLE_2 });
  }
});

// Why: an image, adapter or config change while a probe is running starts a new tuple; any late result from the
// older probe must be discarded as late_completion so stale isolated evidence cannot approve the new tuple.
test("a material change during a probe moves to the new tuple and discards old results as late_completion", () => {
  const probingOld = accept(credentialProbeTransition, createCredentialProbe(TUPLE_1), {
    type: "probe_started",
    tuple: TUPLE_1,
  }).state;
  const unprobedNew = accept(credentialProbeTransition, probingOld, { type: "material_change", tuple: TUPLE_2 }).state;
  assert.deepEqual(unprobedNew, { tag: "unprobed", tuple: TUPLE_2 });

  const probingNew = accept(credentialProbeTransition, unprobedNew, { type: "probe_started", tuple: TUPLE_2 }).state;
  const staleEvents: readonly CredentialProbeEvent[] = [
    { type: "result_isolated", tuple: TUPLE_1, evidenceRef: "ev-old" },
    { type: "result_readable", tuple: TUPLE_1, evidenceRef: "ev-old" },
    { type: "result_failed", tuple: TUPLE_1 },
  ];
  for (const current of [unprobedNew, probingNew]) {
    for (const stale of staleEvents) {
      assert.deepEqual(credentialProbeTransition(current, stale), {
        ok: false,
        error: { rejected: "late_completion", state: current, event: stale },
      });
    }
  }
});

// Why: missing evidence, timeouts and inconclusive probe runs must fail closed; an isolated or readable result
// without an evidence reference cannot authorize admission.
test("missing evidence, timeouts and inconclusive probe runs fail closed", () => {
  assert.deepEqual(probeOutcomeEvent({ tuple: TUPLE_1, outcome: "isolated", evidenceRef: "ev-1" }), {
    type: "result_isolated",
    tuple: TUPLE_1,
    evidenceRef: "ev-1",
  });
  assert.deepEqual(probeOutcomeEvent({ tuple: TUPLE_1, outcome: "readable_compensated", evidenceRef: "ev-2" }), {
    type: "result_readable",
    tuple: TUPLE_1,
    evidenceRef: "ev-2",
  });
  for (const bad of [
    { tuple: TUPLE_1, outcome: "isolated" as const },
    { tuple: TUPLE_1, outcome: "readable_compensated" as const, evidenceRef: "" },
    { tuple: TUPLE_1, outcome: "timeout" as const, evidenceRef: "ev-3" },
    { tuple: TUPLE_1, outcome: "inconclusive" as const, evidenceRef: "ev-4" },
    { tuple: TUPLE_1, outcome: "failed" as const },
  ]) {
    assert.equal(probeOutcomeEvent(bad).type, "result_failed");
  }

  const probing = accept(credentialProbeTransition, createCredentialProbe(TUPLE_1), {
    type: "probe_started",
    tuple: TUPLE_1,
  }).state;
  const missingRef = accept(credentialProbeTransition, probing, {
    type: "result_isolated",
    tuple: TUPLE_1,
    evidenceRef: "",
  }).state;
  assert.deepEqual(missingRef, { tag: "failed", tuple: TUPLE_1 });
});

// Why: unaccepted events, mismatched start tuples and incomplete tuples must be rejected rather than silently
// advancing or mutating the probe state.
test("unaccepted events and malformed tuples are rejected", () => {
  assert.throws(() => createCredentialProbe({ adapter: "", image: "sha256:1", config: "sha256:2" }), RangeError);
  const unprobed = createCredentialProbe(TUPLE_1);
  const resultBeforeStart: CredentialProbeEvent = { type: "result_isolated", tuple: TUPLE_1, evidenceRef: "ev-1" };
  assert.deepEqual(credentialProbeTransition(unprobed, resultBeforeStart), {
    ok: false,
    error: { rejected: "invalid_transition", state: unprobed, event: resultBeforeStart },
  });
  const wrongStart: CredentialProbeEvent = { type: "probe_started", tuple: TUPLE_2 };
  assert.deepEqual(credentialProbeTransition(unprobed, wrongStart), {
    ok: false,
    error: { rejected: "invalid_transition", state: unprobed, event: wrongStart },
  });
});
