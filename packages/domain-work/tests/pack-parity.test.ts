// Real pack entries through the work domain's public traversal and routing decisions.
import assert from "node:assert/strict";
import { test } from "node:test";
import { verifyStepScopeDigest } from "@acharapakha/factory-contracts/digest";
import type { TraversalSignals } from "../src/index.ts";
import { assignmentId, projectId, turnSeq } from "./ids.ts";
import { incident, simulate, ticket } from "./pack.ts";

const operation = "domain-effects/machines/effect_operation";
const approval = "domain-policy/machines/approval";
const approve = ["approve", "--guard", "eligible_approver_with_step_up=true"];
const remediationMachine = "tooling-sim/machines/domain-ledger/secret_remediation";
const visibility = "tooling-sim/machines/domain-ledger/ledger_entry_visibility";

const fix: TraversalSignals = { findings: [{ findingId: "review", kind: "local_fix" }] };

// Why: an untainted change can go to hosted CI before shipping, but delivery still needs a verified merge.
test("an untainted ticket reaches delivery through validation, shipping and closure", () => {
  const flow = ticket();
  flow.advance("intake", "implement");
  const implement = flow.binding("implement");
  assert.equal(implement.hostedCiPolicy, "untainted_or_restricted_runner");
  assert.ok(implement.permittedEffectClasses.includes("open_pr"));
  flow.advance("implement", "validate");
  assert.equal(flow.binding("validate").hostedCiPolicy, "untainted_or_restricted_runner");
  flow.advance("validate", "ship");
  flow.checkpoint("ship", "ship_approval");
  flow.output("ship", "shipping_verification");
  const verified = flow.advance("ship", "close", { findings: [], shipOperation: "complete" });
  assert.equal(verified.reason, "ship_verified");
  flow.finish("close", "delivered", true);
});

// Why: the research request is a counted task inside the stage. Its result must leave the parent able to proceed.
test("an intake ask detours to the researcher and resumes intake", () => {
  const flow = ticket();
  const role = "researcher";
  assert.ok(flow.binding("intake").allowedDetourRoles.includes(role));
  const asked = flow.ask(role, {
    requestIdentity: {
      logicalTurn: {
        projectId: projectId("project-1"),
        assignmentId: assignmentId("asg-1"),
        logicalTurnSeq: turnSeq(1),
      },
      publicationSlot: 0,
    },
    ladderStep: 1,
  });
  assert.deepEqual(asked.edge.to, { variant: "task", role });
  assert.equal(asked.counted, true);
  assert.equal(flow.advance("intake", "implement").counters.intake_research, 1);
});

// Why: validation and shipping have independent rework allowances. Neither can loop forever.
for (const stage of ["validate", "ship"]) {
  test(`the fourth local fix at ${stage} takes its escalation edge`, () => {
    const flow = ticket();
    flow.advance("intake", "implement");
    const edge = `${stage}_fix`;
    for (let count = 1; count <= 4; count++) {
      flow.advance("implement", "validate");
      if (stage === "ship") flow.advance("validate", "ship");
      if (count <= 3) {
        const rework = flow.advance(stage, "implement", fix);
        assert.equal(rework.counters[edge], count);
      } else {
        const capped = flow.finish(stage, "escalated", false, fix);
        assert.deepEqual(capped.capped, [edge]);
        assert.equal(capped.counters[edge], 3);
        assert.equal(capped.counters[`${stage}_escalate`], 1);
      }
    }
  });
}

// Why: a systemic problem takes precedence over a local repair. Other disagreements must fail closed.
for (const [kind, reason, edge] of [
  ["systemic_redesign", "systemic_redesign", "validate_redesign"],
  ["rejected", "conflicting_findings", "validate_escalate"],
] as const) {
  test(`a local fix alongside ${kind} takes ${edge}`, () => {
    const flow = ticket();
    flow.advance("intake", "implement");
    flow.advance("implement", "validate");
    const result = flow.finish("validate", "escalated", false, {
      findings: [...fix.findings, { findingId: "second-review", kind }],
    });
    assert.equal(result.reason, reason);
    assert.equal(result.edge.edgeId, edge);
  });
}

// Why: the current implementation stage is single-task. Exercise the planning failure at the machine
// boundary so a rejected plan cannot pass through an empty gate result.
test("a rejected plan takes the implementation escalation edge", () => {
  const flow = ticket();
  flow.advance("intake", "implement");
  assert.equal(flow.binding("implement").parallelism, "single");
  const result = flow.finish("implement", "escalated", false, { findings: [] }, "cyclic");
  assert.equal(result.reason, "plan_rejected_cyclic");
  assert.equal(result.edge.edgeId, "impl_escalate");
});

// Why: unsupported handover is an audit fact. It contributes no finding and cannot override the ship decision.
test("a refused ship without a handover finding ends in rejection", () => {
  const flow = ticket();
  flow.advance("intake", "implement");
  flow.advance("implement", "validate");
  flow.advance("validate", "ship");
  assert.ok(!flow.def.definition.edges.some((edge) => edge.onOutcome === "action_handover_unsupported"));
  const shipOperation = simulate(operation, ["step_denied"], "refused");
  const result = flow.finish("ship", "rejected", false, { findings: [], shipOperation });
  assert.equal(result.reason, "ship_refused");
  assert.equal(result.edge.edgeId, "ship_rejected");
});

// Why: after partial application a denial needs an owner and cannot safely be treated as outright refusal.
test("shipping that needs an owner escalates", () => {
  const flow = ticket();
  flow.advance("intake", "implement");
  flow.advance("implement", "validate");
  flow.advance("validate", "ship");
  const shipOperation = simulate(
    operation,
    ["dispatch_started", "step_denied", "--guard", "nothing_applied=false"],
    "needs_owner",
  );
  assert.equal(flow.finish("ship", "escalated", false, { findings: [], shipOperation }).reason, "ship_unresolved");
});

// Why: red hosted CI after opening a PR sends the item back for a fix. The changed head needs a new
// approval and the second ship has to update the existing PR before closure.
test("a tainted ship reworks a failed CI condition and ships the new head", () => {
  const flow = ticket();
  flow.advance("intake", "implement");
  flow.advance("implement", "validate");
  flow.advance("validate", "ship");
  const ship = flow.binding("ship");
  assert.equal(ship.hostedCiPolicy, "after_ship_approval");
  assert.ok(ship.gates.includes("hosted_ci") && ship.gates.includes("ship_gate"));
  flow.checkpoint("ship", "ship_approval");
  flow.scope("git_push", "branch-1", "head-1");
  flow.scope("open_pr", "pulls", "head-1");
  const original = flow.scope("merge", "pr-1", "head-1");
  const approved = simulate(approval, approve, "approved");
  simulate("domain-effects/machines/effect_step", ["final_check_condition_unmet"], "denied");
  const superseded = simulate(operation, ["dispatch_started", "step_condition_unmet"], "superseded_by_route");
  const rework = flow.advance("ship", "implement", { findings: [], shipOperation: superseded });
  assert.equal(rework.reason, "ship_condition_unmet");
  assert.equal(rework.counters.ship_ci_failed, 1);

  flow.advance("implement", "validate");
  assert.equal(verifyStepScopeDigest({ ...original, artifactRevision: "head-2" }), false);
  simulate(approval, ["--from", approved, "digest_changed"], "voided");
  flow.advance("validate", "ship");
  flow.checkpoint("ship", "ship_approval");
  flow.scope("git_push", "branch-1", "head-2");
  flow.scope("update_pr", original.targetRef.object, "head-2");
  const fresh = flow.scope("merge", original.targetRef.object, "head-2");
  assert.notEqual(fresh.stepScopeDigest, original.stepScopeDigest);
  simulate(approval, approve, "approved");
  flow.output("ship", "shipping_verification");
  const complete = simulate(operation, ["dispatch_started", "all_steps_verified"], "complete");
  flow.advance("ship", "close", { findings: [], shipOperation: complete });
  flow.finish("close", "delivered", true);
});

// Why: an active secret must rotate again, and each quarantined entry needs its own tombstone before rebuild.
test("a confirmed incident resolves only after rotation, per-entry T3 and rebuild", () => {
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
  const tombstone = flow.binding("tombstone_and_rebuild");
  assert.deepEqual(tombstone.permittedEffectClasses, ["tombstone"]);
  assert.deepEqual(tombstone.tools, ["request_approval"]);
  const first = flow.scope("tombstone", "entry-1");
  const second = flow.scope("tombstone", "entry-2");
  assert.equal(verifyStepScopeDigest({ ...first, targetRef: second.targetRef }), false);
  for (const entry of [first, second]) {
    assert.ok(verifyStepScopeDigest(entry));
    simulate(approval, approve, "approved");
    simulate(visibility, ["detection", "tombstone_t3"], "tombstoned");
  }
  flow.output("tombstone_and_rebuild", "remediation_rebuild_record");
  const rebuilt = simulate(
    remediationMachine,
    ["detected", "contain", "rotation_verified", "tombstone_t3", "rebuild_done"],
    "derived_rebuilt",
  );
  flow.advance("tombstone_and_rebuild", "close");
  const remediation = simulate(remediationMachine, ["--from", rebuilt, "close"], "closed");
  assert.equal(flow.finish("close", "resolved", true, { findings: [], remediation }).reason, "remediation_closed");
});

// Why: owner clearance releases quarantine without dispatching an agent or claiming successful remediation.
test("owner T2 clearance ends a false positive at triage", () => {
  const flow = incident();
  assert.ok(flow.binding("triage_quarantine").gates.includes("human_checkpoint"));
  const remediation = simulate(remediationMachine, ["detected", "owner_clear_t2"], "cleared_false_positive");
  simulate(visibility, ["detection", "owner_lifts_t2"], "visible");
  flow.finish("triage_quarantine", "cleared_false_positive", false, { findings: [], remediation });
});
