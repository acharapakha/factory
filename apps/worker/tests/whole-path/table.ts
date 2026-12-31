// Every activity the item and run workflows call on the whole path, and who answers it: a stand-in or the real one.
// When a real activity is built, its line changes from `standIn(...)` to `real(...)` and its stand-in goes away.
// When a workflow calls a new activity, it needs a line here: a call without one fails the test.

import { type ActivityHandler, type ImplementedActivity, implementActivity } from "@acharapakha/factory-contracts";
import type { ActivityName } from "@acharapakha/factory-contracts/temporal";
import { createQuotaStateActivity } from "@acharapakha/factory-features/accounting/activities";
import { releaseLeasesActivity } from "@acharapakha/factory-features/resources/activities";
import * as item from "./item-stand-ins.ts";
import * as run from "./run-stand-ins.ts";
import type { World } from "./world.ts";

export interface Line {
  readonly name: ActivityName;
  bind(world: World): ImplementedActivity;
}

/** The contract is checked on both sides of the stand-in, by the wrapper that real activities use. */
export function standIn<N extends ActivityName>(name: N, answer: (world: World) => ActivityHandler<N>): Line {
  return { name, bind: (world) => implementActivity(name, answer(world)) };
}

/** The activity a feature registers, given what it needs from the world. */
function real<N extends ActivityName>(name: N, bind: (world: World) => ImplementedActivity<N>): Line {
  return { name, bind };
}

/** Declared by a workflow, but this path must not reach it. Give it an answer when a test does. */
function offThePath(name: ActivityName): Line {
  const refuse = (world: World) => async () => world.refuse(`${name} was called, but is not on this path`);
  return { name, bind: (world) => implementActivity(name, refuse(world)) };
}

export const TABLE: readonly Line[] = [
  // Called by the item.
  standIn("intake.prepareAdmission.v1", item.prepareAdmission),
  standIn("releases.resolveItemManifest.v1", item.resolveItemManifest),
  standIn("pipeline.recordTransition.v1", item.recordTransition),
  standIn("pipeline.readRound.v1", item.readRound),
  standIn("pipeline.takeTurn.v1", item.takeTurn),
  standIn("pipeline.assessStage.v1", item.assessStage),
  real("lease.release.v1", () => releaseLeasesActivity),
  standIn("gate.planPublication.v1", () => async () => ({ variant: "not_now" })),
  standIn("gate.planShip.v1", item.planShip),
  standIn("effect.propose.v1", item.propose),
  standIn("gate.assess.v1", item.assessGate),
  standIn("approval.request.v1", item.requestApproval),
  standIn("approval.readAnswer.v1", item.readAnswer),
  standIn("effect.dispatch.v1", item.dispatch),
  standIn("effect.probe.v1", item.probe),
  standIn("effect.settleRound.v1", item.probe),
  standIn("gate.outsideReview.v1", () => async () => "go_on"),
  standIn("gate.recordAccepted.v1", item.recordAccepted),
  standIn("gate.verifyMain.v1", item.verifyMain),
  offThePath("pipeline.startWait.v1"),
  offThePath("pipeline.endWait.v1"),
  offThePath("gate.joinBase.v1"),
  standIn("intake.refreshTicket.v1", () => async () => "stored"),
  offThePath("intake.startRepair.v1"),
  offThePath("gate.verifyRepair.v1"),
  offThePath("gate.returnCi.v1"),
  standIn("gate.returnReview.v1", () => async () => ({ variant: "not_needed" })),
  offThePath("effect.reconcile.v1"),
  offThePath("humanDesk.requestStep.v1"),
  offThePath("intake.dismissAdmission.v1"),
  offThePath("releases.checkMigration.v1"),

  // Called by both.
  standIn("settings.snapshot.v1", run.snapshot),
  standIn("releases.resolveRuntime.v1", run.resolveRuntime),
  offThePath("checkIn.assess.v1"),

  // Called by the run, on the control queue.
  standIn("session.fenceAttempt.v1", run.fenceAttempt),
  standIn("scheduling.chooseProfile.v1", run.chooseProfile),
  real("usage.quotaState.v1", () => createQuotaStateActivity(async () => undefined)),
  standIn("scheduling.admit.v1", run.admit),
  standIn("scheduling.release.v1", run.release),
  standIn("session.recordAssembly.v1", run.recordAssembly),
  standIn("session.bindRunToken.v1", run.bindRunToken),
  standIn("session.recordTransition.v1", run.recordTransition),
  standIn("session.reserveTurn.v1", run.reserveTurn),
  standIn("messaging.scanMailbox.v1", run.scanMailbox),
  standIn("messaging.bindBatch.v1", run.bindBatch),
  standIn("messaging.present.v1", run.present),
  standIn("session.meterTurn.v1", () => async ({ logicalTurn, fence }) => ({ logicalTurn, fence, decision: "allow" })),
  standIn("session.prepareCommit.v1", run.prepareCommit),
  standIn("session.commitTurn.v1", run.commitTurn),
  standIn("session.readTurn.v1", run.readTurn),
  standIn("session.abandonTurn.v1", run.abandonTurn),
  standIn("context.recordSummary.v1", run.recordSummary),
  offThePath("messaging.redirect.v1"),
  offThePath("messaging.resolveWait.v1"),
  offThePath("recovery.ingestJournal.v1"),
  offThePath("usage.observe.v1"),
  standIn("usage.recordQuotaTurn.v1", () => async () => ({ variant: "accepted", revision: 1 })),

  // Called by the run, on the queue of its host.
  standIn("session.provision.v1", run.provision),
  standIn("session.runTurn.v1", run.runTurn),
  standIn("session.readJournal.v1", run.readJournal),
  standIn("session.teardown.v1", run.teardown),
  offThePath("session.pollQuota.v1"),
  standIn("session.workerStatus.v1", () => async (input) => ({ ...input, profiles: [] })),
];
