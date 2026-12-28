import { ActivityContractError, implementActivity, registerActivities } from "@acharapakha/factory-contracts";
import { alive } from "@acharapakha/factory-platform/temporal/heartbeat";
import { accept } from "./accept.ts";
import { assess } from "./assess.ts";
import type { GateHost } from "./bind.ts";
import { planShip } from "./plan.ts";
import { type CiReturns, returnCi } from "./return-ci.ts";
import { type ReviewReturns, returnReview } from "./return-review.ts";
import type { ShipStore } from "./types.ts";
import { type MainHost, verifyMain, verifyRepair } from "./verify-main.ts";

/** The policy rules the app uses to gather the gate's facts and to check a program's approval again. */
export { contentMatters, joinLabels, matchProtected } from "@acharapakha/factory-domain/policy";
export type { GateHost } from "./bind.ts";
export { conflictFinding, MAX_CONFLICT_FINDING_BYTES } from "./conflict.ts";
export { clashReason, type JoinedChange, type JoinOutcome, joinedMirrors, joinsOf, lastJoin } from "./join.ts";
export { takenBack } from "./mark.ts";
export { type QueueApproval, type QueueObservation, queueProof } from "./queue-proof.ts";
export type { CiReturns } from "./return-ci.ts";
export type { ReviewReturns } from "./return-review.ts";
export { MAX_REVIEW_FINDING_BYTES, reviewFinding } from "./review-findings.ts";
export { acceptedLookup, type ShipResolver, shipStore } from "./store.ts";
export type { AssessmentRecord, MergeSnapshot, ShipSnapshot, ShipSource, ShipStore } from "./types.ts";
export type { MainHost } from "./verify-main.ts";
export { selectedFailure } from "./verify-main.ts";

export function shipActivities(
  store: ShipStore,
  host: GateHost,
  ci?: CiReturns,
  reviews?: ReviewReturns,
  main?: MainHost,
) {
  return registerActivities([
    implementActivity("gate.planShip.v1", async (input) => {
      if (input.acceptedRevisionRef !== undefined)
        throw new ActivityContractError("invalid_request", "gate.planShip.v1", ["acceptedRevisionRef"]);
      return store.plan(input, (source) => planShip(input, source));
    }),
    implementActivity("gate.joinBase.v1", async (input) => alive(() => store.join(input))),
    implementActivity("gate.assess.v1", (input) => assess(store, host, input)),
    implementActivity("gate.recordAccepted.v1", (input) => accept(store, input)),
    implementActivity("gate.verifyRepair.v1", (input) => verifyRepair(store, main, input)),
    implementActivity("gate.verifyMain.v1", (input) => verifyMain(store, main, input)),
    implementActivity("gate.returnCi.v1", async (input) =>
      ci ? returnCi(ci, input) : { variant: "ineligible" as const, reason: "ci_evidence_unsupported" as const },
    ),
    implementActivity("gate.returnReview.v1", async (input) => {
      if (!reviews) throw new Error("Review return storage unavailable");
      return returnReview(reviews, input);
    }),
  ]);
}
