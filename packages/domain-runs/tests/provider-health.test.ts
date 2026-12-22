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
  assert.equal(
    accept(providerHealthTransition, failedProbe, { type: "owner_exception_enabled" }).state.tag,
    "disabled",
  );
});

// Why: disablement must preserve outstanding self-test, behaviour, rate-limit and outage facts, and health must
// never return to healthy until the corresponding recovery proof (promoted fix, window reset, or probe + ramp) clears them.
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

  // Outage (`down` -> disabled): granting the exception while down derives down (not healthy); needs probe_succeeded + ramp_passed.
  const down = accept(providerHealthTransition, healthy, { type: "circuit_open", tuple: T1 }).state;
  const disabledDown = accept(providerHealthTransition, down, { type: "owner_exception_revoked" }).state;
  assert.equal(accept(providerHealthTransition, disabledDown, { type: "owner_exception_enabled" }).state.tag, "down");
  const disabledRecovering = accept(providerHealthTransition, disabledDown, {
    type: "probe_succeeded",
    tuple: T1,
  }).state;
  assert.equal(disabledRecovering.tag, "disabled");
  assert.equal(
    accept(providerHealthTransition, disabledRecovering, { type: "owner_exception_enabled" }).state.tag,
    "recovering",
  );
  const disabledRamped = accept(providerHealthTransition, disabledRecovering, { type: "ramp_passed", tuple: T1 }).state;
  assert.equal(disabledRamped.tag, "disabled");
  assert.equal(
    accept(providerHealthTransition, disabledRamped, { type: "owner_exception_enabled" }).state.tag,
    "healthy",
  );

  // Rate limit (`rate_limited` -> disabled): granting the exception before window_reset derives rate_limited (not healthy).
  const limited = accept(providerHealthTransition, healthy, { type: "limit_burst", tuple: T1 }).state;
  const disabledLimited = accept(providerHealthTransition, limited, { type: "owner_exception_revoked" }).state;
  assert.equal(
    accept(providerHealthTransition, disabledLimited, { type: "owner_exception_enabled" }).state.tag,
    "rate_limited",
  );
  const disabledReset = accept(providerHealthTransition, disabledLimited, { type: "window_reset", tuple: T1 }).state;
  assert.equal(
    accept(providerHealthTransition, disabledReset, { type: "owner_exception_enabled" }).state.tag,
    "healthy",
  );

  // Behaviour drift (`degraded_behaviour` -> disabled): needs fix_or_pin_promoted_evals_passed before healthy.
  const drifted = accept(providerHealthTransition, healthy, { type: "drift_correlated", tuple: T1 }).state;
  const disabledDrifted = accept(providerHealthTransition, drifted, { type: "owner_exception_revoked" }).state;
  assert.equal(
    accept(providerHealthTransition, disabledDrifted, { type: "owner_exception_enabled" }).state.tag,
    "degraded_behaviour",
  );
  const disabledEvalFixed = accept(providerHealthTransition, disabledDrifted, {
    type: "fix_or_pin_promoted_evals_passed",
    tuple: T1,
  }).state;
  assert.equal(
    accept(providerHealthTransition, disabledEvalFixed, { type: "owner_exception_enabled" }).state.tag,
    "healthy",
  );

  // Incompatibility (`degraded_incompatible` -> disabled): cred_probe_passed alone derives degraded_incompatible until self-test passes.
  const incompatible = accept(providerHealthTransition, healthy, {
    type: "cli_changed_self_test_failed",
    tuple: T1,
  }).state;
  const disabledIncompatible = accept(providerHealthTransition, incompatible, {
    type: "cred_probe_failed",
    tuple: T1,
  }).state;
  assert.equal(
    accept(providerHealthTransition, disabledIncompatible, {
      type: "cred_probe_passed",
      tuple: T1,
      probe: "isolated",
    }).state.tag,
    "degraded_incompatible",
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

// Why: walking every ordered sequence of up to five events (plus safety-critical batches) guards the four
// orthogonal health invariants: failed probes need a later successful probe, revoked exceptions return only via
// a new owner grant, live sessions are always fenced or contained when a revocation or failure applies, and open
// rate limits end only through window_reset.
test("exhaustive sequences up to five events preserve probe, exception, fencing and limit invariants", () => {
  const alphabet: readonly { readonly label: string; readonly event: ProviderHealthEvent }[] = [
    {
      label: "self_test_pass(readable,snap=true)",
      event: {
        type: "self_test_and_probe_passed",
        tuple: T1,
        probe: "readable_compensated",
        exceptionEnabled: true,
      },
    },
    { label: "cred_fail(failed)", event: { type: "cred_probe_failed", tuple: T1, probe: "failed" } },
    {
      label: "cred_fail(readable)",
      event: { type: "cred_probe_failed", tuple: T1, probe: "readable_compensated" },
    },
    { label: "cred_pass(isolated)", event: { type: "cred_probe_passed", tuple: T1, probe: "isolated" } },
    {
      label: "cred_pass(readable)",
      event: { type: "cred_probe_passed", tuple: T1, probe: "readable_compensated" },
    },
    { label: "exc_enable", event: { type: "owner_exception_enabled" } },
    { label: "exc_revoke(live=false)", event: { type: "owner_exception_revoked", live: false } },
    { label: "exc_revoke(live=true)", event: { type: "owner_exception_revoked", live: true } },
    { label: "limit_burst", event: { type: "limit_burst", tuple: T1 } },
    { label: "sustained_errors", event: { type: "sustained_errors", tuple: T1 } },
    { label: "probe_ok", event: { type: "probe_succeeded", tuple: T1 } },
    { label: "ramp_passed", event: { type: "ramp_passed", tuple: T1 } },
    { label: "window_reset", event: { type: "window_reset", tuple: T1 } },
  ];

  interface Shadow {
    readonly probeFailedUnresolved: boolean;
    readonly probeVerdict: "unprobed" | "isolated" | "readable_compensated" | "failed";
    readonly exceptionLive: boolean;
    readonly exceptionRevoked: boolean;
    readonly liveSessionOpen: boolean;
    readonly liveSessionReliesOnException: boolean;
    readonly limitOpen: boolean;
  }

  const violations = new Map<string, string>();
  const recordViolation = (rule: string, detail: string): void => {
    if (!violations.has(rule)) violations.set(rule, detail);
  };

  function advanceShadow(
    shadow: Shadow,
    event: ProviderHealthEvent,
    nextState: ProviderHealthState,
    effects: readonly { readonly type: string }[],
    trace: string,
  ): Shadow {
    let probeFailedUnresolved = shadow.probeFailedUnresolved;
    let probeVerdict = shadow.probeVerdict;
    let exceptionLive = shadow.exceptionLive;
    let exceptionRevoked = shadow.exceptionRevoked;
    let limitOpen = shadow.limitOpen;

    switch (event.type) {
      case "self_test_and_probe_passed":
        probeFailedUnresolved = event.probe === "failed";
        probeVerdict = event.probe;
        break;
      case "cred_probe_failed":
        if ((event.probe ?? "failed") === "failed") {
          probeFailedUnresolved = true;
          probeVerdict = "failed";
        } else {
          if (!probeFailedUnresolved) probeVerdict = "readable_compensated";
          exceptionLive = false;
        }
        break;
      case "cred_probe_passed":
        probeFailedUnresolved = false;
        probeVerdict = event.probe;
        break;
      case "owner_exception_revoked":
        exceptionLive = false;
        exceptionRevoked = true;
        break;
      case "owner_exception_enabled":
        exceptionLive = true;
        exceptionRevoked = false;
        break;
      case "limit_burst":
        limitOpen = true;
        break;
      case "window_reset":
        limitOpen = false;
        break;
      default:
        break;
    }

    const emittedContain = effects.some((ef) => ef.type === "contain_provider");
    const emittedFence = effects.some((ef) => ef.type === "fence_affected_runs");

    // Rule 1: healthy needs a successful current probe, or readable evidence with a live exception;
    // a failed probe is cleared only by a later successful one.
    if (probeFailedUnresolved && nextState.tag === "healthy") {
      recordViolation("Rule 1 (failed probe lifted without successful probe)", trace);
    }
    if (nextState.tag === "healthy") {
      const eligible = probeVerdict === "isolated" || (probeVerdict === "readable_compensated" && exceptionLive);
      if (!eligible) recordViolation("Rule 1 (healthy without eligible probe)", trace);
    }

    // Rule 2: a revoked exception comes back only through a new owner grant, never through a late completion.
    if (exceptionRevoked && nextState.tag !== "unregistered" && nextState.exceptionEnabled) {
      recordViolation("Rule 2 (revoked exception resurrected)", trace);
    }

    // Rule 3: every live session is fenced/contained once a revocation or failure applies to it, whatever came before.
    if (
      event.type === "cred_probe_failed" &&
      (event.probe ?? "failed") === "failed" &&
      shadow.liveSessionOpen &&
      !emittedContain
    ) {
      recordViolation("Rule 3 (live session not contained on failure)", trace);
    }
    if (
      event.type === "owner_exception_revoked" &&
      event.live === true &&
      shadow.liveSessionOpen &&
      shadow.liveSessionReliesOnException &&
      !emittedFence
    ) {
      recordViolation("Rule 3 (live session not fenced on live revocation)", trace);
    }

    // Rule 4: an open limit ends only through its own reset.
    if (limitOpen && nextState.tag === "healthy") {
      recordViolation("Rule 4 (open limit forgotten before window_reset)", trace);
    }

    let liveSessionOpen = shadow.liveSessionOpen;
    let liveSessionReliesOnException = shadow.liveSessionReliesOnException;
    if (emittedContain || emittedFence) {
      liveSessionOpen = false;
      liveSessionReliesOnException = false;
    }
    if (nextState.tag === "healthy") {
      liveSessionOpen = true;
      liveSessionReliesOnException = probeVerdict === "readable_compensated";
    }

    return {
      probeFailedUnresolved,
      probeVerdict,
      exceptionLive,
      exceptionRevoked,
      liveSessionOpen,
      liveSessionReliesOnException,
      limitOpen,
    };
  }

  let visitedSteps = 0;
  function walk(state: ProviderHealthState, shadow: Shadow, depth: number, path: readonly string[]): void {
    if (depth === 5) return;
    for (const item of alphabet) {
      const step = providerHealthTransition(state, item.event);
      if (!step.ok) continue;
      visitedSteps++;
      const nextPath = [...path, item.label];
      const nextShadow = advanceShadow(shadow, item.event, step.value.state, step.value.effects, nextPath.join(" -> "));
      walk(step.value.state, nextShadow, depth + 1, nextPath);
    }
  }

  const unverified = accept(providerHealthTransition, createProviderHealth(PROVIDER, MACHINE), {
    type: "adapter_registered",
    tuple: T1,
    exceptionEnabled: true,
  }).state;
  const healthyReadable = accept(providerHealthTransition, unverified, {
    type: "self_test_and_probe_passed",
    tuple: T1,
    probe: "readable_compensated",
    exceptionEnabled: true,
  }).state;
  const rateLimitedReadable = accept(providerHealthTransition, healthyReadable, {
    type: "limit_burst",
    tuple: T1,
  }).state;

  const starts: readonly { readonly name: string; readonly state: ProviderHealthState; readonly shadow: Shadow }[] = [
    {
      name: "unverified(exc=true)",
      state: unverified,
      shadow: {
        probeFailedUnresolved: false,
        probeVerdict: "unprobed",
        exceptionLive: true,
        exceptionRevoked: false,
        liveSessionOpen: false,
        liveSessionReliesOnException: false,
        limitOpen: false,
      },
    },
    {
      name: "healthy(readable)",
      state: healthyReadable,
      shadow: {
        probeFailedUnresolved: false,
        probeVerdict: "readable_compensated",
        exceptionLive: true,
        exceptionRevoked: false,
        liveSessionOpen: true,
        liveSessionReliesOnException: true,
        limitOpen: false,
      },
    },
    {
      name: "rate_limited(readable)",
      state: rateLimitedReadable,
      shadow: {
        probeFailedUnresolved: false,
        probeVerdict: "readable_compensated",
        exceptionLive: true,
        exceptionRevoked: false,
        liveSessionOpen: true,
        liveSessionReliesOnException: true,
        limitOpen: true,
      },
    },
  ];

  for (const start of starts) {
    walk(start.state, start.shadow, 0, [start.name]);
  }
  assert.ok(visitedSteps > 1000, `expected broad sequence walk, got ${visitedSteps} steps`);

  // Rule 2 batch check: neither completion-then-revoke nor enable-then-revoke may resurrect a revoked exception.
  const completionBatch = applyProviderHealthEvents(unverified, [
    { type: "self_test_and_probe_passed", tuple: T1, probe: "readable_compensated", exceptionEnabled: true },
    { type: "owner_exception_revoked", live: false },
  ]);
  if (!completionBatch.ok || completionBatch.value.state.tag === "unregistered") {
    recordViolation("Rule 2 (batch completion+revoke rejected)", JSON.stringify(completionBatch));
  } else if (completionBatch.value.state.tag === "healthy" || completionBatch.value.state.exceptionEnabled) {
    recordViolation("Rule 2 (batch completion+revoke resurrected exception)", completionBatch.value.state.tag);
  }

  const enableThenRevoke = applyProviderHealthEvents(
    accept(providerHealthTransition, healthyReadable, { type: "owner_exception_revoked", live: false }).state,
    [{ type: "owner_exception_enabled" }, { type: "owner_exception_revoked", live: false }],
  );
  if (!enableThenRevoke.ok || enableThenRevoke.value.state.tag === "unregistered") {
    recordViolation("Rule 2 (batch enable+revoke rejected)", JSON.stringify(enableThenRevoke));
  } else if (enableThenRevoke.value.state.tag === "healthy" || enableThenRevoke.value.state.exceptionEnabled) {
    recordViolation("Rule 2 (batch enable+revoke resurrected exception)", enableThenRevoke.value.state.tag);
  }

  assert.deepEqual([...violations.entries()], []);
});
