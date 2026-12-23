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
import {
  admitCapacitySlot,
  fenceAttempt,
  type RelayTargets,
  readRunState,
  recordCapacityPool,
  recordItemManifest,
  recordItemTransition,
  recordRuntimeRelease,
  recordStageRuntime,
  relayOnce,
} from "@acharapakha/factory-platform-db";
import { clean, now, openProject, startRun } from "@acharapakha/factory-platform-db/live-run";
import { aFence, aLogicalTurn, aRelease, testRunRules } from "@acharapakha/factory-testkit";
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
    import pg from "../../packages/platform-db/node_modules/pg/lib/index.js";
    import { openRepositories } from "@acharapakha/factory-platform-db";
    let asked = 0;
    const plain = pg.Client.prototype.query;
    pg.Client.prototype.query = function (...args) { asked += 1; return plain.apply(this, args); };
    process.on("message", () => process.send(asked));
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
    stdio: ["ignore", "pipe", "inherit", "ipc"],
  });
  assert.ok(child.stdout);
  const queries = async () => {
    const answer = once(child, "message");
    child.send("count");
    const [count]: unknown[] = await answer;
    return Number(count);
  };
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
  return { ...project, queries, owner: client("owner"), member: client("member"), stranger: client("stranger"), start };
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
  // Without a time nobody could tell a start of a moment ago from one that no worker takes up.
  const waited = Date.now() - Date.parse(status.lastTransitionAt ?? "");
  assert.ok(waited >= 0 && waited < 60_000, status.lastTransitionAt);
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
  // The owner sees since when: the time of the last move, not of one before it.
  const [last] = await asOwner(
    "select committed_at as at from public.fact_feed where project_id=$1 and event_id='move-2'",
    [projectId],
  );
  assert.ok(last?.at instanceof Date);
  assert.equal(work.lastTransitionAt, last.at.toISOString());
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
      inspect: async () => ({ state: "open" }) as const,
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

/** Items whose runs ask for a slot as a run does: it selects its item's runtime first. No slot is there at first. */
async function slotProject(t: TestContext) {
  const project = await setup(t);
  const { context, projectId, asOwner, start } = project;
  const release = aRelease({ profiles: ["profile"] });
  await recordRuntimeRelease(context, { workflowId: "setup", effectSeq: 0 }, release);
  const open = async (name: string, ticket: string) => {
    const itemId = (await start(name, ticket)).resultingRef?.id;
    assert.ok(validateItemId(itemId));
    const component = release.manifest.sandboxImage;
    await recordItemManifest(
      context,
      { projectId, itemId, admissionId: `admission-${name}`, workType: "ticket", riskRef: "risk" },
      {
        projectId,
        itemId,
        manifestId: `manifest-${name}`,
        admittedReleaseRef: release.releaseId,
        workflowBuild: { ...component, kind: "workflow_build" },
        pack: { ...component, kind: "work_type_pack" },
        effectiveWorkDefinitionRef: "work",
        contractMajors: {},
        cohort: { variant: "stable" },
        followPolicyRef: "pinned",
        admittedAt: now,
      },
    );
    const ask = async (generation: number) => {
      const { runId, attemptId } = aFence({ runId: `run-${name}`, attemptId: `${name}-${generation}` });
      const attempt = { projectId, runId, variant: "new_attempt", attemptId, requestId: attemptId } as const;
      const fence = await fenceAttempt(context, attempt, testRunRules);
      const { assignmentId } = aLogicalTurn();
      await recordStageRuntime(
        context,
        {
          projectId,
          itemId,
          traversalId: "stage",
          itemManifestRef: `manifest-${name}`,
          workflowId: `run/${runId}`,
          effectSeq: generation,
          trigger: { variant: "provision_session", assignmentId, sessionId: attemptId },
        },
        { stageRuntimeRef: `stage-${name}`, settingsSnapshotRef: "settings", pinnedAt: now },
      );
      const request = { projectId, requestId: attemptId, runId, assignmentId, fence, profileId: "profile" };
      const admit = () => admitCapacitySlot(context, request, { reservationId: attemptId, grantedAt: now });
      assert.equal((await admit()).variant, "unavailable");
      return admit;
    };
    /** Its own state comes with its first transition. */
    const become = (status: string) =>
      asOwner(
        `insert into public.items_projection values ($1,$2,'task',$3,0,'{"variant":"stable"}','manifest','[]',1,'origin')
         on conflict (project_id,item_id) do update set status=excluded.status`,
        [projectId, itemId, status],
      );
    const nothing = { projectId, itemId, pullRequest: { variant: "none" } };
    return { itemId, ask, become, nothing, waits: { ...nothing, waitsFor: { kind: "run_slot" } } };
  };
  return { ...project, open };
}

// Why: a run that waits for its first slot isn't linked to its item yet. The owner would see an item that does nothing.
test("the progress of an item says that its next run waits for a slot, until it has one or ends", async (t) => {
  const { open, owner, member, stranger, context } = await slotProject(t);
  const { itemId: id, ask, become, nothing, waits } = await open("one", "EX-1");
  assert.deepEqual(await owner.getWorkProgress(id), nothing);
  await ask(1);
  await become("running");
  assert.deepEqual(await owner.getWorkProgress(id), waits);
  assert.deepEqual(await member.getWorkProgress(id), waits);
  const admit = await ask(2);
  assert.deepEqual(await owner.getWorkProgress(id), waits);
  await recordCapacityPool(context, {
    poolId: "pool",
    hostId: "host",
    profileId: "profile",
    provider: "local",
    providerAccountRef: "account",
    totalSlots: 1,
    updatedAt: now,
  });
  assert.equal((await admit()).variant, "granted");
  // The request of the first attempt is still stored. Nobody waits for it any more.
  assert.deepEqual(await owner.getWorkProgress(id), nothing);
  for (const hidden of [stranger.getWorkProgress(id), owner.getWorkProgress("item-none")])
    await assert.rejects(hidden, problem("access_denied"));
});

// Why: a run that was killed keeps its request. The next item must not seem to wait because of it.
test("a run that an ended item left behind doesn't count for the next item", async (t) => {
  const { open, owner } = await slotProject(t);
  const ended = await open("one", "EX-1");
  await ended.ask(1);
  await ended.become("failed");
  const next = await open("two", "EX-2");
  await next.become("running");
  assert.deepEqual(await owner.getWorkProgress(next.itemId), next.nothing);
  await next.ask(1);
  assert.deepEqual(await owner.getWorkProgress(next.itemId), next.waits);
});

// Why: the run of a cancelled item takes its request back a moment later. Until then the item seemed to wait to start.
test("a cancelled item waits for no slot", async (t) => {
  const { open, owner } = await slotProject(t);
  const item = await open("one", "EX-1");
  await item.ask(1);
  await item.become("stopping");
  assert.deepEqual(await owner.getWorkProgress(item.itemId), item.nothing);
});

// Why: this list is the only way to find an item without its ID. It must miss none, and show nobody else's.
test("the list pages through every started item, newest first, and only for its own project", async (t) => {
  const { start, owner, member, stranger, projectId, asOwner } = await setup(t);
  assert.deepEqual(await owner.listWork(), { projectId, items: [] });
  const ids: string[] = [];
  for (const [index, key] of ["EX-1", "EX-2", "EX-5"].entries()) {
    const id = (await start(`start-${index}`, key)).resultingRef?.id ?? "";
    ids.unshift(id);
    // The next ticket can start only after the end of this one.
    if (index < 2)
      await asOwner(
        `insert into public.items_projection values ($1,$2,'task','failed',0,'{"variant":"stable"}','manifest','[]',1,'origin','ci_failed')`,
        [projectId, id],
      );
  }
  // A second start of a ticket at work is stored, but it is no item of its own.
  assert.equal((await start("again", "EX-5")).resultingRef?.kind, "running_item");
  // Starts of one moment keep their places, too.
  await asOwner("update public.intakes set received_at=$2 where project_id=$1 and item_id<>$3", [
    projectId,
    now,
    ids[0],
  ]);

  const { items, next } = await member.listWork();
  assert.equal(next, undefined);
  assert.deepEqual([items[0]?.status.itemId, items.length], [ids[0], 3]);
  assert.deepEqual(new Set(items.map(({ status }) => status.itemId)), new Set(ids));
  assert.deepEqual(
    [items[0]?.ticket.key, items[0]?.ticket.title, items[0]?.ticket.labels.untrusted],
    ["EX-5", "Title", true],
  );
  assert.deepEqual(
    items.map(({ status }) => status.status),
    ["received", "failed", "failed"],
  );
  for (const { status, reason, progress } of items) {
    assert.deepEqual(status, await owner.getWorkStatus(status.itemId));
    assert.deepEqual(reason, await owner.getWorkReason(status.itemId));
    assert.deepEqual(progress, await owner.getWorkProgress(status.itemId));
  }

  let cursor: string | undefined;
  for (const [index, item] of items.entries()) {
    const page = await owner.listWork({ limit: 1, ...(cursor !== undefined && { cursor }) });
    assert.deepEqual(page.items, [item]);
    assert.equal(page.next !== undefined, index < items.length - 1);
    cursor = page.next ?? cursor;
  }

  // Someone with rights in another project sees only that one, and a cursor of this one means nothing there.
  const other = await setup(t);
  await other.start("elsewhere");
  const elsewhere = await other.owner.listWork();
  assert.equal(elsewhere.items.length, 1);
  assert.ok(!ids.includes(elsewhere.items[0]?.status.itemId ?? ""));
  assert.deepEqual(await owner.listWork(), { projectId, items });
  assert.ok(cursor);
  await assert.rejects(other.owner.listWork({ cursor }), problem("invalid_request"));

  // An item from before titles were kept still has its place.
  await asOwner("update public.intakes set ticket=ticket-'title' where project_id=$1", [projectId]);
  assert.equal((await owner.listWork({ limit: 1 })).items[0]?.ticket.title, undefined);
  await assert.rejects(stranger.listWork(), problem("access_denied"));
  const encoded = (text: string) => Buffer.from(text).toString("base64url");
  // The last one decodes to a good item ID all the same.
  for (const wrong of [encoded("item-none"), encoded("\0"), `${cursor}A`])
    await assert.rejects(owner.listWork({ cursor: wrong }), problem("invalid_request"));
});

/** One item whose workflow no longer answers, and the owner's cancels of it. */
async function lostItem(t: TestContext) {
  const project = await setup(t);
  const { start, owner, context, projectId, asOwner } = project;
  const id = (await start("one")).resultingRef?.id;
  assert.ok(validateItemId(id));
  const relay = async (inspect: RelayTargets["inspect"]) => {
    await asOwner("update public.outbox set next_try=now() where project_id=$1 and state=1", [projectId]);
    return relayOnce(
      context,
      {
        check: async () => "absent",
        dispatch: async ({ contract }) => (contract.includes("OwnerCommand") ? "target_not_found" : "delivered"),
        inspect,
        publishWake: async () => {},
      },
      undefined,
      "dispatch",
    );
  };
  const neverAsked: RelayTargets["inspect"] = async () => assert.fail("only a cancel asks");
  assert.equal((await relay(neverAsked))?.state, "delivered");
  const cancel = async (name: string) => {
    const { revision } = await owner.getWorkStatus(id);
    assert.ok(validateCommandId(name) && revision);
    const { disposition } = await owner.cancelWork(id, {
      commandId: name,
      schemaId: "urn:factory:work:CancelWork:1",
      expectedRevision: revision,
      payload: { target: { variant: "item" } },
    });
    assert.equal(disposition, "accepted");
  };
  return { ...project, id, relay, cancel };
}

// Why: one open item keeps every other out. The end must come with proof, and only then may the next one start.
test("a cancel of an item whose workflow is gone frees the project once its run is gone, too", async (t) => {
  const project = await lostItem(t);
  const { id, relay, cancel, start, owner, context, projectId, asOwner } = project;
  const { fence } = await startRun(project, "lost", { item: id.slice("item-".length) });
  const operation = "operation-1";
  await asOwner("insert into public.operations values ($1,$2,'ship','digest',$3,'in_progress','digest','{}')", [
    projectId,
    operation,
    JSON.stringify({ scope: { projectId, itemId: id } }),
  ]);
  await asOwner("insert into public.steps values ($1,$2,'merge',0,'{}',$3)", [
    projectId,
    operation,
    JSON.stringify({ tag: "uncertain", applied: "unknown" }),
  ]);
  await cancel("cancel");
  // The second one was started and stored nothing.
  const closed = { state: "closed", runs: [fence.runId, "run-unstored"] } as const;
  const still = async (inspect: RelayTargets["inspect"], name: string) => {
    assert.equal((await relay(inspect))?.state, "pending");
    const { decline } = await start(name, "EX-2");
    assert.deepEqual(decline?.recovery, { variant: "ref", recoveryRef: `open_item:${id}` });
    assert.equal((await owner.getCommand("cancel")).disposition, "accepted");
  };
  await still(async () => {
    throw new Error("offline");
  }, "two");
  await still(async ({ kind }) => (kind === "run" ? { state: "open" } : closed), "three");

  assert.equal((await relay(async () => closed))?.state, "delivered");
  assert.equal((await owner.getCommand("cancel")).disposition, "applied");
  assert.equal((await owner.getWorkStatus(id)).status, "failed");
  assert.equal((await owner.getWorkReason(id)).endReason, `workflow_gone_while_shipping:${operation}`);
  const run = await readRunState(context, fence.runId);
  // A late turn of the attempt finds the run stopped.
  assert.deepEqual([run?.state.tag, run?.reason, run?.active], ["cancelled", "stop", false]);
  const tokens = await asOwner("select from public.run_tokens where run_id=$1 and revoked_at is null", [fence.runId]);
  assert.equal(tokens.length, 0);
  assert.equal((await start("four", "EX-5")).resultingRef?.kind, "item");
});

// Why: a server that was emptied knows no workflow either. Only time tells that apart from one that was deleted.
test("a missing workflow ends its item only after the server's retention", async (t) => {
  const { id, relay, cancel, owner, context, projectId, asOwner } = await lostItem(t);
  // It ended between its first attempt and its first record, so it has no time of its own.
  const { runId, attemptId } = aFence({ runId: "run-silent", attemptId: "silent-first" });
  const attempt = { projectId, runId, variant: "new_attempt", attemptId, requestId: "silent-first" } as const;
  await fenceAttempt(context, attempt, testRunRules);
  const missing: RelayTargets["inspect"] = async () => ({ state: "missing" });
  await cancel("early");
  assert.equal((await relay(missing))?.state, "dead");
  assert.deepEqual((await owner.getCommand("early")).decline, {
    code: "unroutable",
    recovery: { variant: "ref", recoveryRef: "workflow_missing" },
  });
  assert.equal((await owner.getWorkStatus(id)).status, "received");
  await asOwner("update public.outbox set delivered_at=delivered_at-interval '8 days' where project_id=$1", [
    projectId,
  ]);
  await cancel("late");
  assert.equal((await relay(missing))?.state, "delivered");
  assert.equal((await owner.getWorkReason(id)).endReason, "workflow_gone");
  assert.equal((await readRunState(context, runId))?.state.tag, "cancelled");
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

// TEMPORARY: how long a full page takes. Removed before review.
test("time a page of 25", { timeout: 300_000 }, async (t) => {
  const project = await setup(t);
  const { start, owner, projectId, asOwner, queries } = project;
  const id = (await start("first")).resultingRef?.id ?? "";
  await startRun(project, "seed", { item: id.slice("item-".length) });
  const measure = async (name: string, ask: () => Promise<unknown>) => {
    await ask();
    const before = await queries();
    await ask();
    const count = (await queries()) - before;
    const times: number[] = [];
    for (let i = 0; i < 100; i += 1) {
      const from = performance.now();
      await ask();
      times.push(performance.now() - from);
    }
    times.sort((a, b) => a - b);
    console.log(
      `TIMING ${name}: ${count} queries, median ${times[50]?.toFixed(1)} ms, p95 ${times[95]?.toFixed(1)} ms`,
    );
  };
  const clone = (table: string, from: string, changes: string, series: string) =>
    asOwner(
      `insert into public.${table} select (jsonb_populate_record(r,jsonb_build_object(${changes}))).* from public.${table} r,${series} where r.project_id='${projectId}' and ${from}; analyze public.${table}`,
    );
  const grow = async (first: number, last: number) => {
    const items = `generate_series(${first},${last}) n`;
    await clone(
      "intakes",
      "r.source_object_id not like 't%'",
      "'intake_id','intake-t'||n,'item_id','item-t'||n,'source_object_id','t'||n,'received_at',r.received_at-n*interval '1 minute'",
      items,
    );
    await clone(
      "items_projection",
      "r.item_id not like 'item-t%'",
      `'item_id','item-t'||n,'route',jsonb_build_array(jsonb_build_object('stageId','build','traversalId','trv-'||n))`,
      items,
    );
    const runs = `${items},generate_series(1,10) k`;
    await clone("attempts", "r.run_id='run-seed'", "'run_id','run-t'||n||'-'||k,'attempt_id','at-'||n||'-'||k", runs);
    await clone("run_fences", "r.run_id='run-seed'", "'run_id','run-t'||n||'-'||k,'attempt_id','at-'||n||'-'||k", runs);
    await clone(
      "runs",
      "r.run_id='run-seed'",
      "'run_id','run-t'||n||'-'||k,'attempt_id','at-'||n||'-'||k,'item_id','item-t'||n,'traversal_id','trv-'||n,'assignment_id','as-'||k",
      runs,
    );
  };
  const all = async (name: string) => {
    assert.equal((await owner.listWork()).items.length, 25);
    await measure(`${name}: page of 25`, () => owner.listWork());
    await measure(`${name}: page of 100`, () => owner.listWork({ limit: 100 }));
    await measure(`${name}: page of 1`, () => owner.listWork({ limit: 1 }));
    await measure(`${name}: one status`, () => owner.getWorkStatus("item-t1"));
  };
  await grow(1, 100);
  await all("100 items, 1000 runs");
  await grow(101, 4000);
  await all("4000 items, 40000 runs");
});
