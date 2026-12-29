// The graph rules on large values, black box through checkRules: features run the rules on every value they
// accept, and the schemas set no size limit, so a large valid value must give bounded findings, never throw, and
// take steps (counted by the context's meter, so the budget is exact and not a wall-clock guess) linear in its size.

import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { checkRules, RULE_REPORT_CAP, type RuleMeter, type RuleViolation, validateContract } from "../src/index.ts";

const VALID = resolve(import.meta.dirname, "..", "fixtures", "valid");

function isRecord(v: unknown): v is Readonly<Record<string, unknown>> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function fixtureValue(path: string): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(readFileSync(join(VALID, path), "utf8"));
  if (!(isRecord(parsed) && isRecord(parsed.value))) expect.unreachable(path);
  return parsed.value;
}

/** Each rule's findings, after the report cap: how many are listed, and how many the summary says it left out. */
function tally(violations: readonly RuleViolation[]): Record<string, [number, number]> {
  const out: Record<string, [number, number]> = {};
  for (const v of violations) {
    const [listed, more] = out[v.rule] ?? [0, 0];
    const left = /^(\d+) more violations of /.exec(v.what);
    out[v.rule] = left === null ? [listed + 1, more] : [listed, more + Number(left[1])];
  }
  return out;
}

/** checkRules with a fresh meter, and the steps it counted. */
function metered(value: unknown): { found: RuleViolation[]; steps: number } {
  const meter: RuleMeter = { steps: 0 };
  return { found: checkRules(value, { meter }), steps: meter.steps };
}

/** The linear budget: a fixed number of steps per stage and per edge (or per node and relationship). */
const PER_ITEM = 6;

const LENGTH = 20_000;

test("a fact payload uses the caller's step counter once", () => {
  const value = {
    ...fixtureValue("publication/ReviewedPlan/without-grant.json"),
    edges: [{ edgeId: "edge-1", fromNodeId: "node-a", toNodeId: "node-b", kind: "blocks" }],
  };
  const fact = {
    variant: "fact",
    statement: "Plan reviewed.",
    factType: "plan_reviewed",
    subjectId: "plan-1",
    evidence: [],
    data: { schemaId: "urn:factory:publication:ReviewedPlan:1", value },
  };
  const meter = { steps: 1 };
  if (!validateContract("urn:factory:evidence:EvidenceBody:1", fact, { meter }).ok) expect.unreachable();
  if (meter.steps !== 2) expect.unreachable();
});

// Why: a recursive cycle search overflows the stack on a long plan; a long chain must pass and the same chain
// closed into a loop must be one plan-graph finding, in steps linear in the plan.
test("a 20,000-node plan chain passes, and closing it into a loop is one plan-graph finding", () => {
  const plan = fixtureValue("publication/ReviewedPlan/without-grant.json");
  const [node] = Array.isArray(plan.nodes) ? plan.nodes : [];
  if (!isRecord(node)) expect.unreachable();
  const nodes = Array.from({ length: LENGTH }, (_, i) => ({ ...node, nodeId: `n-${i}` }));
  const edges = Array.from({ length: LENGTH - 1 }, (_, i) => ({
    edgeId: `e-${i}`,
    fromNodeId: `n-${i}`,
    toNodeId: `n-${i + 1}`,
    kind: "blocks",
  }));
  const chain = metered({ ...plan, nodes, edges });
  expect(chain.found).toStrictEqual([]);
  if (!(chain.steps <= PER_ITEM * (nodes.length + edges.length))) expect.unreachable(`${chain.steps} steps`);
  const loop = [...edges, { edgeId: "e-back", fromNodeId: `n-${LENGTH - 1}`, toNodeId: "n-0", kind: "blocks" }];
  expect(checkRules({ ...plan, nodes, edges: loop }).map((v) => [v.rule, v.what])).toStrictEqual([
    ["plan-graph", "the plan graph has a cycle"],
  ]);
});

interface Edge {
  readonly edgeId: string;
  readonly from: string;
  readonly onOutcome: string;
  readonly to:
    | { readonly variant: "stage"; readonly stageId: string }
    | { readonly variant: "terminate"; readonly outcomeId: string };
  readonly cap?: number;
  readonly onCap?: string;
}

const toStage = (edgeId: string, from: string, stageId: string): Edge => ({
  edgeId,
  from,
  onOutcome: edgeId,
  to: { variant: "stage", stageId },
});
const deliver = (edgeId: string, from: string): Edge => ({
  edgeId,
  from,
  onOutcome: edgeId,
  to: { variant: "terminate", outcomeId: "delivered" },
});

/** The feature pack with its graph replaced: a human checkpoint in every listed stage, no spawns. */
function pack(stages: readonly string[], edges: readonly Edge[], checkpointStages: readonly string[]): object {
  const humanCheckpoints = checkpointStages.map((stageId) => ({ checkpointId: `c-${stageId}`, stageId }));
  return {
    ...fixtureValue("work/WorkDefinition/feature.json"),
    initialStage: stages[0],
    stages: stages.map((stageId) => ({ stageId })),
    edges,
    requiredOutputs: [],
    humanCheckpoints,
    completionPredicates: humanCheckpoints.map((c) => ({ variant: "checkpoint_passed", checkpointId: c.checkpointId })),
    linkedAdmissionRules: [],
    limits: { maxTransitions: stages.length },
  };
}

/** Checks a pack with a meter and holds the steps to the linear budget. */
function checkPack(stages: readonly string[], edges: readonly Edge[], checkpointStages: readonly string[]) {
  const { found, steps } = metered(pack(stages, edges, checkpointStages));
  if (!(steps <= PER_ITEM * (stages.length + edges.length)))
    expect.unreachable(`${steps} steps for ${stages.length + edges.length}`);
  return tally(found);
}

const capped = (n: number): [number, number] => [RULE_REPORT_CAP, n - RULE_REPORT_CAP];

// Why: the bypass check must stay linear on a long pack and still find each bypassed stage.
test("an 8,000-stage chain with a checkpoint in every stage passes, and a shortcut bypasses each inner stage", () => {
  const stages = Array.from({ length: 8_000 }, (_, i) => `s-${i}`);
  const edges = [...stages.slice(1).map((s, i) => toStage(`e-${i}`, `s-${i}`, s)), deliver("done", "s-7999")];
  expect(checkPack(stages, edges, stages)).toStrictEqual({});
  expect(checkPack(stages, [...edges, toStage("skip", "s-0", "s-7999")], stages)).toStrictEqual({
    "work-path-guarded": capped(7_998),
  });
});

// Why: back edges to the second stage give every stage an extra predecessor, which makes an iterative dominator
// algorithm walk the chain again for each one.
test("an 8,000-stage chain with every stage looping back to the second stays linear and passes", () => {
  const stages = Array.from({ length: 8_000 }, (_, i) => `s-${i}`);
  const edges = [
    ...stages.slice(1).map((s, i) => toStage(`e-${i}`, `s-${i}`, s)),
    ...stages.slice(2).map((s) => toStage(`back-${s}`, s, "s-1")),
    deliver("done", "s-7999"),
  ];
  expect(checkPack(stages, edges, stages)).toStrictEqual({});
});

// Why: a hub with many branches, each with its own checkpoint and its own delivery, bypasses every branch's
// checkpoint through the others; one search per checkpoint would be quadratic.
test("a 5,000-branch star pack reports every bypassed branch", () => {
  const branches = Array.from({ length: 5_000 }, (_, i) => `b-${i}`);
  const edges = branches.flatMap((b) => [toStage(`to-${b}`, "hub", b), deliver(`done-${b}`, b)]);
  expect(checkPack(["hub", ...branches], edges, branches)).toStrictEqual({ "work-path-guarded": capped(5_000) });
});

// Why: each capped edge's onCap chain must be resolved once, not walked again from every edge.
test("a 10,000-edge onCap chain that ends uncapped passes, and closing it into a loop flags every edge", () => {
  const n = 10_000;
  const chain = Array.from(
    { length: n },
    (_, i): Edge => ({
      ...deliver(`e-${i}`, "s"),
      ...(i < n - 1 ? { cap: 1, onCap: `e-${i + 1}` } : {}),
    }),
  );
  expect(checkPack(["s"], chain, [])).toStrictEqual({});
  const loop = [...chain.slice(0, -1), { ...deliver(`e-${n - 1}`, "s"), cap: 1, onCap: "e-0" }];
  expect(checkPack(["s"], [...loop, deliver("out", "s")], [])).toStrictEqual({ "work-edges": capped(n) });
});

// Why: one finding per unreachable stage; a list that long must neither overflow push() nor flood the report.
test("150,000 unreachable stages give a capped work-graph report", () => {
  const stages = ["s-0", ...Array.from({ length: 150_000 }, (_, i) => `x-${i}`)];
  expect(checkPack(stages, [deliver("done", "s-0")], [])).toStrictEqual({ "work-graph": capped(150_000) });
});
