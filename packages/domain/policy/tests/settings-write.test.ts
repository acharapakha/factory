// checkSettingsWrite: the settings write checks the contract cannot make because they need stored state (the
// layer's prior values, the layers below, the pack preset baseline) or the proofs behind the command's references.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { PolicyWidenDelta, SettingsWriteCommand } from "@acharapakha/factory-contracts";
import type { Instant } from "@acharapakha/factory-contracts/kernel";
import {
  checkSettingsWrite,
  issueChallenge,
  type PrivilegedGrant,
  type SettingsWriteContext,
  type SettingsWriteViolation,
  type StepUpState,
  stepUpTransition,
} from "../src/index.ts";

const at = (ms: number): Instant => JSON.parse(String(ms));
const DIGEST = "sha256:write-1";

function verified(
  challengeId: string,
  digest: string,
  issuedAt: Instant = at(1_000),
  verifiedAt: Instant = issuedAt,
): StepUpState {
  const binding = { challengeId, approvalId: "ap-1", aggregateDigest: digest };
  const issued = issueChallenge({ ...binding, issuedAt });
  const result = stepUpTransition(issued, {
    type: "proof_received",
    proof: { ...binding, method: "totp", timeStep: 1 },
    at: verifiedAt,
  });
  assert.ok(result.ok);
  return result.value.state;
}

const GRANT: PrivilegedGrant = {
  grantRef: "grant-1",
  active: true,
  writeDigest: DIGEST,
  keys: ["policy.widen.{ruleId}", "project.ship_gate.policy"],
  citationRef: "cite-1",
};
const CTX: SettingsWriteContext = {
  prior: {},
  below: {},
  baseline: { "policy.preset": "supervised", "project.boundary": ["sys-a"], "project.ship_gate.policy": "always_ask" },
  writeDigest: DIGEST,
  now: at(1_000),
  stepUp: verified("su-1", DIGEST),
  grant: GRANT,
};

const project = (patch: Extract<SettingsWriteCommand, { layer: "project" }>["patch"]): SettingsWriteCommand => ({
  commandId: JSON.parse('"cmd-1"'),
  layer: "project",
  scopeId: "proj-1",
  expectedRevision: 1,
  patch,
  stepUpProof: "su-1",
  privilegedGrantRef: "grant-1",
});
const rules = (v: readonly SettingsWriteViolation[]): string[] => v.map((x) => x.rule);
const delta = (over: Partial<Extract<PolicyWidenDelta, { targetKey: "policy.preset" }>> = {}): PolicyWidenDelta => ({
  widen: true,
  targetKey: "policy.preset",
  fromBaseline: "supervised",
  toValue: "standard",
  reason: "trusted repo",
  citationRef: "cite-1",
  ...over,
});

// Why: a project may tighten its pack preset freely, but a direct write looser than the preset would widen policy
// with no explicit, cited delta; it is refused (supervised to standard is the design's example).
test("a direct project write looser than the baseline needs a matching widen delta", () => {
  assert.deepEqual(checkSettingsWrite(project({ "policy.preset": "restricted" }), CTX), []);
  assert.deepEqual(checkSettingsWrite(project({ "policy.preset": "supervised" }), CTX), []);
  assert.deepEqual(checkSettingsWrite(project({ "policy.preset": "standard" }), CTX), [
    { rule: "loosened_without_widen", key: "policy.preset" },
  ]);
  assert.deepEqual(checkSettingsWrite(project({ "project.boundary": ["sys-a", "sys-b"] }), CTX), [
    { rule: "loosened_without_widen", key: "project.boundary" },
  ]);
  assert.deepEqual(checkSettingsWrite(project({ "project.boundary": [] }), CTX), []);
  const widened = project({ "policy.preset": "standard", "policy.widen.{ruleId}": { "trusted-repo": delta() } });
  assert.deepEqual(checkSettingsWrite(widened, CTX), []);
  const stored = { ...CTX, prior: { "policy.widen.{ruleId}": { "trusted-repo": delta() } } };
  assert.deepEqual(checkSettingsWrite(project({ "policy.preset": "standard" }), stored), [], "a stored delta counts");
  const stale = {
    ...CTX,
    prior: { "policy.widen.{ruleId}": { "trusted-repo": delta({ fromBaseline: "restricted" }) } },
  };
  assert.deepEqual(
    rules(checkSettingsWrite(project({ "policy.preset": "standard" }), stale)),
    ["loosened_without_widen"],
    "a delta from an older baseline does not",
  );
  const removed = project({ "policy.preset": "standard", "policy.widen.{ruleId}": { "trusted-repo": null } });
  assert.deepEqual(rules(checkSettingsWrite(removed, stored)), ["loosened_without_widen"], "a removed one does not");
});

// Why: two values that restrict in different ways have no order, so switching between them gives up a restriction and
// needs the same delta as any loosening; a mode that only restricts needs none.
test("a project write to an independent restriction needs a widen delta", () => {
  const ctx = {
    ...CTX,
    baseline: {
      "ci.tainted_mode": "after_approval",
      "policy.research.mode": "code_first",
      "research.sensitive_web": "release",
    },
  } as const;
  const loosened = ["loosened_without_widen"];
  assert.deepEqual(rules(checkSettingsWrite(project({ "ci.tainted_mode": "restricted_runner" }), ctx)), loosened);
  assert.deepEqual(rules(checkSettingsWrite(project({ "research.sensitive_web": "trusted_origins" }), ctx)), loosened);
  assert.deepEqual(checkSettingsWrite(project({ "ci.tainted_mode": "deny" }), ctx), []);
  assert.deepEqual(checkSettingsWrite(project({ "policy.research.mode": "web_only" }), ctx), []);
  const codeOnly = { ...ctx, baseline: { "policy.research.mode": "code_only" } } as const;
  assert.deepEqual(rules(checkSettingsWrite(project({ "policy.research.mode": "web_only" }), codeOnly)), loosened);
});

// Why: an unknown baseline cannot show a write is not a loosening, so it fails closed.
test("a widenable key without a baseline counts as loosened", () => {
  assert.deepEqual(rules(checkSettingsWrite(project({ "taint.pinned_dependencies": "untrusted" }), CTX)), [
    "loosened_without_widen",
  ]);
});

// Why: the delta must widen from the preset that is really stored; a delta naming another baseline would widen
// something the owner never saw.
test("a widen delta must name the stored baseline", () => {
  const wrong = project({ "policy.widen.{ruleId}": { r: delta({ fromBaseline: "restricted" }) } });
  assert.deepEqual(checkSettingsWrite(wrong, CTX), [
    { rule: "widen_baseline_mismatch", key: "policy.widen.{ruleId}", ruleId: "r" },
  ]);
  const noBaseline = { ...CTX, baseline: {} };
  assert.deepEqual(rules(checkSettingsWrite(project({ "policy.widen.{ruleId}": { r: delta() } }), noBaseline)), [
    "widen_baseline_mismatch",
  ]);
});

// Why: layers above the project only narrow; a stage that raises a ceiling the layers below set would widen it.
test("a write above the project layer may not loosen an ordered key", () => {
  const stage = (hold: string): SettingsWriteCommand => ({
    commandId: JSON.parse('"cmd-2"'),
    layer: "stage",
    scopeId: "stage-1",
    expectedRevision: 1,
    patch: { "leases.max_wait_hold": hold },
  });
  const ctx = { ...CTX, below: { "leases.max_wait_hold": "4h" } };
  assert.deepEqual(checkSettingsWrite(stage("2h"), ctx), []);
  assert.deepEqual(checkSettingsWrite(stage("240m"), ctx), []);
  assert.deepEqual(checkSettingsWrite(stage("1d"), ctx), [
    { rule: "loosened_above_project", key: "leases.max_wait_hold" },
  ]);
  assert.deepEqual(rules(checkSettingsWrite(stage("2h"), CTX)), ["loosened_above_project"], "nothing below to compare");
});

// Why: deny entries are only ever added; a replacement list that leaves one out would silently remove a denial.
test("a union_deny replacement list may not drop a stored entry", () => {
  const ctx = { ...CTX, prior: { "policy.hard_deny": ["deny-a", "deny-b"] } };
  const write = (list: string[]): SettingsWriteCommand => ({
    commandId: JSON.parse('"cmd-3"'),
    layer: "session",
    scopeId: "sess-1",
    expectedRevision: 1,
    patch: { "policy.hard_deny": list },
    stepUpProof: "su-1",
  });
  assert.deepEqual(checkSettingsWrite(write(["deny-a", "deny-b", "deny-c"]), ctx), []);
  assert.deepEqual(checkSettingsWrite(write(["deny-b"]), ctx), [
    { rule: "deny_entry_dropped", key: "policy.hard_deny", entries: ["deny-a"] },
  ]);
});

// Why: a committed recovery proof has no TOTP step to persist.
test("a gated write accepts a recovery proof from the challenge machine", () => {
  const proof = { challengeId: "su-1", approvalId: "ap-1", aggregateDigest: DIGEST, method: "recovery" } as const;
  const issued = issueChallenge({ ...proof, issuedAt: at(1000) });
  const result = stepUpTransition(issued, { type: "proof_received", proof, at: at(1000) });
  assert.ok(result.ok);
  assert.deepEqual(
    checkSettingsWrite(project({ "policy.preset": "restricted" }), { ...CTX, stepUp: result.value.state }),
    [],
  );
});

// Why: the contract only checks that a step-up reference is present; it must name a verified challenge bound to this
// very write, or any old or foreign proof would authorize a T3 change.
test("a gated write needs a verified step-up for this write's digest", () => {
  const write = project({ "policy.preset": "restricted" });
  assert.deepEqual(checkSettingsWrite(write, CTX), []);
  const stored = verified("su-1", DIGEST);
  assert.ok(stored.tag === "verified");
  const { timeStep: _step, ...ref } = { timeStep: 1, ...stored.proof };
  const bad: [string, Partial<SettingsWriteContext>][] = [
    ["a yes, which counts for a merge only", { stepUp: { ...stored, proof: { ...ref, method: "yes" } } }],
    ["other digest", { stepUp: verified("su-1", "sha256:other") }],
    ["other challenge", { stepUp: verified("su-2", DIGEST) }],
    [
      "not verified",
      { stepUp: issueChallenge({ challengeId: "su-1", approvalId: "ap-1", aggregateDigest: DIGEST, issuedAt: at(0) }) },
    ],
  ];
  for (const [what, over] of bad)
    assert.deepEqual(rules(checkSettingsWrite(write, { ...CTX, ...over })), ["step_up_invalid"], what);
  const { stepUp: _, ...noStepUp } = CTX;
  assert.deepEqual(rules(checkSettingsWrite(write, noStepUp)), ["step_up_invalid"], "missing");
});

// Why: a verified step-up is not an open-ended capability: it authorizes its write only within the challenge's own
// five-minute life, and a missing, unreadable or out-of-window time fails closed.
test("a verified step-up authorizes a gated write only within the challenge's life", () => {
  const write = project({ "policy.preset": "restricted" });
  const issuedMs = 1_000;
  const expiresMs = 1_000 + 5 * 60_000;
  assert.deepEqual(checkSettingsWrite(write, { ...CTX, now: at(issuedMs) }), [], "at issue");
  assert.deepEqual(checkSettingsWrite(write, { ...CTX, now: at(expiresMs - 1) }), [], "1ms before expiry");
  assert.deepEqual(
    rules(checkSettingsWrite(write, { ...CTX, now: at(expiresMs) })),
    ["step_up_invalid"],
    "at exact expiry",
  );
  assert.deepEqual(
    rules(checkSettingsWrite(write, { ...CTX, now: at(expiresMs + 1) })),
    ["step_up_invalid"],
    "after expiry",
  );
  assert.deepEqual(
    rules(checkSettingsWrite(write, { ...CTX, now: at(issuedMs - 1) })),
    ["step_up_invalid"],
    "challenge issued in the future",
  );
  const proof = CTX.stepUp;
  assert.ok(proof?.tag === "verified");
  const shorter: StepUpState = { ...proof, challenge: { ...proof.challenge, expiresAt: at(2_000) } };
  assert.deepEqual(checkSettingsWrite(write, { ...CTX, stepUp: shorter, now: at(1_999) }), [], "before shorter expiry");
  assert.deepEqual(
    rules(checkSettingsWrite(write, { ...CTX, stepUp: shorter, now: at(2_000) })),
    ["step_up_invalid"],
    "at shorter expiry",
  );
  const { now: _, ...noNow } = CTX;
  assert.deepEqual(rules(checkSettingsWrite(write, noNow)), ["step_up_invalid"], "missing time");
  const nowKey: string = "now";
  for (const bad of [null, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 1.5, -1, "1000"])
    assert.deepEqual(
      rules(checkSettingsWrite(write, { ...CTX, [nowKey]: bad })),
      ["step_up_invalid"],
      `unreadable time ${bad}`,
    );
});

// Why: a `now` getter must be read once per decision, or distinct readings across validation and window bounds can
// authorize an expired proof.
test("checkSettingsWrite reads ctx.now once per decision", () => {
  const write = project({ "policy.preset": "restricted" });
  const clock = (readings: readonly Instant[]): SettingsWriteContext => {
    let i = 0;
    return {
      ...CTX,
      get now(): Instant {
        return readings[i++] ?? at(999);
      },
    };
  };
  assert.deepEqual(
    rules(checkSettingsWrite(write, clock([at(301_000), at(301_000), at(999)]))),
    ["step_up_invalid"],
    "every reading outside [1000, 301000)",
  );
  assert.deepEqual(checkSettingsWrite(write, clock([at(1_000), at(301_000)])), [], "valid at the single decision read");
});

// Why: a challenge verified after `now` must not authorize an earlier write (`issuedAt <= verifiedAt <= now < expiresAt`).
test("a gated write requires issuedAt <= verifiedAt <= now < expiresAt", () => {
  const write = project({ "policy.preset": "restricted" });
  const stepUp = verified("su-1", DIGEST, at(1_000), at(2_000));
  assert.deepEqual(
    rules(checkSettingsWrite(write, { ...CTX, stepUp, now: at(1_999) })),
    ["step_up_invalid"],
    "before verification",
  );
  assert.deepEqual(checkSettingsWrite(write, { ...CTX, stepUp, now: at(2_000) }), [], "at verification");
  assert.deepEqual(checkSettingsWrite(write, { ...CTX, stepUp, now: at(300_999) }), [], "before expiry");
});

// Why: a t3_citation key also needs an active privileged grant that covers that key for this write, and a widening
// must cite the grant's own citation.
test("a t3_citation key needs an active grant for the key, this write and the delta's citation", () => {
  const write = project({ "project.ship_gate.policy": "always_ask" });
  assert.deepEqual(checkSettingsWrite(write, CTX), []);
  const { grant: _, ...noGrant } = CTX;
  assert.deepEqual(rules(checkSettingsWrite(write, noGrant)), ["grant_invalid"], "missing");
  const bad: [string, PrivilegedGrant][] = [
    ["inactive", { ...GRANT, active: false }],
    ["other write", { ...GRANT, writeDigest: "sha256:other" }],
    ["other ref", { ...GRANT, grantRef: "grant-2" }],
    ["key not covered", { ...GRANT, keys: ["policy.widen.{ruleId}"] }],
  ];
  for (const [what, grant] of bad)
    assert.deepEqual(rules(checkSettingsWrite(write, { ...CTX, grant })), ["grant_invalid"], what);
  const otherCitation = project({ "policy.widen.{ruleId}": { r: delta({ citationRef: "cite-2" }) } });
  assert.deepEqual(rules(checkSettingsWrite(otherCitation, CTX)), ["grant_invalid"]);
});

// Why: unsetting a key is a write too: at the project it falls back to the value below, which must not be looser
// than the baseline.
test("an unset is checked as the value it falls back to", () => {
  const below = { ...CTX, below: { "policy.preset": "standard" as const } };
  assert.deepEqual(rules(checkSettingsWrite(project({ "policy.preset": null }), below)), ["loosened_without_widen"]);
  const strict = { ...CTX, below: { "policy.preset": "supervised" as const } };
  assert.deepEqual(checkSettingsWrite(project({ "policy.preset": null }), strict), []);
});

/** A write as it arrives from outside the type system. */
const raw = (patch: string, layer = "project", scopeId = layer === "user" ? "_instance" : "s"): SettingsWriteCommand =>
  JSON.parse(
    `{"commandId":"cmd-5","layer":"${layer}","scopeId":"${scopeId}","expectedRevision":1,"patch":${patch},"stepUpProof":"su-1","privilegedGrantRef":"grant-1"}`,
  );

// Why: a key the catalogue does not hold exactly has no rule to check it, so it must be refused, never skipped.
test("a key the catalogue does not hold exactly is an unknown_key", () => {
  for (const key of ["policy.presets", "Policy.Preset", "policy", "__proto__", "constructor", "toString"])
    assert.deepEqual(checkSettingsWrite(raw(`{"${key}":{"preset":"standard"}}`), CTX), [{ rule: "unknown_key", key }]);
});

// Why: input that bypassed the contract validator must still fail closed; a value no rule can read would otherwise
// pass each rule by matching nothing.
test("a command the contract does not accept is refused as a whole", () => {
  const malformed: [string, SettingsWriteCommand][] = [
    ["incomplete delta", raw('{"policy.widen.{ruleId}":{"r":{"widen":true,"targetKey":"policy.preset"}}}')],
    ["null widen map", raw('{"policy.widen.{ruleId}":null}')],
    ["widen map as a list", raw('{"policy.widen.{ruleId}":[]}')],
    ["widen map as a string", raw('{"policy.widen.{ruleId}":"none"}')],
    ["non-boolean hosted decisions flag", raw('{"decide.hosted.enabled":"true"}', "user")],
    ["hosted decisions flag at machine layer", raw('{"decide.hosted.enabled":true}', "machine")],
    ["unset deny list", raw('{"policy.hard_deny":null}', "session")],
    ["patch is a list", raw("[]")],
    ["patch is null", raw("null")],
  ];
  for (const [what, command] of malformed)
    assert.deepEqual(checkSettingsWrite(command, CTX), [{ rule: "invalid_command" }], what);
});

// Why: the checks compare against stored state; state they cannot read would show no loosening and no dropped denial.
test("stored state the catalogue does not accept refuses the write", () => {
  const write = project({ "policy.preset": "restricted" });
  const bad: [string, SettingsWriteContext][] = [
    ["prior", { ...CTX, prior: JSON.parse('{"policy.hard_deny":"deny-a"}') }],
    ["prior", { ...CTX, prior: JSON.parse('{"policy.widen.{ruleId}":{"r":{"widen":true}}}') }],
    ["below", { ...CTX, below: JSON.parse("null") }],
    ["baseline", { ...CTX, baseline: JSON.parse('{"project.boundary":["sys-a","sys-a"]}') }],
    ["prior", { ...CTX, prior: JSON.parse('{"policy.preset":null}') }],
    ["prior", { ...CTX, prior: JSON.parse('{"policy.widen.{ruleId}":{"r":null}}') }],
    ["below", { ...CTX, below: JSON.parse('{"policy.preset":null}') }],
    ["baseline", { ...CTX, baseline: JSON.parse('{"policy.preset":null}') }],
    ["writeDigest", { ...CTX, writeDigest: "" }],
  ];
  for (const [part, ctx] of bad)
    assert.deepEqual(checkSettingsWrite(write, ctx), [{ rule: "invalid_context", part }], part);
});

// Why: a stored value stays allowed only while its delta does; removing or narrowing the delta alone would leave the
// project widened with nothing that authorizes it.
test("removing or narrowing a delta that a stored widened value relies on is a loosening", () => {
  const boundary = (toValue: string[]): PolicyWidenDelta => ({
    widen: true,
    targetKey: "project.boundary",
    fromBaseline: ["sys-a"],
    toValue,
    reason: "second system",
    citationRef: "cite-1",
  });
  const wide = {
    ...CTX,
    prior: {
      "project.boundary": ["sys-a", "sys-b"],
      "policy.widen.{ruleId}": { r: boundary(["sys-a", "sys-b"]), other: delta() },
    },
  };
  const loosened = [{ rule: "loosened_without_widen", key: "project.boundary" }];
  assert.deepEqual(checkSettingsWrite(project({ "policy.widen.{ruleId}": { r: null } }), wide), loosened);
  assert.deepEqual(
    checkSettingsWrite(project({ "policy.widen.{ruleId}": { r: boundary(["sys-a", "sys-c"]) } }), wide),
    loosened,
  );
  const both = project({ "policy.widen.{ruleId}": { r: null }, "project.boundary": ["sys-a"] });
  assert.deepEqual(checkSettingsWrite(both, wide), [], "narrowed in the same write");
  const moved = project({ "policy.widen.{ruleId}": { r: null, r2: boundary(["sys-b", "sys-a"]) } });
  assert.deepEqual(checkSettingsWrite(moved, wide), [], "another delta still allows it");
  // With no project value the key resolves to the value below, which must not be looser than the baseline either.
  const dropOther = project({ "policy.widen.{ruleId}": { other: null } });
  const preset = [{ rule: "loosened_without_widen", key: "policy.preset" }];
  assert.deepEqual(checkSettingsWrite(dropOther, { ...wide, below: { "policy.preset": "supervised" } }), []);
  assert.deepEqual(checkSettingsWrite(dropOther, { ...wide, below: { "policy.preset": "standard" } }), preset);
  assert.deepEqual(checkSettingsWrite(dropOther, wide), preset, "an unknown value below");
});

// Why: turning on hosted decisions is an owner decision; the grant must cite it, whether the write sets the flag or
// unsets it, and a grant that lacks any part proves nothing.
test("a hosted decisions write needs a complete grant with its citation", () => {
  const KEY = "decide.hosted.enabled";
  const grant = { ...GRANT, keys: [KEY] };
  const below = { [KEY]: false };
  for (const value of ["true", "null"]) {
    const write = raw(`{"${KEY}":${value}}`, "user");
    assert.deepEqual(checkSettingsWrite(write, { ...CTX, below, grant }), [], value);
    for (const part of ["citationRef", "grantRef", "writeDigest", "keys", "active"])
      for (const broken of [undefined, null, ""]) {
        const ctx = { ...CTX, below, grant: { ...grant, [part]: broken } };
        assert.deepEqual(checkSettingsWrite(write, ctx), [{ rule: "grant_invalid" }], `${value} ${part} ${broken}`);
      }
    const none = { ...CTX, below, grant: JSON.parse("null") };
    assert.deepEqual(checkSettingsWrite(write, none), [{ rule: "grant_invalid" }], "a null grant");
    const text = { ...CTX, below, grant: { ...grant, keys: JSON.parse(`"${KEY}"`) } };
    assert.deepEqual(checkSettingsWrite(write, text), [{ rule: "grant_invalid" }], "keys as a string");
  }
});

// Why: a stored proof must still match its challenge and carry the evidence for its method.
test("an incomplete or mismatched stored step-up proof does not authorize a write", () => {
  const write = project({ "policy.preset": "restricted" });
  const state = verified("su-1", DIGEST);
  assert.ok(state.tag === "verified");
  const { challenge, proof } = state;
  const bad: unknown[] = [
    { tag: "verified", challenge, timeStep: 1, verifiedAt: at(1000) },
    { ...state, proof: null },
    { ...state, proof: { ...proof, timeStep: null } },
    { ...state, proof: { ...proof, method: "unknown" } },
    { ...state, proof: { ...proof, approvalId: "other" } },
    { ...state, proof: { ...proof, challengeId: "other" } },
    { ...state, proof: { ...proof, aggregateDigest: "other" } },
    { ...state, verifiedAt: null },
    { ...state, verifiedAt: at(999) },
    { ...state, verifiedAt: challenge.expiresAt },
    { ...state, challenge: { ...challenge, approvalId: "" } },
    { ...state, challenge: { ...challenge, issuedAt: null } },
    { ...state, challenge: { ...challenge, expiresAt: challenge.expiresAt + 1 } },
    { ...state, challenge: null },
    null,
  ];
  for (const stepUp of bad)
    assert.deepEqual(
      checkSettingsWrite(write, { ...CTX, stepUp: stepUp as StepUpState }),
      [{ rule: "step_up_invalid" }],
      JSON.stringify(stepUp),
    );
});

// Why: a duration may exceed what a number holds exactly; rounding would hide that the write is longer.
test("durations compare exactly past the safe integer range", () => {
  const stage = (hold: string): SettingsWriteCommand => raw(`{"leases.max_wait_hold":"${hold}"}`, "stage");
  const ctx = { ...CTX, below: { "leases.max_wait_hold": "9007199254740992ms" } };
  assert.deepEqual(rules(checkSettingsWrite(stage("9007199254740993ms"), ctx)), ["loosened_above_project"]);
  assert.deepEqual(checkSettingsWrite(stage("9007199254740992ms"), ctx), []);
  // A month has no fixed length, so days cannot be shown to be shorter.
  const month = { ...CTX, below: { "leases.max_wait_hold": "1mo" } };
  assert.deepEqual(rules(checkSettingsWrite(stage("1d"), month)), ["loosened_above_project"]);
});

// Why: stored prior values must belong to the written layer, and a user-only switch below the user layer
// cannot legitimately differ from its shipped default; both must fail closed instead of surviving or being repaired.
test("stored values are validated against their layer bounds and user-only defaults below user", () => {
  const machineWrite: SettingsWriteCommand = {
    commandId: JSON.parse('"cmd-6"'),
    layer: "machine",
    scopeId: "m-1",
    expectedRevision: 1,
    patch: { "machine.parallelism.max_sessions": 8 },
  };
  assert.deepEqual(checkSettingsWrite(machineWrite, CTX), []);
  assert.deepEqual(
    checkSettingsWrite(machineWrite, { ...CTX, prior: { "decide.hosted.enabled": true } }),
    [{ rule: "invalid_context", part: "prior" }],
    "user-only switch in machine prior",
  );
  assert.deepEqual(
    checkSettingsWrite(machineWrite, { ...CTX, prior: { "auth.allow_token_in_sandbox.claude": true } }),
    [{ rule: "invalid_context", part: "prior" }],
    "token switch in machine prior",
  );

  const tokenKey = "auth.allow_token_in_sandbox.claude";
  const hostedKey = "decide.hosted.enabled";
  const userResetToken = raw(`{"${tokenKey}":null}`, "user");
  const userResetHosted = raw(`{"${hostedKey}":null}`, "user");
  const tokenGrant = { ...GRANT, keys: [tokenKey] };
  const hostedGrant = { ...GRANT, keys: [hostedKey] };

  assert.deepEqual(
    checkSettingsWrite(userResetToken, { ...CTX, below: { [tokenKey]: true }, grant: tokenGrant }),
    [{ rule: "invalid_context", part: "below" }],
    "token switch true below user",
  );
  assert.deepEqual(
    checkSettingsWrite(userResetHosted, { ...CTX, below: { [hostedKey]: true }, grant: hostedGrant }),
    [{ rule: "invalid_context", part: "below" }],
    "hosted switch true below user",
  );
  assert.deepEqual(
    checkSettingsWrite(userResetHosted, { ...CTX, below: { [hostedKey]: false }, grant: hostedGrant }),
    [],
    "hosted switch at shipped default below user",
  );
});
