// Real pack entries through the work domain's public traversal and routing decisions.
import assert from "node:assert/strict";
import { test } from "node:test";
import { route, spawnOnAsk } from "../src/index.ts";
import { assignmentId, projectId, turnSeq } from "./ids.ts";
import { incident, ticket } from "./pack.ts";

const intent = {
  requestIdentity: {
    logicalTurn: {
      projectId: projectId("project-1"),
      assignmentId: assignmentId("asg-1"),
      logicalTurnSeq: turnSeq(1),
    },
    publicationSlot: 0,
  },
  ladderStep: 1,
};

// Exercise the next request at each declared limit, including detours inside a stage.
for (const [pack, load] of Object.entries({ core: incident, ticket })) {
  test(`${pack} ends unsuccessfully on every exhausted cap`, () => {
    const { def } = load();
    for (const { edgeId, cap, from, to, onOutcome } of def.definition.edges) {
      if (cap === undefined) continue;
      const input = { def, stageId: from, counters: { [edgeId]: cap }, extensions: [] };
      const result =
        to.variant === "task"
          ? spawnOnAsk({ ...input, target: to, intent })
          : route({ ...input, outcome: onOutcome, chosenEdgeId: edgeId });
      assert.ok(result.ok && result.value.decision === "take", edgeId);
      assert.deepEqual(result.value.capped, [edgeId], edgeId);
      const end = result.value.edge.to;
      assert.equal(end.variant, "terminate", edgeId);
      const outcome = def.definition.terminationOutcomes.find((o) => o.outcomeId === end.outcomeId);
      assert.equal(outcome?.successful, false, edgeId);
    }
  });
}

test("ticket intake blocks work that is not ready", () => {
  ticket().finish("intake", "blocked", false, { findings: [{ findingId: "scope", kind: "not_ready" }] });
});

test("ticket research counts a detour and resumes intake", () => {
  const flow = ticket();
  const role = "researcher";
  assert.ok(flow.binding("intake").allowedDetourRoles.includes(role));
  const asked = flow.ask(role, intent);
  assert.deepEqual(asked.edge.to, { variant: "task", role });
  assert.equal(asked.counted, true);
  assert.equal(flow.advance("intake", "implement").counters.intake_research, 1);
});

function ticketAt(stage: "validate" | "ship") {
  const flow = ticket();
  flow.advance("intake", "implement");
  flow.advance("implement", "validate");
  if (stage === "ship") flow.advance("validate", "ship");
  return flow;
}

test("ticket delivery requires a verified merge even for an untainted change", () => {
  const flow = ticketAt("ship");
  const implement = flow.binding("implement");
  assert.equal(implement.hostedCiPolicy, "untainted_or_restricted_runner");
  assert.ok(implement.permittedEffectClasses.includes("open_pr"));
  assert.equal(flow.binding("validate").hostedCiPolicy, "untainted_or_restricted_runner");
  flow.checkpoint("ship", "ship_approval");
  flow.output("ship", "shipping_verification");
  const verified = flow.advance("ship", "close", { findings: [], shipOperation: "complete" });
  assert.equal(verified.reason, "ship_verified");
  flow.finish("close", "delivered", true);
});

const fix = { findingId: "review", kind: "local_fix" } as const;

for (const [kind, reason, edge] of [
  ["systemic_redesign", "systemic_redesign", "validate_redesign"],
  ["rejected", "conflicting_findings", "validate_escalate"],
] as const) {
  test(`ticket validation with a local fix alongside ${kind} takes ${edge}`, () => {
    const result = ticketAt("validate").finish("validate", "escalated", false, {
      findings: [fix, { findingId: "second-review", kind }],
    });
    assert.equal(result.reason, reason);
    assert.equal(result.edge.edgeId, edge);
  });
}

for (const stage of ["validate", "ship"] as const) {
  test(`ticket escalates an unclassified finding at ${stage}`, () => {
    const signals = stage === "ship" ? { findings: [], shipOperation: "complete" as const } : { findings: [] };
    const result = ticketAt(stage).finish(stage, "escalated", false, signals, { exitFindings: ["gate"] });
    assert.equal(result.reason, "unclassified_finding");
    assert.equal(result.edge.edgeId, `${stage}_escalate`);
  });
}

test("ticket implementation escalates when a task runs out of retries", () => {
  const flow = ticket();
  flow.advance("intake", "implement");
  const result = flow.finish("implement", "escalated", false, { findings: [] }, { taskFailed: true });
  assert.equal(result.reason, "task_failed_after_retries");
  assert.equal(result.edge.edgeId, "impl_escalate");
});

for (const [shipOperation, findings, outcome, reason, edge] of [
  ["complete", [fix], "escalated", "conflicting_findings", "ship_escalate"],
  ["needs_owner", [], "escalated", "ship_unresolved", "ship_escalate"],
  ["refused", [], "rejected", "ship_refused", "ship_rejected"],
] as const) {
  test(`ticket shipping takes ${edge} for ${reason}`, () => {
    const flow = ticketAt("ship");
    // Unsupported handover is an audit fact and cannot change the routing outcome.
    assert.ok(!flow.def.definition.edges.some((edge) => edge.onOutcome === "action_handover_unsupported"));
    const result = flow.finish("ship", outcome, false, { shipOperation, findings });
    assert.equal(result.reason, reason);
    assert.equal(result.edge.edgeId, edge);
  });
}

test("ticket shipping reworks a failed CI condition and updates the existing PR", () => {
  const flow = ticketAt("ship");
  const ship = flow.binding("ship");
  assert.equal(ship.hostedCiPolicy, "after_ship_approval");
  assert.ok(ship.gates.includes("hosted_ci") && ship.gates.includes("ship_gate"));
  flow.checkpoint("ship", "ship_approval");
  flow.permits("git_push", "open_pr", "merge");
  const rework = flow.advance("ship", "implement", { findings: [], shipOperation: "superseded_by_route" });
  assert.equal(rework.reason, "ship_condition_unmet");
  assert.equal(rework.counters.ship_ci_failed, 1);
  flow.advance("implement", "validate");
  flow.advance("validate", "ship");
  flow.checkpoint("ship", "ship_approval");
  flow.permits("git_push", "update_pr", "merge");
  flow.output("ship", "shipping_verification");
  flow.advance("ship", "close", { findings: [], shipOperation: "complete" });
  flow.finish("close", "delivered", true);
});

function incidentAtRebuild() {
  const flow = incident();
  flow.advance("triage_quarantine", "contain");
  flow.advance("contain", "rotate");
  flow.checkpoint("rotate", "rotation_confirmed");
  flow.advance("rotate", "verify_rotation");
  flow.advance("verify_rotation", "rotate", { findings: [], remediation: "still_active" });
  flow.advance("rotate", "verify_rotation");
  flow.output("verify_rotation", "rotation_verification");
  flow.advance("verify_rotation", "tombstone_and_rebuild");
  flow.checkpoint("tombstone_and_rebuild", "tombstone_t3_approved");
  return flow;
}

// The empty decision still needs the T3 checkpoint and rebuild record before closure.
test("core closes an approved incident with nothing to tombstone after rebuild", () => {
  const flow = incidentAtRebuild();
  flow.output("tombstone_and_rebuild", "remediation_rebuild_record");
  const rebuilt = flow.advance("tombstone_and_rebuild", "close", {
    findings: [],
    remediation: "nothing_to_tombstone",
  });
  assert.equal(rebuilt.edge.onOutcome, "nothing_to_tombstone");
  flow.finish("close", "resolved", true, { findings: [], remediation: "closed" });
});

function incidentAtClose() {
  const flow = incidentAtRebuild();
  flow.permits("tombstone");
  const tombstone = flow.binding("tombstone_and_rebuild");
  assert.deepEqual(tombstone.permittedEffectClasses, ["tombstone"]);
  assert.deepEqual(tombstone.tools, ["request_approval"]);
  flow.output("tombstone_and_rebuild", "remediation_rebuild_record");
  flow.advance("tombstone_and_rebuild", "close");
  return flow;
}

test("core resolves a confirmed incident after rotation, tombstone approval and rebuild", () => {
  const result = incidentAtClose().finish("close", "resolved", true, { findings: [], remediation: "closed" });
  assert.equal(result.reason, "remediation_closed");
});

test("core escalates closed remediation with a still-active finding", () => {
  const result = incidentAtClose().finish("close", "escalated", false, {
    findings: [{ findingId: "secret", kind: "still_active" }],
    remediation: "closed",
  });
  assert.equal(result.reason, "conflicting_findings");
  assert.equal(result.edge.edgeId, "close_escalate");
});

test("core requires owner clearance for a false-positive finding", () => {
  const result = incident().finish("triage_quarantine", "escalated", false, {
    findings: [{ findingId: "secret", kind: "cleared_false_positive" }],
  });
  assert.equal(result.reason, "owner_clearance_required");
  assert.equal(result.edge.edgeId, "triage_escalate");
});

test("core owner clearance ends a false positive at triage", () => {
  const flow = incident();
  assert.ok(flow.binding("triage_quarantine").gates.includes("human_checkpoint"));
  flow.finish("triage_quarantine", "cleared_false_positive", false, {
    findings: [],
    remediation: "cleared_false_positive",
  });
});
