// The graph rules on large values, black box through checkRules: features run the rules on every value they
// accept, and the schemas set no size limit, so a large valid value must give findings, never throw or stall.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { checkRules } from "../src/index.ts";

const VALID = resolve(import.meta.dirname, "..", "fixtures", "valid");

function isRecord(v: unknown): v is Readonly<Record<string, unknown>> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function fixtureValue(path: string): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(readFileSync(join(VALID, path), "utf8"));
  assert.ok(isRecord(parsed) && isRecord(parsed.value), path);
  return parsed.value;
}

const LENGTH = 20_000;

// Why: a recursive cycle search overflows the stack on a long plan; a long chain must pass and the same chain
// closed into a loop must be one plan-graph finding.
test("a 20,000-node plan chain passes, and closing it into a loop is a plan-graph finding", () => {
  const plan = fixtureValue("publication/ReviewedPlan/without-grant.json");
  const [node] = Array.isArray(plan.nodes) ? plan.nodes : [];
  assert.ok(typeof node === "object" && node !== null);
  const nodes = Array.from({ length: LENGTH }, (_, i) => ({ ...node, nodeId: `n-${i}` }));
  const edges = Array.from({ length: LENGTH - 1 }, (_, i) => ({
    edgeId: `e-${i}`,
    fromNodeId: `n-${i}`,
    toNodeId: `n-${i + 1}`,
    kind: "blocks",
  }));
  assert.deepEqual(checkRules({ ...plan, nodes, edges }), []);
  const loop = [...edges, { edgeId: "e-back", fromNodeId: `n-${LENGTH - 1}`, toNodeId: "n-0", kind: "blocks" }];
  assert.deepEqual(
    checkRules({ ...plan, nodes, edges: loop }).map((v) => [v.rule, v.what]),
    [["plan-graph", "the plan graph has a cycle"]],
  );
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

/** Runs `body` and fails if it took a second or more. */
function fast<T>(body: () => T): T {
  const started = performance.now();
  const result = body();
  const took = performance.now() - started;
  assert.ok(took < 1_000, `took ${Math.round(took)} ms`);
  return result;
}

// Why: the bypass check must stay near-linear on a long pack and still find each bypassed stage.
test("a 5,000-stage chain with a checkpoint in every stage is checked fast, and a shortcut bypasses each one", () => {
  const stages = Array.from({ length: 5_000 }, (_, i) => `s-${i}`);
  const edges = [...stages.slice(1).map((s, i) => toStage(`e-${i}`, `s-${i}`, s)), deliver("done", "s-4999")];
  const found = fast(() => [
    ...checkRules(pack(stages, edges, stages)),
    ...checkRules(pack(stages, [...edges, toStage("skip", "s-0", "s-4999")], stages)),
  ]).map((v) => v.rule);
  assert.deepEqual(new Set(found), new Set(["work-path-guarded"]));
  assert.equal(found.length, 4_998);
});

// Why: a hub with many branches, each with its own checkpoint and its own delivery, bypasses every branch's
// checkpoint through the others; one search per checkpoint would be quadratic.
test("a 20,000-branch star pack is checked fast and reports every bypassed branch", () => {
  const branches = Array.from({ length: 20_000 }, (_, i) => `b-${i}`);
  const edges = branches.flatMap((b) => [toStage(`to-${b}`, "hub", b), deliver(`done-${b}`, b)]);
  const found = fast(() => checkRules(pack(["hub", ...branches], edges, branches))).map((v) => v.rule);
  assert.deepEqual(new Set(found), new Set(["work-path-guarded"]));
  assert.equal(found.length, 20_000);
});

// Why: each capped edge's onCap chain must be resolved once, not walked again from every edge.
test("a 20,000-edge onCap chain that ends uncapped passes fast, and closing it into a loop is a work-edges finding", () => {
  const n = 20_000;
  const chain = Array.from(
    { length: n },
    (_, i): Edge => ({
      ...deliver(`e-${i}`, "s"),
      ...(i < n - 1 ? { cap: 1, onCap: `e-${i + 1}` } : {}),
    }),
  );
  assert.deepEqual(
    fast(() => checkRules(pack(["s"], chain, []))),
    [],
  );
  const loop = [...chain.slice(0, -1), { ...deliver(`e-${n - 1}`, "s"), cap: 1, onCap: "e-0" }];
  const found = fast(() => checkRules(pack(["s"], [...loop, deliver("out", "s")], []))).map((v) => v.rule);
  assert.deepEqual(new Set(found), new Set(["work-edges"]));
  assert.equal(found.length, n);
});

// Why: building the plan's adjacency by copying arrays is quadratic on a node with many relationships.
test("a 20,000-leaf star plan passes fast", () => {
  const plan = fixtureValue("publication/ReviewedPlan/without-grant.json");
  const [node] = Array.isArray(plan.nodes) ? plan.nodes : [];
  assert.ok(isRecord(node));
  const nodes = Array.from({ length: 20_001 }, (_, i) => ({ ...node, nodeId: `n-${i}` }));
  const edges = nodes
    .slice(1)
    .map((n) => ({ edgeId: `e-${n.nodeId}`, fromNodeId: "n-0", toNodeId: n.nodeId, kind: "blocks" }));
  assert.deepEqual(
    fast(() => checkRules({ ...plan, nodes, edges })),
    [],
  );
});
