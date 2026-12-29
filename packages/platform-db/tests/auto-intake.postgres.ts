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
  readItemIntake,
  readRepairSource,
  readTogether,
  recordAdmission,
  recordCapacityPool,
  recordItemTransition,
  recordRuntimeRelease,
  StorageRefusal,
  startDeliveryWait,
  submitIntake,
  submitRepair,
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
  function change(payload: { draining: boolean } | { mode: string; maxOpen: number }) {
    const request = command("draining" in payload ? "DrainAdmission" : "SetAdmission");
    return changeAdmission(
      owner.context,
      { ...request, payload },
      {
        projectId,
        kind: "admission",
        id: projectId,
        labels: clean,
        schemaId: "urn:factory:intake:Admission:1",
        provenanceRef: request.commandId,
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
    for (let i = 0; (await gate.query(sql)).rows[0]?.n !== count; i++) {
      if (!(i < 300)) expect.unreachable("Expected competing transactions");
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
  return { ...project, owner, command, automatic, auto, manual, enable, drain, race, gate, waiting };
}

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

  // Why: a failure must not need a person, and what a person decided or may already be on main must not be done again.
  it("a failed ticket starts again by itself, at most twice, and only if nothing speaks against it", async () => {
    const { enable, race, auto, asOwner, context, projectId } = project;
    await enable();
    const again = () => auto("one", [], setupDigest, 1);
    const first = await auto();
    if (first.variant !== "applied") expect.unreachable();
    const intakeId = first.resultingRef.provenanceRef;
    const stays = { ...refused("earlier_try"), itemId: "item-one-1", intakeId };
    await recordAdmission(context, intakeId, { variant: "admitted", repository: "repo", baseRevision: "base" });
    const ends = (n: number, reason: string) =>
      asOwner(
        `insert into public.items_projection values
       ($1,$2,$3,'failed',0,'{"variant":"stable"}',null,'[]',4,'end',$4)`,
        [projectId, `item-one-${n}`, workType, reason],
      );
    await ends(1, "base_clash:package.json");

    await asOwner(
      `insert into public.operations values
     ($1,'ship','ship','digest',$2,'complete','digest','{}')`,
      [
        projectId,
        JSON.stringify({ scope: { itemId: "item-one-1" }, steps: [{ stepId: "merge", actionContract: "merge" }] }),
      ],
    );
    const step = (receipt: object) =>
      asOwner(
        `insert into public.steps values ($1,'ship','merge',0,'{}',$2)
       on conflict (project_id,operation_id,step_id) do update set receipt=excluded.receipt`,
        [projectId, JSON.stringify(receipt)],
      );
    await step({ tag: "verified", applied: "unknown" });
    expect<unknown>(await again(), "the change is merged").toStrictEqual(stays);
    await step({ tag: "denied", applied: "not_applied" });
    const attempts = (body: unknown) =>
      asOwner("update public.operations set body=$1::jsonb where proposal#>>'{scope,itemId}'='item-one-1'", [
        JSON.stringify(body),
      ]);
    await attempts({ attempts: [{ request: { stepId: "merge" }, receipt: {} }] });
    expect<unknown>(await again(), "the host reported the merge after a probe").toStrictEqual(stays);
    const seen = (variant: string) => ({ stepId: "merge", result: { variant, authoritative: true } });
    await attempts({ attempts: [], observations: [seen("absent"), seen("present")] });
    expect<unknown>(await again(), "a later look found the merge").toStrictEqual(stays);
    await attempts({ attempts: [{ request: { stepId: "merge" } }], observations: [seen("absent")] });
    const ended = (status: string, reason: string) =>
      asOwner("update public.items_projection set status=$1,end_reason=$2 where item_id='item-one-1'", [
        status,
        reason,
      ]);
    for (const reason of [
      "rejected",
      "runtime_revoked:rejected",
      "direction_declined",
      "answer_unreadable",
      "workflow_gone",
      "workflow_gone_while_shipping:ship",
      "workflow_end_unproven",
      "protected_value_shown",
      "spend_limit",
      "spend_unknown",
    ]) {
      await ended("failed", reason);
      expect<unknown>(await again(), reason).toStrictEqual(stays);
    }
    for (const status of ["cancelled", "closed", "running"]) {
      await ended(status, "end");
      expect<unknown>(await again(), status).toStrictEqual(stays);
    }
    await ended("failed", "base_clash:package.json");

    // The owner's cancel of the only run ends the item as failed.
    await asOwner(
      `insert into public.outbox select (jsonb_populate_record(o,jsonb_build_object('id',gen_random_uuid(),
       'dedupe_key','cancel','contract','urn:factory:pipeline:OwnerCommand:1','delivery_outcome','applied',
       'payload','{"variant":"cancel","runId":"run"}'::jsonb))).*
     from public.outbox o where dedupe_key=$1`,
      [intakeId],
    );
    expect<unknown>(await again(), "cancelled").toStrictEqual(stays);
    await asOwner("delete from public.outbox where dedupe_key='cancel'");

    await asOwner(
      `insert into public.tracker_updates values
     ($1,'item-one-1',$2,'unstarted','started','todo','confirmed',null,1,1)`,
      [projectId, intakeId],
    );
    expect<unknown>(await auto(), "the ticket was read before the factory's own change").toStrictEqual(
      refused("ticket_changed"),
    );
    const clashed = () => readTogether(context, (read) => read.clashedTickets("tracker"));
    expect([...(await clashed())]).toStrictEqual(["one"]);
    const [a, b] = await race(again, again);
    if (a.variant !== "applied") expect.unreachable();
    if (a.resultingRef.id !== "item-one-2") expect.unreachable();
    // Its next try is at work, so nothing waits any more.
    expect([...(await clashed())]).toStrictEqual([]);
    if ((b.variant === "refused" && b.reason) !== "earlier_try") expect.unreachable();
    const before = (itemId: string) => readTogether(context, (read) => read.tryBefore(itemId));
    expect(await before("item-one-1")).toBe(null);
    expect(await before("item-one-2")).toMatchObject({
      itemId: "item-one-1",
      status: "failed",
      endReason: "base_clash:package.json",
      ticket: { objective: { text: "Quoted ticket" } },
    });

    await recordAdmission(context, a.resultingRef.provenanceRef, {
      variant: "dismissed",
      reason: "source_update_failed",
    });
    const third = await again();
    if (third.variant !== "applied") expect.unreachable();
    if (third.resultingRef.id !== "item-one-3") expect.unreachable();
    // The second one never had an item.
    expect(await before("item-one-3")).toMatchObject({ itemId: "item-one-1", status: "failed" });
    await ends(3, "scan_failed");
    expect<unknown>(await again()).toStrictEqual({
      ...refused("earlier_try"),
      itemId: "item-one-3",
      intakeId: third.resultingRef.provenanceRef,
    });

    const other = await auto("two");
    if (other.variant !== "applied") expect.unreachable();
    await asOwner(
      `insert into public.items_projection values
     ($1,'item-two-1',$2,'failed',0,'{"variant":"stable"}',null,'[]',4,'end','workflow_failed')`,
      [projectId, workType],
    );
    await asOwner(
      `insert into public.research_directions
     select project_id,'item-two-1','last','result','decline',command_key from public.command_receipts limit 1`,
    );
    const declined = await auto("two");
    if ((declined.variant === "refused" && declined.reason) !== "earlier_try") expect.unreachable();
  });

  // Why: each update of the factory cancels the open tickets, which must cost them neither a try nor their finished change.
  it("a cancelled try takes neither an automatic try nor the finished change from its ticket", async () => {
    const { enable, auto, manual, asOwner, context, projectId } = project;
    await enable();
    const start = async (id: string, n: number) => {
      const { resultingRef } = await manual(id, `start-${id}-${n}`);
      if (!resultingRef) expect.unreachable();
      expect(resultingRef.id).toBe(`item-${id}-${n}`);
      return resultingRef.provenanceRef;
    };
    const ends = (item: string, status: string, reason: string) =>
      asOwner(
        `insert into public.items_projection values
       ($1,$2,$3,$4,0,'{"variant":"stable"}',null,'[]',4,'end',$5)`,
        [projectId, item, workType, status, reason],
      );
    const next = async (id: string) => {
      const answer = await auto(id);
      return answer.variant === "applied" ? answer.resultingRef.id : answer.reason;
    };
    const before = (item: string) => readTogether(context, (read) => read.tryBefore(item));

    for (const n of [1, 2]) {
      await start("two", n);
      await ends(`item-two-${n}`, "cancelled", "cancelled");
    }
    await start("two", 3);
    expect(await before("item-two-3")).toBe(null);
    await ends("item-two-3", "failed", "base_clash:package.json");
    expect(await next("two")).toBe("item-two-4");
    await ends("item-two-4", "failed", "scan_failed");

    await start("one", 1);
    await ends("item-one-1", "failed", "base_clash:package.json");
    await start("one", 2);
    await ends("item-one-2", "cancelled", "cancelled");
    expect(await next("one"), "only a person goes on after a cancelled try").toBe("earlier_try");
    const notFetched = await start("one", 3);
    const clash = { itemId: "item-one-1", status: "failed", endReason: "base_clash:package.json" };
    expect(await before("item-one-3")).toMatchObject(clash);
    await recordAdmission(context, notFetched, { variant: "dismissed", reason: "source_update_failed" });
    expect(await next("one")).toBe("item-one-4");
    expect(await before("item-one-4")).toMatchObject(clash);
    await ends("item-one-4", "failed", "scan_failed");
    expect(await next("one"), "three tries that weren't cancelled").toBe("earlier_try");
    await start("one", 5);
    expect(await before("item-one-5")).toMatchObject({ itemId: "item-one-4", endReason: "scan_failed" });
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
    const { enable, auto, gate, waiting, projectId } = project;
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
    expect<unknown>(await dependent()).toStrictEqual(refused("blocker_open"));
    await asOwner(
      `insert into public.items_projection values
    ($1,'item-one-1',$2,'closed',0,'{"variant":"stable"}',null,'[]',4,'end')`,
      [projectId, workType],
    );
    await asOwner(
      `insert into public.stage_turns values
    ($1,'item-one-1','stage','agent',1,false,true,now(),'claim',now(),null)`,
      [projectId],
    );
    expect<unknown>(await auto("two")).toStrictEqual(refused("agent_busy"));
    await asOwner("update public.stage_turns set active=false,released_at=now() where item_id='item-one-1'");
    expect<unknown>(await dependent()).toStrictEqual(refused("blocker_unknown"));
    await asOwner(
      `insert into public.tracker_updates values
    ($1,'item-one-1',$2,'completed','todo','done','confirmed',null,1,1)`,
      [projectId, intakeId],
    );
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
    const { enable, auto, automatic, context, projectId, asOwner, race, provenance, drain } = project;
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
    await asOwner("update public.items_projection set status='failed' where item_id=$1", [id]);
    await drain();
    expect(await repair()).toStrictEqual(first);
  });
});
