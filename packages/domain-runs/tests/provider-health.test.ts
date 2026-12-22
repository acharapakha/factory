import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyProviderHealthEvents,
  createProviderHealth,
  type ProbeTuple,
  type ProviderHealthEvent,
  type ProviderHealthState,
  providerHealthTransition,
  sameProbeTuple,
} from "../src/index.ts";
import { accept } from "./fixtures.ts";

const PROVIDER = "claude";
const MACHINE = "host-1";
const T1: ProbeTuple = { adapter: "claude@1.0.0", image: "sha256:img-1", config: "sha256:cfg-1" };
const T2: ProbeTuple = { adapter: "claude@1.0.1", image: "sha256:img-2", config: "sha256:cfg-1" };
const T0: ProbeTuple = { adapter: "claude@0.9.0", image: "sha256:img-0", config: "sha256:cfg-0" };

/** Builds each of the eight registered states, parameterized by probe mode (`isolated` or `readable_compensated`). */
function registeredStates(mode: "isolated" | "readable_compensated"): readonly ProviderHealthState[] {
  const unverified = accept(providerHealthTransition, createProviderHealth(PROVIDER, MACHINE), {
    type: "adapter_registered",
    tuple: T1,
    exceptionEnabled: mode === "readable_compensated",
    authRevision: mode === "readable_compensated" ? 1 : 0,
  }).state;
  const unverifiedWithMode =
    mode === "readable_compensated"
      ? accept(providerHealthTransition, unverified, {
          type: "cred_probe_passed",
          tuple: T1,
          probe: "readable_compensated",
          probeGeneration: 1,
        }).state
      : unverified;
  const healthy = accept(providerHealthTransition, unverified, {
    type: "self_test_and_probe_passed",
    tuple: T1,
    probe: mode,
    probeGeneration: 1,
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
  const rateLimited = accept(providerHealthTransition, healthy, {
    type: "limit_burst",
    tuple: T1,
    windowGeneration: 1,
  }).state;
  const down = accept(providerHealthTransition, healthy, { type: "circuit_open", tuple: T1 }).state;
  const recovering = accept(providerHealthTransition, down, { type: "probe_succeeded", tuple: T1 }).state;
  const disabled = accept(providerHealthTransition, healthy, {
    type: "cred_probe_failed",
    tuple: T1,
    probeGeneration: 2,
  }).state;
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
// registered state, withdrawing selection and triggering containment once, without repeating containment when repeated.
test("probe failures disable every registered state immediately and do not repeat containment when repeated", () => {
  const states = registeredStates("isolated");
  assert.equal(states.length, 8);
  for (const state of states) {
    const gen = state.tag === "disabled" ? 3 : 2;
    for (const event of [
      { type: "cred_probe_failed", tuple: T1, probeGeneration: gen },
      { type: "image_promoted_probe_failed", tuple: T1, probeGeneration: gen },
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
      // Exact repeat at the same generation is a no-op with zero effects.
      const exactRepeat = accept(providerHealthTransition, next.state, event);
      assert.deepEqual(exactRepeat, { state: next.state, effects: [] });
    }
  }
});

// Why: revoking the owner exception must disable every registered state that relies on readable_compensated evidence
// (and fence affected runs on an explicit live revocation), while leaving isolated mode untouched.
test("owner_exception_revoked disables every state relying on the exception, fences on live revocation, and leaves isolated mode alone", () => {
  for (const state of registeredStates("readable_compensated")) {
    const next = accept(providerHealthTransition, state, {
      type: "owner_exception_revoked",
      authRevision: 2,
      live: true,
    });
    assert.equal(next.state.tag, "disabled", `readable ${state.tag}`);
    if (state.tag === "disabled") {
      assert.deepEqual(next.effects, []);
    } else {
      assert.deepEqual(next.effects, [
        { type: "withdraw_selection", provider: PROVIDER, machineId: MACHINE },
        { type: "fence_affected_runs", provider: PROVIDER, machineId: MACHINE, reason: "revoked" },
      ]);
      const settingOnly = accept(providerHealthTransition, state, {
        type: "owner_exception_revoked",
        authRevision: 2,
        live: false,
      });
      assert.deepEqual(settingOnly.effects, [{ type: "withdraw_selection", provider: PROVIDER, machineId: MACHINE }]);
    }
  }

  for (const state of registeredStates("isolated")) {
    const next = accept(providerHealthTransition, state, {
      type: "owner_exception_revoked",
      authRevision: 2,
      live: true,
    });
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
    probeGeneration: 1,
    exceptionEnabled: false,
  });
  assert.equal(blocked.state.tag, "disabled");
  assert.deepEqual(blocked.effects, [{ type: "withdraw_selection", provider: PROVIDER, machineId: MACHINE }]);
  const lifted = accept(providerHealthTransition, blocked.state, {
    type: "owner_exception_enabled",
    authRevision: 1,
  });
  assert.equal(lifted.state.tag, "healthy");

  const failedProbe = accept(providerHealthTransition, unverified, {
    type: "cred_probe_failed",
    tuple: T1,
    probe: "failed",
    probeGeneration: 1,
  }).state;
  assert.equal(
    accept(providerHealthTransition, failedProbe, { type: "owner_exception_enabled", authRevision: 1 }).state.tag,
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
    authRevision: 1,
  }).state;
  const healthy = accept(providerHealthTransition, unverified, {
    type: "self_test_and_probe_passed",
    tuple: T1,
    probe: "readable_compensated",
    probeGeneration: 1,
    exceptionEnabled: true,
  }).state;

  // Outage (`down` -> disabled): granting the exception while down derives down (not healthy); needs probe_succeeded + ramp_passed.
  const down = accept(providerHealthTransition, healthy, { type: "circuit_open", tuple: T1 }).state;
  const disabledDown = accept(providerHealthTransition, down, {
    type: "owner_exception_revoked",
    authRevision: 2,
  }).state;
  assert.equal(
    accept(providerHealthTransition, disabledDown, { type: "owner_exception_enabled", authRevision: 3 }).state.tag,
    "down",
  );
  const disabledRecovering = accept(providerHealthTransition, disabledDown, {
    type: "probe_succeeded",
    tuple: T1,
  }).state;
  assert.equal(disabledRecovering.tag, "disabled");
  assert.equal(
    accept(providerHealthTransition, disabledRecovering, { type: "owner_exception_enabled", authRevision: 3 }).state
      .tag,
    "recovering",
  );
  const disabledRamped = accept(providerHealthTransition, disabledRecovering, { type: "ramp_passed", tuple: T1 }).state;
  assert.equal(disabledRamped.tag, "disabled");
  assert.equal(
    accept(providerHealthTransition, disabledRamped, { type: "owner_exception_enabled", authRevision: 3 }).state.tag,
    "healthy",
  );

  // Rate limit (`rate_limited` -> disabled): granting the exception before window_reset derives rate_limited (not healthy).
  const limited = accept(providerHealthTransition, healthy, {
    type: "limit_burst",
    tuple: T1,
    windowGeneration: 1,
  }).state;
  const disabledLimited = accept(providerHealthTransition, limited, {
    type: "owner_exception_revoked",
    authRevision: 2,
  }).state;
  assert.equal(
    accept(providerHealthTransition, disabledLimited, { type: "owner_exception_enabled", authRevision: 3 }).state.tag,
    "rate_limited",
  );
  const disabledReset = accept(providerHealthTransition, disabledLimited, {
    type: "window_reset",
    tuple: T1,
    windowGeneration: 1,
  }).state;
  assert.equal(
    accept(providerHealthTransition, disabledReset, { type: "owner_exception_enabled", authRevision: 3 }).state.tag,
    "healthy",
  );

  // Behaviour drift (`degraded_behaviour` -> disabled): needs fix_or_pin_promoted_evals_passed before healthy.
  const drifted = accept(providerHealthTransition, healthy, { type: "drift_correlated", tuple: T1 }).state;
  const disabledDrifted = accept(providerHealthTransition, drifted, {
    type: "owner_exception_revoked",
    authRevision: 2,
  }).state;
  assert.equal(
    accept(providerHealthTransition, disabledDrifted, { type: "owner_exception_enabled", authRevision: 3 }).state.tag,
    "degraded_behaviour",
  );
  const disabledEvalFixed = accept(providerHealthTransition, disabledDrifted, {
    type: "fix_or_pin_promoted_evals_passed",
    tuple: T1,
  }).state;
  assert.equal(
    accept(providerHealthTransition, disabledEvalFixed, { type: "owner_exception_enabled", authRevision: 3 }).state.tag,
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
    probeGeneration: 2,
  }).state;
  assert.equal(
    accept(providerHealthTransition, disabledIncompatible, {
      type: "cred_probe_passed",
      tuple: T1,
      probe: "isolated",
      probeGeneration: 3,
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
      probeGeneration: 3,
    }).state.tag,
    "healthy",
  );
});

// Why: effective revocation must run before any window reset or ramp completion in the same evaluation batch,
// stale events in a batch are dropped first without losing fencing, and any remaining invalid event rolls the
// entire batch back so nothing is marked done.
test("applyProviderHealthEvents applies effective revocation before reset or ramp events, drops stale events, and fails atomically", () => {
  const unverified = accept(providerHealthTransition, createProviderHealth(PROVIDER, MACHINE), {
    type: "adapter_registered",
    tuple: T1,
    exceptionEnabled: true,
    authRevision: 1,
  }).state;
  const healthy = accept(providerHealthTransition, unverified, {
    type: "self_test_and_probe_passed",
    tuple: T1,
    probe: "readable_compensated",
    probeGeneration: 1,
    exceptionEnabled: true,
  }).state;
  const recovering = accept(
    providerHealthTransition,
    accept(providerHealthTransition, healthy, { type: "circuit_open", tuple: T1 }).state,
    { type: "probe_succeeded", tuple: T1 },
  ).state;

  const result = applyProviderHealthEvents(recovering, [
    { type: "ramp_passed", tuple: T1 },
    { type: "owner_exception_revoked", authRevision: 2, live: false },
  ]);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.value.state.tag, "disabled");
  assert.deepEqual(result.value.effects, [{ type: "withdraw_selection", provider: PROVIDER, machineId: MACHINE }]);

  // Live revocation batched with an old-tuple probe completion drops the stale completion and still emits fencing.
  const withStale = applyProviderHealthEvents(healthy, [
    { type: "owner_exception_revoked", authRevision: 2, live: true },
    { type: "cred_probe_passed", tuple: T0, probe: "isolated", probeGeneration: 1 },
  ]);
  assert.equal(withStale.ok, true);
  if (!withStale.ok) return;
  assert.equal(withStale.value.state.tag, "disabled");
  assert.deepEqual(withStale.value.effects, [
    { type: "withdraw_selection", provider: PROVIDER, machineId: MACHINE },
    { type: "fence_affected_runs", provider: PROVIDER, machineId: MACHINE, reason: "revoked" },
  ]);

  // Live revocation batched with an invalid event rejects atomically with the untouched starting state so a retry still fences.
  const atomicReject = applyProviderHealthEvents(healthy, [
    { type: "owner_exception_revoked", authRevision: 2, live: true },
    { type: "ramp_passed", tuple: T1 },
  ]);
  assert.equal(atomicReject.ok, false);
  if (atomicReject.ok) return;
  assert.equal(atomicReject.error.rejected, "invalid_transition");
  assert.deepEqual(atomicReject.error.state, healthy);
  const retryRevoke = accept(providerHealthTransition, atomicReject.error.state, {
    type: "owner_exception_revoked",
    authRevision: 2,
    live: true,
  });
  assert.deepEqual(retryRevoke.effects, [
    { type: "withdraw_selection", provider: PROVIDER, machineId: MACHINE },
    { type: "fence_affected_runs", provider: PROVIDER, machineId: MACHINE, reason: "revoked" },
  ]);
});

// Why: registering a new tuple starts unverified and discards stale completions from the superseded tuple as
// late_completion, while re-registering the same tuple after progress does not wipe existing health or disablement state.
test("a new tuple starts unverified and ignores stale completions as late_completion", () => {
  const unverified1 = accept(providerHealthTransition, createProviderHealth(PROVIDER, MACHINE), {
    type: "adapter_registered",
    tuple: T1,
  }).state;
  const disabled1 = accept(providerHealthTransition, unverified1, {
    type: "cred_probe_failed",
    tuple: T1,
    probeGeneration: 1,
  }).state;
  assert.equal(providerHealthTransition(disabled1, { type: "adapter_registered", tuple: T1 }).ok, false);

  const unverified2 = accept(providerHealthTransition, disabled1, { type: "adapter_registered", tuple: T2 }).state;
  assert.equal(unverified2.tag, "unverified");

  const staleEvents: readonly ProviderHealthEvent[] = [
    { type: "self_test_and_probe_passed", tuple: T1, probe: "isolated", probeGeneration: 1 },
    { type: "cred_probe_failed", tuple: T1, probeGeneration: 1 },
    { type: "image_promoted_probe_failed", tuple: T1, probeGeneration: 1 },
    { type: "self_test_failed", tuple: T1 },
  ];
  for (const stale of staleEvents) {
    assert.deepEqual(providerHealthTransition(unverified2, stale), {
      ok: false,
      error: { rejected: "late_completion", state: unverified2, event: stale },
    });
  }
});

// Why: walking sequences from every state while repeating and delaying every earlier event at every position
// proves freshness (stale events never change state, exact repeats are no-ops), surviving obligations (live
// session fencing and account limits across tuple changes), atomic batches, and reachability of healthy from
// every reachable state via fresh events.
test("exhaustive sequences from every state with delayed and repeated events preserve freshness, obligations, atomicity and recovery", () => {
  interface Shadow {
    readonly registered: boolean;
    readonly tuple: ProbeTuple;
    readonly selfTest: "unverified" | "passed" | "failed";
    readonly probeSettled: boolean;
    readonly probeFailedUnresolved: boolean;
    readonly probeVerdict: "unprobed" | "isolated" | "readable_compensated" | "failed";
    readonly probeGen: number;
    readonly exceptionLive: boolean;
    readonly exceptionRevoked: boolean;
    readonly authRev: number;
    readonly authRevokedLive: boolean;
    readonly liveSessionOpen: boolean;
    readonly liveSessionReliesOnException: boolean;
    readonly limitOpen: boolean;
    readonly winGen: number;
  }

  interface HistoryEntry {
    readonly label: string;
    readonly event: ProviderHealthEvent;
  }

  const violations = new Map<string, string>();
  const recordViolation = (rule: string, detail: string): void => {
    if (!violations.has(rule)) violations.set(rule, detail);
  };

  function freshActions(shadow: Shadow): readonly { readonly label: string; readonly event: ProviderHealthEvent }[] {
    if (!shadow.registered) {
      return [
        {
          label: "reg(T1,exc=true)",
          event: { type: "adapter_registered", tuple: T1, exceptionEnabled: true, authRevision: 1 },
        },
        { label: "reg(T1,exc=false)", event: { type: "adapter_registered", tuple: T1, authRevision: 0 } },
      ];
    }
    const t = shadow.tuple;
    const alt = sameProbeTuple(t, T1) ? T2 : T1;
    const nextProbe = shadow.probeGen + 1;
    const nextAuth = shadow.authRev + 1;
    const nextWin = shadow.winGen + 1;
    const curWin = shadow.winGen > 0 ? shadow.winGen : 1;
    return [
      { label: `reg(${alt === T2 ? "T2" : "T1"})`, event: { type: "adapter_registered", tuple: alt } },
      {
        label: `self_pass(readable,g${nextProbe})`,
        event: {
          type: "self_test_and_probe_passed",
          tuple: t,
          probe: "readable_compensated",
          probeGeneration: nextProbe,
          exceptionEnabled: true,
        },
      },
      {
        label: `self_pass(isolated,g${nextProbe})`,
        event: {
          type: "self_test_and_probe_passed",
          tuple: t,
          probe: "isolated",
          probeGeneration: nextProbe,
        },
      },
      {
        label: `cred_fail(failed,g${nextProbe})`,
        event: { type: "cred_probe_failed", tuple: t, probe: "failed", probeGeneration: nextProbe },
      },
      {
        label: `cred_fail(readable,g${nextProbe})`,
        event: { type: "cred_probe_failed", tuple: t, probe: "readable_compensated", probeGeneration: nextProbe },
      },
      {
        label: `cred_pass(isolated,g${nextProbe})`,
        event: { type: "cred_probe_passed", tuple: t, probe: "isolated", probeGeneration: nextProbe },
      },
      {
        label: `cred_pass(readable,g${nextProbe})`,
        event: { type: "cred_probe_passed", tuple: t, probe: "readable_compensated", probeGeneration: nextProbe },
      },
      { label: `exc_enable(r${nextAuth})`, event: { type: "owner_exception_enabled", authRevision: nextAuth } },
      {
        label: `exc_revoke(r${nextAuth},live=false)`,
        event: { type: "owner_exception_revoked", authRevision: nextAuth, live: false },
      },
      {
        label: `exc_revoke(r${nextAuth},live=true)`,
        event: { type: "owner_exception_revoked", authRevision: nextAuth, live: true },
      },
      { label: `limit_burst(w${nextWin})`, event: { type: "limit_burst", tuple: t, windowGeneration: nextWin } },
      { label: `window_reset(w${curWin})`, event: { type: "window_reset", tuple: t, windowGeneration: curWin } },
      { label: "cli_changed_fail", event: { type: "cli_changed_self_test_failed", tuple: t } },
      { label: "drift", event: { type: "drift_correlated", tuple: t } },
      {
        label: `promote_self_test(${alt === T2 ? "T2" : "T1"})`,
        event: { type: "adapter_or_pin_promoted_self_test_passed", tuple: alt },
      },
      {
        label: `promote_evals(${alt === T2 ? "T2" : "T1"})`,
        event: { type: "fix_or_pin_promoted_evals_passed", tuple: alt },
      },
      { label: "sustained_errors", event: { type: "sustained_errors", tuple: t } },
      { label: "probe_ok", event: { type: "probe_succeeded", tuple: t } },
      { label: "ramp_passed", event: { type: "ramp_passed", tuple: t } },
    ];
  }

  function classifyEarlier(event: ProviderHealthEvent, shadow: Shadow): "stale" | "repeat" | "other" {
    if (!shadow.registered) return "other";
    switch (event.type) {
      case "self_test_and_probe_passed":
      case "cred_probe_passed":
      case "cred_probe_failed":
      case "image_promoted_probe_failed": {
        if (!sameProbeTuple(event.tuple, shadow.tuple)) return "stale";
        if (event.probeGeneration < shadow.probeGen) return "stale";
        if (event.probeGeneration === shadow.probeGen && !shadow.probeSettled) return "stale";
        if (event.probeGeneration === shadow.probeGen) {
          if (event.type === "self_test_and_probe_passed") {
            if (shadow.probeVerdict === event.probe && shadow.selfTest === "passed") return "repeat";
            if (shadow.probeVerdict === event.probe && shadow.selfTest === "failed") return "stale";
            return "other";
          }
          if (event.type === "cred_probe_passed") {
            return shadow.probeVerdict === event.probe ? "repeat" : "other";
          }
          if (event.type === "image_promoted_probe_failed") {
            return shadow.probeVerdict === "failed" ? "repeat" : "other";
          }
          const incoming = event.probe ?? "failed";
          if (incoming === "failed") return shadow.probeVerdict === "failed" ? "repeat" : "other";
          return (shadow.probeVerdict === "readable_compensated" || shadow.probeVerdict === "failed") &&
            !shadow.exceptionLive
            ? "repeat"
            : "other";
        }
        return "other";
      }
      case "owner_exception_enabled":
        if (event.authRevision < shadow.authRev) return "stale";
        if (event.authRevision === shadow.authRev && shadow.exceptionLive) return "repeat";
        return "other";
      case "owner_exception_revoked":
        if (event.authRevision < shadow.authRev) return "stale";
        if (
          event.authRevision === shadow.authRev &&
          !shadow.exceptionLive &&
          Boolean(event.live) === shadow.authRevokedLive
        ) {
          return "repeat";
        }
        return "other";
      case "limit_burst":
        if (event.windowGeneration < shadow.winGen) return "stale";
        if (event.windowGeneration === shadow.winGen) return shadow.limitOpen ? "repeat" : "stale";
        return "other";
      case "window_reset":
        if (event.windowGeneration < shadow.winGen) return "stale";
        if (event.windowGeneration === shadow.winGen && !shadow.limitOpen) return "repeat";
        return "other";
      case "sustained_errors":
      case "probe_succeeded":
      case "ramp_passed":
      case "circuit_open":
      case "probe_failed":
        return event.tuple !== undefined && !sameProbeTuple(event.tuple, shadow.tuple) ? "stale" : "other";
      case "self_test_failed":
      case "cli_changed_self_test_failed":
      case "drift_correlated":
        return !sameProbeTuple(event.tuple, shadow.tuple) ? "stale" : "other";
      default:
        return "other";
    }
  }

  function verifyDelayedAndRepeated(
    state: ProviderHealthState,
    shadow: Shadow,
    history: readonly HistoryEntry[],
    trace: string,
  ): void {
    for (const earlier of history) {
      const kind = classifyEarlier(earlier.event, shadow);
      if (kind === "other") continue;
      const res = providerHealthTransition(state, earlier.event);
      if (kind === "stale") {
        if (res.ok) {
          recordViolation(
            `Stale event accepted (${earlier.event.type})`,
            `${trace} -> replay ${earlier.label} => ${res.value.state.tag}`,
          );
        } else if (res.error.rejected !== "late_completion") {
          recordViolation(
            `Stale event not reported as late_completion (${earlier.event.type})`,
            `${trace} -> replay ${earlier.label} => ${res.error.rejected}`,
          );
        } else {
          try {
            assert.deepEqual(res.error.state, state);
          } catch {
            recordViolation("Stale event mutated error state", `${trace} -> replay ${earlier.label}`);
          }
        }
      } else if (kind === "repeat") {
        if (!res.ok) {
          recordViolation(
            `Exact repeat rejected (${earlier.event.type})`,
            `${trace} -> repeat ${earlier.label} => ${res.error.rejected}`,
          );
        } else {
          if (res.value.effects.length > 0) {
            recordViolation(
              `Exact repeat emitted effects (${earlier.event.type})`,
              `${trace} -> repeat ${earlier.label}`,
            );
          }
          try {
            assert.deepEqual(res.value.state, state);
          } catch {
            recordViolation(
              `Exact repeat mutated state (${earlier.event.type})`,
              `${trace} -> repeat ${earlier.label}`,
            );
          }
        }
      }
    }
  }

  function verifyReachesHealthy(state: ProviderHealthState, shadow: Shadow, trace: string): void {
    let cur = state;
    let probeGen = shadow.probeGen;
    let winGen = shadow.winGen;
    for (let step = 0; step < 8; step++) {
      if (cur.tag === "healthy") return;
      let nextEvent: ProviderHealthEvent;
      if (cur.tag === "unregistered") {
        nextEvent = { type: "adapter_registered", tuple: T1 };
      } else if (cur.tag === "disabled") {
        probeGen++;
        nextEvent = { type: "cred_probe_passed", tuple: cur.tuple, probe: "isolated", probeGeneration: probeGen };
      } else if (cur.tag === "degraded_incompatible") {
        nextEvent = { type: "adapter_or_pin_promoted_self_test_passed", tuple: cur.tuple };
      } else if (cur.tag === "unverified") {
        probeGen++;
        nextEvent =
          cur.selfTest === "unverified"
            ? {
                type: "self_test_and_probe_passed",
                tuple: cur.tuple,
                probe: "isolated",
                probeGeneration: probeGen,
              }
            : { type: "cred_probe_passed", tuple: cur.tuple, probe: "isolated", probeGeneration: probeGen };
      } else if (cur.tag === "degraded_behaviour") {
        nextEvent = { type: "fix_or_pin_promoted_evals_passed", tuple: cur.tuple };
      } else if (cur.tag === "down") {
        nextEvent = { type: "probe_succeeded", tuple: cur.tuple };
      } else if (cur.tag === "recovering") {
        nextEvent = { type: "ramp_passed", tuple: cur.tuple };
      } else {
        // rate_limited
        nextEvent = { type: "window_reset", tuple: cur.tuple, windowGeneration: winGen > 0 ? winGen : 1 };
      }
      const res = providerHealthTransition(cur, nextEvent);
      if (!res.ok) {
        recordViolation("Recovery to healthy stuck", `${trace} (from ${cur.tag} on ${nextEvent.type})`);
        return;
      }
      cur = res.value.state;
      if (nextEvent.type === "window_reset") winGen = Math.max(winGen, nextEvent.windowGeneration);
    }
    if (cur.tag !== "healthy") {
      recordViolation("Recovery to healthy exceeded bound", `${trace} (ended at ${cur.tag})`);
    }
  }

  function advanceShadow(
    shadow: Shadow,
    event: ProviderHealthEvent,
    nextState: ProviderHealthState,
    effects: readonly { readonly type: string }[],
    trace: string,
  ): Shadow {
    let registered = shadow.registered;
    let tuple = shadow.tuple;
    let selfTest = shadow.selfTest;
    let probeSettled = shadow.probeSettled;
    let probeFailedUnresolved = shadow.probeFailedUnresolved;
    let probeVerdict = shadow.probeVerdict;
    let probeGen = shadow.probeGen;
    let exceptionLive = shadow.exceptionLive;
    let exceptionRevoked = shadow.exceptionRevoked;
    let authRev = shadow.authRev;
    let authRevokedLive = shadow.authRevokedLive;
    let limitOpen = shadow.limitOpen;
    let winGen = shadow.winGen;

    switch (event.type) {
      case "adapter_registered": {
        const wasRegistered = registered;
        registered = true;
        tuple = event.tuple;
        selfTest = "unverified";
        probeSettled = false;
        probeFailedUnresolved = false;
        probeVerdict = "unprobed";
        if (!wasRegistered) {
          exceptionLive = event.exceptionEnabled === true;
          exceptionRevoked = false;
          authRev = event.authRevision ?? 0;
          authRevokedLive = false;
        } else if (event.authRevision !== undefined && event.authRevision > authRev) {
          exceptionLive = event.exceptionEnabled === true;
          exceptionRevoked = !exceptionLive;
          authRev = event.authRevision;
          authRevokedLive = false;
        }
        break;
      }
      case "self_test_and_probe_passed":
        selfTest = "passed";
        probeSettled = true;
        probeFailedUnresolved = event.probe === "failed";
        probeVerdict = event.probe;
        probeGen = event.probeGeneration;
        break;
      case "cred_probe_failed":
        probeSettled = true;
        probeGen = event.probeGeneration;
        if ((event.probe ?? "failed") === "failed") {
          probeFailedUnresolved = true;
          probeVerdict = "failed";
        } else if (!probeFailedUnresolved) {
          probeVerdict = "readable_compensated";
        }
        break;
      case "cred_probe_passed":
        probeSettled = true;
        probeFailedUnresolved = false;
        probeVerdict = event.probe;
        probeGen = event.probeGeneration;
        break;
      case "owner_exception_revoked":
        exceptionLive = false;
        exceptionRevoked = true;
        authRev = event.authRevision;
        authRevokedLive = event.live === true;
        break;
      case "owner_exception_enabled":
        exceptionLive = true;
        exceptionRevoked = false;
        authRev = event.authRevision;
        authRevokedLive = false;
        break;
      case "limit_burst":
        limitOpen = true;
        winGen = event.windowGeneration;
        break;
      case "window_reset":
        limitOpen = false;
        break;
      case "cli_changed_self_test_failed":
        selfTest = "failed";
        break;
      case "adapter_or_pin_promoted_self_test_passed":
        selfTest = "passed";
        if (!sameProbeTuple(tuple, event.tuple)) {
          tuple = event.tuple;
          probeSettled = false;
          probeFailedUnresolved = false;
          probeVerdict = "unprobed";
        }
        break;
      case "fix_or_pin_promoted_evals_passed":
        if (!sameProbeTuple(tuple, event.tuple)) {
          tuple = event.tuple;
          probeSettled = false;
          probeFailedUnresolved = false;
          probeVerdict = "unprobed";
        }
        break;
      default:
        break;
    }

    const emittedContain = effects.some((ef) => ef.type === "contain_provider");
    const emittedFence = effects.some((ef) => ef.type === "fence_affected_runs");

    // Rule 1: healthy needs a fresh eligible probe; a failed probe clears only on a newer successful probe.
    if (probeFailedUnresolved && nextState.tag === "healthy") {
      recordViolation("Rule 1 (failed probe lifted without successful probe)", trace);
    }
    if (nextState.tag === "healthy") {
      const eligible = probeVerdict === "isolated" || (probeVerdict === "readable_compensated" && exceptionLive);
      if (!eligible) recordViolation("Rule 1 (healthy without eligible probe)", trace);
    }

    // Rule 2: a revoked exception returns only through a newer owner grant.
    if (exceptionRevoked && nextState.tag !== "unregistered" && nextState.exceptionEnabled) {
      recordViolation("Rule 2 (revoked exception resurrected)", trace);
    }

    // Rule 3: live sessions (including across tuple changes) are always fenced or contained when revocation/failure applies.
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

    // Rule 4: an open account limit survives tuple changes and ends only through its own window_reset.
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
      if (probeVerdict === "readable_compensated") liveSessionReliesOnException = true;
    }

    return {
      registered,
      tuple,
      selfTest,
      probeSettled,
      probeFailedUnresolved,
      probeVerdict,
      probeGen,
      exceptionLive,
      exceptionRevoked,
      authRev,
      authRevokedLive,
      liveSessionOpen,
      liveSessionReliesOnException,
      limitOpen,
      winGen,
    };
  }

  let visitedSteps = 0;
  function walk(
    state: ProviderHealthState,
    shadow: Shadow,
    depth: number,
    path: readonly string[],
    history: readonly HistoryEntry[],
  ): void {
    verifyDelayedAndRepeated(state, shadow, history, path.join(" -> "));
    verifyReachesHealthy(state, shadow, path.join(" -> "));
    if (depth === 4) return;
    for (const item of freshActions(shadow)) {
      const step = providerHealthTransition(state, item.event);
      if (!step.ok) continue;
      visitedSteps++;
      const nextPath = [...path, item.label];
      const nextShadow = advanceShadow(shadow, item.event, step.value.state, step.value.effects, nextPath.join(" -> "));
      walk(step.value.state, nextShadow, depth + 1, nextPath, [...history, item]);
    }
  }

  // Build every one of the 9 states (plus isolated healthy and revoked disabled) as starting points.
  const unregistered = createProviderHealth(PROVIDER, MACHINE);
  const unverified = accept(providerHealthTransition, unregistered, {
    type: "adapter_registered",
    tuple: T1,
    exceptionEnabled: true,
    authRevision: 1,
  }).state;
  const healthyReadable = accept(providerHealthTransition, unverified, {
    type: "self_test_and_probe_passed",
    tuple: T1,
    probe: "readable_compensated",
    probeGeneration: 1,
    exceptionEnabled: true,
  }).state;
  const healthyIsolated = accept(
    providerHealthTransition,
    accept(providerHealthTransition, unregistered, { type: "adapter_registered", tuple: T1 }).state,
    { type: "self_test_and_probe_passed", tuple: T1, probe: "isolated", probeGeneration: 1 },
  ).state;
  const degradedIncompatible = accept(providerHealthTransition, healthyReadable, {
    type: "cli_changed_self_test_failed",
    tuple: T1,
  }).state;
  const degradedBehaviour = accept(providerHealthTransition, healthyReadable, {
    type: "drift_correlated",
    tuple: T1,
  }).state;
  const rateLimited = accept(providerHealthTransition, healthyReadable, {
    type: "limit_burst",
    tuple: T1,
    windowGeneration: 1,
  }).state;
  const down = accept(providerHealthTransition, healthyReadable, { type: "circuit_open", tuple: T1 }).state;
  const recovering = accept(providerHealthTransition, down, { type: "probe_succeeded", tuple: T1 }).state;
  const disabledFailed = accept(providerHealthTransition, healthyReadable, {
    type: "cred_probe_failed",
    tuple: T1,
    probe: "failed",
    probeGeneration: 2,
  }).state;
  const disabledRevoked = accept(providerHealthTransition, healthyReadable, {
    type: "owner_exception_revoked",
    authRevision: 2,
    live: true,
  }).state;

  const baseReadable: Shadow = {
    registered: true,
    tuple: T1,
    selfTest: "passed",
    probeSettled: true,
    probeFailedUnresolved: false,
    probeVerdict: "readable_compensated",
    probeGen: 1,
    exceptionLive: true,
    exceptionRevoked: false,
    authRev: 1,
    authRevokedLive: false,
    liveSessionOpen: true,
    liveSessionReliesOnException: true,
    limitOpen: false,
    winGen: 0,
  };

  const seedPassReadable: HistoryEntry = {
    label: "seed:self_pass(readable,g1)",
    event: {
      type: "self_test_and_probe_passed",
      tuple: T1,
      probe: "readable_compensated",
      probeGeneration: 1,
      exceptionEnabled: true,
    },
  };
  const seedEnable1: HistoryEntry = {
    label: "seed:exc_enable(r1)",
    event: { type: "owner_exception_enabled", authRevision: 1 },
  };
  const seedBurst1: HistoryEntry = {
    label: "seed:limit_burst(w1)",
    event: { type: "limit_burst", tuple: T1, windowGeneration: 1 },
  };

  const starts: readonly {
    readonly name: string;
    readonly state: ProviderHealthState;
    readonly shadow: Shadow;
    readonly history: readonly HistoryEntry[];
  }[] = [
    {
      name: "unregistered",
      state: unregistered,
      shadow: {
        ...baseReadable,
        registered: false,
        selfTest: "unverified",
        probeSettled: false,
        probeVerdict: "unprobed",
        probeGen: 0,
        exceptionLive: false,
        authRev: 0,
        liveSessionOpen: false,
        liveSessionReliesOnException: false,
      },
      history: [],
    },
    {
      name: "unverified(exc=true)",
      state: unverified,
      shadow: {
        ...baseReadable,
        selfTest: "unverified",
        probeSettled: false,
        probeVerdict: "unprobed",
        probeGen: 0,
        liveSessionOpen: false,
        liveSessionReliesOnException: false,
      },
      history: [seedEnable1],
    },
    {
      name: "healthy(isolated)",
      state: healthyIsolated,
      shadow: {
        ...baseReadable,
        probeVerdict: "isolated",
        exceptionLive: false,
        authRev: 0,
        liveSessionReliesOnException: false,
      },
      history: [
        {
          label: "seed:cred_pass(isolated,g1)",
          event: { type: "cred_probe_passed", tuple: T1, probe: "isolated", probeGeneration: 1 },
        },
      ],
    },
    {
      name: "healthy(readable)",
      state: healthyReadable,
      shadow: baseReadable,
      history: [seedPassReadable, seedEnable1],
    },
    {
      name: "degraded_incompatible",
      state: degradedIncompatible,
      shadow: { ...baseReadable, selfTest: "failed" },
      history: [seedPassReadable, seedEnable1],
    },
    {
      name: "degraded_behaviour",
      state: degradedBehaviour,
      shadow: baseReadable,
      history: [seedPassReadable, seedEnable1],
    },
    {
      name: "rate_limited",
      state: rateLimited,
      shadow: { ...baseReadable, limitOpen: true, winGen: 1 },
      history: [seedPassReadable, seedEnable1, seedBurst1],
    },
    { name: "down", state: down, shadow: baseReadable, history: [seedPassReadable, seedEnable1] },
    { name: "recovering", state: recovering, shadow: baseReadable, history: [seedPassReadable, seedEnable1] },
    {
      name: "disabled(failed)",
      state: disabledFailed,
      shadow: {
        ...baseReadable,
        probeFailedUnresolved: true,
        probeVerdict: "failed",
        probeGen: 2,
        liveSessionOpen: false,
        liveSessionReliesOnException: false,
      },
      history: [seedPassReadable, seedEnable1],
    },
    {
      name: "disabled(revoked)",
      state: disabledRevoked,
      shadow: {
        ...baseReadable,
        exceptionLive: false,
        exceptionRevoked: true,
        authRev: 2,
        authRevokedLive: true,
        liveSessionOpen: false,
        liveSessionReliesOnException: false,
      },
      history: [seedPassReadable, seedEnable1],
    },
  ];

  for (const start of starts) {
    walk(start.state, start.shadow, 0, [start.name], start.history);
  }
  assert.ok(visitedSteps > 1000, `expected broad sequence walk, got ${visitedSteps} steps`);

  // Batch safety checks: completion+revoke, enable+revoke, live revoke + stale completion, live revoke + invalid event.
  const completionBatch = applyProviderHealthEvents(unverified, [
    {
      type: "self_test_and_probe_passed",
      tuple: T1,
      probe: "readable_compensated",
      probeGeneration: 1,
      exceptionEnabled: true,
    },
    { type: "owner_exception_revoked", authRevision: 2, live: false },
  ]);
  if (!completionBatch.ok || completionBatch.value.state.tag === "unregistered") {
    recordViolation("Batch completion+revoke rejected", JSON.stringify(completionBatch));
  } else if (completionBatch.value.state.tag === "healthy" || completionBatch.value.state.exceptionEnabled) {
    recordViolation("Batch completion+revoke resurrected exception", completionBatch.value.state.tag);
  }

  const enableThenRevoke = applyProviderHealthEvents(disabledRevoked, [
    { type: "owner_exception_enabled", authRevision: 3 },
    { type: "owner_exception_revoked", authRevision: 4, live: false },
  ]);
  if (!enableThenRevoke.ok || enableThenRevoke.value.state.tag === "unregistered") {
    recordViolation("Batch enable+revoke rejected", JSON.stringify(enableThenRevoke));
  } else if (enableThenRevoke.value.state.tag === "healthy" || enableThenRevoke.value.state.exceptionEnabled) {
    recordViolation("Batch enable+revoke resurrected exception", enableThenRevoke.value.state.tag);
  }

  const revokeWithStale = applyProviderHealthEvents(healthyReadable, [
    { type: "owner_exception_revoked", authRevision: 2, live: true },
    { type: "cred_probe_passed", tuple: T0, probe: "isolated", probeGeneration: 1 },
  ]);
  if (!revokeWithStale.ok) {
    recordViolation("Batch revoke+stale failed instead of dropping stale", JSON.stringify(revokeWithStale.error));
  } else if (!revokeWithStale.value.effects.some((ef) => ef.type === "fence_affected_runs")) {
    recordViolation("Batch revoke+stale lost fencing effect", JSON.stringify(revokeWithStale.value.effects));
  }

  const revokeWithInvalid = applyProviderHealthEvents(healthyReadable, [
    { type: "owner_exception_revoked", authRevision: 2, live: true },
    { type: "ramp_passed", tuple: T1 },
  ]);
  if (revokeWithInvalid.ok) {
    recordViolation("Batch revoke+invalid succeeded unexpectedly", revokeWithInvalid.value.state.tag);
  } else {
    try {
      assert.deepEqual(revokeWithInvalid.error.state, healthyReadable);
    } catch {
      recordViolation("Batch revoke+invalid returned mutated state", JSON.stringify(revokeWithInvalid.error.state));
    }
  }

  assert.deepEqual([...violations.entries()], []);
});
