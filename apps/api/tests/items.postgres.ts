// Items over HTTP on PostgreSQL. Run by packages/platform-db/tests/postgres.sh.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { type TestContext, test } from "node:test";
import {
  type TransitionRecordRequest,
  validateCommandId,
  validateItemId,
  validateRunId,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { ApiError, createClient } from "@acharapakha/factory-contracts/sdk";
import { recordItemTransition, relayOnce } from "@acharapakha/factory-platform-db";
import { clean, now, openProject } from "@acharapakha/factory-testkit/live-run";
import { principal } from "./fixtures/client-sessions.ts";

async function setup(t: TestContext) {
  const project = await openProject(t);
  const { projectId, asOwner } = project;
  for (const [who, right] of [
    ["owner", 1],
    ["member", 2],
  ] as const) {
    const { instanceId, kind, actorId } = principal(`${who}-${projectId}`).actor;
    const key = digest({ instanceId, kind, actorId }).slice(7);
    await asOwner("insert into public.principals values (decode($1,'hex'),1,1)", [key]);
    await asOwner("insert into public.project_grants values (decode($1,'hex'),$2,$3,1,1)", [key, projectId, right]);
  }

  // The operations are the app's own, so they run as in the service: in their own process.
  const code = `
    import { openRepositories } from "@acharapakha/factory-platform-db";
    import { commandBindings } from "./src/bindings/commands.ts";
    import { startHttp } from "./src/bindings/http.ts";
    import { intakeBindings } from "./src/bindings/intake.ts";
    import { workBindings } from "./src/bindings/work.ts";
    import { clientAuth, itemSource } from "./tests/fixtures/items-service.ts";
    const { FACTORY_APP_PASSWORD, POSTGRES_PORT, PROJECT } = process.env;
    const db = openRepositories({
      host: "127.0.0.1", port: Number(POSTGRES_PORT), database: "factory", max: 4,
      password: { revealText: () => FACTORY_APP_PASSWORD }, ready: { open: true },
    });
    const source = itemSource(PROJECT);
    const server = await startHttp({ host: "127.0.0.1", port: 0, clientAuth: clientAuth(PROJECT) }, [
      ...intakeBindings({ db, servingBuild: "test", source: async () => source }),
      ...workBindings(db, "test"),
      ...commandBindings(db),
    ]);
    console.log(server.address().port);
  `;
  const child = spawn(process.execPath, ["--input-type=module", "--eval", code], {
    cwd: new URL("../", import.meta.url),
    env: { ...process.env, PROJECT: projectId },
    stdio: ["ignore", "pipe", "inherit"],
  });
  const closed = once(child, "close");
  t.after(async () => {
    child.kill("SIGKILL");
    await closed;
  });
  const [port]: unknown[] = await Promise.race([once(createInterface({ input: child.stdout }), "line"), closed]);
  const client = (who: string) =>
    createClient({
      baseUrl: `http://127.0.0.1:${port}`,
      token: `token-${who}`,
      projectId,
      onDeprecation: () => {},
    });
  const start = (id: string, ticketRef = "EX-1", as = "owner") => {
    assert.ok(validateCommandId(id));
    return client(as).submitIntake({
      commandId: id,
      schemaId: "urn:factory:intake:SubmitIntake:1",
      payload: { ticketRef },
    });
  };
  return { ...project, owner: client("owner"), member: client("member"), stranger: client("stranger"), start };
}
const problem = (code: string) => (error: unknown) => error instanceof ApiError && error.problem.code === code;

// Why: this is all the owner sees of a start. Two items for one ticket, or another tenant's item, must not come of it.
test("a ticket starts once, and only its project sees it", async (t) => {
  const { start, owner, stranger } = await setup(t);
  // The tracker gave no answer. That must not settle the command, so its repeat gets one.
  await assert.rejects(start("slow", "EX-4"), problem("POLICY_STORE_UNAVAILABLE"));
  const [one, two] = await Promise.all([start("one"), start("two")]);
  const id = one.resultingRef?.id ?? "";
  assert.match(id, /^item-/);
  assert.equal(two.resultingRef?.id, id);
  assert.deepEqual([one, two].map(({ resultingRef }) => resultingRef?.kind).sort(), ["item", "running_item"]);

  // The tracker would fail a third read of the ticket.
  assert.deepEqual(await start("one"), one);
  await assert.rejects(start("one", "EX-2"), problem("IDEMPOTENCY_CONFLICT"));
  assert.deepEqual(await owner.getCommand("one"), one);

  assert.deepEqual((await start("three", "EX-3")).decline?.recovery, { variant: "ref", recoveryRef: "closed_ticket" });
  assert.deepEqual((await start("four", "EX-2")).decline?.recovery, { variant: "ref", recoveryRef: `open_item:${id}` });

  assert.deepEqual((await start("slow", "EX-4")).decline?.recovery, { variant: "ref", recoveryRef: `open_item:${id}` });

  const status = await owner.getWorkStatus(id);
  assert.deepEqual([status.status, status.revision, status.tasks.variant], ["received", "0", "unknown"]);
  for (const hidden of [
    () => stranger.getWorkStatus(id),
    () => stranger.getCommand("one"),
    () => start("five", "EX-1", "stranger"),
    () => owner.getWorkStatus("item-none"),
  ])
    await assert.rejects(hidden, problem("access_denied"));
});

// Why: the exact end and the wait for CI are what the owner acts on, and a cancel must reach the workflow as asked.
test("status and reason follow the stored item, and stop and cancel are handed to its workflow", async (t) => {
  const { start, owner, context, projectId, actor, asOwner } = await setup(t);
  const id = (await start("one")).resultingRef?.id;
  assert.ok(validateItemId(id));
  let effectSeq = 0;
  const move = (change: Pick<TransitionRecordRequest, "fromState" | "toState"> & Partial<TransitionRecordRequest>) => {
    effectSeq += 1;
    const eventId = `move-${effectSeq}`;
    return recordItemTransition(
      context,
      {
        projectId,
        itemId: id,
        workflowId: `wi/${id}`,
        effectSeq,
        causation: { variant: "root", correlationId: "corr" },
        ...change,
      },
      {},
      {
        eventId,
        contexts: [{ kind: "item", id }],
        labels: clean,
        servingBuild: "test",
        causation: { variant: "root", correlationId: "corr" },
        provenance: {
          provenanceId: eventId,
          sourceKind: "test",
          producer: actor,
          parentRefs: [],
          observedAt: now,
          labels: clean,
        },
      },
    );
  };
  await move({ fromState: "received", toState: "running" });
  const ciWaitUntil = "2030-01-01T00:00:00.000Z";
  await move({
    fromState: "running",
    toState: "running",
    enteredStage: { stageId: "ship", traversalId: "trv-1" },
    ciWaitUntil,
  });
  const work = await owner.getWorkStatus(id);
  assert.deepEqual([work.status, work.revision, work.stage?.stageId], ["running", "2", "ship"]);
  assert.deepEqual(await owner.getWorkReason(id), { projectId, itemId: id, ciWaitUntil });

  const [stopId, cancelId, runId]: unknown[] = ["stop-1", "cancel-1", "run-1"];
  assert.ok(validateCommandId(stopId) && validateCommandId(cancelId) && validateRunId(runId));
  const stopped = await owner.stopWork(id, {
    commandId: stopId,
    schemaId: "urn:factory:work:StopWork:1",
    payload: { runId },
  });
  const cancelled = await owner.cancelWork(id, {
    commandId: cancelId,
    schemaId: "urn:factory:work:CancelWork:1",
    expectedRevision: "2",
    payload: { target: { variant: "item" }, reason: "not needed any more" },
  });
  assert.deepEqual([stopped.disposition, cancelled.disposition], ["accepted", "accepted"]);
  const rows = await asOwner(
    "select dedupe_key as key, payload, preconditions from public.outbox where project_id=$1 and receipt_key is not null",
    [projectId],
  );
  const sent = (variant: string) => rows.find((row) => JSON.stringify(row.payload).includes(`"${variant}"`));
  const common = { projectId, itemId: id };
  assert.deepEqual(sent("stop")?.payload, { variant: "stop", commandKey: sent("stop")?.key, runId, ...common });
  assert.deepEqual(sent("cancel")?.payload, {
    variant: "cancel",
    commandKey: sent("cancel")?.key,
    expectedRevision: "2",
    reasonRef: "owner_cancelled",
    ...common,
  });
  assert.deepEqual(sent("cancel")?.preconditions, { expectedRevision: "2", reason: "not needed any more" });

  // Before its start has arrived, an item has no workflow, and a command would be refused for good.
  const relay = async () => {
    let sent: string | undefined;
    const targets = {
      check: async () => "absent" as const,
      dispatch: async ({ contract }: { contract: string }) => {
        sent = contract;
        return contract.includes("OwnerCommand") ? ("uncertain" as const) : ("delivered" as const);
      },
      publishWake: async () => {},
    };
    await relayOnce(context, targets, undefined, "dispatch");
    return sent;
  };
  const retryStart = (wait: string) =>
    asOwner(
      "update public.outbox set next_try=now()+$2::interval where project_id=$1 and contract='urn:factory:pipeline:BoundIntakeSignal:1'",
      [projectId, wait],
    );
  await retryStart("1 hour");
  assert.equal(await relay(), undefined);
  await retryStart("0");
  assert.equal(await relay(), "urn:factory:pipeline:BoundIntakeSignal:1");
  assert.equal(await relay(), "urn:factory:pipeline:OwnerCommand:1");

  await move({ fromState: "running", toState: "failed", reasonRef: "ci_wait_exhausted" });
  assert.equal((await owner.getWorkStatus(id)).status, "failed");
  assert.deepEqual(await owner.getWorkReason(id), {
    projectId,
    itemId: id,
    endReason: "ci_wait_exhausted",
  });
});

// Why: a member may look. What spends the owner's money or ends the owner's work is the owner's to decide.
test("a member reads items and can't start, stop or cancel one", async (t) => {
  const { start, member } = await setup(t);
  const id = (await start("one")).resultingRef?.id ?? "";
  assert.equal((await member.getWorkStatus(id)).status, "received");
  const [commandId, runId]: unknown[] = ["by-member", "run-1"];
  assert.ok(validateCommandId(commandId) && validateRunId(runId));
  for (const command of [
    () => start(commandId, "EX-2", "member"),
    () => member.stopWork(id, { commandId, schemaId: "urn:factory:work:StopWork:1", payload: { runId } }),
    () =>
      member.cancelWork(id, {
        commandId,
        schemaId: "urn:factory:work:CancelWork:1",
        expectedRevision: "0",
        payload: { target: { variant: "item" } },
      }),
  ])
    await assert.rejects(command, problem("access_denied"));
});
