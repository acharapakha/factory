import { ActivityContractError, implementActivity, registerActivities } from "@acharapakha/factory-contracts";
import { assessGate } from "@acharapakha/factory-domain/decisions";
import { mayPublish } from "@acharapakha/factory-domain/policy";
import { alive } from "@acharapakha/factory-platform/temporal/heartbeat";
import { StorageRefusal } from "@acharapakha/factory-platform-db";
import { accept } from "./accept.ts";
import { assess } from "./assess.ts";
import { bindInputs, type GateHost } from "./bind.ts";
import { markOf } from "./mark.ts";
import { matchMerge, planMerge, planPublication, planShip } from "./plan.ts";
import { type CiReturns, returnCi } from "./return-ci.ts";
import { type ReviewReturns, returnReview } from "./return-review.ts";
import type { ShipSource, ShipStore } from "./types.ts";
import { type MainHost, verifyMain, verifyRepair } from "./verify-main.ts";

/** The policy rules the app uses to gather the gate's facts and to check a program's approval again. */
export { contentMatters, joinLabels, matchProtected } from "@acharapakha/factory-domain/policy";
export type { GateHost } from "./bind.ts";
export { clashReason, type JoinedChange, type JoinOutcome, joinedMirrors, joinsOf, lastJoin } from "./join.ts";
export { takenBack } from "./mark.ts";
export { matchPlan, planMerge, planPublication, planShip, shipKey, stepProblem } from "./plan.ts";
export type { CiReturns } from "./return-ci.ts";
export type { ReviewReturns } from "./return-review.ts";
export { commitMessageInstruction, MAX_REVIEW_FINDING_BYTES, reviewFinding } from "./review-findings.ts";
export { acceptedLookup, reviewedBeforeJoin, type ShipResolver, shipStore } from "./store.ts";
export type { AssessmentRecord, MergeSnapshot, ShipSnapshot, ShipSource, ShipStore } from "./types.ts";
export type { MainHost } from "./verify-main.ts";
export { selectedFailure } from "./verify-main.ts";

const published = (source: ShipSource) => source.openPr !== null && source.expectedOldRevision === source.headRevision;

export function shipActivities(
  store: ShipStore,
  host: GateHost,
  ci?: CiReturns,
  reviews?: ReviewReturns,
  main?: MainHost,
) {
  return registerActivities([
    implementActivity("gate.planPublication.v1", async (input) => {
      if (input.acceptedRevisionRef !== undefined)
        throw new ActivityContractError("invalid_request", "gate.planPublication.v1", ["acceptedRevisionRef"]);
      return store.publication(input, async (source, facts) => {
        const no = { variant: "not_now" } as const;
        if (!source || published(source)) return no;
        if ((["branch", "title", "body"] as const).some((field) => source.textVisibility?.[field] !== "public"))
          return no;
        const plan = planPublication(input, source);
        const { scope, operationKey, steps } = plan.proposal;
        const data = await facts(plan.proposal).catch((error: unknown) => {
          // A withheld text or an invalid stored fact cannot support publication. Let a failed read retry.
          if (error instanceof ActivityContractError && error.code === "invalid_request") return null;
          if (error instanceof StorageRefusal && (error.code === "invalid_request" || error.code === "stale_revision"))
            return null;
          throw error;
        });
        if (!data) return no;
        const bound = await bindInputs({ gateKind: "ship", scope, operationKey }, data, host);
        if (typeof bound === "string") return no;
        const finding = assessGate(bound.facts);
        if (finding.verdict === "failed" || finding.ci === "missing") return no;
        const { labels } = bound.bundle;
        const mark = markOf(bound.critical, finding.findings, labels, bound.facts.ownerInput);
        return mayPublish(
          mark.hits,
          labels,
          steps.map((step) => step.actionContract),
        ).allowed
          ? { variant: "planned", plan }
          : no;
      });
    }),
    implementActivity("gate.planShip.v1", async (input) => {
      if (input.acceptedRevisionRef !== undefined)
        throw new ActivityContractError("invalid_request", "gate.planShip.v1", ["acceptedRevisionRef"]);
      return store.plan(input, (source) =>
        source && published(source) ? planMerge(input, source) : planShip(input, source),
      );
    }),
    implementActivity("gate.joinBase.v1", async (input) => alive(() => store.join(input))),
    implementActivity("gate.assess.v1", (input) => assess(store, host, input)),
    implementActivity("gate.outsideReview.v1", async (input) => {
      if (input.closePending) return (await store.closeConflictedMerge(input)) ? "conflict" : "go_on";
      if (!host.prStatus) return "go_on";
      const data = await store.readPlannedMerge(input);
      if (!data) return "go_on";
      const { source, proposal } = data;
      const { scope, mergeStepId } = input;
      if (
        proposal.steps.length !== 1 ||
        !published(source) ||
        source.openPr === null ||
        matchMerge(scope, proposal, source)?.mergeStepId !== mergeStepId
      )
        return "go_on";
      const pr = await host.prStatus(source.repo, source.openPr);
      return pr.ok &&
        pr.value.state === "open" &&
        pr.value.headSha === source.headRevision &&
        pr.value.mergeability === "conflict"
        ? "conflict"
        : "go_on";
    }),
    implementActivity("gate.recordAccepted.v1", (input) => accept(store, host, input)),
    implementActivity("gate.verifyRepair.v1", (input) => verifyRepair(store, main, input)),
    implementActivity("gate.verifyMain.v1", (input) => verifyMain(store, main, input, host)),
    implementActivity("gate.returnCi.v1", async (input) =>
      ci ? returnCi(ci, input) : { variant: "ineligible" as const, reason: "ci_evidence_unsupported" as const },
    ),
    implementActivity("gate.returnReview.v1", async (input) => {
      if (!reviews) throw new Error("Review return storage unavailable");
      return returnReview(reviews, input);
    }),
  ]);
}
