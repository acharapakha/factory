// Real pack entries through the work domain's public traversal and routing decisions.
import assert from "node:assert/strict";
import { test } from "node:test";
import { route, spawnOnAsk } from "../src/index.ts";
import { assignmentId, projectId, turnSeq } from "./ids.ts";
import { incident } from "./pack.ts";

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
test("core ends unsuccessfully on every exhausted cap", () => {
  const { def } = incident();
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
