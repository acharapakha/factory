import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { type ActorRef, type ItemId, validateItemId } from "@acharapakha/factory-contracts";
import {
  openRepositories,
  type ProjectContext,
  recordItemTransition,
  recordSettingsLayer,
} from "@acharapakha/factory-platform-db";
import { liveProject } from "@acharapakha/factory-testkit/postgres";
import { temporalLog } from "@acharapakha/factory-testkit/temporal-log";
import { ApplicationFailure } from "@temporalio/activity";
import { MockActivityEnvironment } from "@temporalio/testing";
import { settingsActivities, takeSnapshot } from "../src/activities/index.ts";
import { defaults, ticket } from "./fixtures.ts";

const at = "2026-01-01T00:00:00.000Z";

/** An item of the shipped work type that works in this stage. */
async function start(context: ProjectContext, producer: ActorRef, itemId: ItemId, stageId: string) {
  const labels = { sensitive: false, untrusted: true, uSources: ["source"], sSources: [] };
  const causation = { variant: "root", correlationId: "root" } as const;
  await recordItemTransition(
    context,
    {
      projectId: context.projectId,
      itemId,
      workflowId: `wi/${itemId}`,
      effectSeq: 1,
      fromState: "received",
      toState: "running",
      causation,
    },
    {
      expectedRevision: 0,
      workType: ticket.definition.typeId,
      enter: { stageId, traversalId: "traversal" },
    },
    {
      eventId: `started-${itemId}`,
      contexts: [{ kind: "item", id: itemId }],
      labels,
      provenance: {
        provenanceId: "source",
        sourceKind: "unknown",
        producer,
        parentRefs: [],
        observedAt: at,
        labels,
      },
      causation,
      servingBuild: "test",
    },
  );
}

describe("snapshot", () => {
  let project: Awaited<ReturnType<typeof liveProject>>;
  let db: ReturnType<typeof openRepositories>;
  let close: (() => ReturnType<typeof db.close>) | undefined;
  beforeEach(async () => {
    project = await liveProject("settings", { instance: true });
    const opened = openRepositories(project.options);
    db = opened;
    close = () => opened.close();
  });
  afterEach(async () => {
    const cleanup = close;
    close = undefined;
    await cleanup?.();
  });

  // A run takes a snapshot before every turn and names the one it holds. Refusing that would stop its second turn.
  it("each turn gets the settings in force and a retry gets the stored snapshot", async () => {
    const { projectId, actor } = project;
    const own = await db.resolveScope(actor, projectId);
    const shared = await db.resolveScope(actor, "_instance");
    if (!(own.ok && shared.ok)) expect.unreachable();
    const context = own.value;
    const instance = shared.value;
    const save = (sessions: number, expectedRevision: number) =>
      recordSettingsLayer(
        context,
        { workflowId: "sessions", effectSeq: expectedRevision },
        {
          layer: "project",
          subjectId: projectId,
          expectedRevision,
          effectiveFrom: at,
          values: { "project.parallelism.max_sessions": sessions },
        },
      );
    await save(2, 0);
    const activities = settingsActivities({
      context,
      instance,
      machineId: `mac-${projectId}`,
      workTypes: [],
      defaults,
    });
    const call = (activityId: string, request: Parameters<(typeof activities)["settings.snapshot.v1"]>[0]) =>
      new MockActivityEnvironment(
        { activityId, workflowExecution: { workflowId: "run/one", runId: projectId } },
        { logger: temporalLog },
      ).run(activities["settings.snapshot.v1"], request);
    const scope = { projectId };
    const first = await call("1", { scope, applyPoint: "next_session" });
    if (first.values["project.parallelism.max_sessions"] !== 2) expect.unreachable();
    await save(3, 1);
    expect(await call("1", { scope, applyPoint: "next_session" })).toStrictEqual(first);
    const turn = { scope, applyPoint: "next_turn", expectedSnapshotRef: first.snapshotRef } as const;
    const second = await call("2", turn);
    if (second.values["project.parallelism.max_sessions"] !== 3) expect.unreachable();
    expect(second.snapshotRef.id).not.toBe(first.snapshotRef.id);
    await expect(call("3", { scope, applyPoint: "next_turn", machineId: "another" })).rejects.toThrow(
      expect.toSatisfy(
        (error) =>
          error instanceof ApplicationFailure && error.nonRetryable === true && error.type === "invalid_request",
      ),
    );
  });

  // A deny that is stored but not read lets a session do what the owner forbade.
  it("a deny stored at any layer below the project counts", async () => {
    const { projectId, actor } = project;
    const own = await db.resolveScope(actor, projectId);
    const shared = await db.resolveScope(actor, "_instance");
    if (!(own.ok && shared.ok)) expect.unreachable();
    const context = own.value;
    const itemId = "item";
    if (!validateItemId(itemId)) expect.unreachable();
    const binding = ticket.stageBindings.find(({ stageId }) => stageId === "implement");
    if (!binding) expect.unreachable();
    await start(context, actor, itemId, binding.stageId);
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
      if (!values["policy.hard_deny"].includes(`skill:${layer}`))
        expect.unreachable(`the deny of the ${layer} layer is missing`);
    // Before the item has entered the stage nothing can start in it, so only a session has to know the stage.
    await take("later", "next_stage", "ahead");
    await expect(take("later", "next_session", "unknown")).rejects.toMatchObject({
      type: "invalid_request",
      nonRetryable: true,
    });
  });

  // Lines that the file of a work type accepts and nobody hands on would leave every stage at the same pace.
  it("the agent of each stage checks in as the file of its work type says", async () => {
    const { projectId, actor } = project;
    const own = await db.resolveScope(actor, projectId);
    const shared = await db.resolveScope(actor, "_instance");
    if (!(own.ok && shared.ok)) expect.unreachable();
    const context = own.value;
    const turns: Readonly<Record<string, number>> = { implement: 4, ship: 9 };
    const stageBindings = ticket.stageBindings.map((binding) => {
      const everyTurns = turns[binding.stageId];
      const lines = { everyMinutes: 20, sameFailureRepeats: 2, spendPercent: 50 };
      return everyTurns ? { ...binding, checkInTriggers: { everyTurns, ...lines } } : binding;
    });
    const workTypes = [{ ...ticket, stageBindings }];
    const host = { context, instance: shared.value, machineId: `mac-${projectId}`, workTypes, defaults };
    const take = async (itemId: ItemId, key: string) => {
      const scope = { projectId, itemId, traversalId: "traversal" };
      return (await takeSnapshot(host, { workflowId: key, effectSeq: 0 }, { scope, applyPoint: "next_turn" })).values;
    };
    for (const [stageId, everyTurns] of Object.entries(turns)) {
      if (!validateItemId(stageId)) expect.unreachable();
      await start(context, actor, stageId, stageId);
      const values = await take(stageId, `file/${stageId}`);
      if (values["check_in.triggers"].every_turns !== everyTurns) expect.unreachable();
      expect(values["session.skills"]).toStrictEqual([...defaults.pack.common.commonSkills].sort());
    }
    const itemId = "implement";
    if (!validateItemId(itemId)) expect.unreachable();
    const stored = { every_turns: 30, every_minutes: 60, same_failure_repeats: 5, spend_fraction: 1 };
    await recordSettingsLayer(
      context,
      { workflowId: "pace", effectSeq: 0 },
      {
        layer: "stage",
        subjectId: itemId,
        expectedRevision: 0,
        effectiveFrom: at,
        values: { "check_in.triggers": stored },
      },
    );
    expect((await take(itemId, "stored"))["check_in.triggers"]).toStrictEqual(stored);
  });

  // A worker without access to the shared layers would try for ever, or run without the machine's limits.
  it("a stored shared layer that can't be read fails for good", async () => {
    const { projectId, actor } = project;
    const own = await db.resolveScope(actor, projectId);
    const shared = await db.resolveScope(actor, "_instance");
    if (!(own.ok && shared.ok)) expect.unreachable();
    const machineId = `mac-${projectId}`;
    const host = { context: own.value, machineId, workTypes: [], defaults };
    const take = (key: string) =>
      takeSnapshot(host, { workflowId: key, effectSeq: 0 }, { scope: { projectId }, applyPoint: "next_session" });
    await take("none");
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
    await expect(take("machine")).rejects.toMatchObject({ type: "invalid_request", nonRetryable: true });
  });
});
