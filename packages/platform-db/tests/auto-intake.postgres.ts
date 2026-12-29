import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { type TestContext, test } from "node:test";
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
import { clean, openOwner, openProject, repairObjectiveLabels, untrusted } from "./live-run.ts";

const account = { provider: "claude", providerAccountRef: "host-login" };
const setupDigest = digest("setup");
const workType = "ticket_without_validation";
const refused = (reason: string) => ({ variant: "refused", reason });

async function setup(t: TestContext) {
  const project = await openProject(t);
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
  t.after(() => gate.end());
  await gate.query(`set app.project_id='${projectId}'`);
  async function waiting(count: number) {
    const sql = `with recursive behind(pid) as (select pg_backend_pid() union
      select l.pid from pg_locks l join behind b on b.pid=any(pg_blocking_pids(l.pid)) where not l.granted)
      select count(*)::int-1 as n from behind`;
    for (let i = 0; (await gate.query(sql)).rows[0]?.n !== count; i++) {
      assert.ok(i < 300, "Expected competing transactions");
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

test("only a service outside a client connection can start automatically", async (t) => {
  const { enable, db, projectId, owner, openAsClient, automatic } = await setup(t);
  await enable();
  const human = await db.resolveScope(owner.actor, projectId);
  assert.ok(human.ok);
  for (const context of [owner.context, human.value, await openAsClient()])
    await assert.rejects(submitIntake(context, automatic()), StorageRefusal);
});

test("automatic starts are off by default and a stale setup leaves the ticket free", async (t) => {
  const { context, auto, enable, projectId, asOwner } = await setup(t);
  assert.deepEqual(await readAdmission(context), {
    mode: "manual",
    maxOpen: 1,
    revision: 0,
    draining: false,
    activeItemIds: [],
  });
  assert.deepEqual(await auto(), refused("manual_mode"));
  await enable();
  assert.deepEqual(await auto("one", [], digest("old")), refused("project_changed"));
  const admission = await auto();
  assert.equal(admission.variant, "applied");
  const intake = await readItemIntake(context, "item-one-1");
  assert.equal(intake?.ticket.automaticRevision, 1);
  assert.equal(intake?.record.intakeId, `intake-auto-${digest([projectId, "tracker", "one"]).slice(7)}`);
  assert.deepEqual(await asOwner("select command_id from public.command_receipts"), [{ command_id: "SetAdmission" }]);
});

test("two automatic callers make one dispatch and even a dismissed first try cannot restart", async (t) => {
  const { enable, race, auto, asOwner, context } = await setup(t);
  await enable();
  const [a, b] = await race(auto, auto);
  assert.equal(a.variant, "applied");
  const intakeId = a.resultingRef.provenanceRef;
  assert.deepEqual(b, { ...refused("earlier_try"), itemId: "item-one-1", intakeId });
  assert.deepEqual(await asOwner("select dedupe_key from public.outbox"), [{ dedupe_key: intakeId }]);
  assert.deepEqual(await auto("two"), refused("agent_busy"));
  await recordAdmission(context, intakeId, { variant: "dismissed", reason: "start_withdrawn" });
  assert.deepEqual(await auto(), b);
  assert.equal((await auto("two")).variant, "applied");
});

// Why: a failure must not need a person, and what a person decided or may already be on main must not be done again.
test("a failed ticket starts again by itself, at most twice, and only if nothing speaks against it", async (t) => {
  const { enable, race, auto, asOwner, context, projectId } = await setup(t);
  await enable();
  const again = () => auto("one", [], setupDigest, 1);
  const first = await auto();
  assert.equal(first.variant, "applied");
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
  assert.deepEqual(await again(), stays, "the change is merged");
  await step({ tag: "denied", applied: "not_applied" });
  const attempts = (body: unknown) =>
    asOwner("update public.operations set body=$1::jsonb where proposal#>>'{scope,itemId}'='item-one-1'", [
      JSON.stringify(body),
    ]);
  await attempts({ attempts: [{ request: { stepId: "merge" }, receipt: {} }] });
  assert.deepEqual(await again(), stays, "the host reported the merge after a probe");
  const seen = (variant: string) => ({ stepId: "merge", result: { variant, authoritative: true } });
  await attempts({ attempts: [], observations: [seen("absent"), seen("present")] });
  assert.deepEqual(await again(), stays, "a later look found the merge");
  await attempts({ attempts: [{ request: { stepId: "merge" } }], observations: [seen("absent")] });
  const ended = (status: string, reason: string) =>
    asOwner("update public.items_projection set status=$1,end_reason=$2 where item_id='item-one-1'", [status, reason]);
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
    assert.deepEqual(await again(), stays, reason);
  }
  for (const status of ["cancelled", "closed", "running"]) {
    await ended(status, "end");
    assert.deepEqual(await again(), stays, status);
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
  assert.deepEqual(await again(), stays, "cancelled");
  await asOwner("delete from public.outbox where dedupe_key='cancel'");

  await asOwner(
    `insert into public.tracker_updates values
     ($1,'item-one-1',$2,'unstarted','started','todo','confirmed',null,1,1)`,
    [projectId, intakeId],
  );
  assert.deepEqual(await auto(), refused("ticket_changed"), "the ticket was read before the factory's own change");
  const clashed = () => readTogether(context, (read) => read.clashedTickets("tracker"));
  assert.deepEqual([...(await clashed())], ["one"]);
  const [a, b] = await race(again, again);
  assert.equal(a.variant, "applied");
  assert.equal(a.resultingRef.id, "item-one-2");
  // Its next try is at work, so nothing waits any more.
  assert.deepEqual([...(await clashed())], []);
  assert.equal(b.variant === "refused" && b.reason, "earlier_try");
  const before = (itemId: string) => readTogether(context, (read) => read.tryBefore(itemId));
  assert.equal(await before("item-one-1"), null);
  assert.partialDeepStrictEqual(await before("item-one-2"), {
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
  assert.equal(third.variant, "applied");
  assert.equal(third.resultingRef.id, "item-one-3");
  // The second one never had an item.
  assert.partialDeepStrictEqual(await before("item-one-3"), { itemId: "item-one-1", status: "failed" });
  await ends(3, "scan_failed");
  assert.deepEqual(await again(), {
    ...refused("earlier_try"),
    itemId: "item-one-3",
    intakeId: third.resultingRef.provenanceRef,
  });

  const other = await auto("two");
  assert.equal(other.variant, "applied");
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
  assert.equal(declined.variant === "refused" && declined.reason, "earlier_try");
});

// Why: each update of the factory cancels the open tickets, which must cost them neither a try nor their finished change.
test("a cancelled try takes neither an automatic try nor the finished change from its ticket", async (t) => {
  const { enable, auto, manual, asOwner, context, projectId } = await setup(t);
  await enable();
  const start = async (id: string, n: number) => {
    const { resultingRef } = await manual(id, `start-${id}-${n}`);
    assert.equal(resultingRef?.id, `item-${id}-${n}`);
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
  assert.equal(await before("item-two-3"), null);
  await ends("item-two-3", "failed", "base_clash:package.json");
  assert.equal(await next("two"), "item-two-4");
  await ends("item-two-4", "failed", "scan_failed");

  await start("one", 1);
  await ends("item-one-1", "failed", "base_clash:package.json");
  await start("one", 2);
  await ends("item-one-2", "cancelled", "cancelled");
  assert.equal(await next("one"), "earlier_try", "only a person goes on after a cancelled try");
  const notFetched = await start("one", 3);
  const clash = { itemId: "item-one-1", status: "failed", endReason: "base_clash:package.json" };
  assert.partialDeepStrictEqual(await before("item-one-3"), clash);
  await recordAdmission(context, notFetched, { variant: "dismissed", reason: "source_update_failed" });
  assert.equal(await next("one"), "item-one-4");
  assert.partialDeepStrictEqual(await before("item-one-4"), clash);
  await ends("item-one-4", "failed", "scan_failed");
  assert.equal(await next("one"), "earlier_try", "three tries that weren't cancelled");
  await start("one", 5);
  assert.partialDeepStrictEqual(await before("item-one-5"), { itemId: "item-one-4", endReason: "scan_failed" });
});

for (const first of ["owner", "automatic"]) {
  test(`one try and the same owner receipt when ${first} wins the start lock`, async (t) => {
    const { enable, race, auto, manual, asOwner } = await setup(t);
    await enable();
    const [receipt, result] =
      first === "owner" ? await race(manual, auto) : await race(auto, manual).then(([a, b]) => [b, a] as const);
    assert.equal(receipt.resultingRef?.kind, first === "owner" ? "item" : "running_item");
    assert.equal(receipt.resultingRef?.id, "item-one-1");
    assert.deepEqual(await manual(), receipt);
    assert.equal(result.variant, first === "owner" ? "refused" : "applied");
    if (result.variant === "refused") assert.equal(result.reason, "earlier_try");
    assert.deepEqual(await asOwner("select try_number from public.intakes where try_number is not null"), [
      { try_number: 1 },
    ]);
    assert.deepEqual(await asOwner("select target_ref from public.outbox"), [{ target_ref: "item-one-1" }]);
  });
}

for (const other of ["automatic", "owner"]) {
  test(`an automatic start races the ${other} for two places, and draining keeps both`, async (t) => {
    const { context, enable, auto, manual, race, drain, asOwner } = await setup(t);
    await enable(other === "owner" ? 2 : 3);
    const places = () => readTogether(context, (read) => read.automaticPlaces());
    assert.equal(await places(), 2);
    const [first, second] = await race(
      () =>
        other === "owner" ? manual().then((receipt) => receipt.disposition) : auto().then((answer) => answer.variant),
      () => auto("two"),
    );
    assert.equal(first, "applied");
    assert.equal(second.variant, "applied");
    assert.equal(await places(), 0);
    assert.deepEqual(await auto("three"), refused("agent_busy"));
    assert.deepEqual(await asOwner("select target_ref from public.outbox order by target_ref"), [
      { target_ref: "item-one-1" },
      { target_ref: "item-two-1" },
    ]);
    if (other === "owner") assert.equal((await manual("full")).disposition, "declined");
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
    assert.equal(admission.draining, true);
    assert.deepEqual(admission.activeItemIds.toSorted(), ["item-one-1", "item-two-1"]);
    assert.equal((await manual("three")).disposition, "declined");
    assert.deepEqual(await auto("three"), refused("admission_draining"));
    await asOwner("update public.items_projection set status='closed'");
    await asOwner("update public.stage_turns set active=false,released_at=now() where item_id='item-one-1'");
    assert.deepEqual((await readAdmission(context)).activeItemIds, ["item-two-1"]);
    assert.equal(await places(), 0);
    await asOwner("update public.stage_turns set active=false,released_at=now() where item_id='item-two-1'");
    assert.deepEqual((await readAdmission(context)).activeItemIds, []);
    assert.deepEqual(await auto("three"), refused("admission_draining"));
  });
}

test("a pending ticket with its first agent claim occupies just one place", async (t) => {
  const { enable, auto, projectId, asOwner, context } = await setup(t);
  await enable(2);
  assert.equal((await auto()).variant, "applied");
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
  assert.equal(await readTogether(context, (read) => read.automaticPlaces()), 1);
  assert.equal((await auto("two")).variant, "applied");
  assert.deepEqual(await auto("three"), refused("agent_busy"));
});

test("a drain that wins the start lock excludes a waiting automatic caller", async (t) => {
  const { enable, race, drain, auto, context } = await setup(t);
  await enable();
  const [, result] = await race(drain, auto);
  assert.deepEqual(result, refused("admission_draining"));
  assert.deepEqual((await readAdmission(context)).activeItemIds, []);
});

test("a project stop ahead of an automatic caller closes the project before admission", async (t) => {
  const { enable, race, auto, context, projectId, options, owner, command, gate, asOwner } = await setup(t);
  await enable();
  const password = process.env.FACTORY_MIGRATOR_PASSWORD;
  assert.ok(password);
  const directory = openDirectory({ ...options, password: { revealText: () => password } });
  t.after(() => directory.close());
  // Only who owns the installation too may stop a project.
  const instance = "00000000-0000-4000-8000-000000000000";
  const key = digest({ ...owner.actor }).slice(7);
  await gate.query("insert into public.projects values ($1,3,2,1) on conflict do nothing", [instance]);
  const grant = "insert into public.project_grants values (decode($1,'hex'),$2,1,1,1) on conflict do nothing";
  // The other tests share this owner and database.
  if ((await gate.query(grant, [key, instance])).rowCount)
    t.after(() =>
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
  assert.equal(stopped.disposition, "applied");
  assert.deepEqual(result, refused("project_suspended"));
  assert.deepEqual((await readAdmission(context)).activeItemIds, []);
});

test("the first account limit during selection wins even when there was no account row", async (t) => {
  const { enable, auto, gate, waiting, projectId } = await setup(t);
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
  assert.deepEqual(await result, refused("quota_limited"));
});

async function inDelivery(t: TestContext, maxOpen: number) {
  const project = await setup(t);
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

test("an automatic start waits for a return from delivery to the agent", async (t) => {
  const { auto, gate, waiting, projectId } = await inDelivery(t, 3);
  assert.equal((await auto("other")).variant, "applied");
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
  assert.deepEqual(await result, refused("agent_busy"));
});

test("with four agents and five open places, two agents and one delivery leave two places", async (t) => {
  const { auto, context } = await inDelivery(t, 5);
  await recordCapacityPool(context, {
    ...account,
    poolId: "main",
    profileId: "main",
    hostId: "local",
    totalSlots: 4,
    updatedAt: new Date().toISOString(),
  });
  assert.equal((await auto("two")).variant, "applied");
  assert.equal((await auto("three")).variant, "applied");
  assert.equal(await readTogether(context, (read) => read.automaticPlaces()), 2);
  assert.equal((await auto("four")).variant, "applied");
  assert.equal((await auto("five")).variant, "applied");
  assert.deepEqual(await auto("six"), refused("agent_busy"));
});

test("delivery frees the agent but still occupies a place", async (t) => {
  const { auto, asOwner } = await inDelivery(t, 1);
  assert.deepEqual(await auto("two"), refused("open_item:item-one-1"));
  await asOwner("update public.admission_policy set max_open=2,revision=revision+1");
  assert.equal((await auto("two")).variant, "applied");
});

// A dependency still needs its predecessor, even while unrelated tickets may start.
test("automatic starts respect a waiting predecessor and its request to go on", async (t) => {
  const { context, projectId, asOwner, auto } = await inDelivery(t, 1);
  const stage = { itemId: "item-one-1", traversalId: "stage" };
  await asOwner(`update public.items_projection set route='[{"stageId":"publish","traversalId":"stage"}]'`);
  await asOwner("insert into public.operations values ($1,'pr','pr','digest',$2,'complete','digest','{}')", [
    projectId,
    JSON.stringify({ scope: stage, effectClass: "open_pr" }),
  ]);
  assert.equal((await startDeliveryWait(context, { ...stage, publication: "pr" })).variant, "waiting");
  assert.deepEqual(await auto("two", ["one"]), refused("blocker_open"));
  const second = await auto("two");
  assert.equal(second.variant, "applied");
  assert.equal(await endDeliveryWait(context, stage), "waiting");
  await recordAdmission(context, second.resultingRef.provenanceRef, {
    variant: "dismissed",
    reason: "source_update_failed",
  });
  assert.equal((await auto("three")).variant, "refused");
  assert.equal((await startDeliveryWait(context, { ...stage, publication: "pr" })).variant, "waiting");
  assert.equal((await auto("three")).variant, "applied");
});

test("a retained agent blocks new work and a local dependency needs confirmed completion", async (t) => {
  const { auto, enable, manual, asOwner, projectId, context } = await setup(t);
  await enable();
  const intakeId = (await manual()).resultingRef?.provenanceRef;
  assert.ok(intakeId);
  await recordAdmission(context, intakeId, { variant: "admitted", repository: "repo", baseRevision: "base" });
  const dependent = () => auto("two", ["one"]);
  assert.deepEqual(await dependent(), refused("blocker_open"));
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
  assert.deepEqual(await auto("two"), refused("agent_busy"));
  await asOwner("update public.stage_turns set active=false,released_at=now() where item_id='item-one-1'");
  assert.deepEqual(await dependent(), refused("blocker_unknown"));
  await asOwner(
    `insert into public.tracker_updates values
    ($1,'item-one-1',$2,'completed','todo','done','confirmed',null,1,1)`,
    [projectId, intakeId],
  );
  assert.equal((await dependent()).variant, "applied");
});

// Why: the factory never completes such a ticket itself. Without this its dependents could only be started by hand.
for (const status of ["failed", "cancelled"])
  test(`a dependency whose last try was ${status} needs only the tracker's proof`, async (t) => {
    const { auto, enable, manual, asOwner, projectId, context } = await setup(t);
    await enable();
    const intakeId = (await manual()).resultingRef?.provenanceRef;
    assert.ok(intakeId);
    await recordAdmission(context, intakeId, { variant: "admitted", repository: "repo", baseRevision: "base" });
    await asOwner(
      `insert into public.items_projection values
      ($1,'item-one-1',$2,$3,0,'{"variant":"stable"}',null,'[]',4,'end')`,
      [projectId, workType, status],
    );
    assert.equal((await auto("two", ["one"])).variant, "applied");
  });

test("one concurrent repair at capacity takes the next agent turn while dependents stay blocked", async (t) => {
  const { enable, auto, automatic, context, projectId, asOwner, race, provenance, drain } = await setup(t);
  await enable(1);
  const itemId = "item-one-1";
  assert.ok(validateItemId(itemId));
  const admitted = await submitIntake(context, {
    ...automatic(),
    build: () => ({ ok: true, value: { kind: "start", projectId, itemId } }),
  });
  assert.equal(admitted.variant, "applied");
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
  assert.ok(validateAcceptedRevision(revision));
  assert.ok(validateGateAssessment(assessment));
  const input = { ...scope, revisionRef: revision.revisionRef };
  assert.deepEqual(await readRepairSource(context, input), refused("ineligible"));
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
  assert.equal(filler.variant, "applied");
  const [first, second] = await race(repair, repair);
  assert.deepEqual(first, second);
  assert.equal(first.variant, "started");
  const id = first.repairItemId;
  assert.equal(id, `repair-${digest([projectId, revision.target.revision, 42]).slice(7)}`);
  assert.deepEqual(await asOwner("select target_ref from public.outbox where target_ref=$1", [id]), [
    { target_ref: id },
  ]);
  assert.deepEqual(new Set((await readAdmission(context)).activeItemIds), new Set([itemId, "item-filler-1", id]));
  await recordAdmission(context, filler.resultingRef.provenanceRef, {
    variant: "dismissed",
    reason: "source_update_failed",
  });
  assert.equal((await readTogether(context, (read) => read.repairWaits([itemId]))).get(itemId), "main_repair:unit");
  assert.deepEqual(await auto("blocked", ["one"]), refused("blocker_open"));
  assert.equal((await auto("other")).variant, "refused");
  const intake = await readItemIntake(context, id);
  assert.ok(intake);
  assert.equal(intake.ticket.tracker, undefined);
  assert.deepEqual(intake.ticket.objective.labels.uSources, ["one", digest(["check", revision.target])]);
  assert.equal(withheld({ checks: [] }, intake.ticket.objective.labels), false);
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
  assert.equal(
    await takeStageTurn(context, { itemId: "earlier", traversalId: "queued", claimId: "ordinary" }),
    "waiting",
  );
  assert.equal(await takeStageTurn(context, { itemId: id, traversalId: "fix", claimId: "first" }), "granted");
  await asOwner("update public.items_projection set status='failed' where item_id=$1", [id]);
  await drain();
  assert.deepEqual(await repair(), first);
});
