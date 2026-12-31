import { afterEach, describe, expect, it } from "bun:test";
import { fileURLToPath } from "node:url";
import { githubReadGuide } from "@acharapakha/factory-connectors/github";
import {
  ActivityContractError,
  type ImplementedActivity,
  type ItemId,
  implementActivity,
  registerActivities,
  validateItemId,
  validateProjectId,
} from "@acharapakha/factory-contracts";
import { digest, digestBytes } from "@acharapakha/factory-contracts/digest";
import { activities, activityNames } from "@acharapakha/factory-contracts/temporal";
import { stepActivities } from "@acharapakha/factory-features/human-desk/activities";
import { intakeActivities } from "@acharapakha/factory-features/intake/activities";
import { decideItemEnd, pipelineActivities } from "@acharapakha/factory-features/pipeline/activities";
import { buildRoute, createWorkers, outboxSink, projectNamespace } from "@acharapakha/factory-platform/temporal";
import {
  acceptCommand,
  type CommandRequest,
  readItemIntake,
  readReceipt,
  readWork,
  relayOnce,
  submitIntake,
} from "@acharapakha/factory-platform-db";
import { ItemStartStore } from "@acharapakha/factory-platform-db/started-service-store";
import { MemoryTemporal, workflowBundle } from "@acharapakha/factory-testkit/memory-temporal";
import { memoryClient } from "./item-start-client.ts";
import { ticketSource } from "./whole-path/intake-start.ts";
import { resolveItemManifest } from "./whole-path/item-stand-ins.ts";
import { checked } from "./whole-path/lab.ts";
import { World } from "./whole-path/world.ts";

const base = "a".repeat(40);

describe("item start", () => {
  const cleanups: (() => unknown)[] = [];
  afterEach(async () => {
    const errors: unknown[] = [];
    for (const cleanup of cleanups.splice(0).reverse()) {
      try {
        await cleanup();
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length) throw new AggregateError(errors, "Fixture cleanup failed");
  });

  // Exercise stored starts, admission, and cancellation through the real relay and workflow code.
  it("a stored start runs through Temporal workflows, and a cancel ends it, also when its workflow was terminated", async () => {
    const projectId = checked("11111111-aaaa-4111-8111-000000000001", validateProjectId);
    const store = new ItemStartStore(projectId);
    const { context, owner, actor } = await store.open();
    const bundle = await workflowBundle(fileURLToPath(new URL("../src/bindings/workflows.ts", import.meta.url)));
    const env = new MemoryTemporal(bundle, activityNames, { namespace: projectNamespace(projectId) });
    cleanups.push(() => env.teardown());
    const world = new World(projectId);
    let working = Promise.withResolvers<void>();
    let denial: string | undefined;
    let readable = false;
    let broken = false;
    let restoreOnRestart = false;
    const accessRounds: string[] = [];
    let countAccessRounds = false;
    let copies = 0;
    let waiting = Promise.withResolvers<string>();
    let credentialReads = 0;
    const guide = githubReadGuide(
      { hostname: "github.com", account: "reader", repo: { owner: "example", name: "shop" } },
      {
        exec: async ({ args }) => {
          expect(args).toEqual(["auth", "token", "--hostname", "github.com", "--user", "reader"]);
          credentialReads++;
          return "test";
        },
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
      currentTicket: async () => null,
      updateSource: async () => {
        copies++;
        return denial
          ? { ok: false, error: denial }
          : { ok: true, value: { repository: "repo-1", baseRevision: base } };
      },
    });
    const pipeline = pipelineActivities({
      context,
      producer: actor,
      servingBuild: "test",
      closeApprovals: async () => {},
      refresh: async () => ({ repository: "repo-1", baseRevision: base }),
    });
    const bound: ImplementedActivity[] = [
      // Every observation uses a fresh GitHub reader.
      implementActivity("humanDesk.openStep.v1", async (input) => {
        if (countAccessRounds) {
          accessRounds.push(input.stepId);
          if (accessRounds.length === 2) denial = undefined;
        }
        if (broken) throw new ActivityContractError("invalid_request", "humanDesk.openStep.v1", []);
        return desk["humanDesk.openStep.v1"](input);
      }),
      implementActivity("humanDesk.progressStep.v1", async (input) => {
        const result = await desk["humanDesk.progressStep.v1"](input);
        waiting.resolve(input.stepId);
        return result;
      }),
      ...steps,
      implementActivity("intake.dismissAdmission.v1", intake["intake.dismissAdmission.v1"]),
      implementActivity("pipeline.readRound.v1", async (input) => {
        if (restoreOnRestart) denial = undefined;
        return pipeline["pipeline.readRound.v1"](input);
      }),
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
    const workers = await createWorkers({
      workerFactory: async ({ taskQueue, activities, sinks, interceptors }) => {
        const worker = env.worker({
          taskQueue,
          activities: activities as Record<string, (input: unknown) => Promise<unknown>>,
          ...(sinks && { sinks }),
          interceptors: interceptors?.activity ?? [],
        });
        const stopped = Promise.withResolvers<void>();
        return {
          run: () => stopped.promise,
          shutdown() {
            worker.shutdown();
            stopped.resolve();
          },
        };
      },
      registrations: [
        {
          role: "control",
          projectId,
          workflowBundle: bundle,
          activities: registered,
          sinks: { timing: { run: { fn() {} } } },
        },
      ],
    });
    const running = workers.run();
    cleanups.push(async () => {
      workers.shutdown();
      await running;
    });
    const client = memoryClient(env, projectId);
    const relay = async () => {
      const target = { ...outboxSink(client), decideItemEnd, publishWake: async () => {} };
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
    const start = (commandId: string, nothingReadable = false) =>
      submitIntake(
        owner,
        request(commandId, "SubmitIntake", identifier),
        {
          connectorInstanceId,
          sourceObjectId,
          ticket: { identifier, objective: { ...objective, ...(nothingReadable && { nothingReadable }) } },
          workType,
        },
        build,
        () => ({ code: "invalid_request", recovery: { variant: "none" } }),
      );

    const both = await Promise.all([start("one"), start("two")]);
    const [itemId, other] = both.map(({ resultingRef }) => resultingRef?.id);
    if (!validateItemId(itemId)) expect.unreachable();
    if (other !== itemId) expect.unreachable();
    expect([await relay(), await relay()]).toStrictEqual(["delivered", undefined]);

    await env.idle();
    expect((await client.inspect(buildRoute({ kind: "work_item", projectId, itemId }))).state).toBe("open");
    await working.promise;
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
    await client.result(buildRoute({ kind: "work_item", projectId, itemId }));
    expect(await endOf(itemId)).toStrictEqual(["cancelled", "owner_cancelled"]);

    // A new try is another item, so Temporal takes it though the first workflow has ended.
    const next = async (commandId: string, nothingReadable = false) => {
      const ref = (await start(commandId, nothingReadable)).resultingRef;
      if (!(ref?.kind === "item" && validateItemId(ref.id))) expect.unreachable();
      expect(await relay()).toBe("delivered");
      return ref.id;
    };
    working = Promise.withResolvers<void>();
    const lost = await next("three");
    expect(lost).not.toBe(itemId);
    await working.promise;

    const handle = (itemId: ItemId) => env.getHandle(buildRoute({ kind: "work_item", projectId, itemId }).workflowId);
    await handle(lost).terminate();
    if ((await endOf(lost))[0] !== "running") expect.unreachable();
    await cancel("cancel-lost", lost);
    expect(await endOf(lost)).toStrictEqual(["cancelled", "workflow_gone"]);
    const step = (id: ItemId) => store.step(id);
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
    await env.skipUntil(working.promise);
    expect<unknown>(copies).toBe(4);
    expect(credentialReads).toBeGreaterThan(0);
    expect(await step(held)).toStrictEqual([{ state: "done", waiter: "done" }]);
    if ((await readItemIntake(context, held))?.baseRevision !== base) expect.unreachable();
    expect(await relay()).toBe("delivered"); // The closing signal cannot admit it twice.
    await cancel("end-four", held);
    await result(held);
    if ((await readItemIntake(context, held))?.record.disposition !== "admitted") expect.unreachable();

    denial = "auth_failed";
    countAccessRounds = true;
    working = Promise.withResolvers<void>();
    const again = await next("again");
    await env.sleep("2m");
    expect(accessRounds).toHaveLength(2);
    expect(new Set(accessRounds).size).toBe(2);
    countAccessRounds = false;
    await env.skipUntil(working.promise);
    expect((await readItemIntake(context, again))?.record.disposition).toBe("admitted");
    expect<unknown>(copies).toBe(8);
    expect(await step(again)).toStrictEqual([
      { state: "done", waiter: "done" },
      { state: "done", waiter: "done" },
    ]);
    expect(await relay()).toBe("delivered");
    expect(await relay()).toBe("delivered");
    await cancel("end-again", again);
    await result(again);

    restoreOnRestart = true;
    broken = true;
    denial = "auth_failed";
    working = Promise.withResolvers<void>();
    const failed = await next("broken");
    await env.skipUntil(working.promise);
    expect((await readItemIntake(context, failed))?.record.disposition).toBe("admitted");
    await cancel("end-broken", failed);
    await result(failed);
    expect(await step(failed)).toStrictEqual([{ state: "cancelled", waiter: "cancelled" }]);

    restoreOnRestart = false;
    denial = "auth_failed";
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
    await handle(abandoned).terminate();
    const route = buildRoute({ kind: "human_step", projectId, stepId });
    await env.idle();
    expect((await client.inspect(route)).state).toBe("closed");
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

    // A retro without readable work ends by itself, before a fetch and without an item that somebody has to cancel.
    const fetched = copies;
    const unreadable = await next("unreadable", true);
    await result(unreadable);
    expect((await readItemIntake(context, unreadable))?.record).toMatchObject({
      disposition: "dismissed",
      rejectionRef: "retro_nothing_readable",
    });
    expect(await endOf(unreadable)).toStrictEqual([undefined, undefined]);
    expect(copies).toBe(fetched);
  });
});
