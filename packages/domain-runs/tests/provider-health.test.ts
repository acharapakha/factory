import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyProviderHealthEvents,
  createProviderHealth,
  type ProbeTuple,
  type ProviderHealthEvent,
  type ProviderHealthState,
  providerHealthTransition,
} from "../src/index.ts";
import { accept } from "./fixtures.ts";

const PROVIDER = "claude";
const MACHINE = "host-1";
const T1: ProbeTuple = { adapter: "claude@1.0.0", image: "sha256:img-1", config: "sha256:cfg-1" };
const T2: ProbeTuple = { adapter: "claude@1.0.1", image: "sha256:img-2", config: "sha256:cfg-1" };

/** Builds each of the eight registered states, parameterized by probe mode (`isolated` or `readable_compensated`). */
function registeredStates(mode: "isolated" | "readable_compensated"): readonly ProviderHealthState[] {
  const unverified = accept(providerHealthTransition, createProviderHealth(PROVIDER, MACHINE), {
    type: "adapter_registered",
    tuple: T1,
    exceptionEnabled: mode === "readable_compensated",
  }).state;
  if (unverified.tag !== "unverified") throw new Error(`expected unverified, got ${unverified.tag}`);
  const unverifiedWithMode: ProviderHealthState =
    mode === "readable_compensated" ? { ...unverified, probe: "readable_compensated" } : unverified;
  const healthy = accept(providerHealthTransition, unverified, {
    type: "self_test_and_probe_passed",
    tuple: T1,
    probe: mode,
    exceptionEnabled: mode === "readable_compensated",
  }).state;
  const degradedIncompatible = accept(providerHealthTransition, healthy, {
    type: "cli_changed_self_test_failed",
    tuple: T1,
  }).state;
  const degradedBehaviour = accept(providerHealthTransition, healthy, {
    type: "drift_correlated",
    tuple: T1,
  }).state;
  const rateLimited = accept(providerHealthTransition, healthy, { type: "limit_burst", tuple: T1 }).state;
  const down = accept(providerHealthTransition, healthy, { type: "circuit_open", tuple: T1 }).state;
  const recovering = accept(providerHealthTransition, down, { type: "probe_succeeded", tuple: T1 }).state;
  const disabled = accept(providerHealthTransition, healthy, { type: "cred_probe_failed", tuple: T1 }).state;
  return [
    unverifiedWithMode,
    healthy,
    degradedIncompatible,
    degradedBehaviour,
    rateLimited,
    down,
    recovering,
    disabled,
  ];
}

// Why: credential probe failure and promoted-image probe failure must disable the adapter immediately from every
// registered state, withdrawing selection and triggering containment once, without repeating containment when already disabled.
test("probe failures disable every registered state immediately and do not repeat containment when repeated", () => {
  const states = registeredStates("isolated");
  assert.equal(states.length, 8);
  for (const state of states) {
    for (const event of [
      { type: "cred_probe_failed", tuple: T1 },
      { type: "image_promoted_probe_failed", tuple: T1 },
    ] as const) {
      const next = accept(providerHealthTransition, state, event);
      assert.equal(next.state.tag, "disabled", `${state.tag} × ${event.type}`);
      if (state.tag === "disabled") {
        assert.deepEqual(next.effects, [], `repeat ${event.type} in disabled`);
      } else {
        assert.deepEqual(
          next.effects,
          [
            { type: "withdraw_selection", provider: PROVIDER, machineId: MACHINE },
            { type: "contain_provider", provider: PROVIDER, machineId: MACHINE, reason: "contained" },
          ],
          `${state.tag} × ${event.type} effects`,
        );
      }
    }
  }
});

// Why: revoking the owner exception must disable every registered state that relies on readable_compensated evidence
// (and fence affected runs on an explicit live revocation), while leaving isolated mode untouched.
test("owner_exception_revoked disables every state relying on the exception, fences on live revocation, and leaves isolated mode alone", () => {
  for (const state of registeredStates("readable_compensated")) {
    const next = accept(providerHealthTransition, state, { type: "owner_exception_revoked", live: true });
    assert.equal(next.state.tag, "disabled", `readable ${state.tag}`);
    if (state.tag === "disabled") {
      assert.deepEqual(next.effects, []);
    } else {
      assert.deepEqual(next.effects, [
        { type: "withdraw_selection", provider: PROVIDER, machineId: MACHINE },
        { type: "fence_affected_runs", provider: PROVIDER, machineId: MACHINE, reason: "revoked" },
      ]);
      const settingOnly = accept(providerHealthTransition, state, { type: "owner_exception_revoked", live: false });
      assert.deepEqual(settingOnly.effects, [{ type: "withdraw_selection", provider: PROVIDER, machineId: MACHINE }]);
    }
  }

  for (const state of registeredStates("isolated")) {
    const next = accept(providerHealthTransition, state, { type: "owner_exception_revoked", live: true });
    assert.equal(next.state.tag, state.tag, `isolated ${state.tag} untouched`);
    assert.deepEqual(next.effects, [], `isolated ${state.tag} emits no withdrawal`);
  }
});

// Why: readable evidence without the effective grant must enter disabled from unverified rather than healthy, and
// the grant must never lift failed probe evidence.
test("readable evidence without the grant enters disabled, and the grant cannot lift failed evidence", () => {
  const unverified = accept(providerHealthTransition, createProviderHealth(PROVIDER, MACHINE), {
    type: "adapter_registered",
    tuple: T1,
  }).state;
  const blocked = accept(providerHealthTransition, unverified, {
    type: "self_test_and_probe_passed",
    tuple: T1,
    probe: "readable_compensated",
    exceptionEnabled: false,
  });
  assert.equal(blocked.state.tag, "disabled");
  assert.deepEqual(blocked.effects, [{ type: "withdraw_selection", provider: PROVIDER, machineId: MACHINE }]);
  const lifted = accept(providerHealthTransition, blocked.state, { type: "owner_exception_enabled" });
  assert.equal(lifted.state.tag, "healthy");

  const failedProbe = accept(providerHealthTransition, unverified, {
    type: "cred_probe_failed",
    tuple: T1,
    probe: "failed",
  }).state;
  assert.equal(providerHealthTransition(failedProbe, { type: "owner_exception_enabled" }).ok, false);
});

// Why: disablement must preserve outstanding self-test, behaviour, rate-limit and outage facts, and refuse
// re-enabling until the corresponding recovery proof (promoted fix, window reset, or probe + ramp) has cleared them.
test("outstanding outage, window and degradation facts survive disablement and require recovery proof before re-enabling", () => {
  const unverified = accept(providerHealthTransition, createProviderHealth(PROVIDER, MACHINE), {
    type: "adapter_registered",
    tuple: T1,
    exceptionEnabled: true,
  }).state;
  const healthy = accept(providerHealthTransition, unverified, {
    type: "self_test_and_probe_passed",
    tuple: T1,
    probe: "readable_compensated",
    exceptionEnabled: true,
  }).state;

  // Outage (`down` -> disabled): needs both `probe_succeeded` and `ramp_passed` before `owner_exception_enabled`.
  const down = accept(providerHealthTransition, healthy, { type: "circuit_open", tuple: T1 }).state;
  const disabledDown = accept(providerHealthTransition, down, { type: "owner_exception_revoked" }).state;
  assert.equal(providerHealthTransition(disabledDown, { type: "owner_exception_enabled" }).ok, false);
  const disabledRecovering = accept(providerHealthTransition, disabledDown, {
    type: "probe_succeeded",
    tuple: T1,
  }).state;
  assert.equal(disabledRecovering.tag, "disabled");
  assert.equal(providerHealthTransition(disabledRecovering, { type: "owner_exception_enabled" }).ok, false);
  const disabledRamped = accept(providerHealthTransition, disabledRecovering, { type: "ramp_passed", tuple: T1 }).state;
  assert.equal(disabledRamped.tag, "disabled");
  assert.equal(
    accept(providerHealthTransition, disabledRamped, { type: "owner_exception_enabled" }).state.tag,
    "healthy",
  );

  // Rate limit (`rate_limited` -> disabled): needs `window_reset` before re-enabling.
  const limited = accept(providerHealthTransition, healthy, { type: "limit_burst", tuple: T1 }).state;
  const disabledLimited = accept(providerHealthTransition, limited, { type: "owner_exception_revoked" }).state;
  assert.equal(providerHealthTransition(disabledLimited, { type: "owner_exception_enabled" }).ok, false);
  const disabledReset = accept(providerHealthTransition, disabledLimited, { type: "window_reset", tuple: T1 }).state;
  assert.equal(
    accept(providerHealthTransition, disabledReset, { type: "owner_exception_enabled" }).state.tag,
    "healthy",
  );

  // Behaviour drift (`degraded_behaviour` -> disabled): needs `fix_or_pin_promoted_evals_passed` before re-enabling.
  const drifted = accept(providerHealthTransition, healthy, { type: "drift_correlated", tuple: T1 }).state;
  const disabledDrifted = accept(providerHealthTransition, drifted, { type: "owner_exception_revoked" }).state;
  assert.equal(providerHealthTransition(disabledDrifted, { type: "owner_exception_enabled" }).ok, false);
  const disabledEvalFixed = accept(providerHealthTransition, disabledDrifted, {
    type: "fix_or_pin_promoted_evals_passed",
    tuple: T1,
  }).state;
  assert.equal(
    accept(providerHealthTransition, disabledEvalFixed, { type: "owner_exception_enabled" }).state.tag,
    "healthy",
  );

  // Incompatibility (`degraded_incompatible` -> disabled): needs `adapter_or_pin_promoted_self_test_passed` before re-enabling.
  const incompatible = accept(providerHealthTransition, healthy, {
    type: "cli_changed_self_test_failed",
    tuple: T1,
  }).state;
  const disabledIncompatible = accept(providerHealthTransition, incompatible, {
    type: "cred_probe_failed",
    tuple: T1,
  }).state;
  assert.equal(
    providerHealthTransition(disabledIncompatible, { type: "cred_probe_passed", tuple: T1, probe: "isolated" }).ok,
    false,
  );
  const disabledSelfTested = accept(providerHealthTransition, disabledIncompatible, {
    type: "adapter_or_pin_promoted_self_test_passed",
    tuple: T1,
  }).state;
  assert.equal(
    accept(providerHealthTransition, disabledSelfTested, {
      type: "cred_probe_passed",
      tuple: T1,
      probe: "isolated",
    }).state.tag,
    "healthy",
  );
});

// Why: effective revocation must run before any window reset or ramp completion in the same evaluation batch, so a
// revoked binding never enters healthy even momentarily when a window resets or a ramp completes.
test("applyProviderHealthEvents applies effective revocation before reset or ramp events", () => {
  const unverified = accept(providerHealthTransition, createProviderHealth(PROVIDER, MACHINE), {
    type: "adapter_registered",
    tuple: T1,
    exceptionEnabled: true,
  }).state;
  const healthy = accept(providerHealthTransition, unverified, {
    type: "self_test_and_probe_passed",
    tuple: T1,
    probe: "readable_compensated",
    exceptionEnabled: true,
  }).state;
  const recovering = accept(
    providerHealthTransition,
    accept(providerHealthTransition, healthy, { type: "circuit_open", tuple: T1 }).state,
    { type: "probe_succeeded", tuple: T1 },
  ).state;

  const result = applyProviderHealthEvents(recovering, [
    { type: "ramp_passed", tuple: T1 },
    { type: "owner_exception_revoked", live: false },
  ]);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.value.state.tag, "disabled");
  assert.deepEqual(result.value.effects, [{ type: "withdraw_selection", provider: PROVIDER, machineId: MACHINE }]);
});

// Why: registering a new tuple starts unverified and discards stale completions from the superseded tuple as
// late_completion, while re-registering the same tuple does not wipe existing health or disablement state.
test("a new tuple starts unverified and ignores stale completions as late_completion", () => {
  const unverified1 = accept(providerHealthTransition, createProviderHealth(PROVIDER, MACHINE), {
    type: "adapter_registered",
    tuple: T1,
  }).state;
  const disabled1 = accept(providerHealthTransition, unverified1, { type: "cred_probe_failed", tuple: T1 }).state;
  assert.equal(providerHealthTransition(disabled1, { type: "adapter_registered", tuple: T1 }).ok, false);

  const unverified2 = accept(providerHealthTransition, disabled1, { type: "adapter_registered", tuple: T2 }).state;
  assert.equal(unverified2.tag, "unverified");

  const staleEvents: readonly ProviderHealthEvent[] = [
    { type: "self_test_and_probe_passed", tuple: T1, probe: "isolated" },
    { type: "cred_probe_failed", tuple: T1 },
    { type: "image_promoted_probe_failed", tuple: T1 },
    { type: "self_test_failed", tuple: T1 },
  ];
  for (const stale of staleEvents) {
    assert.deepEqual(providerHealthTransition(unverified2, stale), {
      ok: false,
      error: { rejected: "late_completion", state: unverified2, event: stale },
    });
  }
});
