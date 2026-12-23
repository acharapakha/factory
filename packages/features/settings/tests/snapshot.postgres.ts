import assert from "node:assert/strict";
import { test } from "node:test";
import { openRepositories, recordSettingsLayer } from "@acharapakha/factory-platform-db";
import { liveProject } from "@acharapakha/factory-testkit/postgres";
import { ApplicationFailure } from "@temporalio/activity";
import { MockActivityEnvironment } from "@temporalio/testing";
import { settingsActivities } from "../src/activities/index.ts";
import { defaults } from "./fixtures.ts";

// A run takes a snapshot before every turn and names the one it holds. Refusing that would stop its second turn.
test("each turn gets the settings in force and a retry gets the stored snapshot", async (t) => {
  const { projectId, actor, options } = await liveProject("settings", { instance: true });
  const db = openRepositories(options);
  t.after(() => db.close());
  const own = await db.resolveScope(actor, projectId);
  const shared = await db.resolveScope(actor, "_instance");
  assert.ok(own.ok && shared.ok);
  const context = own.value;
  const instance = shared.value;
  const userId = `user-${projectId}`;
  const profile = (model: string) => ({ provider: "claude", model, effort: "high", modelClass: "coding" }) as const;
  const save = (model: string, expectedRevision: number) =>
    recordSettingsLayer(
      instance,
      { workflowId: `profile/${projectId}`, effectSeq: expectedRevision },
      {
        layer: "user",
        subjectId: userId,
        expectedRevision,
        effectiveFrom: "2026-01-01T00:00:00.000Z",
        values: { "user.model_profiles.{id}": { main: profile(model) } },
      },
    );
  await save("first", 0);
  const activities = settingsActivities({ context, instance, machineId: `mac-${projectId}`, userId, defaults });
  const call = (activityId: string, request: Parameters<(typeof activities)["settings.snapshot.v1"]>[0]) =>
    new MockActivityEnvironment({
      activityId,
      workflowExecution: { workflowId: "run/one", runId: projectId },
    }).run(activities["settings.snapshot.v1"], request);
  const scope = { projectId };
  const first = await call("1", { scope, applyPoint: "next_session" });
  assert.equal(first.values["user.model_profiles.{id}"].main?.model, "first");
  await save("second", 1);
  assert.deepEqual(await call("1", { scope, applyPoint: "next_session" }), first);
  const turn = { scope, applyPoint: "next_turn", expectedSnapshotRef: first.snapshotRef } as const;
  const second = await call("2", turn);
  assert.equal(second.values["user.model_profiles.{id}"].main?.model, "second");
  assert.notEqual(second.snapshotRef.id, first.snapshotRef.id);
  await assert.rejects(
    call("3", { scope, applyPoint: "next_turn", machineId: "another" }),
    (error) => error instanceof ApplicationFailure && error.nonRetryable === true && error.type === "invalid_request",
  );
});
