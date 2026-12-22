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

// Why: the bypass check walks the stage graph once per mandatory stage; on a long pack it must stay fast enough
// to run on every accepted pack, and still find the one bypass.
test("a 1,000-stage pack with a checkpoint in every stage is checked in under a second, bypass included", () => {
  const pack = fixtureValue("work/WorkDefinition/feature.json");
  const n = 1_000;
  const stages = Array.from({ length: n }, (_, i) => ({ stageId: `s-${i}` }));
  const edges = [
    ...Array.from({ length: n - 1 }, (_, i) => ({
      edgeId: `e-${i}`,
      from: `s-${i}`,
      onOutcome: "passed",
      to: { variant: "stage", stageId: `s-${i + 1}` },
    })),
    { edgeId: "done", from: `s-${n - 1}`, onOutcome: "passed", to: { variant: "terminate", outcomeId: "delivered" } },
  ];
  const humanCheckpoints = stages.map((s) => ({ checkpointId: `c-${s.stageId}`, stageId: s.stageId }));
  const value = {
    ...pack,
    initialStage: "s-0",
    stages,
    edges,
    requiredOutputs: [],
    humanCheckpoints,
    completionPredicates: humanCheckpoints.map((c) => ({ variant: "checkpoint_passed", checkpointId: c.checkpointId })),
    linkedAdmissionRules: [],
  };
  const started = performance.now();
  assert.deepEqual(checkRules(value), []);
  const skip = { edgeId: "skip", from: "s-0", onOutcome: "trivial", to: { variant: "stage", stageId: `s-${n - 1}` } };
  const found = checkRules({ ...value, edges: [...edges, skip] }).map((v) => v.rule);
  assert.ok(performance.now() - started < 1_000, `took ${performance.now() - started} ms`);
  assert.deepEqual(new Set(found), new Set(["work-path-guarded"]));
  assert.equal(found.length, n - 2);
});
