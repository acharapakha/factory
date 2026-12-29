// reachOf over every v1 effect class: the floor holds under safe facts, live facts only raise it, and every
// unknown fact is restrictive. checkDeclaration refuses a manifest that would weaken the unknown-executor rule.
import { describe, expect, it } from "bun:test";
import type { EffectDeclaration } from "@acharapakha/factory-contracts";
import { checkDeclaration, type LiveFacts, type Reach, reachOf, widerReach } from "../src/index.ts";
import { CONTAINED, EFFECT_CLASSES, rank, SAFE } from "./effect-classes.ts";

function byName(name: string): EffectDeclaration {
  const d = EFFECT_CLASSES.find((c) => c.effectClass === name);
  if (!d) expect.unreachable(name);
  return d;
}

describe("reach", () => {
  it("every effect class evaluates to its declared floor when every fact is safe", () => {
    for (const d of EFFECT_CLASSES) expect(reachOf(d, SAFE), d.effectClass).toBe(d.reach_floor);
  });

  it("a destination not verified inside the boundary is outside, for every class", () => {
    for (const d of EFFECT_CLASSES)
      for (const destination of ["outside", "unknown"] as const)
        expect(reachOf(d, { ...SAFE, destination }), `${d.effectClass} ${destination}`).toBe("outside");
  });

  it("every declared fact that is unknown or missing raises the class to at least project_active", () => {
    for (const d of EFFECT_CLASSES)
      for (const fact of d.live_facts) {
        const missing: LiveFacts = { ...SAFE };
        Reflect.deleteProperty(missing, fact);
        const facts: LiveFacts[] = [{ ...SAFE, [fact]: "unknown" }, missing];
        for (const live of facts) {
          const r = reachOf(d, live);
          if (!(rank(r) >= rank("project_active"))) expect.unreachable(`${d.effectClass}: ${fact} unknown gave ${r}`);
          if (!(rank(r) >= rank(d.reach_floor))) expect.unreachable();
        }
      }
  });

  it("a fact name the domain does not know is unknown, so restrictive", () => {
    const d: EffectDeclaration = { ...byName("git_push"), live_facts: ["team_visibility"] };
    expect(reachOf(d, SAFE)).toBe("project_active");
  });

  it("a public repo or an audience wider than the project is outside", () => {
    const push = byName("git_push");
    expect(reachOf(push, { ...SAFE, repo_visibility: "public" })).toBe("outside");
    expect(reachOf(push, { ...SAFE, audience: "wider" })).toBe("outside");
  });

  it("a delivery to a context that holds discretionary egress is outside, and unknown egress is too", () => {
    const send = byName("pipeline_send");
    expect(reachOf(send, { ...SAFE, recipient_egress: true })).toBe("outside");
    expect(reachOf(send, { ...SAFE, recipient_egress: "unknown" })).toBe("outside");
  });

  it("a triggered path counts as contained only when runner, probe and destinations are all proven", () => {
    const push = byName("git_push");
    expect(reachOf(push, { ...SAFE, triggers_executor: [CONTAINED] })).toBe("project_inert");
    expect(reachOf(push, { ...SAFE, integrations: [CONTAINED] })).toBe("project_inert");
    for (const field of ["listedRunner", "probeCurrent", "destinationsInside"] as const)
      for (const value of [false, "unknown"] as const) {
        const path = { ...CONTAINED, [field]: value };
        expect(reachOf(push, { ...SAFE, triggers_executor: [CONTAINED, path] }), field).toBe("project_active");
        expect(reachOf(push, { ...SAFE, integrations: [path] }), field).toBe("project_active");
      }
  });

  it("an unknown executor trigger takes the declared on_unknown, never below project_active", () => {
    const push = byName("git_push");
    const outside: EffectDeclaration = { ...push, triggers_executor: { probe: "p", on_unknown: "outside" } };
    expect(reachOf(push, { ...SAFE, triggers_executor: "unknown" })).toBe("project_active");
    expect(reachOf(outside, { ...SAFE, triggers_executor: "unknown" })).toBe("outside");
    for (const weak of ["local", "project_inert"] as const) {
      const weaker: EffectDeclaration = {
        ...push,
        triggers_executor: {
          probe: "p",
          on_unknown: weak as unknown as EffectDeclaration["triggers_executor"]["on_unknown"],
        },
      };
      expect(reachOf(weaker, { ...SAFE, triggers_executor: "unknown" }), weak).toBe("project_active");
    }
  });

  it("widerReach and reachOf fail closed to outside on unrecognized runtime reach values", () => {
    const invalid = "invalid_reach" as unknown as Reach;
    expect(widerReach(invalid, "local")).toBe("outside");
    expect(widerReach("local", invalid)).toBe("outside");
    expect(widerReach(invalid, invalid)).toBe("outside");
    const badFloor: EffectDeclaration = { ...byName("git_push"), reach_floor: invalid };
    expect(reachOf(badFloor, SAFE)).toBe("outside");
  });

  it("checkDeclaration accepts a well-formed declaration and rejects a weaker on_unknown", () => {
    const push = byName("git_push");
    expect(checkDeclaration(JSON.parse(JSON.stringify(push)))).toStrictEqual({ ok: true, value: push });
    for (const weak of ["local", "project_inert"]) {
      const manifest: unknown = JSON.parse(
        JSON.stringify({ ...push, triggers_executor: { probe: "p", on_unknown: weak } }),
      );
      const r = checkDeclaration(manifest);
      expect(r.ok, weak).toBe(false);
      if (!r.ok) expect(r.error[0] ?? "").toMatch(/on_unknown is weaker/);
    }
    const wrongType: unknown = JSON.parse(
      JSON.stringify({ ...push, triggers_executor: { probe: "p", on_unknown: 3 } }),
    );
    const r = checkDeclaration(wrongType);
    if (r.ok !== false) expect.unreachable();
    if (!r.ok) expect(r.error[0] ?? "", "a wrong type is not reported as weaker").not.toMatch(/weaker/);
  });

  it("checkDeclaration rejects a declaration missing reach, shipping or caller_controlled", () => {
    for (const field of ["reach_floor", "shipping", "caller_controlled"] as const) {
      const { [field]: _, ...rest } = byName("git_push");
      expect(checkDeclaration(rest).ok, field).toBe(false);
    }
  });

  it("an adverse fact the declaration does not name still raises the reach", () => {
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
      expect<unknown>(reachOf(bare, { destination: "inside", ...facts }), JSON.stringify(facts)).toBe(expected);
    expect(reachOf(bare, { destination: "inside" })).toBe("project_inert");
  });

  it("checkDeclaration rejects a missing or malformed on_unknown or executor trigger", () => {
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
      expect(r.ok, why).toBe(false);
      if (!r.ok) if (!(r.error.length > 0)) expect.unreachable(`${why}: the refusal names a problem`);
    }
  });
});
