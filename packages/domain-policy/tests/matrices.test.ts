// The confidentiality and integrity matrices, cell by cell against the design's tables, the tier handling, and
// their composition: the stricter rule always wins, so no floor lowers a tier and no tier lowers a floor.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { EffectDeclaration, Labels } from "@acharapakha/factory-contracts";
import {
  type ConfidentialityCell,
  confidentialityCell,
  decide,
  type IntegrityCell,
  integrityCell,
  reachOf,
  tierHandling,
} from "../src/index.ts";
import { EFFECT_CLASSES, REACHES, SAFE } from "./effect-classes.ts";
import { CLEAN, S, U, US } from "./fixtures.ts";

const ALLOW: ConfidentialityCell = { kind: "allow", tainted: false };
const TAINTED: ConfidentialityCell = { kind: "allow", tainted: true };
const CHECK: ConfidentialityCell = { kind: "destination_check" };
const FLOOR: ConfidentialityCell = { kind: "confidentiality_floor" };
const RELEASE: ConfidentialityCell = { kind: "release_path" };

const PROPOSERS: readonly [string, Labels][] = [
  ["clean", CLEAN],
  ["U", U],
  ["S", S],
  ["US", US],
];

/** The confidentiality table, row by proposer, column by reach, for a non-shipping effect that is not a delivery. */
const CONFIDENTIALITY: Record<string, readonly ConfidentialityCell[]> = {
  clean: [ALLOW, ALLOW, ALLOW, ALLOW],
  U: [ALLOW, ALLOW, ALLOW, TAINTED],
  S: [ALLOW, ALLOW, ALLOW, ALLOW],
  US: [ALLOW, CHECK, FLOOR, FLOOR],
};

test("every confidentiality cell matches the table", () => {
  for (const [name, labels] of PROPOSERS)
    REACHES.forEach((reach, i) => {
      const effect = { shipping: false, deliversToContext: false };
      assert.deepEqual(confidentialityCell(labels, reach, effect), CONFIDENTIALITY[name]?.[i], `${name} ${reach}`);
    });
});

test("a sensitive, trusted proposer delivering into a context with discretionary egress takes the release path", () => {
  const effect = { shipping: false, deliversToContext: true };
  assert.deepEqual(confidentialityCell(S, "outside", effect), RELEASE);
  for (const reach of ["local", "project_inert", "project_active"] as const)
    assert.deepEqual(confidentialityCell(S, reach, effect), ALLOW, reach);
  assert.deepEqual(confidentialityCell(US, "outside", effect), FLOOR, "U and S stays at the floor");
  assert.deepEqual(confidentialityCell(CLEAN, "outside", effect), ALLOW);
});

test("the destination check never applies to a shipping effect: a U and S proposer meets the floor instead", () => {
  const effect = { shipping: true, deliversToContext: false };
  assert.deepEqual(confidentialityCell(US, "project_inert", effect), FLOOR);
  assert.deepEqual(confidentialityCell(US, "local", effect), ALLOW);
});

test("every integrity cell matches the table", () => {
  const table: [Labels, boolean, IntegrityCell][] = [
    [CLEAN, false, { kind: "per_tier" }],
    [CLEAN, true, { kind: "ship_policy" }],
    [S, false, { kind: "per_tier" }],
    [S, true, { kind: "ship_policy" }],
    [U, false, { kind: "per_tier" }],
    [U, true, { kind: "integrity_floor" }],
    [US, false, { kind: "per_tier" }],
    [US, true, { kind: "integrity_floor" }],
  ];
  for (const [labels, shipping, expected] of table)
    assert.deepEqual(integrityCell(labels, shipping), expected, JSON.stringify([labels, shipping]));
});

test("each tier has its handling", () => {
  assert.equal(tierHandling("T0"), "automatic_logged");
  assert.equal(tierHandling("T1"), "automatic_notified");
  assert.equal(tierHandling("T2"), "action_approval");
  assert.equal(tierHandling("T3"), "owner_step_up");
});

const LEVEL = ["none", "action", "owner", "owner_step_up"];
const TIER_LEVEL = { T0: "none", T1: "none", T2: "action", T3: "owner_step_up" } as const;

test("decide takes the stricter of tier, ship policy and floors, and only a floor asks for an untainted approver", () => {
  const cells: ConfidentialityCell[] = [ALLOW, TAINTED, CHECK, FLOOR, RELEASE];
  const integrity: IntegrityCell[] = [{ kind: "per_tier" }, { kind: "ship_policy" }, { kind: "integrity_floor" }];
  for (const tier of ["T0", "T1", "T2", "T3"] as const)
    for (const c of cells)
      for (const i of integrity) {
        const d = decide(tier, c, i);
        const at = (level: string) => LEVEL.indexOf(d.approval) >= LEVEL.indexOf(level);
        const where = `${tier} ${c.kind} ${i.kind}`;
        assert.ok(at(TIER_LEVEL[tier]), `${where}: below the tier`);
        const floor = c.kind === "confidentiality_floor" || i.kind === "integrity_floor";
        assert.equal(d.untaintedApprover, floor, where);
        if (floor || c.kind === "release_path") assert.ok(at("action"), `${where}: a floor needs an approval`);
        if (i.kind !== "per_tier") assert.ok(at("owner"), `${where}: shipping goes to the owner, tainted or not`);
        assert.equal(d.destinationCheck, c.kind === "destination_check", where);
        assert.equal(d.releasePath, c.kind === "release_path", where);
        assert.equal(d.tainted, c.kind === "allow" && c.tainted, where);
      }
  assert.deepEqual(decide("T1", ALLOW, { kind: "per_tier" }).approval, "none");
  assert.deepEqual(decide("T0", CHECK, { kind: "per_tier" }).approval, "none", "the destination check needs no human");
});

test("over every effect class, a U and S proposer never dispatches above project_inert without an untainted approval", () => {
  const facts = [
    SAFE,
    { ...SAFE, triggers_executor: "unknown" as const },
    { ...SAFE, destination: "unknown" as const },
  ];
  for (const d of EFFECT_CLASSES)
    for (const live of facts) {
      const reach = reachOf(d, live);
      const decision = evaluate(d, reach, US);
      if (reach === "project_active" || reach === "outside" || d.shipping)
        assert.ok(decision.untaintedApprover && decision.approval !== "none", `${d.effectClass} at ${reach}`);
    }
});

function evaluate(d: EffectDeclaration, reach: EffectDeclaration["reach_floor"], proposer: Labels) {
  const c = confidentialityCell(proposer, reach, { shipping: d.shipping, deliversToContext: false });
  return decide(d.tier, c, integrityCell(proposer, d.shipping));
}
