// Items from their start to a cancel, through PostgreSQL, the relay and a Temporal server.
// Run by packages/platform-db/tests/postgres.sh.

import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  type ImplementedActivity,
  type ItemId,
  implementActivity,
  validateItemId,
} from "@acharapakha/factory-contracts";
import { digestBytes } from "@acharapakha/factory-contracts/digest";
import { activities, activityNames } from "@acharapakha/factory-contracts/temporal";
import { intakeActivities } from "@acharapakha/factory-features/intake/activities";
import { pipelineActivities } from "@acharapakha/factory-features/pipeline/activities";
import {
  buildRoute,
  bundleWorkflows,
  clientFor,
  createWorkers,
  ensureProjectNamespace,
  outboxSink,
} from "@acharapakha/factory-platform/temporal";
import {
  acceptCommand,
  type CommandRequest,
  readItemIntake,
  readReceipt,
  readWork,
  relayOnce,
  submitIntake,
} from "@acharapakha/factory-platform-db";
import { openProject } from "@acharapakha/factory-platform-db/live-run";
import { TestWorkflowEnvironment } from "@temporalio/testing";
import { ticketSource } from "./whole-path/intake-start.ts";
import { resolveItemManifest } from "./whole-path/item-stand-ins.ts";
import { World } from "./whole-path/world.ts";

const address = process.env.TEMPORAL_ADDRESS ?? "";
const base = "a".repeat(40);

// Why: every part of a start is tested alone. This shows that what intake stores is what the server and the item's
// workflow take, that the workflow's records are what the owner reads, and that a cancel comes back applied. Only a
// real server shows what it says of a terminated workflow, and a lost item would keep every other out for good.
test("a stored start runs on a Temporal server, and a cancel ends it, also when its workflow was terminated", {
  timeout: 120_000,
}, async (t) => {
  const { context, projectId, actor, openAsClient } = await openProject(t);
  const owner = await openAsClient();
  const server = await TestWorkflowEnvironment.createFromExistingServer({ address });
  t.after(() => server.teardown());
  const { connection, nativeConnection } = server;
  await ensureProjectNamespace(connection, projectId);
  const world = new World(projectId);
  let working = Promise.withResolvers<void>();
  const intake = intakeActivities({
    context,
    producer: actor,
    files: {
      put: async (project, bytes) => ({
        ok: true,
        value: { projectId: project, digest: digestBytes(bytes), size: bytes.length },
      }),
    },
    updateSource: async () => ({ ok: true, value: { repository: "repo-1", baseRevision: base } }),
  });
  const pipeline = pipelineActivities({
    context,
    producer: actor,
    servingBuild: "test",
    closeApprovals: async () => {},
  });
  const bound: ImplementedActivity[] = [
    implementActivity("intake.prepareAdmission.v1", intake["intake.prepareAdmission.v1"]),
    implementActivity("pipeline.recordTransition.v1", pipeline["pipeline.recordTransition.v1"]),
    implementActivity("pipeline.takeTurn.v1", pipeline["pipeline.takeTurn.v1"]),
    implementActivity("releases.resolveItemManifest.v1", async (input) => {
      world.intakes.set(input.admissionId, "admitted");
      return resolveItemManifest(world)(input);
    }),
    // The stage stays here, as in an outage, until the owner ends the item.
    implementActivity("settings.snapshot.v1", async () => {
      working.resolve();
      throw new Error("down");
    }),
  ];
  const registered = activityNames
    .filter((name) => activities[name].execution === "control")
    .map(
      (name) => bound.find((entry) => entry.name === name) ?? implementActivity(name, async () => world.refuse(name)),
    );
  const workflowBundle = await bundleWorkflows(fileURLToPath(new URL("../src/bindings/workflows.ts", import.meta.url)));
  const workers = await createWorkers({
    connection: nativeConnection,
    registrations: [{ role: "control", projectId, workflowBundle, activities: registered }],
  });
  const running = workers.run();
  t.after(async () => {
    workers.shutdown();
    await running;
  });

  const client = clientFor(connection, projectId);
  const relay = async () => {
    const target = { ...outboxSink(client), publishWake: async () => {} };
    return (await relayOnce(context, target, undefined, "dispatch"))?.state;
  };
  const request = (commandId: string, operationName: string, target: string): CommandRequest => ({
    commandId,
    operationName,
    target,
    preconditions: {},
    payload: {},
    originalSchemaId: `urn:factory:test:${operationName}:1`,
    causation: { variant: "root", correlationId: commandId },
    servingBuild: "test",
  });
  const { ticket, workType, build } = await ticketSource(projectId);
  const { connectorInstanceId, id: sourceObjectId, identifier, objective } = ticket;
  const start = (commandId: string) =>
    submitIntake(
      owner,
      request(commandId, "SubmitIntake", identifier),
      { connectorInstanceId, sourceObjectId, ticket: { identifier, objective }, workType },
      build,
      () => ({ code: "invalid_request", recovery: { variant: "none" } }),
    );

  const both = await Promise.all([start("one"), start("two")]);
  const [itemId, other] = both.map(({ resultingRef }) => resultingRef?.id);
  assert.ok(validateItemId(itemId));
  assert.equal(other, itemId);
  assert.deepEqual([await relay(), await relay()], ["delivered", undefined]);

  const ended = client.result(buildRoute({ kind: "work_item", projectId, itemId }));
  await Promise.race([working.promise, ended.then(() => assert.fail(`it ended early: ${world.problems.join("; ")}`))]);
  const work = await readWork(context, itemId);
  assert.deepEqual([work?.item?.status, work?.traversal?.stageId], ["running", "implement"]);
  assert.equal((await readItemIntake(context, itemId))?.baseRevision, base);

  const cancel = async (commandId: string, itemId: ItemId) => {
    await acceptCommand(owner, request(commandId, "CancelWork", itemId), (commandKey) => ({
      contract: "urn:factory:pipeline:OwnerCommand:1",
      payload: { variant: "cancel", commandKey, projectId, itemId, reasonRef: "owner_cancelled" },
    }));
    assert.equal(await relay(), "delivered");
    assert.equal((await readReceipt(owner, { commandId }))?.disposition, "applied");
  };
  const endOf = async (itemId: ItemId) => {
    const { item } = (await readWork(context, itemId)) ?? {};
    return [item?.status, item?.endReason];
  };
  await cancel("cancel", itemId);
  await ended;
  assert.deepEqual(await endOf(itemId), ["cancelled", "owner_cancelled"]);

  // A new try is another item, so the server takes it though the first workflow has ended.
  const next = async (commandId: string) => {
    const ref = (await start(commandId)).resultingRef;
    assert.ok(ref?.kind === "item" && validateItemId(ref.id));
    assert.equal(await relay(), "delivered");
    return ref.id;
  };
  working = Promise.withResolvers<void>();
  const lost = await next("three");
  assert.notEqual(lost, itemId);
  await working.promise;

  const { namespace, workflowId } = buildRoute({ kind: "work_item", projectId, itemId: lost });
  await connection.workflowService.terminateWorkflowExecution({ namespace, workflowExecution: { workflowId } });
  assert.equal((await endOf(lost))[0], "running");
  await cancel("cancel-lost", lost);
  assert.deepEqual(await endOf(lost), ["failed", "workflow_gone"]);
  assert.notEqual(await next("four"), lost);
});
