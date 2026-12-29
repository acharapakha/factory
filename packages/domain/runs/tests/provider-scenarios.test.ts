// Replays the three provider and selection acceptance scenarios (`quota-failover`, `rate-limit-then-outage`,
// `cli-update-breaks-failover` from tooling/sim/scenarios) across the typed domain machines, nextProfile and
// classifyRuntimeError.
import { describe, expect, it } from "bun:test";
import type { Clock, Instant } from "@acharapakha/factory-contracts/kernel";
import {
  type CredentialProbeState,
  classifyRuntimeError,
  createCredentialProbe,
  createProviderHealth,
  credentialProbeTransition,
  logicalTurnTransition,
  type ModelProfile,
  nextProfile,
  type ProbeTuple,
  parseWireInstant,
  providerHealthTransition,
  runFenceTransition,
  runTransition,
  turnExecutionTransition,
} from "../src/index.ts";
import { accept, digest, F1, fence, RUN, T1, turn } from "./fixtures.ts";

function clockAt(iso: string): Clock {
  return {
    now: (): Instant => {
      const parsed = parseWireInstant(iso);
      if (parsed === null) throw new RangeError(`bad test clock ${iso}`);
      return parsed;
    },
  };
}

const PROFILES: Readonly<Record<string, ModelProfile>> = {
  "claude-deep": { provider: "claude", model: "m-a", effort: "high", modelClass: "deep" },
  "codex-deep": { provider: "codex", model: "m-b", effort: "high", modelClass: "deep" },
};

const TUPLE_1: ProbeTuple = {
  cliVersion: "1",
  adapter: "claude@1.0.0",
  cliDigest: "sha256:cli-1",
  config: "sha256:cfg-1",
};
const TUPLE_2: ProbeTuple = {
  cliVersion: "1",
  adapter: "claude@1.0.1",
  cliDigest: "sha256:cli-2",
  config: "sha256:cfg-1",
};
const subject = { provider: "claude", machineId: "host-1" };
const first = { ...subject, tuple: TUPLE_1, registrationGeneration: 1 };
const secondImage = { ...subject, tuple: TUPLE_2, registrationGeneration: 2 };
const incident = { ...subject, incidentId: "main", incidentGeneration: 1 };
const isIsolated = (s: CredentialProbeState): boolean => s.tag === "isolated";

describe("provider scenarios", () => {
  // Why: quota-failover: when quota runs out mid-turn, the first run suspends and ends superseded with its turn
  // abandoned and its fence terminal, nextProfile selects the fallback provider, and the successor commits the next turn.
  it("scenario quota-failover across run, turn, fence, logical_turn and nextProfile", () => {
    let turnA = accept(
      turnExecutionTransition,
      { tag: "executing", turn: T1, fence: F1, batchId: "b-a" },
      { type: "adapter_turn_limit" },
    ).state;
    expect(turnA.tag).toBe("limit_hit");
    turnA = accept(turnExecutionTransition, turnA, { type: "policy_failover_next_profile" }).state;
    expect(turnA.tag).toBe("failover_handoff");

    let runA = accept(
      runTransition,
      { tag: "in_turn", runId: RUN, turn: T1, attachActive: false },
      { type: "turn_limit" },
    ).state;
    expect(runA.tag).toBe("suspended");
    runA = accept(runTransition, runA, { type: "failover_decided" }).state;
    expect(runA.tag).toBe("superseded");

    const fenceA = accept(runFenceTransition, { tag: "live", fence: F1 }, { type: "successor_created" }).state;
    expect(fenceA.tag).toBe("terminal");
    const ltA = accept(
      logicalTurnTransition,
      { tag: "reserved", turn: T1, fence: F1 },
      { type: "failover_fresh_session" },
    ).state;
    expect(ltA.tag).toBe("abandoned");

    const selection = nextProfile({
      binding: { chain: ["claude-deep", "codex-deep"] },
      profiles: PROFILES,
      candidates: {
        "claude-deep": { providerAccountRef: "acct-a", health: "healthy", evidenceEligible: true },
        "codex-deep": { providerAccountRef: "acct-b", health: "healthy", evidenceEligible: true },
      },
      quotas: {
        "acct-a": {
          schemaVersion: 1,
          provider: "claude",
          providerAccountRef: "acct-a",
          revision: 2,
          windows: [
            { kind: "5h", unit: "percent", remaining: 0, limitReached: true, resetsAt: "2026-12-22T15:00:00.000Z" },
          ],
          observedAt: "2026-12-22T10:00:00.000Z",
          freshness: "fresh",
          measurementQuality: "reported",
          availability: "limited",
          reservation: "concurrency_only",
          evidenceRef: "ev-1",
        },
      },
      clock: clockAt("2026-12-22T10:05:00.000Z"),
    });
    expect(selection.ok && selection.value.choice.variant === "selected" ? selection.value.choice.profileId : "").toBe(
      "codex-deep",
    );

    const fB = fence("r2", "att1", 1);
    const t2 = turn(2);
    let runB = accept(runTransition, { tag: "requested", runId: fB.runId }, { type: "slots_granted" }).state;
    runB = accept(runTransition, runB, { type: "sandbox_ready" }).state;
    runB = accept(runTransition, runB, {
      type: "admit_requested",
      inputAvailable: true,
      paused: false,
      ownerInput: false,
    }).state;
    runB = accept(runTransition, runB, { type: "turn_reserved", turn: t2 }).state;
    expect(runB.tag).toBe("in_turn");

    let turnB = accept(
      turnExecutionTransition,
      { tag: "binding_batch", turn: t2, fence: fB },
      { type: "batch_bound", batchId: "b-b" },
    ).state;
    turnB = accept(turnExecutionTransition, turnB, { type: "adapter_turn_started" }).state;
    turnB = accept(turnExecutionTransition, turnB, { type: "adapter_turn_completed" }).state;
    turnB = accept(turnExecutionTransition, turnB, { type: "turn_committed", outcome: "continue" }).state;
    expect(turnB.tag).toBe("idle_handoff");

    const ltB = accept(
      logicalTurnTransition,
      { tag: "reserved", turn: t2, fence: fB },
      { type: "commit", fence: fB, current: { tag: "live", fence: fB }, digest: digest("b") },
    ).state;
    expect(ltB.tag).toBe("committed");
    runB = accept(runTransition, runB, { type: "turn_committed", outcome: "continue" }).state;
    expect(runB.tag).toBe("idle");
  });

  // Why: rate-limit-then-outage: burst -> rate_limited -> sustained_errors -> down withdraws provider A so runs fail
  // over to B (while B queues in requested at capacity), and A re-enters selection only after probe_succeeded and ramp_passed.
  it("scenario rate-limit-then-outage across provider_health, run, turn_execution and nextProfile", () => {
    let ph = accept(providerHealthTransition, createProviderHealth("claude", "host-1"), {
      type: "adapter_registered",
      ...first,
      probeGeneration: 1,
    }).state;
    ph = accept(providerHealthTransition, ph, {
      type: "self_test_and_probe_passed",
      ...first,
      probe: "isolated",
      probeGeneration: 1,
    }).state;
    expect(ph.tag).toBe("healthy");

    ph = accept(providerHealthTransition, ph, {
      type: "limit_burst",
      ...subject,
      windowId: "account/5h",
      windowGeneration: 1,
    }).state;
    expect(ph.tag).toBe("rate_limited");
    ph = accept(providerHealthTransition, ph, { type: "sustained_errors", ...incident }).state;
    expect(ph.tag).toBe("down");

    let run1 = accept(
      runTransition,
      { tag: "in_turn", runId: RUN, turn: T1, attachActive: false },
      { type: "turn_limit" },
    ).state;
    run1 = accept(runTransition, run1, { type: "failover_decided" }).state;
    expect(run1.tag).toBe("superseded");

    const f2 = fence("r2", "att1", 1);
    let turn2 = accept(
      turnExecutionTransition,
      { tag: "executing", turn: turn(2), fence: f2, batchId: "b2" },
      { type: "adapter_error" },
    ).state;
    expect(turn2.tag).toBe("recovering_handoff");
    let run2 = accept(
      runTransition,
      { tag: "in_turn", runId: f2.runId, turn: turn(2), attachActive: false },
      { type: "turn_lost" },
    ).state;
    expect(run2.tag).toBe("recovering");
    turn2 = accept(turnExecutionTransition, turn2, { type: "provider_down" }).state;
    expect(turn2.tag).toBe("failover_handoff");
    run2 = accept(runTransition, run2, { type: "failover_decided" }).state;
    expect(run2.tag).toBe("superseded");

    // During recovering (before ramp_passed), provider A is still excluded from ordinary selection; B is selected even when busy.
    ph = accept(providerHealthTransition, ph, { type: "probe_succeeded", ...incident, recoveryAttempt: 1 }).state;
    expect(ph.tag).toBe("recovering");
    const duringRamp = nextProfile({
      binding: { chain: ["claude-deep", "codex-deep"] },
      profiles: PROFILES,
      candidates: {
        "claude-deep": { providerAccountRef: "acct-a", health: ph.tag, evidenceEligible: true },
        "codex-deep": { providerAccountRef: "acct-b", health: "healthy", evidenceEligible: true },
      },
      clock: clockAt("2026-12-22T10:10:00.000Z"),
    });
    expect(
      duringRamp.ok && duringRamp.value.choice.variant === "selected" ? duringRamp.value.choice.profileId : "",
    ).toBe("codex-deep");

    // After ramp_passed clears the outage, the open rate limit still holds until window_reset.
    ph = accept(providerHealthTransition, ph, { type: "ramp_passed", ...incident, recoveryAttempt: 1 }).state;
    expect(ph.tag).toBe("rate_limited");
    const whileStillLimited = nextProfile({
      binding: { chain: ["claude-deep", "codex-deep"] },
      profiles: PROFILES,
      candidates: {
        "claude-deep": { providerAccountRef: "acct-a", health: ph.tag, evidenceEligible: true },
        "codex-deep": { providerAccountRef: "acct-b", health: "healthy", evidenceEligible: true },
      },
      clock: clockAt("2026-12-22T10:12:00.000Z"),
    });
    expect(
      whileStillLimited.ok && whileStillLimited.value.choice.variant === "selected"
        ? whileStillLimited.value.choice.profileId
        : "",
    ).toBe("codex-deep");

    // Only after window_reset clears the open limit does provider A return to healthy and become selectable again.
    ph = accept(providerHealthTransition, ph, {
      type: "window_reset",
      ...subject,
      windowId: "account/5h",
      windowGeneration: 1,
    }).state;
    expect(ph.tag).toBe("healthy");
    const afterReset = nextProfile({
      binding: { chain: ["claude-deep", "codex-deep"] },
      profiles: PROFILES,
      candidates: {
        "claude-deep": { providerAccountRef: "acct-a", health: ph.tag, evidenceEligible: true },
        "codex-deep": { providerAccountRef: "acct-b", health: "healthy", evidenceEligible: true },
      },
      clock: clockAt("2026-12-22T10:15:00.000Z"),
    });
    expect(
      afterReset.ok && afterReset.value.choice.variant === "selected" ? afterReset.value.choice.profileId : "",
    ).toBe("claude-deep");
  });

  // Why: cli-update-breaks-failover: incompatible CLI failure degrades health and maps the mid-turn error to failover;
  // after a promoted fix restores health, material_change resets credential_probe to unprobed so selection still skips
  // the provider until the new probe reaches isolated.
  it("scenario cli-update-breaks-failover across provider_health, credential_probe, classifyRuntimeError and nextProfile", () => {
    let ph = accept(providerHealthTransition, createProviderHealth("claude", "host-1"), {
      type: "adapter_registered",
      ...first,
      probeGeneration: 1,
    }).state;
    ph = accept(providerHealthTransition, ph, {
      type: "self_test_and_probe_passed",
      ...first,
      probe: "isolated",
      probeGeneration: 1,
    }).state;
    let cp = accept(
      credentialProbeTransition,
      accept(credentialProbeTransition, createCredentialProbe(TUPLE_1), { type: "probe_started", tuple: TUPLE_1 })
        .state,
      { type: "result_isolated", tuple: TUPLE_1, probeGeneration: 1, evidenceRef: "ev-1" },
    ).state;

    const errReport = classifyRuntimeError({
      kind: "runtime_error",
      errorClass: "adapter_incompatible",
      submissionPhase: "submitted",
    });
    expect(errReport.healthEvent).toBe("cli_changed_self_test_failed");
    expect(errReport.failoverCause).toBe("adapter_incompatible");

    ph = accept(providerHealthTransition, ph, { type: "cli_changed_self_test_failed", ...first, ...incident }).state;
    expect(ph.tag).toBe("degraded_incompatible");

    let turnState = accept(
      turnExecutionTransition,
      { tag: "presenting", turn: T1, fence: F1, batchId: "b1" },
      { type: errReport.turnEvents[0] },
    ).state;
    const second = errReport.turnEvents[1];
    if (second === undefined) expect.unreachable("expected second executing event");
    turnState = accept(turnExecutionTransition, turnState, { type: second }).state;
    expect(turnState.tag).toBe("recovering_handoff");

    let runState = accept(
      runTransition,
      { tag: "in_turn", runId: RUN, turn: T1, attachActive: false },
      { type: "turn_lost" },
    ).state;
    expect(runState.tag).toBe("recovering");
    turnState = accept(turnExecutionTransition, turnState, { type: "adapter_incompatible" }).state;
    expect(turnState.tag).toBe("failover_handoff");
    runState = accept(runTransition, runState, { type: "failover_decided" }).state;
    expect(runState.tag).toBe("superseded");

    // Promoted fix on a new tuple resets probe evidence to unprobed -> health stays unverified until probed!
    ph = accept(providerHealthTransition, ph, { type: "adapter_registered", ...secondImage, probeGeneration: 2 }).state;
    ph = accept(providerHealthTransition, ph, {
      type: "adapter_or_pin_promoted_self_test_passed",
      ...secondImage,
      ...incident,
    }).state;
    cp = accept(credentialProbeTransition, cp, { type: "material_change", tuple: TUPLE_2 }).state;
    expect(ph.tag).toBe("unverified");
    expect(cp.tag).toBe("unprobed");

    const whileUnprobed = nextProfile({
      binding: { chain: ["claude-deep", "codex-deep"] },
      profiles: PROFILES,
      candidates: {
        "claude-deep": {
          providerAccountRef: "acct-a",
          health: ph.tag,
          evidenceEligible: isIsolated(cp),
        },
        "codex-deep": { providerAccountRef: "acct-b", health: "healthy", evidenceEligible: true },
      },
      clock: clockAt("2026-12-22T11:00:00.000Z"),
    });
    expect(
      whileUnprobed.ok && whileUnprobed.value.choice.variant === "selected" ? whileUnprobed.value.choice.profileId : "",
    ).toBe("codex-deep");

    // Only once the probe runs and reaches isolated for TUPLE_2 does health become healthy and claude-deep become selectable again.
    cp = accept(credentialProbeTransition, cp, { type: "probe_started", tuple: TUPLE_2 }).state;
    cp = accept(credentialProbeTransition, cp, {
      type: "result_isolated",
      tuple: TUPLE_2,
      probeGeneration: 2,
      evidenceRef: "ev-2",
    }).state;
    expect(cp.tag).toBe("isolated");
    ph = accept(providerHealthTransition, ph, {
      type: "cred_probe_passed",
      ...secondImage,
      probe: "isolated",
      probeGeneration: 2,
    }).state;
    expect(ph.tag).toBe("healthy");

    const onceProbed = nextProfile({
      binding: { chain: ["claude-deep", "codex-deep"] },
      profiles: PROFILES,
      candidates: {
        "claude-deep": {
          providerAccountRef: "acct-a",
          health: ph.tag,
          evidenceEligible: isIsolated(cp),
        },
        "codex-deep": { providerAccountRef: "acct-b", health: "healthy", evidenceEligible: true },
      },
      clock: clockAt("2026-12-22T11:01:00.000Z"),
    });
    expect(
      onceProbed.ok && onceProbed.value.choice.variant === "selected" ? onceProbed.value.choice.profileId : "",
    ).toBe("claude-deep");
  });
});
