import type { ImplementedActivity } from "@acharapakha/factory-contracts";
import type { ActivityName } from "@acharapakha/factory-contracts/temporal";
import { observeActivity, quotaStateActivity } from "@acharapakha/factory-features/accounting/activities";
import { assessCheckInActivity } from "@acharapakha/factory-features/check-in/activities";
import { recordSummaryActivity } from "@acharapakha/factory-features/context/activities";
import { ingestJournalActivity } from "@acharapakha/factory-features/recovery/activities";
import { releaseLeasesActivity } from "@acharapakha/factory-features/resources/activities";

/** The control activities this worker runs. A feature that implements some adds them here. */
export const controlActivities: readonly ImplementedActivity[] = [
  assessCheckInActivity,
  ingestJournalActivity,
  observeActivity,
  quotaStateActivity,
  recordSummaryActivity,
  releaseLeasesActivity,
];

/**
 * Every activity the bundled workflows call on the control queue. The worker refuses to start while one of them is not
 * in the list above. The charters of the workflows' features declare the calls, and a test compares the two.
 */
export const calledActivities: readonly ActivityName[] = [
  "approval.request.v1",
  "checkIn.assess.v1",
  "context.recordSummary.v1",
  "effect.dispatch.v1",
  "effect.probe.v1",
  "effect.propose.v1",
  "effect.reconcile.v1",
  "gate.assess.v1",
  "gate.planShip.v1",
  "gate.recordAccepted.v1",
  "humanDesk.notifyStep.v1",
  "humanDesk.observeStep.v1",
  "humanDesk.openStep.v1",
  "humanDesk.recordReport.v1",
  "humanDesk.recordStep.v1",
  "humanDesk.requestStep.v1",
  "humanDesk.withdrawWaiter.v1",
  "intake.prepareAdmission.v1",
  "lease.release.v1",
  "messaging.bindBatch.v1",
  "messaging.present.v1",
  "messaging.publishOwner.v1",
  "messaging.redirect.v1",
  "messaging.resolveWait.v1",
  "messaging.scanMailbox.v1",
  "pipeline.assessStage.v1",
  "pipeline.recordTransition.v1",
  "recovery.ingestJournal.v1",
  "releases.checkMigration.v1",
  "releases.resolveItemManifest.v1",
  "releases.resolveRuntime.v1",
  "scheduling.admit.v1",
  "scheduling.chooseProfile.v1",
  "scheduling.release.v1",
  "session.abandonTurn.v1",
  "session.bindRunToken.v1",
  "session.commitTurn.v1",
  "session.fenceAttempt.v1",
  "session.prepareCommit.v1",
  "session.readTurn.v1",
  "session.recordAssembly.v1",
  "session.recordTransition.v1",
  "session.reserveTurn.v1",
  "settings.snapshot.v1",
  "usage.observe.v1",
  "usage.quotaState.v1",
];
