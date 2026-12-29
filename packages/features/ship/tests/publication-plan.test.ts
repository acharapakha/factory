import { describe, expect, it } from "bun:test";
import { validateContract } from "@acharapakha/factory-contracts";
import { digest, digestBytes } from "@acharapakha/factory-contracts/digest";
import * as ship from "../src/activities/index.ts";
import { base, completed, fixture, head, stage } from "./fixture.ts";

const published = { openPr: 17, expectedOldRevision: head };

describe("publication plan", () => {
  it("publication ends with proof of the open or updated pull request", async () => {
    for (const openPr of [null, 17]) {
      const { snapshot } = await fixture({ openPr });
      const plan = ship.planPublication(stage, snapshot.source);
      if (!validateContract("urn:factory:ship:PublicationPlan:1", plan).ok) expect.unreachable();
      expect(Object.keys(plan)).toStrictEqual(["proposal"]);
      const { proposal } = plan;
      if (proposal.effectClass !== "open_pr") expect.unreachable();
      expect(proposal.steps.map((s) => [s.stepId, s.actionContract, s.dependsOn, s.completionContract])).toStrictEqual([
        ["push", "git_push", [], "ref_equals_sha"],
        openPr === null
          ? ["pr", "open_pr", ["push"], "pr_exists_matching"]
          : ["pr", "update_pr", ["push"], "pr_matches_digest"],
      ]);
      for (const step of proposal.steps) {
        const row = snapshot.steps.find((s) => s.stepId === step.stepId);
        if (!row) expect.unreachable();
        expect(ship.stepProblem(snapshot.source, step, row)).toBe(undefined);
      }
    }
  });

  it("merge stands alone and targets the published pull request at the pinned base", async () => {
    const { snapshot } = await fixture(published);
    const plan = ship.planMerge(stage, snapshot.source);
    if (!validateContract("urn:factory:ship:ShipPlan:1", plan).ok) expect.unreachable();
    if (plan.mergeStepId !== "merge") expect.unreachable();
    if (plan.proposal.effectClass !== "merge") expect.unreachable();
    expect(plan.proposal.steps.map((s) => [s.stepId, s.dependsOn, s.completionContract])).toStrictEqual([
      ["merge", [], "pr_merged_at_sha"],
    ]);
    const [step] = plan.proposal.steps;
    const row = snapshot.steps.find((s) => s.stepId === "merge");
    if (!(step && row)) expect.unreachable();
    expect(ship.stepProblem(snapshot.source, step, row)).toBe(undefined);
    row.targetRef.object = "org/repo#18";
    expect(ship.stepProblem(snapshot.source, step, row)).toBe("targetRef.merge");
  });

  it("merge requires both a branch at the head and a known open pull request", async () => {
    const { snapshot } = await fixture(published);
    for (const change of [{ expectedOldRevision: null }, { expectedOldRevision: base }, { openPr: null }]) {
      expect(() => ship.planMerge(stage, { ...snapshot.source, ...change })).toThrow(
        expect.objectContaining({ code: "invalid_request" }),
      );
    }
  });

  it("the three operations have distinct keys and preserve the original ship plan bytes", async () => {
    const {
      snapshot: { source },
    } = await fixture(published);
    const original = ship.planShip(stage, source);
    const { proposal } = original;
    expect(digestBytes(Buffer.from(JSON.stringify(original)))).toBe(
      "sha256:1d944730aa4b521b58491ab4dbca32a42dc3637f38de296a06310cad0a216047",
    );
    const publication = ship.planPublication(stage, source);
    const merge = ship.planMerge(stage, source);
    const plans = [original, publication, merge];
    if (new Set(plans.map((p) => p.proposal.operationKey)).size !== 3) expect.unreachable();
    if (new Set(plans.map((p) => p.proposal.commandId)).size !== 3) expect.unreachable();
    for (const [kind, plan] of [
      ["ship", original],
      ["publication", publication],
      ["merge", merge],
    ] as const) {
      const stored = plan.proposal;
      const { scope } = stored;
      expect(ship.matchPlan(scope, stored, source, kind)).toStrictEqual(plan);
      expect(ship.matchPlan(scope, stored, { ...source, prDigest: digest("changed") }, kind)).toBe(null);
      expect(ship.matchPlan(scope, { ...stored, inputDigest: digest("changed") }, source, kind)).toBe(null);
      if (kind !== "ship") expect(ship.matchPlan(scope, stored, source)).toBe(null);
    }
    const mergeStep = proposal.steps.at(-1);
    if (!mergeStep) expect.unreachable();
    const extended = { ...publication.proposal, steps: [...publication.proposal.steps, mergeStep] };
    for (const kind of ["ship", "publication", "merge"] as const) {
      expect(ship.matchPlan(proposal.scope, extended, source, kind)).toBe(null);
    }
  });

  // Asking again after an approval was taken back must find the same operation, or the broker refuses it as a conflict.
  it("planning again later gives the same operation, whenever an omitted step's destination was looked at", async () => {
    const { snapshot } = await fixture(published);
    const { source } = snapshot;
    const later = (...ids: (keyof typeof source.destinations)[]) => {
      const destinations = { ...source.destinations };
      for (const id of ids) destinations[id] = { ...destinations[id], checkedAt: "2026-12-23T10:00:00.000Z" };
      return { ...source, destinations };
    };
    expect(ship.planPublication(stage, later("merge"))).toStrictEqual(ship.planPublication(stage, source));
    expect(ship.planMerge(stage, later("push", "pr"))).toStrictEqual(ship.planMerge(stage, source));
  });

  it("the gate refuses to assess or record a standalone merge of a different PR", async () => {
    const { snapshot, assess, input, store } = await fixture(published);
    const { proposal } = ship.planMerge(stage, { ...snapshot.source, openPr: 18 });
    if (!snapshot.operation) expect.unreachable();
    snapshot.operation.proposal = proposal;
    const result = await assess({ ...input, operationKey: proposal.operationKey });
    if (result.variant !== "failed") expect.unreachable();
    expect(store.records.get(result.assessmentRef)?.assessment.findings[0]?.subjects).toStrictEqual(["proposal"]);

    const done = await completed(published);
    done.merge.proposal = proposal;
    done.input.operationKey = proposal.operationKey;
    await expect(done.accept()).rejects.toThrow(/ship plan/);
  });
});
