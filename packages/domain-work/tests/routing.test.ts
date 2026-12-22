// Routing after a traversal exits, through the package entry: candidate edges, the chooser, per-edge
// counters with caps and on-cap edges, owner extensions, the transition limit, and spawns on an ask.

import assert from "node:assert/strict";
import { test } from "node:test";
import type { RequestIdentity, WorkDefinition } from "@acharapakha/factory-contracts";
import {
  candidateEdges,
  type EdgeCounters,
  type RouteInput,
  route,
  type SpawnInput,
  spawnOnAsk,
  type ValidWorkType,
  validateWorkType,
} from "../src/index.ts";
import { assignmentId, projectId, turnSeq } from "./ids.ts";

type Edge = WorkDefinition["edges"][number];

const edges: readonly Edge[] = [
  { edgeId: "design-done", from: "design", onOutcome: "passed", to: { variant: "stage", stageId: "build" } },
  { edgeId: "build-done", from: "build", onOutcome: "passed", to: { variant: "stage", stageId: "review" } },
  { edgeId: "research", from: "build", onOutcome: "needs_research", to: { variant: "task", role: "researcher" } },
  {
    edgeId: "spawn-bug",
    from: "build",
    onOutcome: "bug_found",
    to: { variant: "spawn", typeId: "bug" },
    cap: 2,
    onCap: "build-escalate",
  },
  {
    edgeId: "build-escalate",
    from: "build",
    onOutcome: "capped",
    to: { variant: "terminate", outcomeId: "escalated" },
  },
  {
    edgeId: "fix",
    from: "review",
    onOutcome: "failed",
    to: { variant: "stage", stageId: "build" },
    cap: 3,
    onCap: "review-escalate",
  },
  {
    edgeId: "review-escalate",
    from: "review",
    onOutcome: "capped",
    to: { variant: "terminate", outcomeId: "escalated" },
  },
  { edgeId: "ship", from: "review", onOutcome: "passed", to: { variant: "terminate", outcomeId: "delivered" } },
  { edgeId: "redesign", from: "review", onOutcome: "failed", to: { variant: "stage", stageId: "design" } },
];

/** Routing reads only definitions validateWorkType accepted. */
function valid(definition: WorkDefinition): ValidWorkType {
  const result = validateWorkType(definition);
  assert.ok(result.ok, `test definition is invalid: ${JSON.stringify(result)}`);
  return result.value;
}

const raw: WorkDefinition = {
  schemaVersion: 1,
  typeId: "feature",
  version: "2.0.1",
  initialStage: "design",
  stages: [{ stageId: "design" }, { stageId: "build" }, { stageId: "review" }],
  edges: [...edges],
  requiredOutputs: [],
  humanCheckpoints: [],
  permittedEffectClasses: [],
  completionPredicates: [],
  terminationOutcomes: [
    { outcomeId: "delivered", successful: true },
    { outcomeId: "escalated", successful: false },
  ],
  linkedAdmissionRules: [{ variant: "route_spawn", typeId: "bug", edgeId: "spawn-bug" }],
  limits: { maxTransitions: 6 },
  lineageRules: { maximumDepth: 3 },
};
const def = valid(raw);

function edge(id: string): Edge {
  const found = edges.find((e) => e.edgeId === id);
  if (found === undefined) throw new Error(`no test edge ${id}`);
  return found;
}

function at(stageId: string, outcome: string, counters: EdgeCounters = {}): RouteInput {
  return { def, stageId, outcome, counters, extensions: [] };
}

function decided(input: RouteInput) {
  const result = route(input);
  assert.ok(result.ok, `route refused ${input.stageId}/${input.outcome}`);
  return result.value;
}

// Why: routing trusts the stage graph, so it takes only a definition validateWorkType accepted; a raw
// one is a compile error (checked by typecheck), and the validated one routes as usual.
test("routing takes only a validated definition", () => {
  // @ts-expect-error: a raw WorkDefinition is not a ValidWorkType.
  const unchecked: RouteInput = { ...at("design", "passed"), def: raw };
  assert.equal(unchecked.def, raw);
});

// Why: step 1; only the edges leaving this stage on this outcome are candidates, whatever they lead to.
test("candidate edges are those leaving the stage on the outcome", () => {
  assert.deepEqual(candidateEdges(def, "review", "failed"), [edge("fix"), edge("redesign")]);
  assert.deepEqual(candidateEdges(def, "build", "bug_found"), [edge("spawn-bug")]);
});

// Why: step 2; an outcome the pack does not route escalates instead of stalling the item.
test("no candidate edge escalates with no_route", () => {
  assert.deepEqual(decided(at("build", "on_fire")), { decision: "escalate", reason: "no_route" });
});

// Why: steps 2, 3 and 5; a single edge is taken without asking, its counter rises by one, and the
// decision carries everything the transition record needs.
test("a single candidate is taken and counted", () => {
  assert.deepEqual(decided(at("design", "passed", { "build-done": 1 })), {
    decision: "take",
    from: "design",
    edge: edge("design-done"),
    chosenBy: "only_edge",
    capped: [],
    counters: { "build-done": 1, "design-done": 1 },
  });
});

// Why: step 2; with several candidates the chooser decides, and route takes only what it was offered.
test("several candidates go to the chooser, whose answer must be one of them", () => {
  assert.deepEqual(decided(at("review", "failed")), {
    decision: "choose",
    candidates: [edge("fix"), edge("redesign")],
  });
  const chosen = decided({ ...at("review", "failed"), chosenEdgeId: "redesign" });
  assert.ok(chosen.decision === "take");
  assert.equal(chosen.chosenBy, "chooser");
  assert.deepEqual(route({ ...at("review", "failed"), chosenEdgeId: "ship" }), {
    ok: false,
    error: { rejected: "not_a_candidate", edgeId: "ship" },
  });
});

// Why: step 3; above its cap an edge is never skipped silently: its on-cap edge is taken and counted,
// and the capped edge keeps its count.
test("an edge at its cap takes its on-cap edge instead", () => {
  const next = decided({ ...at("review", "failed", { fix: 3 }), chosenEdgeId: "fix" });
  assert.deepEqual(next, {
    decision: "take",
    from: "review",
    edge: edge("review-escalate"),
    chosenBy: "on_cap",
    capped: ["fix"],
    counters: { fix: 3, "review-escalate": 1 },
  });
});

// Why: step 3; an on-cap edge can itself be at its cap; the chain is followed to the first edge below
// its cap, and every capped edge on the way is recorded.
test("an on-cap chain is followed past each capped edge", () => {
  const chained = valid({
    ...raw,
    edges: raw.edges.map((e) => (e.edgeId === "review-escalate" ? { ...e, cap: 1, onCap: "redesign" } : e)),
  });
  const next = decided({
    ...at("review", "failed", { fix: 3, "review-escalate": 1 }),
    def: chained,
    chosenEdgeId: "fix",
  });
  assert.ok(next.decision === "take");
  assert.equal(next.edge.edgeId, "redesign");
  assert.deepEqual(next.capped, ["fix", "review-escalate"]);
  assert.deepEqual(next.counters, { fix: 3, "review-escalate": 1, redesign: 1 });
});

// Why: step 4; a cap hit leaves the capped edge's count as it was, so an owner extension granted after
// it buys exactly its extra traversals, and they run out too.
test("an extension after a cap hit raises the cap and keeps the count", () => {
  const capped = decided({ ...at("review", "failed", { fix: 3 }), chosenEdgeId: "fix" });
  assert.ok(capped.decision === "take");
  assert.deepEqual(capped.counters, { fix: 3, "review-escalate": 1 });
  const extensions = [{ edgeId: "fix", extraTraversals: 1, citationRef: "decision-7" }];
  const extended = decided({ ...at("review", "failed", capped.counters), chosenEdgeId: "fix", extensions });
  assert.ok(extended.decision === "take");
  assert.equal(extended.edge.edgeId, "fix");
  assert.deepEqual(extended.counters, { fix: 4, "review-escalate": 1 });
  const spent = decided({ ...at("review", "failed", extended.counters), chosenEdgeId: "fix", extensions });
  assert.ok(spent.decision === "take");
  assert.equal(spent.edge.edgeId, "review-escalate");
});

// Why: step 3; the item's stage transitions are bounded by the pack's limit; one past it escalates.
// Spawn and task edges are not stage transitions and do not use up the limit.
test("a stage transition past max_transitions escalates", () => {
  const counters = { "design-done": 2, "build-done": 2, fix: 1, redesign: 1, "spawn-bug": 1 };
  assert.deepEqual(decided(at("build", "passed", counters)), { decision: "escalate", reason: "max_transitions" });
  assert.equal(decided(at("build", "bug_found", { ...counters, "spawn-bug": 0 })).decision, "take");
});

const ask: RequestIdentity = {
  logicalTurn: { projectId: projectId("project-1"), assignmentId: assignmentId("asg-1"), logicalTurnSeq: turnSeq(4) },
  publicationSlot: 0,
};

function spawnAt(ladderStep: number, counters: EdgeCounters = {}): SpawnInput {
  return {
    def,
    stageId: "build",
    target: { variant: "spawn", typeId: "bug" },
    intent: { requestIdentity: ask, ladderStep },
    counters,
    extensions: [],
  };
}

// Why: every spawn is an edge; an ask that maps to no edge of the stage is refused, never improvised.
test("a spawn on ask with no edge is refused with no_edge_for_spawn", () => {
  assert.deepEqual(spawnOnAsk({ ...spawnAt(0), target: { variant: "spawn", typeId: "incident" } }), {
    ok: false,
    error: { rejected: "no_edge_for_spawn" },
  });
});

// Why: the research ladder's two spawns are distinct intents of one ask; the edge counts once, at step 1.
test("a laddered ask counts its edge at step 1 only", () => {
  const first = spawnOnAsk(spawnAt(1));
  assert.ok(first.ok && first.value.decision === "take");
  assert.equal(first.value.counted, true);
  assert.deepEqual(first.value.counters, { "spawn-bug": 1 });
  const third = spawnOnAsk({ ...spawnAt(3, first.value.counters), firstStep: first.value });
  assert.ok(third.ok && third.value.decision === "take");
  assert.equal(third.value.counted, false);
  assert.equal(third.value.edge.edgeId, "spawn-bug");
  assert.deepEqual(third.value.counters, { "spawn-bug": 1 });
  assert.deepEqual(third.value.intent, { requestIdentity: ask, ladderStep: 3 });
});

// Why: a cap is never skipped silently; when step 1 of a laddered ask met the cap, step 3 follows it to
// the on-cap edge instead of spawning on the capped edge.
test("a later ladder step follows step 1 onto the on-cap edge", () => {
  const first = spawnOnAsk(spawnAt(1, { "spawn-bug": 2 }));
  assert.ok(first.ok && first.value.decision === "take");
  assert.equal(first.value.edge.edgeId, "build-escalate");
  const third = spawnOnAsk({ ...spawnAt(3, first.value.counters), firstStep: first.value });
  assert.ok(third.ok && third.value.decision === "take");
  assert.equal(third.value.edge.edgeId, "build-escalate");
  assert.equal(third.value.counted, false);
  assert.deepEqual(third.value.counters, { "spawn-bug": 2, "build-escalate": 1 });
});

// Why: a spawn whose cap redirects it onto a stage edge is a stage transition; the transition limit holds
// for it as for any route, so the item escalates instead of taking one transition too many.
test("a capped spawn redirected onto a stage edge past max_transitions escalates", () => {
  const redirected = valid({
    ...raw,
    edges: raw.edges.map((e) => (e.edgeId === "spawn-bug" ? { ...e, onCap: "build-done" } : e)),
    limits: { maxTransitions: 1 },
  });
  assert.deepEqual(spawnOnAsk({ ...spawnAt(1, { "spawn-bug": 2, "design-done": 1 }), def: redirected }), {
    ok: true,
    value: { decision: "escalate", reason: "max_transitions" },
  });
});

// Why: edge IDs are pack data; one named like an inherited object property starts at zero, is counted,
// and uses up the transition limit like any other.
test("an edge named constructor is counted from zero and bounded by the limit", () => {
  const named = valid({
    ...raw,
    edges: raw.edges.map((e) => (e.edgeId === "design-done" ? { ...e, edgeId: "constructor" } : e)),
    limits: { maxTransitions: 1 },
  });
  const first = decided({ ...at("design", "passed"), def: named });
  assert.ok(first.decision === "take");
  assert.deepEqual(first.counters, { constructor: 1 });
  assert.deepEqual(decided({ ...at("build", "passed", first.counters), def: named }), {
    decision: "escalate",
    reason: "max_transitions",
  });
});
