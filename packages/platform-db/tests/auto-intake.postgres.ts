import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { setTimeout } from "node:timers/promises";
import { validateAcceptedRevision, validateGateAssessment, validateItemId } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { aRelease } from "@acharapakha/factory-testkit";
import { operatorClient } from "@acharapakha/factory-testkit/postgres";
import {
  changeAdmission,
  endDeliveryWait,
  keepShipRecord,
  type QuotaAccount,
  readAdmission,
  readAfterStarts,
  readItemIntake,
  readRepairSource,
  readTogether,
  recordAdmission,
  recordCapacityPool,
  recordItemTransition,
  recordRuntimeRelease,
  resolveTakenOverWork,
  StorageRefusal,
  startDeliveryWait,
  submitIntake,
  submitRepair,
  takeOverWork,
  takeStageTurn,
  withheld,
} from "../src/index.ts";
import { openDirectory } from "../src/provision.ts";
import {
  clean,
  closeLiveProjects,
  deferLiveCleanup,
  openOwner,
  openProject,
  repairObjectiveLabels,
  untrusted,
} from "./live-run.ts";

const account = { provider: "claude", providerAccountRef: "host-login" };
const setupDigest = digest("setup");
const workType = "ticket_without_validation";
const refused = (reason: string) => ({ variant: "refused", reason });

async function setup(setGate: (gate: Awaited<ReturnType<typeof operatorClient>>) => void) {
  const project = await openProject();
  const { context, projectId, asOwner } = project;
  const owner = await openOwner(project);
  const release = aRelease();
  await recordRuntimeRelease(context, { workflowId: "setup", effectSeq: 0 }, release);
  const stored = {
    provider: "claude",
    profileId: "main",
    workType,
    allowedTeamIds: ["team"],
    configuration: { configId: "config", repos: [], connectors: [], profileImports: [] },
  };
  await asOwner("insert into public.project_setups values ($1,$2,decode($3,'hex'),null,null,null,now())", [
    projectId,
    JSON.stringify(stored),
    setupDigest.slice(7),
  ]);
  function command(operationName: string) {
    return {
      commandId: operationName,
      operationName,
      target: projectId,
      preconditions: {},
      originalSchemaId: `urn:factory:intake:${operationName}:1`,
      causation: { variant: "root", correlationId: operationName } as const,
      servingBuild: "test",
    };
  }
  function change(payload: { draining: boolean } | { mode: string; maxOpen: number }, commandId?: string) {
    const request = command("draining" in payload ? "DrainAdmission" : "SetAdmission");
    const id = commandId ?? request.commandId;
    return changeAdmission(
      owner.context,
      { ...request, commandId: id, payload },
      {
        projectId,
        kind: "admission",
        id: projectId,
        labels: clean,
        schemaId: "urn:factory:intake:Admission:1",
        provenanceRef: id,
      },
    );
  }
  const source = (id: string) => ({
    connectorInstanceId: "tracker",
    sourceObjectId: id,
    workType,
    setupDigest,
    releaseId: release.releaseId,
    ticket: {
      identifier: id,
      objective: { text: "Quoted ticket", labels: untrusted(id) },
      tracker: { teamId: "team", stateId: "todo" },
    },
  });
  const build = (id: string) => (n: number) => ({ ok: true, value: { itemId: `item-${id}-${n}` } }) as const;
  const automatic = (id = "one", blockerIds: string[] = [], setup = setupDigest, trackerVersion = 0) => ({
    source: { ...source(id), setupDigest: setup, trackerVersion },
    build: build(id),
    ready: () => true,
    blockerIds,
    account,
    deadlines: ({ limit }: QuotaAccount) => ({ limit: limit?.retryAt ? Date.parse(limit.retryAt) : 0, outage: 0 }),
  });
  const auto = (...args: Parameters<typeof automatic>) => submitIntake(context, automatic(...args));
  const manual = (id = "one", commandId = `start-${id}`) =>
    submitIntake(
      owner.context,
      { ...command("SubmitIntake"), commandId, target: id, payload: { ticketRef: id } },
      source(id),
      build(id),
      () => ({ code: "invalid_request", recovery: { variant: "none" } }),
    );
  const enable = (maxOpen = 1) => change({ mode: "auto", maxOpen });
  const drain = () => change({ draining: true });

  // Queue both callers behind the same transaction. Observe the waits before releasing it.
  const gate = await operatorClient();
  setGate(gate);
  await gate.query(`set app.project_id='${projectId}'`);
  async function waiting(count: number) {
    const sql = `with recursive behind(pid) as (select pg_backend_pid() union
      select l.pid from pg_locks l join behind b on b.pid=any(pg_blocking_pids(l.pid)) where not l.granted)
      select count(*)::int-1 as n from behind`;
    for (const deadline = Date.now() + 30_000; (await gate.query(sql)).rows[0]?.n !== count; ) {
      if (!(Date.now() < deadline)) expect.unreachable("Expected competing transactions");
      await setTimeout(10);
    }
  }
  async function race<A, B>(
    first: () => Promise<A>,
    second: () => Promise<B>,
    lock = "select pg_advisory_xact_lock(hashtextextended($1, 3))",
  ) {
    await gate.query("begin");
    try {
      await gate.query(lock, [projectId]);
      const a = first();
      await waiting(1);
      const b = second();
      await waiting(2);
      return Promise.all([a, b]);
    } finally {
      await gate.query("commit");
    }
  }
  return { ...project, owner, command, change, source, automatic, auto, manual, enable, drain, race, gate, waiting };
}

/** A machine project with room for two: the owner took ticket one over, and ticket two runs since. */
async function takenOverWhileAnotherRuns(project: Awaited<ReturnType<typeof setup>>) {
  const { context, owner, command, source, manual, enable, asOwner, projectId } = project;
  await asOwner("update public.project_setups set setup=setup || jsonb_build_object('run','machine'::text)");
  await enable(2);
  // A return continues the plan of the first start, so this start carries one.
  const first = await submitIntake(
    owner.context,
    { ...command("SubmitIntake"), commandId: "start-one", target: "one", payload: { ticketRef: "one" } },
    source("one"),
    () =>
      ({
        ok: true,
        value: {
          kind: "start",
          itemId: "item-one-1",
          projectId,
          stagePlans: { implement: { tasks: [{ taskId: "writer" }] }, ship: { tasks: [], gates: ["ship_gate"] } },
        },
      }) as const,
    () => expect.unreachable(),
  );
  if (!first.resultingRef) expect.unreachable();
  const base = "a".repeat(40);
  await recordAdmission(context, first.resultingRef.provenanceRef, {
    variant: "admitted",
    repository: "repo",
    baseRevision: base,
  });
  const close = (itemId: string, status: string) =>
    asOwner(
      `insert into public.items_projection values
       ($1,$2,$3,$4,0,'{"variant":"stable"}',null,'[]',4,'end')`,
      [projectId, itemId, workType, status],
    );
  await close("item-one-1", "failed");
  const takeover = { ...command("TakeOverWork"), target: "item-one-1", payload: {} };
  expect((await takeOverWork(owner.context, takeover)).disposition).toBe("applied");
  expect((await manual("two")).disposition).toBe("applied");
  const change = { repository: "repo", baseRevision: base, headRevision: "b".repeat(40) };
  const giveBack = (commandId: string) =>
    resolveTakenOverWork(owner.context, {
      ...command("ReturnWork"),
      commandId,
      target: "item-one-1",
      payload: { ...change, journalId: `returned-${"9".repeat(64)}` },
    });
  return { close, giveBack };
}

const noPlace = { disposition: "declined", decline: { recovery: { recoveryRef: "return_no_place" } } };

async function inDelivery(project: Awaited<ReturnType<typeof setup>>, maxOpen: number) {
  const { enable, manual, asOwner, projectId } = project;
  await enable(maxOpen);
  await manual();
  await asOwner(
    `insert into public.items_projection values
    ($1,'item-one-1',$2,'running',0,'{"variant":"stable"}',null,'[]',4,'ship')`,
    [projectId, workType],
  );
  await asOwner(
    `insert into public.stage_turns values
    ($1,'item-one-1','stage','delivery',1,false,true,now(),'claim',now(),null)`,
    [projectId],
  );
  return project;
}

describe("auto intake", () => {
  let project: Awaited<ReturnType<typeof setup>>;
  let gate: Awaited<ReturnType<typeof operatorClient>>;

  beforeEach(async () => {
    project = await setup((opened) => {
      gate = opened;
      deferLiveCleanup(() => gate.end());
    });
  });
  afterEach(closeLiveProjects);

  // Why: An idle check queued behind a start must see the intake when that start commits.
  it("includes the automatic start that held the lock before the idle check", async () => {
    const { context, enable, auto, race } = project;
    await enable();
    const [started, open] = await race(
      () => auto(),
      () => readAfterStarts(context, (read) => read.openIntakes()),
    );
    expect(started.variant).toBe("applied");
    expect(open.map((row) => row.itemId)).toEqual(["item-one-1"]);
  });

  it("only a service outside a client connection can start automatically", async () => {
    const { enable, db, projectId, owner, openAsClient, automatic } = project;
    await enable();
    const human = await db.resolveScope(owner.actor, projectId);
    if (!human.ok) expect.unreachable();
    for (const context of [owner.context, human.value, await openAsClient()])
      await expect(submitIntake(context, automatic())).rejects.toThrow(StorageRefusal);
  });

  it("automatic starts are off by default and a stale setup leaves the ticket free", async () => {
    const { context, auto, enable, projectId, asOwner } = project;
    expect(await readAdmission(context)).toStrictEqual({
      mode: "manual",
      maxOpen: 1,
      revision: 0,
      draining: false,
      activeItemIds: [],
    });
    expect<unknown>(await auto()).toStrictEqual(refused("manual_mode"));
    await enable();
    expect<unknown>(await auto("one", [], digest("old"))).toStrictEqual(refused("project_changed"));
    const admission = await auto();
    if (admission.variant !== "applied") expect.unreachable();
    const intake = await readItemIntake(context, "item-one-1");
    if (intake?.ticket.automaticRevision !== 1) expect.unreachable();
    expect(intake?.record.intakeId).toBe(`intake-auto-${digest([projectId, "tracker", "one"]).slice(7)}`);
    expect(await asOwner("select command_id from public.command_receipts")).toStrictEqual([
      { command_id: "SetAdmission" },
    ]);
  });

  it("two automatic callers make one dispatch and even a dismissed first try cannot restart", async () => {
    const { enable, race, auto, asOwner, context } = project;
    await enable();
    const [a, b] = await race(auto, auto);
    if (a.variant !== "applied") expect.unreachable();
    const intakeId = a.resultingRef.provenanceRef;
    expect<unknown>(b).toStrictEqual({ ...refused("earlier_try"), itemId: "item-one-1", intakeId });
    expect(await asOwner("select dedupe_key from public.outbox")).toStrictEqual([{ dedupe_key: intakeId }]);
    expect<unknown>(await auto("two")).toStrictEqual(refused("agent_busy"));
    await recordAdmission(context, intakeId, { variant: "dismissed", reason: "start_withdrawn" });
    expect(await auto()).toStrictEqual(b);
    if ((await auto("two")).variant !== "applied") expect.unreachable();
  });

  it("even after a failure automatic intake cannot replace an item", async () => {
    const { enable, race, auto, manual, asOwner, context, projectId } = project;
    await enable();
    const first = await auto();
    if (first.variant !== "applied") expect.unreachable();
    const intakeId = first.resultingRef.provenanceRef;
    await recordAdmission(context, intakeId, { variant: "admitted", repository: "repo", baseRevision: "base" });
    await asOwner(
      `insert into public.items_projection values
       ($1,'item-one-1',$2,'failed',0,'{"variant":"stable"}',null,'[]',4,'end','workflow_failed')`,
      [projectId, workType],
    );
    for (const result of await race(auto, auto))
      expect<unknown>(result).toStrictEqual({ ...refused("earlier_try"), itemId: "item-one-1", intakeId });
    expect((await manual("one", "start-again")).resultingRef?.id).toBe("item-one-2");
  });

  for (const first of ["owner", "automatic"]) {
    it(`one try and the same owner receipt when ${first} wins the start lock`, async () => {
      const { enable, race, auto, manual, asOwner } = project;
      await enable();
      const [receipt, result] =
        first === "owner" ? await race(manual, auto) : await race(auto, manual).then(([a, b]) => [b, a] as const);
      expect(receipt.resultingRef?.kind).toBe(first === "owner" ? "item" : "running_item");
      if (receipt.resultingRef?.id !== "item-one-1") expect.unreachable();
      expect(await manual()).toStrictEqual(receipt);
      expect(result.variant).toBe(first === "owner" ? "refused" : "applied");
      if (result.variant === "refused") if (result.reason !== "earlier_try") expect.unreachable();
      expect(await asOwner("select try_number from public.intakes where try_number is not null")).toStrictEqual([
        { try_number: 1 },
      ]);
      expect(await asOwner("select target_ref from public.outbox")).toStrictEqual([{ target_ref: "item-one-1" }]);
    });
  }

  for (const run of ["container", "machine"]) {
    it(`starts two free tickets according to the project's ${run} mode`, async () => {
      const { context, enable, auto, race, asOwner, projectId, manual } = project;
      if (run === "machine")
        await asOwner("update public.project_setups set setup=setup || jsonb_build_object('run','machine'::text)");
      await enable(2);
      const places = () => readTogether(context, (read) => read.automaticPlaces());
      expect(await places()).toEqual(run === "machine" ? { machinePlaces: 1 } : 2);
      const [first, second] = await race(
        () => auto(),
        () => auto("two"),
      );
      if (first.variant !== "applied") expect.unreachable();
      if (run === "container") {
        expect(second.variant).toBe("applied");
        expect((await readAdmission(context)).activeItemIds.toSorted()).toEqual(["item-one-1", "item-two-1"]);
        return;
      }

      expect<unknown>(second).toStrictEqual(refused("machine_ticket_open"));
      expect(await places()).toEqual({ machinePlaces: 0 });
      expect((await manual("two")).disposition).toBe("declined");
      expect(await readAdmission(context)).toMatchObject({ maxOpen: 1, activeItemIds: ["item-one-1"] });
      await recordAdmission(context, first.resultingRef.provenanceRef, {
        variant: "admitted",
        repository: "repo",
        baseRevision: "base",
      });
      await asOwner(
        `insert into public.items_projection values
         ($1,'item-one-1',$2,'closed',0,'{"variant":"stable"}',null,'[]',4,'end')`,
        [projectId, workType],
      );
      expect(await places()).toEqual({ machinePlaces: 1 });
      expect((await auto("two")).variant).toBe("applied");
      expect((await readAdmission(context)).activeItemIds).toEqual(["item-two-1"]);
    });
  }

  // Why: merged and still being verified, a ticket takes no place, but it is still the machine's one open ticket.
  it("starts nothing beside a machine ticket in verification", async () => {
    const { context, auto, manual, asOwner } = await inDelivery(project, 2);
    await asOwner("update public.project_setups set setup=setup || jsonb_build_object('run','machine'::text)");
    await asOwner(`update public.items_projection set route='[{"stageId":"ship","traversalId":"stage"}]'`);
    await asOwner("update public.stage_turns set active=false,released_at=now()");
    expect(await readTogether(context, (read) => read.automaticPlaces())).toEqual({ machinePlaces: 0 });
    expect<unknown>(await auto("two")).toStrictEqual(refused("machine_ticket_open"));
    expect((await manual("two")).disposition).toBe("declined");
  });

  // Why: a return is a way to open a ticket too.
  it("takes a returned change onto the machine only once no other ticket is open", async () => {
    const { context } = project;
    const { close, giveBack } = await takenOverWhileAnotherRuns(project);
    expect(await giveBack("early")).toMatchObject(noPlace);
    await close("item-two-1", "closed");
    expect((await giveBack("later")).disposition).toBe("applied");
    expect((await readAdmission(context)).activeItemIds).toHaveLength(1);
  });

  // Why: every way to open a ticket asks the same rule. One that answers for itself would answer differently.
  it("gives a machine project the same answer by every way", async () => {
    const { context, auto, manual } = project;
    const { giveBack } = await takenOverWhileAnotherRuns(project);
    expect(await readTogether(context, (read) => read.automaticPlaces())).toEqual({ machinePlaces: 0 });
    expect(await readAdmission(context)).toMatchObject({ maxOpen: 1, activeItemIds: ["item-two-1"] });
    expect<unknown>(await auto("three")).toStrictEqual(refused("machine_ticket_open"));
    expect((await manual("three")).disposition).toBe("declined");
    expect(await giveBack("return")).toMatchObject(noPlace);
  });

  for (const other of ["automatic", "owner"]) {
    it(`an automatic start races the ${other} for two places, and draining keeps both`, async () => {
      const { context, enable, auto, manual, race, drain, asOwner } = project;
      await enable(other === "owner" ? 2 : 3);
      const places = () => readTogether(context, (read) => read.automaticPlaces());
      expect(await places()).toBe(2);
      const [first, second] = await race(
        () =>
          other === "owner" ? manual().then((receipt) => receipt.disposition) : auto().then((answer) => answer.variant),
        () => auto("two"),
      );
      if (first !== "applied") expect.unreachable();
      if (second.variant !== "applied") expect.unreachable();
      expect(await places()).toBe(0);
      expect<unknown>(await auto("three")).toStrictEqual(refused("agent_busy"));
      expect(await asOwner("select target_ref from public.outbox order by target_ref")).toStrictEqual([
        { target_ref: "item-one-1" },
        { target_ref: "item-two-1" },
      ]);
      if (other === "owner") if ((await manual("full")).disposition !== "declined") expect.unreachable();
      await asOwner(
        `insert into public.items_projection
       select project_id,item_id,work_type,'running',0,'{"variant":"stable"}',null,'[]',4,'work' from public.intakes`,
      );
      await asOwner(
        `insert into public.stage_turns
       select project_id,item_id,'stage','agent',row_number() over (order by item_id),false,true,now(),'claim',now(),null
       from public.items_projection`,
      );
      await drain();
      const admission = await readAdmission(context);
      if (admission.draining !== true) expect.unreachable();
      expect(admission.activeItemIds.toSorted()).toStrictEqual(["item-one-1", "item-two-1"]);
      if ((await manual("three")).disposition !== "declined") expect.unreachable();
      expect<unknown>(await auto("three")).toStrictEqual(refused("admission_draining"));
      await asOwner("update public.items_projection set status='closed'");
      await asOwner("update public.stage_turns set active=false,released_at=now() where item_id='item-one-1'");
      expect((await readAdmission(context)).activeItemIds).toStrictEqual(["item-two-1"]);
      expect(await places()).toBe(0);
      await asOwner("update public.stage_turns set active=false,released_at=now() where item_id='item-two-1'");
      expect((await readAdmission(context)).activeItemIds).toStrictEqual([]);
      expect<unknown>(await auto("three")).toStrictEqual(refused("admission_draining"));
    });
  }

  it("a pending ticket with its first agent claim occupies just one place", async () => {
    const { enable, auto, projectId, asOwner, context } = project;
    await enable(2);
    if ((await auto()).variant !== "applied") expect.unreachable();
    await asOwner(
      `insert into public.items_projection values
    ($1,'item-one-1',$2,'running',0,'{"variant":"stable"}',null,'[]',4,'work')`,
      [projectId, workType],
    );
    await asOwner(
      `insert into public.stage_turns values
    ($1,'item-one-1','stage','agent',1,false,true,now(),'claim',now(),null)`,
      [projectId],
    );
    expect(await readTogether(context, (read) => read.automaticPlaces())).toBe(1);
    if ((await auto("two")).variant !== "applied") expect.unreachable();
    expect<unknown>(await auto("three")).toStrictEqual(refused("agent_busy"));
  });

  it("a drain that wins the start lock excludes a waiting automatic caller", async () => {
    const { enable, race, drain, auto, context } = project;
    await enable();
    const [, result] = await race(drain, auto);
    expect<unknown>(result).toStrictEqual(refused("admission_draining"));
    expect((await readAdmission(context)).activeItemIds).toStrictEqual([]);
  });

  it("a project stop ahead of an automatic caller closes the project before admission", async () => {
    const { enable, race, auto, context, projectId, options, owner, command, gate, asOwner } = project;
    await enable();
    const password = process.env.FACTORY_MIGRATOR_PASSWORD;
    if (!password) expect.unreachable();
    const directory = openDirectory({ ...options, password: { revealText: () => password } });
    deferLiveCleanup(() => directory.close());
    // Only who owns the installation too may stop a project.
    const instance = "00000000-0000-4000-8000-000000000000";
    const key = digest({ ...owner.actor }).slice(7);
    await gate.query("insert into public.projects values ($1,3,2,1) on conflict do nothing", [instance]);
    const grant = "insert into public.project_grants values (decode($1,'hex'),$2,1,1,1) on conflict do nothing";
    // The other tests share this owner and database.
    if ((await gate.query(grant, [key, instance])).rowCount)
      deferLiveCleanup(() =>
        asOwner("delete from public.project_grants where principal_id=decode($1,'hex') and target_project_id=$2", [
          key,
          instance,
        ]),
      );
    const [row] = (await gate.query("select version from public.projects where id=$1", [projectId])).rows;
    const request = {
      ...command("ControlProjectLifecycle"),
      preconditions: { expectedRevision: String(row?.version) },
      payload: { variant: "suspend" as const },
    };
    const stop = () => directory.control(owner.context, request, () => "suspended");
    const [stopped, result] = await race(stop, auto, "select id from public.projects where id=$1 for update");
    if (stopped.disposition !== "applied") expect.unreachable();
    expect<unknown>(result).toStrictEqual(refused("project_suspended"));
    expect((await readAdmission(context)).activeItemIds).toStrictEqual([]);
  });

  it("the first account limit during selection wins even when there was no account row", async () => {
    const { enable, auto, automatic, context, gate, waiting, projectId } = project;
    await enable();
    await gate.query("begin");
    const limit = {
      observedAt: new Date().toISOString(),
      retryAt: new Date(Date.now() + 60_000).toISOString(),
      consecutiveFailures: 1,
    };
    await gate.query("insert into public.quota_accounts values ($1,'claude','host-login',1,'[]',null,$2,null)", [
      projectId,
      JSON.stringify(limit),
    ]);
    const result = auto();
    try {
      await waiting(1);
    } finally {
      await gate.query("commit");
    }
    expect<unknown>(await result).toStrictEqual(refused("quota_limited"));

    // A retro without readable work asks no agent, so the limit must not keep it from ending.
    const start = automatic("unreadable");
    const { ticket } = start.source;
    const objective = { ...ticket.objective, nothingReadable: true };
    const ended = await submitIntake(context, {
      ...start,
      source: { ...start.source, ticket: { ...ticket, objective } },
    });
    expect(ended.variant).toBe("applied");
  });

  it("an automatic start waits for a return from delivery to the agent", async () => {
    const { auto, gate, waiting, projectId } = await inDelivery(project, 3);
    if ((await auto("other")).variant !== "applied") expect.unreachable();
    await gate.query("begin");
    await gate.query("select from public.label_heads where project_id=$1 for update", [projectId]);
    await gate.query("update public.stage_turns set active=false,released_at=now() where project_id=$1", [projectId]);
    await gate.query(
      `insert into public.stage_turns values
    ($1,'item-one-1','return','agent',2,true,true,now(),null,null,null)`,
      [projectId],
    );
    const result = auto("two");
    try {
      await waiting(1);
    } finally {
      await gate.query("commit");
    }
    expect<unknown>(await result).toStrictEqual(refused("agent_busy"));
  });

  it("with four agents and five open places, two agents and one delivery leave two places", async () => {
    const { auto, context } = await inDelivery(project, 5);
    await recordCapacityPool(context, {
      ...account,
      poolId: "main",
      profileId: "main",
      hostId: "local",
      totalSlots: 4,
      updatedAt: new Date().toISOString(),
    });
    if ((await auto("two")).variant !== "applied") expect.unreachable();
    if ((await auto("three")).variant !== "applied") expect.unreachable();
    expect(await readTogether(context, (read) => read.automaticPlaces())).toBe(2);
    if ((await auto("four")).variant !== "applied") expect.unreachable();
    if ((await auto("five")).variant !== "applied") expect.unreachable();
    expect<unknown>(await auto("six")).toStrictEqual(refused("agent_busy"));
  });

  it("delivery frees the agent but still occupies a place", async () => {
    const { auto, asOwner } = await inDelivery(project, 1);
    expect<unknown>(await auto("two")).toStrictEqual(refused("open_item:item-one-1"));
    await asOwner("update public.admission_policy set max_open=2,revision=revision+1");
    if ((await auto("two")).variant !== "applied") expect.unreachable();
  });

  // A dependency still needs its predecessor, even while unrelated tickets may start.
  it("automatic starts respect a waiting predecessor and its request to go on", async () => {
    const { context, projectId, asOwner, auto } = await inDelivery(project, 1);
    const stage = { itemId: "item-one-1", traversalId: "stage" };
    await asOwner(`update public.items_projection set route='[{"stageId":"publish","traversalId":"stage"}]'`);
    await asOwner("insert into public.operations values ($1,'pr','pr','digest',$2,'complete','digest','{}')", [
      projectId,
      JSON.stringify({ scope: stage, effectClass: "open_pr" }),
    ]);
    if ((await startDeliveryWait(context, { ...stage, publication: "pr" })).variant !== "waiting") expect.unreachable();
    expect<unknown>(await auto("two", ["one"])).toStrictEqual(refused("blocker_open"));
    const second = await auto("two");
    if (second.variant !== "applied") expect.unreachable();
    expect(await endDeliveryWait(context, stage)).toBe("waiting");
    await recordAdmission(context, second.resultingRef.provenanceRef, {
      variant: "dismissed",
      reason: "source_update_failed",
    });
    if ((await auto("three")).variant !== "refused") expect.unreachable();
    if ((await startDeliveryWait(context, { ...stage, publication: "pr" })).variant !== "waiting") expect.unreachable();
    if ((await auto("three")).variant !== "applied") expect.unreachable();
  });

  it("a retained agent blocks new work and a local dependency needs confirmed completion", async () => {
    const { auto, enable, manual, asOwner, projectId, context } = project;
    await enable();
    const intakeId = (await manual()).resultingRef?.provenanceRef;
    if (!intakeId) expect.unreachable();
    await recordAdmission(context, intakeId, { variant: "admitted", repository: "repo", baseRevision: "base" });
    const dependent = () => auto("two", ["one"]);
    const storedBlockers = () => readTogether(context, (read) => read.blockerRefusals("tracker", ["one", "other"]));
    expect(await storedBlockers()).toEqual(new Map([["one", "blocker_open"]]));
    expect<unknown>(await dependent()).toStrictEqual(refused("blocker_open"));
    await asOwner(
      `insert into public.items_projection values
    ($1,'item-one-1',$2,'delivered',0,'{"variant":"stable"}',null,'[]',4,'end')`,
      [projectId, workType],
    );
    expect(await storedBlockers()).toEqual(new Map([["one", "blocker_open"]]));
    expect<unknown>(await dependent()).toStrictEqual(refused("blocker_open"));
    await asOwner("update public.items_projection set status='closed' where item_id='item-one-1'");
    await asOwner(
      `insert into public.stage_turns values
    ($1,'item-one-1','stage','agent',1,false,true,now(),'claim',now(),null)`,
      [projectId],
    );
    expect<unknown>(await auto("two")).toStrictEqual(refused("agent_busy"));
    await asOwner("update public.stage_turns set active=false,released_at=now() where item_id='item-one-1'");
    expect(await storedBlockers()).toEqual(new Map([["one", "blocker_unknown"]]));
    expect<unknown>(await dependent()).toStrictEqual(refused("blocker_unknown"));
    await asOwner(
      `insert into public.tracker_updates values
    ($1,'item-one-1',$2,'completed','todo','done','confirmed',null,1,1)`,
      [projectId, intakeId],
    );
    expect(await storedBlockers()).toEqual(new Map());
    if ((await dependent()).variant !== "applied") expect.unreachable();
  });

  // Why: the factory never completes such a ticket itself. Without this its dependents could only be started by hand.
  for (const status of ["failed", "cancelled"])
    it(`a dependency whose last try was ${status} needs only the tracker's proof`, async () => {
      const { auto, enable, manual, asOwner, projectId, context } = project;
      await enable();
      const intakeId = (await manual()).resultingRef?.provenanceRef;
      if (!intakeId) expect.unreachable();
      await recordAdmission(context, intakeId, { variant: "admitted", repository: "repo", baseRevision: "base" });
      await asOwner(
        `insert into public.items_projection values
      ($1,'item-one-1',$2,$3,0,'{"variant":"stable"}',null,'[]',4,'end')`,
        [projectId, workType, status],
      );
      if ((await auto("two", ["one"])).variant !== "applied") expect.unreachable();
    });

  it("one concurrent repair at capacity takes the next agent turn while dependents stay blocked", async () => {
    const { enable, change, auto, automatic, context, projectId, asOwner, race, provenance, drain } = project;
    await enable(1);
    const itemId = "item-one-1";
    if (!validateItemId(itemId)) expect.unreachable();
    const admitted = await submitIntake(context, {
      ...automatic(),
      build: () => ({ ok: true, value: { kind: "start", projectId, itemId } }),
    });
    if (admitted.variant !== "applied") expect.unreachable();
    const intakeId = admitted.resultingRef.provenanceRef;
    await recordAdmission(context, intakeId, { variant: "admitted", repository: "repo", baseRevision: "base" });
    const scope = { projectId, itemId, traversalId: "last" };
    await asOwner(
      `insert into public.items_projection values
 ($1,$2,$3,'running',0,'{"variant":"stable"}',null,'[{"stageId":"ship","traversalId":"last"}]',4,'merge')`,
      [projectId, itemId, workType],
    );
    await asOwner(
      `insert into public.stage_turns values
 ($1,$2,'last','delivery',1,false,false,now(),'claim',now(),now())`,
      [projectId, itemId],
    );
    const example = (path: string): unknown =>
      JSON.parse(readFileSync(new URL(`../../contracts/fixtures/valid/${path}.json`, import.meta.url), "utf8")).value;
    const revision = example("security/AcceptedRevision/basic");
    const assessment = example("ship/GateAssessment/owner-required");
    if (!validateAcceptedRevision(revision)) expect.unreachable();
    if (!validateGateAssessment(assessment)) expect.unreachable();
    const input = { ...scope, revisionRef: revision.revisionRef };
    expect<unknown>(await readRepairSource(context, input)).toStrictEqual(refused("ineligible"));
    await keepShipRecord(context, "assessment", "assessed", async () => ({
      subjectId: revision.integrityDecisionRef,
      body: { assessment: { ...assessment, scope } },
    }));
    await keepShipRecord(context, "accepted", revision.revisionDigest, async () => ({
      subjectId: revision.revisionRef,
      body: revision,
    }));
    const repair = () =>
      submitRepair(context, input, 42, ({ start, original, target }, key) => ({
        start: { ...start, itemId: `repair-${key}` },
        ticket: {
          identifier: "repair:unit",
          objective: {
            text: "Quoted repair",
            labels: repairObjectiveLabels(original.ticket.objective.labels, target),
          },
        },
      }));
    // The merged ticket gave up its place, and another one took it.
    const filler = await auto("filler");
    if (filler.variant !== "applied") expect.unreachable();
    await change({ mode: "manual", maxOpen: 1 }, "manual-repair");
    expect<unknown>(await readRepairSource(context, input)).toStrictEqual(refused("admission_closed"));
    expect<unknown>(await repair()).toStrictEqual(refused("admission_closed"));
    await change({ mode: "auto", maxOpen: 1 }, "resume-repair");
    const [first, second] = await race(repair, repair);
    expect(first).toStrictEqual(second);
    if (first.variant !== "started") expect.unreachable();
    const id = first.repairItemId;
    expect<unknown>(id).toBe(`repair-${digest([projectId, revision.target.revision, 42]).slice(7)}`);
    expect(await asOwner("select target_ref from public.outbox where target_ref=$1", [id])).toStrictEqual([
      { target_ref: id },
    ]);
    expect(new Set((await readAdmission(context)).activeItemIds)).toStrictEqual(new Set([itemId, "item-filler-1", id]));
    await recordAdmission(context, filler.resultingRef.provenanceRef, {
      variant: "dismissed",
      reason: "source_update_failed",
    });
    expect((await readTogether(context, (read) => read.repairWaits([itemId]))).get(itemId)).toBe("main_repair:unit");
    expect<unknown>(await auto("blocked", ["one"])).toStrictEqual(refused("blocker_open"));
    if ((await auto("other")).variant !== "refused") expect.unreachable();
    const intake = await readItemIntake(context, id);
    if (!intake) expect.unreachable();
    if (intake.ticket.tracker !== undefined) expect.unreachable();
    expect(intake.ticket.objective.labels.uSources).toStrictEqual(["one", digest(["check", revision.target])]);
    expect(withheld({ checks: [] }, intake.ticket.objective.labels)).toBe(false);
    await recordAdmission(context, intake.record.intakeId, {
      variant: "admitted",
      repository: "repo",
      baseRevision: "new-head",
    });
    await asOwner(
      `insert into public.items_projection values
 ($1,'earlier',$2,'running',0,'{"variant":"stable"}',null,'[{"stageId":"write","traversalId":"queued"}]',4,'wait')`,
      [projectId, workType],
    );
    await asOwner(
      `insert into public.stage_turns values
 ($1,'earlier','queued','agent',2,false,true,now(),null,null,null)`,
      [projectId],
    );
    const causation = { variant: "root", correlationId: "repair" } as const;
    await recordItemTransition(
      context,
      {
        projectId,
        itemId: id,
        workflowId: `wi/${id}`,
        effectSeq: 1,
        fromState: "received",
        toState: "running",
        causation,
      },
      { expectedRevision: 0, workType, turnKind: "agent", enter: { stageId: "write", traversalId: "fix" } },
      {
        eventId: "repair-began",
        contexts: [{ kind: "item", id }],
        labels: clean,
        causation,
        servingBuild: "worker",
        provenance: provenance("began", clean),
      },
    );
    expect(await takeStageTurn(context, { itemId: "earlier", traversalId: "queued", claimId: "ordinary" })).toBe(
      "waiting",
    );
    expect(await takeStageTurn(context, { itemId: id, traversalId: "fix", claimId: "first" })).toBe("granted");
    // Why: the repair's intake stays on file after cancellation.
    expect((await readTogether(context, (read) => read.repairWaits([itemId]))).get(itemId)).toBe("main_repair:unit");
    await asOwner("update public.items_projection set status='cancelled' where item_id=$1", [id]);
    expect((await readTogether(context, (read) => read.repairWaits([itemId]))).has(itemId)).toBe(false);
    await asOwner("update public.items_projection set status='failed' where item_id=$1", [id]);
    await drain();
    expect(await repair()).toStrictEqual(first);
  });
});
