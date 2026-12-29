// Items from their start to a cancel, through PostgreSQL, the relay and a Temporal server.
// Run by packages/platform-db/tests/postgres.sh.

import { expect, onTestFinished, test } from "bun:test";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { githubReadGuide } from "@acharapakha/factory-connectors/github";
import {
  ActivityContractError,
  type ImplementedActivity,
  type ItemId,
  implementActivity,
  registerActivities,
  validateItemId,
} from "@acharapakha/factory-contracts";
import { digest, digestBytes } from "@acharapakha/factory-contracts/digest";
import { activities, activityNames } from "@acharapakha/factory-contracts/temporal";
import { stepActivities } from "@acharapakha/factory-features/human-desk/activities";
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
import "@acharapakha/factory-testkit/temporal-log";
import { TestWorkflowEnvironment } from "@temporalio/testing";
import { ticketSource } from "./whole-path/intake-start.ts";
import { resolveItemManifest } from "./whole-path/item-stand-ins.ts";
import { World } from "./whole-path/world.ts";

const address = process.env.TEMPORAL_ADDRESS ?? "";
const base = "a".repeat(40);

// Why: every part of a start is tested alone. This shows that what intake stores is what the server and the item's
// workflow take, that the workflow's records are what the owner reads, and that a cancel comes back applied. Only a
// real server shows what it says of a terminated workflow, and a lost item would keep every other out for good.
test("a stored start runs on a Temporal server, and a cancel ends it, also when its workflow was terminated", async () => {
  const { context, projectId, actor, openAsClient, asOwner } = await openProject();
  const owner = await openAsClient();
  const server = await TestWorkflowEnvironment.createFromExistingServer({ address });
  let stop: (() => Promise<void>) | undefined;
  onTestFinished(async () => {
    try {
      await stop?.();
    } finally {
      await server.teardown();
    }
  });
  const { connection, nativeConnection } = server;
  await ensureProjectNamespace(connection, projectId);
  const world = new World(projectId);
  let working = Promise.withResolvers<void>();
  let denial: string | undefined;
  let readable = false;
  let broken = false;
  let copies = 0;
  let waiting = Promise.withResolvers<string>();
  const guide = githubReadGuide(
    { hostname: "github.com", account: "reader", repo: { owner: "example", name: "shop" } },
    {
      exec: async () => "test",
      transport: async ({ url }) =>
        url.endsWith("/user")
          ? Response.json({ login: "reader" })
          : readable
            ? Response.json({ full_name: "example/shop", permissions: { pull: true } })
            : new Response(null, { status: 404 }),
    },
  );
  if (!guide) expect.unreachable();
  const steps = stepActivities({
    context,
    service: actor,
    build: "test",
    scanner: { scan: async () => ({ ok: true, value: [] }) },
    reader: { ...guide, repoId: "repo-1", setupDigest: digest(["setup"]), reminders: ["1h"] },
  });
  const desk = registerActivities(steps);
  const intake = intakeActivities({
    context,
    producer: actor,
    files: {
      put: async (project, bytes) => ({
        ok: true,
        value: { projectId: project, digest: digestBytes(bytes), size: bytes.length },
      }),
    },
    updateSource: async () => {
      copies++;
      return denial ? { ok: false, error: denial } : { ok: true, value: { repository: "repo-1", baseRevision: base } };
    },
  });
  const pipeline = pipelineActivities({
    context,
    producer: actor,
    servingBuild: "test",
    closeApprovals: async () => {},
  });
  const bound: ImplementedActivity[] = [
    // Shorten the poll on this real-time server. Every observation still uses a fresh GitHub reader.
    implementActivity("humanDesk.openStep.v1", async (input) => {
      if (broken) throw new ActivityContractError("invalid_request", "humanDesk.openStep.v1", []);
      return { ...(await desk["humanDesk.openStep.v1"](input)), reconcileIntervalMs: 300 };
    }),
    implementActivity("humanDesk.progressStep.v1", async (input) => {
      const result = await desk["humanDesk.progressStep.v1"](input);
      waiting.resolve(input.stepId);
      return result;
    }),
    ...steps,
    implementActivity("intake.dismissAdmission.v1", intake["intake.dismissAdmission.v1"]),
    implementActivity("intake.prepareAdmission.v1", intake["intake.prepareAdmission.v1"]),
    implementActivity("pipeline.recordTransition.v1", pipeline["pipeline.recordTransition.v1"]),
    implementActivity("pipeline.takeTurn.v1", pipeline["pipeline.takeTurn.v1"]),
    implementActivity("pipeline.startWait.v1", pipeline["pipeline.startWait.v1"]),
    implementActivity("pipeline.endWait.v1", pipeline["pipeline.endWait.v1"]),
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
  const sinks = { timing: { run: { fn() {} } } };
  const workers = await createWorkers({
    connection: nativeConnection,
    registrations: [{ role: "control", projectId, workflowBundle, activities: registered, sinks }],
  });
  const running = workers.run();
  stop = async () => {
    workers.shutdown();
    await running;
  };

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
  if (!validateItemId(itemId)) expect.unreachable();
  if (other !== itemId) expect.unreachable();
  expect([await relay(), await relay()]).toStrictEqual(["delivered", undefined]);

  const ended = client.result(buildRoute({ kind: "work_item", projectId, itemId }));
  await Promise.race([
    working.promise,
    ended.then(() => expect.unreachable(`it ended early: ${world.problems.join("; ")}`)),
  ]);
  const work = await readWork(context, itemId);
  expect([work?.item?.status, work?.traversal?.stageId]).toStrictEqual(["running", "implement"]);
  if ((await readItemIntake(context, itemId))?.baseRevision !== base) expect.unreachable();

  const cancel = async (commandId: string, itemId: ItemId) => {
    await acceptCommand(owner, request(commandId, "CancelWork", itemId), (commandKey) => ({
      contract: "urn:factory:pipeline:OwnerCommand:1",
      payload: { variant: "cancel", commandKey, projectId, itemId, reasonRef: "owner_cancelled" },
    }));
    expect(await relay()).toBe("delivered");
    if ((await readReceipt(owner, { commandId }))?.disposition !== "applied") expect.unreachable();
  };
  const endOf = async (itemId: ItemId) => {
    const { item } = (await readWork(context, itemId)) ?? {};
    return [item?.status, item?.endReason];
  };
  await cancel("cancel", itemId);
  await ended;
  expect(await endOf(itemId)).toStrictEqual(["cancelled", "owner_cancelled"]);

  // A new try is another item, so the server takes it though the first workflow has ended.
  const next = async (commandId: string) => {
    const ref = (await start(commandId)).resultingRef;
    if (!(ref?.kind === "item" && validateItemId(ref.id))) expect.unreachable();
    expect(await relay()).toBe("delivered");
    return ref.id;
  };
  working = Promise.withResolvers<void>();
  const lost = await next("three");
  expect(lost).not.toBe(itemId);
  await working.promise;

  const { namespace, workflowId } = buildRoute({ kind: "work_item", projectId, itemId: lost });
  await connection.workflowService.terminateWorkflowExecution({ namespace, workflowExecution: { workflowId } });
  if ((await endOf(lost))[0] !== "running") expect.unreachable();
  await cancel("cancel-lost", lost);
  expect(await endOf(lost)).toStrictEqual(["failed", "workflow_gone"]);
  const instance = "00000000-0000-4000-8000-000000000000";
  const key = digest(["owner", projectId]).slice(7);
  await asOwner("insert into public.projects values ($1,3,2,1) on conflict do nothing", [instance]);
  await asOwner("insert into public.principals values (decode($1,'hex'),1,1)", [key]);
  for (const id of [projectId, instance])
    await asOwner("insert into public.project_grants values (decode($1,'hex'),$2,1,1,1)", [key, id]);
  const step = (id: ItemId) => asOwner("select state,waiter from public.human_steps where item_id=$1", [id]);
  const result = (itemId: ItemId) => client.result(buildRoute({ kind: "work_item", projectId, itemId }));

  // No report. The child checks the private repository again and only the new fetch supplies the base.
  if (copies !== 2) expect.unreachable();
  denial = "permission_denied";
  working = Promise.withResolvers<void>();
  const held = await next("four");
  await waiting.promise;
  if ((await readItemIntake(context, held))?.record.disposition !== "observed") expect.unreachable();
  expect(await endOf(held)).toStrictEqual([undefined, undefined]);
  denial = undefined;
  readable = true;
  await working.promise;
  expect<unknown>(copies).toBe(4);
  expect(await step(held)).toStrictEqual([{ state: "done", waiter: "done" }]);
  if ((await readItemIntake(context, held))?.baseRevision !== base) expect.unreachable();
  expect(await relay()).toBe("delivered"); // The closing signal cannot admit it twice.
  await cancel("end-four", held);
  await result(held);
  if ((await readItemIntake(context, held))?.record.disposition !== "admitted") expect.unreachable();

  denial = "auth_failed";
  const again = await next("again");
  await result(again);
  if ((await readItemIntake(context, again))?.record.rejectionRef !== "access_lost_again") expect.unreachable();
  expect<unknown>(copies).toBe(6);
  await relay(); // Closing signal to the already finished item.

  broken = true;
  const failed = await next("broken");
  await expect(result(failed)).rejects.toThrow();
  if ((await readItemIntake(context, failed))?.record.disposition !== "dismissed") expect.unreachable();
  expect(await step(failed)).toStrictEqual([{ state: "cancelled", waiter: "cancelled" }]);

  broken = false;
  readable = false;
  waiting = Promise.withResolvers<string>();
  const stopped = await next("stopped");
  await waiting.promise;
  await cancel("end-stopped", stopped);
  await result(stopped);
  if ((await readItemIntake(context, stopped))?.record.rejectionRef !== "item_cancelled") expect.unreachable();
  expect(await step(stopped)).toStrictEqual([{ state: "cancelled", waiter: "cancelled" }]);
  waiting = Promise.withResolvers<string>();
  // Even the loss of the parent must leave neither a polling child nor an occupied project.
  const abandoned = await next("abandoned");
  const stepId = await waiting.promise;
  await connection.workflowService.terminateWorkflowExecution({
    namespace,
    workflowExecution: { workflowId: `wi/${abandoned}` },
  });
  const route = buildRoute({ kind: "human_step", projectId, stepId });
  for (let tries = 0; (await client.inspect(route)).state === "open"; tries++) {
    if (!(tries < 200)) expect.unreachable("the admission child survived its parent");
    await setTimeout(50);
  }
  await cancel("end-abandoned", abandoned);
  if ((await readItemIntake(context, abandoned))?.record.disposition !== "dismissed") expect.unreachable();
  expect(await step(abandoned)).toStrictEqual([{ state: "cancelled", waiter: "cancelled" }]);
  denial = undefined;
  working = Promise.withResolvers<void>();
  const restarted = await next("restart");
  expect(restarted).not.toBe(abandoned);
  await working.promise;
  await cancel("end-restart", restarted);
  await result(restarted);
}, 120_000);
