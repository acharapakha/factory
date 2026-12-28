import assert from "node:assert/strict";
import { test } from "node:test";
import { validateContract } from "@acharapakha/factory-contracts";
import { digest, digestBytes } from "@acharapakha/factory-contracts/digest";
import * as ship from "../src/activities/index.ts";
import { base, completed, fixture, head, stage } from "./fixture.ts";

const published = { openPr: 17, expectedOldRevision: head };

test("publication ends with proof of the open or updated pull request", async () => {
  for (const openPr of [null, 17]) {
    const { snapshot } = await fixture({ openPr });
    const plan = ship.planPublication(stage, snapshot.source);
    assert.ok(validateContract("urn:factory:ship:PublicationPlan:1", plan).ok);
    assert.deepEqual(Object.keys(plan), ["proposal"]);
    const { proposal } = plan;
    assert.equal(proposal.effectClass, "open_pr");
    assert.deepEqual(
      proposal.steps.map((s) => [s.stepId, s.actionContract, s.dependsOn, s.completionContract]),
      [
        ["push", "git_push", [], "ref_equals_sha"],
        openPr === null
          ? ["pr", "open_pr", ["push"], "pr_exists_matching"]
          : ["pr", "update_pr", ["push"], "pr_matches_digest"],
      ],
    );
    for (const step of proposal.steps) {
      const row = snapshot.steps.find((s) => s.stepId === step.stepId);
      assert.ok(row);
      assert.equal(ship.stepProblem(snapshot.source, step, row), undefined);
    }
  }
});

test("merge stands alone and targets the published pull request at the pinned base", async () => {
  const { snapshot } = await fixture(published);
  const plan = ship.planMerge(stage, snapshot.source);
  assert.ok(validateContract("urn:factory:ship:ShipPlan:1", plan).ok);
  assert.equal(plan.mergeStepId, "merge");
  assert.equal(plan.proposal.effectClass, "merge");
  assert.deepEqual(
    plan.proposal.steps.map((s) => [s.stepId, s.dependsOn, s.completionContract]),
    [["merge", [], "pr_merged_at_sha"]],
  );
  const [step] = plan.proposal.steps;
  const row = snapshot.steps.find((s) => s.stepId === "merge");
  assert.ok(step && row);
  assert.equal(ship.stepProblem(snapshot.source, step, row), undefined);
  row.targetRef.object = "org/repo#18";
  assert.equal(ship.stepProblem(snapshot.source, step, row), "targetRef.merge");
});

test("merge requires both a branch at the head and a known open pull request", async () => {
  const { snapshot } = await fixture(published);
  for (const change of [{ expectedOldRevision: null }, { expectedOldRevision: base }, { openPr: null }]) {
    assert.throws(() => ship.planMerge(stage, { ...snapshot.source, ...change }), { code: "invalid_request" });
  }
});

test("the three operations have distinct keys and preserve the original ship plan bytes", async () => {
  const {
    snapshot: { source },
  } = await fixture(published);
  const original = ship.planShip(stage, source);
  const { proposal } = original;
  assert.equal(
    digestBytes(Buffer.from(JSON.stringify(original))),
    "sha256:1d944730aa4b521b58491ab4dbca32a42dc3637f38de296a06310cad0a216047",
  );
  const publication = ship.planPublication(stage, source);
  const merge = ship.planMerge(stage, source);
  const plans = [original, publication, merge];
  assert.equal(new Set(plans.map((p) => p.proposal.operationKey)).size, 3);
  assert.equal(new Set(plans.map((p) => p.proposal.commandId)).size, 3);
  for (const [kind, plan] of [
    ["ship", original],
    ["publication", publication],
    ["merge", merge],
  ] as const) {
    const stored = plan.proposal;
    const { scope } = stored;
    assert.deepEqual(ship.matchPlan(scope, stored, source, kind), plan);
    assert.equal(ship.matchPlan(scope, stored, { ...source, prDigest: digest("changed") }, kind), null);
    assert.equal(ship.matchPlan(scope, { ...stored, inputDigest: digest("changed") }, source, kind), null);
    if (kind !== "ship") assert.equal(ship.matchPlan(scope, stored, source), null);
  }
  const mergeStep = proposal.steps.at(-1);
  assert.ok(mergeStep);
  const extended = { ...publication.proposal, steps: [...publication.proposal.steps, mergeStep] };
  for (const kind of ["ship", "publication", "merge"] as const) {
    assert.equal(ship.matchPlan(proposal.scope, extended, source, kind), null);
  }
});

// Asking again after an approval was taken back must find the same operation, or the broker refuses it as a conflict.
test("planning again later gives the same operation, whenever an omitted step's destination was looked at", async () => {
  const { snapshot } = await fixture(published);
  const { source } = snapshot;
  const later = (...ids: (keyof typeof source.destinations)[]) => {
    const destinations = { ...source.destinations };
    for (const id of ids) destinations[id] = { ...destinations[id], checkedAt: "2026-12-23T10:00:00.000Z" };
    return { ...source, destinations };
  };
  assert.deepEqual(ship.planPublication(stage, later("merge")), ship.planPublication(stage, source));
  assert.deepEqual(ship.planMerge(stage, later("push", "pr")), ship.planMerge(stage, source));
});

test("the gate refuses to assess or record a standalone merge of a different PR", async () => {
  const { snapshot, assess, input, store } = await fixture(published);
  const { proposal } = ship.planMerge(stage, { ...snapshot.source, openPr: 18 });
  assert.ok(snapshot.operation);
  snapshot.operation.proposal = proposal;
  const result = await assess({ ...input, operationKey: proposal.operationKey });
  assert.equal(result.variant, "failed");
  assert.deepEqual(store.records.get(result.assessmentRef)?.assessment.findings[0]?.subjects, ["proposal"]);

  const done = await completed(published);
  done.merge.proposal = proposal;
  done.input.operationKey = proposal.operationKey;
  await assert.rejects(done.accept(), /ship plan/);
});
