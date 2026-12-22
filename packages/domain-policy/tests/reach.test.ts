// reachOf over every v1 effect class: the floor holds under safe facts, live facts only raise it, and every
// unknown fact is restrictive. checkDeclaration refuses a manifest that would weaken the unknown-executor rule.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { EffectDeclaration } from "@acharapakha/factory-contracts";
import { checkDeclaration, type LiveFacts, type Reach, reachOf, widerReach } from "../src/index.ts";
import { CONTAINED, EFFECT_CLASSES, rank, SAFE } from "./effect-classes.ts";

function byName(name: string): EffectDeclaration {
  const d = EFFECT_CLASSES.find((c) => c.effectClass === name);
  assert.ok(d, name);
  return d;
}

test("every effect class evaluates to its declared floor when every fact is safe", () => {
  for (const d of EFFECT_CLASSES) assert.equal(reachOf(d, SAFE), d.reach_floor, d.effectClass);
});

test("a destination not verified inside the boundary is outside, for every class", () => {
  for (const d of EFFECT_CLASSES)
    for (const destination of ["outside", "unknown"] as const)
      assert.equal(reachOf(d, { ...SAFE, destination }), "outside", `${d.effectClass} ${destination}`);
});

test("every declared fact that is unknown or missing raises the class to at least project_active", () => {
  for (const d of EFFECT_CLASSES)
    for (const fact of d.live_facts) {
      const missing: LiveFacts = { ...SAFE };
      Reflect.deleteProperty(missing, fact);
      const facts: LiveFacts[] = [{ ...SAFE, [fact]: "unknown" }, missing];
      for (const live of facts) {
        const r = reachOf(d, live);
        assert.ok(rank(r) >= rank("project_active"), `${d.effectClass}: ${fact} unknown gave ${r}`);
        assert.ok(rank(r) >= rank(d.reach_floor));
      }
    }
});

test("a fact name the domain does not know is unknown, so restrictive", () => {
  const d: EffectDeclaration = { ...byName("git_push"), live_facts: ["team_visibility"] };
  assert.equal(reachOf(d, SAFE), "project_active");
});

test("a public repo or an audience wider than the project is outside", () => {
  const push = byName("git_push");
  assert.equal(reachOf(push, { ...SAFE, repo_visibility: "public" }), "outside");
  assert.equal(reachOf(push, { ...SAFE, audience: "wider" }), "outside");
});

test("a delivery to a context that holds discretionary egress is outside, and unknown egress is too", () => {
  const send = byName("pipeline_send");
  assert.equal(reachOf(send, { ...SAFE, recipient_egress: true }), "outside");
  assert.equal(reachOf(send, { ...SAFE, recipient_egress: "unknown" }), "outside");
});

test("a triggered path counts as contained only when runner, probe and destinations are all proven", () => {
  const push = byName("git_push");
  assert.equal(reachOf(push, { ...SAFE, triggers_executor: [CONTAINED] }), "project_inert");
  assert.equal(reachOf(push, { ...SAFE, integrations: [CONTAINED] }), "project_inert");
  for (const field of ["listedRunner", "probeCurrent", "destinationsInside"] as const)
    for (const value of [false, "unknown"] as const) {
      const path = { ...CONTAINED, [field]: value };
      assert.equal(reachOf(push, { ...SAFE, triggers_executor: [CONTAINED, path] }), "project_active", field);
      assert.equal(reachOf(push, { ...SAFE, integrations: [path] }), "project_active", field);
    }
});

test("an unknown executor trigger takes the declared on_unknown, never below project_active", () => {
  const push = byName("git_push");
  const outside: EffectDeclaration = { ...push, triggers_executor: { probe: "p", on_unknown: "outside" } };
  assert.equal(reachOf(push, { ...SAFE, triggers_executor: "unknown" }), "project_active");
  assert.equal(reachOf(outside, { ...SAFE, triggers_executor: "unknown" }), "outside");
  for (const weak of ["local", "project_inert"] as const) {
    const weaker: EffectDeclaration = {
      ...push,
      triggers_executor: {
        probe: "p",
        on_unknown: weak as unknown as EffectDeclaration["triggers_executor"]["on_unknown"],
      },
    };
    assert.equal(reachOf(weaker, { ...SAFE, triggers_executor: "unknown" }), "project_active", weak);
  }
});

test("widerReach and reachOf fail closed to outside on unrecognized runtime reach values", () => {
  const invalid = "invalid_reach" as unknown as Reach;
  assert.equal(widerReach(invalid, "local"), "outside");
  assert.equal(widerReach("local", invalid), "outside");
  assert.equal(widerReach(invalid, invalid), "outside");
  const badFloor: EffectDeclaration = { ...byName("git_push"), reach_floor: invalid };
  assert.equal(reachOf(badFloor, SAFE), "outside");
});

test("checkDeclaration accepts a well-formed declaration and rejects a weaker on_unknown", () => {
  const push = byName("git_push");
  assert.deepEqual(checkDeclaration(JSON.parse(JSON.stringify(push))), { ok: true, value: push });
  for (const weak of ["local", "project_inert"]) {
    const manifest: unknown = JSON.parse(
      JSON.stringify({ ...push, triggers_executor: { probe: "p", on_unknown: weak } }),
    );
    const r = checkDeclaration(manifest);
    assert.equal(r.ok, false, weak);
    if (!r.ok) assert.match(r.error[0] ?? "", /on_unknown is weaker/);
  }
  const wrongType: unknown = JSON.parse(JSON.stringify({ ...push, triggers_executor: { probe: "p", on_unknown: 3 } }));
  const r = checkDeclaration(wrongType);
  assert.equal(r.ok, false);
  if (!r.ok) assert.doesNotMatch(r.error[0] ?? "", /weaker/, "a wrong type is not reported as weaker");
});

test("checkDeclaration rejects a declaration missing reach, shipping or caller_controlled", () => {
  for (const field of ["reach_floor", "shipping", "caller_controlled"] as const) {
    const { [field]: _, ...rest } = byName("git_push");
    assert.equal(checkDeclaration(rest).ok, false, field);
  }
});

test("an adverse fact the declaration does not name still raises the reach", () => {
  const bare: EffectDeclaration = { ...byName("tracker_status"), live_facts: [] };
  const adverse: [Partial<LiveFacts>, string][] = [
    [{ recipient_egress: true }, "outside"],
    [{ recipient_egress: "unknown" }, "outside"],
    [{ repo_visibility: "public" }, "outside"],
    [{ audience: "wider" }, "outside"],
    [{ audience: "unknown" }, "project_active"],
    [{ triggers_executor: "unknown" }, "project_active"],
    [{ integrations: [{ ...CONTAINED, probeCurrent: false }] }, "project_active"],
  ];
  for (const [facts, expected] of adverse)
    assert.equal(reachOf(bare, { destination: "inside", ...facts }), expected, JSON.stringify(facts));
  assert.equal(reachOf(bare, { destination: "inside" }), "project_inert");
});

test("checkDeclaration rejects a missing or malformed on_unknown or executor trigger", () => {
  const push = byName("git_push");
  const { triggers_executor: _, ...noTrigger } = push;
  const manifests: [string, unknown][] = [
    ["no triggers_executor", noTrigger],
    ["no on_unknown", { ...push, triggers_executor: { probe: "p" } }],
    ["null on_unknown", { ...push, triggers_executor: { probe: "p", on_unknown: null } }],
    ["empty on_unknown", { ...push, triggers_executor: { probe: "p", on_unknown: "" } }],
    ["upper-case on_unknown", { ...push, triggers_executor: { probe: "p", on_unknown: "OUTSIDE" } }],
    ["list on_unknown", { ...push, triggers_executor: { probe: "p", on_unknown: ["outside"] } }],
    ["triggers_executor a string", { ...push, triggers_executor: "project_active" }],
  ];
  for (const [why, manifest] of manifests) {
    const r = checkDeclaration(JSON.parse(JSON.stringify(manifest)));
    assert.equal(r.ok, false, why);
    if (!r.ok) assert.ok(r.error.length > 0, `${why}: the refusal names a problem`);
  }
});
