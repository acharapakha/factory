import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyProviderHealthEvents,
  classifyRuntimeError,
  createCredentialProbe,
  createProviderHealth,
  credentialProbeTransition,
  type ProviderHealthEvent as Event,
  nextProfile,
  parseWireInstant,
  providerHealthTransition,
  type ProviderHealthState as State,
} from "../src/index.ts";
import { accept } from "./fixtures.ts";

const initial = createProviderHealth("provider", "host");
const subject = { provider: "provider", machineId: "host" };
const a = {
  ...subject,
  tuple: { adapter: "adapter", cliVersion: "1", cliDigest: "A", config: "settings" },
  registrationGeneration: 1,
} as const;
const b = { ...subject, tuple: { ...a.tuple, cliDigest: "B" }, registrationGeneration: 2 } as const;
type Registration = typeof subject & { tuple: typeof a.tuple | typeof b.tuple; registrationGeneration: number };
const register = (r: Registration, probeGeneration = r.registrationGeneration) =>
  ({ type: "adapter_registered", ...r, probeGeneration }) as const;
const pass = (r: Registration, probeGeneration = r.registrationGeneration) =>
  ({ type: "self_test_and_probe_passed", ...r, probe: "isolated", probeGeneration }) as const;
const fail = (probeGeneration: number, r: Registration = a) =>
  ({ type: "cred_probe_failed", ...r, probeGeneration }) as const;
const incident = { ...subject, incidentId: "primary", incidentGeneration: 1 };
const outage = { type: "circuit_open", ...incident } as const;
const probe = { type: "probe_succeeded", recoveryAttempt: 1, ...incident } as const;
const ramp = { type: "ramp_passed", recoveryAttempt: 1, ...incident } as const;
const drift = { type: "drift_correlated", ...a, ...incident } as const;
const incompatible = { type: "cli_changed_self_test_failed", ...a, ...incident } as const;
const fix = { type: "adapter_or_pin_promoted_self_test_passed", ...a, ...incident } as const;
const evaluate = { type: "fix_or_pin_promoted_evals_passed", ...a, ...incident } as const;
const limit = { ...subject, type: "limit_burst", windowId: "account/5h", windowGeneration: 1 } as const;
const reset = { ...limit, type: "window_reset" } as const;
function run(...events: (Event | Event[])[]) {
  let state = initial;
  const effects = [];
  for (const item of events) {
    const result = applyProviderHealthEvents(state, Array.isArray(item) ? item : [item]);
    assert.ok(result.ok, JSON.stringify(result.ok ? null : result.error.event));
    state = result.value.state;
    effects.push(...result.value.effects);
  }
  return { state, effects };
}
const registered = register(a);
const healthy = [registered, pass(a)];
const ends =
  (tag: State["tag"], ...events: (Event | Event[])[]) =>
  () =>
    assert.equal(run(...events).state.tag, tag);
const effects =
  (names: string[], ...events: (Event | Event[])[]) =>
  () =>
    assert.deepEqual(
      run(...events).effects.map((e) => e.type),
      names,
    );

function selection(miskeyed: boolean) {
  const profile = { provider: "provider", model: "model", effort: "high", modelClass: "deep" };
  const candidate = { providerAccountRef: "A", health: "healthy", evidenceEligible: true } as const;
  const now = "2026-12-22T11:00:00.000Z";
  return nextProfile({
    binding: { chain: ["one", "two"] },
    profiles: { one: profile, two: profile },
    candidates: { one: candidate, two: candidate },
    quotas: {
      [miskeyed ? "B" : "A"]: {
        schemaVersion: 1,
        provider: "provider",
        providerAccountRef: "A",
        revision: 1,
        windows: miskeyed ? [{ kind: "5h", unit: "percent", remaining: 0, limitReached: true }] : [],
        observedAt: now,
        freshness: "unknown",
        measurementQuality: "reported",
        availability: miskeyed ? "limited" : "unavailable",
        reservation: "none",
        evidenceRef: "q",
      },
    },
    clock: {
      now: () => {
        const t = parseWireInstant(now);
        assert.ok(t);
        return t;
      },
    },
  });
}

// Each regression drives only the public entry point, including delayed first deliveries and exact replays.
const regressions: Record<string, () => void> = {
  "a ramp leaves the limit open": ends(
    "rate_limited",
    ...healthy,
    limit,
    { ...outage, type: "sustained_errors" },
    probe,
    ramp,
  ),
  "miskeyed exhausted account": () => assert.equal(selection(true).ok, false),
  "timeout before input is ambiguous": () =>
    assert.equal(classifyRuntimeError({ kind: "timeout", submissionPhase: "before_input" }).retryable, false),
  "pre-epoch reset": () => assert.equal(parseWireInstant("1969-12-31T23:59:59.999Z"), null),
  "credential attempt after a round trip": () => {
    let s = accept(credentialProbeTransition, createCredentialProbe(a.tuple), {
      type: "probe_started",
      tuple: a.tuple,
    }).state;
    for (const tuple of [b.tuple, a.tuple]) {
      s = accept(credentialProbeTransition, s, { type: "material_change", tuple }).state;
      if (tuple === a.tuple) s = accept(credentialProbeTransition, s, { type: "probe_started", tuple }).state;
    }
    assert.equal(
      credentialProbeTransition(s, { type: "result_isolated", tuple: a.tuple, probeGeneration: 1, evidenceRef: "old" })
        .ok,
      false,
    );
    assert.equal(
      accept(credentialProbeTransition, s, { type: "result_failed", tuple: a.tuple, probeGeneration: 2 }).state.tag,
      "failed",
    );
  },
  "credential success replay": ends("disabled", ...healthy, fail(2), {
    type: "cred_probe_passed",
    ...a,
    probeGeneration: 1,
    probe: "isolated",
  }),
  "stream-only trial": () => {
    const result = selection(false);
    assert.equal(result.ok && result.value.choice.variant, "selected");
  },
  "replayed reset": ends("rate_limited", ...healthy, limit, reset, { ...limit, windowGeneration: 2 }, reset),
  "registration under a limit": ends("rate_limited", ...healthy, limit, register(b), pass(b)),
  "delayed first proof after A B A": ends(
    "unverified",
    registered,
    register(b),
    register({ ...a, registrationGeneration: 3 }),
    pass(a),
  ),
  "outage recovery replay": ends(
    "down",
    ...healthy,
    outage,
    probe,
    ramp,
    { ...outage, incidentGeneration: 2 },
    probe,
    ramp,
  ),
  "self-test recovery replay": ends(
    "degraded_incompatible",
    ...healthy,
    incompatible,
    fix,
    { ...incompatible, incidentGeneration: 2 },
    fix,
  ),
  "evaluation recovery replay": ends(
    "degraded_behaviour",
    ...healthy,
    drift,
    evaluate,
    { ...drift, incidentGeneration: 2 },
    evaluate,
  ),
  "batch keeps new registration failure": () => {
    const result = applyProviderHealthEvents(run(...healthy).state, [register(b), fail(3, b)]);
    assert.ok(result.ok);
    const delayed = applyProviderHealthEvents(result.value.state, [pass(b)]);
    assert.equal(delayed.ok && delayed.value.state.tag, "disabled");
  },
  "evaluation does not prove a new self-test": ends(
    "unverified",
    ...healthy,
    drift,
    register(b),
    { ...evaluate, ...b },
    { type: "cred_probe_passed", ...b, probeGeneration: 2, probe: "isolated" },
  ),
  "registration during disabled outage": ends("down", ...healthy, outage, fail(2), register(b, 3), pass(b, 3)),
  "limit before failure": ends("disabled", ...healthy, [limit, fail(2)]),
};
for (const [name, check] of Object.entries(regressions)) test(name, check);

const startProbe = (r: Registration, probeGeneration: number): Event => ({
  ...r,
  type: "cred_probe_started",
  probeGeneration,
});
const credentials = (r: Registration, probeGeneration: number): Event => ({
  ...r,
  type: "cred_probe_passed",
  probeGeneration,
  probe: "isolated",
});
const selfTest = (r: Registration): Event => ({ ...r, type: "self_test_passed" });

test("a self-test and eligible probe suffice when nothing is open", () => {
  assert.equal(run(registered, pass(a)).state.tag, "healthy");
  assert.equal(run(registered, selfTest(a), credentials(a, 1)).state.tag, "healthy");
  const replacement = [registered, pass(a), register(b)];
  assert.equal(run(...replacement, selfTest(b)).state.tag, "unverified");
  assert.equal(run(...replacement, credentials(b, 2)).state.tag, "unverified");
  assert.equal(run(...replacement, credentials(b, 2), selfTest(b)).state.tag, "healthy");
});

test("each drift survives replacement until its own evaluation passes on the current tuple", () => {
  const replacement = [registered, pass(a), drift, { ...drift, incidentId: "other" }, register(b)];
  assert.equal(run(...replacement).state.tag, "unverified");
  const verified = [...replacement, pass(b), evaluate];
  assert.equal(run(...verified).state.tag, "degraded_behaviour");
  const oneClosed = [...verified, { ...evaluate, ...b, incidentId: "other" }];
  assert.equal(run(...oneClosed).state.tag, "degraded_behaviour");
  assert.equal(run(...oneClosed, { ...evaluate, ...b }).state.tag, "healthy");
});

test("registration, CLI, probe reservation and provider identity are exact", () => {
  const pending = run(registered, selfTest(a)).state;
  for (const e of [
    credentials(a, 2),
    credentials(a, 0),
    { ...credentials(a, 1), machineId: "elsewhere" },
    { ...a, type: "cred_probe_passed", tuple: { ...a.tuple, cliVersion: "2" }, probeGeneration: 1, probe: "isolated" },
    register(b, 1),
  ] as const)
    assert.equal(providerHealthTransition(pending, e).ok, false);
  assert.equal(run(...healthy, startProbe(a, 2), credentials(a, 1)).state.tag, "unverified");
  assert.equal(run(...healthy, fail(2), credentials(a, 2)).state.tag, "disabled");
  assert.equal(run(...healthy, fail(2), startProbe(a, 3), credentials(a, 3)).state.tag, "healthy");
  assert.equal(run(registered, { type: "self_test_failed", ...a, ...incident }).state.tag, "degraded_incompatible");
});

test("each problem needs its own recovery even across a replacement and a failed ramp", () => {
  const retry = { ...probe, type: "probe_failed" } as const;
  const series: Event[] = [
    ...healthy,
    limit,
    { ...limit, windowId: "account/week" },
    outage,
    probe,
    retry,
    drift,
    incompatible,
    register(b),
    pass(b),
    fix,
    evaluate,
    probe,
    ramp,
    reset,
  ];
  assert.equal(run(...series).state.tag, "degraded_incompatible");
  series.push({ ...fix, ...b });
  assert.equal(run(...series).state.tag, "degraded_behaviour");
  series.push({ ...evaluate, ...b });
  assert.equal(run(...series).state.tag, "down");
  series.push({ ...probe, recoveryAttempt: 2 }, { ...ramp, recoveryAttempt: 2 });
  assert.equal(run(...series).state.tag, "rate_limited");
  assert.equal(run(...series, { ...reset, windowId: "account/week" }).state.tag, "healthy");
});

// Why: these events can come from a stored or older sender that the types do not bind. A login that an agent can read
// must never make a provider selectable, whatever the pass claims and whoever allows it.
test("a readable login is never a pass, and nothing can excuse it", () => {
  const outside = (value: object) => JSON.parse(JSON.stringify(value)) as Event;
  for (const path of [[registered], [registered, selfTest(a)], healthy, [...healthy, fail(2)]]) {
    const { state } = run(...path);
    const probeGeneration = state.tag === "unregistered" ? 0 : state.probeGeneration;
    for (const event of [
      { ...pass(a, probeGeneration), probe: "readable_compensated" },
      { ...credentials(a, probeGeneration), probe: "readable_compensated" },
      { ...subject, type: "owner_exception_enabled", authRevision: 1 },
    ])
      assert.equal(providerHealthTransition(state, outside(event)).ok, false, `${state.tag} ${event.type}`);
  }
  const { state } = run(...healthy);
  const stored = JSON.parse(
    JSON.stringify({ ...state, probe: "readable_compensated", exceptionEnabled: true, authRevision: 1 }),
  ) as State;
  assert.equal(providerHealthTransition(stored, limit).ok, false, "a stored state that was healthy by the exception");
});

test("every state recovers, with containment from each registered state", () => {
  const starts: [State["tag"], Event[], Event[]][] = [
    ["unregistered", [], healthy],
    ["unverified", [registered, credentials(a, 1)], [selfTest(a)]],
    ["healthy", healthy, []],
    ["disabled", [...healthy, fail(2)], [startProbe(a, 3), credentials(a, 3)]],
    ["rate_limited", [...healthy, limit], [reset]],
    ["down", [...healthy, outage], [probe, ramp]],
    ["recovering", [...healthy, outage, probe], [ramp]],
    ["degraded_incompatible", [...healthy, incompatible], [fix]],
    ["degraded_behaviour", [...healthy, drift], [evaluate]],
  ];
  for (const [tag, path, recovery] of starts) {
    const state = run(...path).state;
    assert.equal(state.tag, tag);
    assert.equal(run(...path, ...recovery).state.tag, "healthy");
    if (tag === "unregistered" || tag === "disabled") continue;
    for (const failure of [fail(2), { ...fail(2), type: "image_promoted_probe_failed" }] as const) {
      const disabled = accept(providerHealthTransition, state, failure);
      assert.equal(disabled.state.tag, "disabled");
      assert.deepEqual(
        disabled.effects.map((e) => e.type),
        ["withdraw_selection", "contain_provider"],
      );
      assert.deepEqual(accept(providerHealthTransition, disabled.state, failure).effects, []);
    }
  }
});

// The reference model is a checklist of outstanding proofs. Generate challenges and
// their answers together. No reducer state or acceptance decision drives the checklist.
test("seeded walk requires every current proof, including simultaneous problems and delayed deliveries", () => {
  let seed = 198;
  const pick = <T>(items: readonly T[]): T => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const item = items[Math.floor((seed / 2 ** 32) * items.length)];
    assert.ok(item);
    return item;
  };
  let steps = 0;
  for (let trial = 0; trial < 250; trial++) {
    let state = initial;
    let registration: Registration = a;
    const owed = new Map<string, Event[]>();
    const delayed: Event[] = [];
    const outages = new Map<string, number>();
    function deliver(e: Event) {
      const result = applyProviderHealthEvents(state, [e]);
      assert.ok(result.ok, JSON.stringify(e));
      state = result.value.state;
      assert.equal(state.tag === "healthy", owed.size === 0, JSON.stringify({ seed, e, owed: [...owed.keys()] }));
      steps++;
    }
    function requireProof(key: string, ...answers: Event[]) {
      delayed.push(...(owed.get(key) ?? []));
      owed.set(key, answers);
    }
    function prove(key: string) {
      const queue = owed.get(key);
      const answer = queue?.shift();
      assert.ok(answer && queue);
      if (answer.type === "ramp_passed" && pick(["pass", "fail"]) === "fail") {
        const retry = { ...answer, recoveryAttempt: answer.recoveryAttempt + 1 };
        requireProof(key, { ...retry, type: "probe_succeeded" }, retry);
        delayed.push(answer);
        return deliver({ ...answer, type: "probe_failed" });
      }
      if (!queue.length) owed.delete(key);
      if (answer.type === "adapter_or_pin_promoted_self_test_passed") owed.delete("self");
      deliver(answer);
      delayed.push(answer);
    }
    function challenge(n: number) {
      const id = pick(["primary", "other"]);
      const issue = { ...subject, incidentId: id, incidentGeneration: n };
      const r = registration;
      switch (pick(["register", "window", "outage", "drift", "cli", "fail", "attempt"])) {
        case "register":
          registration = { ...pick([a, b]), registrationGeneration: n };
          // Existing incidents need promotion proofs for the replacement registration.
          for (const [key, [answer]] of owed) {
            if (
              answer?.type === "adapter_or_pin_promoted_self_test_passed" ||
              answer?.type === "fix_or_pin_promoted_evals_passed"
            )
              requireProof(key, { ...answer, ...registration });
          }
          requireProof("self", selfTest(registration));
          requireProof("credential", credentials(registration, n));
          return deliver(register(registration, n));
        case "window":
          requireProof(`window${id}`, { ...reset, windowId: id, windowGeneration: n });
          return deliver({ ...limit, windowId: id, windowGeneration: n });
        case "outage": {
          // Allocate consecutive incidents per ID, regardless of retries or other events.
          const incidentGeneration = (outages.get(id) ?? 0) + 1;
          outages.set(id, incidentGeneration);
          const current = { ...issue, incidentGeneration };
          const next = { ...current, type: pick(["circuit_open", "sustained_errors"] as const) };
          requireProof(`outage${id}`, { ...probe, ...current }, { ...ramp, ...current });
          // A different open problem can hide a dropped incident from the health check.
          assert.ok(providerHealthTransition(state, next).ok, JSON.stringify(next));
          return deliver(next);
        }
        case "drift":
          requireProof(`drift${id}`, { ...evaluate, ...r, ...issue });
          return deliver({ ...drift, ...r, ...issue });
        case "cli":
          requireProof(`cli${id}`, { ...fix, ...r, ...issue });
          return deliver({ ...incompatible, ...r, ...issue });
        case "fail":
          requireProof("credential", startProbe(r, n + 1), credentials(r, n + 1));
          return deliver(fail(n, r));
        case "attempt":
          requireProof("credential", credentials(r, n));
          return deliver(startProbe(r, n));
      }
    }
    requireProof("self", selfTest(a));
    requireProof("credential", credentials(a, 1));
    deliver(registered);
    for (const key of owed.keys()) prove(key);
    for (let n = 2; n <= 120; n += 2) {
      const action = pick(["challenge", "prove", "prove", "delay", "challenge"]);
      if (action === "prove" && owed.size) prove(pick([...owed.keys()]));
      else if (action === "delay" && delayed.length) deliver(pick(delayed));
      else challenge(n);
    }
    while (owed.size) prove(pick([...owed.keys()]));
    assert.equal(state.tag, "healthy");
  }
  assert.ok(steps >= 15000);
});

// Exhaust all ordered triples, including duplicates, over every event kind. The oracle
// uses only the single-event API and concatenates effects in delivery order.
test("batch equals the sequential fold, or rolls back on the first invalid delivery", () => {
  const events: Event[] = [
    register(b),
    pass(b),
    fail(3, b),
    startProbe(a, 2),
    credentials(a, 2),
    selfTest(a),
    pass(a),
    fail(2),
    { ...fail(2), type: "image_promoted_probe_failed" },
    limit,
    reset,
    outage,
    { ...outage, type: "sustained_errors" },
    probe,
    ramp,
    { ...probe, type: "probe_failed" },
    drift,
    evaluate,
    incompatible,
    { ...incompatible, type: "self_test_failed" },
    fix,
  ];
  const seeds = [
    initial,
    run(...healthy).state,
    run(...healthy, limit, outage, probe).state,
    run(...healthy, drift, incompatible, fail(2)).state,
  ];
  for (const start of seeds)
    for (const first of events)
      for (const second of events)
        for (const third of events) {
          const batch = [first, second, third];
          const actual = applyProviderHealthEvents(start, batch);
          let state = start;
          const effects = [];
          let invalid: Event | undefined;
          for (const event of batch) {
            const result = providerHealthTransition(state, event);
            if (!result.ok) {
              if (result.error.rejected === "late_completion") continue;
              invalid = event;
              break;
            }
            state = result.value.state;
            effects.push(...result.value.effects);
          }
          assert.deepEqual(
            actual,
            invalid
              ? { ok: false, error: { state: start, event: invalid, rejected: "invalid_transition" } }
              : { ok: true, value: { state, effects } },
          );
        }
});

test("the incident after a failed ramp still withdraws selection", () => {
  const retry = run(
    ...healthy,
    outage,
    probe,
    { ...probe, type: "probe_failed" },
    { ...probe, recoveryAttempt: 2 },
    ramp,
  ).state;
  assert.equal(retry.tag, "recovering");
  const passed = { ...ramp, recoveryAttempt: 2 };
  const recovered = accept(providerHealthTransition, retry, passed).state;
  assert.equal(recovered.tag, "healthy");
  for (const type of ["circuit_open", "sustained_errors"] as const) {
    const next: Event = { ...outage, type, incidentGeneration: 2 };
    for (const state of [retry, recovered]) {
      const result = applyProviderHealthEvents(state, [next, passed]);
      assert.equal(result.ok && result.value.state.tag, "down");
    }
    const again = applyProviderHealthEvents(recovered, [next, { ...probe, incidentGeneration: 2 }]);
    assert.ok(again.ok);
    assert.equal(again.value.effects[0]?.type, "withdraw_selection");
    assert.equal(again.value.state.tag, "recovering");
  }
});

test("current registration conflicts cannot disappear from a batch", () => {
  const state = run(...healthy).state;
  for (const change of [{ cliVersion: "2" }, { cliDigest: "B" }, { config: "other" }, { adapter: "other" }]) {
    const tuple = { ...a.tuple, ...change };
    for (const event of [incompatible, fail(1), { ...fail(1), type: "image_promoted_probe_failed" }] as const) {
      const conflict = { ...event, tuple };
      const result = applyProviderHealthEvents(state, [conflict, pass(a)]);
      assert.equal(!result.ok && result.error.rejected, "invalid_transition");
      const single = providerHealthTransition(state, conflict);
      assert.equal(!single.ok && single.error.rejected, "invalid_transition");
    }
  }
  assert.equal(run(...healthy, register(b), pass(b), fail(1), incompatible).state.tag, "healthy");
});

test("a failure contains running sessions even with a stray result field", () => {
  const malformed = { ...fail(2), probe: "isolated" } as const;
  effects(["withdraw_selection", "contain_provider"], ...healthy, malformed, malformed)();
});
