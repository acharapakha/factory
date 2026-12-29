// Routing after a traversal exits, through the package entry: candidate edges, the chooser, per-edge
// counters with caps and on-cap edges, owner extensions, the transition limit, and spawns on an ask.

import { describe, expect, it } from "bun:test";
import type { RequestIdentity, WorkDefinition } from "@acharapakha/factory-contracts";
import * as work from "../src/index.ts";
import {
  candidateEdges,
  type EdgeCounters,
  type ResolvedRoutingOutcome,
  type RouteInput,
  route,
  type SpawnInput,
  spawnOnAsk,
  type TraversalOutcome,
  type TraversalSignals,
  type ValidWorkType,
  validateWorkType,
} from "../src/index.ts";
import { assignmentId, itemId, projectId, turnSeq } from "./ids.ts";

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
  if (!result.ok) expect.unreachable(`test definition is invalid: ${JSON.stringify(result)}`);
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
  if (!result.ok) expect.unreachable(`route refused ${input.stageId}/${input.outcome}`);
  return result.value;
}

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

const traversal = { itemId: itemId("item-1"), stageId: "build", traversalSeq: 1 };
const passed: TraversalOutcome = { variant: "passed" };
const finding = { findingId: "review", kind: "local_fix" } satisfies TraversalSignals["findings"][number];
const redesign = { findingId: "design", kind: "systemic_redesign" } satisfies TraversalSignals["findings"][number];

const outcomeCases: readonly {
  why: string;
  signals?: Partial<TraversalSignals>;
  exitFindings?: readonly string[];
  exitOutcome?: TraversalOutcome;
  outcome: ResolvedRoutingOutcome["outcome"];
  reason: string;
}[] = [
  {
    why: "an unclassified exit finding takes precedence over a successful ship",
    exitFindings: ["unknown"],
    signals: { shipOperation: "complete" },
    outcome: "escalated",
    reason: "unclassified_finding",
  },
  {
    why: "different classifications of one finding conflict even when redesign would otherwise dominate",
    exitFindings: ["review"],
    signals: { findings: [finding, { ...finding, kind: "systemic_redesign" }] },
    outcome: "escalated",
    reason: "conflicting_findings",
  },
  {
    why: "an unclassified exit finding takes precedence over a failed traversal",
    exitFindings: ["unknown"],
    exitOutcome: { variant: "failed", reason: "cyclic" },
    outcome: "escalated",
    reason: "unclassified_finding",
  },
  {
    why: "conflicting classifications of one finding take precedence over a failed traversal",
    exitFindings: ["review"],
    exitOutcome: { variant: "failed", reason: "cyclic" },
    signals: { findings: [finding, { ...finding, kind: "systemic_redesign" }] },
    outcome: "escalated",
    reason: "conflicting_findings",
  },
  ...(
    [
      ["over_max_tasks", "plan_rejected_over_max_tasks"],
      ["cyclic", "plan_rejected_cyclic"],
      ["task_failed_after_retries", "task_failed_after_retries"],
    ] satisfies readonly [Extract<TraversalOutcome, { variant: "failed" }>["reason"], string][]
  ).map(([reason, expected]): (typeof outcomeCases)[number] => ({
    why: `traversal failure ${reason} supersedes a successful ship`,
    exitOutcome: { variant: "failed", reason },
    signals: { shipOperation: "complete" },
    outcome: "escalated",
    reason: expected,
  })),
  {
    why: "verified shipping takes precedence over an active remediation signal",
    signals: { shipOperation: "complete", remediation: "still_active" },
    outcome: "passed",
    reason: "ship_verified",
  },
  {
    why: "verified shipping conflicts with outstanding findings",
    signals: { shipOperation: "complete", findings: [finding] },
    outcome: "escalated",
    reason: "conflicting_findings",
  },
  {
    why: "a shipping condition failure can route to rework",
    signals: { shipOperation: "superseded_by_route" },
    outcome: "ship_condition_unmet",
    reason: "ship_condition_unmet",
  },
  {
    why: "refused shipping routes to rejection",
    signals: { shipOperation: "refused" },
    outcome: "rejected",
    reason: "ship_refused",
  },
  ...(["abandoned", "needs_owner"] satisfies readonly TraversalSignals["shipOperation"][]).map(
    (shipOperation): (typeof outcomeCases)[number] => ({
      why: `shipping disposition ${shipOperation} requires escalation`,
      signals: { shipOperation },
      outcome: "escalated",
      reason: "ship_unresolved",
    }),
  ),
  {
    why: "closed remediation with no blocking findings passes",
    signals: { remediation: "closed" },
    outcome: "passed",
    reason: "remediation_closed",
  },
  {
    why: "a confirmed false positive keeps its distinct route",
    exitFindings: ["review"],
    signals: { remediation: "cleared_false_positive", findings: [{ ...finding, kind: "cleared_false_positive" }] },
    outcome: "cleared_false_positive",
    reason: "cleared_false_positive",
  },
  {
    why: "a false-positive finding without owner remediation clearance escalates",
    exitFindings: ["review"],
    signals: { findings: [{ ...finding, kind: "cleared_false_positive" }] },
    outcome: "escalated",
    reason: "owner_clearance_required",
  },
  {
    why: "closed remediation conflicts with a false-positive finding",
    exitFindings: ["review"],
    signals: { remediation: "closed", findings: [{ ...finding, kind: "cleared_false_positive" }] },
    outcome: "escalated",
    reason: "conflicting_findings",
  },
  {
    why: "active remediation takes precedence over a stage finding",
    signals: { remediation: "still_active", findings: [finding] },
    outcome: "still_active",
    reason: "still_active",
  },
  {
    why: "the pre-rebuild state cannot supply a remediation route",
    signals: { remediation: "nothing_to_tombstone", findings: [] } as unknown as TraversalSignals,
    outcome: "escalated",
    reason: "remediation_unresolved",
  },
  ...(["closed", "cleared_false_positive"] satisfies readonly NonNullable<TraversalSignals["remediation"]>[]).map(
    (remediation): (typeof outcomeCases)[number] => ({
      why: `remediation disposition ${remediation} conflicts with an active finding`,
      signals: { remediation, findings: [{ ...finding, kind: "still_active" }] },
      outcome: "escalated",
      reason: "conflicting_findings",
    }),
  ),
  {
    why: "a redesign finding dominates a following local fix",
    exitFindings: ["review", "design"],
    signals: { findings: [redesign, finding] },
    outcome: "systemic_redesign",
    reason: "systemic_redesign",
  },
  {
    why: "a redesign finding dominates a preceding local fix",
    exitFindings: ["review", "design"],
    signals: { findings: [finding, redesign] },
    outcome: "systemic_redesign",
    reason: "systemic_redesign",
  },
  {
    why: "redesign and a local fix conflict with a rejection",
    exitFindings: ["review", "design", "rejection"],
    signals: { findings: [finding, redesign, { findingId: "rejection", kind: "rejected" }] },
    outcome: "escalated",
    reason: "conflicting_findings",
  },
  {
    why: "unrelated dispositions cannot pick a route by array order",
    signals: { findings: [finding, { findingId: "design", kind: "not_ready" }] },
    outcome: "escalated",
    reason: "conflicting_findings",
  },
  {
    why: "repeated identical classifications are consistent",
    exitFindings: ["review"],
    signals: { findings: [finding, finding] },
    outcome: "local_fix",
    reason: "local_fix",
  },
  {
    why: "a passed traversal without findings follows the clean pass route",
    outcome: "passed",
    reason: "clean_pass",
  },
];

describe("routing", () => {
  // Why: routing trusts the stage graph, so it takes only a definition validateWorkType accepted; a raw
  // one is a compile error (checked by typecheck).
  it("routing takes only a validated definition", () => {
    // @ts-expect-error: a raw WorkDefinition is not a ValidWorkType.
    const unchecked: RouteInput = { ...at("design", "passed"), def: raw };
    expect<unknown>(unchecked.def).toBe(raw);
  });

  // Why: step 1; only the edges leaving this stage on this outcome are candidates, whatever they lead to.
  it("candidate edges are those leaving the stage on the outcome", () => {
    expect(candidateEdges(def, "review", "failed")).toStrictEqual([edge("fix"), edge("redesign")]);
    expect(candidateEdges(def, "build", "bug_found")).toStrictEqual([edge("spawn-bug")]);
  });

  // Why: step 2; an outcome the pack does not route escalates instead of stalling the item.
  it("no candidate edge escalates with no_route", () => {
    expect(decided(at("build", "on_fire"))).toStrictEqual({ decision: "escalate", reason: "no_route" });
  });

  // Why: steps 2, 3 and 5; a single edge is taken without asking, its counter rises by one, and the
  // decision carries everything the transition record needs.
  it("a single candidate is taken and counted", () => {
    expect(decided(at("design", "passed", { "build-done": 1 }))).toStrictEqual({
      decision: "take",
      from: "design",
      edge: edge("design-done"),
      chosenBy: "only_edge",
      capped: [],
      counters: { "build-done": 1, "design-done": 1 },
    });
  });

  // Why: step 2; with several candidates the chooser decides, and route takes only what it was offered.
  it("several candidates go to the chooser, whose answer must be one of them", () => {
    expect(decided(at("review", "failed"))).toStrictEqual({
      decision: "choose",
      candidates: [edge("fix"), edge("redesign")],
    });
    const chosen = decided({ ...at("review", "failed"), chosenEdgeId: "redesign" });
    if (!(chosen.decision === "take")) expect.unreachable();
    if (chosen.chosenBy !== "chooser") expect.unreachable();
    expect(route({ ...at("review", "failed"), chosenEdgeId: "ship" })).toStrictEqual({
      ok: false,
      error: { rejected: "not_a_candidate", edgeId: "ship" },
    });
  });

  // Why: step 3; above its cap an edge is never skipped silently: its on-cap edge is taken and counted,
  // and the capped edge keeps its count.
  it("an edge at its cap takes its on-cap edge instead", () => {
    const next = decided({ ...at("review", "failed", { fix: 3 }), chosenEdgeId: "fix" });
    expect(next).toStrictEqual({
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
  it("an on-cap chain is followed past each capped edge", () => {
    const chained = valid({
      ...raw,
      edges: raw.edges.map((e) => (e.edgeId === "review-escalate" ? { ...e, cap: 1, onCap: "redesign" } : e)),
    });
    const next = decided({
      ...at("review", "failed", { fix: 3, "review-escalate": 1 }),
      def: chained,
      chosenEdgeId: "fix",
    });
    if (!(next.decision === "take")) expect.unreachable();
    if (next.edge.edgeId !== "redesign") expect.unreachable();
    expect(next.capped).toStrictEqual(["fix", "review-escalate"]);
    expect(next.counters).toStrictEqual({ fix: 3, "review-escalate": 1, redesign: 1 });
  });

  // Why: step 4; a cap hit leaves the capped edge's count as it was, so an owner extension granted after
  // it buys exactly its extra traversals, and they run out too.
  it("an extension after a cap hit raises the cap and keeps the count", () => {
    const capped = decided({ ...at("review", "failed", { fix: 3 }), chosenEdgeId: "fix" });
    if (!(capped.decision === "take")) expect.unreachable();
    expect(capped.counters).toStrictEqual({ fix: 3, "review-escalate": 1 });
    const extensions = [{ edgeId: "fix", extraTraversals: 1, citationRef: "decision-7" }];
    const extended = decided({ ...at("review", "failed", capped.counters), chosenEdgeId: "fix", extensions });
    if (!(extended.decision === "take")) expect.unreachable();
    if (extended.edge.edgeId !== "fix") expect.unreachable();
    expect(extended.counters).toStrictEqual({ fix: 4, "review-escalate": 1 });
    const spent = decided({ ...at("review", "failed", extended.counters), chosenEdgeId: "fix", extensions });
    if (!(spent.decision === "take")) expect.unreachable();
    if (spent.edge.edgeId !== "review-escalate") expect.unreachable();
  });

  // Why: step 4; an extension only ever raises a cap. NaN or Infinity would remove it and let the item loop
  // on the edge, and a negative number would lower it.
  it("an extension that is not a positive safe integer is refused, naming the edge", () => {
    for (const extraTraversals of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      const extension = { extraTraversals, citationRef: "decision-7" };
      expect(
        () =>
          route({
            ...at("review", "failed", { fix: 3 }),
            chosenEdgeId: "fix",
            extensions: [{ ...extension, edgeId: "fix" }],
          }),
        `route with ${extraTraversals}`,
      ).toThrow(
        expect.objectContaining({ name: "Error", message: expect.stringMatching(/edge fix .*positive safe integer/) }),
      );
      expect(
        () => spawnOnAsk({ ...spawnAt(1), extensions: [{ ...extension, edgeId: "spawn-bug" }] }),
        `spawnOnAsk with ${extraTraversals}`,
      ).toThrow(
        expect.objectContaining({
          name: "Error",
          message: expect.stringMatching(/edge spawn-bug .*positive safe integer/),
        }),
      );
    }
  });

  // Why: only the checked edge's extensions count, so another edge's invalid one does not stop this route.
  it("an invalid extension of another edge does not affect the checked edge", () => {
    const extensions = [{ edgeId: "redesign", extraTraversals: Number.NaN, citationRef: "decision-7" }];
    const next = decided({ ...at("review", "failed", { fix: 3 }), chosenEdgeId: "fix", extensions });
    if (!(next.decision === "take")) expect.unreachable();
    if (next.edge.edgeId !== "review-escalate") expect.unreachable();
  });

  // Why: step 3; the item's stage transitions are bounded by the pack's limit; one past it escalates.
  // Spawn and task edges are not stage transitions and do not use up the limit.
  it("a stage transition past max_transitions escalates", () => {
    const counters = { "design-done": 2, "build-done": 2, fix: 1, redesign: 1, "spawn-bug": 1 };
    expect(decided(at("build", "passed", counters))).toStrictEqual({ decision: "escalate", reason: "max_transitions" });
    if (decided(at("build", "bug_found", { ...counters, "spawn-bug": 0 })).decision !== "take") expect.unreachable();
  });

  // Why: every spawn is an edge; an ask that maps to no edge of the stage is refused, never improvised.
  it("a spawn on ask with no edge is refused with no_edge_for_spawn", () => {
    expect(spawnOnAsk({ ...spawnAt(0), target: { variant: "spawn", typeId: "incident" } })).toStrictEqual({
      ok: false,
      error: { rejected: "no_edge_for_spawn" },
    });
  });

  // Why: the research ladder's two spawns are distinct intents of one ask; the edge counts once, at step 1.
  it("a laddered ask counts its edge at step 1 only", () => {
    const first = spawnOnAsk(spawnAt(1));
    if (!(first.ok && first.value.decision === "take")) expect.unreachable();
    if (first.value.counted !== true) expect.unreachable();
    expect(first.value.counters).toStrictEqual({ "spawn-bug": 1 });
    const third = spawnOnAsk({ ...spawnAt(3, first.value.counters), firstStep: first.value });
    if (!(third.ok && third.value.decision === "take")) expect.unreachable();
    if (third.value.counted !== false) expect.unreachable();
    if (third.value.edge.edgeId !== "spawn-bug") expect.unreachable();
    expect(third.value.counters).toStrictEqual({ "spawn-bug": 1 });
    expect(third.value.intent).toStrictEqual({ requestIdentity: ask, ladderStep: 3 });
  });

  // Why: a cap is never skipped silently; when step 1 of a laddered ask met the cap, step 3 follows it to
  // the on-cap edge instead of spawning on the capped edge.
  it("a later ladder step follows step 1 onto the on-cap edge", () => {
    const first = spawnOnAsk(spawnAt(1, { "spawn-bug": 2 }));
    if (!(first.ok && first.value.decision === "take")) expect.unreachable();
    if (first.value.edge.edgeId !== "build-escalate") expect.unreachable();
    const third = spawnOnAsk({ ...spawnAt(3, first.value.counters), firstStep: first.value });
    if (!(third.ok && third.value.decision === "take")) expect.unreachable();
    if (third.value.edge.edgeId !== "build-escalate") expect.unreachable();
    if (third.value.counted !== false) expect.unreachable();
    expect(third.value.counters).toStrictEqual({ "spawn-bug": 2, "build-escalate": 1 });
  });

  // Why: a spawn whose cap redirects it onto a stage edge is a stage transition; the transition limit holds
  // for it as for any route, so the item escalates instead of taking one transition too many.
  it("a capped spawn redirected onto a stage edge past max_transitions escalates", () => {
    const redirected = valid({
      ...raw,
      edges: raw.edges.map((e) => (e.edgeId === "spawn-bug" ? { ...e, onCap: "build-done" } : e)),
      limits: { maxTransitions: 1 },
    });
    expect(spawnOnAsk({ ...spawnAt(1, { "spawn-bug": 2, "design-done": 1 }), def: redirected })).toStrictEqual({
      ok: true,
      value: { decision: "escalate", reason: "max_transitions" },
    });
  });

  // Why: edge IDs are pack data; one named like an inherited object property starts at zero, is counted,
  // and uses up the transition limit like any other.
  it("an edge named constructor is counted from zero and bounded by the limit", () => {
    const named = valid({
      ...raw,
      edges: raw.edges.map((e) => (e.edgeId === "design-done" ? { ...e, edgeId: "constructor" } : e)),
      limits: { maxTransitions: 1 },
    });
    const first = decided({ ...at("design", "passed"), def: named });
    if (!(first.decision === "take")) expect.unreachable();
    expect(first.counters).toStrictEqual({ constructor: 1 });
    expect(decided({ ...at("build", "passed", first.counters), def: named })).toStrictEqual({
      decision: "escalate",
      reason: "max_transitions",
    });
  });

  for (const { why, signals, exitFindings = [], exitOutcome = passed, outcome, reason } of outcomeCases) {
    it(why, () => {
      expect<unknown>(
        work.resolveRoutingOutcome(
          { tag: "exited", traversal, outcome: exitOutcome, findings: exitFindings },
          { findings: [], ...signals },
        ),
      ).toStrictEqual({ outcome, reason });
    });
  }

  // Why: a finding from a newer producer must not become an edge outcome the resolver does not understand.
  it("an unsupported finding classification escalates", () => {
    const unknown = { ...finding };
    Reflect.set(unknown, "kind", "unexpected");
    expect(
      work.resolveRoutingOutcome(
        { tag: "exited", traversal, outcome: passed, findings: ["review"] },
        { findings: [unknown] },
      ),
    ).toStrictEqual({ outcome: "escalated", reason: "unclassified_finding" });
  });
});
