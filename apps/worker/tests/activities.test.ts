import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { type ActivityName, activities } from "@acharapakha/factory-contracts/temporal";
import { parse } from "yaml";

/** What is still missing. An activity that gets registered moves to the other list. */
const MISSING: readonly ActivityName[] = [
  "approval.request.v1",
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
  "messaging.bindBatch.v1",
  "messaging.present.v1",
  "messaging.publishOwner.v1",
  "messaging.redirect.v1",
  "messaging.resolveWait.v1",
  "messaging.scanMailbox.v1",
  "pipeline.assessStage.v1",
  "pipeline.recordTransition.v1",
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
];
const REGISTERED: readonly ActivityName[] = [
  "checkIn.assess.v1",
  "context.recordSummary.v1",
  "lease.release.v1",
  "recovery.ingestJournal.v1",
  "usage.observe.v1",
  "usage.quotaState.v1",
];

/** The activities that the features' charters let their workflows call on the control queue. */
function declared(): string[] {
  const features = new URL("../../../packages/features/", import.meta.url);
  const calls = new Set<ActivityName>();
  for (const name of readdirSync(features)) {
    const file = new URL(`${name}/CHARTER.md`, features);
    if (!existsSync(file)) continue;
    const charter = parse(readFileSync(file, "utf8").split(/^---$/m)[1] ?? "");
    for (const call of charter.workflow?.calls?.activities ?? []) calls.add(call);
  }
  return [...calls].filter((name) => activities[name].execution === "control").sort();
}

// Why: a workflow that calls an activity nobody answers waits for ever and says nothing. So the start is refused, with
// every missing name, and neither a new call nor a lost registration can go unseen.
// The refusal comes after the workflow bundle was built, so it also proves that every feature's workflows bundle.
test("the worker refuses to start and names exactly the called activities that are missing", () => {
  assert.deepEqual([...MISSING, ...REGISTERED].sort(), declared());
  const { status, stdout, stderr } = spawnSync(process.execPath, ["src/main.ts"], {
    cwd: new URL("../", import.meta.url),
    env: { FACTORY_PROJECTS: "11111111-aaaa-4111-8111-111111111111", TEMPORAL_ADDRESS: "127.0.0.1:1" },
    encoding: "utf8",
  });
  assert.equal(status, 1);
  assert.equal(stdout, "");
  const [, names = ""] = /nothing answers on queue "control": (.*)/.exec(stderr) ?? [];
  assert.deepEqual(names.split(", ").sort(), [...MISSING].sort());
});
