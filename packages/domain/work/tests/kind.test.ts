import { describe, expect, it } from "bun:test";
import type { WorkTypePackEntry } from "@acharapakha/factory-contracts";
import { kindOfWork } from "../src/index.ts";
import { readPack } from "./pack.ts";

const plain = readPack("pack-ticket/work-types/ticket-first.yaml");
const reviewed = readPack("pack-ticket/work-types/ticket-with-review.yaml");

const report = readPack("pack-ticket/work-types/retro.yaml");

type Binding = WorkTypePackEntry["stageBindings"][number];
type Definition = WorkTypePackEntry["definition"];

const bind = (stageId: string, patch: Partial<Binding>, entry = reviewed): WorkTypePackEntry => ({
  ...entry,
  stageBindings: entry.stageBindings.map((b) => (b.stageId === stageId ? { ...b, ...patch } : b)),
});
const define = (patch: Partial<Definition>): WorkTypePackEntry => ({
  ...reviewed,
  definition: { ...reviewed.definition, ...patch },
});
function added(stageId: string, primaryRole: Binding["primaryRole"]): WorkTypePackEntry {
  const [first] = plain.stageBindings;
  if (!first) expect.unreachable();
  return {
    ...plain,
    definition: { ...plain.definition, stages: [...plain.definition.stages, { stageId }] },
    stageBindings: [...plain.stageBindings, { ...first, stageId, primaryRole }],
  };
}
const way = (from: string, to: string) =>
  define({
    edges: [
      ...reviewed.definition.edges,
      { edgeId: "around", from, onOutcome: "local_fix", to: { variant: "stage", stageId: to } },
    ],
  });
const around = "a way leads to ship around the review";

const refusals: readonly (readonly [string, WorkTypePackEntry, string])[] = [
  ["a second writing stage", added("document", "lead"), "stage document is a second writing stage"],
  ["a review by a writer", bind("review", { primaryRole: "lead" }), "stage review is a second writing stage"],
  [
    "another role",
    added("study", "researcher"),
    "stage study has the role researcher, and only a review by the validator can be added",
  ],
  [
    "a validator under another name",
    added("check", "validator"),
    "stage check has the role validator, and only a review by the validator can be added",
  ],
  [
    "no writer",
    bind("implement", { primaryRole: "validator" }),
    "it needs a stage implement with the role lead, which writes the change",
  ],
  ["no ship gate", bind("ship", { gates: [] }), "it needs a stage ship with the ship gate"],
  ["a way from the writer around the review", way("implement", "ship"), around],
  [
    "a writer that ends the work as delivered",
    define({
      edges: reviewed.definition.edges.map((edge) =>
        edge.edgeId === "impl_passed"
          ? { ...edge, to: { variant: "terminate", outcomeId: "delivered" } }
          : edge.edgeId === "impl_escalate"
            ? { ...edge, to: { variant: "stage", stageId: "review" } }
            : edge,
      ),
    }),
    "stage implement ends the work as delivered, which only ship may do",
  ],
  ["a start at ship, past the review", define({ initialStage: "ship" }), around],
  [
    "another gate",
    bind("implement", { gates: ["validator"] }),
    "stage implement needs gates that are not carried yet: validator",
  ],
  [
    "a ship gate before ship",
    bind("implement", { gates: ["ship_gate"] }),
    "stage implement needs gates that are not carried yet: ship_gate",
  ],
  ["several agents", bind("implement", { parallelism: "fan_out" }), "stage implement runs more than one agent"],
  [
    "an output",
    define({ requiredOutputs: [{ outputId: "report", stageId: "implement" }] }),
    "it requires outputs, which are not recorded yet",
  ],
  [
    "a checkpoint",
    define({ humanCheckpoints: [{ checkpointId: "direction", stageId: "implement" }] }),
    "it has checkpoints, which are not carried yet",
  ],
  [
    "a completion condition",
    define({ completionPredicates: [{ variant: "output_committed", outputId: "report" }] }),
    "it has completion conditions, which are not checked yet",
  ],
];

describe("kind", () => {
  it("both shipped ticket kinds are a change, one of them with a review", () => {
    expect(kindOfWork(plain)).toStrictEqual({ ok: true, value: { variant: "change", reviewed: false } });
    expect(kindOfWork(reviewed)).toStrictEqual({ ok: true, value: { variant: "change", reviewed: true } });
  });

  it("a kind with a new name is a change", () => {
    const documentation = { ...plain, definition: { ...plain.definition, typeId: "documentation" } };
    expect(kindOfWork(documentation)).toStrictEqual({ ok: true, value: { variant: "change", reviewed: false } });
  });

  it("one read-only investigation is a report", () => {
    expect(kindOfWork(report)).toStrictEqual({ ok: true, value: { variant: "report" } });
  });

  it("a report stage cannot write, need a gate, or permit effects", () => {
    const [investigate] = report.stageBindings;
    if (!investigate) expect.unreachable();
    const patches: Partial<Binding>[] = [
      { primaryRole: "lead" },
      { gates: ["validator"] },
      { permittedEffectClasses: ["merge"] },
    ];
    for (const patch of patches)
      if (kindOfWork({ ...report, stageBindings: [{ ...investigate, ...patch }] }).ok !== false) expect.unreachable();
    if (kindOfWork({ ...report, definition: { ...report.definition, permittedEffectClasses: ["merge"] } }).ok !== false)
      expect.unreachable();
  });

  for (const [name, entry, why] of refusals) {
    it(`a kind with ${name} can't run`, () => expect(kindOfWork(entry)).toStrictEqual({ ok: false, error: why }));
  }
});
