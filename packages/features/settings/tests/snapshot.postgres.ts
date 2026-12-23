import assert from "node:assert/strict";
import { test } from "node:test";
import { validateItemId } from "@acharapakha/factory-contracts";
import { openRepositories, recordItemTransition, recordSettingsLayer } from "@acharapakha/factory-platform-db";
import { liveProject } from "@acharapakha/factory-testkit/postgres";
import { ApplicationFailure } from "@temporalio/activity";
import { MockActivityEnvironment } from "@temporalio/testing";
import { settingsActivities, takeSnapshot } from "../src/activities/index.ts";
import { defaults, ticket } from "./fixtures.ts";

const at = "2026-01-01T00:00:00.000Z";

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
  const activities = settingsActivities({
    context,
    instance,
    machineId: `mac-${projectId}`,
    userId,
    workTypes: [],
    defaults,
  });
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

// A deny that is stored but not read lets a session do what the owner forbade.
test("a deny stored at any layer below the project counts", async (t) => {
  const { projectId, actor, options } = await liveProject("denies", { instance: true });
  const db = openRepositories(options);
  t.after(() => db.close());
  const own = await db.resolveScope(actor, projectId);
  const shared = await db.resolveScope(actor, "_instance");
  assert.ok(own.ok && shared.ok);
  const context = own.value;
  const itemId = "item";
  assert.ok(validateItemId(itemId));
  const binding = ticket.stageBindings.find(({ stageId }) => stageId === "implement");
  assert.ok(binding);
  const labels = { sensitive: false, untrusted: true, uSources: ["source"], sSources: [] };
  const causation = { variant: "root", correlationId: "root" } as const;
  await recordItemTransition(
    context,
    { projectId, itemId, workflowId: "wi/item", effectSeq: 1, fromState: "received", toState: "running", causation },
    {
      expectedRevision: 0,
      workType: ticket.definition.typeId,
      enter: { stageId: binding.stageId, traversalId: "traversal" },
    },
    {
      eventId: "started",
      contexts: [{ kind: "item", id: itemId }],
      labels,
      provenance: {
        provenanceId: "source",
        sourceKind: "unknown",
        producer: actor,
        parentRefs: [],
        observedAt: at,
        labels,
      },
      causation,
      servingBuild: "test",
    },
  );
  const subjects = {
    work_type: ticket.definition.typeId,
    role: binding.primaryRole,
    stage: binding.stageId,
    session: "session",
  } as const;
  for (const layer of ["work_type", "role", "stage", "session"] as const)
    await recordSettingsLayer(
      context,
      { workflowId: `deny/${layer}`, effectSeq: 0 },
      {
        layer,
        subjectId: subjects[layer],
        expectedRevision: 0,
        effectiveFrom: at,
        values: { "policy.hard_deny": [`skill:${layer}`] },
      },
    );
  const host = { context, instance: shared.value, machineId: `mac-${projectId}`, workTypes: [ticket], defaults };
  const take = (traversalId: string, applyPoint: "next_session" | "next_stage", key: string) =>
    takeSnapshot(
      host,
      { workflowId: key, effectSeq: 0 },
      { scope: { projectId, itemId, traversalId, sessionId: "session" }, applyPoint },
    );
  const { values } = await take("traversal", "next_session", "known");
  for (const layer of Object.keys(subjects))
    assert.ok(values["policy.hard_deny"].includes(`skill:${layer}`), `the deny of the ${layer} layer is missing`);
  // Before the item has entered the stage nothing can start in it, so only a session has to know the stage.
  await take("later", "next_stage", "ahead");
  await assert.rejects(take("later", "next_session", "unknown"), { type: "invalid_request", nonRetryable: true });
});

// A worker without access to the shared layers would try for ever, or run without the machine's limits.
test("a stored shared layer that can't be read fails for good", async (t) => {
  const { projectId, actor, options } = await liveProject("shared", { instance: true });
  const db = openRepositories(options);
  t.after(() => db.close());
  const own = await db.resolveScope(actor, projectId);
  const shared = await db.resolveScope(actor, "_instance");
  assert.ok(own.ok && shared.ok);
  const machineId = `mac-${projectId}`;
  const host = { context: own.value, machineId, workTypes: [], defaults };
  const take = (more: { userId?: string }, key: string) =>
    takeSnapshot(
      { ...host, ...more },
      { workflowId: key, effectSeq: 0 },
      { scope: { projectId }, applyPoint: "next_session" },
    );
  await take({}, "none");
  await recordSettingsLayer(
    shared.value,
    { workflowId: `machine/${projectId}`, effectSeq: 0 },
    {
      layer: "machine",
      subjectId: machineId,
      expectedRevision: 0,
      effectiveFrom: at,
      values: { "machine.parallelism.max_sessions": 3 },
    },
  );
  const refused = { type: "invalid_request", nonRetryable: true };
  await assert.rejects(take({}, "machine"), refused);
  await assert.rejects(take({ userId: "owner" }, "user"), refused);
});
