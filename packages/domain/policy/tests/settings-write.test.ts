// checkSettingsWrite: the settings write checks the contract cannot make because they need stored state (the
// layer's prior values, the layers below, the pack preset baseline) or the proofs behind the command's references.
import { describe, expect, it } from "bun:test";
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
  if (!result.ok) expect.unreachable();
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

/** A write as it arrives from outside the type system. */
const raw = (patch: string, layer = "project", scopeId = layer === "user" ? "_instance" : "s"): SettingsWriteCommand =>
  JSON.parse(
    `{"commandId":"cmd-5","layer":"${layer}","scopeId":"${scopeId}","expectedRevision":1,"patch":${patch},"stepUpProof":"su-1","privilegedGrantRef":"grant-1"}`,
  );

describe("settings write", () => {
  // Why: a project may tighten its pack preset freely, but a direct write looser than the preset would widen policy
  // with no explicit, cited delta; it is refused (supervised to standard is the design's example).
  it("a direct project write looser than the baseline needs a matching widen delta", () => {
    expect(checkSettingsWrite(project({ "policy.preset": "restricted" }), CTX)).toStrictEqual([]);
    expect(checkSettingsWrite(project({ "policy.preset": "supervised" }), CTX)).toStrictEqual([]);
    expect(checkSettingsWrite(project({ "policy.preset": "standard" }), CTX)).toStrictEqual([
      { rule: "loosened_without_widen", key: "policy.preset" },
    ]);
    expect(checkSettingsWrite(project({ "project.boundary": ["sys-a", "sys-b"] }), CTX)).toStrictEqual([
      { rule: "loosened_without_widen", key: "project.boundary" },
    ]);
    expect(checkSettingsWrite(project({ "project.boundary": [] }), CTX)).toStrictEqual([]);
    const widened = project({ "policy.preset": "standard", "policy.widen.{ruleId}": { "trusted-repo": delta() } });
    expect(checkSettingsWrite(widened, CTX)).toStrictEqual([]);
    const stored = { ...CTX, prior: { "policy.widen.{ruleId}": { "trusted-repo": delta() } } };
    expect(checkSettingsWrite(project({ "policy.preset": "standard" }), stored), "a stored delta counts").toStrictEqual(
      [],
    );
    const stale = {
      ...CTX,
      prior: { "policy.widen.{ruleId}": { "trusted-repo": delta({ fromBaseline: "restricted" }) } },
    };
    expect(
      rules(checkSettingsWrite(project({ "policy.preset": "standard" }), stale)),
      "a delta from an older baseline does not",
    ).toStrictEqual(["loosened_without_widen"]);
    const removed = project({ "policy.preset": "standard", "policy.widen.{ruleId}": { "trusted-repo": null } });
    expect(rules(checkSettingsWrite(removed, stored)), "a removed one does not").toStrictEqual([
      "loosened_without_widen",
    ]);
  });

  // Why: two values that restrict in different ways have no order, so switching between them gives up a restriction and
  // needs the same delta as any loosening; a mode that only restricts needs none.
  it("a project write to an independent restriction needs a widen delta", () => {
    const ctx = {
      ...CTX,
      baseline: {
        "ci.tainted_mode": "after_approval",
        "policy.research.mode": "code_first",
        "research.sensitive_web": "release",
      },
    } as const;
    const loosened = ["loosened_without_widen"];
    expect(rules(checkSettingsWrite(project({ "ci.tainted_mode": "restricted_runner" }), ctx))).toStrictEqual(loosened);
    expect(rules(checkSettingsWrite(project({ "research.sensitive_web": "trusted_origins" }), ctx))).toStrictEqual(
      loosened,
    );
    expect(checkSettingsWrite(project({ "ci.tainted_mode": "deny" }), ctx)).toStrictEqual([]);
    expect(checkSettingsWrite(project({ "policy.research.mode": "web_only" }), ctx)).toStrictEqual([]);
    const codeOnly = { ...ctx, baseline: { "policy.research.mode": "code_only" } } as const;
    expect(rules(checkSettingsWrite(project({ "policy.research.mode": "web_only" }), codeOnly))).toStrictEqual(
      loosened,
    );
  });

  // Why: an unknown baseline cannot show a write is not a loosening, so it fails closed.
  it("a widenable key without a baseline counts as loosened", () => {
    expect(rules(checkSettingsWrite(project({ "taint.pinned_dependencies": "untrusted" }), CTX))).toStrictEqual([
      "loosened_without_widen",
    ]);
  });

  // Why: the delta must widen from the preset that is really stored; a delta naming another baseline would widen
  // something the owner never saw.
  it("a widen delta must name the stored baseline", () => {
    const wrong = project({ "policy.widen.{ruleId}": { r: delta({ fromBaseline: "restricted" }) } });
    expect(checkSettingsWrite(wrong, CTX)).toStrictEqual([
      { rule: "widen_baseline_mismatch", key: "policy.widen.{ruleId}", ruleId: "r" },
    ]);
    const noBaseline = { ...CTX, baseline: {} };
    expect(rules(checkSettingsWrite(project({ "policy.widen.{ruleId}": { r: delta() } }), noBaseline))).toStrictEqual([
      "widen_baseline_mismatch",
    ]);
  });

  // Why: layers above the project only narrow; a stage that raises a ceiling the layers below set would widen it.
  it("a write above the project layer may not loosen an ordered key", () => {
    const stage = (hold: string): SettingsWriteCommand => ({
      commandId: JSON.parse('"cmd-2"'),
      layer: "stage",
      scopeId: "stage-1",
      expectedRevision: 1,
      patch: { "leases.max_wait_hold": hold },
    });
    const ctx = { ...CTX, below: { "leases.max_wait_hold": "4h" } };
    expect(checkSettingsWrite(stage("2h"), ctx)).toStrictEqual([]);
    expect(checkSettingsWrite(stage("240m"), ctx)).toStrictEqual([]);
    expect(checkSettingsWrite(stage("1d"), ctx)).toStrictEqual([
      { rule: "loosened_above_project", key: "leases.max_wait_hold" },
    ]);
    expect(rules(checkSettingsWrite(stage("2h"), CTX)), "nothing below to compare").toStrictEqual([
      "loosened_above_project",
    ]);
  });

  // Why: deny entries are only ever added; a replacement list that leaves one out would silently remove a denial.
  it("a union_deny replacement list may not drop a stored entry", () => {
    const ctx = { ...CTX, prior: { "policy.hard_deny": ["deny-a", "deny-b"] } };
    const write = (list: string[]): SettingsWriteCommand => ({
      commandId: JSON.parse('"cmd-3"'),
      layer: "session",
      scopeId: "sess-1",
      expectedRevision: 1,
      patch: { "policy.hard_deny": list },
      stepUpProof: "su-1",
    });
    expect(checkSettingsWrite(write(["deny-a", "deny-b", "deny-c"]), ctx)).toStrictEqual([]);
    expect(checkSettingsWrite(write(["deny-b"]), ctx)).toStrictEqual([
      { rule: "deny_entry_dropped", key: "policy.hard_deny", entries: ["deny-a"] },
    ]);
  });

  // Why: a committed recovery proof has no TOTP step to persist.
  it("a gated write accepts a recovery proof from the challenge machine", () => {
    const proof = { challengeId: "su-1", approvalId: "ap-1", aggregateDigest: DIGEST, method: "recovery" } as const;
    const issued = issueChallenge({ ...proof, issuedAt: at(1000) });
    const result = stepUpTransition(issued, { type: "proof_received", proof, at: at(1000) });
    if (!result.ok) expect.unreachable();
    expect(
      checkSettingsWrite(project({ "policy.preset": "restricted" }), { ...CTX, stepUp: result.value.state }),
    ).toStrictEqual([]);
  });

  // Why: the contract only checks that a step-up reference is present; it must name a verified challenge bound to this
  // very write, or any old or foreign proof would authorize a T3 change.
  it("a gated write needs a verified step-up for this write's digest", () => {
    const write = project({ "policy.preset": "restricted" });
    expect(checkSettingsWrite(write, CTX)).toStrictEqual([]);
    const stored = verified("su-1", DIGEST);
    if (!(stored.tag === "verified")) expect.unreachable();
    const { timeStep: _step, ...ref } = { timeStep: 1, ...stored.proof };
    const bad: [string, Partial<SettingsWriteContext>][] = [
      ["a yes, which counts for a merge only", { stepUp: { ...stored, proof: { ...ref, method: "yes" } } }],
      ["other digest", { stepUp: verified("su-1", "sha256:other") }],
      ["other challenge", { stepUp: verified("su-2", DIGEST) }],
      [
        "not verified",
        {
          stepUp: issueChallenge({ challengeId: "su-1", approvalId: "ap-1", aggregateDigest: DIGEST, issuedAt: at(0) }),
        },
      ],
    ];
    for (const [what, over] of bad)
      expect(rules(checkSettingsWrite(write, { ...CTX, ...over })), what).toStrictEqual(["step_up_invalid"]);
    const { stepUp: _, ...noStepUp } = CTX;
    expect(rules(checkSettingsWrite(write, noStepUp)), "missing").toStrictEqual(["step_up_invalid"]);
  });

  // Why: a verified step-up is not an open-ended capability: it authorizes its write only within the challenge's own
  // five-minute life, and a missing, unreadable or out-of-window time fails closed.
  it("a verified step-up authorizes a gated write only within the challenge's life", () => {
    const write = project({ "policy.preset": "restricted" });
    const issuedMs = 1_000;
    const expiresMs = 1_000 + 5 * 60_000;
    expect(checkSettingsWrite(write, { ...CTX, now: at(issuedMs) }), "at issue").toStrictEqual([]);
    expect(checkSettingsWrite(write, { ...CTX, now: at(expiresMs - 1) }), "1ms before expiry").toStrictEqual([]);
    expect(rules(checkSettingsWrite(write, { ...CTX, now: at(expiresMs) })), "at exact expiry").toStrictEqual([
      "step_up_invalid",
    ]);
    expect(rules(checkSettingsWrite(write, { ...CTX, now: at(expiresMs + 1) })), "after expiry").toStrictEqual([
      "step_up_invalid",
    ]);
    expect(
      rules(checkSettingsWrite(write, { ...CTX, now: at(issuedMs - 1) })),
      "challenge issued in the future",
    ).toStrictEqual(["step_up_invalid"]);
    const proof = CTX.stepUp;
    if (!(proof?.tag === "verified")) expect.unreachable();
    const shorter: StepUpState = { ...proof, challenge: { ...proof.challenge, expiresAt: at(2_000) } };
    expect(
      checkSettingsWrite(write, { ...CTX, stepUp: shorter, now: at(1_999) }),
      "before shorter expiry",
    ).toStrictEqual([]);
    expect(
      rules(checkSettingsWrite(write, { ...CTX, stepUp: shorter, now: at(2_000) })),
      "at shorter expiry",
    ).toStrictEqual(["step_up_invalid"]);
    const { now: _, ...noNow } = CTX;
    expect(rules(checkSettingsWrite(write, noNow)), "missing time").toStrictEqual(["step_up_invalid"]);
    const nowKey: string = "now";
    for (const bad of [null, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 1.5, -1, "1000"])
      expect(rules(checkSettingsWrite(write, { ...CTX, [nowKey]: bad })), `unreadable time ${bad}`).toStrictEqual([
        "step_up_invalid",
      ]);
  });

  // Why: a `now` getter must be read once per decision, or distinct readings across validation and window bounds can
  // authorize an expired proof.
  it("checkSettingsWrite reads ctx.now once per decision", () => {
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
    expect(
      rules(checkSettingsWrite(write, clock([at(301_000), at(301_000), at(999)]))),
      "every reading outside [1000, 301000)",
    ).toStrictEqual(["step_up_invalid"]);
    expect(
      checkSettingsWrite(write, clock([at(1_000), at(301_000)])),
      "valid at the single decision read",
    ).toStrictEqual([]);
  });

  // Why: a challenge verified after `now` must not authorize an earlier write (`issuedAt <= verifiedAt <= now < expiresAt`).
  it("a gated write requires issuedAt <= verifiedAt <= now < expiresAt", () => {
    const write = project({ "policy.preset": "restricted" });
    const stepUp = verified("su-1", DIGEST, at(1_000), at(2_000));
    expect(rules(checkSettingsWrite(write, { ...CTX, stepUp, now: at(1_999) })), "before verification").toStrictEqual([
      "step_up_invalid",
    ]);
    expect(checkSettingsWrite(write, { ...CTX, stepUp, now: at(2_000) }), "at verification").toStrictEqual([]);
    expect(checkSettingsWrite(write, { ...CTX, stepUp, now: at(300_999) }), "before expiry").toStrictEqual([]);
  });

  // Why: a t3_citation key also needs an active privileged grant that covers that key for this write, and a widening
  // must cite the grant's own citation.
  it("a t3_citation key needs an active grant for the key, this write and the delta's citation", () => {
    const write = project({ "project.ship_gate.policy": "always_ask" });
    expect(checkSettingsWrite(write, CTX)).toStrictEqual([]);
    const { grant: _, ...noGrant } = CTX;
    expect(rules(checkSettingsWrite(write, noGrant)), "missing").toStrictEqual(["grant_invalid"]);
    const bad: [string, PrivilegedGrant][] = [
      ["inactive", { ...GRANT, active: false }],
      ["other write", { ...GRANT, writeDigest: "sha256:other" }],
      ["other ref", { ...GRANT, grantRef: "grant-2" }],
      ["key not covered", { ...GRANT, keys: ["policy.widen.{ruleId}"] }],
    ];
    for (const [what, grant] of bad)
      expect(rules(checkSettingsWrite(write, { ...CTX, grant })), what).toStrictEqual(["grant_invalid"]);
    const otherCitation = project({ "policy.widen.{ruleId}": { r: delta({ citationRef: "cite-2" }) } });
    expect(rules(checkSettingsWrite(otherCitation, CTX))).toStrictEqual(["grant_invalid"]);
  });

  // Why: unsetting a key is a write too: at the project it falls back to the value below, which must not be looser
  // than the baseline.
  it("an unset is checked as the value it falls back to", () => {
    const below = { ...CTX, below: { "policy.preset": "standard" as const } };
    expect(rules(checkSettingsWrite(project({ "policy.preset": null }), below))).toStrictEqual([
      "loosened_without_widen",
    ]);
    const strict = { ...CTX, below: { "policy.preset": "supervised" as const } };
    expect(checkSettingsWrite(project({ "policy.preset": null }), strict)).toStrictEqual([]);
  });

  // Why: a key the catalogue does not hold exactly has no rule to check it, so it must be refused, never skipped.
  it("a key the catalogue does not hold exactly is an unknown_key", () => {
    for (const key of ["policy.presets", "Policy.Preset", "policy", "__proto__", "constructor", "toString"])
      expect(checkSettingsWrite(raw(`{"${key}":{"preset":"standard"}}`), CTX)).toStrictEqual([
        { rule: "unknown_key", key },
      ]);
  });

  // Why: input that bypassed the contract validator must still fail closed; a value no rule can read would otherwise
  // pass each rule by matching nothing.
  it("a command the contract does not accept is refused as a whole", () => {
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
      expect(checkSettingsWrite(command, CTX), what).toStrictEqual([{ rule: "invalid_command" }]);
  });

  // Why: the checks compare against stored state; state they cannot read would show no loosening and no dropped denial.
  it("stored state the catalogue does not accept refuses the write", () => {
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
      expect<unknown>(checkSettingsWrite(write, ctx), part).toStrictEqual([{ rule: "invalid_context", part }]);
  });

  // Why: a stored value stays allowed only while its delta does; removing or narrowing the delta alone would leave the
  // project widened with nothing that authorizes it.
  it("removing or narrowing a delta that a stored widened value relies on is a loosening", () => {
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
    expect<unknown>(checkSettingsWrite(project({ "policy.widen.{ruleId}": { r: null } }), wide)).toStrictEqual(
      loosened,
    );
    expect<unknown>(
      checkSettingsWrite(project({ "policy.widen.{ruleId}": { r: boundary(["sys-a", "sys-c"]) } }), wide),
    ).toStrictEqual(loosened);
    const both = project({ "policy.widen.{ruleId}": { r: null }, "project.boundary": ["sys-a"] });
    expect(checkSettingsWrite(both, wide), "narrowed in the same write").toStrictEqual([]);
    const moved = project({ "policy.widen.{ruleId}": { r: null, r2: boundary(["sys-b", "sys-a"]) } });
    expect(checkSettingsWrite(moved, wide), "another delta still allows it").toStrictEqual([]);
    // With no project value the key resolves to the value below, which must not be looser than the baseline either.
    const dropOther = project({ "policy.widen.{ruleId}": { other: null } });
    const preset = [{ rule: "loosened_without_widen", key: "policy.preset" }];
    expect(checkSettingsWrite(dropOther, { ...wide, below: { "policy.preset": "supervised" } })).toStrictEqual([]);
    expect<unknown>(checkSettingsWrite(dropOther, { ...wide, below: { "policy.preset": "standard" } })).toStrictEqual(
      preset,
    );
    expect<unknown>(checkSettingsWrite(dropOther, wide), "an unknown value below").toStrictEqual(preset);
  });

  // Why: turning on hosted decisions is an owner decision; the grant must cite it, whether the write sets the flag or
  // unsets it, and a grant that lacks any part proves nothing.
  it("a hosted decisions write needs a complete grant with its citation", () => {
    const KEY = "decide.hosted.enabled";
    const grant = { ...GRANT, keys: [KEY] };
    const below = { [KEY]: false };
    for (const value of ["true", "null"]) {
      const write = raw(`{"${KEY}":${value}}`, "user");
      expect(checkSettingsWrite(write, { ...CTX, below, grant }), value).toStrictEqual([]);
      for (const part of ["citationRef", "grantRef", "writeDigest", "keys", "active"])
        for (const broken of [undefined, null, ""]) {
          const ctx = { ...CTX, below, grant: { ...grant, [part]: broken } };
          expect(checkSettingsWrite(write, ctx), `${value} ${part} ${broken}`).toStrictEqual([
            { rule: "grant_invalid" },
          ]);
        }
      const none = { ...CTX, below, grant: JSON.parse("null") };
      expect(checkSettingsWrite(write, none), "a null grant").toStrictEqual([{ rule: "grant_invalid" }]);
      const text = { ...CTX, below, grant: { ...grant, keys: JSON.parse(`"${KEY}"`) } };
      expect(checkSettingsWrite(write, text), "keys as a string").toStrictEqual([{ rule: "grant_invalid" }]);
    }
  });

  // Why: a stored proof must still match its challenge and carry the evidence for its method.
  it("an incomplete or mismatched stored step-up proof does not authorize a write", () => {
    const write = project({ "policy.preset": "restricted" });
    const state = verified("su-1", DIGEST);
    if (!(state.tag === "verified")) expect.unreachable();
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
      expect(
        checkSettingsWrite(write, { ...CTX, stepUp: stepUp as StepUpState }),
        JSON.stringify(stepUp),
      ).toStrictEqual([{ rule: "step_up_invalid" }]);
  });

  // Why: a duration may exceed what a number holds exactly; rounding would hide that the write is longer.
  it("durations compare exactly past the safe integer range", () => {
    const stage = (hold: string): SettingsWriteCommand => raw(`{"leases.max_wait_hold":"${hold}"}`, "stage");
    const ctx = { ...CTX, below: { "leases.max_wait_hold": "9007199254740992ms" } };
    expect(rules(checkSettingsWrite(stage("9007199254740993ms"), ctx))).toStrictEqual(["loosened_above_project"]);
    expect(checkSettingsWrite(stage("9007199254740992ms"), ctx)).toStrictEqual([]);
    // A month has no fixed length, so days cannot be shown to be shorter.
    const month = { ...CTX, below: { "leases.max_wait_hold": "1mo" } };
    expect(rules(checkSettingsWrite(stage("1d"), month))).toStrictEqual(["loosened_above_project"]);
  });

  // Why: stored prior values must belong to the written layer, and a user-only switch below the user layer
  // cannot legitimately differ from its shipped default; both must fail closed instead of surviving or being repaired.
  it("stored values are validated against their layer bounds and user-only defaults below user", () => {
    const machineWrite: SettingsWriteCommand = {
      commandId: JSON.parse('"cmd-6"'),
      layer: "machine",
      scopeId: "m-1",
      expectedRevision: 1,
      patch: { "machine.parallelism.max_sessions": 8 },
    };
    expect(checkSettingsWrite(machineWrite, CTX)).toStrictEqual([]);
    expect(
      checkSettingsWrite(machineWrite, { ...CTX, prior: { "decide.hosted.enabled": true } }),
      "user-only switch in machine prior",
    ).toStrictEqual([{ rule: "invalid_context", part: "prior" }]);
    expect(
      checkSettingsWrite(machineWrite, { ...CTX, prior: { "auth.allow_token_in_sandbox.claude": true } }),
      "token switch in machine prior",
    ).toStrictEqual([{ rule: "invalid_context", part: "prior" }]);

    const tokenKey = "auth.allow_token_in_sandbox.claude";
    const hostedKey = "decide.hosted.enabled";
    const userResetToken = raw(`{"${tokenKey}":null}`, "user");
    const userResetHosted = raw(`{"${hostedKey}":null}`, "user");
    const tokenGrant = { ...GRANT, keys: [tokenKey] };
    const hostedGrant = { ...GRANT, keys: [hostedKey] };

    expect(
      checkSettingsWrite(userResetToken, { ...CTX, below: { [tokenKey]: true }, grant: tokenGrant }),
      "token switch true below user",
    ).toStrictEqual([{ rule: "invalid_context", part: "below" }]);
    expect(
      checkSettingsWrite(userResetHosted, { ...CTX, below: { [hostedKey]: true }, grant: hostedGrant }),
      "hosted switch true below user",
    ).toStrictEqual([{ rule: "invalid_context", part: "below" }]);
    expect(
      checkSettingsWrite(userResetHosted, { ...CTX, below: { [hostedKey]: false }, grant: hostedGrant }),
      "hosted switch at shipped default below user",
    ).toStrictEqual([]);
  });
});
