// The confidentiality and integrity matrices, cell by cell against the design's tables, the tier handling, and
// their composition: the stricter rule always wins, so no floor lowers a tier and no tier lowers a floor.
import { describe, expect, it } from "bun:test";
import type { EffectDeclaration, Labels } from "@acharapakha/factory-contracts";
import {
  type ConfidentialityCell,
  confidentialityCell,
  decide,
  type IntegrityCell,
  integrityCell,
  reachOf,
  type Tier,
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

const LEVEL = ["none", "action", "owner", "owner_step_up"];
const CELLS: Record<string, ConfidentialityCell> = { A: ALLOW, T: TAINTED, C: CHECK, F: FLOOR, R: RELEASE };
const INTEGRITY: readonly IntegrityCell[] = [
  { kind: "per_tier" },
  { kind: "ship_policy" },
  { kind: "integrity_floor" },
];
const APPROVAL: Record<string, string> = { n: "none", a: "action", o: "owner", s: "owner_step_up" };

/**
 * The exact approval per tier, confidentiality cell (row) and integrity cell (column: per tier, ship policy,
 * integrity floor). Written out from the tier table and the two floors, not computed.
 */
const APPROVALS: Record<string, Record<string, string>> = {
  T0: { A: "noo", T: "noo", C: "noo", F: "aoo", R: "aoo" },
  T1: { A: "noo", T: "noo", C: "noo", F: "aoo", R: "aoo" },
  T2: { A: "aoo", T: "aoo", C: "aoo", F: "aoo", R: "aoo" },
  T3: { A: "sss", T: "sss", C: "sss", F: "sss", R: "sss" },
};

/**
 * Every confidentiality cell by proposer, then shipping and delivery, over the four reaches in order. A allow,
 * T allow shown tainted, C destination check, F confidentiality floor, R release path.
 */
const FULL_GRID: Record<string, Record<string, string>> = {
  clean: {
    "ship=no deliver=no": "AAAA",
    "ship=no deliver=yes": "AAAA",
    "ship=yes deliver=no": "AAAA",
    "ship=yes deliver=yes": "AAAA",
  },
  U: {
    "ship=no deliver=no": "AAAT",
    "ship=no deliver=yes": "AAAT",
    "ship=yes deliver=no": "AAAT",
    "ship=yes deliver=yes": "AAAT",
  },
  S: {
    "ship=no deliver=no": "AAAA",
    "ship=no deliver=yes": "AAAR",
    "ship=yes deliver=no": "AAAA",
    "ship=yes deliver=yes": "AAAR",
  },
  US: {
    "ship=no deliver=no": "ACFF",
    "ship=no deliver=yes": "ACFF",
    "ship=yes deliver=no": "AFFF",
    "ship=yes deliver=yes": "AFFF",
  },
};

const TIERS = ["T0", "T1", "T2", "T3"] as const;

describe("matrices", () => {
  it("every confidentiality cell matches the table", () => {
    for (const [name, labels] of PROPOSERS)
      REACHES.forEach((reach, i) => {
        const effect = { shipping: false, deliversToContext: false };
        expect<unknown>(confidentialityCell(labels, reach, effect), `${name} ${reach}`).toStrictEqual(
          CONFIDENTIALITY[name]?.[i],
        );
      });
  });

  it("a sensitive, trusted proposer delivering into a context with discretionary egress takes the release path", () => {
    const effect = { shipping: false, deliversToContext: true };
    expect(confidentialityCell(S, "outside", effect)).toStrictEqual(RELEASE);
    for (const reach of ["local", "project_inert", "project_active"] as const)
      expect(confidentialityCell(S, reach, effect), reach).toStrictEqual(ALLOW);
    expect(confidentialityCell(US, "outside", effect), "U and S stays at the floor").toStrictEqual(FLOOR);
    expect(confidentialityCell(CLEAN, "outside", effect)).toStrictEqual(ALLOW);
  });

  it("the destination check never applies to a shipping effect: a U and S proposer meets the floor instead", () => {
    const effect = { shipping: true, deliversToContext: false };
    expect(confidentialityCell(US, "project_inert", effect)).toStrictEqual(FLOOR);
    expect(confidentialityCell(US, "local", effect)).toStrictEqual(ALLOW);
  });

  it("every integrity cell matches the table", () => {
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
      expect(integrityCell(labels, shipping), JSON.stringify([labels, shipping])).toStrictEqual(expected);
  });

  it("each tier has its handling, and an unknown runtime tier fails closed to owner_step_up", () => {
    expect(tierHandling("T0")).toBe("automatic_logged");
    expect(tierHandling("T1")).toBe("automatic_notified");
    expect(tierHandling("T2")).toBe("action_approval");
    expect(tierHandling("T3")).toBe("owner_step_up");
    for (const bad of ["T4", "toString"] as const) {
      const unknownTier = bad as unknown as Tier;
      expect(tierHandling(unknownTier), bad).toBe("owner_step_up");
      expect(decide(unknownTier, ALLOW, { kind: "per_tier" }).approval, bad).toBe("owner_step_up");
    }
  });

  it("decide gives the exact approval for every tier and cell pair, and only a floor asks for an untainted approver", () => {
    for (const [tier, rows] of Object.entries(APPROVALS))
      for (const [code, columns] of Object.entries(rows))
        INTEGRITY.forEach((i, col) => {
          const c = CELLS[code];
          if (!(c && (tier === "T0" || tier === "T1" || tier === "T2" || tier === "T3"))) expect.unreachable();
          const d = decide(tier, c, i);
          const where = `${tier} ${c.kind} ${i.kind}`;
          expect<unknown>(d.approval, where).toBe(APPROVAL[columns.charAt(col)]);
          expect(d.untaintedApprover, where).toBe(c.kind === "confidentiality_floor" || i.kind === "integrity_floor");
          expect(d.destinationCheck, where).toBe(c.kind === "destination_check");
          expect(d.releasePath, where).toBe(c.kind === "release_path");
          expect(d.tainted, where).toBe(c.kind === "allow" && c.tainted);
        });
  });

  it("every reach combined with shipping and context delivery gives the exact confidentiality cell", () => {
    for (const [name, labels] of PROPOSERS)
      for (const shipping of [false, true])
        for (const deliversToContext of [false, true]) {
          const key = `ship=${shipping ? "yes" : "no"} deliver=${deliversToContext ? "yes" : "no"}`;
          REACHES.forEach((reach, i) => {
            const expected = CELLS[FULL_GRID[name]?.[key]?.charAt(i) ?? ""];
            expect<unknown>(
              confidentialityCell(labels, reach, { shipping, deliversToContext }),
              `${name} ${key} ${reach}`,
            ).toStrictEqual(expected);
          });
        }
  });

  it("proposer and change-set taint combine independently, and adding taint never loosens a decision", () => {
    const untainted: Labels[] = [CLEAN, S];
    const taint = (l: Labels): Labels => (l.sensitive ? US : U);
    for (const tier of TIERS)
      for (const reach of REACHES)
        for (const shipping of [false, true])
          for (const deliversToContext of [false, true])
            for (const proposer of [...untainted, U, US])
              for (const changeSet of [...untainted, U, US]) {
                const effect = { shipping, deliversToContext };
                const run = (p: Labels, cs: Labels) =>
                  decide(tier, confidentialityCell(p, reach, effect), integrityCell(cs, shipping));
                const base = run(proposer, changeSet);
                const where = `${tier} ${reach} ship=${shipping} deliver=${deliversToContext} ${JSON.stringify([proposer, changeSet])}`;
                // The change set alone decides the integrity floor, whatever the proposer.
                expect(integrityCell(changeSet, shipping).kind === "integrity_floor", where).toBe(
                  shipping && changeSet.untrusted,
                );
                for (const [p, cs] of [
                  [taint(proposer), changeSet],
                  [proposer, taint(changeSet)],
                  [taint(proposer), taint(changeSet)],
                ] as const) {
                  const tainted = run(p, cs);
                  if (!(LEVEL.indexOf(tainted.approval) >= LEVEL.indexOf(base.approval)))
                    expect.unreachable(`${where}: approval loosened`);
                  if (!(tainted.untaintedApprover || !base.untaintedApprover))
                    expect.unreachable(`${where}: floor dropped`);
                }
              }
  });

  it("over every effect class, a U and S proposer never dispatches above project_inert without an untainted approval", () => {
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
          if (!(decision.untaintedApprover && decision.approval !== "none"))
            expect.unreachable(`${d.effectClass} at ${reach}`);
      }
  });
});

function evaluate(d: EffectDeclaration, reach: EffectDeclaration["reach_floor"], proposer: Labels) {
  const c = confidentialityCell(proposer, reach, { shipping: d.shipping, deliversToContext: false });
  return decide(d.tier, c, integrityCell(proposer, d.shipping));
}
