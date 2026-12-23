import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { validateItemId } from "@acharapakha/factory-contracts";
import {
  openRepositories,
  recordCapacityPool,
  recordItemManifest,
  recordRuntimeRelease,
  recordStageRuntime,
  revokeRuntimeRelease,
} from "@acharapakha/factory-platform-db";
import { aFence, aLogicalTurn, aRelease } from "@acharapakha/factory-testkit";
import { liveProject } from "@acharapakha/factory-testkit/postgres";
import { schedulingActivities } from "../src/activities/index.ts";

const now = "2026-01-01T00:00:00.000Z";
const type = (expected: string) => (error: unknown) =>
  error instanceof Error && "type" in error && error.type === expected && "nonRetryable" in error && error.nonRetryable;

async function setup(t: TestContext, profiles: readonly string[]) {
  const { projectId, actor, options } = await liveProject("scheduling");
  const db = openRepositories(options);
  t.after(() => db.close());
  const scope = await db.resolveScope(actor, projectId);
  assert.ok(scope.ok);
  const context = scope.value;
  const pool = (profileId: string) =>
    recordCapacityPool(context, {
      poolId: `pool-${profileId}`,
      hostId: "mac",
      profileId,
      provider: "claude",
      providerAccountRef: "account",
      totalSlots: 1,
      updatedAt: now,
    });
  await pool("main");
  const release = aRelease({ profiles });
  await recordRuntimeRelease(context, { workflowId: "setup", effectSeq: 0 }, release);
  const itemId = "item";
  assert.ok(validateItemId(itemId));
  const item = { projectId, itemId, admissionId: "admission", workType: "ticket", riskRef: "risk" };
  const component = release.manifest.sandboxImage;
  await recordItemManifest(context, item, {
    projectId,
    itemId,
    manifestId: "manifest",
    admittedReleaseRef: release.releaseId,
    workflowBuild: { ...component, kind: "workflow_build" },
    pack: { ...component, kind: "work_type_pack" },
    effectiveWorkDefinitionRef: "work",
    contractMajors: {},
    cohort: { variant: "stable" },
    followPolicyRef: "pinned",
    admittedAt: now,
  });
  const stage = { projectId, itemId, traversalId: "stage" };
  await recordStageRuntime(
    context,
    {
      ...stage,
      itemManifestRef: "manifest",
      workflowId: "wi/item",
      effectSeq: 1,
      trigger: { variant: "stage_entered" },
    },
    { stageRuntimeRef: "stage", settingsSnapshotRef: "settings", pinnedAt: now },
  );
  const run = (runId: string, generation = 1) => {
    const fence = aFence({ runId, attemptId: `${runId}-${generation}`, generation });
    return { projectId, runId: fence.runId, assignmentId: aLogicalTurn().assignmentId, fence };
  };
  const choice = {
    ...stage,
    assignmentId: run("one").assignmentId,
    fence: run("one").fence,
    runtimeManifestRef: release.manifest.manifestId,
    selectionRevision: 0,
  };
  return { context, pool, run, choice, call: schedulingActivities({ context, hostId: "mac" }) };
}

// One host slot is shared by every run, so a second run must neither start early nor lose its place for good.
test("a second run waits for the slot and gets it after the release", async (t) => {
  const { call, run } = await setup(t, ["main"]);
  const { fence, ...one } = run("one", 2);
  const first = { ...one, fence, requestId: "first", profileId: "main" };
  const second = { ...run("two"), requestId: "second", profileId: "main" };
  const granted = await call["scheduling.admit.v1"](first);
  assert.ok(granted.variant === "granted");
  assert.equal(granted.hostId, "mac");
  assert.deepEqual(await call["scheduling.admit.v1"](first), granted);
  const noSlot = { variant: "unavailable", reason: "no_slot" };
  assert.deepEqual(await call["scheduling.admit.v1"](second), noSlot);

  const { projectId, runId } = first;
  const { reservationIds, generation } = granted;
  const slot = { projectId, runId, fence, requestId: "first", reservationIds, generation };
  const stale = { ...slot, fence: { ...fence, generation: 1 }, generation: 1 };
  assert.deepEqual(await call["scheduling.release.v1"](stale), { variant: "stale_generation", currentGeneration: 2 });
  assert.deepEqual(await call["scheduling.admit.v1"](second), noSlot);
  assert.deepEqual(await call["scheduling.release.v1"](slot), { variant: "released" });
  assert.equal((await call["scheduling.admit.v1"](second)).variant, "granted");
  // A lasting refusal must stop the workflow's retries.
  await assert.rejects(call["scheduling.admit.v1"]({ ...second, profileId: "other" }), type("IDEMPOTENCY_CONFLICT"));
});

// A run can use only the profile its item chose, so any other or unclear choice has to fail for good.
test("the profile is the only one with a slot, and an unclear or revoked choice fails", async (t) => {
  const { call, choice, pool, context } = await setup(t, ["main", "spare", "bare"]);
  const choose = call["scheduling.chooseProfile.v1"];
  assert.deepEqual(await choose(choice), {
    variant: "selected",
    profileId: "main",
    provider: "claude",
    providerAccountRef: "account",
    skipped: [],
  });
  await assert.rejects(choose({ ...choice, selectionRevision: 1 }), type("stale_revision"));
  await assert.rejects(choose({ ...choice, runtimeManifestRef: "other" }), type("stale_revision"));
  await pool("spare");
  await assert.rejects(choose(choice), type("invalid_request"));
  const named = await choose({ ...choice, provider: "claude", profileId: "spare" });
  assert.equal(named.variant === "selected" && named.profileId, "spare");
  for (const wrong of [{ profileId: "unknown" }, { profileId: "main", provider: "codex" }, { profileId: "bare" }])
    await assert.rejects(choose({ ...choice, ...wrong }), type("invalid_request"));
  await revokeRuntimeRelease(
    context,
    { workflowId: "revoke", effectSeq: 0 },
    { releaseId: "first", reason: "unsafe", revokedAt: now },
  );
  await assert.rejects(choose(choice), type("runtime_revoked"));
});
