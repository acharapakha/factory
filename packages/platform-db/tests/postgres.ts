import assert from "node:assert/strict";
import { AsyncResource } from "node:async_hooks";
import { fork, spawnSync } from "node:child_process";
import { once } from "node:events";
import { createServer, connect as dial } from "node:net";
import { type TestContext, test } from "node:test";
import { setTimeout } from "node:timers/promises";
import type {
  AssemblyRequest,
  Fence,
  LogicalTurn,
  ReviewAnswer,
  SessionAssembly,
  TurnCommit,
} from "@acharapakha/factory-contracts";
import {
  type ActorRef,
  type Citation,
  type ItemLink,
  OWNER_CHANNELS,
  type SettingsSnapshotResult,
  type TransitionRecordRequest,
  validateItemId,
  validateProjectId,
  validateRunId,
} from "@acharapakha/factory-contracts";
import { digest, digestBytes } from "@acharapakha/factory-contracts/digest";
import {
  addWaitForEdge,
  aFence,
  aLogicalTurn,
  aProjectPair,
  aTurnCommit,
  testChannelRules as channelRules,
  resolveTestSettings,
  testRunRules as runRules,
} from "@acharapakha/factory-testkit";
import { Client, DatabaseError } from "pg";
// These three files are private. The boundary check admits them for this proof file alone.
import { openAdmin } from "../src/admin.ts";
import { installBefore, openStore, recordActivityWith, TransactionError, type Tx } from "../src/bindings.ts";
import * as session from "../src/index.ts";
import {
  type Artifact,
  acceptCommand,
  admitCapacitySlot,
  type LedgerEntry,
  listCitations,
  listPositions,
  listStageTurns,
  openRepositories,
  type ProjectContext,
  ProvisionError,
  readCapacityPools,
  readIntake,
  readItem,
  readItemIntake,
  readItemManifest,
  readiness,
  readLedger,
  readProjectSetup,
  readQuotaAccount,
  readReceipt,
  readRuntimeProfile,
  readSettingsLayer,
  readStageOutputs,
  readStageRuntime,
  readWork,
  recordActivity,
  recordAdmission,
  recordCapacityPool,
  recordCitation,
  recordItemManifest,
  recordItemTransition,
  recordQuotaActivity,
  recordRuntimeRelease,
  recordSettingsLayer,
  recordSnapshot,
  recordStageRuntime,
  releaseCapacitySlot,
  revokeRuntimeRelease,
  type SettingsLayerRevision,
  type SnapshotPlacement,
  submitIntake,
  takeStageTurn,
} from "../src/index.ts";
import { type Expansion, migrationPlan } from "../src/migrate.ts";
import { type CheckProjectChange, openDirectory, openSetupRepositories } from "../src/provision.ts";
import { authorities, declareForLiveProofOnly, recordAudit } from "../src/statements.ts";
import { type TurnWrite, write } from "./kill-child.ts";
import { openOwner, openProject, startRun } from "./live-run.ts";
import { rebuildFromLedger } from "./rebuild-items.ts";

const [first, second] = aProjectPair();
const p1 = first.turn.projectId;
const p2 = second.turn.projectId;
const connection = { host: "127.0.0.1", port: Number(process.env.POSTGRES_PORT), database: "factory" };
const password = (role: string) => {
  const value = process.env[`${role.toUpperCase()}_PASSWORD`];
  assert.ok(value);
  return value;
};
const config = { ...connection, password: (role: string) => ({ revealText: () => password(role) }) };
const appConfig = { ...connection, password: config.password("factory_app") };
const tombstone = (args: string) =>
  `create function public.tombstone(${args}) returns boolean language sql security definer set search_path=pg_catalog,pg_temp as 'SELECT false'`;
const namedArgs = "entry_id uuid, project_id uuid";
const laterIndex = "CREATE INDEX outbox_history ON public.outbox USING btree (project_id, published_at)";
const hook = (body: string) =>
  `create or replace function public.note_added() returns trigger language plpgsql security definer set search_path=pg_catalog,pg_temp as $$${body}$$`;
const fixture: Expansion = {
  tables: {
    fixture_attempts: {
      scope: "tenant",
      columns: { project_id: "uuid", run_id: "integer", generation: "integer", attempt_id: "integer" },
      key: ["project_id", "run_id", "generation", "attempt_id"],
    },
    fixture_turns: {
      scope: "tenant",
      columns: { project_id: "uuid", run_id: "integer", generation: "integer", attempt_id: "integer" },
      key: ["project_id", "run_id", "generation", "attempt_id"],
      references: { fixture_attempts: ["project_id", "run_id", "generation", "attempt_id"] },
    },
    notes: { scope: "tenant", columns: { project_id: "uuid", id: "integer" }, key: ["project_id", "id"] },
    protected_rows: { scope: "tenant", columns: { project_id: "uuid", id: "integer" }, key: ["project_id", "id"] },
  },
  sql: [
    laterIndex,
    "grant select(consumer) on public.inbox to factory_app",
    hook("begin return new; end;"),
    "create constraint trigger recorded after insert on public.inbox deferrable initially deferred for each row execute function public.note_added()",
    "grant select,insert on public.fixture_turns to factory_app",
    "grant select,insert on public.notes to factory_app",
    "grant update(project_id) on public.fixture_turns to factory_app",
    "create view public.visible_rows with (security_barrier=true) as select id from public.protected_rows",
    "grant select on public.visible_rows to factory_app",
    tombstone(""),
    tombstone(namedArgs),
    "create function auth.tombstone() returns boolean language sql security definer set search_path=pg_catalog,pg_temp as 'SELECT false'",
    "grant execute on function public.tombstone() to factory_remediation_svc",
  ],
  facts: [
    ["index", "outbox", laterIndex],
    ["grant", "column", "public", "inbox", "consumer", "factory_app", "SELECT"],
    ["routine", "public", "note_added", "", "trigger", "begin return new; end;"],
    ["trigger", "inbox", "recorded", "note_added"],
    ["grant", "table", "public", "fixture_turns", "", "factory_app", "SELECT"],
    ["grant", "table", "public", "fixture_turns", "", "factory_app", "INSERT"],
    ["grant", "table", "public", "notes", "", "factory_app", "SELECT"],
    ["grant", "table", "public", "notes", "", "factory_app", "INSERT"],
    ["grant", "column", "public", "fixture_turns", "project_id", "factory_app", "UPDATE"],
    ["view", "visible_rows", "SELECT id FROM public.protected_rows;"],
    ["grant", "view", "public", "visible_rows", "", "factory_app", "SELECT"],
    ["function", "public", "tombstone", "", "boolean", "SELECT false"],
    ["function", "public", "tombstone", namedArgs, "boolean", "SELECT false"],
    ["function", "auth", "tombstone", "", "boolean", "SELECT false"],
    ["grant", "function", "public", "tombstone", "", "factory_remediation_svc", "EXECUTE"],
  ],
};

const plan = migrationPlan([fixture]);

// The statements callbacks run in these proofs. Several misuse a session in ways no repository may.
const declare = <P extends readonly unknown[]>(text: string) =>
  declareForLiveProofOnly<P, Readonly<Record<string, unknown>>>(text, (row) => row);
const readPositions = declare<[]>("select position from public.fact_feed");
const sql = {
  one: declare<[]>("select 1"),
  scope: declare<[]>("select current_setting('app.project_id',true) as scope"),
  turns: declare<[]>("select project_id from public.fixture_turns"),
  served: declare<[]>("select project_id, pg_backend_pid() as pid from public.fixture_turns"),
  addNote: declare<[project: string, id: number]>("insert into public.notes values ($1,$2)"),
  notes: declare<[from: number, to: number]>("select id from public.notes where id between $1 and $2"),
  fail: declare<[]>("select 1/0"),
  sleep: declare<[]>("select pg_sleep(0.05)"),
  // Nothing but a cancellation ends this statement, which would otherwise sleep for a minute.
  cancelled: declare<[]>("select pg_sleep(60) where pg_cancel_backend(pg_backend_pid())"),
  lock: declare<[]>("select pg_backend_pid() as pid, pg_advisory_lock(7)::text"),
  switchLocal: declare<[value: string]>("select set_config('app.project_id',$1,true)"),
  switchSession: declare<[value: string]>("select set_config('app.project_id',$1,false)"),
  updateSetting: declare<[value: string]>("update pg_settings set setting=$1 where name='lock_timeout'"),
};

// The real entry must serialize installs and leave the original record untouched on replay.
test("fresh install and reboot through the app and service logins", async (t) => {
  const gate = readiness("factory_app");
  t.after(() => gate.close());
  assert.equal(await gate.selfCheck(appConfig), false);
  const run = (...args: string[]) =>
    spawnSync(process.execPath, ["apps/migrate/src/main.ts", ...args], { encoding: "utf8" });
  const check = () => {
    const { status, stdout, stderr } = run("check");
    return { status, stdout, stderr };
  };
  const stopped = { status: 1, stdout: "", stderr: "Database check stopped.\n" };
  const client = await login("factory_migrator");
  t.after(() => client.end());
  assert.deepEqual(check(), stopped);
  const verification = run("verify");
  assert.equal(verification.status, 1);
  assert.equal(verification.stderr, "Database verification stopped.\n");
  assert.deepEqual((await client.query("select to_regclass('public.schema_migrations') as history")).rows, [
    { history: null },
  ]);
  // An existing pool must survive the upgrade without acquiring a made-up quota reading.
  assert.equal(await installBefore("quota_accounts", config), "ready");
  assert.equal((await client.query("select to_regclass('public.quota_accounts') as quota")).rows[0]?.quota, null);
  const project = await freshProjects(t, "quota-upgrade");
  const { owner, ctx, other } = project;
  const pool = await recordCapacityPool(ctx, {
    ...subscription,
    poolId: "pool",
    profileId: "profile",
    hostId: "host",
    totalSlots: 1,
    updatedAt: measured,
  });
  // The old schema has stage outputs but no record of claims.
  assert.equal((await client.query("select to_regclass('public.stage_turns') as turns")).rows[0]?.turns, null);
  await owner.query(`set app.project_id='${ctx.projectId}'`);
  await owner.query(
    `insert into public.items_projection values
     ($1,'same','task','closed',0,'{"variant":"stable"}',null,'[{"stageId":"write","traversalId":"old"}]',4,'end')`,
    [ctx.projectId],
  );
  await recordActivity(ctx, activity, async (ops) => ({
    result: true,
    artifacts: [{ ...artifact, labelCursor: await ops.labelCursor() }],
  }));
  await owner.query("insert into public.stage_outputs values ($1,'same','old','code','proof',null)", [ctx.projectId]);
  const item = stageItem(project, "same");
  const ended = await readItem(ctx, "same");
  assert.equal(ended?.status, "closed");
  // An old turn needs no backfill and must keep its history across the expansion.
  assert.equal(await installBefore("delivery_waits", config), "ready");
  await owner.query(
    "insert into public.stage_turns values ($1,'same','prior','delivery',1,false,false,now(),'claim',now(),now())",
    [ctx.projectId],
  );
  assert.equal(run().status, 0);
  assert.deepEqual((await owner.query("select traversal_id,claim_id from public.stage_turns")).rows, [
    { traversal_id: "prior", claim_id: "claim" },
  ]);
  assert.deepEqual((await owner.query("select * from public.delivery_waits")).rows, []);
  assert.deepEqual(await readCapacityPools(ctx, "profile"), [pool]);
  assert.equal(await readQuotaAccount(ctx, subscription), undefined);
  assert.deepEqual(await readItem(ctx, "same"), ended);
  assert.deepEqual(await readStageOutputs(ctx, "same"), [
    { outputId: "code", outputRef: "proof", traversalId: "old", headRevision: null },
  ]);
  assert.deepEqual(await listStageTurns(ctx, "agent"), []);
  assert.deepEqual(await listStageTurns(ctx, "delivery"), []);
  await assert.rejects(item.take("old", "late"), { code: "stale_revision" });
  // Model rework that discarded the old route. Only the output still reserves this traversal ID.
  await owner.query("update public.items_projection set status='running',route='[]' where item_id='same'");
  await assert.rejects(item.enter(5, "old", "agent"), /Invalid traversal/);
  for (const table of [
    "stage_turns",
    "stage_outputs",
    "items_projection",
    "artifacts",
    "content_nodes",
    "provenance_records",
    "activity_results",
  ])
    await owner.query(`delete from public.${table} where project_id=$1`, [ctx.projectId]);
  // The inventory below counts every project.
  for (const { projectId } of [ctx, other]) {
    await owner.query(`set app.project_id='${projectId}'`);
    await owner.query("delete from public.capacity_pools where project_id=$1", [projectId]);
    await owner.query("delete from public.label_heads where project_id=$1", [projectId]);
    await owner.query("delete from public.project_grants where target_project_id=$1", [projectId]);
    await owner.query("delete from public.projects where id=$1", [projectId]);
  }
  assert.equal(await gate.selfCheck(appConfig), true);
  const history = async () => (await client.query("select xmin::text,* from public.schema_migrations")).rows;
  const before = await history();
  assert.equal(before.length, migrationPlan().checksums.length);
  assert.deepEqual(check(), { status: 0, stdout: "ready\n", stderr: "" });
  // The candidate adds the fixture. Even a compatible expansion must leave the running build usable.
  const { wire, at } = await relay(t);
  assert.equal(await plan.check({ ...config, port: at.port }), "expand");
  assert.match(wire.sent, /begin isolation level repeatable read read only.*from public.schema_migrations/s);
  assert.equal(await gate.selfCheck(appConfig), true);
  assert.equal(run("verify").status, 0);
  assert.equal(await plan.verify(config), "stopped");
  assert.equal(await plan.inventory(config), "expand");
  assert.deepEqual(await plan.directory(config), { state: "expand", projects: [] });
  assert.deepEqual(await history(), before);
  assert.equal(run().status, 0);
  assert.deepEqual(await history(), before);
  // The owner goes back to an earlier version after an update, and has to read what to do.
  await client.query(
    "insert into public.schema_migrations(sequence,checksum,phase,reader_min,reader_max,status) values($1,sha256('newer'::bytea),1,1,1,1)",
    [before.length + 1],
  );
  const newer = await history();
  assert.deepEqual(check(), {
    ...stopped,
    stderr: "Database check stopped. The database schema is newer than this build.\n",
  });
  const older = run();
  assert.deepEqual(
    [older.status, older.stdout, older.stderr],
    [
      1,
      "",
      "Migration stopped. This version of the factory is older than its database and can't use it. Nothing in the database was changed. Start the newer version again, or restore the copy of the database from before the update.\n",
    ],
  );
  assert.deepEqual(await history(), newer);
  assert.equal(run("verify").status, 1);
  const incompatible = run("inventory");
  assert.deepEqual(
    [incompatible.status, incompatible.stdout, incompatible.stderr],
    [1, "", "Database inventory stopped. The database schema is newer than this build.\n"],
  );
  await client.query("delete from public.schema_migrations where sequence=$1", [newer.length]);
  await client.query("delete from public.schema_migrations where sequence=$1", [before.length]);
  // A shorter history alone looks compatible, but its catalog still has the last step.
  assert.deepEqual(check(), stopped);
  const behind = run("inventory");
  assert.deepEqual(
    [behind.status, behind.stdout, behind.stderr],
    [1, "", "Database inventory stopped. The database schema is older than this build.\n"],
  );
  await client.query("insert into public.schema_migrations values ($1,$2,1,1,1,1)", [
    before.length,
    before.find((row) => row.sequence === before.length)?.checksum,
  ]);
  await client.query("update public.schema_migrations set checksum=sha256('wrong'::bytea)");
  assert.deepEqual(check(), stopped);
  assert.equal(await plan.check(config), "stopped");
  assert.equal(run("verify").status, 1);
  assert.equal(run().status, 1);
  assert.equal(await gate.selfCheck(appConfig), false);
  for (const row of before)
    await client.query("update public.schema_migrations set checksum=$1 where sequence=$2", [
      row.checksum,
      row.sequence,
    ]);
  await t.test(
    "maintenance inventory separates projects and keeps outstanding work after an item ends",
    inventoryProof,
  );
  assert.deepEqual(await Promise.all([plan.run(config), plan.run(config)]), ["ready", "ready"]);
  assert.equal(await migrationPlan([]).run(config), "RECOVERY_PLAN_REQUIRED");
  assert.equal(
    await plan.verify({
      ...config,
      password(role) {
        assert.equal(role, "factory_migrator");
        return config.password(role);
      },
    }),
    "ready",
  );
});

async function login(user: string) {
  const client = new Client({ ...connection, user, password: password(user) });
  await client.connect();
  return client;
}

// The directory has no grants here. A fresh start and the effects of earlier work must still be visible.
async function inventoryProof(t: TestContext) {
  const installed = migrationPlan();
  const inventory = () => spawnSync(process.execPath, ["apps/migrate/src/main.ts", "inventory"], { encoding: "utf8" });
  const owner = await login("factory_migrator");
  t.after(() => owner.end());
  const a = "61f60128-5e4d-4146-850e-000000000001";
  const b = "61f60128-5e4d-4146-850e-000000000002";
  const c = "61f60128-5e4d-4146-850e-000000000003";
  const start = "urn:factory:pipeline:BoundIntakeSignal:1";
  await owner.query("insert into public.projects values ($1,1,2,1),($2,2,3,1)", [a, b]);
  await owner.query(`set app.project_id='${a}'`);
  await owner.query(
    `insert into public.intakes values
      ($1,'fresh','source','one',1,'ticket','task','{"disposition":"observed"}','{"text":"private"}',null,null,now()),
      ($1,'other','source','two',1,'lost','task','{"disposition":"observed"}','{}',null,null,now()),
      ($1,'dismissed','source','three',1,'old','task','{"disposition":"dismissed"}','{}',null,null,now()),
      ($1,'duplicate','source','one',null,'ticket','task','{"disposition":"observed"}','{}',null,null,now())`,
    [a],
  );
  await owner.query(
    `insert into public.outbox(project_id,id,kind,dedupe_key,target_ref,contract,payload,state,created_at,next_try,attempt_count,delivery_outcome)
     values ($1,$1,1,'fresh','ticket',$3,'{"private":true}',1,now(),now(),0,null),
            ($1,$2,1,'other','lost',$3,'{}',3,now(),now(),1,'retry_exhausted')`,
    [a, b, start],
  );
  await owner.query(
    `insert into public.outbox(project_id,id,kind,dedupe_key,topic,event_id,state,created_at,next_try,attempt_count,claim_id,claim_until)
     values ($1,$2,2,'wake','topic','event',1,now(),now(),1,$1,now()+interval '1 minute')`,
    [a, c],
  );
  await owner.query(`set app.project_id='${b}'`);
  await owner.query(
    `insert into public.items_projection values
       ($1,'ticket','task','closed',0,'{}',null,'[]',8,'end'),
       ($1,'turn','task','closed',0,'{}',null,'[]',8,'end'),
       ($1,'active','task','delivered',0,'{}',null,'[]',4,'merged')`,
    [b],
  );
  await owner.query("insert into public.attempts values ($1,'run',1,'attempt'),($1,'over',1,'previous')", [b]);
  await owner.query(
    `insert into public.run_fences values
      ($1,'new',0,null,'none','new_attempt',false,'{"tag":"requested","runId":"new"}',0),
      ($1,'run',1,'attempt','attempt','new_attempt',false,'{"tag":"recovering","runId":"run"}',3),
      ($1,'over',0,null,'none','stop',true,'{"tag":"cancelled","runId":"over"}',2)`,
    [b],
  );
  await owner.query(
    `insert into public.runs values ($1,'run','ticket','stage','assignment','provider',null),
      ($1,'over','ticket','stage','ended','provider',null)`,
    [b],
  );
  await owner.query("insert into public.turns values ($1,'ended',2,'over',1,'previous','[]',true)", [b]);
  await owner.query(
    `insert into public.approvals(project_id,approval_id,item_id,scope,binding_digest,state,opened_at,changed_at)
      values ($1,'open','ticket','{}','digest','approved',1,2),($1,'used','ticket','{}','digest','consumed',1,3),
        ($1,'waiting','ticket','{}','digest','pending',1,1),($1,'future','ticket','{}','digest','new_state',1,1)`,
    [b],
  );
  // Each row has a single reason to appear, or none. A final operation can still have an unsettled step.
  const cases: [
    operationId: string,
    state: string,
    tag: string | null,
    expected: (string | null)[] | null,
    extra?: "unknown" | "reserved",
  ][] = [
    ["a", "planned", "proposed", []],
    ["b", "in_progress", "authorized", []],
    ["c", "needs_owner", "denied", []],
    ["d", "compensating", "verified", []],
    ["e", "complete", "dispatching", ["dispatching"]],
    ["f", "complete", "observed", ["observed"]],
    ["g", "complete", "uncertain", ["uncertain"]],
    ["h", "complete", "reconciling", ["reconciling"]],
    ["i", "complete", "needs_owner", ["needs_owner"]],
    ["j", "complete", "new_tag", ["new_tag"]],
    ["k", "complete", null, [null]],
    ["l", "abandoned", "abandoned", ["abandoned"], "unknown"],
    ["m", "abandoned", "abandoned", ["abandoned"], "reserved"],
    ["n", "complete", "verified", null, "unknown"],
    ["o", "refused", "denied", null],
    ["p", "compensated", "verified", null],
    ["q", "superseded_by_route", "authorized", null],
    ["r", "abandoned", "abandoned", null],
  ];
  for (const [operationId, state, tag, , extra] of cases) {
    await owner.query(
      `insert into public.operations values
        ($1,$2,$2,'digest','{"scope":{"itemId":"ticket"}}',$3,'binding','{"private":true}')`,
      [b, operationId, state],
    );
    await owner.query("insert into public.steps values ($1,$2,'push',0,'{}',$3)", [
      b,
      operationId,
      { tag: tag ?? undefined, applied: extra === "unknown" ? "unknown" : "not_applied" },
    ]);
    if (extra === "reserved")
      await owner.query("insert into public.step_invocations values ($1,'open','digest',$2,'push','reserved','call')", [
        b,
        operationId,
      ]);
  }
  await owner.query(
    `insert into public.human_steps(project_id,step_id,item_id,assignment_id,owner_key,setup,state,waiter,revision,outcome)
     values ($1,'open','active','a',sha256('owner'::bytea),'{}','with_human','waiting',1,null),
            ($1,'ended','ticket','b',sha256('owner'::bytea),'{}','done','done',2,'{}')`,
    [b],
  );
  const pending = {
    projectId: a,
    lifecycle: "active",
    endedItemIds: [],
    endedRunIds: [],
    stepIds: [],
    endedStepIds: [],
    intakes: [{ intakeId: "fresh", itemId: "ticket" }],
    items: [],
    runs: [],
    deliveries: [
      { id: a, kind: "dispatch", state: "pending", target: "ticket", contract: start, code: null, outcome: null },
      { id: c, kind: "wake", state: "pending", target: null, contract: null, code: null, outcome: null },
    ],
    turns: [],
    approvals: [],
    effects: [],
  };
  const suspended = {
    projectId: b,
    lifecycle: "suspended",
    intakes: [],
    endedItemIds: ["ticket", "turn"],
    endedRunIds: ["over"],
    stepIds: ["open"],
    endedStepIds: ["ended"],
    items: [
      { itemId: "active", status: "delivered", revision: 4 },
      { itemId: "ticket", status: "closed", revision: 8 },
    ],
    runs: [
      { runId: "new", itemId: null, phase: "requested", revision: 0 },
      { runId: "run", itemId: "ticket", phase: "recovering", revision: 3 },
    ],
    deliveries: [],
    turns: [
      {
        runId: "over",
        phase: "cancelled",
        assignmentId: "ended",
        logicalTurnSeq: 2,
        generation: 1,
        attemptId: "previous",
      },
    ],
    approvals: [
      { approvalId: "future", itemId: "ticket", runId: null, state: "new_state" },
      { approvalId: "open", itemId: "ticket", runId: null, state: "approved" },
      { approvalId: "waiting", itemId: "ticket", runId: null, state: "pending" },
    ],
    effects: cases.flatMap(([operationId, state, , stepTags]) =>
      stepTags ? [{ operationId, itemId: "ticket", state, stepTags }] : [],
    ),
  };
  const report = { state: "complete", projects: [pending, suspended] };
  await owner.query(`set app.project_id='${a}'`);
  await owner.query(
    `insert into public.capacity_pools values
     ($1,'main','mac','main','claude','account',3,now()),($1,'unused','mac','unused','claude','account',8,now())`,
    [a],
  );
  await owner.query(`set app.project_id='${b}'`);
  const listed = spawnSync(process.execPath, ["apps/migrate/src/main.ts", "directory"], { encoding: "utf8" });
  assert.equal(listed.status, 0, listed.stderr);
  assert.deepEqual(JSON.parse(listed.stdout), {
    state: "ready",
    projects: [{ projectId: a, lifecycle: "active", places: 3 }],
  });
  const complete = inventory();
  assert.equal(complete.status, 0);
  assert.deepEqual(JSON.parse(complete.stdout), report);

  // Even an ended item can retain a turn. Check the installed inventory used after the API stops.
  await owner.query(
    "insert into public.stage_turns values ($1,'turn','ship','delivery',1,false,true,now(),'claim',now(),null)",
    [b],
  );
  const retained = await installed.inventory(config);
  assert.ok(typeof retained === "object" && retained.state === "complete");
  assert.deepEqual(retained.projects[1]?.items, [
    ...suspended.items,
    { itemId: "turn", status: "closed", revision: 8 },
  ]);
  await owner.query("update public.stage_turns set active=false,released_at=now()");

  // The owner's summary must also name work found only in the evaluation project.
  const client = proofChannels("inventory");
  await enrol(owner, client.actor, [
    [instance, "owner"],
    [a, "owner"],
    [b, "owner"],
  ]);
  const directory = openDirectory({
    ...connection,
    password: config.password("factory_migrator"),
    max: 1,
    ready: { open: true },
  });
  t.after(() => directory.close());
  const summary = await directory.inventory(client);
  assert.deepEqual(summary.openKinds.sort(), [
    "approvals",
    "deliveries",
    "effects",
    "intakes",
    "items",
    "runs",
    "turns",
  ]);
  assert.deepEqual(
    summary.projects.map((p) => [...p.openKinds].sort()),
    [["deliveries", "intakes"]],
  );
  await owner.query("update public.projects set lifecycle=4 where id=$1", [a]);
  assert.deepEqual((await directory.inventory(client)).projects[0]?.openKinds, []);
  assert.deepEqual(await installed.inventory(config), {
    state: "complete",
    projects: [{ ...pending, lifecycle: "archived", intakes: [], deliveries: [] }, suspended],
  });
  await owner.query("update public.projects set lifecycle=2 where id=$1", [a]);
  await owner.query("delete from public.project_grants where principal_id=decode($1,'hex')", [key(client.actor)]);
  await owner.query("delete from public.principals where id=decode($1,'hex')", [key(client.actor)]);

  // Commit a new project and an item in the second project between the two reads.
  const { wire, at } = await relay(t);
  const inspect = () => installed.inventory({ ...config, port: at.port });
  const scope = `set local app.project_id='${b}'`;
  wire.intercept = {
    scope,
    run: async () => {
      await owner.query("insert into public.projects values ($1,1,1,1)", [c]);
      await owner.query(
        "insert into public.items_projection values ($1,'later','task','delivered',0,'{}',null,'[]',1,'new')",
        [b],
      );
      return scope;
    },
  };
  assert.deepEqual(await inspect(), report);
  assert.match(wire.sent, /begin isolation level repeatable read read only/);
  const setup = { ...pending, projectId: c, lifecycle: "provisioning", intakes: [], deliveries: [] };
  suspended.items.splice(1, 0, { itemId: "later", status: "delivered", revision: 1 });
  assert.deepEqual(await installed.inventory(config), { state: "complete", projects: [pending, suspended, setup] });

  const partial = {
    state: "incomplete",
    projects: [pending, setup],
    unread: [{ projectId: b, reason: "read_failed" }],
  };
  for (const query of ["set local app.project_id=''", "select 1/0"]) {
    wire.intercept = { scope, run: async () => query };
    assert.deepEqual(await inspect(), partial, query);
  }
  wire.intercept = { scope, run: async () => null };
  assert.deepEqual(await inspect(), {
    state: "incomplete",
    projects: [pending],
    unread: [b, c].map((projectId) => ({ projectId, reason: "read_failed" })),
  });

  await owner.query("update public.items_projection set revision=-1 where item_id='active'");
  const broken = inventory();
  assert.equal(broken.status, 1);
  assert.deepEqual(JSON.parse(broken.stdout), { ...partial, unread: [{ projectId: b, reason: "invalid_row" }] });
  await owner.query("update public.items_projection set revision=4 where item_id='active'");
  await owner.query("update public.operations set state='new_state' where operation_id='n'");
  await owner.query(`set app.project_id='${a}'`);
  await owner.query("update public.outbox set state=4 where kind=2");
  assert.deepEqual(await installed.inventory(config), {
    state: "incomplete",
    projects: [setup],
    unread: [a, b].map((projectId) => ({ projectId, reason: "invalid_row" })),
  });
  await owner.query("update public.outbox set state=1 where kind=2");
  await owner.query(`set app.project_id='${b}'`);
  await owner.query("update public.operations set state='complete' where operation_id='n'");
  await owner.query("revoke select on public.turns from factory_migrator");
  try {
    const denied = inventory();
    assert.equal(denied.status, 1);
    assert.deepEqual(JSON.parse(denied.stdout), {
      state: "incomplete",
      projects: [],
      unread: [a, b, c].map((projectId) => ({ projectId, reason: "read_failed" })),
    });
    assert.equal(denied.stderr, "");
  } finally {
    await owner.query("grant select on public.turns to factory_migrator");
  }
}

// A finished run needs its latest launch while the fence is locked.
test("the newest assembly can be looked up by project and run in generation order", async (t) => {
  const owner = await login("factory_migrator");
  t.after(() => owner.end());
  const { rows } = await owner.query(
    `select indexdef from pg_indexes where schemaname='public' and tablename='session_assemblies'
     and indexdef like '% USING btree (project_id, run_id, generation)'`,
  );
  assert.equal(rows.length, 1);
});

// A new owner channel needs a database change before its commands can be recorded.
test("command channels admit exactly the verified owner channels", async (t) => {
  const owner = await login("factory_migrator");
  t.after(() => owner.end());
  const { rows } = await owner.query(
    `select pg_get_expr(conbin, conrelid) as guard from pg_constraint
     where conrelid='public.command_channels'::regclass and contype='c'`,
  );
  const channels = OWNER_CHANNELS.map((channel) => `'${channel}'::text`).join(", ");
  assert.deepEqual(rows, [{ guard: `((channel)::text = ANY (ARRAY[${channels}]))` }]);
});

// A second receipt cannot spend the same challenge, even for a different operation.
test("project changes bind one proof to one command and its own project's snapshots", async (t) => {
  const operator = await login("factory_migrator");
  t.after(() => operator.end());
  const app = await login("factory_app");
  t.after(() => app.end());
  const a = crypto.randomUUID();
  const b = crypto.randomUUID();
  const command = crypto.randomUUID();
  const next = crypto.randomUUID();
  await operator.query("insert into public.projects values ($1,1,2,1),($2,1,2,1)", [a, b]);
  const insert = `insert into public.project_changes
    (project_id,command_key,actor_id,changed_at,operation,old_revision,new_revision,
     old_snapshot_id,new_snapshot_id,challenge_id,subject_digest)
    values ($1,$2,'owner',now(),$3,3,4,$4,$5,$6,sha256('subject'))`;
  const archive = [a, next, "archive", null, null, "proof"];
  for (const project of [a, b]) {
    await operator.query(`set app.project_id='${project}'`);
    await operator.query(
      `insert into public.command_receipts values
        ($1,'owner','one',$2,sha256('one'),'{}'),($1,'owner','two',$3,sha256('two'),'{}')`,
      [project, command, next],
    );
  }
  await operator.query("insert into public.policy_revisions values ($1,1,sha256('policy'),'[]','{}')", [b]);
  await operator.query(
    `insert into public.settings_snapshots values
      ($1,'local',1,'old',1,sha256('policy'),sha256('old'),'[]','{}'),
      ($1,'local',2,'new',1,sha256('policy'),sha256('new'),'[]','{}')`,
    [b],
  );
  const addition = [b, command, "add_protected_path", "old", "new", "proof"];
  await operator.query(insert, addition);
  await assert.rejects(operator.query(insert, [b, next, "archive", null, null, "proof"]), { code: "23505" });
  for (const after of [null, "old"])
    await assert.rejects(operator.query(insert, [b, next, "add_protected_path", "old", after, "other"]), {
      code: "23514",
    });
  await assert.rejects(operator.query(insert, [b, next, "add_protected_path", "old", "missing", "other"]), {
    code: "23503",
  });
  await assert.rejects(operator.query(insert, [b, crypto.randomUUID(), "archive", null, null, "other"]), {
    code: "23503",
  });
  await assert.rejects(operator.query(insert, archive), { code: "42501" });
  await operator.query(`set app.project_id='${a}'`);
  await assert.rejects(operator.query(insert, [a, ...addition.slice(1)]), { code: "23503" });
  await operator.query(insert, archive);
  await assert.rejects(operator.query(insert, [a, next, "archive", null, null, "other"]), { code: "23505" });

  await app.query(`set app.project_id='${b}'`);
  const history = "select project_id,old_snapshot_id,new_snapshot_id from public.project_changes";
  assert.deepEqual((await app.query(history)).rows, [
    { project_id: b, old_snapshot_id: "old", new_snapshot_id: "new" },
  ]);
  await assert.rejects(app.query("select challenge_id from public.project_changes"), { code: "42501" });
  await assert.rejects(app.query(insert, [b, next, "archive", null, null, "other"]), { code: "42501" });
});

// The owner is subject to FORCE too. Only a scoped transaction can seed a tenant.
test("raw service SQL enforces visibility, write checks and complete references", async (t) => {
  const owner = await login("factory_migrator");
  const app = await login("factory_app");
  t.after(async () => {
    await app.end();
    await owner.end();
  });
  await owner.query("insert into public.projects values ($1,1,2,1),($2,2,2,1)", [p1, p2]);
  for (const {
    turn: { projectId: project },
    canary: id,
  } of [first, second]) {
    await owner.query("begin");
    await owner.query(`set local app.project_id='${project}'`);
    await owner.query("insert into public.fixture_attempts values ($1,1,1,1),($1,2,1,$2)", [project, id]);
    if (project === p2) await owner.query("insert into public.fixture_attempts values ($1,3,1,1)", [p2]);
    await owner.query("insert into public.protected_rows values ($1,$2)", [project, id]);
    await owner.query("commit");
  }
  for (const {
    turn: { projectId: project },
    canary: id,
  } of [first, second]) {
    await app.query("begin");
    await app.query(`set local app.project_id='${project}'`);
    await app.query("insert into public.fixture_turns values ($1,1,1,1)", [project]);
    assert.deepEqual((await app.query("select * from public.visible_rows")).rows, [{ id }]);
    const visible = (id: number) => app.query("select id from public.visible_rows where id=$1", [id]);
    const foreignId = project === p1 ? second.canary : first.canary;
    const missing = await visible(0);
    assert.deepEqual(missing.rows, []);
    assert.deepEqual((await visible(foreignId)).rows, missing.rows);
    assert.deepEqual((await app.query("select project_id from public.fixture_turns")).rows, [{ project_id: project }]);
    await app.query("commit");
  }
  const worker = await login("factory_app");
  t.after(() => worker.end());
  for (const client of [worker, app, owner]) {
    assert.deepEqual((await client.query("select * from public.fixture_turns")).rows, []);
    assert.deepEqual((await client.query("select * from public.visible_rows")).rows, []);
  }
  await worker.query("begin");
  await worker.query("set local app.project_id=''");
  assert.deepEqual((await worker.query("select * from public.fixture_turns")).rows, []);
  assert.deepEqual((await worker.query("select * from public.visible_rows")).rows, []);
  await worker.query("rollback");
  const denied = async (sql: string, code: string, project?: string) => {
    await worker.query("begin");
    if (project) await worker.query(`set local app.project_id='${project}'`);
    await assert.rejects(worker.query(sql), (err: unknown) => err instanceof DatabaseError && err.code === code);
    await worker.query("rollback");
  };
  const foreign = `insert into public.fixture_turns values ('${p2}',2,1,2)`;
  await denied(foreign, "42501");
  await denied(foreign, "42501", p1);
  await denied(`update public.fixture_turns set project_id='${p2}'`, "42501", p1);
  await denied("select * from public.fixture_turns", "22P02", "bad");
  await denied(`insert into public.fixture_turns values ('${p1}',3,1,1)`, "23503", p1);
  await denied(`insert into public.fixture_turns values ('${p1}',2,1,2)`, "23503", p1);
  await denied("select * from public.protected_rows", "42501", p1);
  for (const project of [p1, p2]) {
    await app.query("begin");
    await app.query(`set local app.project_id='${project}'`);
    assert.deepEqual((await app.query("select * from public.fixture_turns")).rows, [
      { project_id: project, run_id: 1, generation: 1, attempt_id: 1 },
    ]);
    await app.query("commit");
  }
});

const instance = "00000000-0000-4000-8000-000000000000";
const missing = "30000000-0000-4000-8000-000000000003";
const actor = (actorId: string, kind: ActorRef["kind"] = "human"): ActorRef => ({ instanceId: "local", actorId, kind });
const key = ({ instanceId, kind, actorId }: ActorRef) => digest({ instanceId, kind, actorId }).slice(7);
const grants = { owner: 1, member: 2, operator: 3 };
const store = (t: TestContext, max: number, at: typeof appConfig = appConfig) => {
  const opened = openStore({ ...at, max, ready: { open: true } });
  t.after(() => opened.close());
  return opened;
};
const code = (expected: string) => (error: unknown) => error instanceof TransactionError && error.code === expected;
const currentScope = (tx: Tx) => tx.query(sql.scope);
// Bound outside every transaction, so a callback can start work that does not count as nested.
const outside = AsyncResource.bind(<T>(work: () => Promise<T>) => work());
const turns = (tx: Tx) => tx.query(sql.turns);

async function enrol(owner: Client, who: ActorRef, rights: readonly (readonly [string, keyof typeof grants])[]) {
  await owner.query("insert into public.principals values (decode($1,'hex'),1,1)", [key(who)]);
  for (const [project, grant] of rights)
    await owner.query("insert into public.project_grants values (decode($1,'hex'),$2,$3,1,1)", [
      key(who),
      project,
      grants[grant],
    ]);
}

// A grant, a principal, a binding and the project's lifecycle each close access, and a refusal never says which.
test("directory access follows live grants, connector bindings and lifecycle", async (t) => {
  const owner = await login("factory_migrator");
  t.after(() => owner.end());
  const db = store(t, 2);
  const human = actor("human");
  const outsider = actor("outsider");
  const connector = actor("connector", "connector");
  await enrol(owner, human, [
    [p1, "member"],
    [instance, "member"],
  ]);
  await enrol(owner, outsider, [[p2, "member"]]);
  await enrol(owner, connector, [[p2, "member"]]);
  await owner.query("insert into public.connector_bindings values (decode($1,'hex'),$2,1,1)", [key(connector), p1]);
  const open = async (who: ActorRef, ref: string) => {
    const scope = await db.resolveScope(who, ref);
    return scope.ok ? db.withProjectTx(scope.value, turns) : scope.error;
  };
  const own = [{ project_id: p1 }];
  // An operator's grant must never become the check behind an ordinary project transaction.
  assert.throws(() => Object.assign(authorities, { grant: authorities.operator }), TypeError);
  assert.deepEqual(await open(human, p1), own);
  // A connector reaches the project it is bound to, not one it merely has a grant for.
  assert.deepEqual(await open(connector, p1), own);
  // The second project is an evaluation, which opens only for a caller granted it by name.
  assert.deepEqual(await open(outsider, p2), [{ project_id: p2 }]);
  for (const [who, ref] of [
    [human, p2],
    [human, missing],
    [human, "*"],
    [human, instance],
    [human, "_instance"],
    [connector, p2],
    [actor("human", "client"), p1],
    [{ ...human, instanceId: "other" }, p1],
    [{ ...human, onBehalfOf: "someone" }, p1],
    [{ ...human, via: "agent" }, p1],
  ] as const)
    assert.equal(await open(who, ref), "not_found", `${who.kind} ${ref}`);

  await owner.query("update public.project_grants set grant_kind=1 where target_project_id=$1", [instance]);
  const reserved = await db.resolveScope(human, "_instance");
  assert.ok(reserved.ok);
  assert.deepEqual(await db.withProjectTx(reserved.value, currentScope), [{ scope: instance }]);

  await owner.query("update public.connector_bindings set target_project_id=$1", [instance]);
  assert.equal(await open(connector, "_instance"), "not_found");
  await owner.query("update public.connector_bindings set target_project_id=$1", [p1]);

  // A held context loses its authority with the row behind it.
  const held = await db.resolveScope(human, p1);
  const bound = await db.resolveScope(connector, p1);
  assert.ok(held.ok && bound.ok);
  await assert.rejects(db.withProjectTx({ ...held.value }, turns), code("not_found"));
  await assert.rejects(store(t, 1).withProjectTx(held.value, turns), code("not_found"));
  for (const [context, close, reopen] of [
    [held.value, "principals set state=2", "principals set state=1"],
    [held.value, "projects set lifecycle=1", "projects set lifecycle=2"],
    [held.value, "projects set lifecycle=5", "projects set lifecycle=2"],
    [held.value, "project_grants set state=2", "project_grants set state=1"],
    [held.value, "project_grants set revision=2", "project_grants set revision=1"],
    [bound.value, "connector_bindings set state=2", "connector_bindings set state=1"],
    [bound.value, "connector_bindings set revision=2", "connector_bindings set revision=1"],
  ] as const) {
    await owner.query(`update public.${close}`);
    await assert.rejects(db.withProjectTx(context, turns), code("not_found"), close);
    await owner.query(`update public.${reopen}`);
    assert.deepEqual(await db.withProjectTx(context, turns), own, reopen);
  }

  // Archived work stays readable and accepts no writes. A suspended project finishes work in flight.
  const write = (tx: Tx) => tx.query(sql.addNote, p1, -1);
  await owner.query("update public.projects set lifecycle=4 where id=$1", [p1]);
  assert.deepEqual(await db.withProjectTx(held.value, turns), own);
  await assert.rejects(db.withProjectTx(held.value, write), code("rejected"));
  await owner.query("update public.projects set lifecycle=3 where id=$1", [p1]);
  await db.withProjectTx(held.value, write);
  await owner.query("update public.projects set lifecycle=2 where id=$1", [p1]);

  // Revocation waits for the transaction it would otherwise overtake.
  await db.withProjectTx(held.value, async (tx) => {
    await owner.query("set lock_timeout=50");
    await assert.rejects(owner.query("update public.project_grants set state=2"), DatabaseError);
    await owner.query("reset lock_timeout");
    return turns(tx);
  });

  // Values the schema refuses today must not open a project if a later schema allows them.
  await owner.query("alter table public.project_grants drop constraint project_grants_grant_kind_check");
  await owner.query("update public.project_grants set grant_kind=4 where target_project_id=$1", [p1]);
  assert.equal(await open(human, p1), "not_found");
  await owner.query("update public.project_grants set grant_kind=2 where target_project_id=$1", [p1]);
  await owner.query(
    "alter table public.project_grants add constraint project_grants_grant_kind_check check (((grant_kind >= 1) AND (grant_kind <= 3)))",
  );
  // The driver returns a bigint as text, which is no known kind.
  await owner.query("alter table public.project_grants alter column grant_kind type bigint");
  assert.equal(await open(human, p1), "not_found");
  await owner.query("alter table public.project_grants alter column grant_kind type smallint");
  // For the same reason an archived project would no longer compare as archived.
  await owner.query("alter table public.projects alter column lifecycle type bigint");
  assert.equal(await open(human, p1), "not_found");
  await owner.query("alter table public.projects alter column lifecycle type smallint");
  assert.deepEqual(await open(human, p1), own);
  assert.equal(await open(human, JSON.parse(`["${p1}"]`)), "not_found");
});

/** Forwards to PostgreSQL, records what the store sends, can lose or replace the reply to COMMIT and can fail a reset. */
async function relay(t: TestContext) {
  const wire: {
    sent: string;
    intercept?: { scope: string; run: () => Promise<string | null> };
    commit: "deliver" | "lose" | (() => void) | { readonly tag: string } | { readonly error: string };
    reset: "deliver" | "fail";
  } = { sent: "", commit: "deliver", reset: "deliver" };
  const reply = (type: string, body: string) => {
    const length = Buffer.alloc(4);
    length.writeInt32BE(body.length + 4);
    return Buffer.concat([Buffer.from(type), length, Buffer.from(`${body}Z\0\0\0\x05I`)]);
  };
  const proxy = createServer((client) => {
    const server = dial(connection.port, connection.host);
    let losing = false;
    let hold: (() => void) | undefined;
    client.on("data", (chunk) => {
      wire.sent += chunk.toString("latin1");
      const { commit, intercept } = wire;
      if (intercept && chunk.includes(intercept.scope)) {
        const { scope, run } = intercept;
        void run().then(
          (query) => {
            if (query === null) return client.destroy();
            // Pad the replacement to preserve the query packet length.
            const packet = Buffer.from(chunk);
            packet.write(query.padEnd(scope.length), packet.indexOf(scope));
            server.write(packet);
          },
          () => client.destroy(),
        );
        return;
      }
      const committing = chunk.includes("commit\0");
      losing = committing && commit === "lose";
      hold = committing && typeof commit === "function" ? commit : undefined;
      if (committing && typeof commit === "object")
        client.write("tag" in commit ? reply("C", `${commit.tag}\0`) : reply("E", `SERROR\0C${commit.error}\0\0`));
      else if (wire.reset === "fail" && chunk.includes("discard all\0")) client.write(reply("E", "SERROR\0C55000\0\0"));
      else server.write(chunk);
    });
    server.on("data", (chunk) => (hold ? hold() : losing ? client.destroy() : client.write(chunk)));
    client.on("close", () => server.destroy()).on("error", () => {});
    server.on("close", () => client.destroy()).on("error", () => {});
  });
  t.after(() => void proxy.close());
  proxy.listen(0, "127.0.0.1");
  await once(proxy, "listening");
  const address = proxy.address();
  assert.ok(address && typeof address === "object");
  return { wire, at: { ...appConfig, port: address.port } };
}

// The gate can close, or the role can gain a right, while a caller waits for a connection or for a lock.
test("a closing gate stops every transaction that has not entered its callback", async (t) => {
  const owner = await login("factory_migrator");
  const root = await login("factory");
  const { wire, at } = await relay(t);
  const ready = { open: true };
  const setConfig = "execute on function pg_catalog.set_config(text,text,boolean)";
  const db = openStore({ ...at, max: 1, ready });
  t.after(async () => {
    await db.close();
    await owner.end();
    await root.query(`revoke ${setConfig} from factory_app`);
    await root.end();
  });
  const who = actor("waiting");
  await enrol(owner, who, [[p1, "member"]]);
  const scope = await db.resolveScope(who, p1);
  assert.ok(scope.ok);
  let entered = 0;
  const enter = async () => {
    entered++;
  };
  const refused = (work: Promise<unknown>) => assert.rejects(work, code("unavailable"));

  let queued: Promise<void> | undefined;
  await db.withMachineTx(async () => {
    // A separate context, so this counts as another caller and not as a nested transaction.
    queued = refused(outside(() => db.withMachineTx(enter)));
    ready.open = false;
    wire.sent = "";
  });
  await queued;
  assert.ok(wire.sent.includes("commit") && !wire.sent.includes("begin"));
  ready.open = true;

  const waiting = "select from pg_stat_activity where usename='factory_app' and wait_event_type='Lock'";
  for (const change of [
    () => root.query(`grant ${setConfig} to factory_app`),
    async () => {
      ready.open = false;
    },
  ]) {
    await owner.query("begin");
    await owner.query("select from public.principals where id=decode($1,'hex') for update", [key(who)]);
    const blocked = refused(db.withProjectTx(scope.value, enter));
    while ((await root.query(waiting)).rows.length === 0) await setTimeout(5);
    await change();
    await owner.query("commit");
    await blocked;
    assert.equal(entered, 0);
    await root.query(`revoke ${setConfig} from factory_app`);
  }

  ready.open = JSON.parse('"yes"');
  await refused(db.withMachineTx(enter));
  assert.equal(entered, 0);
});

// A callback that hides a failure, keeps the handle or tries to leave its transaction must not commit.
test("a poisoned transaction rolls back and never reaches the next one", async (t) => {
  const owner = await login("factory_migrator");
  t.after(() => owner.end());
  const { wire, at } = await relay(t);
  const db = store(t, 1, at);
  const writer = actor("writer");
  await enrol(owner, writer, [[p1, "member"]]);
  const scope = await db.resolveScope(writer, p1);
  assert.ok(scope.ok);
  const ctx = scope.value;
  const note = (tx: Tx) => tx.query(sql.addNote, p1, -2);
  const refused = async (reason: string, act: (tx: Tx) => Promise<unknown>) => {
    let thrown: unknown;
    await assert.rejects(
      db.withProjectTx(ctx, async (tx) => {
        await note(tx);
        await act(tx).catch((error: unknown) => {
          thrown = error;
          throw error;
        });
      }),
      code("rejected"),
      reason,
    );
    // A poisoned transaction reports its own failure, which would hide a failed assertion of the callback.
    if (thrown instanceof assert.AssertionError) throw thrown;
    // The single connection serves the next transaction, so a leak would show here.
    const rows = await db.withProjectTx(ctx, (tx) => tx.query(sql.notes, -2, -2));
    assert.deepEqual(rows, [], reason);
    assert.deepEqual(await db.withMachineTx(turns), [], reason);
  };
  // Only a declared statement runs, whatever another one would do. The last of these is declared, but private.
  const unlisted = (text: string) => ({ ...sql.one, text });
  for (const [reason, candidate] of [
    ["unlisted", unlisted("select 2")],
    ["copy of a declared one", { ...sql.one }],
    ["appended", unlisted("select 1; commit")],
    ["writing WITH", unlisted("with w as (update public.project_grants set revision=9 returning 1) select from w")],
    ["text", "select 1"],
    ["private", recordAudit],
  ] as const)
    await refused(reason, async (tx) => {
      wire.sent = "";
      await assert.rejects(Reflect.apply(tx.query, tx, [candidate]), code("rejected"), reason);
      await assert.rejects(tx.query(sql.one), code("rejected"), reason);
      assert.equal(wire.sent, "", reason);
    });
  assert.throws(() => declare("select 2"), /declared when its module loads/);
  await refused("caught statement failure", async (tx) => {
    await assert.rejects(tx.query(sql.fail), code("rejected"));
    wire.sent = "";
    await assert.rejects(tx.query(sql.one), code("rejected"));
    assert.equal(wire.sent, "");
  });
  await refused("unfinished statement", async (tx) => {
    void tx.query(sql.sleep).catch(() => {});
  });
  await refused("swallowed nested transaction", async (tx) => {
    await assert.rejects(db.withMachineTx(turns), code("rejected"));
    await tx.query(sql.one).catch(() => {});
  });

  // The database itself refuses to change the project, also when the change would be undone later.
  const app = await login("factory_app");
  t.after(() => app.end());
  for (const [change, value] of [
    [sql.switchLocal, p2],
    [sql.switchSession, p1],
    [sql.updateSetting, "1"],
  ] as const) {
    await refused(change.text, (tx) => tx.query(change, value));
    await assert.rejects(app.query(change.text, [value]), /permission denied for function set_config/);
  }

  const refusal = new Error("domain refusal");
  await assert.rejects(
    db.withProjectTx(ctx, async (tx) => {
      await note(tx);
      throw refusal;
    }),
    (error) => error === refusal,
  );
  let escaped: Tx | undefined;
  await db.withProjectTx(ctx, async (tx) => {
    escaped = tx;
  });
  assert.ok(escaped);
  await assert.rejects(escaped.query(sql.one), code("rejected"));
  assert.deepEqual(await db.withProjectTx(ctx, (tx) => tx.query(sql.notes, -2, -2)), []);
});

// Whatever a transaction leaves on its session would otherwise reach the next caller of that connection.
test("no session state outlives its transaction", async (t) => {
  const root = await login("factory");
  t.after(() => root.end());
  const { wire, at } = await relay(t);
  const db = store(t, 1, at);
  const locks = async () =>
    (await root.query("select from pg_locks where locktype='advisory' and objid=7")).rows.length;
  const hold = async (tx: Tx) => {
    const [row] = await tx.query(sql.lock);
    assert.equal(await locks(), 1);
    return row?.pid;
  };
  const abort = new Error("abort");
  const pid = await db.withMachineTx(hold);
  assert.equal(await locks(), 0);
  await assert.rejects(
    db.withMachineTx(async (tx) => {
      // The same connection, so the lock was released by the reset and not by a disconnect.
      assert.equal(await hold(tx), pid);
      throw abort;
    }),
    (error) => error === abort,
  );
  assert.equal(await locks(), 0);

  // A connection that cannot be reset is closed. The transaction on it stays committed.
  wire.reset = "fail";
  assert.equal(await db.withMachineTx(hold), pid);
  wire.reset = "deliver";
  assert.notEqual(await db.withMachineTx(hold), pid);
  for (let left = 200; left > 0 && (await locks()) > 0; left--) await setTimeout(5);
  assert.equal(await locks(), 0);
});

// Readiness checks privileges and role settings once. A later change must stop the next transaction.
test("a privilege or role change that allows a project switch stops the next transaction", async (t) => {
  const root = await login("factory");
  const setConfig = "execute on function pg_catalog.set_config(text,text,boolean)";
  t.after(() => root.end());
  const db = store(t, 1);
  let entered = 0;
  const enter = async () => {
    entered++;
  };
  for (const [change, restore] of [
    [`grant ${setConfig} to factory_app`, `revoke ${setConfig} from factory_app`],
    [`grant ${setConfig} to public`, `revoke ${setConfig} from public`],
    [`alter role factory_app set app.project_id='${p1}'`, "alter role factory_app reset app.project_id"],
  ] as const) {
    await db.withMachineTx(enter);
    entered = 0;
    await root.query(change);
    try {
      // A role setting applies to new connections only.
      const next = change.startsWith("alter") ? store(t, 1) : db;
      await assert.rejects(next.withMachineTx(enter), code("unavailable"), change);
    } finally {
      await root.query(restore);
    }
    assert.equal(entered, 0, change);
  }
  await db.withMachineTx(enter);
  assert.equal(entered, 1);
});

// Only COMMIT proves a commit. Reporting a rollback after a lost reply would invite a duplicate write.
test("a lost commit reply is reported as uncertain", async (t) => {
  const owner = await login("factory_migrator");
  t.after(() => owner.end());
  const { wire, at } = await relay(t);
  const who = actor("uncertain");
  await enrol(owner, who, [[p1, "member"]]);
  const relayed = store(t, 1, at);
  const scope = await relayed.resolveScope(who, p1);
  assert.ok(scope.ok);
  for (const [commit, outcome, id] of [
    ["lose", "uncertain", -4],
    [{ tag: "SELECT 1" }, "uncertain", -5],
    [{ tag: "ROLLBACK" }, "rejected", -6],
    [{ error: "23514" }, "rejected", -7],
    // A full disk, no memory, an I/O error or a timeout passes, so the caller must try again.
    [{ error: "53100" }, "unavailable", -8],
    [{ error: "53200" }, "unavailable", -9],
    [{ error: "58030" }, "unavailable", -10],
    [{ error: "57014" }, "unavailable", -11],
  ] as const) {
    wire.commit = commit;
    await assert.rejects(
      relayed.withProjectTx(scope.value, (tx) => tx.query(sql.addNote, p1, id)),
      code(outcome),
    );
  }
  wire.commit = "deliver";
  const kept = await relayed.withProjectTx(scope.value, (tx) => tx.query(sql.notes, -11, -4));
  assert.deepEqual(kept, [{ id: -4 }]);
});

// Two connections alternate between the projects, so any scope that outlives its transaction meets the other one.
test("10,000 interleaved transactions leave no scope or foreign row behind", async (t) => {
  const owner = await login("factory_migrator");
  t.after(() => owner.end());
  const db = store(t, 2);
  const contexts = await Promise.all(
    [p1, p2].map(async (project, index) => {
      const who = actor(`load-${index}`);
      await enrol(owner, who, [[project, "member"]]);
      const scope = await db.resolveScope(who, project);
      assert.ok(scope.ok);
      return { project, ctx: scope.value };
    }),
  );
  const revoked = actor("load-revoked");
  await enrol(owner, revoked, [[p1, "member"]]);
  const lost = await db.resolveScope(revoked, p1);
  assert.ok(lost.ok);
  await owner.query("update public.project_grants set state=2 where principal_id=decode($1,'hex')", [key(revoked)]);
  const app = await login("factory_app");
  t.after(() => app.end());
  await assert.rejects(
    app.query(sql.cancelled.text),
    (error) => error instanceof DatabaseError && error.code === "57014",
  );
  const abort = new Error("abort");
  const served = new Map<unknown, Set<string>>();
  const total = 10_000;
  let next = 0;
  const run = async () => {
    for (let i = next++; i < total; i = next++) {
      const entry = contexts[i % 2];
      assert.ok(entry);
      const { project, ctx } = entry;
      const body = async (tx: Tx) => {
        const [row, ...others] = await tx.query(sql.served);
        assert.deepEqual([row?.project_id, others], [project, []]);
        served.set(row?.pid, (served.get(row?.pid) ?? new Set()).add(project));
        await tx.query(sql.addNote, project, i);
      };
      switch (Math.floor(i / 2) % 5) {
        case 0:
          await db.withProjectTx(ctx, body);
          break;
        case 1:
          await assert.rejects(
            db.withProjectTx(ctx, async (tx) => {
              await body(tx);
              throw abort;
            }),
            (error) => error === abort,
          );
          break;
        case 2:
          await assert.rejects(
            db.withProjectTx(ctx, async (tx) => {
              await body(tx);
              await tx.query(sql.cancelled);
            }),
            // PostgreSQL reports a statement timeout with the same code.
            code("unavailable"),
          );
          break;
        case 3:
          await assert.rejects(db.withProjectTx(lost.value, body), code("not_found"));
          break;
        default:
          assert.deepEqual(await db.withMachineTx(turns), []);
      }
    }
  };
  await Promise.all([run(), run(), run()]);
  // A connection found with a project on it is closed. The first two serving to the end means none was.
  assert.deepEqual(
    [...served.values()].map((projects) => [...projects].sort()),
    [
      [p1, p2],
      [p1, p2],
    ],
  );
  const committed = Array.from({ length: total }, (_, i) => i).filter((i) => Math.floor(i / 2) % 5 === 0);
  for (const [index, { project }] of contexts.entries()) {
    await owner.query("begin");
    await owner.query(`set local app.project_id='${project}'`);
    const { rows } = await owner.query("select id from public.notes where id>=0 order by id");
    await owner.query("commit");
    assert.deepEqual(
      rows.map((row) => row.id),
      committed.filter((i) => i % 2 === index),
    );
  }
});

// An operator's intent has to be on record before anything is read, whatever happens to the read.
test("an operator read commits its audit first and stops at a lost grant", async (t) => {
  const owner = await login("factory_migrator");
  const root = await login("factory");
  let permitted = true;
  const admin = openAdmin({
    ...appConfig,
    max: 1,
    ready: { open: true },
    permit: async (_who, _reason, projects) => {
      // A policy that keeps the list must not be able to add a project to it.
      assert.throws(() => Array.prototype.push.call(projects, p2), TypeError);
      return permitted;
    },
  });
  t.after(async () => {
    await admin.close();
    await owner.end();
    await root.end();
  });
  const operator = actor("operator");
  const agent = actor("operator", "run");
  for (const who of [operator, agent])
    await enrol(owner, who, [
      [p1, "operator"],
      [p2, "operator"],
      [instance, "operator"],
    ]);
  await enrol(owner, actor("reader"), [[p1, "owner"]]);
  const audit = async () =>
    (
      await owner.query(
        "select target_project_id as target, outcome from public.admin_audit where principal_id=decode($1,'hex') order by observed_at, target_project_id, outcome",
        [key(operator)],
      )
    ).rows;
  const both = (outcome: number) => [p1, p2].map((target) => ({ target, outcome }));
  let calls = 0;
  const never = async () => {
    calls++;
  };

  const seen = await admin.auditedAdmin(operator, "incident", [p2, p1], async (tx, project) => {
    assert.deepEqual(await audit(), both(1));
    assert.deepEqual(await turns(tx), [{ project_id: project }]);
    return project;
  });
  assert.deepEqual(seen, [p1, p2]);
  assert.deepEqual(await audit(), [...both(1), ...both(2)]);
  const { rows } = await owner.query("select count(distinct correlation_id)::int as runs from public.admin_audit");
  assert.deepEqual(rows, [{ runs: 1 }]);

  for (const [who, projects] of [
    [agent, [p1]],
    [{ ...operator, via: "agent" }, [p1]],
    [{ ...operator, onBehalfOf: "someone" }, [p1]],
    [actor("reader"), [p1]],
    [operator, []],
    [operator, ["*"]],
    [operator, [p1, missing]],
    [operator, [instance]],
    [operator, JSON.parse(`[["${p1}"]]`)],
  ] as const)
    await assert.rejects(admin.auditedAdmin(who, "incident", projects, never), code("not_found"));
  // A set is no list, even though it holds valid projects.
  await assert.rejects(
    Reflect.apply(admin.auditedAdmin, admin, [operator, "incident", new Set([p1]), never]),
    code("not_found"),
  );
  await assert.rejects(admin.auditedAdmin(operator, JSON.parse('["incident"]'), [p1], never), code("not_found"));
  permitted = false;
  await assert.rejects(admin.auditedAdmin(operator, "incident", [p1], never), code("not_found"));
  permitted = true;
  assert.equal((await audit()).length, 4);

  await root.query("revoke insert on public.admin_audit from factory_app");
  await assert.rejects(admin.auditedAdmin(operator, "incident", [p1], never), code("unavailable"));
  await root.query("grant insert on public.admin_audit to factory_app");
  assert.equal(calls, 0);

  await owner.query("delete from public.admin_audit");
  const abort = new Error("abort");
  await assert.rejects(
    admin.auditedAdmin(operator, "incident", [p1, p2], async () => {
      throw abort;
    }),
    (error) => error === abort,
  );
  assert.deepEqual(await audit(), [...both(1), ...both(3)]);

  await owner.query("delete from public.admin_audit");
  const reached: string[] = [];
  await assert.rejects(
    admin.auditedAdmin(operator, "incident", [p1, p2], async (_tx, project) => {
      reached.push(project);
      await owner.query("update public.project_grants set state=2 where target_project_id=$1 and grant_kind=3", [p2]);
    }),
    code("not_found"),
  );
  assert.deepEqual(reached, [p1]);
  assert.deepEqual(await audit(), [...both(1), ...both(3)]);

  await assert.rejects(
    admin.auditedAdmin(operator, "incident", [p1], (tx) => tx.query(sql.addNote, p1, -3)),
    code("rejected"),
  );
});

const clear = { untrusted: false, sensitive: false, uSources: [], sSources: [] };
const stillOpen = async () => ({ state: "open" }) as const;
const marked = { ...clear, untrusted: true, uSources: ["source"] };
const worker = actor("writer", "service");
const observation = {
  aggregate: { kind: "item", id: "same" },
  contexts: [{ kind: "item", id: "same" }],
  labelCursor: 1,
  labels: marked,
  inputs: [],
  provenance: {
    provenanceId: "source",
    sourceKind: "unknown",
    producer: worker,
    parentRefs: [],
    observedAt: "2026-01-01T00:00:00.000Z",
    labels: marked,
  },
  causation: { variant: "root", correlationId: "root" },
  servingBuild: "test",
} satisfies Partial<LedgerEntry>;
const activity = { workflowId: "wf", effectSeq: 1, operation: "store", input: { id: 1 } };
const attachment = { kind: "artifact", id: "proof" };
const artifact = {
  ...observation,
  artifactId: "proof",
  digest: digest("bytes"),
  size: 5,
  mediaKind: "text",
  storageRef: "blob",
};
const claim = {
  ...observation,
  inputs: [attachment],
  turn: first.turn,
  input: {
    variant: "claim",
    statement: "one",
    basis: { variant: "reported" },
    clientCallId: "one",
    evidence: [{ variant: "object", ref: attachment }],
  },
} satisfies LedgerEntry;
const protectedTables = [
  "ledger_entries",
  "content_nodes",
  "provenance_records",
  "artifacts",
  "entry_inputs",
  "context_label_events",
  "label_heads",
];
async function repositories(t: TestContext) {
  const db = openRepositories({ ...appConfig, max: 4, ready: { open: true } });
  t.after(() => db.close());
  const owner = await login("factory_migrator");
  t.after(() => owner.end());
  return { db, owner };
}

/** Until this many sessions wait, one behind the other, for the transaction that is open here. */
async function waitBehind(raw: Client, count: number) {
  const text = `with recursive behind(pid) as (select pg_backend_pid() union
    select l.pid from pg_locks l join behind b on b.pid=any(pg_blocking_pids(l.pid)) where not l.granted)
    select count(*)::int-1 as n from behind`;
  for (let i = 0; (await raw.query(text)).rows[0]?.n !== count; i++) {
    assert.ok(i < 400, "The sessions did not wait for each other");
    await setTimeout(10);
  }
}

function ticketStarter(ctx: ProjectContext, builds: number[] = []) {
  return (commandId: string, sourceObjectId = "ticket-1", refusal?: string) =>
    submitIntake(
      ctx,
      {
        commandId,
        operationName: "SubmitIntake",
        target: sourceObjectId,
        preconditions: {},
        payload: { ticketRef: sourceObjectId },
        originalSchemaId: "urn:factory:intake:SubmitIntake:1",
        causation: observation.causation,
        servingBuild: "test",
      },
      {
        connectorInstanceId: "tracker",
        sourceObjectId,
        ticket: { identifier: sourceObjectId, objective: { text: "quoted text", labels: marked } },
        workType: "task",
      },
      (tryNumber) => {
        builds.push(tryNumber);
        return refusal === undefined
          ? { ok: true, value: { itemId: `item-${sourceObjectId}-${tryNumber}`, kind: "start" } }
          : { ok: false, error: refusal };
      },
      (reason) => ({ code: "invalid_request", recovery: { variant: "ref", recoveryRef: reason } }),
    );
}

// An update must see every start that won the lock, and no later start can slip through while it waits.
test("a drain and a ticket start take turns, and a replay cannot reopen the project", async (t) => {
  const { db, owner } = await repositories(t);
  const projectId = "40000000-0000-4000-8000-0000000000a2";
  const other = "40000000-0000-4000-8000-0000000000a3";
  await owner.query("insert into public.projects values ($1,1,2,1),($2,1,2,1)", [projectId, other]);
  const client = proofChannels("admission-owner");
  await enrol(owner, client.actor, [
    [projectId, "owner"],
    [other, "member"],
  ]);
  const scope = await db.resolveScope(client, projectId);
  const member = await db.resolveScope(client, other);
  assert.ok(scope.ok && member.ok);
  const ctx = scope.value;
  const read = () => session.readAdmission(ctx);
  const start = ticketStarter(ctx);
  const change = (commandId: string, payload: { draining: boolean } | { mode: string; maxOpen: number }, at = ctx) => {
    const operationName = "draining" in payload ? "DrainAdmission" : "SetAdmission";
    return session.changeAdmission(
      at,
      {
        commandId,
        operationName,
        target: at.projectId,
        payload,
        preconditions: {},
        originalSchemaId: `urn:factory:intake:${operationName}:1`,
        causation: observation.causation,
        servingBuild: "test",
      },
      {
        projectId: at.projectId,
        kind: "admission",
        id: at.projectId,
        labels: clear,
        schemaId: "urn:factory:intake:Admission:1",
        provenanceRef: commandId,
      },
    );
  };
  const initial = { mode: "manual", maxOpen: 1, revision: 0, draining: false, activeItemIds: [] };
  assert.deepEqual(await read(), initial);
  await assert.rejects(change("Member", { draining: true }, member.value), /Verified owner/);
  const { channel: _, ...unverified } = client;
  const plain = await db.resolveScope({ ...unverified, verifiedOwnerChannel: false }, projectId);
  assert.ok(plain.ok);
  await assert.rejects(change("Unverified", { draining: true }, plain.value), /Verified owner/);
  await assert.rejects(change("Invalid", { mode: "auto", maxOpen: 0 }), /Invalid admission/);
  assert.equal(await readReceipt(ctx, { commandId: "Invalid" }), undefined);
  const race = async (first: () => ReturnType<typeof start>, second: () => ReturnType<typeof start>) => {
    await owner.query("begin");
    try {
      await owner.query("select pg_advisory_xact_lock(hashtextextended($1, 3))", [projectId]);
      const a = first();
      await waitBehind(owner, 1);
      const b = second();
      await waitBehind(owner, 2);
      return Promise.all([a, b]);
    } finally {
      await owner.query("commit");
    }
  };
  const [closed, refused] = await race(
    () => change("Close", { draining: true }),
    () => start("Late"),
  );
  assert.equal(closed.resultingRef?.revision, "1");
  assert.deepEqual(refused.decline?.recovery, { variant: "ref", recoveryRef: "admission_draining" });
  await change("StillClosed", { draining: true });
  assert.deepEqual(await read(), { ...initial, draining: true, revision: 1 });
  assert.deepEqual(await session.readAdmission(member.value), initial);
  const reopen = () => change("Abort", { draining: false });
  const opened = await reopen();
  assert.deepEqual(await read(), { ...initial, revision: 2 });
  assert.deepEqual(await start("Late"), refused);

  const [started] = await race(
    () => start("Early"),
    () => change("Again", { draining: true }),
  );
  assert.equal(started.disposition, "applied");
  assert.deepEqual(await start("Early"), started);
  assert.deepEqual(await reopen(), opened);
  const itemId = started.resultingRef?.id;
  assert.ok(validateItemId(itemId));
  assert.deepEqual(await read(), { ...initial, draining: true, revision: 3, activeItemIds: [itemId] });

  // Changing the policy does not reopen the gate. The start still waiting for the relay occupies one place.
  await change("Raise", { mode: "auto", maxOpen: 2 });
  assert.equal((await start("Blocked", "ticket-2")).disposition, "declined");
  await change("Open", { draining: false });
  assert.deepEqual(await read(), { mode: "auto", maxOpen: 2, revision: 5, draining: false, activeItemIds: [itemId] });
  assert.equal((await start("Second", "ticket-2")).disposition, "applied");
  const move = { projectId: ctx.projectId, itemId, workflowId: `wi/${itemId}` };
  const internal = { ...move, causation: observation.causation };
  await recordItemTransition(
    ctx,
    { ...internal, effectSeq: 1, fromState: "received", toState: "running" },
    {},
    { ...observation, eventId: "running" },
  );
  await recordItemTransition(
    ctx,
    { ...internal, effectSeq: 2, fromState: "running", toState: "paused" },
    {},
    { ...observation, eventId: "paused" },
  );
  assert.equal((await start("Full", "ticket-3")).disposition, "declined");
  const commandKey = "00000000-0000-4000-8000-000000000001";
  await recordItemTransition(
    ctx,
    { ...move, commandKey, effectSeq: 3, fromState: "paused", toState: "stopping" },
    {},
    { ...observation, eventId: "stopping" },
  );
  await change("Lower", { mode: "manual", maxOpen: 1 });
  assert.deepEqual((await read()).activeItemIds, [itemId, "item-ticket-2-1"]);
  assert.equal((await start("Over", "ticket-3")).disposition, "declined");
});

// The policy and open items must describe the same commit, even if a writer commits during the read.
test("admission reads the gate and open items from one snapshot", async (t) => {
  const { db, owner } = await repositories(t);
  const projectId = "40000000-0000-4000-8000-0000000000a4";
  await owner.query("insert into public.projects values ($1,1,2,1)", [projectId]);
  const client = proofChannels("admission-snapshot");
  await enrol(owner, client.actor, [[projectId, "owner"]]);
  const scope = await db.resolveScope(client, projectId);
  assert.ok(scope.ok);
  const read = () => session.readAdmission(scope.value);
  assert.equal((await ticketStarter(scope.value)("Start")).disposition, "applied");
  const before = { mode: "manual", maxOpen: 1, revision: 0, draining: false, activeItemIds: ["item-ticket-1-1"] };
  const after = { ...before, revision: 1, draining: true, activeItemIds: [] };
  assert.deepEqual(await read(), before);

  await owner.query("begin");
  await owner.query(`set local app.project_id='${projectId}'`);
  // Only the open-items query needs this table. It waits while the writer drains and dismisses the start together.
  await owner.query("lock table public.items_projection in access exclusive mode");
  await owner.query(
    "insert into public.admission_policy (project_id,mode,max_open,revision,draining) values ($1,'manual',1,1,true)",
    [projectId],
  );
  await owner.query(
    `update public.intakes set record=record || '{"disposition":"dismissed","rejectionRef":"source_update_failed"}'
     where project_id=$1`,
    [projectId],
  );
  const commit = async () => {
    try {
      await waitBehind(owner, 1);
    } finally {
      await owner.query("commit");
    }
  };
  const [during] = await Promise.all([read(), commit()]);
  assert.deepEqual(during, during.revision === before.revision ? before : after);
  assert.deepEqual(await read(), after);
});

// A ticket with two items at work would be built twice and merged twice. An ended one must be startable again.
test("a ticket has one item at work, and a new try after its end", async (t) => {
  const { relayOnce } = await import("../src/index.ts");
  const { db, owner } = await repositories(t);
  const project = "40000000-0000-4000-8000-0000000000a1";
  await owner.query("insert into public.projects values ($1,1,2,1)", [project]);
  const who = actor("starter", "human");
  await enrol(owner, who, [[project, "owner"]]);
  await enrol(owner, actor("item-writer", "service"), [[project, "member"]]);
  const client = {
    kind: "client",
    actor: { ...who, kind: "human" },
    principalScopeId: "starter",
    accountId: "starter",
    clientId: "starter",
    sessionId: "session",
    verifiedOwnerChannel: false,
    origin: "human",
  } as const;
  const scope = await db.resolveScope(client, project);
  const service = await db.resolveScope(actor("item-writer", "service"), project);
  assert.ok(scope.ok && service.ok);
  const [ctx, control] = [scope.value, service.value];
  const { projectId } = ctx;
  await owner.query(`set app.project_id='${project}'`);

  const builds: number[] = [];
  const start = ticketStarter(ctx, builds);
  const item = ({ disposition, resultingRef }: Awaited<ReturnType<typeof start>>) => [
    disposition,
    resultingRef?.kind,
    resultingRef?.id,
  ];
  const intents = async () =>
    (await owner.query("select target_ref as target,receipt_key,preconditions from public.outbox order by created_at"))
      .rows;

  // The context was active when the caller opened it. Suspension before the write must still win.
  await owner.query("update public.projects set lifecycle=3 where id=$1", [project]);
  assert.deepEqual((await start("Suspended")).decline, {
    code: "unroutable",
    recovery: { variant: "ref", recoveryRef: "project_not_ready" },
  });
  await owner.query("update public.projects set lifecycle=2 where id=$1", [project]);

  const [one, two] = await Promise.all([start("One"), start("Two")]);
  assert.deepEqual([item(one), item(two)].sort(), [
    ["applied", "item", "item-ticket-1-1"],
    ["applied", "running_item", "item-ticket-1-1"],
  ]);
  assert.deepEqual(await intents(), [
    {
      target: "item-ticket-1-1",
      receipt_key: null,
      preconditions: { start: { itemId: "item-ticket-1-1", kind: "start" } },
    },
  ]);
  // The same command gives the same receipt and starts nothing.
  assert.deepEqual(await start("One"), one);
  assert.deepEqual(await readReceipt(ctx, { commandId: "One" }), one);
  await assert.rejects(start("One", "ticket-2"), /IDEMPOTENCY_CONFLICT/);
  assert.deepEqual(builds, [1]);
  const second = item(one)[1] === "item" ? two : one;
  const duplicate = await readIntake(control, second.resultingRef?.provenanceRef ?? "");
  assert.deepEqual(
    [duplicate?.record.disposition, duplicate?.record.rejectionRef, duplicate?.tryNumber],
    ["dismissed", "duplicate_start", null],
  );

  // Another ticket waits for the end of this one, and its refusal names the open item.
  const early = await start("Early", "ticket-2");
  assert.deepEqual(early.decline?.recovery, { variant: "ref", recoveryRef: "open_item:item-ticket-1-1" });

  // Only an end opens the ticket again.
  const itemId = "item-ticket-1-1";
  assert.ok(validateItemId(itemId));
  type State = "received" | "running" | "delivered" | "closed" | "failed";
  const move = (effectSeq: number, fromState: State, toState: State, item: string = itemId, more: object = {}) => {
    assert.ok(validateItemId(item));
    return recordItemTransition(
      control,
      {
        projectId,
        itemId: item,
        workflowId: `wi/${item}`,
        effectSeq,
        fromState,
        toState,
        causation: observation.causation,
        ...more,
      },
      {},
      { ...observation, eventId: `${item}-${effectSeq}` },
    );
  };
  await move(1, "received", "running");
  assert.deepEqual(item(await start("Three")), ["applied", "running_item", itemId]);
  await move(2, "running", "failed");
  assert.deepEqual(item(await start("Four")), ["applied", "item", "item-ticket-1-2"]);

  // An admission that was refused starts no work, and its first outcome stays.
  const refused = await readItemIntake(control, "item-ticket-1-2");
  assert.ok(refused);
  assert.deepEqual(refused.ticket.objective, { text: "quoted text", labels: marked });
  const { intakeId } = refused.record;
  await recordAdmission(control, intakeId, { variant: "dismissed", reason: "source_update_failed" });
  assert.deepEqual((await session.readAdmission(control)).activeItemIds, []);
  const late = await recordAdmission(control, intakeId, {
    variant: "admitted",
    repository: "repo",
    baseRevision: "base",
  });
  assert.deepEqual([late.record.disposition, late.baseRevision], ["dismissed", null]);
  assert.deepEqual(item(await start("Five")), ["applied", "item", "item-ticket-1-3"]);
  const admitted = await readItemIntake(control, "item-ticket-1-3");
  await recordAdmission(control, admitted?.record.intakeId ?? "", {
    variant: "admitted",
    repository: "repo",
    baseRevision: "base",
  });
  assert.equal((await readItemIntake(control, "item-ticket-1-3"))?.baseRevision, "base");
  assert.deepEqual(item(await start("Six")), ["applied", "running_item", "item-ticket-1-3"]);

  // A delivered item is still observed.
  await move(1, "received", "running", "item-ticket-1-3");
  const stage = { stageId: "ship", traversalId: "ship-1" };
  await move(2, "running", "running", "item-ticket-1-3", { enteredStage: stage });
  const evidence = {
    projectId,
    itemId: "item-ticket-1-3",
    ...stage,
    assessmentRef: "passed",
    acceptedRevisionRef: "accepted",
    outputs: [],
    checkpoints: [],
  };
  await move(3, "running", "delivered", "item-ticket-1-3", { stageEvidence: evidence });
  assert.equal((await start("Still", "ticket-2")).disposition, "declined");
  assert.deepEqual((await session.readAdmission(control)).activeItemIds, ["item-ticket-1-3"]);
  await move(4, "delivered", "closed", "item-ticket-1-3");
  // Two tickets at the same moment: one gets in, and a repeat of the other still gets its first answer.
  const pair = await Promise.all([start("Left", "ticket-4"), start("Right", "ticket-5")]);
  assert.deepEqual(pair.map(({ disposition }) => disposition).sort(), ["applied", "declined"]);
  const winner = pair.find(({ disposition }) => disposition === "applied")?.resultingRef?.id ?? "";
  await move(1, "received", "failed", winner);
  assert.deepEqual([await start("Left", "ticket-4"), await start("Right", "ticket-5")], pair);

  // A start refused on its first attempt never ran.
  await start("Seven", "ticket-2");
  await owner.query("update public.outbox set next_try=now()+interval '1 day' where target_ref<>'item-ticket-2-1'");
  const target = {
    check: async () => "absent" as const,
    dispatch: async () => "target_rejected" as const,
    inspect: stillOpen,
    publishWake: async () => {},
  };
  assert.equal((await relayOnce(control, target))?.state, "dead");
  assert.equal((await readWork(control, "item-ticket-2-1"))?.intake?.undelivered, true);
  // Earlier starts are still pending in this fixture. Only the dead first send is accounted for.
  assert.equal(await session.hasOpenItems(control), true);
  await owner.query("update public.outbox set state=2 where kind=1 and state=1");
  assert.equal(await session.hasOpenItems(control), false);
  assert.deepEqual((await session.readAdmission(control)).activeItemIds, []);
  assert.deepEqual(item(await start("Eight", "ticket-2")), ["applied", "item", "item-ticket-2-2"]);

  await move(1, "received", "failed", "item-ticket-2-2");
  // A start that can't be built is a stored refusal and leaves the ticket open.
  const declined = await start("Nine", "ticket-3", "unsupported_work_type");
  assert.deepEqual(declined.decline?.recovery, { variant: "ref", recoveryRef: "unsupported_work_type" });
  assert.deepEqual(await start("Nine", "ticket-3"), declined);
  assert.deepEqual(item(await start("Ten", "ticket-3")), ["applied", "item", "item-ticket-3-1"]);
});

// A lost response or competing writer must never publish a second intent or reuse another principal's receipt.
test("command receipts and dispatch are atomic and scoped to the principal", async (t) => {
  const { db, owner } = await repositories(t);
  for (const name of ["clientA", "clientB"]) {
    const who = actor(name, "human");
    await enrol(owner, who, [
      [p1, "member"],
      [p2, "member"],
    ]);
    for (const project of [p1, p2]) {
      const scope = await db.resolveScope(
        {
          kind: "client",
          actor: { ...who, kind: "human" },
          principalScopeId: name,
          accountId: name,
          clientId: name,
          sessionId: "session",
          verifiedOwnerChannel: false,
          origin: "human",
        },
        project,
      );
      assert.ok(scope.ok);
      const request = {
        commandId: "Same",
        operationName: "send",
        target: "wf",
        preconditions: { expectedRevision: "7" },
        payload: clear,
        originalSchemaId: "urn:factory:common:Labels:1",
        causation: observation.causation,
        servingBuild: "test",
      };
      await assert.rejects(acceptCommand(scope.value, { ...request, payload: {} }), /Invalid outbox intent/);
      const accept = () => acceptCommand(scope.value, request);
      const [a, b] = await Promise.all([accept(), accept()]);
      assert.deepEqual(a, b);
      assert.equal(a.principalScopeId, name);
      assert.equal(a.projectId, project);
      await assert.rejects(acceptCommand(scope.value, { ...request, target: "elsewhere" }), /IDEMPOTENCY_CONFLICT/);
      await owner.query(`set app.project_id='${project}'`);
      assert.deepEqual(
        (
          await owner.query(
            "select preconditions,payload from public.command_receipts join public.outbox on command_key=receipt_key where principal_scope_id=$1",
            [name],
          )
        ).rows,
        [{ preconditions: request.preconditions, payload: request.payload }],
      );
      await owner.query("update public.projects set lifecycle=4 where id=$1", [project]);
      try {
        assert.deepEqual(await accept(), a);
        await assert.rejects(acceptCommand(scope.value, { ...request, commandId: "Archived" }), code("rejected"));
      } finally {
        await owner.query("update public.projects set lifecycle=2 where id=$1", [project]);
      }
    }
  }
});

// A process failure at each write must leave the same durable state as never starting.
test("interrupted activity writes leave neither partial rows nor feed gaps", async (t) => {
  const { db, owner } = await repositories(t);
  await enrol(owner, worker, [
    [p1, "member"],
    [p2, "member"],
  ]);
  const admin = await login("factory");
  t.after(() => admin.end());
  const tables = [
    ...protectedTables,
    "activity_results",
    "aggregate_revisions",
    "feed_heads",
    "fact_feed",
    "inbox",
    "outbox",
  ];
  const counts = async () =>
    (await owner.query(tables.map((table) => `select count(*) from public.${table}`).join(" union all "))).rows;
  await owner.query(`set app.project_id='${p1}'`);
  const before = await counts();
  const scope = await db.resolveScope(worker, p1);
  assert.ok(scope.ok);
  const run = () =>
    recordActivity(scope.value, activity, async (ops) => {
      await ops.raiseContextLabels(observation.aggregate, marked, "source");
      assert.ok(await ops.consume("reader", "event"));
      return {
        result: 1,
        artifacts: [artifact],
        entries: [claim],
        intents: [{ kind: "wake", topic: "work", eventId: "event" }],
      };
    });
  await admin.query(`create sequence public.remaining increment by -1 minvalue 0 maxvalue 100 start 100;
    create function public.interrupt_write() returns trigger language plpgsql security definer as $$
    begin if nextval('public.remaining')=0 then perform pg_terminate_backend(pg_backend_pid()); end if; return new; end $$`);
  try {
    for (const table of tables)
      await admin.query(
        `create trigger crash after insert or update on public.${table} for each row execute function public.interrupt_write()`,
      );
    let finished = false;
    for (let i = 0; i < 50; i++) {
      await admin.query("select setval('public.remaining',$1,false)", [i]);
      try {
        await run();
        finished = true;
        break;
      } catch (error) {
        assert.ok(error instanceof TransactionError);
        assert.deepEqual(await counts(), before);
        assert.equal((await admin.query("select last_value::int as n from public.remaining")).rows[0]?.n, 0);
      }
    }
    assert.ok(finished);
  } finally {
    await admin.query("drop function public.interrupt_write() cascade; drop sequence public.remaining");
  }
  assert.equal(await run(), 1);
  assert.deepEqual(await listPositions(scope.value), [1]);
  const { wire, at } = await relay(t);
  const retry = openRepositories({ ...at, max: 1, ready: { open: true } });
  t.after(() => retry.close());
  const held = await retry.resolveScope(worker, p1);
  assert.ok(held.ok);
  let executions = 0;
  const lost = () => recordActivity(held.value, { ...activity, effectSeq: 99 }, async () => ({ result: ++executions }));
  wire.commit = "lose";
  await assert.rejects(lost(), code("uncertain"));
  wire.commit = "deliver";
  await owner.query("update public.projects set lifecycle=4 where id=$1", [p1]);
  try {
    assert.equal(await lost(), 1);
  } finally {
    await owner.query("update public.projects set lifecycle=2 where id=$1", [p1]);
  }
  assert.equal(executions, 1);
});

// Exercise identical local keys through the repository and a raw service connection with the same scope.
test("project feed, label checks and protected reads follow repository rights", async (t) => {
  const { db, owner } = await repositories(t);
  const app = await login("factory_app");
  t.after(() => app.end());
  const raw = store(t, 1);
  for (const { turn, canary } of [first, second]) {
    const project = turn.projectId;
    const scope = await db.resolveScope(worker, project);
    assert.ok(scope.ok);
    const ctx = scope.value;
    const entry = { ...claim, turn };
    if (project === p2)
      await recordActivity(ctx, activity, async (ops) => {
        await ops.raiseContextLabels(observation.aggregate, marked, "source");
        assert.ok(await ops.consume("reader", "event"));
        return {
          result: 1,
          artifacts: [artifact],
          entries: [entry],
          intents: [{ kind: "wake", topic: "work", eventId: "event" }],
        };
      });
    let calls = 0;
    const append = () =>
      recordActivity(ctx, { ...activity, effectSeq: 2 }, async (ops) => {
        calls++;
        assert.equal(await ops.consume("reader", "event"), false);
        return {
          result: canary,
          entries: [
            entry,
            { ...entry, input: { ...entry.input, variant: "decision", rationale: "why", clientCallId: "two" } },
            {
              ...observation,
              eventId: "local",
              body: { variant: "fact", statement: "done", factType: "saved", subjectId: "same", evidence: [] },
            },
          ],
        };
      });
    assert.deepEqual(await Promise.all([append(), append()]), [canary, canary]);
    assert.equal(calls, 1);
    await assert.rejects(
      recordActivity(ctx, { ...activity, effectSeq: 2, input: { id: 2 } }, async () => ({ result: 0 })),
      /IDEMPOTENCY_CONFLICT/,
    );
    const write = (item: LedgerEntry) =>
      recordActivity(ctx, { ...activity, effectSeq: 3 }, async () => ({ result: 0, entries: [item] }));
    await assert.rejects(write({ ...entry, input: { ...entry.input, statement: "changed" } }), /IDEMPOTENCY_CONFLICT/);
    const next = { ...entry, input: { ...entry.input, clientCallId: "three" } };
    await assert.rejects(write({ ...next, labelCursor: 0 }), /STALE_LABEL_CURSOR/);
    const parent = {
      ...observation.provenance,
      sourceKind: "service",
      provenanceId: "parent-check",
      parentRefs: [attachment.id],
      labels: clear,
    };
    await assert.rejects(write({ ...next, provenance: parent }), code("rejected"));
    await assert.rejects(write({ ...next, input: { ...next.input, statement: "bad\0output" } }), /INVALID_NUL/);
    await assert.rejects(
      write({
        ...next,
        input: { ...next.input, evidence: [{ variant: "object", ref: { kind: "ledger", id: "local" } }] },
      }),
      /MISSING_INPUT/,
    );
    assert.deepEqual(await listPositions(ctx), [1, 2, 3]);
    const [page] = await readLedger(ctx, 0, 1);
    assert.deepEqual(page?.body, entry.input);
    assert.deepEqual(
      (await readLedger(ctx, 1, 2)).map((row) => [row.position, row.body.variant]),
      [
        [2, "decision"],
        [3, "fact"],
      ],
    );
    assert.deepEqual(await readLedger(ctx, 3, 100), []);
    await assert.rejects(readLedger(ctx, 0, 101), /Invalid ledger page/);
    await assert.rejects(readLedger(ctx, -1, 1), /Invalid ledger page/);
    await assert.rejects(app.query("select public.read_ledger(0,101)"), /invalid ledger page/);
    const authorized = await raw.resolveScope(worker, project);
    assert.ok(authorized.ok);
    assert.equal((await raw.withProjectTx(authorized.value, (tx) => tx.query(readPositions))).length, 3);
    await app.query(`set app.project_id='${project}'`);
    for (const name of protectedTables)
      await assert.rejects(app.query(`select * from public.${name}`), { code: "42501" });
    await assert.rejects(app.query("delete from public.outbox"), { code: "42501" });
    assert.deepEqual((await app.query("select distinct project_id from public.visible_ledger")).rows, [
      { project_id: project },
    ]);
    await owner.query(`set app.project_id='${project}'`);
    for (const table of protectedTables) {
      assert.deepEqual((await owner.query(`select distinct project_id from public.${table}`)).rows, [
        { project_id: project },
      ]);
    }
    assert.deepEqual((await owner.query("select revision::int from public.fact_feed order by position")).rows, [
      { revision: 1 },
      { revision: 2 },
      { revision: 3 },
    ]);
  }
});

// A second activity can repeat immutable content and delivery without duplicating either one.
test("artifact metadata, provenance parents and immutable delivery survive retries", async (t) => {
  const { db, owner } = await repositories(t);
  const scope = await db.resolveScope(worker, p1);
  assert.ok(scope.ok);
  const ctx = scope.value;
  const wake = { kind: "wake", topic: "work", eventId: "event" } as const;
  const dispatch = {
    kind: "dispatch",
    target: "wf",
    dedupeKey: "repeat",
    contract: "urn:factory:common:Labels:1",
    payload: clear,
  } as const;
  const retry = (effectSeq: number, change: Partial<Artifact> = {}, payload: typeof clear | typeof marked = clear) =>
    recordActivity(ctx, { ...activity, effectSeq }, async () => ({
      result: 1,
      artifacts: [{ ...artifact, ...change }],
      entries: [claim],
      intents: [wake, { ...dispatch, payload }],
    }));
  await retry(10);
  await retry(11);
  await assert.rejects(retry(12, {}, marked), /IDEMPOTENCY_CONFLICT/);
  for (const change of [
    { size: 6 },
    { storageRef: "elsewhere" },
    { mediaKind: "binary" },
    { retainedUntil: "2030-01-01T00:00:00Z" },
    { labels: { ...marked, uSources: ["source", "higher"] } },
    { labels: { ...marked, sensitive: true, sSources: ["private"] } },
    { provenance: { ...artifact.provenance, provenanceId: "other" } },
  ])
    await assert.rejects(retry(12, change), /IDEMPOTENCY_CONFLICT/);
  await owner.query(`set app.project_id='${p1}'`);
  assert.equal((await owner.query("select from public.outbox where dedupe_key in ('event','repeat')")).rowCount, 2);
  assert.deepEqual(await listPositions(ctx), [1, 2, 3]);
  const provenance = {
    ...observation.provenance,
    provenanceId: "derived",
    sourceKind: "service",
    parentRefs: ["source"],
    labels: clear,
  };
  const derived = { ...claim, provenance, input: { ...claim.input, clientCallId: "derived" } };
  await recordActivity(ctx, { ...activity, effectSeq: 12 }, async () => ({ result: 1, entries: [derived] }));
  assert.deepEqual(await readLedger(ctx, 3, 1).then((rows) => rows[0]?.body), derived.input);
  const foreign = await db.resolveScope(worker, p2);
  assert.ok(foreign.ok);
  assert.deepEqual(await readLedger(foreign.value, 3, 1), []);
  const app = await login("factory_app");
  t.after(() => app.end());
  await app.query(`set app.project_id='${p1}'`);
  const node = { ...artifact, kind: "citation", id: "quote", digest: artifact.digest.slice(7) };
  assert.deepEqual((await app.query("select public.append_content($1) as status", [JSON.stringify(node)])).rows, [
    { status: "inserted" },
  ]);
  const interpretation = {
    ...claim,
    inputs: [{ kind: "citation", id: "quote" }],
    input: {
      ...claim.input,
      variant: "interpretation" as const,
      clientCallId: "cite",
      citationId: "quote",
      quote: "verbatim",
      evidence: [{ variant: "citation" as const, citationId: "quote" }],
    },
  };
  await recordActivity(ctx, { ...activity, effectSeq: 13 }, async () => ({ result: 1, entries: [interpretation] }));
  assert.deepEqual((await readLedger(ctx, 4, 1))[0]?.body, interpretation.input);
});

// Check positive controls around each change so an unavailable database cannot pass as a denial.
test("service admission closes on reconnect and catalog or role drift", async (t) => {
  const admin = await login("factory");
  const gate = plan.readiness("factory_app");
  t.after(async () => {
    await gate.close();
    await admin.end();
  });
  const scope = "project_id = NULLIF(current_setting('app.project_id',true),'')::uuid";
  // PostgreSQL has no NOT ENFORCED syntax for NOT NULL. Simulate that flag only on this disposable history column.
  const enforcement = (enabled: boolean) =>
    `update pg_constraint set conenforced=${enabled} where conrelid='public.schema_migrations'::regclass
      and contype='n' and conkey=array[(select attnum from pg_attribute where attrelid=conrelid and attname='phase')]`;
  const lookupDefinition = (
    await admin.query("select pg_get_functiondef('auth.lookup_run_token(bytea)'::regprocedure) as ddl")
  ).rows[0]?.ddl;
  assert.ok(typeof lookupDefinition === "string");
  const replaceNamed = (args: string) =>
    `set role factory_migrator; drop function public.tombstone(uuid,uuid); ${tombstone(args)}; reset role`;
  for (const [change, restore] of [
    [
      "alter table public.content_nodes disable trigger labels_monotonic",
      "alter table public.content_nodes enable trigger labels_monotonic",
    ],
    ["grant select on public.ledger_entries to factory_app", "revoke select on public.ledger_entries from factory_app"],
    [
      "alter table public.outbox alter column state drop not null",
      "alter table public.outbox alter column state set not null",
    ],
    ["drop index public.outbox_i0", "create index outbox_i0 on public.outbox(project_id,next_try,id) where state=1"],
    [
      "grant set on parameter session_replication_role to factory_app",
      "revoke set on parameter session_replication_role from factory_app",
    ],
    [
      "grant set on parameter session_replication_role to public",
      "revoke set on parameter session_replication_role from public",
    ],
    [
      "grant alter system on parameter work_mem to factory_proxy",
      "revoke alter system on parameter work_mem from factory_proxy",
    ],
    ["alter role all set search_path=public", "alter role all reset search_path"],
    [
      "grant update(phase) on public.schema_migrations to factory_app",
      "revoke update(phase) on public.schema_migrations from factory_app",
    ],
    [
      `alter table public.schema_migrations alter column phase drop not null;
       alter table public.schema_migrations add constraint phase_nn not null phase not valid`,
      `alter table public.schema_migrations drop constraint phase_nn;
       alter table public.schema_migrations alter column phase set not null`,
    ],
    [enforcement(false), enforcement(true)],
    ["select lo_create(12345)", "select lo_unlink(12345)"],
    [
      // Keep the helper outside the application namespaces so only the event trigger causes drift.
      `create function pg_catalog.drift_hook() returns event_trigger language plpgsql as 'begin end;';
       create event trigger drift on ddl_command_start execute function pg_catalog.drift_hook()`,
      "drop event trigger drift; drop function pg_catalog.drift_hook()",
    ],
    [replaceNamed("project_id uuid, entry_id uuid"), replaceNamed(namedArgs)],
    ...["public.tombstone(uuid,uuid)", "auth.tombstone()"].map(
      (other) =>
        [
          `revoke execute on function public.tombstone() from factory_remediation_svc; grant execute on function ${other} to factory_remediation_svc`,
          `revoke execute on function ${other} from factory_remediation_svc; grant execute on function public.tombstone() to factory_remediation_svc`,
        ] as const,
    ),
    [
      "grant execute on function pg_catalog.set_config(text,text,boolean) to public",
      "revoke execute on function pg_catalog.set_config(text,text,boolean) from public",
    ],
    ["alter role factory_proxy bypassrls", "alter role factory_proxy nobypassrls"],
    ["grant factory_remediation_svc to factory_app", "revoke factory_remediation_svc from factory_app"],
    [
      "alter table public.fixture_turns no force row level security",
      "alter table public.fixture_turns force row level security",
    ],
    [
      "alter policy project_scope on public.fixture_turns using(true)",
      `alter policy project_scope on public.fixture_turns using(${scope})`,
    ],
    [
      "alter policy project_scope on public.fixture_turns with check(true)",
      `alter policy project_scope on public.fixture_turns with check(${scope})`,
    ],
    ["alter view public.visible_rows owner to factory", "alter view public.visible_rows owner to factory_migrator"],
    ["grant select on public.protected_rows to factory_app", "revoke select on public.protected_rows from factory_app"],
    [
      "grant select(id) on public.protected_rows to factory_proxy",
      "revoke select(id) on public.protected_rows from factory_proxy",
    ],
    [
      "grant execute on function public.tombstone() to factory_app",
      "revoke execute on function public.tombstone() from factory_app",
    ],
    [
      "grant execute on function auth.lookup_run_token(bytea) to public",
      "revoke execute on function auth.lookup_run_token(bytea) from public",
    ],
    [
      "revoke execute on function auth.lookup_run_token(bytea) from factory_app",
      "grant execute on function auth.lookup_run_token(bytea) to factory_app",
    ],
    [
      "revoke execute on function auth.lookup_run_token(bytea) from factory_proxy",
      "grant execute on function auth.lookup_run_token(bytea) to factory_proxy",
    ],
    [
      "alter function auth.lookup_run_token(bytea) reset search_path",
      "alter function auth.lookup_run_token(bytea) set search_path=pg_catalog,pg_temp",
    ],
    [
      "create or replace function auth.lookup_run_token(bytea) returns jsonb language sql security definer set search_path=pg_catalog,pg_temp as 'SELECT null::jsonb'",
      lookupDefinition,
    ],
    ["create policy extra on public.fixture_turns using (true)", "drop policy extra on public.fixture_turns"],
    ["create schema extra", "drop schema extra"],
    ["create table public.extra(id uuid)", "drop table public.extra"],
    ["create index extra on public.fixture_turns(run_id)", "drop index public.extra"],
    ...["text", "jsonb", "varchar", "bytea"].map(
      (type) =>
        [
          `alter table public.projects add column content ${type}`,
          "alter table public.projects drop column content",
        ] as const,
    ),
  ] as const) {
    assert.equal(await gate.selfCheck(appConfig), true, change);
    await admin.query(change);
    try {
      const check = gate.selfCheck(appConfig);
      assert.equal(gate.open, false);
      assert.equal(await check, false, change);
      assert.equal(await plan.run(config), "stopped", change);
      assert.equal(await plan.verify(config), "stopped", change);
    } finally {
      await admin.query(restore);
    }
  }
  assert.equal(await gate.selfCheck(appConfig), true);
  assert.equal(await plan.verify(config), "ready");
  await gate.close();
  assert.equal(gate.open, false);
});

// A failed batch must roll back only its own writes, preserve earlier progress and keep readers out.
test("resumes a scoped copy and retains the expansion without clearance", async (t) => {
  const owner = await login("factory_migrator");
  t.after(() => owner.end());
  const copy = migrationPlan([
    fixture,
    {
      tables: {
        copied: { scope: "tenant", columns: { project_id: "uuid", id: "integer" }, key: ["project_id", "id"] },
      },
      sql: [hook("begin return null; end;")],
      facts: [["routine", "public", "note_added", "", "trigger", "begin return null; end;"]],
      batches: [p1, p2].map((project) => ({
        project,
        revision: 1,
        sql: `
      with copied as (insert into public.copied select * from public.protected_rows returning *)
      select 1 as revision, 1 as expected, count(*)::int as copied, 0 as mismatches from copied`,
      })),
    },
  ]);
  await owner.query("begin");
  await owner.query(`set local app.project_id='${p2}'`);
  await owner.query("insert into public.protected_rows values ($1,3)", [p2]);
  await owner.query("commit");
  assert.equal(await copy.run(config), "stopped");
  const gate = copy.readiness("factory_app");
  t.after(() => gate.close());
  assert.equal(await gate.selfCheck(appConfig), false);
  for (const project of [p1, p2]) {
    await owner.query("begin");
    await owner.query(`set local app.project_id='${project}'`);
    assert.deepEqual((await owner.query("select id from public.copied")).rows, project === p1 ? [{ id: 1 }] : []);
    if (project === p2) await owner.query("delete from public.protected_rows where id=3");
    await owner.query("commit");
  }
  // The pending copy can now succeed. Verification must still leave it pending.
  assert.equal(await copy.check(config), "stopped");
  assert.equal(await copy.verify(config), "stopped");
  assert.equal(await gate.selfCheck(appConfig), false);
  assert.equal(await copy.run(config), "ready");
  assert.equal(await gate.selfCheck(appConfig), true);
  await owner.query("begin");
  await owner.query(`set local app.project_id='${p2}'`);
  assert.deepEqual((await owner.query("select id from public.copied")).rows, [{ id: 2 }]);
  assert.deepEqual((await owner.query("select id from public.protected_rows")).rows, [{ id: 2 }]);
  await owner.query("rollback");
  await owner.query("update public.schema_migrations set status=2 where sequence=$1", [copy.checksums.length]);
  assert.equal(await gate.selfCheck(appConfig), false);
  assert.equal(await copy.run(config), "stopped");
});

// Each probe runs first on an app login, then with just its guard removed. Both data and DDL roll back.
test("each content guard independently rejects its counterexample", async (t) => {
  const app = await login("factory_app");
  const admin = await login("factory");
  t.after(() => app.end());
  t.after(() => admin.end());
  const run = { kind: "run", id: "producer" };
  const clean = {
    ...observation,
    aggregate: { kind: "item", id: "output" },
    contexts: [run],
    kind: "ledger",
    id: "output",
    digest: digest("output").slice(7),
    labels: clear,
    provenance: { ...observation.provenance, provenanceId: "known", sourceKind: "service", labels: clear },
    header: {},
    body: { variant: "fact", statement: "ok", factType: "saved", subjectId: "output", evidence: [] },
  };
  const citation = { variant: "citation", citationId: "quote" };
  const secret = { ...clear, sensitive: true, sSources: ["private"] };
  const guards: {
    name: string;
    error: string;
    remove: RegExp;
    patch?: object;
    raise?: "before" | "after";
    append?: boolean;
  }[] = [
    {
      name: "append cursor",
      append: true,
      error: "stale",
      remove: /if \(doc->>'labelCursor'.*?end if;/,
      patch: { labelCursor: 0 },
    },
    {
      name: "commit cursor",
      raise: "after",
      error: "invalid label snapshot",
      remove: /or new.label_cursor is distinct.*\n/,
    },
    {
      name: "nonempty contexts",
      append: true,
      error: "invalid contexts",
      remove: /or jsonb_array_length\(doc->'contexts'\)=0/,
      patch: { contexts: [] },
    },
    {
      name: "raised context listed",
      append: true,
      raise: "before",
      error: "missing raised context",
      remove: /if exists \(select from public.context_label_events[^;]+; end if;/,
      patch: { contexts: [clean.aggregate], labels: marked },
    },
    {
      name: "producing context labels",
      raise: "before",
      error: "label regression",
      remove: /union all select labels from public.context_label_events[^;]+?(?=union all select input_labels)/,
      patch: { contexts: [clean.aggregate, run] },
    },
    {
      name: "resolved input labels",
      error: "label regression",
      remove: /union all select input_labels[^;]+?(?=loop)/,
      patch: { inputs: [attachment] },
    },
    {
      name: "provenance labels",
      error: "label regression",
      remove: /select prov->'labels'\s+union all/,
      patch: { provenance: { ...clean.provenance, labels: marked } },
    },
    {
      name: "untrusted source inclusion",
      error: "label regression",
      remove: /\(new.labels->'uSources'\) @> \(required->'uSources'\) and /,
      patch: { labels: { ...marked, uSources: ["other"] }, provenance: { ...clean.provenance, labels: marked } },
    },
    {
      name: "sensitive source inclusion",
      error: "label regression",
      remove: / and \(new.labels->'sSources'\) @> \(required->'sSources'\)/,
      patch: { labels: { ...secret, sSources: ["other"] }, provenance: { ...clean.provenance, labels: secret } },
    },
    {
      name: "untrusted flag",
      error: "invalid label snapshot",
      remove: /or \(new.labels->>'untrusted'.*\n/,
      patch: { labels: { ...clear, untrusted: true } },
    },
    {
      name: "sensitive flag",
      error: "invalid label snapshot",
      remove: /or \(new.labels->>'sensitive'.*\n/,
      patch: { labels: { ...clear, sensitive: true } },
    },
    {
      name: "unknown origin",
      error: "invalid label snapshot",
      remove: /or \(prov->>'sourceKind'.*\n/,
      patch: { provenance: { ...clean.provenance, sourceKind: "unknown" } },
    },
    {
      name: "provenance parent",
      error: "missing parent",
      remove: /if exists \(\s+select from jsonb_array_elements_text[^;]+; end if;/,
      patch: { inputs: [attachment], labels: marked, provenance: { ...clean.provenance, parentRefs: [attachment.id] } },
    },
    {
      name: "evidence object",
      error: "missing evidence input",
      remove: /if new.kind='ledger' and exists[^;]+; end if;/,
      patch: { labels: marked, body: claim.input },
    },
    {
      name: "command output",
      error: "missing evidence input",
      remove: /,\(item->'output'\)/,
      patch: {
        labels: marked,
        body: {
          ...claim.input,
          evidence: [{ variant: "command", command: "run", exitCode: 0, excerpt: "ok", output: attachment }],
        },
      },
    },
    {
      name: "test report",
      error: "missing evidence input",
      remove: /,\(item->'report'\)/,
      patch: {
        labels: marked,
        body: { ...claim.input, evidence: [{ variant: "test", name: "probe", outcome: "passed", report: attachment }] },
      },
    },
    {
      name: "citation item",
      error: "missing evidence input",
      remove: /,\s+\(case when item->>'variant'='citation'.*?end\)/,
      patch: { labels: marked, body: { ...claim.input, evidence: [citation] } },
    },
    {
      name: "interpretation citation",
      error: "missing evidence input",
      remove: /union all select .*where l.body->>'variant'='interpretation'/,
      patch: {
        labels: marked,
        body: {
          ...claim.input,
          variant: "interpretation",
          citationId: "quote",
          quote: "text",
          basis: { variant: "unverified", verifyBy: "read" },
          evidence: [],
        },
      },
    },
    {
      name: "followed entry",
      error: "missing evidence input",
      remove: /union all select .*where l.body \? 'follows'/,
      patch: {
        labels: marked,
        body: {
          ...claim.input,
          follows: { relation: "replaces", entryId: "local" },
          basis: { variant: "unverified", verifyBy: "read" },
          evidence: [],
        },
      },
    },
  ];
  for (const guard of guards)
    await t.test(guard.name, async () => {
      const probe = async (client: Client) => {
        await client.query("begin");
        try {
          if (client === admin) {
            const routine = guard.append ? "append_content(jsonb)" : "labels_monotonic()";
            const definition = (
              await client.query("select pg_get_functiondef($1::regprocedure) as ddl", [`public.${routine}`])
            ).rows[0]?.ddl;
            assert.equal(typeof definition, "string");
            const changed = String(definition).replace(guard.remove, "");
            assert.notEqual(changed, definition);
            await client.query(changed);
            await client.query("set local role factory_app");
          }
          await client.query(`set local app.project_id='${p1}'`);
          const raise = () =>
            client.query("select public.raise_labels($1)", [
              JSON.stringify({ ...run, labels: marked, source: "source" }),
            ]);
          if (guard.raise === "before") await raise();
          const labelCursor = Number((await client.query("select public.lock_labels() as n")).rows[0]?.n);
          const result = await client.query("select public.append_content($1) as outcome", [
            JSON.stringify({ ...clean, labelCursor, ...guard.patch }),
          ]);
          const outcome = result.rows[0]?.outcome;
          if (guard.raise === "after") await raise();
          // An early stale result and a deferred denial are separate guarantees.
          if (guard.error !== "stale") await client.query("set constraints all immediate");
          return outcome;
        } finally {
          await client.query("rollback");
        }
      };
      if (guard.error === "stale") assert.equal(await probe(app), "stale");
      else await assert.rejects(probe(app), { code: "P0001", message: guard.error });
      assert.equal(await probe(admin), "inserted");
    });
});

const now = observation.provenance.observedAt;
const identity = (workflowId: string, effectSeq = 1) => ({ workflowId, effectSeq });

// Concurrent hosts must agree on policy without sharing an operational revision sequence.
test("machine revisions and pointers commit together and policy stays project scoped", async (t) => {
  const { db, owner } = await repositories(t);
  const who = actor("settings-owner");
  await enrol(owner, who, [
    [instance, "owner"],
    [p1, "owner"],
    [p2, "owner"],
  ]);
  const reserved = await db.resolveScope(who, "_instance");
  assert.ok(reserved.ok);
  const shared = reserved.value;
  const source = { layer: "machine", subjectId: "east" } as const;
  const change = {
    ...source,
    expectedRevision: 0,
    effectiveFrom: now,
    values: { "machine.parallelism.max_sessions": 5 },
  };
  const write = () => recordSettingsLayer(shared, identity("east"), change);
  await assert.rejects(
    recordSettingsLayer(shared, identity("bad"), { ...change, values: { "policy.preset": "supervised" } }),
    /Invalid settings layer/,
  );
  assert.equal(await readSettingsLayer(shared, source), undefined);
  // Abort after the pointer has been written, at the end of the transaction.
  await owner.query(
    "create function public.interrupt_pointer() returns trigger language plpgsql as $$begin raise exception 'abort'; end;$$; create trigger interrupt_pointer after insert on public.machines for each row execute function public.interrupt_pointer()",
  );
  try {
    await assert.rejects(write(), code("rejected"));
    assert.equal(await readSettingsLayer(shared, source), undefined);
    assert.equal((await owner.query("select from public.machines")).rowCount, 0);
  } finally {
    await owner.query("drop function public.interrupt_pointer() cascade");
  }
  assert.equal(await write(), 1);
  assert.equal(await write(), 1);
  await assert.rejects(recordSettingsLayer(shared, identity("east", 2), change), /STALE_SETTINGS_LAYER/);
  await assert.rejects(
    recordSettingsLayer(shared, identity("wrong-scope"), {
      ...change,
      layer: "project",
      subjectId: instance,
      values: { "project.parallelism.max_sessions": 3 },
    }),
    /Invalid settings scope/,
  );
  assert.equal(
    await recordSettingsLayer(shared, identity("east", 2), {
      ...change,
      expectedRevision: 1,
      values: { "machine.parallelism.max_sessions": 6 },
    }),
    2,
  );
  await recordSettingsLayer(shared, identity("west"), {
    ...change,
    subjectId: "west",
    values: { "machine.parallelism.max_sessions": 7 },
  });
  const east = await readSettingsLayer(shared, source);
  const west = await readSettingsLayer(shared, { ...source, subjectId: "west" });
  assert.ok(east && west);
  assert.equal(east.revision, 2);
  for (const projectId of [p1, p2]) {
    const scope = await db.resolveScope(who, projectId);
    assert.ok(scope.ok);
    const ctx = scope.value;
    await assert.rejects(recordSettingsLayer(ctx, identity("machine"), change), /Invalid settings scope/);
    const limit = projectId === p1 ? 3 : 4;
    const local = {
      layer: "project",
      subjectId: projectId,
      effectiveFrom: now,
      expectedRevision: 0,
      values: { "project.parallelism.max_sessions": limit },
    } as const;
    await recordSettingsLayer(ctx, identity("local"), local);
    const bind = (machine: SettingsLayerRevision, seq = 1): SnapshotPlacement => ({
      ...identity(`snapshot-${machine.subjectId}`, seq),
      machineId: machine.subjectId,
      resolvedAt: now,
      labels: clear,
      provenanceRef: "settings",
      machine,
    });
    const request = { scope: { projectId }, applyPoint: "next_stage" } as const;
    const save = (placement: SnapshotPlacement): Promise<SettingsSnapshotResult> =>
      recordSnapshot(ctx, placement, request, resolveTestSettings);
    const [a, b]: [SettingsSnapshotResult, SettingsSnapshotResult] = await Promise.all([
      save(bind(east)),
      save(bind(west)),
    ]);
    assert.equal(a.policyVersion, 1);
    assert.equal(b.policyVersion, a.policyVersion);
    assert.equal(a.snapshotRef.revision, "1");
    assert.equal(b.snapshotRef.revision, "1");
    assert.notEqual(a.snapshotHash, b.snapshotHash);
    assert.equal(a.values["project.parallelism.max_sessions"], limit);
    assert.equal(a.values["machine.parallelism.max_sessions"], 6);
    assert.equal(b.values["machine.parallelism.max_sessions"], 7);
    const revisions: SettingsSnapshotResult[] = await Promise.all([save(bind(east, 2)), save(bind(east, 3))]);
    assert.deepEqual(revisions.map((r) => r.snapshotRef.revision).sort(), ["2", "3"]);
    await recordSettingsLayer(ctx, identity("local", 2), {
      ...local,
      expectedRevision: 1,
      values: { "ci.tainted_mode": "deny" },
    });
    assert.equal((await save(bind(west, 2))).policyVersion, 2);
    // The stage still names the first west snapshot, even after the policy changed on that machine.
    await readTogether(ctx, async (read) => {
      const pinned = await read.settingsSnapshotByRef(b.snapshotRef.id);
      assert.equal(pinned?.machineId, "west");
      assert.equal(pinned.revision, 1);
      assert.deepEqual(pinned.values, b.values);
      assert.equal((await read.settingsSnapshot("west"))?.snapshot.policyVersion, 2);
    });
    assert.deepEqual(await recordSnapshot(ctx, bind(east), request, () => assert.fail("resolved replay")), a);
    await assert.rejects(save(bind({ ...east, revision: 99 }, 4)), /STALE_SHARED_LAYER/);
    await owner.query(`set app.project_id='${projectId}'`);
    assert.equal(
      (await owner.query("select distinct policy_hash from public.settings_snapshots where policy_version=1")).rowCount,
      1,
    );
  }
  const app = await login("factory_app");
  t.after(() => app.end());
  for (const table of ["settings_layers", "machine_layers", "policy_revisions", "settings_snapshots", "machines"]) {
    await assert.rejects(app.query(`delete from public.${table}`), { code: "42501" });
    await assert.rejects(
      app.query(`update public.${table} set ${table === "machines" ? "layer_revision=1" : "project_id=null"}`),
      { code: "42501" },
    );
  }
});

// Each counterexample runs again without its guard. Neither the routine edit nor the fixture can commit.
async function probeRoutine<T>(
  client: Client,
  project: string,
  routine: string,
  remove: string | undefined,
  run: () => Promise<T>,
) {
  await client.query("begin");
  try {
    if (remove) {
      const ddl = (await client.query("select pg_get_functiondef($1::regprocedure) as ddl", [routine])).rows[0]?.ddl;
      assert.equal(typeof ddl, "string");
      const changed = String(ddl).replace(remove, "");
      assert.notEqual(changed, ddl);
      await client.query(changed);
      await client.query("set local role factory_app");
    }
    await client.query(`set local app.project_id='${project}'`);
    return await run();
  } finally {
    await client.query("rollback");
  }
}

// A stale insert uses revision zero so that the primary key cannot reject it before the trigger runs.
test("machine pointer guards reject invalid raw revisions", async (t) => {
  const app = await login("factory_app");
  const admin = await login("factory");
  t.after(() => app.end());
  t.after(() => admin.end());
  const stale = "stale machine layer";
  const invalid = "invalid machine revision";
  for (const [name, id, key, revision, message, remove] of [
    ["wrong key", "new", "other", 1, invalid, "new.machine_key<>sha256(convert_to(new.machine_id,'UTF8')) or"],
    [
      "missing first revision",
      "new",
      "new",
      2,
      invalid,
      "or\n    (new.revision<>1 and not exists(select from public.machines where machine_key=new.machine_key))",
    ],
    ["skipped revision", "east", "east", 4, stale, "where machines.layer_revision=excluded.layer_revision-1"],
    ["stale revision", "east", "east", 0, stale, "if not found then raise exception 'stale machine layer'; end if;"],
  ] as const) {
    await t.test(name, async () => {
      const probe = (client: Client, edit?: string) =>
        probeRoutine(client, instance, "public.point_machine()", edit, async () => {
          await client.query(
            `insert into public.machine_layers values
          ($1,$2,sha256(convert_to($3,'UTF8')),$4,sha256(''::bytea),'{}','{}',$5)`,
            [instance, id, key, revision, now],
          );
          await client.query("set constraints all immediate");
        });
      await assert.rejects(probe(app), { code: "P0001", message });
      await probe(admin, remove);
    });
  }
});

// Seed a matching content node before calling the routine, so a failed insert cannot mask a missing guard.
test("citation guards bind authority, evidence and replay independently", async (t) => {
  const app = await login("factory_app");
  const admin = await login("factory");
  t.after(() => app.end());
  t.after(() => admin.end());
  const human = actor("witness");
  const citation: Citation = {
    projectId: p1,
    citationId: "probe",
    kind: "owner_verbatim",
    channel: "cli",
    actor: human,
    labels: clear,
    provenanceRef: "probe-source",
    text: "exact",
    textDigest: digestBytes(Buffer.from("exact")),
    receivedAt: now,
  };
  const guards: {
    name: string;
    patch: Partial<Omit<Citation, "kind">> & { kind?: string };
    remove: string;
    message?: string;
    replay?: boolean;
  }[] = [
    {
      name: "scope",
      patch: { projectId: p2 },
      message: "invalid citation scope",
      remove: `if c->>'projectId' is distinct from (case when p='${instance}'::uuid then '_instance' else p::text end)
 then raise exception 'invalid citation scope'; end if;`,
    },
    { name: "human", patch: { actor: worker }, message: "invalid owner", remove: "a->>'kind'='human' and " },
    {
      name: "delegation",
      patch: { actor: { ...human, onBehalfOf: "another" } },
      message: "invalid owner",
      remove: "and not a ? 'onBehalfOf'",
    },
    {
      name: "intermediary",
      patch: { actor: { ...human, via: "client" } },
      message: "invalid owner",
      remove: "and not a ? 'via'",
    },
    {
      name: "channel",
      patch: { channel: "tracker" },
      message: "invalid owner",
      remove: "and c->>'channel' in ('cli','web','macos','ios','api')",
    },
    {
      name: "quote trust",
      patch: { kind: "quoted_third_party" },
      message: "invalid quote",
      remove: "and c->'labels'->>'untrusted'='true'",
    },
    {
      name: "unknown kind",
      patch: { kind: "other", labels: marked },
      message: "invalid quote",
      remove: "c->>'kind'='quoted_third_party' and ",
    },
    { name: "producer", patch: { actor: actor("someone-else") }, remove: "r.record->'producer'=a and " },
    { name: "text bytes", patch: { text: "changed" }, remove: "and n.digest=sha256(convert_to(c->>'text','UTF8'))" },
    {
      name: "declared digest",
      patch: { textDigest: digestBytes(Buffer.from("changed")) },
      remove: "and c->>'textDigest'='sha256:'||encode(n.digest,'hex')",
    },
    { name: "labels", patch: { labels: marked }, remove: "and n.labels=c->'labels'" },
    { name: "provenance", patch: { provenanceRef: "other" }, remove: "and n.provenance_id=c->>'provenanceRef'" },
    { name: "conflicting body", patch: { channel: "web" }, replay: true, remove: "and body=c" },
  ];
  for (const guard of guards) {
    await t.test(guard.name, async () => {
      const probe = (client: Client, edit?: string) =>
        probeRoutine(client, p1, "public.append_citation(jsonb)", edit, async () => {
          const candidate = { ...citation, ...guard.patch };
          const source = guard.message ? candidate : citation;
          const aggregate = { kind: "citation", id: citation.citationId };
          const node = {
            ...aggregate,
            aggregate,
            contexts: [aggregate],
            inputs: [],
            digest: citation.textDigest.slice(7),
            labels: source.labels,
            labelCursor: Number((await client.query("select public.lock_labels() as n")).rows[0]?.n),
            provenance: {
              ...observation.provenance,
              sourceKind: "owner",
              provenanceId: citation.provenanceRef,
              producer: source.actor,
              labels: source.labels,
            },
          };
          assert.equal(
            (await client.query("select public.append_content($1) as status", [JSON.stringify(node)])).rows[0]?.status,
            "inserted",
          );
          const append = async (value: typeof candidate) =>
            (await client.query("select public.append_citation($1) as saved", [JSON.stringify(value)])).rows[0]?.saved;
          if (guard.replay) {
            assert.equal(await append(citation), true);
            assert.equal(await append(citation), true);
          }
          return append(candidate);
        });
      if (guard.message) await assert.rejects(probe(app), { code: "P0001", message: guard.message });
      else assert.equal(await probe(app), false);
      assert.equal(await probe(admin, guard.remove), true);
    });
  }
  // A second node matches the bytes but differs in exactly one key. The real target satisfies the FK.
  for (const [name, project, kind, id, version, remove, replay] of [
    ["node project", p2, "citation", "probe", 1, "and n.project_id=p", false],
    ["node kind", p1, "artifact", "probe", 1, "and n.kind='citation'", false],
    ["node id", p1, "citation", "other", 1, "and n.id=c->>'citationId'", false],
    ["node version", p1, "citation", "probe", 2, "and n.version=1", false],
    ["replay project", p2, "citation", "probe", 1, " project_id=p and", true],
    ["replay id", p1, "citation", "other", 1, "and citation_id=c->>'citationId'", true],
  ] as const) {
    await t.test(name, async () => {
      const probe = (edit?: string) =>
        probeRoutine(admin, p1, "public.append_citation(jsonb)", edit, async () => {
          await admin.query("reset role");
          // In this rolled-back transaction alone, let the routine owner see the decoy across RLS.
          if (project === p2) {
            await admin.query("alter table public.content_nodes no force row level security");
            await admin.query("alter table public.provenance_records no force row level security");
            await admin.query("alter table public.citations no force row level security");
          }
          for (const tenant of new Set([p1, project]))
            await admin.query("insert into public.provenance_records values ($1,$2,$3)", [
              tenant,
              citation.provenanceRef,
              JSON.stringify({ producer: human }),
            ]);
          await admin.query(
            `insert into public.content_nodes values
          ($1,'citation','probe',1,sha256('wrong'::bytea),$6,$7,0,'citation','probe','[]'),
          ($2,$3,$4,$5,sha256('exact'::bytea),$6,$7,0,'citation','probe','[]')`,
            [p1, project, kind, id, version, JSON.stringify(clear), citation.provenanceRef],
          );
          if (replay)
            await admin.query(
              "insert into public.citations values ($1,$2,null,'owner_verbatim','cli',$3,$4,'citation',1)",
              [project, id, JSON.stringify(human), JSON.stringify(citation)],
            );
          await admin.query("set local role factory_app");
          return (await admin.query("select public.append_citation($1) as saved", [JSON.stringify(citation)])).rows[0]
            ?.saved;
        });
      assert.equal(await probe(), false);
      assert.equal(await probe(remove), true);
    });
  }
});

// Rework must invalidate old evidence, and a rejected write must leave the ledger and every projection unchanged.
test("item facts rebuild the route, lineage and edge counts within each project", async (t) => {
  const { db } = await repositories(t);
  const movedAt = new Map<string, Date | undefined>();
  for (const projectId of [p1, p2]) {
    const scope = await db.resolveScope(worker, projectId);
    assert.ok(scope.ok);
    const ctx = scope.value;
    const itemId = "task";
    const parent = "origin";
    assert.ok(validateItemId(itemId) && validateItemId(parent));
    const fact = (eventId: string) => ({ ...observation, eventId });
    const start = {
      projectId,
      itemId,
      ...identity("wi/task"),
      fromState: "received",
      toState: "triaging",
      causation: observation.causation,
    } as const;
    await recordItemTransition(
      ctx,
      { ...start, itemId: parent, workflowId: "wi/origin" },
      { expectedRevision: 0 },
      fact("origin-start"),
    );
    const link = (kind: ItemLink["kind"]): ItemLink => ({
      projectId,
      sourceItemId: parent,
      targetItemId: itemId,
      kind,
      evidenceRef: "origin-start",
    });
    await assert.rejects(
      recordItemTransition(ctx, start, { expectedRevision: 0, links: [link("relates")] }, fact("begin-item")),
      /Invalid item link/,
    );
    await recordItemTransition(
      ctx,
      start,
      { expectedRevision: 0, links: [link(projectId === p1 ? "spawned" : "blocks")] },
      fact("begin-item"),
      [],
      addWaitForEdge,
    );
    assert.equal((await readItem(ctx, itemId))?.depth, projectId === p1 ? 1 : 0);
    await recordItemTransition(
      ctx,
      { ...start, effectSeq: 2, fromState: "triaging", toState: "ready" },
      { expectedRevision: 1, workType: "ticket" },
      fact("ready-item"),
    );
    const firstPass = { stageId: "build", traversalId: "build1" };
    await recordItemTransition(
      ctx,
      { ...start, effectSeq: 3, fromState: "ready", toState: "running" },
      { expectedRevision: 2, enter: firstPass },
      fact("running-item"),
    );
    const outputRef = projectId === p1 ? "localA" : "localB";
    await recordActivity(ctx, { ...identity("produce"), operation: "produce", input: {} }, async (ops) => ({
      result: true,
      artifacts: [{ ...artifact, artifactId: outputRef, labelCursor: await ops.labelCursor() }],
    }));
    const stageEvidence = {
      projectId,
      itemId,
      ...firstPass,
      assessmentRef: "assessment",
      outputs: [{ outputId: "code", outputRef }],
      checkpoints: [],
    };
    const pass: TransitionRecordRequest = {
      ...start,
      effectSeq: 4,
      fromState: "running",
      toState: "running",
      stageEvidence,
    };
    const change = { expectedRevision: 3, edge: { edgeId: "repeat", cap: 2 }, headRevision: "head" };
    await assert.rejects(
      recordItemTransition(ctx, pass, { ...change, expectedRevision: 2 }, fact("pass")),
      /STALE_ITEM/,
    );
    const missingArtifact = {
      ...stageEvidence,
      outputs: [{ outputId: "code", outputRef: projectId === p2 ? "localA" : "missing" }],
    };
    await assert.rejects(
      recordItemTransition(ctx, { ...pass, stageEvidence: missingArtifact }, change, fact("pass")),
      code("rejected"),
    );
    assert.deepEqual(await readStageOutputs(ctx, itemId), []);
    const save = () => recordItemTransition(ctx, pass, change, fact("pass"));
    const receipt = await save();
    assert.deepEqual(await save(), receipt);
    const changed = { ...stageEvidence, outputs: [{ outputId: "code", outputRef: "proof" }] };
    await assert.rejects(
      recordItemTransition(ctx, { ...pass, stageEvidence: changed }, change, fact("pass")),
      /IDEMPOTENCY_CONFLICT/,
    );
    await assert.rejects(
      recordItemTransition(
        ctx,
        { ...pass, effectSeq: 5, stageEvidence: changed },
        { ...change, expectedRevision: 4 },
        fact("overwrite"),
      ),
      /IDEMPOTENCY_CONFLICT/,
    );
    assert.deepEqual(await readStageOutputs(ctx, itemId), [
      { outputId: "code", outputRef, traversalId: "build1", headRevision: "head" },
    ]);
    assert.deepEqual((await rebuildFromLedger(ctx)).get(itemId)?.outputs, await readStageOutputs(ctx, itemId));
    const rework = { ...start, fromState: "running", toState: "running", effectSeq: 5 } as const;
    const next = { expectedRevision: 4, edge: change.edge, enter: { ...firstPass, traversalId: "build2" } };
    const before = await listPositions(ctx);
    await assert.rejects(recordItemTransition(ctx, rework, next, fact("pass")), /IDEMPOTENCY_CONFLICT/);
    assert.deepEqual(await listPositions(ctx), before);
    assert.equal((await readItem(ctx, itemId))?.revision, 4);
    await recordItemTransition(ctx, rework, next, fact("rework"));
    assert.deepEqual(await readStageOutputs(ctx, itemId), []);
    assert.deepEqual((await rebuildFromLedger(ctx)).get(itemId)?.outputs, []);
    await assert.rejects(
      recordItemTransition(ctx, { ...pass, effectSeq: 6 }, { expectedRevision: 5 }, fact("late")),
      /STALE_TRAVERSAL/,
    );
    await assert.rejects(
      recordItemTransition(ctx, { ...rework, effectSeq: 6 }, { expectedRevision: 5, edge: change.edge }, fact("extra")),
      /EDGE_CAP_EXCEEDED/,
    );
    await assert.rejects(
      recordItemTransition(ctx, { ...rework, effectSeq: 6 }, { expectedRevision: 5, enter: firstPass }, fact("reuse")),
      /Invalid traversal/,
    );
    await assert.rejects(
      recordItemTransition(
        ctx,
        { ...rework, effectSeq: 6 },
        { expectedRevision: 5, edge: { edgeId: "repeat" } },
        fact("extra"),
      ),
      /Missing edge cap/,
    );
    // Append out of key order and shadow only one of the first stage's outputs.
    const earlier = "alpha";
    assert.ok(validateItemId(earlier));
    await recordItemTransition(
      ctx,
      { ...start, itemId: earlier, workflowId: "wi/alpha" },
      { expectedRevision: 0 },
      fact("alpha-start"),
    );
    const verify = { stageId: "verify", traversalId: "verify1" };
    const build = {
      ...stageEvidence,
      ...next.enter,
      outputs: [
        { outputId: "report", outputRef },
        { outputId: "code", outputRef },
      ],
    };
    await recordItemTransition(
      ctx,
      { ...pass, effectSeq: 6, stageEvidence: build },
      {
        expectedRevision: 5,
        edge: { edgeId: "advance" },
        enter: verify,
        links: [{ ...link("informs"), sourceItemId: earlier }, link("informs")],
      },
      fact("built"),
    );
    const proof = "verified";
    await recordActivity(ctx, { ...identity("produce", 2), operation: "verify", input: {} }, async (ops) => ({
      result: true,
      artifacts: [{ ...artifact, artifactId: proof, labelCursor: await ops.labelCursor() }],
    }));
    const checked = { ...stageEvidence, ...verify, outputs: [{ outputId: "code", outputRef: proof }] };
    await recordItemTransition(
      ctx,
      { ...pass, effectSeq: 7, stageEvidence: checked },
      { expectedRevision: 6, headRevision: "verified-head" },
      fact("verified-item"),
    );
    assert.deepEqual(await readStageOutputs(ctx, itemId), [
      { outputId: "code", outputRef: proof, traversalId: "verify1", headRevision: "verified-head" },
      { outputId: "report", outputRef, traversalId: "build2", headRevision: null },
    ]);
    // One writer in order needs no expected revision. The wait for CI ends with the next record, the reason stays.
    const again = { stageId: "build", traversalId: "build3" };
    const move = (effectSeq: number, change: Partial<TransitionRecordRequest>, eventId = `move-${effectSeq}`) =>
      recordItemTransition(ctx, { ...rework, effectSeq, ...change }, {}, fact(eventId));
    assert.equal((await move(8, { enteredStage: again })).revision, 8);
    const ciWaitUntil = "2030-01-01T00:00:00.000Z";
    await move(9, { ciWaitUntil });
    const waiting = await readWork(ctx, itemId);
    assert.deepEqual(waiting?.traversal, { ...again, traversalSeq: 4 });
    assert.deepEqual([waiting.item?.ciWaitUntil, waiting.item?.endReason], [ciWaitUntil, null]);
    movedAt.set(projectId, waiting.movedAt);
    const end = () => move(10, { toState: "failed", reasonRef: "ci_failed" });
    assert.deepEqual(await end(), await end());
    await move(11, { fromState: "failed", toState: "failed" }, `last-${projectId}`);
    const over = (await readWork(ctx, itemId))?.item;
    assert.deepEqual(
      [over?.status, over?.ciWaitUntil, over?.endReason, over?.revision],
      ["failed", null, "ci_failed", 11],
    );
    await assert.rejects(move(12, {}), /STALE_ITEM/);
    const rebuilt = await rebuildFromLedger(ctx);
    assert.equal(rebuilt.size, 3);
    for (const [id, { item, outputs }] of rebuilt) {
      assert.deepEqual(await readStageOutputs(ctx, id), outputs);
      assert.deepEqual(await readItem(ctx, id), item);
    }
  }
  const app = await login("factory_app");
  t.after(() => app.end());
  // Both projects have a "move-9". Each gets the time of its own, and none for a fact that only the other one has.
  const admin = await login("factory_migrator");
  t.after(() => admin.end());
  const own = async (projectId: string) => {
    await admin.query(`set app.project_id='${projectId}'`);
    const { rows } = await admin.query(
      "select committed_at from public.fact_feed where project_id=$1 and event_id='move-9'",
      [projectId],
    );
    return rows[0]?.committed_at;
  };
  assert.deepEqual(
    [...movedAt],
    [
      [p1, await own(p1)],
      [p2, await own(p2)],
    ],
  );
  assert.notDeepEqual(movedAt.get(p1), movedAt.get(p2));
  const known = async (eventId: string) =>
    (await app.query("select public.fact_recorded_at($1) as at", [eventId])).rows[0]?.at;
  await app.query(`set app.project_id='${p1}'`);
  assert.ok((await known(`last-${p1}`)) instanceof Date);
  assert.equal(await known(`last-${p2}`), null);
  await assert.rejects(app.query("update public.stage_outputs set output_ref='proof'"), { code: "42501" });
  await assert.rejects(app.query("delete from public.stage_outputs"), { code: "42501" });
  assert.deepEqual((await app.query("select output_ref from public.stage_outputs where traversal_id='build1'")).rows, [
    { output_ref: "localA" },
  ]);
});

// The losing writer must leave no fact, link or revision, even when each proposal alone is valid.
test("item writers serialize revisions and reject wait cycles", async (t) => {
  const { db } = await repositories(t);
  const scope = await db.resolveScope(worker, p1);
  assert.ok(scope.ok);
  const ctx = scope.value;
  type Id = ItemLink["sourceItemId"];
  function item(id: string) {
    assert.ok(validateItemId(id));
    return id;
  }
  const a = item("wait-a");
  const b = item("wait-b");
  const c = item("wait-c");
  const d = item("wait-d");
  const write = (itemId: Id, effectSeq: number, sources: Id[] = []) => {
    const links = sources.map(
      (sourceItemId): ItemLink => ({
        projectId: p1,
        sourceItemId,
        targetItemId: itemId,
        kind: "blocks",
        evidenceRef: "cause",
      }),
    );
    return recordItemTransition(
      ctx,
      {
        projectId: p1,
        itemId,
        ...identity(`wi/${itemId}`, effectSeq),
        fromState: effectSeq === 1 ? "received" : "triaging",
        toState: effectSeq === 1 ? "triaging" : "ready",
        causation: observation.causation,
      },
      { expectedRevision: effectSeq === 1 ? 0 : 1, links },
      { ...observation, eventId: `${itemId}-${effectSeq}` },
      [],
      addWaitForEdge,
    );
  };
  await write(a, 1);
  await write(b, 1, [a]);
  await write(c, 1, [b]);
  await write(d, 1);
  const app = await login("factory_app");
  t.after(() => app.end());
  await app.query(`set app.project_id='${p1}'`);
  await t.test("raw self link", async () => {
    await assert.rejects(
      app.query("insert into public.item_links values ($1,'wait-a','wait-a','blocks','cause')", [p1]),
      { code: "23514" },
    );
  });
  const before = await listPositions(ctx);
  await assert.rejects(write(a, 2, [d, c]), /wait_cycle/);
  assert.deepEqual(await listPositions(ctx), before);
  assert.deepEqual((await readItem(ctx, a))?.links, []);
  const observer = await login("factory");
  t.after(() => observer.end());
  const race = async (left: () => Promise<unknown>, right: () => Promise<unknown>, reason: RegExp) => {
    // Release only after both writers have reached the same lock, before either can read the graph.
    await app.query("begin");
    await app.query("select public.lock_labels()");
    const pending = Promise.allSettled([left(), right()]);
    let blocked = 0;
    try {
      const deadline = Date.now() + 4000;
      do {
        blocked = (
          await observer.query(`select from pg_stat_activity where usename='factory_app'
          and wait_event_type='Lock' and query like '%public.lock_labels()%'`)
        ).rows.length;
      } while (blocked < 2 && Date.now() < deadline);
    } finally {
      await app.query("rollback");
    }
    const results = await pending;
    assert.equal(blocked, 2);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    for (const r of results) if (r.status === "rejected") assert.match(String(r.reason), reason);
  };
  await race(
    () => write(a, 2, [d]),
    () => write(d, 2, [a]),
    /wait_cycle/,
  );
  const incoming = async (id: Id) => (await readItem(ctx, id))?.links.length ?? 0;
  assert.equal((await incoming(a)) + (await incoming(d)), 1);
  await race(
    () => write(b, 2),
    () => write(b, 3),
    /STALE_ITEM/,
  );
  assert.equal((await readItem(ctx, b))?.revision, 2);
  assert.equal((await listPositions(ctx)).length, before.length + 2);
});

// A human actor alone cannot prove a channel. Identical item and citation keys must never widen a listing.
test("owner citations require the authenticated channel and list only local rows", async (t) => {
  const { db, owner } = await repositories(t);
  const human = { instanceId: "local", actorId: "author", kind: "human" } as const;
  await enrol(owner, human, [
    [p1, "owner"],
    [p2, "owner"],
    [instance, "owner"],
  ]);
  const client = {
    kind: "client",
    actor: human,
    origin: "human",
    verifiedOwnerChannel: true,
    channel: "cli",
    principalScopeId: "author",
    accountId: "account",
    sessionId: "session",
    clientId: "cli",
  } as const;
  const itemId = "task";
  assert.ok(validateItemId(itemId));
  for (const projectId of [p1, p2]) {
    const scope = await db.resolveScope(client, projectId);
    const unverified = await db.resolveScope(human, projectId);
    const service = await db.resolveScope(worker, projectId);
    assert.ok(scope.ok && unverified.ok && service.ok);
    const text = projectId === p1 ? "First\r\nline" : "Second";
    const citation: Citation = {
      citationId: "owner",
      projectId,
      itemId,
      kind: "owner_verbatim",
      channel: "cli",
      text,
      textDigest: digestBytes(Buffer.from(text)),
      actor: human,
      receivedAt: now,
      labels: clear,
      provenanceRef: "original",
    };
    const source = {
      ...observation.provenance,
      provenanceId: "original",
      sourceKind: "owner",
      producer: human,
      labels: clear,
    };
    const write = (ctx: ProjectContext, c = citation) => recordCitation(ctx, identity("cite"), c, source);
    await assert.rejects(
      write(scope.value, { ...citation, projectId: projectId === p1 ? p2 : p1 }),
      /Invalid citation authority/,
    );
    await assert.rejects(write(unverified.value), /Invalid citation authority/);
    await assert.rejects(write(service.value, { ...citation, actor: worker }), /Invalid citation authority/);
    await assert.rejects(write(scope.value, { ...citation, channel: "web" }), /Invalid citation authority/);
    await assert.rejects(write(scope.value, { ...citation, kind: "quoted_third_party" }), /Invalid citation evidence/);
    await assert.rejects(write(scope.value, { ...citation, text: "changed" }), /Invalid citation evidence/);
    assert.equal(await write(scope.value), "owner");
    assert.equal(await write(scope.value), "owner");
    await assert.rejects(
      recordCitation(
        scope.value,
        identity("cite", 2),
        { ...citation, text: "changed", textDigest: digestBytes(Buffer.from("changed")) },
        source,
      ),
      /IDEMPOTENCY_CONFLICT/,
    );
    if (projectId === p2)
      await recordCitation(scope.value, identity("cite", 3), { ...citation, citationId: "second" }, source);
  }
  for (const project of [p1, p2]) {
    const scope = await db.resolveScope(client, project);
    assert.ok(scope.ok);
    const rows = await listCitations(scope.value, itemId);
    assert.equal(rows.length, project === p1 ? 1 : 2);
    assert.ok(rows.every((c) => c.projectId === project && c.text === (project === p1 ? "First\r\nline" : "Second")));
    assert.deepEqual(await listCitations(scope.value, "missing"), []);
  }
  const reserved = await db.resolveScope(client, "_instance");
  assert.ok(reserved.ok);
  const text = "quoted";
  const quote: Citation = {
    projectId: "_instance",
    itemId,
    citationId: "owner",
    actor: human,
    kind: "quoted_third_party",
    channel: "cli",
    labels: marked,
    receivedAt: now,
    provenanceRef: "quote",
    text,
    textDigest: digestBytes(Buffer.from(text)),
  };
  assert.equal(
    await recordCitation(reserved.value, identity("cite"), quote, {
      ...observation.provenance,
      producer: human,
      provenanceId: "quote",
    }),
    quote.citationId,
  );
  assert.deepEqual(await listCitations(reserved.value, itemId), [quote]);
  const app = await login("factory_app");
  t.after(() => app.end());
  await assert.rejects(app.query("select count(*) from public.citations"), { code: "42501" });
});

// Approvals and effects
import { after } from "node:test";
import { isDeepStrictEqual } from "node:util";
import * as C from "@acharapakha/factory-contracts";
import { approvalScopeDigest, stepScopeDigest } from "@acharapakha/factory-contracts/digest";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import { approvalPolicy, effectMachines, localProof, postgresStepUpConformance } from "@acharapakha/factory-testkit";
import {
  effectTransaction,
  keepShipRecord,
  type Reads,
  readApproval,
  readEffect,
  readReleaseReceipt,
  readTogether,
  recordApproval,
  StorageError,
  StorageRefusal,
  stepUpStore,
} from "../src/index.ts";

const proofChannels = (name: string, sessionId = "session") =>
  ({
    kind: "client",
    actor: { instanceId: "local", actorId: name, kind: "human" },
    origin: "human",
    verifiedOwnerChannel: true,
    channel: "cli",
    principalScopeId: name,
    accountId: "account",
    sessionId,
    clientId: "cli",
  }) as const;
async function desk(t: TestContext, name: string) {
  const { db, owner } = await repositories(t);
  const client = proofChannels(name);
  await enrol(owner, client.actor, [
    [p1, "owner"],
    [p2, "owner"],
    [instance, "owner"],
  ]);
  async function context(project: string, principal = client) {
    const scope = await db.resolveScope(principal, project);
    assert.ok(scope.ok);
    return scope.value;
  }
  return { owner, client, context };
}
function command(value: string) {
  assert.ok(C.validateCommandId(value));
  return value;
}
type Write = Parameters<typeof recordApproval>[3];
function deskWrite(ctx: ProjectContext, client: C.ClientPrincipal) {
  let seq = 0;
  return (write: Write, principal = client) =>
    recordApproval(
      ctx,
      {
        ...identity(`desk-${client.principalScopeId}-${client.sessionId}`, ++seq),
        operation: "approval",
        input: seq,
      },
      approvalPolicy,
      write,
      principal,
    );
}
const itemWait = { kind: "item", itemId: "ticket" } as const;
/** An item of its own, because one has a single open request. */
const waitOf = (approvalId: string) => ({ kind: "item", itemId: `ticket-${approvalId}` }) as const;
const bindingDigest = digest("binding");
const operationKey = "publish";
const destination = {
  effectClass: "pr_comment",
  targetRef: "target",
  audience: digest("readers"),
  reach: "outside",
  shipping: true,
  triggersExecutor: "no",
  factsRevision: "revision",
  checkedAt: now,
} as const;
function gateScope(approvalId: string) {
  const evidenceDigest = digest("evidence");
  const steps = ["first", "second"].map((stepId) => {
    const step = {
      operationKey,
      stepId,
      action: "post",
      targetRef: { system: "host", object: stepId },
      audience: destination.audience,
      artifactRevision: "revision",
      finalRepresentationDigest: digest(stepId),
      evidenceDigest,
      conditions: [],
      maximumInvocations: 1 as const,
    };
    return { ...step, stepScopeDigest: stepScopeDigest(step) };
  });
  const scope = {
    approvalId,
    kind: "gate" as const,
    actorRef: worker,
    approverEligibilityRef: "owners",
    policyRevision: "revision",
    riskTier: "T3" as const,
    evidenceRefs: ["review"],
    evidenceDigest,
    steps,
  };
  return { ...scope, scopeDigest: approvalScopeDigest(scope) };
}
function proofFor(scope: C.ApprovalScope) {
  const { approvalId, scopeDigest: expectedDigest } = scope;
  const challengeId = `challenge-${approvalId}`;
  const subject = { variant: "approval", approvalId, expectedDigest } as const;
  const proof = { challengeId, approvalId, aggregateDigest: expectedDigest, method: "recovery" } as const;
  const response = {
    commandId: command(`approve-${approvalId}`),
    approvalId,
    decision: "approve",
    expectedDigest,
    stepUpEvidenceRef: challengeId,
  } as const;
  const issue: Write = async ({ area }) => ({ result: await area.issue(challengeId, subject) });
  const approve: Write = async ({ area }) => ({ result: await area.decide(response, true, proof) });
  return { issue, approve, proof, response, subject };
}

test("complete publications of one item give the broker its bodies in newest approval order", async (t) => {
  const { owner, ctx, other } = await freshProjects(t, "publications");
  const { projectId } = ctx;
  await owner.query(`set app.project_id='${projectId}'`);
  const item = "published-item";
  for (const [id, at, itemId, state, effectClass] of [
    ["second", 20, item, "complete", "open_pr"],
    ["first", 10, item, "complete", "open_pr"],
    ["other", 30, "other-item", "complete", "open_pr"],
    ["unfinished", 40, item, "in_progress", "open_pr"],
    ["merged", 50, item, "complete", "merge"],
  ] as const) {
    await owner.query("insert into public.operations values ($1,$2,$2,'digest',$3,$4,'binding',$5)", [
      projectId,
      id,
      { scope: { projectId, itemId }, effectClass },
      state,
      { private: id },
    ]);
    await owner.query(
      `insert into public.approvals(project_id,approval_id,item_id,scope,binding_digest,state,opened_at,changed_at)
       values ($1,$2,$3,$4,'binding','consumed',$5,$5)`,
      [projectId, id, itemId, { steps: [{ operationKey: id }, { operationKey: id }] }, at],
    );
  }
  assert.deepEqual(await readTogether(ctx, (read) => read.publications(item)), [
    { openedAt: 20, body: { private: "second" } },
    { openedAt: 10, body: { private: "first" } },
  ]);
  assert.deepEqual(await readTogether(other, (read) => read.publications(item)), []);
});

// Waiters survive replacement. A second successor, wrong item, altered scope and changed receipt must all fail.
test("approval waiters and successors stay with one item and project", async (t) => {
  const { client, context } = await desk(t, "waiter");
  const ctx = await context(p1);
  const write = deskWrite(ctx, client);
  const scope = gateScope("old");
  const run = { kind: "run", itemId: "ticket", runId: "run", assignmentId: "assignment" } as const;
  const open = (
    value: C.ApprovalScope,
    waiter: { kind: "run"; itemId: string; runId: string; assignmentId: string } | { kind: "item"; itemId: string },
    previousApprovalId?: string,
  ) =>
    write(async ({ area }) => {
      await area.open({ scope: value, waiter, bindingDigest, ...(previousApprovalId ? { previousApprovalId } : {}) });
      return { result: true };
    });
  const altered = structuredClone(scope);
  Reflect.set(altered.steps[0] ?? {}, "maximumInvocations", 2);
  await assert.rejects(
    write(async ({ area }) => {
      await area.open({ scope, waiter: run, bindingDigest, bundle: { operationKey, items: [], labels: clear } });
      return { result: true };
    }),
    /invalid_request: approval/,
  );
  await assert.rejects(open(altered, run), /invalid_request: approval/);
  await assert.rejects(open({ ...scope, scopeDigest: digest("substitution") }, run), /invalid_request: approval/);
  await assert.rejects(open(scope, { ...run, assignmentId: "" }), /invalid_request: approval waiter/);
  await open(scope, run);
  assert.equal(await readApproval(await context(p2), "old"), null);
  assert.deepEqual((await readApproval(ctx, "old"))?.waiter, run);
  await assert.rejects(open(gateScope("new"), itemWait, "old"), /approval_conflict/);
  const pendingOld = await readApproval(ctx, "old");
  assert.equal(pendingOld?.voidedAt, null);
  await write(async ({ area }) => ({ result: await area.close("old", "digest_changed") }));
  // The owner can later see why and when the question went away.
  const voided = await readApproval(ctx, "old");
  assert.ok(voided?.state.tag === "voided" && voided.voidedAt !== null);
  assert.equal(voided.state.cause, "digest_changed");
  assert.ok(Math.abs(voided.voidedAt - Date.now()) < 60_000);
  await assert.rejects(open(gateScope("new"), { ...itemWait, itemId: "other" }, "old"), /approval_conflict/);
  await open(gateScope("new"), itemWait, "old");
  await assert.rejects(open(gateScope("fork"), itemWait, "old"), /approval_conflict/);
  assert.equal((await readApproval(ctx, "old"))?.successorApprovalId, "new");
  assert.equal((await readApproval(ctx, "new"))?.previousApprovalId, "old");
  const receipt = {
    destination,
    audience: destination.audience,
    sourceLabels: marked,
    payloadDigest: digest("copy"),
    approver: client.actor,
    policyRevision: "revision",
  };
  const release = (body: C.ReleaseReceipt) =>
    write(async ({ area }) => {
      await area.release("copy", body);
      return { result: true };
    });
  await assert.rejects(release({ ...receipt, audience: digest("other") }), /invalid_request: release receipt/);
  await release(receipt);
  await assert.rejects(release({ ...receipt, sourceLabels: clear }), TransactionError);
  assert.deepEqual(await readReleaseReceipt(ctx, "copy"), receipt);
  assert.equal(await readReleaseReceipt(await context(p2), "copy"), null);
});

// Only a matching answer before expiry can win, including while another answer or withdrawal is in flight.
test("one owner session may spend a matching approval proof once before expiry", async (t) => {
  const { client, owner, context } = await desk(t, "proof-owner");
  const ctx = await context(p1);
  const write = deskWrite(ctx, client);
  const scope = gateScope("consent");
  const { issue, approve, proof, response, subject } = proofFor(scope);
  const open = (scope: C.ApprovalScope) =>
    write(async ({ area }) => {
      await area.open({ scope, waiter: waitOf(scope.approvalId), bindingDigest });
      return { result: true };
    });
  await open(scope);
  await assert.rejects(
    write(async ({ area }) => ({ result: await area.issue("bad", { ...subject, expectedDigest: digest("wrong") }) })),
    /digest_mismatch: challenge subject/,
  );
  await write(issue);
  const other = proofChannels("different-owner");
  await enrol(owner, other.actor, [[p1, "owner"]]);
  await assert.rejects(deskWrite(await context(p1, other), other)(approve), /challenge_closed/);
  const secondSession = proofChannels("proof-owner", "second-session");
  await assert.rejects(deskWrite(await context(p1, secondSession), secondSession)(approve), /challenge_closed/);
  await assert.rejects(write(approve, secondSession), /challenge_closed/);
  const { stepUpEvidenceRef, ...plain } = response;
  assert.equal(stepUpEvidenceRef, proof.challengeId);
  await assert.rejects(
    write(async ({ area }) => ({ result: await area.decide(plain, true) })),
    /step_up_required/,
  );
  await assert.rejects(
    write(async ({ area }) => ({
      result: await area.decide(response, true, { ...proof, aggregateDigest: digest("other") }),
    })),
    /invalid_input/,
  );
  await assert.rejects(
    write(async ({ area }) => ({ result: await area.decide(response, false, proof) })),
    /ineligible_approver/,
  );
  // A yes stands for a code at a gate only.
  const { scopeDigest: _, ...gate } = gateScope("action");
  const unsealed = {
    ...gate,
    kind: "action" as const,
    steps: gate.steps.slice(0, 1),
    expiresAt: "2099-01-01T00:00:00.000Z",
  };
  const action = { ...unsealed, scopeDigest: approvalScopeDigest(unsealed) };
  const asked = proofFor(action);
  await open(action);
  await write(asked.issue);
  const yes = { ...asked.proof, method: "yes" } as const;
  await assert.rejects(
    write(async ({ area }) => ({ result: await area.decide(asked.response, true, yes) })),
    /invalid_input/,
  );
  assert.equal((await readApproval(ctx, "action"))?.state.tag, "pending");
  await write(asked.approve);
  const race = await Promise.allSettled([write(approve), write(approve)]);
  assert.equal(race.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal((await readApproval(ctx, "consent"))?.state.tag, "approved");
  await assert.rejects(write(approve), /invalid_transition/);
  const late = gateScope("late");
  await open(late);
  await write(proofFor(late).issue);
  await owner.query("begin");
  await owner.query(`set local app.project_id='${p1}'`);
  await owner.query(
    "update public.step_up_challenges set issued_at=issued_at-300000,expires_at=expires_at-300000 where challenge_id='challenge-late'",
  );
  await owner.query("commit");
  await assert.rejects(write(proofFor(late).approve), /challenge_expired/);
  await write(async ({ area }) => ({ result: await area.close("late", "revoked") }));
  await assert.rejects(write(proofFor(late).approve), /late_answer/);
  assert.equal((await readApproval(ctx, "late"))?.state.tag, "voided");
});

// Why: whoever forgets to ask who calls must still not let a chat answer. A program's same yes counts, so only the kind
// of login makes the difference. What the owner merely takes part in is no chat's business either.
test("storage refuses a chat every write on an approval and a direction, and lists only what the owner owns", async (t) => {
  const { client, owner, context } = await desk(t, "chat-owner");
  const { db } = await repositories(t);
  const ctx = await context(p1);
  const scope = gateScope("chat");
  const { approvalId, scopeDigest: expectedDigest } = scope;
  await deskWrite(
    ctx,
    client,
  )(async ({ area }) => {
    await area.open({ scope, waiter: waitOf(approvalId), bindingDigest });
    return { result: true };
  });
  const { channel: _, ...human } = client;
  const as = async (origin: "chat" | "connector") => {
    const id = `${origin}-login`;
    const login = {
      ...human,
      actor: { ...client.actor, kind: "client", actorId: id, onBehalfOf: "chat-owner", via: "helper" },
      origin,
      verifiedOwnerChannel: false,
      principalScopeId: id,
      clientId: id,
    } as const;
    const opened = await db.resolveScope(login, p1, client.actor);
    assert.ok(opened.ok);
    return { login, ctx: opened.value, write: deskWrite(opened.value, login) };
  };
  const answer = { commandId: command("answer"), approvalId, expectedDigest };
  const yes: Write = async ({ area }) => ({
    result: await area.approveWithoutOwner({ ...answer, decision: "approve" }, async () => true),
  });
  const back: Write = async ({ area }) => {
    await area.sendBack({ ...answer, decision: "deny", citationRef: "words" }, async () => true);
    return { result: true };
  };
  // A direct login has no program name, but a member still cannot return work as the owner.
  const member = proofChannels("return-member");
  await enrol(owner, member.actor, [[p1, "member"]]);
  await assert.rejects(deskWrite(await context(p1, member), member)(back), /ineligible_approver: return/);
  const chat = await as("chat");
  const writes: Write[] = [
    yes,
    async ({ area }) => ({ result: await area.decide({ ...answer, decision: "deny" }, false) }),
    back,
    async ({ area }) => ({ result: await area.close(approvalId, "revoked") }),
  ];
  for (const write of writes) await assert.rejects(chat.write(write), /invalid_request: approval$/);
  assert.equal((await readApproval(ctx, approvalId))?.state.tag, "pending");
  const program = await as("connector");
  await program.write(yes);
  assert.equal((await readApproval(ctx, approvalId))?.state.tag, "approved");
  await assert.rejects(
    chat.write(async ({ area }) => ({ result: await area.withdraw(approvalId, expectedDigest) })),
    /invalid_request: approval$/,
  );

  const direction = {
    commandId: command("direction"),
    operationName: "SubmitDirection",
    target: "ticket-chat",
    preconditions: { expectedRevision: "1" },
    payload: { traversalId: "traversal", resultDigest: digest("brief"), choice: "decline" },
    originalSchemaId: "urn:factory:work:SubmitDirection:1",
    causation: { variant: "root", correlationId: "direction" },
    servingBuild: "test",
  } as const;
  await assert.rejects(async () => session.submitDirection(chat.ctx, direction, 0), /Owner login required/);

  const listed = () => db.listProjects(chat.login, client.actor);
  assert.deepEqual((await listed()).toSorted(), [p1, p2].toSorted());
  await owner.query(
    "update public.project_grants set grant_kind=$1 where principal_id=decode($2,'hex') and target_project_id=$3",
    [grants.member, key(client.actor), p2],
  );
  assert.deepEqual(await listed(), [p1]);
  assert.deepEqual((await db.listProjects(client)).toSorted(), [p1, p2].toSorted());
});

// Fresh pools and connector instances must share the same replay set, attempt budget and lock deadline.
test("step-up survives restart and refuses a regressing database clock", async (t) => {
  const { owner, client, context } = await desk(t, "restart");
  const project = await context(p1);
  assert.throws(() => stepUpStore(project), /Invalid step-up owner/);
  const restart = async () => {
    const db = openRepositories({ ...appConfig, max: 2, ready: { open: true } });
    const scope = await db.resolveScope(client, "_instance");
    assert.ok(scope.ok);
    const options = stepUpStore(scope.value);
    return { port: localProof(options), options, close: db.close };
  };
  // Fix both connector clocks at a published test vector. The store still checks database time on every call.
  let vectorTime = 1_111_111_109_000;
  const vectorClock = () => vectorTime;
  const before = await restart();
  const firstPort = localProof({ store: before.options.store, now: vectorClock, monotonicNow: vectorClock });
  const firstCode = await firstPort.challenge("vector", "review");
  assert.ok(firstCode.ok);
  assert.ok((await firstPort.verify(firstCode.value, "081804", "review")).ok);
  const pending = await firstPort.challenge("other", "review");
  assert.ok(pending.ok);
  await before.close();
  const fresh = await restart();
  const nextPort = localProof({ store: fresh.options.store, now: vectorClock, monotonicNow: vectorClock });
  assert.deepEqual(await nextPort.verify(pending.value, "081804", "review"), {
    ok: false,
    error: { kind: "invalid_code", attemptsLeft: 4 },
  });
  vectorTime += 300_000;
  assert.deepEqual(await nextPort.verify(pending.value, "fixture-recovery-one", "review"), {
    ok: false,
    error: { kind: "challenge_expired" },
  });
  await fresh.close();
  const one = await restart();
  const issued = await one.port.challenge("first", "review");
  assert.ok(issued.ok);
  await one.close();
  const two = await restart();
  const answer = await two.port.verify(issued.value, "fixture-recovery-one", "review");
  assert.ok(answer.ok);
  const other = await two.port.challenge("second", "review");
  assert.ok(other.ok);
  assert.deepEqual(await two.port.verify(other.value, "", "review"), {
    ok: false,
    error: { kind: "invalid_code", attemptsLeft: 4 },
  });
  await two.close();
  const three = await restart();
  assert.deepEqual(await three.port.verify(other.value, "fixture-recovery-one", "review"), {
    ok: false,
    error: { kind: "invalid_code", attemptsLeft: 3 },
  });
  await assert.rejects(
    three.options.store.transact((state) => {
      state.failures = 0;
      throw new Error("interrupt");
    }),
    /interrupt/,
  );
  for (const attemptsLeft of [2, 1])
    assert.deepEqual(await three.port.verify(other.value, "", "review"), {
      ok: false,
      error: { kind: "invalid_code", attemptsLeft },
    });
  const locked = await three.port.verify(other.value, "", "review");
  assert.ok(!locked.ok && locked.error.kind === "locked" && locked.error.notifyOwner);
  await three.close();
  const four = await restart();
  t.after(() => four.close());
  assert.deepEqual(await four.port.challenge("third", "review"), {
    ok: false,
    error: { ...locked.error, notifyOwner: false },
  });
  const app = await login("factory_app");
  t.after(() => app.end());
  await owner.query(`set app.project_id='${instance}'`);
  const stored = async (who: ActorRef) =>
    (
      await owner.query("select xmin,high_water,snapshot from public.step_up_store where owner_id=decode($1,'hex')", [
        key(who),
      ])
    ).rows[0];
  // A health check on the database clock writes nothing, so a wrong reading during one cannot stay behind.
  const settled = await stored(client.actor);
  assert.equal((await four.port.health()).status, "ok");
  assert.deepEqual(await stored(client.actor), settled);
  const spare = proofChannels("restart-spare");
  await enrol(owner, spare.actor, [[instance, "owner"]]);
  const spareDb = openRepositories({ ...appConfig, max: 2, ready: { open: true } });
  t.after(() => spareDb.close());
  const spareScope = await spareDb.resolveScope(spare, "_instance");
  assert.ok(spareScope.ok);
  const sparePort = localProof(stepUpStore(spareScope.value));
  assert.equal((await sparePort.health()).status, "ok");
  assert.equal(await stored(spare.actor), undefined);
  const spend = async () => {
    const opened = await sparePort.challenge("spare", "review");
    assert.ok(opened.ok);
    return sparePort.verify(opened.value, "fixture-recovery-one", "review");
  };
  assert.ok((await spend()).ok);

  // As if both owners had used step-up while the clock was an hour ahead.
  const jump = `update public.step_up_store set high_water=high_water+3600000,snapshot=snapshot||jsonb_build_object(
    'lastWall',(snapshot->>'lastWall')::bigint+3600000,'lastTick',(snapshot->>'lastTick')::bigint+3600000,
    'unlockTick',case when snapshot->>'unlockTick'='0' then 0 else (snapshot->>'unlockTick')::bigint+3600000 end)
    where owner_id=decode($1,'hex')`;
  for (const who of [client.actor, spare.actor]) await owner.query(jump, [key(who)]);
  assert.equal((await four.port.health()).status, "unavailable");
  assert.deepEqual(await four.port.challenge("third", "review"), { ok: false, error: { kind: "unavailable" } });
  assert.deepEqual(await four.port.verify(other.value, "", "review"), { ok: false, error: { kind: "unavailable" } });
  // The way out is the database owner's alone. It keeps the lock and the used codes, and works only after a jump.
  const rebase = "select public.rebase_step_up(decode($1,'hex')) as done";
  await assert.rejects(app.query(rebase, [key(client.actor)]), { code: "42501" });
  for (const who of [client.actor, spare.actor]) {
    assert.equal((await owner.query(rebase, [key(who)])).rows[0]?.done, true);
    assert.equal((await owner.query(rebase, [key(who)])).rows[0]?.done, false);
  }
  const still = await four.port.challenge("third", "review");
  assert.ok(!still.ok && still.error.kind === "locked");
  assert.deepEqual(await spend(), { ok: false, error: { kind: "invalid_code", attemptsLeft: 4 } });
  await assert.rejects(app.query("select snapshot from public.step_up_store"), { code: "42501" });
});

/** Queues the calls behind a held approval or project label row in the given order, then lets them go. */
async function raceAtDesk(
  owner: Client,
  projectId: string,
  approvalId: string | null,
  calls: readonly (() => Promise<unknown>)[],
) {
  await owner.query("begin");
  await owner.query(`set local app.project_id='${projectId}'`);
  if (approvalId === null)
    await owner.query("select from public.label_heads where project_id=$1 for update", [projectId]);
  else await owner.query("select from public.approvals where approval_id=$1 for update", [approvalId]);
  const running = [];
  try {
    for (const call of calls) {
      running.push(call().then(ok, err<unknown>));
      const waiting = "select count(*)::int as n from pg_locks where not granted";
      const deadline = Date.now() + 15_000;
      while ((await owner.query(waiting)).rows[0]?.n !== running.length)
        assert.ok(Date.now() < deadline, "a racing call did not reach the lock");
    }
  } finally {
    await owner.query("commit");
  }
  return Promise.all(running);
}

// A row locked after the labels, or a second approval, could deadlock. A withdrawal must beat a simultaneous answer.
test("approval storage locks in one order and lets one of two racing decisions win", async (t) => {
  const { client, owner, context } = await desk(t, "race-owner");
  const ctx = await context(p1);
  const write = deskWrite(ctx, client);
  const open = (approvalId: string) =>
    write(async ({ area }) => {
      await area.open({ scope: gateScope(approvalId), waiter: waitOf(approvalId), bindingDigest });
      return { result: true };
    });
  for (const id of ["order-one", "order-two", "race-close", "race-answer"]) await open(id);
  const order = (error: unknown) => error instanceof StorageRefusal && error.final && error.code === "lock_order";
  await assert.rejects(
    write(async ({ area, labelCursor }) => {
      await labelCursor();
      return { result: await area.close("order-one", "revoked") };
    }),
    order,
  );
  await assert.rejects(
    write(async ({ area }) => {
      await area.close("order-two", "revoked");
      return { result: await area.close("order-one", "revoked") };
    }),
    order,
  );
  assert.equal((await readApproval(ctx, "order-two"))?.state.tag, "pending");
  await write(async ({ area, labelCursor }) => {
    await area.close("order-one", "revoked");
    return { result: await labelCursor() };
  });

  for (const [id, withdrawFirst] of [
    ["race-close", true],
    ["race-answer", false],
  ] as const) {
    const { issue, approve } = proofFor(gateScope(id));
    await write(issue);
    const close = () => write(async ({ area }) => ({ result: await area.close(id, "revoked") }));
    const answer = () => write(approve);
    const [first, second] = await raceAtDesk(owner, p1, id, withdrawFirst ? [close, answer] : [answer, close]);
    assert.ok(first?.ok);
    if (withdrawFirst) assert.ok(!second?.ok && second?.error instanceof StorageRefusal);
    if (withdrawFirst && !second?.ok) assert.match(String(second?.error), /late_answer/);
    const saved = await readApproval(ctx, id);
    assert.ok(saved?.state.tag === "voided" && saved.state.cause === "revoked");
    assert.equal(saved.approver === null, withdrawFirst);
  }
});

// A return and a move must queue on the labels before taking the item. Neither caller should have to retry.
test("a return and an item's move take turns without a deadlock", async (t) => {
  const { client, owner, context } = await desk(t, "stuck-owner");
  const ctx = await context(p1);
  await owner.query(`set app.project_id='${p1}'`);
  for (const [name, toState, moveFirst, answer] of [
    ["stuck-move", "stopping", false, "denied"],
    ["stuck-return", "paused", true, "denied"],
    // The cancel is stored first, so the return comes too late, and the owner hears that.
    ["stuck-late", "stopping", true, "pending"],
  ] as const) {
    const write = deskWrite(ctx, { ...client, sessionId: name });
    const scope = gateScope(name);
    const { itemId } = waitOf(name);
    assert.ok(validateItemId(itemId));
    await owner.query(
      `insert into public.items_projection values ($1,$2,'task','running',0,'{"variant":"stable"}','manifest','[]',1,'origin')`,
      [p1, itemId],
    );
    await write(async ({ area }) => {
      await area.open({ scope, waiter: waitOf(name), bindingDigest });
      return { result: true };
    });
    let tries = 0;
    const back = () =>
      write(async ({ area, labelCursor }) => {
        tries += 1;
        await area.sendBack(
          {
            commandId: command(`back-${name}`),
            approvalId: name,
            expectedDigest: scope.scopeDigest,
            decision: "deny",
            citationRef: "words",
          },
          async () => true,
        );
        return { result: await labelCursor() };
      });
    const move = () => {
      const fact = { ...observation, eventId: `moved-${name}` };
      const request = { projectId: ctx.projectId, itemId, workflowId: `wi/${itemId}`, effectSeq: 1 };
      // Only a command stops an item.
      const source =
        toState === "stopping"
          ? { commandKey: "00000000-0000-4000-8000-000000000001" }
          : { causation: observation.causation };
      return recordItemTransition(ctx, { ...request, ...source, fromState: "running", toState }, {}, fact);
    };
    const results = await raceAtDesk(owner, p1, null, moveFirst ? [move, back] : [back, move]);
    const [returned, moved] = moveFirst ? results.reverse() : results;
    assert.equal(tries, 1, name);
    assert.ok(moved?.ok, name);
    assert.equal(returned?.ok, answer === "denied", name);
    if (returned && !returned.ok) assert.match(String(returned.error), /stale_revision/);
    assert.equal((await readItem(ctx, itemId))?.status, toState);
    assert.equal((await readApproval(ctx, name))?.state.tag, answer);
    const { rows } = await owner.query("select from public.ship_records where kind='sent_back' and subject_id=$1", [
      itemId,
    ]);
    assert.equal(rows.length, answer === "denied" ? 1 : 0, name);
  }
});

// The suite supplies its own deterministic clocks while all credential state goes through PostgreSQL.
let conformanceOwner = 0;
let conformanceDb: ReturnType<typeof openRepositories> | undefined;
after(() => conformanceDb?.close());
postgresStepUpConformance(async () => {
  const who = actor(`conformance-${++conformanceOwner}`);
  const admin = await login("factory_migrator");
  try {
    await enrol(admin, who, [[instance, "owner"]]);
  } finally {
    await admin.end();
  }
  conformanceDb ??= openRepositories({ ...appConfig, max: 6, ready: { open: true } });
  const scope = await conformanceDb.resolveScope(who, "_instance");
  assert.ok(scope.ok);
  return stepUpStore(scope.value).store;
});

type ProofPlan = Parameters<typeof effectMachines.applyStepEvent>[0];
type ProofEvent = Parameters<typeof effectMachines.applyStepEvent>[2];
interface ProofOperation {
  operationId: string;
  proposal: C.EffectProposal;
  bindingDigest: C.Digest;
  plan: ProofPlan;
  steps: { facts: C.StepScopeFacts }[];
  attempts: { request: C.StepDispatchRequest; check: C.FinalCheck }[];
  approvalId?: string;
}
function proposed(projectId: C.ProjectId, scope: C.ApprovalScope): ProofOperation {
  const { itemId } = waitOf(scope.approvalId);
  assert.ok(validateItemId(itemId));
  const proposal: C.EffectProposal = {
    operationKey,
    scope: { projectId, itemId },
    commandId: command("publish"),
    inputDigest: digest(projectId),
    effectClass: "pr_comment",
    onPartial: "complete_forward",
    steps: scope.steps.map(({ stepId }) => ({
      stepId,
      dependsOn: [],
      targetRef: destination.targetRef,
      expectedTargetState: "none",
      inputDigest: digest(stepId),
      destination,
      probeContract: "probe",
      actionContract: "post",
      completionContract: "complete",
    })),
  };
  const result = effectMachines.planOperation(
    { ...proposal, steps: proposal.steps.map((s) => ({ stepKey: s.stepId, dependsOn: s.dependsOn })) },
    null,
  );
  assert.ok(result.ok);
  const steps = scope.steps.map(({ stepScopeDigest, maximumInvocations, evidenceDigest, ...step }) => ({
    facts: { ...step, artifactRevision: "revision", observedAt: now },
  }));
  return { operationId: "operation", proposal, bindingDigest, steps, plan: result.value, attempts: [] };
}
function moveProof(op: ProofOperation, stepId: string, event: ProofEvent) {
  const next = effectMachines.applyStepEvent(op.plan, stepId, event);
  assert.ok(next.ok);
  op.plan = next.value.plan;
}

// Independent connections contend for one step, release on definite failure and retain uncertain calls.
test("approval reservations serialize per step and settle only on definite results", async (t) => {
  const { client, owner, context } = await desk(t, "broker-owner");
  const ctx = await context(p1);
  const foreign = await context(p2);
  const write = deskWrite(ctx, client);
  const scope = gateScope("dispatch");
  const { approvalId } = scope;
  const { issue, approve } = proofFor(scope);
  // Accept only exact round trips of drafts the test broker has emitted.
  const known: ProofOperation[] = [];
  function decode(body: unknown) {
    const saved = known.find((op) => isDeepStrictEqual(op, body));
    assert.ok(saved);
    return structuredClone(saved);
  }
  const start = (project: ProjectContext, op: ProofOperation) =>
    effectTransaction(project, op.operationId, decode, async (tx) => {
      await tx.claim(op.proposal);
      tx.operation = op;
      known.push(structuredClone(op));
    });
  const local = proposed(p1, scope);
  await start(ctx, local);
  await start(foreign, proposed(p2, scope));
  assert.equal((await readEffect(foreign, "operation"))?.proposal.inputDigest, digest(p2));
  const changed = proposed(p1, scope);
  changed.proposal.inputDigest = digest("different");
  changed.plan = { ...changed.plan, inputDigest: changed.proposal.inputDigest };
  await assert.rejects(start(ctx, changed), /IDEMPOTENCY_CONFLICT/);
  const newCommand = proposed(p1, scope);
  newCommand.proposal.commandId = command("new-command");
  await start(ctx, newCommand);
  const conflict = proposed(p1, scope);
  conflict.operationId = "other";
  conflict.proposal.operationKey = "other";
  conflict.plan = { ...conflict.plan, operationKey: "other" };
  for (const step of conflict.steps) step.facts.operationKey = "other";
  await assert.rejects(start(ctx, conflict), /IDEMPOTENCY_CONFLICT/);
  assert.equal(await readEffect(ctx, "other"), null);
  const refresh = proposed(p1, scope);
  for (const step of refresh.steps) step.facts.headIncludesBase = true;
  await start(ctx, refresh);
  assert.deepEqual(
    (await readEffect(ctx, "operation"))?.steps,
    refresh.steps.map((s) => s.facts),
  );
  await write(async ({ area }) => {
    await area.open({ scope, waiter: waitOf(scope.approvalId), bindingDigest });
    return { result: true };
  });
  const at = await write(issue);
  assert.ok(typeof at === "number");
  function dispatchTime(n: number): n is import("@acharapakha/factory-contracts/kernel").Instant {
    return Number.isSafeInteger(n);
  }
  assert.ok(dispatchTime(at));
  type Draft = Parameters<typeof effectTransaction<ProofOperation, void>>[3];
  type Locked = NonNullable<Awaited<ReturnType<Parameters<Draft>[0]["lockApproval"]>>>;
  const change = (work: (op: ProofOperation, grant: Locked) => void, project = ctx) =>
    effectTransaction(project, "operation", decode, async (tx) => {
      const grant = await tx.lockApproval(approvalId);
      assert.ok(tx.operation && grant);
      work(tx.operation, grant);
      known.push(structuredClone(tx.operation));
    });
  let attempt = 0;
  const reserve = (stepId: string, substitute = false, project = ctx) =>
    change((op, grant) => {
      const step = scope.steps.find((s) => s.stepId === stepId);
      assert.ok(step);
      const match = approvalPolicy.matchStepScope(scope, { ...step, operationId: op.operationId }, grant.rows);
      if (!match.ok) throw new Error(match.error);
      const key = { approvalId, stepScopeDigest: substitute ? scope.scopeDigest : step.stepScopeDigest };
      const dispatchAttemptId = `attempt-${++attempt}`;
      const request = {
        operationId: op.operationId,
        operationKey,
        stepId,
        scope: op.proposal.scope,
        dispatchAttemptId,
        approval: key,
      };
      const check: C.FinalCheck = {
        operationId: op.operationId,
        operationKey,
        stepId,
        approvalId,
        generationValid: true,
        policyRevision: "revision",
        targetPreconditionsMatch: true,
        digestMatches: true,
        audienceMatches: true,
        conditionsSatisfied: true,
        revocationClear: true,
        approvalValid: true,
        destination,
        result: "allowed",
        evidenceRef: dispatchAttemptId,
      };
      moveProof(op, stepId, { type: "final_check_allowed" });
      moveProof(op, stepId, { type: "dispatch_started", at });
      op.approvalId = approvalId;
      op.attempts.push({ request, check });
      grant.rows = grant.rows.filter((r) => r.stepScopeDigest !== key.stepScopeDigest);
      grant.rows.push({ ...key, state: "reserved" });
    }, project);
  const settle = (stepId: string, used: boolean) =>
    change((op, grant) => {
      const entry = scope.steps.find((s) => s.stepId === stepId);
      const row = grant.rows.find((r) => r.stepScopeDigest === entry?.stepScopeDigest);
      assert.ok(row);
      row.state = used ? "consumed" : "released";
      moveProof(op, stepId, used ? { type: "call_succeeded" } : { type: "call_failed_definitely" });
      if (used) {
        const result = approvalPolicy.approval(grant.state, { type: "step_consumed", rows: grant.rows });
        assert.ok(result.ok);
        grant.state = result.value.state;
      }
    });
  await assert.rejects(reserve("first"), /invocation_conflict/);
  await write(approve);
  await assert.rejects(reserve("first", true), /missing fresh reservation/);
  const race = await Promise.allSettled([reserve("first"), reserve("first")]);
  assert.equal(race.filter((r) => r.status === "fulfilled").length, 1);
  assert.ok(race.some((r) => r.status === "rejected" && r.reason.message === "at_limit"));
  await assert.rejects(
    change((op) => {
      op.bindingDigest = digest("stale");
    }),
    /operation_already_started/,
  );
  await settle("first", false);
  await Promise.all([reserve("first"), reserve("second")]);
  await assert.rejects(
    change((_, grant) => {
      grant.state = { tag: "consumed", scope };
    }),
    /approval_incomplete/,
  );
  await settle("first", true);
  assert.equal((await readApproval(ctx, approvalId))?.state.tag, "approved");
  await assert.rejects(reserve("first"), /at_limit/);
  await assert.rejects(
    change((_, grant) => {
      for (const r of grant.rows) if (r.state === "consumed") r.state = "released";
    }),
    /invocation_conflict/,
  );
  await change((op) => moveProof(op, "second", { type: "call_ambiguous" }));
  await assert.rejects(
    change((_, grant) => {
      for (const r of grant.rows) if (r.state === "reserved") r.state = "released";
    }),
    /invocation_conflict/,
  );
  await assert.rejects(reserve("second"), /at_limit/);
  await change((op, grant) => {
    moveProof(op, "second", { type: "reconcile_started" });
    moveProof(op, "second", { type: "probe_present_matching" });
    for (const r of grant.rows) r.state = "consumed";
    const consumed = approvalPolicy.approval(grant.state, { type: "step_consumed", rows: grant.rows });
    assert.ok(consumed.ok);
    grant.state = consumed.value.state;
  });
  assert.equal((await readApproval(ctx, approvalId))?.state.tag, "consumed");
  await assert.rejects(reserve("second"), /at_limit/);
  // The broker can record definite failure and deny the next dispatch in the same commit.
  const secondDesk = deskWrite(foreign, client);
  await secondDesk(async ({ area }) => {
    await area.open({ scope, waiter: waitOf(scope.approvalId), bindingDigest });
    return { result: true };
  });
  await secondDesk(issue);
  await secondDesk(approve);
  await reserve("first", false, foreign);
  await change((op, grant) => {
    moveProof(op, "first", { type: "call_failed_definitely" });
    moveProof(op, "first", { type: "authorization_denied" });
    const [row] = grant.rows;
    assert.ok(row);
    row.state = "released";
  }, foreign);
  await change(
    (_, grant) =>
      assert.deepEqual(
        grant.rows.map((r) => r.state),
        ["released"],
      ),
    foreign,
  );
  assert.equal((await readEffect(foreign, { operationKey }))?.state, "refused");

  // A withdrawal that comes first leaves nothing to reserve. One that comes second finds the use already taken.
  for (const withdrawFirst of [true, false]) {
    const project = crypto.randomUUID();
    await owner.query("insert into public.projects values ($1,1,2,1)", [project]);
    await owner.query("insert into public.project_grants values (decode($2,'hex'),$1,1,1,1)", [
      project,
      key(client.actor),
    ]);
    const racing = await context(project);
    const desk = deskWrite(racing, client);
    await start(racing, proposed(racing.projectId, scope));
    await desk(async ({ area }) => {
      await area.open({ scope, waiter: waitOf(scope.approvalId), bindingDigest });
      return { result: true };
    });
    await desk(issue);
    await desk(approve);
    const close = () => desk(async ({ area }) => ({ result: await area.close(approvalId, "item_cancelled") }));
    const take = () => reserve("first", false, racing);
    const [first, second] = await raceAtDesk(owner, project, approvalId, withdrawFirst ? [close, take] : [take, close]);
    assert.ok(first?.ok);
    if (withdrawFirst) assert.ok(!second?.ok && /invocation_conflict/.test(String(second?.error)));
    else assert.ok(second?.ok);
    await change((_, grant) => {
      assert.equal(grant.state.tag, "voided");
      assert.deepEqual(
        grant.rows.map((row) => row.state),
        withdrawFirst ? [] : ["reserved"],
      );
    }, racing);
  }
  assert.equal(await readEffect(ctx, { operationKey: "missing" }), null);
  const app = await login("factory_app");
  t.after(() => app.end());
  await assert.rejects(app.query("update public.step_invocations set state='released'"), { code: "42501" });
});

// A resolver may read only on the operation's own transaction. The gate must not mix two commits in one assessment.
test("reads inside an effect transaction and in one snapshot see one state", async (t) => {
  const { client, context } = await desk(t, "read-owner");
  const ctx = await context(p1);
  const write = deskWrite(ctx, client);
  const refuse = () => assert.fail("no operation is stored");
  const inside = <T>(work: (read: Reads) => Promise<T>) =>
    effectTransaction(ctx, "read-only", refuse, (d) => work(d.read));
  const [known] = await readLedger(ctx, 0, 1);
  assert.deepEqual(
    await inside(async (read) => [
      await read.item("missing"),
      await read.stageOutputs("missing"),
      await read.settingsLayer({ layer: "project", subjectId: p1 }),
      (await read.ledger(0, 1))[0],
    ]),
    [null, [], (await readSettingsLayer(ctx, { layer: "project", subjectId: p1 })) ?? null, known],
  );
  await assert.rejects(
    inside(() => readLedger(ctx, 0, 1)),
    code("rejected"),
  );

  const scope = gateScope("snapshot");
  await write(async ({ area }) => {
    await area.open({ scope, waiter: waitOf(scope.approvalId), bindingDigest });
    return { result: true };
  });
  const close = outside.bind(null, () =>
    write(async ({ area }) => ({ result: await area.close("snapshot", "revoked") })),
  );
  const seen = await readTogether(ctx, async (read) => {
    const before = await read.approval("snapshot");
    await close();
    return [before?.state.tag, (await read.approval("snapshot"))?.state.tag];
  });
  assert.deepEqual(seen, ["pending", "pending"]);
  assert.equal((await readApproval(ctx, "snapshot"))?.state.tag, "voided");

  // A record is built from one commit, although another one lands meanwhile. The first of two writers wins.
  await write(async ({ area }) => {
    await area.open({ scope: gateScope("pinned"), waiter: waitOf("pinned"), bindingDigest });
    return { result: true };
  });
  const closePinned = () => write(async ({ area }) => ({ result: await area.close("pinned", "revoked") }));
  const pinned = await keepShipRecord(ctx, "plan", "pinned", async (read) => {
    const before = await read.approval("pinned");
    await outside(closePinned);
    return { body: [before?.state.tag, (await read.approval("pinned"))?.state.tag] };
  });
  assert.deepEqual(pinned, ["pending", "pending"]);
  const keep = (body: string) => keepShipRecord(ctx, "plan", "raced", async () => ({ body }));
  const loser = await keepShipRecord(ctx, "plan", "raced", async () => {
    await outside(() => keep("first"));
    return { body: "second" };
  });
  assert.deepEqual([loser, await keep("third")], ["first", "first"]);

  // Repeating a call with a bad argument cannot help, so each says that it is final.
  const invalid = (error: unknown) => error instanceof StorageRefusal && error.code === "invalid_request";
  for (const bad of [
    (read: Reads) => read.item(""),
    (read: Reads) => read.stageOutputs(""),
    (read: Reads) => read.settingsLayer({ layer: "user", subjectId: p1 }),
    (read: Reads) => read.settingsSnapshot(""),
    (read: Reads) => read.settingsSnapshotByRef(""),
    (read: Reads) => read.ledger(-1, 1),
    (read: Reads) => read.changeSummary("", "head"),
    (read: Reads) => read.changeSummary("ticket", ""),
  ])
    await assert.rejects(readTogether<unknown>(ctx, bad), invalid, String(bad));
  for (const body of ["nul\0", undefined])
    await assert.rejects(
      keepShipRecord(ctx, "plan", "bad", async () => ({ body })),
      invalid,
    );

  // Losing the connection is an outage. A caller that took it for a lasting refusal would give up the operation.
  const root = await login("factory");
  t.after(() => root.end());
  const lost = inside(async (read) => {
    await outside(() =>
      root.query(
        "select pg_terminate_backend(pid) from pg_stat_activity where usename='factory_app' and state='idle in transaction'",
      ),
    );
    return read.item("missing");
  });
  await assert.rejects(lost, (e) => e instanceof StorageError && e.code === "unavailable" && !e.final);
});

// Why: a cancel or another transition between the look and the write must still count after a label lock conflict.
test("a new commit is not stored for an item that changed after the look at it", async (t) => {
  const { owner, context } = await desk(t, "join-owner");
  const ctx = await context(p1);
  await owner.query(`set app.project_id='${p1}'`);
  const headRevision = "e".repeat(40);
  const summary = {
    ...{ repository: "repo", baseRevision: "d".repeat(40), headRevision, truncated: false, commitCount: 1 },
    ...{ files: [], diffRef: "diff", diffDigest: digest("diff") },
    labels: { untrusted: false, sensitive: false, uSources: [], sSources: [] },
  };
  for (const [itemId, changes] of [
    ["join-ended", true],
    ["join-revised", true],
    ["join-goes-on", false],
  ] as const) {
    await owner.query(
      `insert into public.items_projection values ($1,$2,'task','running',0,'{"variant":"stable"}','manifest','[]',1,'origin')`,
      [p1, itemId],
    );
    const stored = keepShipRecord(ctx, "joined", `join-${itemId}`, async (read) => {
      const item = await read.item(itemId);
      assert.ok(item);
      assert.equal(item.status, "running");
      if (itemId === "join-ended")
        await outside(() =>
          owner.query("update public.items_projection set status='cancelled' where item_id=$1", [itemId]),
        );
      if (itemId === "join-revised" && item.revision === 1)
        await outside(async () => {
          await owner.query("select public.lock_labels()");
          await owner.query("update public.items_projection set revision=revision+1 where item_id=$1", [itemId]);
        });
      return { body: "joined", subjectId: itemId, change: { itemId, summary } };
    });
    if (changes) await assert.rejects(stored, code("conflict"));
    else assert.equal(await stored, "joined");
    const kept = await readTogether(ctx, async (read) => [
      await read.shipRecord("joined", `join-${itemId}`),
      (await read.changeSummary(itemId, headRevision))?.headRevision,
    ]);
    assert.deepEqual(kept[1], changes ? undefined : headRevision);
    assert.equal(kept[0] === null || kept[0] === undefined, changes);
  }
});

// A locked row, slow receiver or lost wake must leave other work claimable only in its own project.
test("relay skips locks, polls missed wakes and fences expired claims", { timeout: 30000 }, async (t) => {
  const { relayOnce } = await import("../src/index.ts");
  const { owner, db } = await repositories(t);
  const local = "40000000-0000-4000-8000-000000000001";
  const foreign = "40000000-0000-4000-8000-000000000002";
  const who = actor("relay", "service");
  await owner.query("insert into public.projects values ($1,1,2,1),($2,1,2,1)", [local, foreign]);
  await enrol(owner, who, [
    [local, "member"],
    [foreign, "member"],
  ]);
  const scope = await db.resolveScope(who, local);
  const other = await db.resolveScope(who, foreign);
  assert.ok(scope.ok && other.ok);
  const ctx = scope.value;
  const wake = { kind: "wake", topic: "work.ready", eventId: "later" } as const;
  const dispatch = {
    kind: "dispatch",
    target: "step",
    contract: "urn:factory:human-desk:HumanStepCancelledSignal:1",
    dedupeKey: "cancel",
    payload: { projectId: ctx.projectId, stepId: "step", reason: "owner_cancelled" },
  } as const;
  await recordActivity(ctx, activity, async () => ({ result: 1, intents: [dispatch, wake] }));
  await recordActivity(other.value, activity, async () => ({ result: 1, intents: [wake] }));
  await owner.query(`set app.project_id='${local}'`);
  await owner.query("update public.outbox set next_try=now()-interval '1 minute' where kind=1");
  const calls: string[] = [];
  const targets = {
    async check() {
      calls.push("check");
      return "duplicate" as const;
    },
    async dispatch() {
      calls.push("dispatch");
      return "delivered" as const;
    },
    inspect: stillOpen,
    async publishWake(topic: string, event: string) {
      calls.push(topic, event);
    },
  };
  await assert.rejects(relayOnce({ ...ctx }, targets), code("not_found"));
  await assert.rejects(relayOnce(ctx, targets, 0), /Invalid relay lease/);
  await owner.query("begin");
  try {
    await owner.query("select id from public.outbox where kind=1 for update");
    const result = await relayOnce(ctx, {
      ...targets,
      async publishWake() {
        throw new Error("offline");
      },
    });
    assert.equal(result?.kind, "wake");
    assert.equal(result?.state, "pending");
    const [pending] = (
      await owner.query("select published_at,next_try>now() as deferred from public.outbox where kind=2")
    ).rows;
    assert.deepEqual(pending, { published_at: null, deferred: true });
    await owner.query("update public.outbox set next_try=now() where kind=2");
    await owner.query("commit");
  } finally {
    if (owner.getTransactionStatus() !== "I") await owner.query("rollback");
  }

  const entered = Promise.withResolvers<string>();
  const release = Promise.withResolvers<void>();
  const sending = relayOnce(ctx, {
    ...targets,
    async dispatch(intent) {
      calls.push(intent.dedupeKey);
      entered.resolve(intent.id);
      await release.promise;
      return "delivered";
    },
  });
  try {
    const id = await Promise.race([
      entered.promise,
      sending.then(() => {
        throw new Error("Dispatch skipped");
      }),
    ]);
    // The target holds no SQL locks. Competing pollers cannot claim a live lease.
    assert.equal(await relayOnce(ctx, targets, 60000, "dispatch"), null);
    assert.equal((await relayOnce(ctx, targets, 60000, "wake"))?.state, "published");
    assert.equal(await relayOnce(ctx, targets), null);
    assert.deepEqual(calls, ["cancel", "work.ready", "later"]);
    await owner.query("update public.outbox set claim_until=now()-interval '1 second' where id=$1", [id]);
    const replacement = await relayOnce(ctx, {
      ...targets,
      async check(row) {
        calls.push(`checked:${row.id}`);
        // The old answer arrives during a new, unexpired lease.
        release.resolve();
        const old = await sending;
        calls.push(old?.state ?? "none");
        return "duplicate";
      },
    });
    assert.equal(replacement?.state, "delivered");
    assert.equal(replacement?.attempt, 2);
    assert.deepEqual(calls, ["cancel", "work.ready", "later", `checked:${id}`, "lost_claim"]);
    assert.equal(await relayOnce(ctx, targets), null);
    assert.equal((await relayOnce(other.value, targets))?.state, "published");
  } finally {
    release.resolve();
    await sending;
  }
});

// A poisoned dispatch must leave the poll set, and only a positive absence check allows a new send.
test("relay isolates dead contracts and requires evidence before retrying", async (t) => {
  const { relayOnce, listRelayProblems } = await import("../src/index.ts");
  const { owner, db } = await repositories(t);
  const local = "40000000-0000-4000-8000-000000000003";
  const who = actor("relayContracts", "service");
  await owner.query("insert into public.projects values ($1,1,2,1)", [local]);
  await enrol(owner, who, [
    [local, "member"],
    [p2, "member"],
  ]);
  const scope = await db.resolveScope(who, local);
  const other = await db.resolveScope(who, p2);
  assert.ok(scope.ok && other.ok);
  const ctx = scope.value;
  await owner.query(`set app.project_id='${local}'`);
  const dispatch = {
    kind: "dispatch",
    target: "step",
    contract: "urn:factory:human-desk:HumanStepCancelledSignal:1",
    dedupeKey: "bad",
    payload: { projectId: ctx.projectId, stepId: "step", reason: "owner_cancelled" },
  } as const;
  await recordActivity(ctx, activity, async () => ({ result: 1, intents: [dispatch] }));
  await owner.query("update public.outbox set contract='unknown'");
  const calls: string[] = [];
  const targets = {
    async check() {
      calls.push("check");
      return "absent" as const;
    },
    async dispatch() {
      calls.push("send");
      return "delivered" as const;
    },
    inspect: stillOpen,
    async publishWake() {
      calls.push("wake");
    },
  };
  const failed = await relayOnce(ctx, targets);
  assert.equal(failed?.state, "dead");
  assert.deepEqual(await listRelayProblems(ctx), [
    {
      id: failed.id,
      kind: "dispatch",
      state: "dead",
      outcome: "invalid_dispatch_contract",
      code: "invalid_dispatch_contract",
    },
  ]);
  // Other tests may have left work of the other project overdue.
  assert.ok((await listRelayProblems(other.value)).every(({ id }) => id !== failed.id));
  assert.equal(await relayOnce(ctx, targets), null);
  assert.deepEqual(calls, []);
  await recordActivity(ctx, { ...activity, effectSeq: 2 }, async () => ({
    result: 1,
    intents: [{ ...dispatch, dedupeKey: "lost" }],
  }));
  const due = () =>
    owner.query("update public.outbox set next_try=now(),created_at=now()-interval '2 minutes' where state=1");
  assert.equal(
    (
      await relayOnce(ctx, {
        ...targets,
        async dispatch() {
          throw new Error("unavailable");
        },
      })
    )?.state,
    "pending",
  );
  await due();
  const unknown = await relayOnce(ctx, {
    ...targets,
    async check() {
      throw new Error("lookup failed");
    },
  });
  assert.equal(unknown?.state, "pending");
  assert.equal(unknown?.stale, true);
  assert.ok(
    (await listRelayProblems(ctx)).some((r) => r.id === unknown.id && r.state === "pending" && r.code === "uncertain"),
  );
  assert.deepEqual(calls, []);
  await due();
  assert.equal((await relayOnce(ctx, targets))?.state, "delivered");
  assert.deepEqual(calls, ["check", "send"]);
  await recordActivity(ctx, { ...activity, effectSeq: 3 }, async () => ({
    result: 1,
    intents: [{ ...dispatch, dedupeKey: "expired" }],
  }));
  const expired = await relayOnce(ctx, {
    ...targets,
    async dispatch() {
      await owner.query("update public.outbox set claim_until=now()-interval '1 second' where state=1");
      return "delivered";
    },
  });
  assert.equal(expired?.state, "lost_claim");
  assert.equal(
    (
      await relayOnce(ctx, {
        ...targets,
        async check() {
          return "route_mismatch";
        },
      })
    )?.state,
    "dead",
  );
  assert.equal((await listRelayProblems(ctx)).length, 2);
  // The item already ended but Temporal may still be running its closing handlers.
  await owner.query(
    `insert into public.items_projection
    (project_id,item_id,status,depth,cohort,route,revision,fact_ref)
    values ($1,'item','delivered',0,'{"variant":"stable"}','[]',1,'fact')`,
    [local],
  );
  const intake = {
    kind: "dispatch",
    target: "item",
    dedupeKey: "late",
    contract: "urn:factory:pipeline:BoundIntakeSignal:1",
    payload: {
      projectId: ctx.projectId,
      intakeId: "late",
      bindingRef: "binding",
      sourceEvent: {
        connectorInstanceId: "connector",
        sourceEventId: "one",
        observedAt: "2026-01-01T00:00:00.000Z",
        provenanceRef: "prov",
      },
    },
    preconditions: {
      start: {
        kind: "start",
        projectId: ctx.projectId,
        itemId: "item",
        intake: { projectId: ctx.projectId, sourceConnectorId: "connector", sourceObjectId: "ticket" },
      },
    },
  } as const;
  await recordActivity(ctx, { ...activity, effectSeq: 4 }, async () => ({ result: 1, intents: [intake] }));
  calls.length = 0;
  const closed = await relayOnce(ctx, targets);
  assert.deepEqual(calls, ["check"]);
  assert.equal(closed?.state, "dead");
  assert.equal(closed.outcome, "target_rejected");
  assert.equal(closed.code, "target_rejected");
  assert.ok(
    (await listRelayProblems(ctx)).some(
      (r) => r.id === closed.id && r.code === closed.code && r.outcome === closed.outcome,
    ),
  );
});

// A lost Update answer or a crash after the consumer commits must preserve its one result and receipt.
test("relay recovers consumer results and commits receipts with delivery", async (t) => {
  const { relayOnce } = await import("../src/index.ts");
  const { commandKey } = await import("@acharapakha/factory-contracts/digest");
  const { validateCommandId } = await import("@acharapakha/factory-contracts");
  const { owner, db } = await repositories(t);
  const local = "40000000-0000-4000-8000-000000000004";
  const who = { ...actor("relayOwner"), kind: "human" } as const;
  await owner.query("insert into public.projects values ($1,1,2,1)", [local]);
  await enrol(owner, who, [[local, "member"]]);
  const principalScopeId = "relayOwner";
  const scope = await db.resolveScope(
    {
      kind: "client",
      actor: who,
      principalScopeId,
      accountId: "account",
      sessionId: "session",
      clientId: "cli",
      origin: "human",
      verifiedOwnerChannel: false,
    },
    local,
  );
  assert.ok(scope.ok);
  const ctx = scope.value;
  await owner.query(`set app.project_id='${local}'`);
  const projectId = ctx.projectId;
  const request = (commandId: string) => {
    assert.ok(validateCommandId(commandId));
    const key = commandKey({ variant: "project", projectId, instanceId: who.instanceId, principalScopeId, commandId });
    return {
      commandId,
      operationName: "pipeline.ownerCommand.v1",
      target: "item",
      preconditions: {},
      originalSchemaId: "urn:factory:pipeline:OwnerCommand:1",
      causation: observation.causation,
      servingBuild: "test",
      payload: { variant: "pause", commandKey: key, projectId, itemId: "item" },
    };
  };
  const targets = {
    async check() {
      return "absent" as const;
    },
    async dispatch() {
      return "delivered" as const;
    },
    inspect: stillOpen,
    async publishWake() {},
  };
  const bad = request("wrong");
  const malformed = { ...bad, payload: request("different").payload };
  await acceptCommand(ctx, malformed);
  const dead = await relayOnce(ctx, targets);
  assert.equal(dead?.state, "dead");
  assert.equal(dead.code, "invalid_request");
  assert.equal((await acceptCommand(ctx, malformed)).decline?.code, dead.code);
  const aged = request("aged");
  await acceptCommand(ctx, aged);
  await owner.query("update public.outbox set created_at=now()-interval '1 day',attempt_count=2 where state=1");
  const expired = await relayOnce(ctx, targets);
  assert.equal(expired?.outcome, "retry_exhausted");
  assert.equal(expired.code, "unroutable");
  assert.equal((await acceptCommand(ctx, aged)).decline?.code, expired.code);
  const accepted = request("accepted");
  const replay = () => acceptCommand(ctx, accepted);
  const original = await replay();
  assert.equal(original.disposition, "accepted");
  const app = await login("factory_app");
  t.after(() => app.end());
  await app.query(`set app.project_id='${local}'`);
  await assert.rejects(app.query("update public.command_receipts set receipt='{}'"), { code: "42501" });
  const settle = (state: string) =>
    app.query("select public.settle_receipt($1,$2,$3) as receipt", [
      accepted.payload.commandKey,
      state,
      { code: "unroutable", recovery: { variant: "none" } },
    ]);
  assert.equal((await settle("replayed")).rows[0]?.receipt, null);
  let effects = 0;
  const lost = await relayOnce(ctx, {
    ...targets,
    async dispatch() {
      effects++;
      return "uncertain";
    },
  });
  assert.equal(lost?.state, "pending");
  assert.equal((await replay()).disposition, "accepted");
  await owner.query("update public.outbox set next_try=now() where state=1");
  const recovered = await relayOnce(ctx, {
    ...targets,
    async check(row) {
      return { variant: "applied", operationRef: row.dedupeKey };
    },
    async dispatch() {
      effects++;
      return "uncertain";
    },
  });
  assert.equal(recovered?.state, "delivered");
  assert.equal(effects, 1);
  const applied = await replay();
  assert.equal(applied.disposition, "applied");
  assert.equal(applied.resultingRef?.id, accepted.payload.commandKey);
  assert.deepEqual(applied, { ...original, disposition: "applied", resultingRef: applied.resultingRef });
  assert.equal((await settle("declined")).rows[0]?.receipt, null);
  assert.deepEqual(await replay(), applied);
  const rejected = request("rejected");
  const decline = { code: "stale_revision", recovery: { variant: "none" } } as const;
  await acceptCommand(ctx, rejected);
  // Lose the entire completion transaction after the target has answered.
  const admin = await login("factory");
  t.after(() => admin.end());
  await admin.query("revoke execute on function public.settle_receipt(uuid,text,jsonb) from factory_app");
  try {
    await assert.rejects(
      relayOnce(ctx, {
        ...targets,
        async dispatch() {
          effects++;
          return { variant: "declined", decline };
        },
      }),
      code("rejected"),
    );
    assert.equal((await acceptCommand(ctx, rejected)).disposition, "accepted");
    assert.equal((await owner.query("select from public.outbox where state=1 and claim_id is not null")).rowCount, 1);
  } finally {
    await owner.query("grant execute on function public.settle_receipt(uuid,text,jsonb) to factory_app");
  }
  await owner.query("update public.outbox set claim_until=now()-interval '1 second' where state=1");
  const retry = await relayOnce(ctx, {
    ...targets,
    async check() {
      return { variant: "declined", decline };
    },
    async dispatch() {
      effects++;
      return "uncertain";
    },
  });
  assert.equal(retry?.state, "delivered");
  assert.equal(effects, 2);
  assert.deepEqual((await acceptCommand(ctx, rejected)).decline, decline);
  // A transport duplicate is not an authoritative command disposition.
  const duplicate = request("duplicate");
  await acceptCommand(ctx, duplicate);
  const acknowledged = await relayOnce(ctx, {
    ...targets,
    async dispatch() {
      return "duplicate";
    },
  });
  assert.equal(acknowledged?.state, "pending");
  assert.equal((await acceptCommand(ctx, duplicate)).disposition, "accepted");
  await owner.query("update public.outbox set next_try=now(),created_at=now()-interval '1 day' where state=1");
  assert.equal((await relayOnce(ctx, targets))?.state, "dead");
  assert.equal((await acceptCommand(ctx, duplicate)).decline?.code, "unroutable");
  // A signal cannot settle a command with an invented Update result.
  const wrongResult = request("wrongResult");
  const signal = {
    ...wrongResult,
    originalSchemaId: "urn:factory:human-desk:HumanStepCancelledSignal:1",
    payload: { projectId, stepId: "item", reason: "owner_cancelled" },
  };
  await acceptCommand(ctx, signal);
  const invalid = await relayOnce(ctx, {
    ...targets,
    async dispatch() {
      return { variant: "applied", operationRef: "fake" };
    },
  });
  assert.equal(invalid?.state, "dead");
  assert.equal((await acceptCommand(ctx, signal)).decline?.code, invalid.code);
  assert.equal(await relayOnce(ctx, targets), null);
});

// Why: an approval that outlives its item could still be answered, and a late step could use it.
test("the end of a lost item withdraws its open approvals and signals nobody", async (t) => {
  const { owner, db } = await repositories(t);
  const project = "40000000-0000-4000-8000-0000000000b1";
  const who = { ...actor("lostOwner"), kind: "human" } as const;
  await owner.query("insert into public.projects values ($1,1,2,1)", [project]);
  await enrol(owner, who, [[project, "owner"]]);
  const scope = await db.resolveScope(
    {
      kind: "client",
      actor: who,
      principalScopeId: "lostOwner",
      accountId: "account",
      sessionId: "session",
      clientId: "cli",
      origin: "human",
      verifiedOwnerChannel: false,
    },
    project,
  );
  assert.ok(scope.ok);
  const ctx = scope.value;
  const { projectId } = ctx;
  await owner.query(`set app.project_id='${project}'`);
  await owner.query(
    `insert into public.items_projection values ($1,'ticket','task','running',0,'{"variant":"stable"}','manifest','[]',1,'origin')`,
    [project],
  );
  await recordApproval(
    ctx,
    { ...identity("desk-lost"), operation: "approval", input: 1 },
    approvalPolicy,
    async (ops) => {
      await ops.area.open({ scope: gateScope("lost"), waiter: itemWait, bindingDigest });
      return { result: true };
    },
  );
  const accepted = await acceptCommand(
    ctx,
    {
      commandId: "cancel",
      operationName: "CancelWork",
      target: "ticket",
      preconditions: {},
      payload: {},
      originalSchemaId: "urn:factory:work:CancelWork:1",
      causation: observation.causation,
      servingBuild: "test",
    },
    (commandKey) => ({
      contract: "urn:factory:pipeline:OwnerCommand:1",
      payload: { variant: "cancel", commandKey, projectId, itemId: "ticket", reasonRef: "owner_cancelled" },
    }),
  );
  assert.equal(accepted.disposition, "accepted");
  const sent: string[] = [];
  const relay = () =>
    session.relayOnce(ctx, {
      check: async () => "absent",
      async dispatch({ contract, target }) {
        sent.push(target);
        return contract.includes("OwnerCommand") ? "target_not_found" : "delivered";
      },
      inspect: async () => ({ state: "closed", runs: [] }),
      publishWake: async () => {},
    });
  const startOfRun = (runId: string) => {
    const stage = { projectId, itemId: "ticket", traversalId: "stage" };
    const payload = {
      ...stage,
      assignmentId: "assignment",
      runId,
      provider: "local",
      profileId: "profile",
      roleMode: "default",
      purpose: "standard",
      stageRuntime: {
        ...stage,
        itemManifestRef: "manifest",
        runtimeManifestRef: "runtime",
        selectionRevision: 1,
        settingsSnapshotRef: "settings",
        compatibilityEvidenceRef: "evidence",
      },
    };
    const intent = {
      kind: "dispatch",
      target: runId,
      dedupeKey: runId,
      contract: "urn:factory:session:RunStart:1",
      payload,
    } as const;
    return session.recordActivity(ctx, { ...identity(runId), operation: "start", input: 1 }, async () => ({
      result: true,
      intents: [intent],
    }));
  };
  const due = (wait: string) =>
    owner.query("update public.outbox set next_try=now()+$1::interval where state=1", [wait]);
  // The cancel waits for a start that is still on its way.
  await startOfRun("before");
  await owner.query("update public.outbox set next_try=now()+interval '1 hour' where target_ref='before'");
  assert.equal(await relay(), null);
  await due("0");
  assert.equal((await relay())?.state, "delivered");
  // A writer that holds the item, as a late transition does, is not waited for.
  await owner.query("begin");
  await owner.query("select from public.items_projection where item_id='ticket' for update");
  const contended = await relay();
  await owner.query("commit");
  assert.deepEqual([contended?.state, contended?.code], ["pending", "uncertain"]);
  await due("0");
  assert.equal((await relay())?.state, "delivered");
  assert.deepEqual(sent, ["before", "ticket", "ticket"]);
  await startOfRun("after");
  assert.equal((await relay())?.outcome, "target_rejected");
  assert.equal(sent.length, 3);
  const item = await session.readItem(ctx, "ticket");
  assert.deepEqual([item?.status, item?.endReason, item?.revision], ["failed", "workflow_gone", 2]);
  assert.deepEqual((await owner.query("select state,void_cause from public.approvals")).rows, [
    { state: "voided", void_cause: "item_cancelled" },
  ]);
  assert.equal((await owner.query("select from public.outbox where state=1")).rowCount, 0);
});

// Session and channel storage

// Under read committed, a second query could see a different return history for the same turn.
test("a turn reads owner and automatic returns in one statement", async (t) => {
  const project = await openProject(t);
  const { itemId, logicalTurn, fence, assignmentId } = await startRun(project, "returns");
  await keepShipRecord(project.context, "sent_back", "owner", async () => ({
    subjectId: itemId,
    body: { approvalId: "owner", number: 1, citationRef: "note" },
  }));
  await keepShipRecord(project.context, "automatic_return", "check", async () => ({
    subjectId: itemId,
    body: { approvalId: "check", number: 2, itemId, assignmentId, artifactId: "finding", digest: digest("check") },
  }));
  const queries = t.mock.method(Client.prototype, "query");
  const sources = await session.readTurnSources(project.context, { logicalTurn, fence });
  const reads = queries.mock.calls.filter(({ arguments: [query] }) =>
    /ship_records/.test(typeof query === "string" ? query : query.text),
  );
  assert.equal(reads.length, 1);
  assert.equal(sources.sentBack?.[0]?.citationRef, "note");
  assert.equal(sources.returns?.[1]?.automatic?.artifactId, "finding");
});

async function setupRun(t: TestContext, name: string, projectId = p1) {
  const { db, owner } = await repositories(t);
  const scope = await db.resolveScope(worker, projectId);
  assert.ok(scope.ok);
  const ctx = scope.value;
  const itemId = `item-${name}`;
  assert.ok(validateItemId(itemId));
  const assignmentId = aLogicalTurn({ assignmentId: name }).assignmentId;
  const { runId, attemptId } = aFence({ runId: name, attemptId: `${name}-first` });
  const start = { projectId, runId, variant: "new_attempt", attemptId, requestId: `${name}-first` } as const;
  const fence = await session.fenceAttempt(ctx, start, runRules);
  assert.deepEqual(await session.fenceAttempt(ctx, start, runRules), fence);
  const base = { projectId, assignmentId, fence };
  await assert.rejects(session.reserveTurn(ctx, { ...base, requestId: name }, runRules), /attempt_superseded/);
  const traversalId = `traversal-${name}`;
  await owner.query(`set app.project_id='${projectId}'`);
  await owner.query(
    `insert into public.items_projection values ($1,$2,'task','running',0,'{"variant":"stable"}','manifest',$3,1,'origin')`,
    [projectId, itemId, JSON.stringify([{ stageId: "build", traversalId }])],
  );
  const machineId = `machine-${name}`;
  const snapshot = await recordSnapshot(
    ctx,
    { ...identity(machineId), machineId, resolvedAt: now, labels: clear, provenanceRef: "settings" },
    { scope: { projectId }, applyPoint: "next_session" },
    resolveTestSettings,
  );
  const selectors = {
    projectId,
    itemId,
    assignmentId,
    traversalId,
    sessionId: name,
    provider: "local",
    profileId: "profile",
    runtimeManifestRef: "runtime",
  };
  const request: AssemblyRequest = {
    ...selectors,
    fence,
    selectionRevision: 1,
    roleMode: "default",
    purpose: "standard",
  };
  const assembly: SessionAssembly = {
    ...selectors,
    runId,
    attemptId,
    machineId,
    itemManifestRef: "manifest",
    resolvedComponents: ["sandbox_image", "cli", "adapter"].map((kind) => ({
      kind,
      family: kind,
      version: "1",
      digest: digest(kind),
      sourceRevision: "source",
      provenanceRef: "provenance",
      contractRefs: [],
    })),
    toolSchemaRefs: [],
    toolDigests: [],
    skillDigests: [],
    sandboxImageDigest: digest("sandbox_image"),
    cliDigest: digest("cli"),
    adapterDigest: digest("adapter"),
    contractVersions: {},
    policyRevision: "policy",
    authorityCeilingRef: "ceiling",
    credentialProbeRef: "probe",
    credentialIsolationEvidenceRef: "isolated",
  };
  const content = {
    model: "local",
    effort: "medium",
    sandboxImageDigest: assembly.sandboxImageDigest,
    skills: [],
    rules: "only this run",
    workspace: { repository: "repo", baseRevision: "a".repeat(40) },
  };
  const data = { assembly, content, snapshotId: snapshot.snapshotRef.id };
  const receipt = await session.recordAssembly(ctx, request, data);
  assert.ok(!("refused" in receipt));
  const bump = (suffix: string) =>
    session.fenceAttempt(
      ctx,
      { ...start, requestId: `${name}-${suffix}`, attemptId: aFence({ attemptId: `${name}-${suffix}` }).attemptId },
      runRules,
    );
  const reserve = (suffix: string, current = fence) =>
    session.reserveTurn(ctx, { ...base, fence: current, requestId: `${name}-${suffix}` }, runRules);
  return { ctx, owner, base, request, data, receipt, bump, reserve, start };
}

function turnInput(logicalTurn: LogicalTurn, fence: Fence) {
  const batchId = `batch-${logicalTurn.assignmentId}-${logicalTurn.logicalTurnSeq}`;
  const batch = {
    logicalTurn,
    batchId,
    variant: "objective_only",
    objectiveRef: "objective",
    possiblySeen: false,
    refused: [],
  } as const;
  const command = aTurnCommit({ logicalTurn, fence, batchId, checkpointId: `checkpoint-${batchId}` });
  return { batch: { ...batch, refused: [] }, command };
}
function completion(c: TurnCommit) {
  return {
    labels: clear,
    completion: {
      variant: "completed",
      logicalTurn: c.logicalTurn,
      fence: c.fence,
      journalRef: c.journalRef,
      journalDigest: digest(c.journalRef),
      usageRef: "usage",
      consumedDeliveryIds: c.consumedDeliveryIds,
      stagedRequests: c.stagedRequestIds,
      turnOutcome: "continue",
      failureObservations: [],
      stopReason: "end",
    },
  } satisfies Parameters<typeof session.commitTurn>[2];
}

test("turn timing uses the full stored lineage and keeps conflicts incomplete", async (t) => {
  const { ctx, owner, base, reserve, bump } = await setupRun(t, "timed-turn");
  const committed = await reserve("committed");
  const { batch, command } = turnInput(committed, base.fence);
  await session.bindBatch(ctx, commandForBatch(command), batch, channelRules, digest("objective"));
  await session.commitTurn(ctx, command, completion(command), channelRules);
  const abandoned = await reserve("abandoned");
  await session.abandonTurn(ctx, { logicalTurn: abandoned, fence: base.fence, event: "stop_or_cancel" }, runRules);
  const logicalTurn = await reserve("open");
  const sample = {
    logicalTurn,
    fence: base.fence,
    startMs: 100,
    endMs: 125,
    toolMs: 10,
    callCount: 2,
    incomplete: false,
    privateText: "A private turn canary",
  };
  const record = (input = sample) => session.recordTurnTiming(ctx, input);
  const stored = async () =>
    (await owner.query("select * from public.turn_timing where run_id=$1", [base.fence.runId])).rows;
  const next = await bump("next");
  await assert.rejects(record({ ...sample, fence: next }), /attempt_superseded/);
  await assert.rejects(
    record({ ...sample, fence: { ...base.fence, attemptId: next.attemptId } }),
    /attempt_superseded/,
  );
  await assert.rejects(
    record({ ...sample, logicalTurn: aLogicalTurn({ ...logicalTurn, assignmentId: "other" }) }),
    /attempt_superseded/,
  );
  await assert.rejects(record({ ...sample, logicalTurn: { ...logicalTurn, projectId: p2 } }), /invalid_request/);
  assert.deepEqual(await stored(), []);
  await Promise.all([record(), record()]);
  const [first, ...duplicates] = await stored();
  assert.ok(first);
  assert.deepEqual(duplicates, []);
  assert.deepEqual(
    [first.start_ms, first.end_ms, first.tool_ms, first.call_count, first.incomplete],
    ["100", "125", "10", "2", false],
  );
  assert.ok(!JSON.stringify(first).includes(sample.privateText));
  await record({ ...sample, toolMs: 11 });
  await record();
  assert.deepEqual(await stored(), [{ ...first, incomplete: true }]);

  await record({ ...sample, logicalTurn: committed, endMs: 99, toolMs: 0 });
  await record({ ...sample, logicalTurn: abandoned, toolMs: 26 });
  const app = await login("factory_app");
  t.after(() => app.end());
  const read = "select end_ms,tool_ms,incomplete from public.turn_timing where run_id=$1 order by logical_turn_seq";
  await app.query(`set app.project_id='${p1}'`);
  assert.deepEqual((await app.query(read, [base.fence.runId])).rows, [
    { end_ms: "99", tool_ms: "0", incomplete: true },
    { end_ms: "125", tool_ms: "26", incomplete: true },
    { end_ms: "125", tool_ms: "10", incomplete: true },
  ]);
  await app.query(`set app.project_id='${p2}'`);
  assert.equal((await app.query(read, [base.fence.runId])).rowCount, 0);
});

test("the timing read gives the intervals and turns of one item alone", async (t) => {
  const { ctx, request, reserve } = await setupRun(t, "timing-read");
  const other = await setupRun(t, "timing-other");
  const record = async (run: typeof request, turn: Awaited<ReturnType<typeof reserve>>) => {
    const { projectId, itemId, traversalId, fence } = run;
    const interval = { projectId, itemId, traversalId, fence };
    await session.recordWorkInterval(ctx, { ...interval, kind: "preparation", startMs: 120, endMs: 130 });
    await session.recordWorkInterval(ctx, { ...interval, kind: "slot", requestId: "slot", startMs: 100, endMs: 120 });
    const sample = { logicalTurn: turn, fence, startMs: 130, endMs: 160, toolMs: 10, callCount: 2 };
    await session.recordTurnTiming(ctx, { ...sample, incomplete: false });
  };
  const turn = await reserve("turn");
  await record(request, turn);
  await record(other.request, await other.reserve("turn"));
  const { runId, generation, attemptId } = request.fence;
  const stored = { incomplete: false, runId, generation, attemptId };
  assert.deepEqual(await session.readTogether(ctx, (read) => read.itemTiming(request.itemId)), {
    intervals: [
      { kind: "slot", startMs: 100, endMs: 120, ...stored, logicalTurnSeq: null },
      { kind: "preparation", startMs: 120, endMs: 130, ...stored, logicalTurnSeq: null },
    ],
    turns: [{ startMs: 130, endMs: 160, toolMs: 10, callCount: 2, ...stored, logicalTurnSeq: turn.logicalTurnSeq }],
  });
});

test("work intervals are project scoped and key ship polls without their outcome", async (t) => {
  const { ctx, owner, request, reserve, bump } = await setupRun(t, "timed-work");
  const { projectId, itemId, traversalId } = request;
  const sample = {
    projectId,
    itemId,
    traversalId,
    startMs: 100,
    endMs: 120,
    operationKey: "operation",
    approvalId: "approval",
    stepId: "merge",
    poll: 0,
    kind: "ci_pending",
    privateText: "A private workflow canary",
  } as const;
  await assert.rejects(session.recordWorkInterval(ctx, { ...sample, projectId: p2 }), /invalid_request/);
  await session.recordWorkInterval(ctx, sample);
  await session.recordWorkInterval(ctx, sample);
  const read = "select * from public.work_intervals where item_id=$1 order by traversal_id,poll";
  const stored = async () => (await owner.query(read, [itemId])).rows;
  assert.deepEqual(
    (await stored()).map(({ incomplete }) => incomplete),
    [false],
  );
  await session.recordWorkInterval(ctx, { ...sample, kind: "host_unavailable" });
  await session.recordWorkInterval(ctx, sample);
  await session.recordWorkInterval(ctx, { ...sample, poll: 1 });
  await session.recordWorkInterval(ctx, { ...sample, traversalId: "new-pass", endMs: 99 });
  const rows = await stored();
  assert.deepEqual(
    rows.map(({ traversal_id, poll, kind, start_ms, end_ms, incomplete }) => [
      traversal_id,
      poll,
      kind,
      start_ms,
      end_ms,
      incomplete,
    ]),
    [
      ["new-pass", "0", "ci_pending", "100", "99", true],
      [traversalId, "0", "ci_pending", "100", "120", true],
      [traversalId, "1", "ci_pending", "100", "120", false],
    ],
  );
  assert.ok(!JSON.stringify(rows).includes(sample.privateText));
  const app = await login("factory_app");
  t.after(() => app.end());
  for (const [scope, count] of [
    [p1, 3],
    [p2, 0],
  ] as const) {
    await app.query(`set app.project_id='${scope}'`);
    assert.equal((await app.query(read, [itemId])).rowCount, count);
  }

  const { runId, attemptId } = aFence({ runId: "before-timed-assembly", attemptId: "before-timed-assembly" });
  const fence = await session.fenceAttempt(
    ctx,
    { projectId, runId, attemptId, variant: "new_attempt", requestId: "time-before-assembly" },
    runRules,
  );
  const slot = {
    projectId,
    itemId,
    traversalId,
    kind: "slot",
    fence,
    requestId: "slot-request",
    startMs: 200,
    endMs: 221,
  } as const;
  assert.equal(await session.readRunItem(ctx, runId), undefined);
  await session.recordWorkInterval(ctx, slot);
  await session.recordWorkInterval(ctx, { ...slot, requestId: "another-slot-request" });
  assert.equal(
    (await owner.query("select from public.work_intervals where run_id=$1 and kind='slot'", [runId])).rowCount,
    2,
  );

  const missing = "missing-timed-item";
  assert.ok(validateItemId(missing));
  await assert.rejects(
    session.recordWorkInterval(ctx, { ...sample, itemId: missing }),
    (error) => error instanceof StorageRefusal && error.code === "invalid_request",
  );
  const superseded = (error: unknown) => error instanceof StorageRefusal && error.code === "attempt_superseded";
  await assert.rejects(session.recordWorkInterval(ctx, { ...slot, fence: aFence({ runId: "unknown" }) }), superseded);
  const preparation = { ...slot, kind: "preparation", fence: request.fence } as const;
  const { logicalTurnSeq } = await reserve("executed");
  const turn = { ...preparation, kind: "run_turn", logicalTurnSeq } as const;
  const other = await setupRun(t, "other-work");
  await assert.rejects(
    session.recordWorkInterval(ctx, { ...slot, fence: request.fence, traversalId: "other" }),
    superseded,
  );
  await assert.rejects(session.recordWorkInterval(ctx, { ...preparation, itemId: other.request.itemId }), superseded);
  await assert.rejects(session.recordWorkInterval(ctx, { ...preparation, fence }), superseded);
  await assert.rejects(session.recordWorkInterval(ctx, { ...turn, fence }), superseded);
  await assert.rejects(session.recordWorkInterval(ctx, { ...turn, logicalTurnSeq: logicalTurnSeq + 1 }), superseded);
  await assert.rejects(session.recordWorkInterval(ctx, { ...turn, fence: await bump("later") }), superseded);
  await session.recordWorkInterval(ctx, preparation);
  await session.recordWorkInterval(ctx, turn);
  await session.recordWorkInterval(ctx, { ...sample, kind: "approval" });
  assert.deepEqual(
    (await stored())
      .filter((row) => row.poll === null && row.kind !== "slot")
      .map((row) => row.kind)
      .sort(),
    ["approval", "preparation", "run_turn"],
  );

  for (const [kind, change] of [
    ["slot", "generation=null"],
    ["preparation", "request_id='extra'"],
    ["run_turn", "logical_turn_seq=-1"],
    ["approval", "operation_key=null"],
    ["ci_pending", "poll=-1"],
  ]) {
    await assert.rejects(
      owner.query(`update public.work_intervals set ${change} where item_id=$1 and kind=$2`, [itemId, kind]),
      { code: "23514" },
    );
  }
});

// The first fence grants no launch authority. Every immutable selector and the active traversal must agree.
test("assemblies pin run identity, launch content and per-head change summaries", async (t) => {
  const { ctx, owner, request, data, receipt, bump, base, reserve } = await setupRun(t, "assembly");
  assert.deepEqual(await session.recordAssembly(ctx, request, data), receipt);
  assert.deepEqual(await session.readLaunchContent(ctx, receipt), data.content);
  const app = await login("factory_app");
  t.after(() => app.end());
  await app.query(`set app.project_id='${p1}'`);
  for (const [table, column] of [
    ["session_assemblies", "launch_content"],
    ["messages", "body"],
    ["change_summaries", "body"],
  ])
    await assert.rejects(app.query(`select ${column} from public.${table}`), { code: "42501" }, table);
  await assert.rejects(
    owner.query(
      "insert into public.run_fences select $1,run_id,generation,attempt_id,attempt_id,'new_attempt',false,run_state,0 from public.run_fences where run_id='assembly'",
      [p2],
    ),
    { code: "42501" },
  );
  await assert.rejects(
    session.readLaunchContent(ctx, { ...receipt, launchContentDigest: digest("other") }),
    /IDEMPOTENCY_CONFLICT/,
  );
  await assert.rejects(session.recordAssembly(ctx, { ...request, selectionRevision: 2 }, data), /IDEMPOTENCY_CONFLICT/);
  await assert.rejects(
    session.recordAssembly(ctx, request, { ...data, content: { ...data.content, rules: "changed" } }),
    /IDEMPOTENCY_CONFLICT/,
  );
  const summary = {
    ...data.content.workspace,
    headRevision: "b".repeat(40),
    truncated: false,
    files: [],
    diffRef: "diff",
    diffDigest: digest("diff"),
    commitCount: 1,
    labels: clear,
  };
  const logicalTurn = await reserve("summary");
  const { batch, command } = turnInput(logicalTurn, base.fence);
  await session.bindBatch(ctx, { logicalTurn, fence: base.fence }, batch, channelRules, digest("objective"));
  const commit = (change?: typeof summary, intents: { kind: "wake"; topic: string; eventId: string }[] = []) => {
    const { completion: open } = completion(command);
    const result = { ...open, turnOutcome: "result", wipCommit: summary.headRevision } as const;
    const prepared = {
      labels: clear,
      completion: result,
      resultRef: "result",
      ...(change && { summary: change }),
      intents,
    };
    return session.commitTurn(ctx, command, prepared, channelRules);
  };
  const saved = () => session.readChangeSummary(ctx, request.itemId, summary.headRevision);
  await assert.rejects(commit(), /invalid_request/);
  await assert.rejects(commit({ ...summary, headRevision: "c".repeat(40) }), /invalid_request/);
  await assert.rejects(commit({ ...summary, baseRevision: "stale" }), /STALE_BASE/);
  // This one fails only after the summary was written, and takes it back.
  await assert.rejects(commit(summary, [{ kind: "wake", topic: "", eventId: "" }]), /Invalid|invalid/);
  assert.equal(await saved(), undefined);
  const head = async () =>
    (await owner.query("select head_revision from public.runs where run_id=$1", [base.fence.runId])).rows[0]
      ?.head_revision;
  assert.equal(await head(), null);
  // An item transition takes the label lock, then the item. A commit in the other order would deadlock with it.
  await owner.query("begin");
  await owner.query("select from public.label_heads for update");
  const committing = commit(summary);
  const blocked = "select from pg_locks where not granted and pg_backend_pid()=any(pg_blocking_pids(pid))";
  while (!(await owner.query(blocked)).rows.length) await setTimeout(5);
  await owner.query("select from public.items_projection where item_id=$1 for update nowait", [request.itemId]);
  await owner.query("commit");
  const stored = await committing;
  assert.deepEqual(await commit(summary), stored);
  await assert.rejects(commit({ ...summary, diffDigest: digest("changed") }), /IDEMPOTENCY_CONFLICT/);
  assert.deepEqual(await saved(), summary);
  // The stage check finds the work of a run by this link.
  assert.equal(await head(), summary.headRevision);
  const runs = await readTogether(ctx, (read) => read.traversalRuns(request.itemId, request.traversalId));
  assert.deepEqual(
    runs.map(({ provider, headRevision }) => [provider, headRevision]),
    [[request.provider, summary.headRevision]],
  );
  const foreign = (await repositories(t)).db;
  const other = await foreign.resolveScope(worker, p2);
  assert.ok(other.ok);
  assert.equal(await session.readChangeSummary(other.value, request.itemId, summary.headRevision), undefined);
  assert.equal(await readTogether(other.value, (read) => read.settingsSnapshotByRef(data.snapshotId)), null);
  await assert.rejects(session.readLaunchContent(other.value, receipt), /attempt_superseded/);
  await assert.rejects(session.recordTranscript(ctx, receipt, "record", "missing", now), code("rejected"));
  await recordActivity(ctx, { ...identity("transcript"), operation: "transcript", input: {} }, async (ops) => ({
    result: true,
    artifacts: [{ ...artifact, artifactId: "transcript", labelCursor: await ops.labelCursor() }],
  }));
  assert.equal(await session.recordTranscript(ctx, receipt, "record", "transcript", now), "record");
  await assert.rejects(
    session.recordTranscript(ctx, receipt, "record", "transcript", "2099-01-01T00:00:00.000Z"),
    /IDEMPOTENCY_CONFLICT/,
  );
  const fence = await bump("next");
  await assert.rejects(session.recordAssembly(ctx, request, data), /attempt_superseded/);
  const reject = { refused: true, errors: [{ variant: "invalid_input" }] } satisfies Parameters<
    typeof session.recordAssembly
  >[2];
  await assert.rejects(session.recordAssembly(ctx, { ...request, fence, traversalId: "absent" }, reject), {
    code: "stale_revision",
    final: true,
  });
  await assert.rejects(
    session.recordAssembly(ctx, { ...request, fence, assignmentId: first.turn.assignmentId }, reject),
    /IDEMPOTENCY_CONFLICT/,
  );
  await assert.rejects(
    session.recordAssembly(
      ctx,
      { ...request, fence, sessionId: "new" },
      { ...data, snapshotId: "missing", assembly: { ...data.assembly, sessionId: "new", attemptId: fence.attemptId } },
    ),
    /IDEMPOTENCY_CONFLICT/,
  );
  assert.deepEqual(await session.recordAssembly(ctx, { ...request, fence }, reject), reject);
  await assert.rejects(
    session.reserveTurn(ctx, { ...base, fence, requestId: "refused" }, runRules),
    /attempt_superseded/,
  );
  assert.equal((await owner.query("select from public.session_assemblies where session_id='new'")).rowCount, 0);
});

// A pre-scope hash must not confer authority across projects, through stale reads or after expiry.
test("both token callers lose the binding on a fence bump or expiry", async (t) => {
  const { ctx, owner, request, data, receipt, bump, base, start } = await setupRun(t, "token");
  const { assemblyDigest } = receipt;
  const tokenHash = digest("synthetic host binding");
  const token = { projectId: p1, fence: base.fence, assemblyDigest, tokenHash };
  const expiry = "2099-01-01T00:00:00.000Z";
  const roles = await Promise.all(["factory_proxy", "factory_app"].map(login));
  for (const client of roles) t.after(() => client.end());
  const lookup = async (client: Client, hash = tokenHash) =>
    (await client.query("select auth.lookup_run_token(decode($1,'hex')) as result", [hash.slice(7)])).rows[0]?.result;
  for (const client of roles) {
    assert.equal(await lookup(client), null);
    await assert.rejects(client.query("select token_hash from public.run_tokens"), { code: "42501" });
  }
  for (const role of ["factory_ingress", "factory_remediation_svc", "factory_supervisor"]) {
    const other = await login(role);
    t.after(() => other.end());
    await assert.rejects(lookup(other), { code: "42501" });
  }
  await assert.rejects(
    session.bindRunToken(ctx, { ...token, assemblyDigest: digest("wrong") }, expiry),
    /IDEMPOTENCY_CONFLICT/,
  );
  await assert.rejects(session.bindRunToken(ctx, token, now), /IDEMPOTENCY_CONFLICT/);
  const bound = await Promise.all([session.bindRunToken(ctx, token, expiry), session.bindRunToken(ctx, token, expiry)]);
  assert.deepEqual(bound, [base.fence, base.fence]);
  await assert.rejects(
    session.bindRunToken(ctx, { ...token, tokenHash: digest("other") }, expiry),
    /IDEMPOTENCY_CONFLICT/,
  );
  const second = await setupRun(t, "token", p2);
  await assert.rejects(
    session.bindRunToken(
      second.ctx,
      { ...token, projectId: p2, assemblyDigest: second.receipt.assemblyDigest },
      expiry,
    ),
    /IDEMPOTENCY_CONFLICT/,
  );
  await assert.rejects(session.bindRunToken(second.ctx, { ...token, projectId: p2 }, expiry), /IDEMPOTENCY_CONFLICT/);
  for (const client of roles) {
    assert.deepEqual(await lookup(client), { ...base.fence, projectId: p1, assemblyDigest, expiresAt: expiry });
    assert.equal(await lookup(client, digest("unknown")), null);
    await client.query(`set app.project_id='${p2}'`);
    assert.equal(await lookup(client), null);
    await client.query("reset app.project_id");
  }
  const { db } = await repositories(t);
  assert.deepEqual(await db.lookupRunToken(tokenHash), {
    projectId: p1,
    fence: base.fence,
    assemblyDigest,
    expiresAt: expiry,
  });
  assert.equal(await db.lookupRunToken(digest("unknown")), undefined);
  assert.equal(await session.checkRunTokenBinding(ctx, token), "bound");
  assert.equal(await session.checkRunTokenBinding(ctx, { ...token, tokenHash: digest("other") }), "unbound");
  assert.equal(await session.checkRunTokenBinding(ctx, { ...token, assemblyDigest: digest("wrong") }), "unbound");
  assert.equal(
    await session.checkRunTokenBinding(second.ctx, { ...token, projectId: p2 }),
    "unbound",
    "another project's hash",
  );
  // A sandbox start that was held up asks with a token nobody bound. After the run's end it must not go on.
  const [stored] = (await owner.query("select run_state from public.run_fences where run_id=$1", [base.fence.runId]))
    .rows;
  const become = (state: unknown) =>
    owner.query("update public.run_fences set run_state=$2 where run_id=$1", [base.fence.runId, JSON.stringify(state)]);
  await become({ tag: "completed", runId: base.fence.runId });
  assert.equal(await session.checkRunTokenBinding(ctx, { ...token, tokenHash: digest("other") }), "attempt_superseded");
  assert.equal(await session.checkRunTokenBinding(ctx, token), "bound");
  await become(stored?.run_state);
  const fence = await bump("again");
  assert.equal(await db.lookupRunToken(tokenHash), undefined);
  assert.equal(await session.checkRunTokenBinding(ctx, token), "attempt_superseded");
  await assert.rejects(session.readLaunchBinding(ctx, fence), /invalid_request: the attempt has no assembly/);
  for (const client of roles) assert.equal(await lookup(client), null);
  await assert.rejects(session.bindRunToken(ctx, token, expiry), /attempt_superseded/);
  await assert.rejects(session.readLaunchContent(ctx, receipt), /attempt_superseded/);
  await assert.rejects(
    session.fenceAttempt(ctx, { ...start, attemptId: fence.attemptId }, runRules),
    /IDEMPOTENCY_CONFLICT/,
  );
  await assert.rejects(
    owner.query(
      "insert into public.run_tokens values (sha256('wrong'::bytea),$1,$2,2,$3,sha256('assembly'::bytea),clock_timestamp(),null)",
      [p1, start.runId, start.attemptId],
    ),
    { code: "23503" },
  );
  const resume = await session.recordAssembly(ctx, { ...request, fence, resumeFromDigest: assemblyDigest }, data);
  assert.ok(!("refused" in resume));
  // Callers compare the assembly with the live attempt, so a resumed one must name it.
  assert.deepEqual(await session.readLaunchBinding(ctx, fence), {
    receipt: resume,
    assembly: { ...data.assembly, attemptId: fence.attemptId },
    content: data.content,
    request: { ...request, fence, resumeFromDigest: assemblyDigest },
  });
  const another = digest("second binding");
  await session.bindRunToken(ctx, { ...token, fence, tokenHash: another }, expiry);
  await owner.query(
    "update public.run_tokens set expires_at=clock_timestamp()-interval '1 second' where bound_project_id=$1 and run_id=$2 and generation=2",
    [p1, start.runId],
  );
  for (const client of roles) assert.equal(await lookup(client, another), null);
  await assert.rejects(
    session.bindRunToken(ctx, { ...token, fence, tokenHash: another }, expiry),
    /IDEMPOTENCY_CONFLICT/,
  );
  const stopped = await session.fenceAttempt(
    ctx,
    { projectId: p1, runId: start.runId, requestId: "stop-token", variant: "stop" },
    runRules,
  );
  await assert.rejects(session.recordAssembly(ctx, { ...request, fence: stopped }, data), /attempt_superseded/);
  await session.fenceAttempt(
    ctx,
    { projectId: p1, runId: start.runId, requestId: "end-token", variant: "successor" },
    runRules,
  );
  await assert.rejects(bump("terminal"), /attempt_superseded/);
});

// A replacement must prove ownership and continuity. Neither a losing race nor failed adoption allocates another number.
test("one reservation wins and native adoption and cleanup preserve its number", async (t) => {
  const { ctx, base, reserve, bump, request, data, receipt, owner } = await setupRun(t, "race");
  const results = await Promise.allSettled([reserve("left"), reserve("right")]);
  const winner = results.find((r) => r.status === "fulfilled");
  assert.ok(winner);
  assert.equal(
    results.filter((r) => r.status === "rejected" && /turn_already_reserved/.test(r.reason.message)).length,
    1,
  );
  const turn = winner.value;
  assert.equal(turn.logicalTurnSeq, 1);
  const winningRequest = results[0]?.status === "fulfilled" ? "left" : "right";
  assert.deepEqual(await reserve(winningRequest), turn);
  await assert.rejects(
    session.reserveTurn(
      ctx,
      { ...base, requestId: `race-${winningRequest}`, assignmentId: first.turn.assignmentId },
      runRules,
    ),
    /IDEMPOTENCY_CONFLICT/,
  );
  await assert.rejects(
    owner.query(
      "insert into public.turns(project_id,assignment_id,logical_turn_seq,run_id,generation,attempt_id,lineage,reserved) values ($1,$2,99,$3,1,$4,'[]',true)",
      [p1, turn.assignmentId, base.fence.runId, base.fence.attemptId],
    ),
    { code: "23505" },
  );
  const { command, batch } = turnInput(turn, base.fence);
  const objective = digest("objective");
  await session.bindBatch(ctx, commandForBatch(command), batch, channelRules, objective);
  const proposal = {
    tool: "pipeline_send",
    inputDigest: digest("one"),
    admissionRef: "admitted",
    proposalRef: "first",
  };
  for (const tool of ["pipeline_ask", "request_approval", "check_in"])
    await assert.rejects(
      session.stageMessage(ctx, commandForBatch(command), { ...proposal, tool }, channelRules),
      /Invalid staging request/,
    );
  const staged = await session.stageMessage(ctx, commandForBatch(command), proposal, channelRules);
  const fence = await bump("second");
  await assert.rejects(reserve(winningRequest), /attempt_superseded/);
  await assert.rejects(session.commitTurn(ctx, command, completion(command), channelRules), /attempt_superseded/);
  const adoption = { variant: "adopt_native_resume", turn, priorFence: base.fence } as const;
  const take = { ...base, requestId: "adopt", fence, adoption };
  await assert.rejects(session.reserveTurn(ctx, take, runRules), /Missing native continuity/);
  await session.recordAssembly(ctx, { ...request, fence, resumeFromDigest: receipt.assemblyDigest }, data);
  await assert.rejects(
    session.reserveTurn(ctx, { ...take, adoption: { ...adoption, priorFence: aFence() } }, runRules),
    /invalid_request|attempt_superseded/,
  );
  assert.deepEqual(await session.reserveTurn(ctx, take, runRules), turn);
  assert.deepEqual(await session.readBinding(ctx, { logicalTurn: turn, fence }), { batch, objectiveDigest: objective });
  const reused = await session.stageMessage(ctx, { logicalTurn: turn, fence }, proposal, channelRules);
  assert.deepEqual(reused.requestIdentity, staged.requestIdentity);
  assert.deepEqual(reused.adoptedFences, [fence]);
  const abandon = { logicalTurn: turn, fence, event: "nothing_presented" } as const;
  await assert.rejects(session.abandonTurn(ctx, { ...abandon, fence: base.fence }, runRules), /attempt_superseded/);
  const disposition = await session.abandonTurn(ctx, abandon, runRules);
  assert.deepEqual(disposition, { variant: "abandoned", logicalTurn: turn, event: abandon.event });
  assert.deepEqual(await session.abandonTurn(ctx, abandon, runRules), disposition);
  await assert.rejects(
    session.abandonTurn(ctx, { ...abandon, event: "stop_or_cancel" }, runRules),
    /IDEMPOTENCY_CONFLICT/,
  );
  await assert.rejects(
    session.stageMessage(ctx, { logicalTurn: turn, fence }, proposal, channelRules),
    /attempt_superseded/,
  );
  const next = await reserve("after", fence);
  assert.equal(next.logicalTurnSeq, 2);
  await session.fenceAttempt(
    ctx,
    { variant: "stop", runId: fence.runId, requestId: "cleanup", projectId: p1 },
    runRules,
  );
  // A recovery attempt and a stop can both pass before the workflow cleans up.
  await session.fenceAttempt(
    ctx,
    { variant: "stop", runId: fence.runId, requestId: "cleanup-again", projectId: p1 },
    runRules,
  );
  await assert.rejects(session.abandonTurn(ctx, { ...abandon, logicalTurn: next }, runRules), /attempt_superseded/);
  assert.equal(
    (await session.abandonTurn(ctx, { logicalTurn: next, fence, event: "stop_or_cancel" }, runRules)).variant,
    "abandoned",
  );
});

function commandForBatch({ logicalTurn, fence }: TurnCommit) {
  return { logicalTurn, fence };
}

async function coverage(owner: Client, { checkpointId }: TurnCommit) {
  const { rows } = await owner.query(
    "select checkpoint->'coversThrough' as position from public.turns where checkpoint_id=$1",
    [checkpointId],
  );
  return rows[0]?.position;
}

// A replay in the checkpoint batch must not consume the position of the next fact.
test("a checkpoint covers the project feed through its own new facts, even on retry", async (t) => {
  const { owner } = await repositories(t);
  const project = crypto.randomUUID();
  assert.ok(validateProjectId(project));
  await owner.query("insert into public.projects values ($1,1,2,1)", [project]);
  await owner.query("insert into public.project_grants values (decode($2,'hex'),$1,2,1,1)", [project, key(worker)]);
  const { ctx, owner: reader, base, reserve } = await setupRun(t, "coverage", project);
  const bind = async (name: string) => {
    const { batch, command } = turnInput(await reserve(name), base.fence);
    await session.bindBatch(ctx, commandForBatch(command), batch, channelRules, digest("objective"));
    return command;
  };
  const empty = await bind("empty");
  await session.commitTurn(ctx, empty, completion(empty), channelRules);
  assert.equal(await coverage(reader, empty), 0);

  const fact = (eventId: string): LedgerEntry => ({
    ...observation,
    eventId,
    body: { variant: "fact", statement: eventId, factType: "saved", subjectId: "same", evidence: [] },
  });
  const append = (id: string) =>
    recordActivity(ctx, { ...activity, workflowId: id }, async ({ labelCursor }) => ({
      result: id,
      entries: [{ ...fact(id), labelCursor: await labelCursor() }],
    }));
  const command = await bind("facts");
  await append("before");
  const prepared = { ...completion(command), entries: [fact("before"), fact("during")] };
  const commit = () => session.commitTurn(ctx, command, prepared, channelRules);
  const stored = await commit();
  assert.equal(await coverage(reader, command), 2);
  await append("after");
  assert.deepEqual(await commit(), stored);
  const position = await coverage(reader, command);
  assert.equal(position, 2);
  assert.deepEqual(
    (await readLedger(ctx, position, 10)).map((row) => row.eventId),
    ["after"],
  );
});

// A sealed completion can be adopted before replacement provisioning. A different seal cannot be substituted.
test("a sealed checkpoint survives attempt replacement without a second launch", async (t) => {
  const { ctx, owner, reserve, base, bump, data, request } = await setupRun(t, "sealed");
  const turn = await reserve("original");
  const { command, batch } = turnInput(turn, base.fence);
  await session.bindBatch(ctx, commandForBatch(command), batch, channelRules, digest("objective"));
  const { completion: open } = completion(command);
  const result = { ...open, turnOutcome: "result", wipCommit: "c".repeat(40) } as const;
  const second = await bump("recovered");
  const journal = {
    variant: "found",
    projectId: p1,
    runId: second.runId,
    logicalTurn: turn,
    fence: base.fence,
    batchId: batch.batchId,
    phase: "completed",
    result,
    journalId: command.journalRef,
    digest: result.journalDigest,
  } as const;
  const take = {
    ...base,
    fence: second,
    requestId: "sealed-take",
    adoption: { variant: "adopt_completed_journal", turn, priorFence: base.fence, journalDigest: journal.digest },
  } as const;
  await assert.rejects(session.reserveTurn(ctx, take, runRules), /invalid_request: completion journal/);
  await assert.rejects(
    session.reserveTurn(ctx, take, runRules, { ...journal, digest: digest("wrong") }),
    /invalid_request: completion journal/,
  );
  await assert.rejects(
    session.reserveTurn(ctx, take, runRules, { ...journal, batchId: "foreign" }),
    /invalid_request: completion journal/,
  );
  assert.deepEqual(await session.reserveTurn(ctx, take, runRules, journal), turn);
  await assert.rejects(
    session.recordWorkInterval(ctx, {
      projectId: p1,
      itemId: request.itemId,
      traversalId: request.traversalId,
      kind: "run_turn",
      fence: second,
      logicalTurnSeq: turn.logicalTurnSeq,
      startMs: 100,
      endMs: 120,
    }),
    /attempt_superseded/,
  );
  await assert.rejects(
    session.recordTurnTiming(ctx, {
      logicalTurn: turn,
      fence: second,
      startMs: 100,
      endMs: 120,
      toolMs: 0,
      callCount: 0,
      incomplete: false,
    }),
    /attempt_superseded/,
  );
  assert.equal((await session.readBinding(ctx, { logicalTurn: turn, fence: second }))?.batch.variant, "objective_only");
  await assert.rejects(
    session.stageMessage(ctx, { logicalTurn: turn, fence: second }, proposedMessage("late"), channelRules),
    /attempt_superseded/,
  );
  // The attempt that adopted the seal can end too. The next one takes the same result, and only that one.
  const fence = await bump("recovered-again");
  const again = { ...take, fence, requestId: "sealed-again", adoption: { ...take.adoption, priorFence: second } };
  await assert.rejects(
    session.reserveTurn(ctx, again, runRules, { ...journal, result: { ...result, usageRef: "changed" } }),
    /invalid_request: completion journal/,
  );
  assert.deepEqual(await session.reserveTurn(ctx, again, runRules, journal), turn);
  const summary = {
    ...data.content.workspace,
    headRevision: "c".repeat(40),
    truncated: false,
    files: [],
    diffRef: "diff",
    diffDigest: digest("diff"),
    commitCount: 1,
    labels: clear,
  };
  const adopted = { ...command, fence };
  const prepared = { labels: clear, completion: result, resultRef: "result", summary };
  await assert.rejects(
    session.commitTurn(ctx, adopted, { ...prepared, completion: { ...result, usageRef: "changed" } }, channelRules),
    /attempt_superseded/,
  );
  await assert.rejects(
    session.commitTurn(
      ctx,
      adopted,
      { ...prepared, completion: { ...result, journalDigest: digest("wrong") } },
      channelRules,
    ),
    /attempt_superseded/,
  );
  // An adopted completion still inherits labels raised since the journal was sealed.
  await owner.query("select public.raise_labels($1)", [
    JSON.stringify({ kind: "run", id: fence.runId, labels: marked, source: "source" }),
  ]);
  const positions = await listPositions(ctx);
  const stored = await session.commitTurn(ctx, adopted, prepared, channelRules);
  assert.equal(await coverage(owner, adopted), positions.at(-1));
  assert.deepEqual(await session.readChangeSummary(ctx, request.itemId, summary.headRevision), summary);
  assert.deepEqual(stored.committedFence, fence);
  assert.deepEqual(stored.labels, marked);
});

function publicationTo(
  sender: string,
  { assignmentId, runId }: Pick<LogicalTurn, "assignmentId"> & Pick<Fence, "runId">,
  staged: readonly Awaited<ReturnType<typeof session.stageMessage>>[],
  pipelineId = "pipeline",
) {
  const projectId = staged[0]?.requestIdentity.logicalTurn.projectId ?? assert.fail();
  return {
    pipelineId,
    roster: [{ projectId, assignmentId, runId, role: "reader", pipelineId, eligible: true }],
    proposals: staged.map(({ requestIdentity, proposalRef }) => ({
      proposalRef,
      address: { variant: "run" as const, runId },
      admittedAssignments: [assignmentId],
      recipients: [{ assignmentId, deliveryId: proposalRef }],
      message: {
        projectId,
        messageId: proposalRef,
        identity: { variant: "turn" as const, requestIdentity },
        pipelineId,
        from: { instanceId: "local", kind: "run" as const, actorId: sender },
        address: "run" as const,
        targetRef: runId,
        kind: "status" as const,
        body: {
          schemaId: "urn:factory:messaging:TypedMessageBody:1" as const,
          value: { variant: "inline" as const, data: { variant: "status" as const, text: "ready" } },
          labels: clear,
          provenanceRef: "source",
          disclosureScopeRef: "local",
        },
        artifactRefs: [],
        createdAt: now,
      },
    })),
  };
}
async function raiseLabel(owner: Client, kind: string, id: string) {
  await owner.query("select public.raise_labels($1)", [JSON.stringify({ kind, id, labels: marked, source: "source" })]);
}
const proposedMessage = (proposalRef: string) => ({
  tool: "pipeline_send",
  inputDigest: digest(proposalRef),
  admissionRef: "admitted",
  proposalRef,
});

// A failed commit leaves no posted message or consumed delivery. Exact competitors observe one saved checkpoint.
test("checkpoint replay, publication and delivery acknowledgement are atomic", async (t) => {
  const { ctx, owner, base, reserve } = await setupRun(t, "sender");
  const recipient = await setupRun(t, "recipient");
  const logicalTurn = await reserve("one");
  const { command, batch } = turnInput(logicalTurn, base.fence);
  const input = commandForBatch(command);
  const objective = digest("objective");
  assert.deepEqual(await session.bindBatch(ctx, input, batch, channelRules, objective), batch);
  await assert.rejects(
    session.bindBatch(ctx, input, { ...batch, objectiveRef: "changed" }, channelRules, objective),
    /IDEMPOTENCY_CONFLICT/,
  );
  await assert.rejects(session.bindBatch(ctx, input, batch, channelRules, digest("changed")), /IDEMPOTENCY_CONFLICT/);
  const stage = (proposalRef: string) =>
    session.stageMessage(
      ctx,
      input,
      { tool: "pipeline_send", inputDigest: digest(proposalRef), admissionRef: "admitted", proposalRef },
      channelRules,
    );
  const first = await stage("first");
  assert.deepEqual(await stage("first"), first);
  const omitted = await stage("omitted");
  const last = await stage("last");
  command.stagedRequestIds = [last.requestIdentity, first.requestIdentity];
  const {
    assignmentId,
    fence: { runId },
  } = recipient.base;
  const publication = publicationTo(base.fence.runId, { assignmentId, runId }, [first, last]);
  const prepared = { ...completion(command), publication };
  const commit = (c = command) => session.commitTurn(ctx, c, prepared, channelRules);
  const status = async () =>
    (
      await owner.query(
        "select request->>'state' as state from public.staged_messages where assignment_id='sender' order by publication_slot",
      )
    ).rows.map((r) => r.state);
  const before = await status();
  assert.deepEqual(before, ["staged", "staged", "staged"]);
  for (const turnOutcome of ["waiting_for", "approval_requested"] as const)
    await assert.rejects(
      session.commitTurn(
        ctx,
        command,
        { ...prepared, completion: { ...prepared.completion, turnOutcome } },
        channelRules,
      ),
      /Invalid wait, spawn or approval request/,
    );
  for (const smuggled of [{ wait: {} }, { spawn: {} }, { ask: {} }]) {
    const proposals = publication.proposals.map((p) => ({ ...p, ...smuggled }));
    await assert.rejects(
      session.commitTurn(ctx, command, { ...prepared, publication: { ...publication, proposals } }, channelRules),
      /Invalid wait, spawn or approval request/,
    );
  }
  await assert.rejects(commit({ ...command, evidenceIds: ["absent"] }), /Missing evidence/);
  const missingSlot = { ...command, stagedRequestIds: [{ logicalTurn, publicationSlot: 100 }] };
  await assert.rejects(session.commitTurn(ctx, missingSlot, completion(missingSlot), channelRules), /invalid_request/);
  await assert.rejects(commit({ ...command, batchId: "foreign" }), /Invalid batch/);
  await assert.rejects(
    session.commitTurn(
      ctx,
      command,
      { ...prepared, intents: [{ kind: "wake", topic: "", eventId: "invalid" }] },
      channelRules,
    ),
    /Invalid outbox intent/,
  );
  assert.deepEqual(await status(), before);
  assert.equal((await owner.query("select from public.messages where pipeline_id='pipeline'")).rowCount, 0);
  // A text received after the commit was prepared still marks what the turn publishes.
  await raiseLabel(owner, "assignment", "sender");
  const [left, right] = await Promise.all([commit(), commit()]);
  assert.deepEqual(left.labels, marked);
  assert.deepEqual(left, right);
  assert.deepEqual(left.postedMessageIds, ["first", "last"]);
  assert.deepEqual(await commit({ ...command, stagedRequestIds: [first.requestIdentity, last.requestIdentity] }), left);
  assert.equal(omitted.requestIdentity.publicationSlot, 2);
  assert.deepEqual(await status(), ["posted", "abandoned", "posted"]);
  await assert.rejects(commit({ ...command, outcomeRef: "changed" }), /IDEMPOTENCY_CONFLICT/);
  await assert.rejects(commit({ ...command, checkpointId: "changed" }), /IDEMPOTENCY_CONFLICT/);
  const read = { logicalTurn, checkpointId: command.checkpointId };
  assert.equal((await session.readTurn(ctx, read)).turnOutcome, "continue");
  await assert.rejects(session.readTurn(ctx, { ...read, checkpointId: "absent" }), /Checkpoint missing/);
  assert.deepEqual(await session.abandonTurn(ctx, { ...input, event: "stop_or_cancel" }, runRules), {
    variant: "already_committed",
    ...read,
  });
  const inbox = turnInput(await recipient.reserve("two"), recipient.base.fence);
  const received = { ...inbox.batch, variant: "bound" as const, deliveryIds: ["last", "first"] };
  const waiting = await session.readMailbox(recipient.ctx, commandForBatch(inbox.command));
  assert.deepEqual(
    waiting.pending.map(({ message }) => [message.messageId, message.body.labels]),
    [
      ["first", marked],
      ["last", marked],
    ],
  );
  await session.bindBatch(recipient.ctx, commandForBatch(inbox.command), received, channelRules, objective);
  const consume = (id: string) => {
    const c = { ...inbox.command, consumedDeliveryIds: [id] };
    return session.commitTurn(recipient.ctx, c, completion(c), channelRules);
  };
  await assert.rejects(consume("missing"), /invalid_request/);
  await consume("last");
  const deliveries = await owner.query(
    "select delivery->>'state' as state,delivery->'possibly_seen' as seen from public.deliveries where assignment_id='recipient' order by delivery_id",
  );
  assert.deepEqual(deliveries.rows, [
    { state: "pending", seen: true },
    { state: "acknowledged", seen: false },
  ]);
});

// A caller cannot invent an edge or replay an accepted transition over a different stored state.
test("run facts follow the machine and compare the prior state before assembly", async (t) => {
  const { db } = await repositories(t);
  const scope = await db.resolveScope(worker, p1);
  assert.ok(scope.ok);
  const ctx = scope.value;
  const { runId, attemptId } = aFence({ runId: "edges", attemptId: "edges-first" });
  await session.fenceAttempt(
    ctx,
    { variant: "new_attempt", requestId: "start-edges", projectId: p1, runId, attemptId },
    runRules,
  );
  const request = {
    ...identity("run/edges"),
    runId,
    projectId: p1,
    fromState: "requested",
    toState: "provisioning",
    causation: observation.causation,
  };
  const decide = () => ({ event: { type: "slots_granted" } as const });
  const fact = { ...observation, eventId: "provisioning", contexts: [{ kind: "run", id: runId }] } satisfies Parameters<
    typeof session.recordRunTransition
  >[4];
  await assert.rejects(
    session.recordRunTransition(ctx, { ...request, toState: "completed" }, decide, runRules, fact),
    /invalid_request: run transition/,
  );
  const after = (await listPositions(ctx)).at(-1) ?? 0;
  const saved = await session.recordRunTransition(ctx, request, decide, runRules, fact);
  assert.equal(saved.revision, 1);
  assert.deepEqual(await session.recordRunTransition(ctx, request, decide, runRules, fact), saved);
  await assert.rejects(
    session.recordRunTransition(ctx, { ...request, effectSeq: 2 }, decide, runRules, fact),
    /stale_revision/,
  );
  const page = await readLedger(ctx, after, 2);
  assert.deepEqual(
    page.map((row) => row.eventId),
    [fact.eventId],
  );
});

// A bump either follows a complete checkpoint or prevents it. Each order is held until the loser waits on the winner.
test("a concurrent fence bump admits no partial or late checkpoint", async (t) => {
  for (const order of ["commit", "bump"] as const) {
    const { ctx, owner, base, reserve, bump } = await setupRun(t, `${order}-first`);
    const { batch, command } = turnInput(await reserve("initial"), base.fence);
    const input = commandForBatch(command);
    await session.bindBatch(ctx, input, batch, channelRules, digest("objective"));
    const staged = await session.stageMessage(ctx, input, proposedMessage(order), channelRules);
    command.stagedRequestIds = [staged.requestIdentity];
    const { assignmentId } = base;
    const reader = (await setupRun(t, `${order}-reader`)).base;
    const to = { assignmentId: reader.assignmentId, runId: reader.fence.runId };
    const prepared = { ...completion(command), publication: publicationTo(base.fence.runId, to, [staged]) };
    const commit = () => session.commitTurn(ctx, command, prepared, channelRules);
    const settled = () =>
      commit().then(
        (value) => value,
        (error: unknown) => error,
      );
    const rows = async () => ({
      checkpoint: (
        await owner.query("select from public.turns where assignment_id=$1 and checkpoint is not null", [assignmentId])
      ).rowCount,
      posted: (await owner.query("select from public.messages where assignment_id=$1", [assignmentId])).rowCount,
      staged: (
        await owner.query("select request->>'state' as state from public.staged_messages where assignment_id=$1", [
          assignmentId,
        ])
      ).rows[0]?.state,
    });
    if (order === "commit") {
      const [first] = await raceWrites(owner, "turns", settled, () => bump("replacement"));
      assert.ok(first && typeof first === "object" && "checkpointId" in first, String(first));
      assert.deepEqual(await rows(), { checkpoint: 1, posted: 1, staged: "posted" });
    } else {
      const [, late] = await raceWrites(owner, "attempts", () => bump("replacement"), settled);
      assert.match(String(late), /attempt_superseded/);
      assert.deepEqual(await rows(), { checkpoint: 0, posted: 0, staged: "staged" });
    }
    // The stored answer grants nothing to the replaced attempt.
    await assert.rejects(commit(), /attempt_superseded/);
    await assert.rejects(session.stageMessage(ctx, input, proposedMessage(order), channelRules), /attempt_superseded/);
    await assert.rejects(session.bindBatch(ctx, input, batch, channelRules, digest("objective")), /attempt_superseded/);
  }
});

// A resumed run has a session for each attempt. An answer to an earlier one must not pass as one about the present change.
test("a review counts only for the change that its own attempt was started for", async (t) => {
  const { ctx, base, request, data, bump, reserve } = await setupRun(t, "reviews");
  const about = { diffDigest: digest("diff"), journalId: `journal-${"d".repeat(64)}`, baseRevision: "c".repeat(40) };
  const heads = ["e".repeat(40), "f".repeat(40)];
  let fence = base.fence;
  for (const [index, head] of heads.entries()) {
    fence = await bump(`about-${index}`);
    const sessionId = `reviews-${index}`;
    await session.recordAssembly(
      ctx,
      { ...request, fence, sessionId },
      {
        ...data,
        assembly: { ...data.assembly, sessionId, attemptId: fence.attemptId },
        content: { ...data.content, workspace: { repository: "repo", baseRevision: head }, review: about },
      },
    );
  }
  const logicalTurn = await reserve("answer", fence);
  const { batch, command } = turnInput(logicalTurn, fence);
  await session.bindBatch(ctx, { logicalTurn, fence }, batch, channelRules, digest("objective"));
  const result = { ...completion(command).completion, turnOutcome: "result" } as const;
  const answered = (headRevision: string) => {
    const review: ReviewAnswer = {
      ...{ schemaVersion: 1, headRevision, diffDigest: about.diffDigest, answer: "approve" },
      ...{ summary: "Fine.", reasons: [], lookedAt: ["a.js"] },
    };
    const prepared = { labels: clear, completion: result, resultRef: "result", review };
    return session.commitTurn(ctx, command, prepared, channelRules);
  };
  const [earlier = "", present = ""] = heads;
  await assert.rejects(answered(earlier), /invalid_request/);
  assert.equal((await answered(present)).checkpointId, command.checkpointId);
});

const changes: Record<TurnWrite["kind"], string[]> = {
  fence: ["activity_results", "attempts", "run_fences", "run_tokens"],
  reserve: ["turns", "turn_reservations"],
  abandon: ["turns"],
  bind: ["deliveries", "resolutions"],
  stage: ["staged_messages"],
  checkpoint: [
    "activity_results",
    "change_summaries",
    "runs",
    "turns",
    "staged_messages",
    "messages",
    "deliveries",
    "outbox",
  ],
  admit: ["capacity_reservations"],
  release: ["capacity_reservations"],
};

// Count actual row writes, including writes inside routines and repeated writes to the same table.
// The label lock itself updates a row without changing its value.
const watched = new Set(["label_heads", ...Object.values(changes).flat()]);

async function watchWrites(t: TestContext) {
  const admin = await login("factory");
  t.after(async () => {
    try {
      await admin.query(
        "drop function if exists public.pause_writer() cascade; drop table if exists public.write_counts",
      );
    } finally {
      await admin.end();
    }
  });
  await admin.query(`create table public.write_counts (worker text primary key, n integer);
    create function public.pause_writer() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
    declare
      caller text := current_setting('application_name');
      step integer;
    begin
      if caller like 'kill-%' then
        insert into public.write_counts as c values (caller,1)
          on conflict (worker) do update set n=c.n+1 returning n into step;
        perform pg_advisory_xact_lock(hashtext(caller),step);
      end if;
      return null;
    end $$`);
  for (const table of watched)
    await admin.query(`create trigger pause_writer after insert or update or delete on public.${table}
      for each row execute function public.pause_writer()`);
}

const snapshotSql = `select ${[...watched]
  .map((table) => {
    const project = table === "run_tokens" ? "bound_project_id" : "project_id";
    return `(select jsonb_agg(to_jsonb(r) order by r::text) from public.${table} r where ${project}=$1) as ${table}`;
  })
  .join(",")}`;

async function prepareWrite(
  t: TestContext,
  run: Awaited<ReturnType<typeof setupRun>>,
  kind: TurnWrite["kind"],
): Promise<TurnWrite> {
  const { ctx, base, reserve, start, data, receipt } = run;
  const { projectId, fence, assignmentId } = base;
  const { runId } = fence;
  if (kind === "fence") {
    const token = { projectId, fence, assemblyDigest: receipt.assemblyDigest, tokenHash: digest(projectId) };
    await session.bindRunToken(ctx, token, "2099-01-01T00:00:00.000Z");
    return { kind, request: { ...start, requestId: "replace", attemptId: aFence({ attemptId: "next" }).attemptId } };
  }
  if (kind === "admit" || kind === "release") {
    const pool = {
      poolId: "pool",
      hostId: "host",
      profileId: "profile",
      provider: "local",
      providerAccountRef: "account",
      totalSlots: 1,
      updatedAt: now,
    };
    await recordCapacityPool(ctx, pool);
    const slot = { projectId, requestId: "slot", runId, fence };
    const request = { ...slot, assignmentId, profileId: pool.profileId };
    const grant = { reservationId: "grant", hostId: pool.hostId, grantedAt: now };
    if (kind === "admit") return { kind, request, grant };
    assert.equal((await admitCapacitySlot(ctx, request, grant)).variant, "granted");
    return { kind, request: slot, at: later };
  }
  if (kind === "reserve") return { kind, request: { ...base, requestId: "reserve" } };
  const { batch, command } = turnInput(await reserve("turn"), fence);
  const request = commandForBatch(command);
  if (kind === "abandon") return { kind, request: { ...request, event: "nothing_presented" } };

  // Bind one incoming delivery and stage a reply. The checkpoint must acknowledge and publish together.
  const peer = await setupRun(t, "peer", projectId);
  const from = peer.base.fence;
  const letter = turnInput(await peer.reserve("send"), from);
  const input = commandForBatch(letter.command);
  await session.bindBatch(ctx, input, letter.batch, channelRules, digest("objective"));
  const mail = await session.stageMessage(ctx, input, proposedMessage("letter"), channelRules);
  letter.command.stagedRequestIds = [mail.requestIdentity];
  const publication = publicationTo(from.runId, { assignmentId, runId }, [mail]);
  await session.commitTurn(ctx, letter.command, { ...completion(letter.command), publication }, channelRules);

  const bound = { ...batch, variant: "bound" as const, deliveryIds: ["letter"] };
  if (kind === "bind") return { kind, request, batch: bound };
  await session.bindBatch(ctx, request, bound, channelRules, digest("objective"));
  const proposal = proposedMessage("reply");
  if (kind === "stage") return { kind, request, proposal };
  const reply = await session.stageMessage(ctx, request, proposal, channelRules);
  command.stagedRequestIds = [reply.requestIdentity];
  command.consumedDeliveryIds = bound.deliveryIds;
  const to = { assignmentId: peer.base.assignmentId, runId: from.runId };
  const summary = {
    ...data.content.workspace,
    headRevision: "b".repeat(40),
    truncated: false,
    files: [],
    diffRef: "diff",
    diffDigest: digest("diff"),
    commitCount: 1,
    labels: clear,
  };
  return {
    kind,
    request: command,
    prepared: {
      labels: clear,
      summary,
      resultRef: "result",
      publication: publicationTo(runId, to, [reply]),
      completion: { ...completion(command).completion, turnOutcome: "result", wipCommit: summary.headRevision },
    },
  };
}

type Stop = "before begin" | "after commit" | number;

async function killWriter(t: TestContext, admin: Client, projectId: string, call: TurnWrite, stop: Stop) {
  const { wire, at } = await relay(t);
  const name = `kill-${projectId}`;
  const child = fork(new URL("./kill-child.ts", import.meta.url), {
    execArgv: [],
    env: { FACTORY_APP_PASSWORD: password("factory_app"), PGAPPNAME: name },
    timeout: 60_000,
  });
  const exited = once(child, "exit");
  const early = exited.then(([code, signal]) => assert.fail(`Worker exited early: ${code ?? signal}`));
  try {
    child.send({ port: at.port, worker, projectId });
    const [ready] = await Promise.race([once(child, "message"), early]);
    assert.equal(ready, "ready");
    const barrier = Promise.withResolvers<void>();
    if (stop === "before begin") {
      wire.intercept = {
        scope: "begin isolation level",
        async run() {
          barrier.resolve();
          await exited;
          return null;
        },
      };
    } else if (stop === "after commit") {
      wire.commit = barrier.resolve;
    } else {
      await admin.query("begin");
      await admin.query("select pg_advisory_xact_lock(hashtext($1),$2)", [name, stop]);
    }
    child.send(call);
    const reached = typeof stop === "number" ? blockedWriter(admin, `${call.kind} write ${stop}`) : barrier.promise;
    await Promise.race([reached, early]);
    assert.ok(child.kill("SIGKILL"));
    assert.deepEqual(await exited, [null, "SIGKILL"]);
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    await exited;
    if (admin.getTransactionStatus() === "T") await admin.query("rollback");
  }
  // The backend can still be waiting inside the trigger when its client dies.
  const deadline = Date.now() + 15_000;
  while ((await admin.query("select from pg_stat_activity where application_name=$1", [name])).rowCount) {
    assert.ok(Date.now() < deadline, "The killed worker's connection did not close");
    await setTimeout(2);
  }
}

async function proveKill(t: TestContext, kind: TurnWrite["kind"], stop: Stop) {
  const admin = await login("factory");
  t.after(() => admin.end());
  const projectId = crypto.randomUUID();
  assert.ok(validateProjectId(projectId));
  await admin.query("insert into public.projects values ($1,1,2,1)", [projectId]);
  await admin.query("insert into public.project_grants values (decode($2,'hex'),$1,2,1,1)", [projectId, key(worker)]);
  const run = await setupRun(t, "writer", projectId);
  const { ctx } = run;
  const call = await prepareWrite(t, run, kind);
  const snapshot = async () => (await admin.query(snapshotSql, [projectId])).rows[0] ?? assert.fail();
  const before = await snapshot();
  await killWriter(t, admin, projectId, call, stop);
  const cut = await snapshot();
  const committed = stop === "after commit";
  if (!committed) assert.deepEqual(cut, before);

  const answer = await write(ctx, call);
  const after = await snapshot();
  const changed = [...watched].filter((table) => !isDeepStrictEqual(before[table], after[table]));
  assert.deepEqual(changed.sort(), [...changes[kind]].sort());
  if (committed) assert.deepEqual(cut, after);
  const repeat = await write(ctx, call);
  if (call.kind === "release") {
    assert.deepEqual(answer, { variant: committed ? "already_released" : "released" });
    assert.deepEqual(repeat, { variant: "already_released" });
  } else assert.deepEqual(repeat, answer);
  assert.deepEqual(await snapshot(), after);
  if (call.kind === "admit")
    assert.deepEqual(answer, { variant: "granted", reservationIds: ["grant"], generation: 1, hostId: "host" });
  if (call.kind === "bind") assert.deepEqual(answer, call.batch);
  if (call.kind === "stage") assert.deepEqual((await session.readMailbox(ctx, call.request)).staged, [answer]);
  if (call.kind === "abandon")
    assert.deepEqual(answer, {
      variant: "abandoned",
      logicalTurn: call.request.logicalTurn,
      event: call.request.event,
    });
  if (call.kind === "reserve") assert.deepEqual(answer, await session.readReservation(ctx, call.request));
  if (call.kind === "fence") assert.deepEqual(answer, (await session.readRunState(ctx, call.request.runId))?.fence);
  if (call.kind === "checkpoint") {
    assert.deepEqual(answer, await session.readCommit(ctx, call.request));
    const rows = await admin.query(
      "select delivery_id, delivery->>'state' as state from public.deliveries where project_id=$1 order by 1",
      [projectId],
    );
    assert.deepEqual(rows.rows, [
      { delivery_id: "letter", state: "acknowledged" },
      { delivery_id: "reply", state: "pending" },
    ]);
  }
  if (!committed) return 0;
  // Only the committed call leaves its write count. Stop a fresh worker at each of those writes.
  const [row] = (await admin.query("select n from public.write_counts where worker=$1", [`kill-${projectId}`])).rows;
  const count = Number(row?.n);
  assert.ok(count >= changes[kind].length && count < 50);
  return count;
}

// A lost worker must leave either the entire change or none of it. A replacement repeats the exact request.
test("killing the worker before begin, after each row write and before the commit reply", {
  concurrency: 3,
}, async (t) => {
  await watchWrites(t);
  const kinds = Object.keys(changes) as TurnWrite["kind"][];
  await Promise.all(
    kinds.map(async (kind) => {
      let count = 0;
      await t.test(`${kind} after commit`, async (t) => {
        count = await proveKill(t, kind, "after commit");
      });
      const cases = [
        t.test(`${kind} before begin`, async (t) => {
          await proveKill(t, kind, "before begin");
        }),
      ];
      for (let n = 1; n <= count; n++)
        cases.push(
          t.test(`${kind} after write ${n}`, async (t) => {
            await proveKill(t, kind, n);
          }),
        );
      await Promise.all(cases);
    }),
  );
});

// The caller can't know whether a write whose reply was lost took place, so the same call must find it.
test("a repeated turn write after a lost commit reply finds the first one", async (t) => {
  const { owner, base, start } = await setupRun(t, "lost");
  const { wire, at } = await relay(t);
  const db = openRepositories({ ...at, max: 1, ready: { open: true } });
  t.after(() => db.close());
  const scope = await db.resolveScope(worker, p1);
  assert.ok(scope.ok);
  const ctx = scope.value;
  const twice = async <T>(write: () => Promise<T>) => {
    wire.commit = "lose";
    await assert.rejects(write(), code("uncertain"));
    wire.commit = "deliver";
    return write();
  };
  const turn = await twice(() => session.reserveTurn(ctx, { ...base, requestId: "lost-turn" }, runRules));
  assert.equal(turn.logicalTurnSeq, 1);
  const { batch, command } = turnInput(turn, base.fence);
  const input = commandForBatch(command);
  await twice(() => session.bindBatch(ctx, input, batch, channelRules, digest("objective")));
  const staged = await twice(() => session.stageMessage(ctx, input, proposedMessage("lost-text"), channelRules));
  assert.equal(staged.requestIdentity.publicationSlot, 1);
  const saved = await twice(() => session.commitTurn(ctx, command, completion(command), channelRules));
  assert.equal(saved.checkpointId, command.checkpointId);
  const [turns] = (await owner.query("select count(*)::int as n from public.turns where assignment_id='lost'")).rows;
  assert.equal(turns?.n, 1);
  const attempt = { ...start, requestId: "lost-second", attemptId: aFence({ attemptId: "lost-second" }).attemptId };
  assert.equal((await twice(() => session.fenceAttempt(ctx, attempt, runRules))).generation, 2);
});

// Mail bound to a turn that ends without a checkpoint would otherwise never reach the assignment again.
test("an abandoned turn gives its mail back to the next one and ends its staged rows", async (t) => {
  const sender = await setupRun(t, "mail-from");
  const { ctx, base, reserve, bump, start, request, data, receipt } = await setupRun(t, "mail-to");
  const outgoing = turnInput(await sender.reserve("send"), sender.base.fence);
  const from = commandForBatch(outgoing.command);
  await session.bindBatch(sender.ctx, from, outgoing.batch, channelRules, digest("objective"));
  const mail = await session.stageMessage(sender.ctx, from, proposedMessage("letter"), channelRules);
  outgoing.command.stagedRequestIds = [mail.requestIdentity];
  const to = { assignmentId: base.assignmentId, runId: base.fence.runId };
  const publication = publicationTo(sender.base.fence.runId, to, [mail]);
  await session.commitTurn(
    sender.ctx,
    outgoing.command,
    { ...completion(outgoing.command), publication },
    channelRules,
  );

  const bindLetter = async (suffix: string, fence: Fence) => {
    const logicalTurn = await reserve(suffix, fence);
    const input = { logicalTurn, fence };
    const scan = () => session.scanMailbox(ctx, { variant: "turn_start", ...input }, channelRules);
    const found = await scan();
    assert.deepEqual(await scan(), found);
    assert.deepEqual(found.pendingDeliveryIds, ["letter"]);
    const { batch } = turnInput(logicalTurn, fence);
    const bound = { ...batch, variant: "bound" as const, deliveryIds: ["letter"] };
    await session.bindBatch(ctx, input, bound, channelRules, digest("objective"));
    return { input, found };
  };
  const one = await bindLetter("one", base.fence);
  assert.deepEqual(one.found.abandonedStagedRequests, []);
  const reply = await session.stageMessage(ctx, one.input, proposedMessage("reply"), channelRules);
  const shown = await session.readMailbox(ctx, one.input);
  assert.deepEqual(shown.pending, []);
  assert.deepEqual(shown.staged, [reply]);
  assert.deepEqual(
    shown.bound.map(({ delivery, message }) => [delivery.possibly_seen, message.body.value]),
    [[false, { variant: "inline", data: { variant: "status", text: "ready" } }]],
  );
  const fence = await bump("mail-next");
  await session.abandonTurn(ctx, { ...one.input, event: "fresh_rehydration" }, runRules);
  await session.recordAssembly(ctx, { ...request, fence, resumeFromDigest: receipt.assemblyDigest }, data);
  const two = await bindLetter("two", fence);
  assert.deepEqual(two.found.abandonedStagedRequests, [reply.requestIdentity]);
  const ended = await sender.owner.query(
    "select request->>'state' as state from public.staged_messages where assignment_id='mail-to'",
  );
  assert.deepEqual(
    ended.rows.map((row) => row.state),
    ["abandoned"],
  );
  const [again] = (await session.readMailbox(ctx, two.input)).bound;
  assert.equal(again?.delivery.possibly_seen, true);

  const dead = { variant: "dead_run", projectId: p1, runId: start.runId } as const;
  await assert.rejects(session.scanMailbox(ctx, dead, channelRules), /invalid_request: the run has not ended/);
  await session.fenceAttempt(
    ctx,
    { variant: "stop", runId: start.runId, requestId: "mail-stop", projectId: p1 },
    runRules,
  );
  await session.abandonTurn(ctx, { ...two.input, event: "stop_or_cancel" }, runRules);
  await endRun(ctx, start.runId);
  assert.deepEqual((await session.scanMailbox(ctx, dead, channelRules)).pendingDeliveryIds, ["letter"]);
  await assert.rejects(
    session.redirectDelivery(ctx, { projectId: p1, deliveryId: "letter", deadRunId: start.runId }),
    (error) => error instanceof session.StorageRefusal && error.code === "invalid_request",
  );
});
const transition = (runId: Fence["runId"], effectSeq: number, fromState: string, toState: string) => ({
  ...identity(`run/${runId}`, effectSeq),
  runId,
  projectId: p1,
  fromState,
  toState,
  causation: observation.causation,
});
const runFact = (runId: string, eventId: string) => ({
  ...observation,
  eventId,
  labels: clear,
  provenance: { ...observation.provenance, sourceKind: "factory_session", provenanceId: eventId, labels: clear },
  contexts: [{ kind: "run", id: runId }] satisfies LedgerEntry["contexts"],
});
const endRun = (ctx: ProjectContext, runId: Fence["runId"]) =>
  session.recordRunTransition(
    ctx,
    transition(runId, 90, "requested", "cancelled"),
    () => ({ event: { type: "run_cancelled" } as const }),
    runRules,
    runFact(runId, `${runId}-end`),
  );

// The workflow knows only state names, may lose a reply, and must be able to end a run whatever the run has read.
test("a run transition is decided on the locked state, repeats by request and inherits raised labels", async (t) => {
  const { owner, base, reserve } = await setupRun(t, "decided");
  const { runId } = base.fence;
  const { wire, at } = await relay(t);
  const db = openRepositories({ ...at, max: 1, ready: { open: true } });
  t.after(() => db.close());
  const scope = await db.resolveScope(worker, p1);
  assert.ok(scope.ok);
  const ctx = scope.value;
  const logicalTurn = await reserve("held");
  const held = { logicalTurn, fence: base.fence };
  const first = await session.readRunState(ctx, runId);
  assert.ok(first);
  assert.deepEqual(first.state, { runId, tag: "requested" });
  assert.deepEqual([first.fence, first.reason, first.turn], [base.fence, "new_attempt", held]);

  let calls = 0;
  const grant = () =>
    session.recordRunTransition(
      ctx,
      transition(runId, 1, "requested", "provisioning"),
      (state, reserved) => {
        calls++;
        assert.deepEqual([state, reserved], [{ runId, tag: "requested" }, held]);
        return { event: { type: "slots_granted" } as const };
      },
      runRules,
      runFact(runId, `decided-${calls}`),
    );
  wire.commit = "lose";
  await assert.rejects(grant(), code("uncertain"));
  wire.commit = "deliver";
  assert.equal((await grant()).revision, 1);
  assert.equal(calls, 1);
  await assert.rejects(
    session.recordRunTransition(
      ctx,
      transition(runId, 1, "requested", "stopped"),
      () => ({}),
      runRules,
      runFact(runId, "x"),
    ),
    /IDEMPOTENCY_CONFLICT/,
  );
  // A refused event with equal states is a fact without a change.
  await session.recordRunTransition(
    ctx,
    transition(runId, 2, "provisioning", "provisioning"),
    () => ({ event: { type: "quota_reset" } as const }),
    runRules,
    runFact(runId, "unchanged"),
  );
  await raiseLabel(owner, "run", runId);
  await session.recordRunTransition(
    ctx,
    transition(runId, 3, "provisioning", "cancelled"),
    () => ({ event: { type: "run_cancelled" } as const }),
    runRules,
    runFact(runId, "ended"),
  );
  assert.deepEqual((await session.readRunState(ctx, runId))?.state, { runId, tag: "cancelled" });
  const facts = await owner.query(
    "select id,labels from public.content_nodes where kind='ledger' and aggregate_kind='run' and aggregate_id=$1 order by id",
    [runId],
  );
  assert.deepEqual(facts.rows, [
    { id: "decided-0", labels: clear },
    { id: "ended", labels: marked },
    { id: "unchanged", labels: clear },
  ]);

  // A command can arrive before the first attempt. The late attempt must then find the end.
  const early = aFence({ runId: "early", attemptId: "early-first" });
  assert.equal(await session.readRunState(ctx, early.runId), undefined);
  await endRun(ctx, early.runId);
  await assert.rejects(
    session.fenceAttempt(
      ctx,
      { variant: "new_attempt", requestId: "early", projectId: p1, runId: early.runId, attemptId: early.attemptId },
      runRules,
    ),
    /attempt_superseded: the run has ended/,
  );
});

// Each proof needs an empty project. A second project checks visibility under the same principal.
async function freshProjects(t: TestContext, name: string) {
  const { db, owner } = await repositories(t);
  const who = actor(name, "service");
  const a = crypto.randomUUID();
  const b = crypto.randomUUID();
  await owner.query("insert into public.projects values ($1,1,2,1),($2,1,2,1)", [a, b]);
  await enrol(owner, who, [
    [a, "member"],
    [b, "member"],
  ]);
  const local = await db.resolveScope(who, a);
  const foreign = await db.resolveScope(who, b);
  assert.ok(local.ok && foreign.ok);
  return { db, owner, ctx: local.value, other: foreign.value, who };
}

async function blockedWriter(owner: Client, table: string, blocker: number | null = null) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const [row] = (
      await owner.query(
        "select pid from pg_locks where not granted and coalesce($1::int,pg_backend_pid())=any(pg_blocking_pids(pid))",
        [blocker],
      )
    ).rows;
    if (typeof row?.pid === "number") return row.pid;
  }
  assert.fail(`Missing blocked writer for ${table}`);
}

// Stop a turn claimant before it reads the queue, other writers at the write.
// Require the second writer to wait on the first before letting either finish.
async function raceWrites<A, B>(
  owner: Client,
  table:
    | "owner_remarks"
    | "messages"
    | "project_changes"
    | "attempts"
    | "turns"
    | "runtime_releases"
    | "items_projection"
    | "ship_records"
    | "stage_turns"
    | "runtime_revocations"
    | "capacity_reservations"
    | "item_manifests",
  firstWrite: () => Promise<A>,
  secondWrite: () => Promise<B>,
) {
  await owner.query("begin");
  try {
    const mode = table === "stage_turns" ? "access exclusive" : "share";
    await owner.query(`lock table public.${table} in ${mode} mode`);
    const left = firstWrite();
    const pid = await Promise.race([
      blockedWriter(owner, table),
      left.then(() => assert.fail("First writer bypassed barrier")),
    ]);
    const right = secondWrite();
    await Promise.race([
      blockedWriter(owner, table, pid),
      right.then(() => assert.fail("Second writer bypassed project lock")),
    ]);
    await owner.query("commit");
    return await Promise.all([left, right]);
  } finally {
    if (owner.getTransactionStatus() === "T" || owner.getTransactionStatus() === "E") await owner.query("rollback");
  }
}

const later = "2026-01-02T00:00:00.000Z";
const conflict = /IDEMPOTENCY_CONFLICT/;

function stageItem({ ctx, who }: Awaited<ReturnType<typeof freshProjects>>, id: string) {
  assert.ok(validateItemId(id));
  const itemId = id;
  const commandKey = crypto.randomUUID();
  const move = (
    effectSeq: number,
    fromState: TransitionRecordRequest["fromState"],
    toState: TransitionRecordRequest["toState"],
    { enter, ...change }: Parameters<typeof recordItemTransition>[2] = {},
    stageEvidence?: TransitionRecordRequest["stageEvidence"],
  ) => {
    const eventId = `${itemId}-${effectSeq}`;
    return recordItemTransition(
      ctx,
      {
        projectId: ctx.projectId,
        itemId,
        workflowId: `wi/${itemId}`,
        effectSeq,
        expectedRevision: effectSeq - 1,
        fromState,
        toState,
        ...(toState === "stopping" || toState === "cancelled" || fromState === "paused"
          ? { commandKey }
          : { causation: observation.causation }),
        ...(enter && { enteredStage: enter }),
        ...(stageEvidence && { stageEvidence }),
      },
      change,
      {
        ...observation,
        eventId,
        contexts: [{ kind: "item", id: itemId }],
        provenance: { ...observation.provenance, producer: who, provenanceId: eventId },
      },
    );
  };
  const enter = (seq: number, traversalId: string, turnKind: "agent" | "delivery", cap?: number) =>
    move(seq, seq === 1 ? "received" : "running", "running", {
      enter: { stageId: turnKind === "delivery" ? "publish" : "write", traversalId },
      turnKind,
      ...(cap !== undefined && { edge: { edgeId: "return", cap } }),
    });
  const take = (traversalId: string, claimId: string) => takeStageTurn(ctx, { itemId, traversalId, claimId });
  return { itemId, move, enter, take };
}

async function publishing(t: TestContext, name: string) {
  const project = await freshProjects(t, name);
  const { ctx, db, owner } = project;
  const client = proofChannels(name);
  await enrol(owner, client.actor, [[ctx.projectId, "owner"]]);
  const scope = await db.resolveScope(client, ctx.projectId);
  assert.ok(scope.ok);
  const start = ticketStarter(scope.value);
  await owner.query(`set app.project_id='${ctx.projectId}'`);
  async function publish(id: string) {
    const { resultingRef } = await start(id, id);
    assert.ok(resultingRef);
    const item = stageItem(project, resultingRef.id);
    const stage = { itemId: item.itemId, traversalId: "ship" };
    await item.enter(1, "ship", "delivery");
    assert.equal(await item.take("ship", id), "granted");
    const wait = (publication = id) => session.startDeliveryWait(ctx, { ...stage, publication });
    assert.equal((await wait()).variant, "refused");
    // The target branch can break before anything was sent. The delivery takes its claim again afterwards.
    assert.equal((await session.startDeliveryWait(ctx, { ...stage, publication: null })).variant, "waiting");
    assert.equal(await session.endDeliveryWait(ctx, stage), "granted");
    assert.equal(await item.take("ship", id), "granted");
    await owner.query("insert into public.operations values ($1,$2,$2,'digest',$3,'complete','digest','{}')", [
      ctx.projectId,
      id,
      JSON.stringify({ scope: stage, effectClass: "open_pr" }),
    ]);
    return { ...item, wait, resume: () => session.endDeliveryWait(ctx, stage) };
  }
  return { ctx, owner, start, publish };
}

// A second delivery needs the queue and the place, but the first ticket must stay visible for recovery.
test("only a settled publication gives up the delivery and its place", async (t) => {
  const { ctx, owner, start, publish } = await publishing(t, "publication");
  const a = await publish("one");
  await owner.query(
    `insert into public.operations values
     ($1,'push','push','digest','{"scope":{"itemId":"item-one-1"},"effectClass":"git_push"}','complete','digest','{}')`,
    [ctx.projectId],
  );
  await owner.query(
    `insert into public.steps values ($1,'push','push',1,'{}','{"tag":"dispatching","applied":"unknown"}')`,
    [ctx.projectId],
  );
  assert.deepEqual(await a.wait(), { variant: "refused", reason: "cannot_wait" });
  assert.equal((await start("blocked", "two")).disposition, "declined");
  await owner.query(`update public.steps set receipt='{"tag":"verified"}' where operation_id='push'`);
  // An operation of the item that published nothing says nothing about a pull request.
  assert.deepEqual(await a.wait("push"), { variant: "refused", reason: "cannot_wait" });
  assert.equal((await a.wait()).variant, "waiting");
  const stored = async () =>
    (
      await owner.query(
        "select waiting_at,requested_at,claim_id from public.delivery_waits join public.stage_turns using(project_id,item_id,traversal_id)",
      )
    ).rows;
  const firstWait = await stored();
  assert.ok(firstWait[0]?.waiting_at);
  assert.equal(firstWait[0]?.claim_id, null);
  await a.wait();
  assert.deepEqual(await stored(), firstWait);
  assert.equal(await a.take("ship", "one"), "waiting");
  assert.deepEqual(await listStageTurns(ctx, "delivery"), []);
  assert.equal((await start("duplicate", "one")).resultingRef?.kind, "running_item");
  assert.equal((await session.readOpenIntake(ctx))?.itemId, a.itemId);
  const b = await publish("two");
  assert.deepEqual((await session.readAdmission(ctx)).activeItemIds, [a.itemId, b.itemId]);
  assert.equal(await a.resume(), "waiting");
  await b.move(2, "running", "stopping");
  await b.move(3, "stopping", "cancelled");
  assert.equal((await start("late", "three")).disposition, "declined");
  assert.equal(await a.resume(), "granted");
  assert.equal(await a.resume(), "granted");
  assert.equal(await a.take("ship", "again"), "granted");
  await a.wait();
  await a.enter(2, "fix", "agent");
  await assert.rejects(a.resume(), { code: "stale_revision" });
  assert.equal(await a.take("fix", "writer"), "granted");
  assert.equal((await start("after", "three")).disposition, "declined");
});

// Polling order must not decide who goes first, and a cancellation must not leave a reservation behind.
test("the first request goes on first even after a retry", async (t) => {
  const { ctx, owner, publish } = await publishing(t, "return-order");
  const a = await publish("one");
  await a.wait();
  const b = await publish("two");
  await b.wait();
  const c = await publish("three");
  assert.equal(await b.resume(), "waiting");
  assert.equal(await a.resume(), "waiting");
  assert.equal(await b.resume(), "waiting");
  await c.wait();
  assert.equal(await a.resume(), "waiting");
  assert.equal(await b.resume(), "granted");
  assert.equal(await a.resume(), "waiting");
  await a.move(2, "running", "stopping");
  const left = `select from public.delivery_waits where item_id='${a.itemId}' and (waiting_at,requested_at) is distinct from (null,null)`;
  assert.equal((await owner.query(left)).rowCount, 0);
  await assert.rejects(a.resume(), { code: "stale_revision" });
  await a.move(3, "stopping", "cancelled");
  await assert.rejects(a.resume(), { code: "stale_revision" });
  assert.deepEqual((await session.readAdmission(ctx)).activeItemIds.toSorted(), [c.itemId, b.itemId]);
  await b.wait();
  assert.equal(await c.resume(), "granted");
});

// Both see the one free place. Only the lock of the starts keeps them from taking it together.
test("a delivery that goes on and a new start take turns", async (t) => {
  const { ctx, owner, start, publish } = await publishing(t, "return-race");
  const a = await publish("one");
  await a.wait();
  await owner.query("begin");
  await owner.query("select pg_advisory_xact_lock(hashtextextended($1, 3))", [ctx.projectId]);
  const back = a.resume();
  await waitBehind(owner, 1);
  const late = start("late", "two");
  await waitBehind(owner, 2);
  await owner.query("commit");
  assert.equal(await back, "granted");
  assert.deepEqual((await late).decline?.recovery, { variant: "ref", recoveryRef: `open_item:${a.itemId}` });
});

// Two workers can race for a traversal. Holding it must leave every other item free to run.
test("stage turns grant one claimant per traversal, including across retries and pauses", async (t) => {
  const project = await freshProjects(t, "claimants");
  const { ctx, other, owner } = project;
  const a = stageItem(project, "a");
  const b = stageItem(project, "b");
  await a.enter(1, "first", "agent");
  await b.enter(1, "first", "agent");
  assert.deepEqual(
    await raceWrites(
      owner,
      "stage_turns",
      () => a.take("first", "one"),
      () => a.take("first", "two"),
    ),
    ["granted", "waiting"],
  );
  await b.move(2, "running", "paused");
  assert.equal(await b.take("first", "one"), "waiting");
  await b.move(3, "paused", "running");
  assert.equal(await b.take("first", "two"), "granted");
  assert.deepEqual(await listStageTurns(other, "agent"), []);
  await a.move(2, "running", "paused");
  assert.equal(await a.take("first", "one"), "granted");
  assert.equal(await a.take("first", "two"), "waiting");
  assert.deepEqual(
    (await listStageTurns(ctx, "agent")).map((turn) => turn.held),
    [true, true],
  );
});

// No worker can take a discarded traversal, even when it left no output and its stage was visited again.
test("stage turns hand off atomically and queue returns before new work in arrival order", async (t) => {
  const project = await freshProjects(t, "handoff");
  const { ctx } = project;
  const a = stageItem(project, "a");
  const b = stageItem(project, "b");
  const fresh = stageItem(project, "fresh");
  await a.enter(1, "first", "agent");
  assert.equal(await a.take("first", "one"), "granted");
  await a.enter(2, "second", "delivery");
  await assert.rejects(a.take("first", "one"), /stale_revision/);
  assert.deepEqual(await listStageTurns(ctx, "agent"), []);
  await b.enter(1, "other", "delivery");
  assert.equal(await a.take("second", "one"), "granted");
  assert.equal(await b.take("other", "two"), "waiting");
  assert.equal(await b.take("other", "one"), "waiting");
  await fresh.enter(1, "new", "agent");
  // The edge is checked after the handoff. Its refusal must roll both writes back.
  await assert.rejects(a.enter(3, "again", "agent", 0), /Invalid edge/);
  assert.equal(await a.take("second", "one"), "granted");
  await a.enter(3, "again", "agent", 1);
  assert.equal(await b.take("other", "two"), "granted");
  await b.enter(2, "retry", "agent");
  assert.deepEqual(await listStageTurns(ctx, "delivery"), []);
  assert.deepEqual(await listStageTurns(ctx, "agent"), [
    { itemId: "a", traversalId: "again", sequence: 5, returned: true, held: false },
    { itemId: "b", traversalId: "retry", sequence: 6, returned: true, held: false },
    { itemId: "fresh", traversalId: "new", sequence: 4, returned: false, held: false },
  ]);
  await assert.rejects(a.enter(4, "second", "delivery"), /Invalid traversal/);
  assert.equal(await a.take("again", "two"), "granted");
  await a.enter(3, "again", "agent", 1);
  assert.equal(await a.take("again", "one"), "waiting");
  assert.equal(await a.take("again", "two"), "granted");
  assert.equal(await fresh.take("new", "three"), "waiting");
  assert.equal(await b.take("retry", "two"), "granted");
  assert.equal(await fresh.take("new", "three"), "granted");
});

async function deliveryPair(t: TestContext, name: string, second = "trv_after_approval_b", first = "a") {
  const project = await freshProjects(t, name);
  const { db, ctx, owner } = project;
  const { projectId } = ctx;
  const client = proofChannels(`${name}-owner`);
  await enrol(owner, client.actor, [[projectId, "owner"]]);
  const context = await db.resolveScope(client, projectId);
  assert.ok(context.ok);
  const write = deskWrite(context.value, client);
  async function queue(id: string, traversalId: string) {
    const item = stageItem(project, id);
    const { itemId } = item;
    await item.enter(1, traversalId, "delivery");
    async function ask(
      approvalId: string,
      previousApprovalId?: string,
      pass: Record<string, string> = {},
      headRevision = approvalId,
    ) {
      const scope = gateScope(approvalId);
      const assessment = {
        gateKind: "ship",
        scope: { projectId, itemId, traversalId, ...pass },
        headRevision,
        approvalId,
        scopeDigest: scope.scopeDigest,
      };
      await keepShipRecord(ctx, "assessment", `review-${approvalId}`, async () => ({
        subjectId: approvalId,
        body: { assessment, bindingDigest, approvalScope: scope },
      }));
      await write(async ({ area }) => {
        const before = previousApprovalId ? await area.replace(itemId, [previousApprovalId]) : null;
        await area.open({
          scope,
          waiter: { kind: "item", itemId },
          bindingDigest,
          ...(before?.tag === "voided" && { previousApprovalId: before.scope.approvalId }),
        });
        return { result: true };
      });
      const { issue, approve } = proofFor(scope);
      await write(issue);
      return () =>
        write(async (ops) => {
          const answer = await approve(ops);
          // As when publishing the answer, hold the approval while taking the project labels.
          await ops.labelCursor();
          return answer;
        });
    }
    const join = (number: number, pushed?: string, failed = false) =>
      keepShipRecord(ctx, "joined", `join-${id}-${number}`, async () => ({
        subjectId: itemId,
        body: {
          request: {
            projectId,
            itemId,
            traversalId,
            number,
            ...(pushed && { pushed: { operationId: "op", approvalId: pushed } }),
          },
          result: failed
            ? { variant: "refused", reason: "base_clash" }
            : { variant: "joined", headRevision: "new-head" },
        },
      }));
    return { ...item, ask, join, traversalId, claim: (claimId: string) => item.take(traversalId, claimId) };
  }
  const a = await queue(first, "trv_after_approval_a");
  const b = await queue("b", second);
  const close = (id: string) => write(async ({ area }) => ({ result: await area.close(id, "digest_changed") }));
  const withdraw = (id: string) =>
    write(async ({ area }) => ({ result: await area.withdraw(id, gateScope(id).scopeDigest) }));
  const moved = (id: string) => write(async ({ area }) => ({ result: await area.close(id, "target_changed") }));
  const sendBack = (approvalId: string) =>
    write(async ({ area }) => {
      await area.sendBack(
        {
          commandId: command("return"),
          approvalId,
          expectedDigest: gateScope(approvalId).scopeDigest,
          decision: "deny",
          citationRef: "words",
        },
        async () => true,
      );
      return { result: true };
    });
  return { a, b, ctx, owner, close, withdraw, moved, sendBack, start: ticketStarter(context.value) };
}

// The rival queued first but answered second. Rejoining the queue would give it the turn.
async function joiningPair(t: TestContext, name: string) {
  const pair = await deliveryPair(t, name);
  const { a, b, moved } = pair;
  const rival = await a.ask("rival");
  const original = await b.ask("original");
  await original();
  assert.equal(await b.claim("original"), "granted");
  await rival();
  await moved("original");
  return pair;
}

async function joinedPair(t: TestContext, name: string, pushed = false) {
  const pair = await joiningPair(t, name);
  const { a, b, ctx } = pair;
  assert.equal(await a.claim("rival"), "waiting");
  await b.join(1, pushed ? "original" : undefined);
  const approve = await b.ask("replacement", "original", {}, "new-head");
  assert.equal(await a.claim("rival"), "waiting");
  const deadline = () => readTogether(ctx, async (read) => (await read.keptDelivery([b.itemId])).get(b.itemId));
  return { ...pair, approve, deadline };
}

// Why: even a poll that gets no turn writes the project labels while the completed join is being stored.
test("a rival polling during storage leaves the join and its turn together", async (t) => {
  const { a, b, ctx } = await joiningPair(t, "poll-join");
  let polled = false;
  const body = { request: { traversalId: b.traversalId }, result: { variant: "joined", headRevision: "new-head" } };
  await keepShipRecord(ctx, "joined", "join-poll", async (read) => {
    assert.equal((await read.item(b.itemId))?.status, "running");
    if (!polled) {
      polled = true;
      assert.equal(await outside(() => a.claim("rival")), "waiting");
    }
    return { subjectId: b.itemId, body };
  });
  await b.ask("replacement", "original", {}, "new-head");
  assert.ok(await readTogether(ctx, async (read) => (await read.keptDelivery([b.itemId])).has(b.itemId)));
  assert.equal(await a.claim("rival"), "waiting");
});

// Why: a claim must wait for the join to replace the old claim before it can clear lapsed turns.
test("a join holds the project lock against a rival claim", async (t) => {
  const { a, b, owner } = await joiningPair(t, "join-lock");
  const [, claim] = await raceWrites(
    owner,
    "ship_records",
    () => b.join(1),
    () => a.claim("rival"),
  );
  assert.equal(claim, "waiting");
});

// Why: nobody may have polled since the worker stopped between the void and the join.
test("pausing after the time to join has passed frees the delivery turn", async (t) => {
  const { a, b, ctx, owner } = await joiningPair(t, "pause-late");
  await owner.query(`set app.project_id='${ctx.projectId}'`);
  await owner.query("update public.approvals set changed_at=changed_at-900000 where approval_id='original'");
  await b.move(2, "running", "paused");
  assert.equal(await a.claim("rival"), "granted");
});

// Why: opening a new card after the push used to let an earlier waiter move the base yet again.
test("one join keeps the delivery through approval and hands it on after delivery", async (t) => {
  const { a, b, ctx, owner, approve, deadline } = await joinedPair(t, "keep-turn", true);
  assert.ok(await deadline());
  assert.equal(await b.claim("original"), "waiting");
  assert.equal(await b.claim("replacement"), "waiting");
  await approve();
  assert.equal(await b.claim("replacement"), "granted");
  assert.equal(await deadline(), undefined);
  assert.equal(await a.claim("rival"), "waiting");
  await owner.query(`set app.project_id='${ctx.projectId}'`);
  await owner.query("update public.approvals set state='consumed' where approval_id='replacement'");
  await b.move(
    2,
    "running",
    "delivered",
    {},
    {
      projectId: ctx.projectId,
      itemId: b.itemId,
      stageId: "publish",
      traversalId: b.traversalId,
      assessmentRef: "passed",
      outputs: [],
      checkpoints: [],
    },
  );
  assert.equal(await a.claim("rival"), "granted");
});

// Why: even a retry of the join must not restart the fifteen minutes. Nobody polls for the unanswered item.
test("a late approval has to ask again after another delivery takes the expired turn", async (t) => {
  const { a, b, ctx, owner, approve, deadline, withdraw } = await joinedPair(t, "late-turn");
  await owner.query(`set app.project_id='${ctx.projectId}'`);
  const age = (minutes: number) =>
    owner.query(
      "update public.stage_turns set claimed_at=clock_timestamp()-make_interval(mins=>$1) where item_id='b'",
      [minutes],
    );
  await age(14);
  assert.ok(await deadline());
  assert.equal(await a.claim("rival"), "waiting");
  await age(15);
  await b.join(1);
  assert.equal(await deadline(), undefined);
  assert.equal(await a.claim("rival"), "granted");
  await approve();
  assert.equal(await b.claim("replacement"), "waiting");
  await withdraw("rival");
  assert.equal(await b.claim("replacement"), "granted");
});

// Why: the workflow can take time to close a card or leave the stage after a decision.
test("a cancel, pause, return or failed join frees a kept turn immediately", async (t) => {
  for (const end of ["cancel", "pause", "return", "clash"]) {
    const { a, b, sendBack, deadline } = await joinedPair(t, `release-${end}`);
    if (end === "cancel") await b.move(2, "running", "stopping");
    if (end === "pause") {
      await b.move(2, "running", "paused");
      await b.move(3, "paused", "running");
    }
    if (end === "return") await sendBack("replacement");
    if (end === "clash") await b.join(2, undefined, true);
    assert.equal(await deadline(), undefined, end);
    assert.equal(await a.claim("rival"), "granted", end);
  }
});

// Why: the approval takes over a held turn while another worker is trying to clear it.
test("concurrent delivery claims grant only the joined commit its turn", async (t) => {
  const { a, b, owner, approve } = await joinedPair(t, "race-join");
  await approve();
  assert.deepEqual(
    await raceWrites(
      owner,
      "stage_turns",
      () => a.claim("rival"),
      () => b.claim("replacement"),
    ),
    ["waiting", "granted"],
  );
});

// An earlier unanswered gate cannot outrank an approved change. A read cannot grant or clear a claim.
test("delivery order follows approvals on its snapshot without taking a turn", async (t) => {
  const { a, b, ctx, withdraw } = await deliveryPair(t, "order");
  const order = () => session.readTogether(ctx, (read) => read.deliveryOrder());
  const first = await a.ask("first");
  const second = await b.ask("second");
  assert.deepEqual((await order()).next, { variant: "undecided" });
  await second();
  assert.deepEqual((await order()).next, { variant: "ordered", itemIds: ["b"] });
  await first();
  assert.deepEqual((await order()).next, { variant: "ordered", itemIds: ["a", "b"] });
  assert.equal(await a.claim("first"), "granted");
  await withdraw("first");
  // The next grant clears the lapsed claim, so nobody holds the turn.
  assert.deepEqual(await order(), { holder: { variant: "none" }, next: { variant: "ordered", itemIds: ["b"] } });
  assert.equal(await b.claim("second"), "granted");
  assert.deepEqual((await order()).next, { variant: "undecided" });
});

// The earlier waiter needs its own assessment. Once both qualify, queue order wins even across workers.
test("delivery claims require approval for this traversal and serialize competing grants", async (t) => {
  const { a, b, owner } = await deliveryPair(t, "approved-turns");
  assert.equal(await a.claim("current"), "waiting");
  const earlier = await a.ask("earlier", undefined, { traversalId: "another-pass" });
  await earlier();
  assert.equal(await a.claim("earlier"), "waiting");
  const extra = await a.ask("run", "earlier", { runId: "run" });
  await extra();
  assert.equal(await a.claim("run"), "waiting");
  const approveA = await a.ask("current", "run");
  const approveB = await b.ask("other");
  await Promise.all([approveA(), approveB()]);
  assert.equal(await a.claim("other"), "waiting");
  assert.equal(await b.claim("other"), "waiting");
  assert.deepEqual(
    await raceWrites(
      owner,
      "stage_turns",
      () => a.claim("current"),
      () => b.claim("other"),
    ),
    ["granted", "waiting"],
  );
  assert.equal(await a.claim("current"), "granted");
});

test("a recorded merge frees delivery while the running item waits without an agent", async (t) => {
  const { a, b, ctx, owner, start } = await deliveryPair(t, "merged-turn", undefined, "item-first-1");
  await owner.query(`set app.project_id='${ctx.projectId}'`);
  await owner.query(
    "insert into public.admission_policy (project_id,mode,max_open,revision,draining) values ($1,'auto',2,1,false)",
    [ctx.projectId],
  );
  assert.equal((await start("first", "first")).disposition, "applied");
  assert.equal((await start("pending", "pending")).disposition, "applied");
  await (await a.ask("first"))();
  await (await b.ask("second"))();
  assert.equal(await a.claim("first"), "granted");
  assert.equal(await b.claim("second"), "waiting");
  const places = () => readTogether(ctx, (read) => read.automaticPlaces());
  assert.equal(await places(), 0);
  await owner.query("update public.approvals set state='consumed' where approval_id='first'");
  await keepShipRecord(ctx, "accepted", "merge", async () => ({
    body: {},
    turn: { itemId: a.itemId, traversalId: "trv_after_approval_a" },
  }));
  assert.equal(await b.claim("second"), "granted");
  assert.equal((await readItem(ctx, a.itemId))?.status, "running");
  // Only the start that has yet to enter its first stage needs an agent.
  assert.equal(await places(), 1);
  // Nobody else notices when the workflow of a merged item is gone.
  const lost = async (state: "open" | "closed" | "missing") => {
    const reports: string[] = [];
    await session.recoverStageTurns(ctx, {
      inspect: async (w) => (w.kind === "work_item" && w.itemId === a.itemId ? { state, runs: [] } : { state: "open" }),
      signal: new AbortController().signal,
      clean: async () => assert.fail("no turn to clean"),
      probe: async () => assert.fail("no shipment"),
      report: (line) => reports.push(line),
    });
    return reports;
  };
  assert.deepEqual(await lost("open"), []);
  assert.deepEqual(await lost("closed"), [`Workflow closed for open item ${a.itemId}. The owner can cancel it.`]);
  assert.deepEqual(await lost("missing"), [`Cannot confirm workflow closure for ${a.itemId}`]);
  // The merged item gave up its place, so another ticket starts. It is still open for everything else.
  assert.equal((await start("third", "third")).disposition, "applied");
  assert.match(JSON.stringify(await start("fourth", "fourth")), /open_item:item-pending-1/);
  assert.ok((await session.readAdmission(ctx)).activeItemIds.includes(a.itemId));
  // With room to spare, only an agent can be missing.
  await owner.query(
    `update public.intakes set record=record || '{"disposition":"dismissed","rejectionRef":"source_update_failed"}'
     where source_object_id='third'`,
  );
  await owner.query("update public.admission_policy set max_open=4");
  assert.equal(await places(), 1);
  await a.enter(2, "next", "agent");
  assert.equal(await places(), 0);
});

// Pause the grant while the earlier approval is being answered. The answer cannot displace the winner.
test("an earlier pending delivery gives way even when its approval races the grant", async (t) => {
  const { a, b, ctx, owner } = await deliveryPair(t, "pending-turn");
  const approveA = await a.ask("first");
  const approveB = await b.ask("second");
  await approveB();
  assert.equal(await a.claim("first"), "waiting");
  assert.deepEqual(await raceWrites(owner, "stage_turns", () => b.claim("second"), approveA), ["granted", "approved"]);
  assert.equal(await a.claim("first"), "waiting");
  // The broker has used up the approval. The holder can still retry its grant.
  await owner.query(`set app.project_id='${ctx.projectId}'`);
  await owner.query("update public.approvals set state='consumed' where approval_id='second'");
  assert.equal(await a.claim("first"), "waiting");
  assert.equal(await b.claim("second"), "granted");
});

test("a new ship gate after consumption yields the turn until the next approval can claim it", async (t) => {
  const { a, b, ctx, owner, withdraw } = await deliveryPair(t, "consumed-turn");
  const first = await a.ask("first");
  await first();
  assert.equal(await a.claim("first"), "granted");
  await owner.query(`set app.project_id='${ctx.projectId}'`);
  await owner.query("update public.approvals set state='consumed' where approval_id='first'");
  const rival = await b.ask("rival");
  await rival();
  assert.equal(await b.claim("rival"), "waiting");
  const next = await a.ask("next", "first");
  assert.equal(await b.claim("rival"), "granted");
  await next();
  assert.equal(await a.claim("next"), "waiting");
  await withdraw("rival");
  assert.equal(await a.claim("next"), "granted");
});

// A near match would opt in by mistake if the underscores were SQL wildcards.
test("an approved delivery cannot take a legacy holder's turn during its approval wait", async (t) => {
  const { a, b } = await deliveryPair(t, "legacy-turn", "trvXafterXapprovalXb");
  const approveA = await a.ask("first");
  assert.equal(await b.claim("legacy-worker"), "granted");
  await b.ask("legacy");
  await approveA();
  assert.equal(await a.claim("first"), "waiting");
  assert.equal(await b.claim("legacy-worker"), "granted");
});

test("a delivery waiting for a second approval yields its claim only while running and settled", async (t) => {
  const { a, b, ctx, owner, close } = await deliveryPair(t, "joined-turn");
  const approveA = await a.ask("original");
  await approveA();
  assert.equal(await a.claim("original"), "granted");
  const approveB = await b.ask("second");
  await approveB();
  await a.ask("overlap");
  assert.equal(await b.claim("second"), "waiting");
  await close("overlap");
  const joined = await a.ask("joined", "original");
  await a.move(2, "running", "paused");
  const holder = async () => (await session.readTogether(ctx, (read) => read.deliveryOrder())).holder.variant;
  assert.equal(await holder(), "held");
  assert.equal(await b.claim("second"), "waiting");
  await a.move(3, "paused", "running");
  assert.equal(await holder(), "none");
  await owner.query(`set app.project_id='${ctx.projectId}'`);
  await owner.query(
    `insert into public.operations values
    ($1,'ship','ship','digest','{"scope":{"itemId":"a"}}','needs_owner','digest','{}')`,
    [ctx.projectId],
  );
  assert.equal(await holder(), "held");
  assert.equal(await b.claim("second"), "waiting");
  assert.equal(await a.claim("original"), "waiting");
  assert.equal(await a.claim("joined"), "waiting");
  assert.equal((await listStageTurns(ctx, "delivery"))[0]?.held, true);
  await owner.query("update public.operations set state='refused' where operation_id='ship'");
  assert.deepEqual(await raceWrites(owner, "stage_turns", () => b.claim("second"), joined), ["granted", "approved"]);
  assert.deepEqual(await listStageTurns(ctx, "delivery"), [
    { itemId: "a", traversalId: "trv_after_approval_a", sequence: 1, returned: false, held: false },
    { itemId: "b", traversalId: "trv_after_approval_b", sequence: 2, returned: false, held: true },
  ]);
  assert.equal(await a.claim("joined"), "waiting");
  await close("second");
  await b.enter(2, "fix", "agent");
  assert.equal(await a.claim("joined"), "granted");
});

// Nobody polls while the replacement is pending. The holder itself must clear the old claim.
test("a delivery can take its next approved turn without another claimant", async (t) => {
  const { a, withdraw } = await deliveryPair(t, "next-turn");
  const first = await a.ask("first");
  await first();
  assert.equal(await a.claim("first"), "granted");
  const next = await a.ask("next", "first");
  await next();
  assert.equal(await a.claim("next"), "granted");
  await withdraw("next");
  assert.equal(await a.claim("next"), "waiting");
});

// Why: the gate can join before the first approval. It has no turn to keep for a later replacement.
test("a join before the first claim gives no priority over an earlier waiter", async (t) => {
  const { a, b, ctx, withdraw } = await deliveryPair(t, "reorder-turn");
  await b.join(1);
  const earlier = await a.ask("earlier");
  const first = await b.ask("first", undefined, {}, "new-head");
  assert.deepEqual(
    (await listStageTurns(ctx, "delivery")).map(({ held }) => held),
    [false, false],
  );
  await first();
  assert.equal(await b.claim("first"), "granted");
  const next = await b.ask("next", "first");
  const order = () => session.readTogether(ctx, (read) => read.deliveryOrder());
  const holder = { variant: "none" };
  assert.deepEqual(await order(), { holder, next: { variant: "undecided" } });
  await earlier();
  await next();
  assert.deepEqual(await order(), { holder, next: { variant: "ordered", itemIds: ["a", "b"] } });
  assert.equal(await b.claim("first"), "waiting");
  assert.equal(await b.claim("next"), "waiting");
  assert.equal(await a.claim("earlier"), "granted");
  await withdraw("earlier");
  assert.equal(await b.claim("next"), "granted");
});

// A waiter cannot jump a return by polling first. A paused return must not stall the queue.
test("stage turns grant the oldest runnable return before fresh work", async (t) => {
  const project = await freshProjects(t, "priority");
  const fresh = stageItem(project, "fresh");
  const back = stageItem(project, "back");
  await fresh.enter(1, "new", "agent");
  await back.enter(1, "ship", "delivery");
  await back.take("ship", "one");
  await back.enter(2, "fix", "agent");
  assert.equal(await fresh.take("new", "two"), "waiting");
  await back.move(3, "running", "paused");
  assert.equal(await fresh.take("new", "two"), "granted");
});

// A stage without a turn ends the previous claim. Closing a delivery must preserve its release time.
test("stage turns release on unqueued entry and only once across delivery and closure", async (t) => {
  const project = await freshProjects(t, "release-turn");
  const { ctx, owner } = project;
  const a = stageItem(project, "a");
  await a.enter(1, "first", "agent");
  assert.equal(await a.take("first", "one"), "granted");
  await a.move(2, "running", "running", { enter: { stageId: "check", traversalId: "review" } });
  assert.deepEqual(await listStageTurns(ctx, "agent"), []);
  await a.enter(3, "last", "delivery");
  assert.equal(await a.take("last", "two"), "granted");
  await a.move(
    4,
    "running",
    "delivered",
    {},
    {
      projectId: ctx.projectId,
      itemId: a.itemId,
      stageId: "publish",
      traversalId: "last",
      assessmentRef: "passed",
      outputs: [],
      checkpoints: [],
    },
  );
  assert.deepEqual(await listStageTurns(ctx, "delivery"), []);
  await owner.query(`set app.project_id='${ctx.projectId}'`);
  const released = async () =>
    (await owner.query("select released_at::text from public.stage_turns where traversal_id='last'")).rows[0]
      ?.released_at;
  const at = await released();
  assert.ok(at);
  const delivered = () => session.readTogether(ctx, (read) => read.deliveredAt(a.itemId));
  const deliveredAt = await delivered();
  assert.ok(deliveredAt);
  const lost = async (meanwhile?: () => Promise<unknown>) => {
    const reports: string[] = [];
    await session.recoverStageTurns(ctx, {
      async inspect() {
        await meanwhile?.();
        return { state: "closed", runs: [] };
      },
      signal: new AbortController().signal,
      clean: async () => assert.fail("no turn to clean"),
      probe: async () => assert.fail("no shipment"),
      report: (line) => reports.push(line),
    });
    return reports;
  };
  // A delivered item keeps its place until it is closed, so a workflow lost in between must show.
  assert.deepEqual(await lost(), [`Workflow closed for open item ${a.itemId}. The owner can cancel it.`]);
  // The end can be stored between the list and the look at the workflow.
  assert.deepEqual(await lost(() => a.move(5, "delivered", "closed")), []);
  assert.deepEqual(await delivered(), deliveredAt);
  assert.equal(await released(), at);
  assert.deepEqual(await listStageTurns(ctx, "delivery"), []);
});

// A stop must leave the delivery occupied until the workflow records the end of its outstanding effects.
test("stage turns stay held through stopping and release once on cancellation", async (t) => {
  const project = await freshProjects(t, "cancel-turn");
  const a = stageItem(project, "a");
  const b = stageItem(project, "b");
  await a.enter(1, "last", "delivery");
  await b.enter(1, "queued", "delivery");
  assert.equal(await a.take("last", "one"), "granted");
  await b.move(2, "running", "stopping");
  await assert.rejects(b.take("queued", "two"), /stale_revision/);
  await a.move(2, "running", "stopping");
  await assert.rejects(a.take("last", "one"), /stale_revision/);
  assert.deepEqual(await listStageTurns(project.ctx, "delivery"), [
    { itemId: "a", traversalId: "last", sequence: 1, returned: false, held: true },
  ]);
  const cancel = () => a.move(3, "stopping", "cancelled");
  assert.deepEqual(await cancel(), await cancel());
  assert.deepEqual(await listStageTurns(project.ctx, "delivery"), []);
  await assert.rejects(a.take("last", "one"), /stale_revision/);
});

// Failure and cancellation can both precede cleanup on the host.
for (const outcome of ["failed", "cancelled"] as const)
  test(`a terminal claim waits for the host after the item is ${outcome}`, async (t) => {
    const project = await freshProjects(t, outcome);
    const item = stageItem(project, "ticket");
    await item.enter(1, "work", "agent");
    await item.take("work", "one");
    if (outcome === "cancelled") {
      await item.move(2, "running", "stopping");
      await item.move(3, "stopping", outcome);
    } else await item.move(2, "running", outcome);
    assert.equal((await listStageTurns(project.ctx, "agent")).length, 1);
    assert.equal(await session.hasOpenItems(project.ctx), true);
    const next = stageItem(project, "next");
    await next.enter(1, "work", "agent");
    assert.equal(await next.take("work", "two"), "waiting");
  });

// A route change cannot leave a live approval behind. Voiding it after failure must free the claim.
test("delivery waits for approval closure on a return and after an outcome", async (t) => {
  const project = await freshProjects(t, "approval-turn");
  const { ctx } = project;
  const item = stageItem(project, "ticket");
  await item.enter(1, "publish", "delivery");
  await item.take("publish", "one");
  const write = (name: string, work: Write) =>
    recordApproval(ctx, { ...identity(name), operation: "approval", input: 1 }, approvalPolicy, work);
  await write("gate", async ({ area }) => {
    await area.open({ scope: gateScope("gate"), waiter: itemWait, bindingDigest });
    return { result: true };
  });
  await assert.rejects(item.enter(2, "fix", "agent"), /stale_revision/);
  await item.move(2, "running", "failed");
  assert.equal((await listStageTurns(ctx, "delivery")).length, 1);
  await write("void", async ({ area }) => ({ result: await area.close("gate", "digest_changed") }));
  assert.deepEqual(await listStageTurns(ctx, "delivery"), []);
});

// An operation can outlast the stage that sent it.
test("a pending shipment without a delivery turn still holds the build and the next delivery", async (t) => {
  const project = await freshProjects(t, "shipment");
  const { ctx, owner } = project;
  const old = stageItem(project, "old");
  await old.enter(1, "publish", "delivery");
  await old.take("publish", "one");
  await owner.query(`set app.project_id='${ctx.projectId}'`);
  await owner.query(
    `insert into public.operations values
    ($1,'ship','ship','digest','{"scope":{"itemId":"old"}}','needs_owner','digest','{}')`,
    [ctx.projectId],
  );
  await assert.rejects(old.enter(2, "fix", "agent"), /stale_revision/);
  await old.move(2, "running", "failed");
  assert.equal((await listStageTurns(ctx, "delivery")).length, 1);
  // Even if the queue entry is lost, the operation alone is enough.
  await owner.query("update public.stage_turns set active=false,released_at=now()");
  assert.equal(await session.hasOpenItems(ctx), true);
  const next = stageItem(project, "next");
  await next.enter(1, "send", "delivery");
  assert.equal(await next.take("send", "one"), "waiting");
  // No recorded holder does not mean the queue is free to proceed.
  assert.deepEqual(await session.readTogether(ctx, (read) => read.deliveryOrder()), {
    holder: { variant: "none" },
    next: { variant: "undecided" },
  });
});

async function pinRun(owner: Client, id: string, item: string, run: string) {
  await owner.query(`set app.project_id='${id}';
    insert into public.runtime_releases values ('${id}','r','m','{}','proof',now());
    insert into public.item_manifests values ('${id}','${item}','m','a',sha256('a'),'r','{}');
    insert into public.stage_runtime_pins values ('${id}','${item}','first','pin','{}',now());
    insert into public.activity_results values ('${id}','run/${run}',1,'releases.resolveRuntime.v1',
      sha256('a'),'{"stageRuntimeRef":"pin"}',null)`);
}

// A closed parent is insufficient. Neither an unrelated fence nor an owner decision can stand in for its children.
test("an abandoned stage turn needs a recorded end, closed children and a clean host", async (t) => {
  const project = await freshProjects(t, "sweep");
  const { ctx, owner } = project;
  await owner.query(`set app.project_id='${ctx.projectId}'`);
  const item = stageItem(project, "ticket");
  await item.enter(1, "last", "agent");
  await item.take("last", "holder");
  await item.move(2, "running", "paused");
  const reports: string[] = [];
  const closed = { state: "closed", runs: [] } as const;
  const sweep = async (inspect: Parameters<typeof session.recoverStageTurns>[1]["inspect"], clean = true) => {
    await session.recoverStageTurns(ctx, {
      inspect,
      signal: new AbortController().signal,
      clean: async () => clean,
      probe: async () => assert.fail("no shipment"),
      report: (line) => reports.push(line),
    });
    return (await listStageTurns(ctx, "agent")).length;
  };
  assert.equal(await sweep(async () => closed), 1);
  assert.match(reports.pop() ?? "", /owner.*cancel/);
  assert.equal(await item.take("last", "holder"), "granted");
  await item.move(3, "paused", "running");
  await recordApproval(ctx, { ...identity("sweep"), operation: "approval", input: 1 }, approvalPolicy, async (ops) => {
    await ops.area.open({ scope: gateScope("sweep"), waiter: itemWait, bindingDigest });
    return { result: true };
  });
  await item.move(4, "running", "stopping");
  await item.move(5, "stopping", "cancelled");
  assert.equal(await sweep(async () => ({ state: "open" })), 1);
  assert.deepEqual(await session.listOpenApprovals(ctx, "ticket"), ["sweep"]);
  for (const state of ["open", "missing", "incomplete"] as const)
    assert.equal(await sweep(async () => ({ state, runs: [] })), 1);
  const runId = "child";
  assert.ok(validateRunId(runId));
  const child = { state: "closed", runs: [runId, runId] } as const;
  assert.equal(await sweep(async (w) => (w.kind === "run" ? { state: "open" } : child)), 1);
  assert.equal(await sweep(async (w) => (w.kind === "run" ? { state: "missing" } : child)), 1);
  await owner.query(
    `insert into public.run_fences values
    ($1,'child',0,null,'none','new_attempt',false,'{"tag":"requested","runId":"child"}',0)`,
    [ctx.projectId],
  );
  // Another item's pre-assembly child is still running. Its runtime selection proves whose it is.
  await pinRun(owner, ctx.projectId, "other", "other");
  await owner.query("insert into public.run_fences values ($1,'other',0,null,'none','new_attempt',false,'{}',0)", [
    ctx.projectId,
  ]);
  assert.equal(
    await sweep(async (w) => (w.kind === "run" && w.runId === "other" ? { state: "open" } : closed), false),
    1,
  );
  assert.equal((await session.readRunState(ctx, runId))?.state.tag, "cancelled");
  assert.deepEqual(await session.listOpenApprovals(ctx, "ticket"), []);
  const inspected: string[] = [];
  assert.equal(
    await sweep(async (w) => {
      if (w.kind === "run") inspected.push(w.runId);
      return { state: "closed", runs: ["unstored", "unstored"] };
    }),
    0,
  );
  assert.deepEqual(inspected, ["unstored"]);
});

const subscription = { provider: "provider", providerAccountRef: "shared" };
const measured = "2026-01-01T00:00:00.000Z";
const short: C.QuotaWindow = { kind: "5h", unit: "percent", remaining: 0, limitReached: true, resetsAt: later };
const long: C.QuotaWindow = { kind: "7d", unit: "unknown", limitReached: false };
const report = (evidenceRef: string, observedAt: string, ...windows: C.QuotaWindow[]) => ({
  ...subscription,
  variant: "observed" as const,
  origin: "rpc" as const,
  measurementQuality: "reported" as const,
  evidenceRef,
  observedAt,
  windows,
});

function observeQuota(ctx: ProjectContext, effectSeq: number, value: C.QuotaObservation) {
  return recordQuotaActivity(ctx, { ...activity, effectSeq, input: JSON.stringify(value) }, async ({ area }) => ({
    result: await area.observe(value),
  }));
}

// A poll can miss the exhausted window, or arrive late with a useful reading for just one of the windows.
test("quota readings keep independent dates and evidence across partial, unavailable and repeated polls", async (t) => {
  const { ctx } = await freshProjects(t, "quota-reader");
  const middle = "2026-01-01T01:00:00.000Z";
  const exhausted = report("limit", middle, short);
  const old = report("old", measured, { ...short, remaining: 80, limitReached: false }, long);
  assert.deepEqual(await observeQuota(ctx, 1, exhausted), { variant: "accepted", revision: 1 });
  assert.deepEqual(await observeQuota(ctx, 2, old), { variant: "accepted", revision: 2 });
  assert.deepEqual(await observeQuota(ctx, 3, exhausted), { variant: "duplicate", currentRevision: 2 });
  assert.deepEqual(await observeQuota(ctx, 4, report("late", measured, long)), {
    variant: "superseded",
    currentRevision: 2,
  });
  await observeQuota(ctx, 5, { ...subscription, variant: "unavailable", observedAt: later });
  assert.deepEqual(await readQuotaAccount(ctx, subscription), {
    ...subscription,
    revision: 3,
    unavailableAt: later,
    readings: [
      { window: short, observedAt: middle, evidenceRef: "limit", measurementQuality: "reported" },
      { window: long, observedAt: measured, evidenceRef: "old", measurementQuality: "reported" },
    ],
    limit: null,
    outage: null,
  });
  const clear = { kind: "5h", unit: "percent", remaining: 50, limitReached: false } as const;
  await observeQuota(ctx, 6, report("clear", later, clear));
  assert.deepEqual(
    (await readQuotaAccount(ctx, subscription))?.readings.map((r) => r.window),
    [clear, long],
  );
});

// Shared subscription names must not let a tenant see another tenant's allowance.
test("quota is scoped by project, provider and opaque account", async (t) => {
  const { ctx, other } = await freshProjects(t, "quota-member");
  await observeQuota(ctx, 1, report("first", measured, short));
  assert.equal(await readQuotaAccount(other, subscription), undefined);
  assert.equal(await readQuotaAccount(ctx, { ...subscription, provider: "another" }), undefined);
  assert.equal(await readQuotaAccount(ctx, { ...subscription, providerAccountRef: "another" }), undefined);
  await observeQuota(other, 1, report("second", later, long));
  assert.deepEqual((await readQuotaAccount(ctx, subscription))?.readings[0]?.window, short);
  assert.deepEqual((await readQuotaAccount(other, subscription))?.readings[0]?.window, long);
});

// Hold a changed account until the second poll waits. Reading before taking the lock would lose one window.
test("concurrent quota observations merge against the last committed revision", async (t) => {
  const { ctx, owner } = await freshProjects(t, "quota-writers");
  await observeQuota(ctx, 1, { ...subscription, variant: "unavailable", observedAt: measured });
  const held = Promise.withResolvers<void>();
  const first = recordQuotaActivity(ctx, { ...activity, effectSeq: 2 }, async ({ area }) => {
    const result = await area.observe(report("first", later, short));
    held.resolve();
    const deadline = Date.now() + 3500;
    while (!(await owner.query("select from pg_locks where not granted")).rows.length)
      assert.ok(Date.now() < deadline, "The second poll did not wait for the account");
    return { result };
  });
  await Promise.race([held.promise, first]);
  const second = observeQuota(ctx, 3, report("second", later, long));
  assert.deepEqual(await Promise.all([first, second]), [
    { variant: "accepted", revision: 2 },
    { variant: "accepted", revision: 3 },
  ]);
  assert.deepEqual(
    (await readQuotaAccount(ctx, subscription))?.readings.map((r) => r.window),
    [short, long],
  );
});

function retryQuota(ctx: ProjectContext, effectSeq: number, cause: "limit" | "outage", state: session.QuotaRetry) {
  return recordQuotaActivity(
    ctx,
    { ...activity, effectSeq, input: { ...subscription, cause, ...state } },
    async ({ area }) => ({
      result: await area.retry(subscription, cause, () => state),
    }),
  );
}

// A fast host clock must not prevent later corrections to either a reading or a retry.
test("quota allows at most a minute ahead of the database clock", async (t) => {
  const { ctx, owner } = await freshProjects(t, "quota-clock");
  const at = (await owner.query("select clock_timestamp() as at")).rows[0]?.at;
  assert.ok(at instanceof Date);
  const ahead = (seconds: number) => new Date(at.getTime() + seconds * 1000).toISOString();
  t.mock.timers.enable({ apis: ["Date"], now: at.getTime() + 120_000 });
  const invalid = { code: "invalid_request" };
  await assert.rejects(observeQuota(ctx, 1, report("fast", ahead(90), long)), invalid);
  const block = { observedAt: ahead(90), retryAt: ahead(180), consecutiveFailures: 1 };
  await assert.rejects(retryQuota(ctx, 2, "limit", block), invalid);
  assert.equal(await readQuotaAccount(ctx, subscription), undefined);
  assert.deepEqual(await observeQuota(ctx, 3, report("near", ahead(60), long)), { variant: "accepted", revision: 1 });
  assert.equal(await retryQuota(ctx, 4, "limit", { ...block, observedAt: ahead(60) }), 2);
});

// A late reset can extend the wait without counting another failed trial.
test("quota retries at the same time keep the highest failure count and break ties by deadline", async (t) => {
  const { ctx } = await freshProjects(t, "quota-tie");
  const retry = (seq: number, state: session.QuotaRetry) => retryQuota(ctx, seq, "limit", state);
  const success = { observedAt: measured, retryAt: null, consecutiveFailures: 0 };
  const first = { observedAt: measured, retryAt: "2026-01-01T00:00:30.000Z", consecutiveFailures: 1 };
  const second = { observedAt: measured, retryAt: "2026-01-01T00:01:00.000Z", consecutiveFailures: 2 };
  assert.equal(await retry(1, success), 1);
  assert.equal(await retry(2, first), 2);
  assert.equal(await retry(3, second), 3);
  const longer = { ...second, retryAt: later };
  assert.equal(await retry(4, longer), 4);
  assert.equal(await retry(5, second), 4);
  assert.equal(await retry(6, first), 4);
  assert.deepEqual((await readQuotaAccount(ctx, subscription))?.limit, longer);
});

// A refusal may have no window at all. A successful trial must clear its wait without erasing a separate outage.
test("quota retries survive activity replay and clear independently after a trial", async (t) => {
  const { ctx } = await freshProjects(t, "quota-trial");
  await recordQuotaActivity(ctx, { ...activity, effectSeq: 0 }, async ({ area }) => ({
    result: await area.retry(subscription, "limit", () => undefined),
  }));
  assert.equal(await readQuotaAccount(ctx, subscription), undefined);
  const block = { observedAt: measured, retryAt: later, consecutiveFailures: 1 };
  const success = { observedAt: later, retryAt: null, consecutiveFailures: 0 };
  assert.equal(await retryQuota(ctx, 1, "limit", block), 1);
  assert.equal(await retryQuota(ctx, 2, "outage", block), 2);
  assert.equal(await retryQuota(ctx, 3, "limit", success), 3);
  assert.equal(await retryQuota(ctx, 1, "limit", block), 1);
  assert.equal(await retryQuota(ctx, 4, "limit", block), 3);
  const account = await readQuotaAccount(ctx, subscription);
  assert.deepEqual(account?.limit, success);
  assert.deepEqual(account?.outage, block);
});

// Only the closed observation shape may enter the account row.
test("quota rejects extra provider data, repeated window kinds and impossible percentages", async (t) => {
  const { ctx } = await freshProjects(t, "quota-invalid");
  const raw = { ...report("extra", measured, long), raw: "unexpected" };
  for (const value of [
    raw,
    report("twice", measured, long, long),
    report("bad", measured, { ...short, remaining: 101 }),
  ])
    await assert.rejects(observeQuota(ctx, 1, value), /Invalid quota observation/);
  assert.equal(await readQuotaAccount(ctx, subscription), undefined);
});

// A release change must see a concurrent open, and a pin must see a concurrent revocation.
test("runtime releases pin manifests and stage runtimes, refuse revoked releases and block change while items are open", async (t) => {
  const { owner, ctx, other, who } = await freshProjects(t, "release-writer");
  const { projectId } = ctx;
  const component = (kind: string) => ({
    kind,
    family: kind,
    version: "1.0.0",
    digest: digest(kind),
    sourceRevision: "rev",
    provenanceRef: "source",
    contractRefs: ["v1"],
  });
  const sandboxImage = component("sandbox_image");
  const adapter = component("adapter");
  const cli = component("cli");
  const cohort = { variant: "stable" } as const;
  const profile = {
    profileId: "profile",
    provider: "provider",
    adapter,
    cli,
    capabilityRef: "cap",
    credentialProbeRef: "probe",
  };
  const release = (id: string) => {
    const base = {
      manifestId: `runtime-${id}`,
      cohort,
      components: [sandboxImage, adapter, cli],
      skills: [],
      tools: [],
      sandboxImage,
      profiles: [profile],
      providerAlternatives: [],
      compatibilityRef: "compat",
      compatibilityEvidenceRefs: ["proof"],
    };
    return {
      releaseId: id,
      manifest: { ...base, digest: digest(base) },
      compatibilityEvidenceRef: "proof",
      createdAt: now,
    };
  };
  const a = release("a");
  const b = release("b");
  const activate = (id: string) => recordRuntimeRelease(ctx, identity(id), release(id));

  // Both initial writers would publish revision one if they only locked an existing pointer.
  const [one, two] = await raceWrites(
    owner,
    "runtime_releases",
    () => activate("a"),
    () => activate("b"),
  );
  assert.deepEqual([one.revision, two.revision], [1, 2]);
  assert.deepEqual(await recordRuntimeRelease(ctx, identity("b"), { ...b, createdAt: later }), two);
  const changed = { ...b, manifest: { ...b.manifest, profiles: [{ ...profile, provider: "different" }] } };
  for (const id of ["b", "fresh"]) await assert.rejects(recordRuntimeRelease(ctx, identity(id), changed), conflict);
  await assert.rejects(
    recordRuntimeRelease(ctx, identity("canary"), {
      ...a,
      manifest: { ...a.manifest, cohort: { variant: "canary", experimentId: "experiment" } },
    }),
    /not supported yet/,
  );
  assert.deepEqual(await readRuntimeProfile(ctx, "runtime-b", "profile"), profile);
  assert.equal(await readRuntimeProfile(ctx, "runtime-b", "missing"), undefined);
  assert.equal(await readRuntimeProfile(other, "runtime-b", "profile"), undefined);

  const itemId = "item";
  const secondId = "other";
  assert.ok(validateItemId(itemId) && validateItemId(secondId));
  const start = {
    projectId,
    itemId,
    ...identity("wi/item"),
    fromState: "received",
    toState: "triaging",
    causation: observation.causation,
  } as const;
  const fact = (eventId: string) => ({
    ...observation,
    eventId,
    provenance: { ...observation.provenance, producer: who },
  });
  await raceWrites(
    owner,
    "items_projection",
    () => recordItemTransition(ctx, start, { expectedRevision: 0 }, fact("opened")),
    () => assert.rejects(activate("c"), /not supported yet/),
  );
  const scope = { projectId, itemId, admissionId: "admission", workType: "feature", riskRef: "risk" };
  const manifest = {
    manifestId: "manifest",
    projectId,
    itemId,
    admittedReleaseRef: "b",
    workflowBuild: component("workflow_build"),
    pack: component("work_type_pack"),
    effectiveWorkDefinitionRef: "work",
    contractMajors: { releases: 1 },
    cohort,
    followPolicyRef: "follow",
    pinnedRuntimeRef: "runtime-b",
    admittedAt: now,
  };
  const secondScope = { ...scope, itemId: secondId };
  const secondManifest = { ...manifest, itemId: secondId, manifestId: "second" };
  // One admission cannot bind two items, even when both were previously absent.
  await raceWrites(
    owner,
    "item_manifests",
    () => recordItemManifest(ctx, scope, manifest),
    () => assert.rejects(recordItemManifest(ctx, secondScope, secondManifest), conflict),
  );
  assert.deepEqual(await recordItemManifest(ctx, scope, { ...manifest, admittedAt: later }), manifest);
  await assert.rejects(recordItemManifest(ctx, { ...scope, workType: "bug" }, manifest), conflict);
  await assert.rejects(recordItemManifest(ctx, scope, { ...manifest, followPolicyRef: "changed" }), conflict);
  assert.deepEqual(await readItemManifest(ctx, itemId), manifest);
  assert.equal(await readItemManifest(other, itemId), undefined);

  const request = {
    projectId,
    itemId,
    itemManifestRef: "manifest",
    ...identity("wi/item", 3),
    traversalId: "first",
    trigger: { variant: "stage_entered" },
  } as const;
  const pin = { stageRuntimeRef: "pin", settingsSnapshotRef: "settings", pinnedAt: now };
  const resolved = await recordStageRuntime(ctx, request, pin);
  assert.equal(resolved.variant, "resolved");
  assert.deepEqual(await recordStageRuntime(ctx, request, { ...pin, pinnedAt: later }), resolved);
  await assert.rejects(recordStageRuntime(ctx, { ...request, traversalId: "different" }, pin), conflict);
  assert.equal((await readStageRuntime(ctx, itemId, "first"))?.runtimeManifestRef, "runtime-b");
  assert.equal(await readStageRuntime(other, itemId, "first"), undefined);
  await assert.rejects(
    recordStageRuntime(
      ctx,
      {
        ...request,
        effectSeq: 4,
        trigger: { variant: "runtime_revoked", revocationId: "unsafe", revokedDigest: sandboxImage.digest },
      },
      pin,
    ),
    /runtime_revoked/,
  );

  // The earlier receipt survives, but a new traversal cannot pin the revoked release.
  const revoke = { releaseId: "b", reason: "unsafe", revokedAt: now };
  await raceWrites(
    owner,
    "runtime_revocations",
    () => revokeRuntimeRelease(ctx, identity("revoke"), revoke),
    () =>
      assert.rejects(
        recordStageRuntime(ctx, { ...request, effectSeq: 5, traversalId: "next" }, { ...pin, stageRuntimeRef: "next" }),
        /runtime_revoked/,
      ),
  );
  await revokeRuntimeRelease(ctx, identity("revoke"), { ...revoke, revokedAt: later });
  assert.equal(await readStageRuntime(ctx, itemId, "next"), undefined);
  assert.deepEqual(await recordStageRuntime(ctx, request, pin), resolved);
  await assert.rejects(
    recordItemManifest(ctx, { ...secondScope, admissionId: "new" }, secondManifest),
    /runtime_revoked/,
  );
  await assert.rejects(readRuntimeProfile(ctx, "runtime-b", "profile"), /runtime_revoked/);
  await recordItemTransition(
    ctx,
    { ...start, effectSeq: 2, fromState: "triaging", toState: "closed" },
    { expectedRevision: 1 },
    fact("closed"),
  );
  assert.equal((await activate("c")).revision, 3);
  await assert.rejects(recordRuntimeRelease(ctx, identity("restore"), b), /runtime_revoked/);
  await assert.rejects(recordItemManifest(ctx, secondScope, secondManifest), conflict);
  const app = await login("factory_app");
  t.after(() => app.end());
  await app.query(`set app.project_id='${projectId}'`);
  for (const table of ["runtime_releases", "runtime_revocations", "item_manifests", "stage_runtime_pins"]) {
    await assert.rejects(app.query(`delete from public.${table}`), { code: "42501" });
    await assert.rejects(app.query(`update public.${table} set project_id=project_id`), { code: "42501" });
  }
  await assert.rejects(app.query("update public.runtime_revocations set reason='changed'"), { code: "42501" });
  // The database also protects the admission ID if a caller bypasses the repository.
  await assert.rejects(
    app.query(
      `insert into public.item_manifests
      select project_id,'other','second',admission_id,request_digest,release_id,$1::jsonb from public.item_manifests`,
      [JSON.stringify(secondManifest)],
    ),
    { code: "23505" },
  );
});

// A delayed poll or withdrawal must never acquire or release a different request's slot.
test("capacity slots serialize polls and withdrawals, preserve host affinity and require the original fence", async (t) => {
  const { owner, ctx, other } = await freshProjects(t, "slot-writer");
  const { projectId } = ctx;
  const pool = {
    poolId: "pool",
    profileId: "profile",
    hostId: "east",
    provider: "provider",
    providerAccountRef: "account",
    totalSlots: 1,
    updatedAt: now,
  };
  const stored = await recordCapacityPool(ctx, pool);
  assert.deepEqual(await readCapacityPools(ctx, "profile", "east"), [stored]);
  assert.deepEqual(await readCapacityPools(ctx, "missing"), []);
  assert.deepEqual(await readCapacityPools(other, "profile"), []);
  for (const change of [
    { profileId: "other" },
    { hostId: "other" },
    { provider: "other" },
    { providerAccountRef: "other" },
  ])
    await assert.rejects(recordCapacityPool(ctx, { ...pool, ...change }), conflict);

  const request = (requestId: string, run = requestId) => {
    const fence = aFence({ runId: run, generation: 2, attemptId: `${run}-second` });
    return {
      projectId,
      requestId,
      runId: fence.runId,
      assignmentId: aLogicalTurn().assignmentId,
      fence,
      profileId: "profile",
    };
  };
  const poll = (req: ReturnType<typeof request>, hostId = "east", grantedAt = now) =>
    admitCapacitySlot(ctx, req, { hostId, grantedAt, reservationId: `slot-${req.requestId}` });
  const withdrawal = ({ requestId, runId, fence }: ReturnType<typeof request>) => ({
    projectId,
    requestId,
    runId,
    fence,
  });
  for (const run of ["missing", "a", "b", "collision", "early", "late", "same", "other"])
    for (const attemptId of [aFence({ attemptId: `${run}-first` }).attemptId, request(run).fence.attemptId])
      await session.fenceAttempt(
        ctx,
        { projectId, runId: request(run).runId, variant: "new_attempt", attemptId, requestId: `${run}-${attemptId}` },
        runRules,
      );
  const noSlot = { variant: "unavailable", reason: "no_slot" };
  const a = request("a");
  const b = request("b");
  assert.deepEqual(await poll({ ...request("missing"), profileId: "missing" }), noSlot);
  const race = <A, B>(left: () => Promise<A>, right: () => Promise<B>) =>
    raceWrites(owner, "capacity_reservations", left, right);
  const [grant, waiting] = await race(
    () => poll(a),
    () => poll(b),
  );
  assert.deepEqual(grant, { variant: "granted", reservationIds: ["slot-a"], generation: 2, hostId: "east" });
  assert.deepEqual(waiting, { ...noSlot, heldBy: ["a"] });
  for (const req of [a, b]) await assert.rejects(poll({ ...req, profileId: "changed" }), conflict);
  assert.deepEqual(await poll(a, "east", later), grant);

  // The runtime pin identifies a run before assembly. Its final state can precede teardown.
  await pinRun(owner, projectId, "item", "a");
  await owner.query(`insert into public.items_projection values ('${projectId}','item','task','stopping',0,'{}',null,'[{"traversalId":"first"}]',1,'end');
    insert into public.stage_turns values ('${projectId}','item','first','agent',1,false,true,now(),'claim',now(),null);
    update public.run_fences set run_state='{"tag":"completed","runId":"a"}' where run_id='a'`);
  assert.deepEqual(await poll(b), waiting);
  await owner.query(`update public.run_fences set run_state='{"tag":"requested","runId":"a"}' where run_id='a'`);

  // A withdrawal has no grant fields, but it still has to match every part of the fence.
  const withdraw = withdrawal(a);
  const release = { ...withdraw, reservationIds: ["slot-a"], generation: 2 };
  assert.deepEqual(await releaseCapacitySlot(ctx, { ...withdraw, fence: { ...a.fence, generation: 1 } }, now), {
    variant: "stale_generation",
    currentGeneration: 2,
  });
  for (const fence of [aFence({ runId: a.runId, generation: 2, attemptId: "foreign" }), { ...a.fence, generation: 3 }])
    await assert.rejects(releaseCapacitySlot(ctx, { ...withdraw, fence }, now), conflict);
  await assert.rejects(releaseCapacitySlot(ctx, { ...withdraw, generation: 2 }, now), /Invalid capacity release/);
  await assert.rejects(releaseCapacitySlot(ctx, { ...release, reservationIds: ["slot-b"] }, now), conflict);
  assert.deepEqual(await poll(b), { ...noSlot, heldBy: ["a"] });
  assert.deepEqual(await releaseCapacitySlot(ctx, release, now), { variant: "released" });
  assert.deepEqual(await releaseCapacitySlot(ctx, release, later), { variant: "already_released" });
  const [firstPoll, retry] = await race(
    () => poll(b),
    () => poll(b, "east", later),
  );
  assert.deepEqual(firstPoll, { variant: "granted", reservationIds: ["slot-b"], generation: 2, hostId: "east" });
  assert.deepEqual(retry, firstPoll);
  assert.deepEqual(await poll(a), noSlot);
  await releaseCapacitySlot(ctx, withdrawal(b), now);
  await assert.rejects(
    admitCapacitySlot(ctx, request("collision"), { reservationId: "slot-b", grantedAt: now }),
    conflict,
  );

  // Force both commit orders for a withdrawal and the first poll.
  const early = request("early");
  const late = request("late");
  const cancel = (req: typeof a) => releaseCapacitySlot(ctx, withdrawal(req), now);
  const [, refused] = await race(
    () => cancel(early),
    () => poll(early),
  );
  assert.deepEqual(refused, noSlot);
  const [racing, removed] = await race(
    () => poll(late),
    () => cancel(late),
  );
  assert.equal(racing.variant, "granted");
  assert.equal(removed.variant, "released");
  assert.deepEqual(await poll(late), noSlot);

  // Two hosts with free pools cannot independently place the same run.
  await recordCapacityPool(ctx, { ...pool, poolId: "west-pool", hostId: "west" });
  const east = request("east-request", "same");
  const west = request("west-request", "same");
  const [placed, denied] = await race(
    () => poll(east),
    () => poll(west, "west"),
  );
  assert.equal(placed.variant, "granted");
  assert.deepEqual(denied, { ...noSlot, heldBy: ["same"] });
  await cancel(east);
  const next = request("next", "same");
  for (const fence of [aFence({ runId: "same" }), aFence({ runId: "same", generation: 2, attemptId: "foreign" })])
    await assert.rejects(poll({ ...next, fence }), /attempt_superseded/);
  assert.deepEqual(await poll(west, "west"), noSlot);
  assert.equal((await poll(request("other"), "west")).variant, "granted");
});

// A matching body alone cannot authorize a replay that adds a source or dependency.
test("every content kind rejects stronger replay metadata", async (t) => {
  const app = await login("factory_app");
  t.after(() => app.end());
  await app.query(`set app.project_id='${p1}'`);
  const labelCursor = Number((await app.query("select public.lock_labels() as n")).rows[0]?.n);
  const aggregate = { kind: "item", id: "retry" };
  const provenance = { ...artifact.provenance, sourceKind: "service", provenanceId: "retry", labels: clear };
  const base = {
    ...artifact,
    labelCursor,
    aggregate,
    contexts: [aggregate],
    labels: clear,
    provenance,
    digest: artifact.digest.slice(7),
    header: {},
    body: { variant: "fact", statement: "ok", factType: "saved", subjectId: "retry", evidence: [] },
  };
  const append = async (doc: object) =>
    (await app.query("select public.append_content($1) as status", [JSON.stringify(doc)])).rows[0]?.status;
  const source = { kind: "artifact", id: "retry-source" };
  assert.equal(await append({ ...base, ...source }), "inserted");
  const secret = { ...clear, sensitive: true, sSources: ["private"] };
  for (const kind of ["ledger", "artifact", "citation"]) {
    const node = { ...base, kind, id: "retry", inputs: [source] };
    assert.equal(await append(node), "inserted");
    assert.equal(await append(node), "replay");
    if (kind === "ledger")
      assert.equal(
        await append({ ...node, provenance: { ...provenance, observedAt: "2026-02-01T00:00:00Z" } }),
        "replay",
      );
    for (const change of [
      { labels: marked },
      { labels: secret },
      { provenance: { ...provenance, labels: marked } },
      { provenance: { ...provenance, labels: secret } },
      { contexts: [aggregate, observation.aggregate] },
      { aggregate: observation.aggregate },
      { inputs: [source, attachment] },
      { inputs: [attachment] },
      { inputs: [{ ...source, digest: digest("different") }] },
    ])
      assert.equal(await append({ ...node, ...change }), "conflict", `${kind} ${JSON.stringify(change)}`);
  }
  // The same context can carry more labels by the time the caller retries.
  await app.query("begin");
  const raised = await app.query("select public.raise_labels($1) as n", [
    JSON.stringify({ ...aggregate, labels: secret, source: "private" }),
  ]);
  for (const kind of ["ledger", "artifact", "citation"]) {
    const node = { ...base, kind, id: "retry", inputs: [source], labelCursor: Number(raised.rows[0]?.n) };
    assert.equal(await append(node), "conflict", kind);
  }
  await app.query("rollback");
});

// An area write, its fact and the result must have one lifetime, including deferred failures.
test("bound activity writes commit and roll back with facts and close before publication", async (t) => {
  const { db, owner } = await repositories(t);
  const scope = await db.resolveScope(worker, p1);
  assert.ok(scope.ok);
  const ctx = scope.value;
  await owner.query(`set app.project_id='${p1}'`);
  const notes = async () => (await owner.query("select id from public.notes where id <= -100")).rows;
  const before = await listPositions(ctx);
  const fact = {
    ...observation,
    eventId: "bound",
    body: { variant: "fact", statement: "saved", factType: "saved", subjectId: "same", evidence: [] },
  } satisfies LedgerEntry;
  let bindings = 0;
  let writes = 0;
  let retained: (() => Promise<unknown>) | undefined;
  const record = recordActivityWith((tx, project) => {
    bindings++;
    assert.equal(project, p1);
    return { save: (id: number) => tx.query(sql.addNote, project, id) };
  });
  const request = { ...activity, workflowId: "bound" };
  const save = (labels: typeof marked) =>
    record(ctx, request, async (ops) => {
      writes++;
      assert.ok(Object.isFrozen(ops.area));
      retained = () => ops.area.save(-104);
      await ops.area.save(-100);
      return { result: writes, entries: [{ ...fact, labels, labelCursor: await ops.labelCursor() }] };
    });
  await assert.rejects(save(clear), code("rejected"));
  assert.deepEqual(await notes(), []);
  assert.deepEqual(await listPositions(ctx), before);
  assert.equal(await save(marked), 2);
  assert.equal(await save(marked), 2);
  assert.equal(bindings, 2);
  assert.equal(writes, 2);
  assert.ok(retained);
  await assert.rejects(retained(), code("rejected"));
  assert.equal((await readLedger(ctx, before.length, 1))[0]?.eventId, fact.eventId);

  const next = { ...request, effectSeq: 2 };
  await assert.rejects(
    record(ctx, next, async (ops) => {
      void ops.area.save(-101);
      return { result: 3 };
    }),
    code("rejected"),
  );
  let late: Promise<void> | undefined;
  await assert.rejects(
    record(ctx, next, async (ops) => {
      await ops.area.save(-102);
      // The second microtask runs after the continuation awaiting write.
      queueMicrotask(() =>
        queueMicrotask(() => {
          late = assert.rejects(ops.area.save(-103), code("rejected"));
        }),
      );
      return { result: 4 };
    }),
    code("rejected"),
  );
  assert.ok(late);
  await late;
  assert.deepEqual(await notes(), [{ id: -100 }]);
});

async function archiveProject(t: TestContext, name: string) {
  const { owner: raw, ctx, other } = await freshProjects(t, name);
  const owner = actor(`${name}-owner`);
  const { projectId } = ctx;
  await enrol(raw, owner, [
    [instance, "owner"],
    [projectId, "owner"],
    [other.projectId, "owner"],
  ]);
  const directory = openDirectory({
    ...connection,
    password: config.password("factory_migrator"),
    max: 1,
    ready: { open: true },
  });
  t.after(() => directory.close());
  await raw.query(`set app.project_id='${projectId}'`);
  const inspect = async (id = projectId) => (await directory.archivePreview({ projectId: id, owner })).blockers;
  return { raw, ctx, other, inspect };
}

// A start holds the project for share. Its new work must be visible even when the check began first.
test("archive waits for the project and reports only its outstanding work and live bindings", async (t) => {
  const { raw, ctx, other, inspect } = await archiveProject(t, "archive-work");
  const { projectId } = ctx;
  const connector = actor("archive-tracker", "connector");
  await enrol(raw, connector, []);
  await raw.query("insert into public.connector_bindings values (decode($1,'hex'),$2,1,1)", [
    key(connector),
    projectId,
  ]);
  const dispatch = crypto.randomUUID();
  await raw.query("begin");
  await raw.query("select from public.projects where id=$1 for share", [projectId]);
  const checking = inspect();
  try {
    const blocked = "select from pg_locks where not granted and pg_backend_pid()=any(pg_blocking_pids(pid))";
    for (let i = 0; !(await raw.query(blocked)).rows.length; i++) {
      assert.ok(i < 300, "archive did not wait for the project");
      await setTimeout(10);
    }
    await raw.query(
      `insert into public.items_projection values ($1,'work','task','delivered',0,'{}','manifest','[]',1,'origin')`,
      [projectId],
    );
    await raw.query(
      `insert into public.intakes values ($1,'start','tracker','ticket',1,'next','task','{"disposition":"accepted"}','{}',null,null,now())`,
      [projectId],
    );
    await raw.query(
      `insert into public.run_fences values ($1,'run',2,null,'attempt','stop',false,'{"tag":"stopped","runId":"run"}',2)`,
      [projectId],
    );
    await raw.query(
      `insert into public.outbox(project_id,id,kind,dedupe_key,target_ref,contract,payload,state,created_at,next_try,attempt_count)
       values ($1,$2,1,'start','next','start','{}',1,now(),now(),0)`,
      [projectId, dispatch],
    );
    await raw.query("commit");
  } finally {
    if (raw.getTransactionStatus() !== "I") await raw.query("rollback");
  }
  assert.deepEqual(await checking, [
    { kind: "binding", id: key(connector) },
    { kind: "dispatch", id: dispatch },
    { kind: "intake", id: "start" },
    { kind: "item", id: "work" },
    { kind: "run", id: "run" },
  ]);
  assert.deepEqual(await inspect(other.projectId), []);
  await raw.query("update public.connector_bindings set state=2,revision=2 where target_project_id=$1", [projectId]);
  await raw.query(`update public.items_projection set status='closed';
    update public.run_fences set run_state='{"tag":"completed","runId":"run"}';
    update public.outbox set state=2;
    update public.intakes set record='{"disposition":"dismissed"}'`);
  // These can all outlive the item and its run. A dead dispatch still needs the owner.
  await raw.query("update public.outbox set state=3,delivery_outcome='retry_exhausted'");
  await raw.query(
    `insert into public.outbox(project_id,id,kind,dedupe_key,topic,event_id,state,created_at,next_try,attempt_count)
     values ($1,$1,2,'wake','topic','event',1,now(),now(),0)`,
    [projectId],
  );
  await raw.query("insert into public.runs values ($1,'run','work','stage','assignment','provider',null)", [projectId]);
  await raw.query("insert into public.attempts values ($1,'run',1,'attempt')", [projectId]);
  await raw.query("insert into public.turns values ($1,'assignment',1,'run',1,'attempt','[]',true)", [projectId]);
  await raw.query(
    `insert into public.human_steps(project_id,step_id,item_id,assignment_id,owner_key,setup,state,waiter,revision)
     values ($1,'step','work','assignment',sha256('owner'::bytea),'{}','with_human','waiting',1)`,
    [projectId],
  );
  await raw.query(
    `insert into public.tracker_updates values ($1,'next','start','completed','old','new','verifying',null,1,null)`,
    [projectId],
  );
  assert.deepEqual(await inspect(), [
    { kind: "dispatch", id: dispatch },
    { kind: "human_step", id: "step" },
    { kind: "tracker_update", id: "next" },
    { kind: "turn", id: "run" },
    { kind: "wake", id: projectId },
  ]);
  await raw.query(`update public.outbox set state=2,delivery_outcome=null;
    update public.turns set reserved=false;
    update public.human_steps set outcome='{}'`);
  for (const state of ["pending", "sending"]) {
    await raw.query("update public.tracker_updates set state=$1", [state]);
    assert.deepEqual(await inspect(), [{ kind: "tracker_update", id: "next" }], state);
  }
  // Its ticket may have been deleted, so this one may never settle.
  await raw.query("update public.tracker_updates set state='needs_owner',reason='issue_changed'");
  assert.deepEqual(await inspect(), []);
  // A delivered item closes by itself. After that nobody can use what never reached it.
  await raw.query(`update public.items_projection set status='delivered';
    update public.outbox set state=3,target_ref='work',contract='urn:factory:pipeline:PipelineApprovalResolved:1' where kind=1`);
  assert.deepEqual(await inspect(), [
    { kind: "dispatch", id: dispatch },
    { kind: "item", id: "work" },
  ]);
  await raw.query("update public.items_projection set status='closed'");
  assert.deepEqual(await inspect(), []);
  // Only the worker can clean the host of a claimed stage, and an archived project has none.
  await raw.query(
    "insert into public.stage_turns values ($1,'work','stage','agent',1,false,true,now(),'claim',now(),null)",
    [projectId],
  );
  assert.deepEqual(await inspect(), [{ kind: "item", id: "work" }]);
  await raw.query("update public.stage_turns set active=false,released_at=now()");
  assert.deepEqual(await inspect(), []);
  await raw.query("update public.projects set lifecycle=4 where id=$1", [projectId]);
  await assert.rejects(inspect(), { code: "not_available" });
  await raw.query("update public.project_grants set state=2 where target_project_id=$1 and grant_kind=1", [
    other.projectId,
  ]);
  await assert.rejects(inspect(other.projectId), { code: "identity_closed" });
});

async function archivePlan(t: TestContext, name: string) {
  const { raw, ctx, inspect } = await archiveProject(t, name);
  const scope = gateScope(name);
  const op = proposed(ctx.projectId, scope);
  await effectTransaction<ProofOperation, void>(
    ctx,
    op.operationId,
    () => assert.fail("new plan"),
    async (tx) => {
      await tx.claim(op.proposal);
      tx.operation = op;
    },
  );
  await raw.query(`update public.operations set body=jsonb_set(body,'{observations}','[]')`);
  await raw.query(
    `insert into public.approvals(project_id,approval_id,item_id,scope,binding_digest,state,opened_at,changed_at)
     values ($1,$2,$3,$4,$5,'denied',1,2)`,
    [ctx.projectId, name, op.proposal.scope.itemId, scope, bindingDigest],
  );
  const end = (status: string) =>
    raw.query(`insert into public.items_projection values ($1,$2,'task',$3,0,'{}','manifest','[]',1,'origin')`, [
      ctx.projectId,
      op.proposal.scope.itemId,
      status,
    ]);
  const invocation = (state: string) =>
    raw.query(`insert into public.step_invocations values ($1,$2,$3,'operation','first',$4,'send')`, [
      ctx.projectId,
      name,
      scope.steps[0]?.stepScopeDigest,
      state,
    ]);
  return { raw, end, inspect, invocation };
}

const blockedOperation = [{ kind: "operation", id: "operation" }];

// The broker saves a plan before asking for approval. A declined change can leave that plan forever.
test("archive exempts only a complete unsent plan of an ended item with closed approvals", async (t) => {
  const { raw, end, inspect, invocation } = await archivePlan(t, "rejected");
  assert.deepEqual(await inspect(), blockedOperation);
  await end("failed");
  assert.deepEqual(await inspect(), []);
  for (const state of ["pending", "approved"]) {
    await raw.query("update public.approvals set state=$1", [state]);
    assert.deepEqual(await inspect(), [{ kind: "approval", id: "rejected" }, ...blockedOperation]);
  }
  await raw.query("update public.approvals set state='denied'");
  await invocation("released");
  assert.deepEqual(await inspect(), blockedOperation);
  await raw.query("delete from public.step_invocations");
  await raw.query(`update public.operations set body=jsonb_set(body,'{attempts}','[{}]')`);
  assert.deepEqual(await inspect(), blockedOperation);
  // Withdrawing an approval in time refuses the attempt before anything is reserved or sent.
  await raw.query(`update public.operations set body=jsonb_set(body,'{attempts}',
    '[{"request":{"stepId":"first"},"answer":{"receiptState":"denied"}}]')`);
  assert.deepEqual(await inspect(), []);
  await invocation("released");
  assert.deepEqual(await inspect(), blockedOperation);
  await raw.query("delete from public.step_invocations");
  await raw.query(`update public.operations set body=jsonb_set(body,'{attempts}','[]')`);
  assert.deepEqual(await inspect(), []);
  await raw.query(`update public.steps set receipt=jsonb_set(receipt,'{tag}','"authorized"') where step_id='second';
    update public.operations set body=jsonb_set(body,'{plan,steps,1,receipt,tag}','"authorized"')`);
  assert.deepEqual(await inspect(), blockedOperation);
  await raw.query("delete from public.steps where step_id='second'");
  assert.deepEqual(await inspect(), blockedOperation);
});

// An operation can end before a call does. Check its receipts even after the item and approvals have closed.
test("archive distinguishes verified effects from uncertain calls, reservations and missing evidence", async (t) => {
  const { raw, end, inspect, invocation } = await archivePlan(t, "finished");
  await end("closed");
  await raw.query(`update public.approvals set state='consumed'`);
  await invocation("consumed");
  const state = async (tag: string) => {
    await raw.query(
      "update public.operations set state=$1::text,body=jsonb_set(body,'{plan,tag}',to_jsonb($1::text))",
      [tag],
    );
  };
  const receipt = async (tag: string, applied = "unknown") => {
    await raw.query(
      `update public.steps set receipt=jsonb_build_object('tag',$1::text,'stepKey',step_id,'attempts',1,'applied',$2::text,'how','probe')`,
      [tag, applied],
    );
    await raw.query(`update public.operations set body=jsonb_set(body,'{plan,steps}',
      (select jsonb_agg(jsonb_build_object('stepKey',step_id,'receipt',receipt) order by ordinal) from public.steps))`);
  };
  await state("complete");
  await receipt("verified");
  assert.deepEqual(await inspect(), blockedOperation);
  await raw.query(`update public.operations set body=jsonb_set(body,'{attempts}',
    '[{"request":{"stepId":"first"}},{"request":{"stepId":"second"}}]')`);
  await raw.query("update public.step_invocations set state='reserved'");
  assert.deepEqual(await inspect(), [{ kind: "invocation", id: "send" }]);
  await raw.query("update public.step_invocations set state='consumed'");
  assert.deepEqual(await inspect(), []);
  await state("in_progress");
  assert.deepEqual(await inspect(), blockedOperation);
  await state("abandoned");
  await receipt("uncertain");
  assert.deepEqual(await inspect(), blockedOperation);
  await receipt("denied");
  assert.deepEqual(await inspect(), blockedOperation);
  await raw.query("update public.step_invocations set state='released'");
  await receipt("denied", "not_applied");
  assert.deepEqual(await inspect(), []);
  // An owner's recheck can find a write that landed after a probe had released it. The receipt stays as it was.
  const observe = (result: object) =>
    raw.query(
      `update public.operations set body=jsonb_set(body,'{observations}',
        (body->'observations')||jsonb_build_object('stepId','first','result',$1::jsonb))`,
      [JSON.stringify(result)],
    );
  await observe({ variant: "absent", authoritative: true });
  assert.deepEqual(await inspect(), []);
  for (const variant of ["present_matching", "present_conflicting"]) {
    await observe({ variant });
    assert.deepEqual(await inspect(), blockedOperation);
    // Neither proves that the write is gone.
    await observe({ code: "probe_unavailable" });
    await observe({ variant: "absent", authoritative: false });
    assert.deepEqual(await inspect(), blockedOperation);
    await observe({ variant: "absent", authoritative: true });
    assert.deepEqual(await inspect(), []);
  }
  // Nobody can say what a found write did, but the owner can have dealt with it.
  await observe({ variant: "present_conflicting" });
  await receipt("abandoned");
  assert.deepEqual(await inspect(), blockedOperation);
  await raw.query(`update public.steps set receipt=receipt||'{"handled":"by_hand","decisionRef":"mine"}'`);
  await raw.query(`update public.operations set body=jsonb_set(body,'{plan,steps}',
    (select jsonb_agg(jsonb_build_object('stepKey',step_id,'receipt',receipt) order by ordinal) from public.steps))`);
  assert.deepEqual(await inspect(), blockedOperation);
  for (const [answer, decisionRef, left] of [
    ["accept", "mine", blockedOperation],
    ["by-hand", "another", blockedOperation],
    ["by-hand", "mine", []],
  ] as const) {
    await raw.query("update public.operations set body=body||jsonb_build_object('pushAnswer',$1::jsonb)", [
      JSON.stringify({ answer, decisionRef }),
    ]);
    assert.deepEqual(await inspect(), left);
  }
  await state("complete");
  assert.deepEqual(await inspect(), blockedOperation);
  await state("abandoned");
  await raw.query("update public.operations set body=body-'pushAnswer'");
  await observe({ variant: "absent", authoritative: true });
  await receipt("denied", "not_applied");
  // The host answered after a probe had already released the invocation.
  await raw.query(`update public.operations set body=jsonb_set(body,'{attempts,0,receipt}','{}')`);
  assert.deepEqual(await inspect(), blockedOperation);
  await receipt("verified");
  assert.deepEqual(await inspect(), []);
  await raw.query("update public.steps set receipt='{}' where step_id='first'");
  assert.deepEqual(await inspect(), blockedOperation);
});

// Setup hands out access to projects. Only the operator's login may do it, and it may never undo a closed right.
test("a project is set up by the operator alone and opens for its services only when it is active", async (t) => {
  const raw = await login("factory_migrator");
  t.after(() => raw.end());
  // Earlier proofs opened the reserved project to identities of their own.
  await raw.query("delete from public.project_grants where grant_kind=1 and target_project_id=$1", [instance]);
  const migrator = { ...appConfig, password: { revealText: () => password("factory_migrator") } };
  const options = (at: typeof appConfig) => ({ ...at, max: 2, ready: { open: true } });
  const directory = openDirectory(options(migrator));
  const setup = openSetupRepositories(options(appConfig));
  const db = openRepositories(options(appConfig));
  t.after(() => Promise.all([directory.close(), setup.close(), db.close()]));
  const project = () => {
    const id = crypto.randomUUID();
    assert.ok(validateProjectId(id));
    return id;
  };
  const owner = actor("setup-owner");
  const worker = actor("setup-worker", "service");
  const claim = (projectId: ReturnType<typeof project>, file = "file") => ({
    projectId,
    owner,
    services: [worker],
    setup: {
      provider: "claude" as const,
      profileId: "main",
      workType: "ticket",
      allowedTeamIds: ["team"],
      configuration: { configId: "config", repos: [], connectors: [], profileImports: [] },
    },
    digest: digest(file),
    checked: true,
  });
  const refused = (expected: string, subject?: string) => (error: unknown) =>
    error instanceof ProvisionError && error.code === expected && error.subject === subject;
  const a = project();
  const b = project();
  const absent = project();
  const rows = async () => {
    const all: unknown[][] = [];
    for (const table of ["projects", "principals", "project_grants"])
      all.push((await raw.query(`select xmin::text,t::text as row from public.${table} t order by 2`)).rows);
    return all;
  };

  // Two setups at once wait for each other and find one project.
  assert.deepEqual(
    (await Promise.all([directory.claim(claim(a)), directory.claim(claim(a))])).map(({ tag }) => tag),
    ["provisioning", "provisioning"],
  );
  const before = await rows();
  await directory.claim(claim(a));
  assert.deepEqual(await rows(), before);
  await directory.claim(claim(b));

  for (const who of [owner, worker]) assert.equal((await db.resolveScope(who, a)).ok, false);
  assert.equal((await setup.resolveScope(worker, a)).ok, false);
  const inside = await setup.resolveScope(owner, a);
  assert.ok(inside.ok);
  assert.equal((await readProjectSetup(inside.value))?.setup.workType, "ticket");
  const activate = () => directory.move(claim(a), ({ projectId }) => ({ projectId, tag: "active" }));
  await assert.rejects(activate(), refused("incomplete"));
  // Setup cannot stand in for the archive command or undo an archive.
  await assert.rejects(
    directory.move(claim(b), (state) => ({ ...state, tag: "archived" })),
    refused("invalid"),
  );
  await raw.query("update public.projects set lifecycle=4 where id=$1", [b]);
  await assert.rejects(
    directory.move(claim(b), (state) => ({ ...state, tag: "provisioning" })),
    refused("not_available"),
  );
  await raw.query("update public.projects set lifecycle=1 where id=$1", [b]);
  await assert.rejects(directory.claim({ ...claim(a), owner: actor("intruder") }), refused("not_owner"));
  await assert.rejects(directory.claim({ ...claim(a), owner: worker }), refused("invalid"));
  // The project's own owner counts too, when the grant on the installation is gone.
  await raw.query("delete from public.project_grants where grant_kind=1 and target_project_id=$1", [instance]);
  await assert.rejects(directory.claim({ ...claim(a), owner: actor("intruder") }), refused("not_owner"));
  await directory.claim(claim(a));
  await assert.rejects(directory.claim({ ...claim(a), services: [owner] }), refused("invalid"));

  // The services' own login may read a setup and change nothing about who opens what.
  const app = await login("factory_app");
  t.after(() => app.end());
  for (const [scope, seen] of [
    [a, 1],
    [absent, 0],
  ] as const) {
    await app.query("begin");
    await app.query(`set local app.project_id='${scope}'`);
    assert.equal((await app.query("select 1 from public.project_setups")).rows.length, seen);
    await app.query("rollback");
  }
  for (const text of [
    `insert into public.projects values ('${absent}',1,2,1)`,
    "insert into public.principals values (sha256('x'),1,1)",
    `insert into public.project_grants values (sha256('x'),'${a}',1,1,1)`,
    `update public.projects set lifecycle=2 where id='${a}'`,
    "update public.project_grants set state=1",
    "update public.project_setups set failed_step=null",
    "delete from public.project_setups",
  ]) {
    await app.query("begin");
    await app.query(`set local app.project_id='${a}'`);
    await assert.rejects(app.query(text), (e: unknown) => e instanceof DatabaseError && e.code === "42501", text);
    await app.query("rollback");
  }

  await raw.query("update public.projects set lifecycle=2 where id=$1", [a]);
  // A claim alone opens nothing: a service gets its grant from a setup that finishes.
  assert.equal((await db.resolveScope(worker, a)).ok, false);
  await enrol(raw, worker, [[a, "member"]]);
  assert.ok((await db.resolveScope(worker, a)).ok);
  assert.equal((await db.resolveScope(worker, instance)).ok, false);
  // While no ticket is open the file can change. The project is closed until its setup has finished again.
  assert.equal((await directory.claim(claim(a, "changed"))).tag, "provisioning");
  assert.equal((await db.resolveScope(worker, a)).ok, false);
  await raw.query("update public.projects set lifecycle=2 where id=$1", [a]);
  await raw.query("begin");
  await raw.query(`set local app.project_id='${a}'`);
  await raw.query(
    `insert into public.items_projection values ($1,'ticket','task','running',0,'{"variant":"stable"}','manifest','[]',1,'origin')`,
    [a],
  );
  await raw.query("commit");
  await assert.rejects(directory.claim(claim(a)), refused("ticket_open"));
  const same = await directory.claim({ ...claim(a, "changed"), checked: false });
  assert.deepEqual([same.tag, same.used], ["active", true]);
  await raw.query("begin");
  await raw.query(`set local app.project_id='${a}'`);
  await raw.query("update public.items_projection set status='closed'");
  await raw.query("commit");
  // The caller found the ticket open and didn't look at the new file.
  await assert.rejects(directory.claim({ ...claim(a), checked: false }), refused("ticket_open"));
  // What finished tickets point to stays, also in a project whose last setup stopped.
  const setupOf = claim(a).setup;
  const repo = { repoId: "other", codeHostInstanceId: "host", externalRepoId: "remote", baseRef: "main" };
  const reader = {
    port: "work-source" as const,
    connector: "connector-linear" as const,
    slot: "main",
    requiredCapabilities: [],
    connectorInstanceId: "linear",
    enrollmentGeneration: 1,
    configDigest: digest("config"),
  };
  for (const lifecycle of [2, 1]) {
    await raw.query("update public.projects set lifecycle=$2 where id=$1", [a, lifecycle]);
    for (const [part, changed] of Object.entries({
      "configuration.repos": { ...setupOf, configuration: { ...setupOf.configuration, repos: [repo] } },
      "configuration.connectors": { ...setupOf, configuration: { ...setupOf.configuration, connectors: [reader] } },
      "configuration.configId": { ...setupOf, configuration: { ...setupOf.configuration, configId: "other" } },
      profileId: { ...setupOf, profileId: "other" },
    }))
      await assert.rejects(directory.claim({ ...claim(a, part), setup: changed }), refused("fixed_part", part));
  }
  await raw.query("update public.projects set lifecycle=2 where id=$1", [a]);
  assert.equal((await directory.claim(claim(a))).tag, "provisioning");
  await directory.claim(claim(a, "changed"));
  await raw.query(
    "update public.project_grants set state=2,revision=revision+1 where target_project_id=$1 and grant_kind=2",
    [a],
  );
  await assert.rejects(directory.claim(claim(a, "changed")), refused("identity_closed"));
  await raw.query("update public.projects set lifecycle=3 where id=$1", [a]);
  await assert.rejects(directory.claim(claim(a)), refused("not_available"));

  // A start and a changed file at the same moment: whichever holds the project first wins, and the other one is refused.
  await raw.query("update public.projects set lifecycle=2 where id=$1", [b]);
  const { instanceId, actorId } = owner;
  const client = {
    kind: "client",
    actor: { instanceId, actorId, kind: "human" },
    principalScopeId: "desk",
    accountId: "desk",
    clientId: "desk",
    sessionId: "session",
    verifiedOwnerChannel: false,
    origin: "human",
  } as const;
  const opened = await db.resolveScope(client, b);
  assert.ok(opened.ok);
  const start = (commandId: string, file = "file") =>
    submitIntake(
      opened.value,
      {
        commandId,
        operationName: "SubmitIntake",
        target: "EX-1",
        preconditions: {},
        payload: { ticketRef: "EX-1" },
        originalSchemaId: "urn:factory:intake:SubmitIntake:1",
        causation: observation.causation,
        servingBuild: "test",
      },
      {
        connectorInstanceId: "tracker",
        sourceObjectId: "id-1",
        ticket: { identifier: "EX-1", objective: { text: "text", labels: clear } },
        workType: "ticket",
        setupDigest: digest(file),
      },
      (tryNumber) => ({ ok: true, value: { itemId: `item-race-${tryNumber}`, kind: "start" } }),
      (reason) => ({ code: "invalid_request", recovery: { variant: "ref", recoveryRef: reason } }),
    );
  const waiting = (count: number) => waitBehind(raw, count);
  // The file comes first: it has moved the project and stops before its commit.
  await raw.query("begin");
  await raw.query("lock table public.principals in share mode");
  const changing = directory.claim(claim(b, "changed"));
  await waiting(1);
  const refusedStart = assert.rejects(start("late"), code("not_found"));
  await waiting(2);
  await raw.query("commit");
  assert.equal((await changing).tag, "provisioning");
  await refusedStart;
  await raw.query("update public.projects set lifecycle=2 where id=$1", [b]);
  // A start that was made from the earlier file comes after the whole setup.
  assert.deepEqual((await start("stale")).decline?.recovery, { variant: "ref", recoveryRef: "project_changed" });
  // The start comes first: it holds the project and stops before it has stored anything.
  await raw.query("begin");
  await raw.query("select pg_advisory_xact_lock(hashtextextended($1, 3))", [b]);
  const starting = start("first", "changed");
  await waiting(1);
  const refusedFile = assert.rejects(directory.claim(claim(b)), refused("ticket_open", "EX-1"));
  await waiting(2);
  await raw.query("commit");
  assert.equal((await starting).disposition, "applied");
  await refusedFile;
  assert.equal((await directory.claim(claim(b, "changed"))).tag, "active");
  await raw.query("insert into public.projects values ($1,2,1,1)", [absent]);
  await assert.rejects(directory.claim({ ...claim(a), projectId: absent }), refused("not_available"));
  await raw.query("delete from public.projects where id=$1", [absent]);
  await raw.query("delete from public.project_grants where grant_kind=1 and target_project_id=$1", [instance]);
});

async function conversation(t: TestContext) {
  const project = await openProject(t);
  const writer = await startRun(project, "writer", { writing: "a".repeat(40) });
  const { itemId, runId } = writer;
  const { context: owner } = await openOwner(project);
  const read = () => session.readConversation(owner, itemId);
  const post = (revision: number, text = "Keep the old command") =>
    session.postRemark(owner, {
      commandId: crypto.randomUUID(),
      operationName: "SubmitSteer",
      originalSchemaId: "urn:factory:work:SubmitSteer:1",
      target: itemId,
      servingBuild: "test",
      causation: { variant: "root", correlationId: "remark" },
      preconditions: { expectedRevision: String(revision) },
      payload: { variant: "direct", target: { variant: "run", runId }, text, reviewedThrough: revision },
    });
  return { project, writer, owner, read, post };
}

// Both sources must take their place under the same lock, even if the other has already prepared its write.
for (const ownerFirst of [true, false])
  test(`conversation order with the ${ownerFirst ? "owner" : "writer"} posting first`, async (t) => {
    const { project, writer, read, post } = await conversation(t);
    const { context: ctx } = project;
    const { itemId, runId, logicalTurn, fence } = writer;
    const recipient = await startRun(project, "reader");
    const { command, batch } = turnInput(logicalTurn, fence);
    const input = commandForBatch(command);
    await session.bindBatch(ctx, input, batch, channelRules, digest("objective"));
    const staged = await session.stageMessage(ctx, input, proposedMessage("notice"), channelRules);
    command.stagedRequestIds = [staged.requestIdentity];
    const publication = publicationTo(runId, recipient, [staged], itemId);
    const commit = () => session.commitTurn(ctx, command, { ...completion(command), publication }, channelRules);
    const lock = await login("factory_migrator");
    t.after(() => lock.end());
    const receipt = ownerFirst
      ? (await raceWrites(lock, "owner_remarks", () => post(0), commit))[0]
      : (await raceWrites(lock, "messages", commit, () => post(0)))[1];
    if (ownerFirst) assert.equal(receipt.disposition, "applied");
    else assert.equal(receipt.decline?.code, "stale_revision");
    const last = ownerFirst ? 2 : 1;
    assert.equal((await read())?.reviewedThrough, last);
    assert.equal((await post(last)).disposition, "applied");
    assert.deepEqual(
      (
        await project.asOwner(`select sequence from public.messages union all
        select sequence from public.owner_remarks order by sequence`)
      ).map((r) => Number(r.sequence)),
      ownerFirst ? [1, 2, 3] : [1, 2],
    );
  });

// Seed the question at its storage boundary. The tool and the checkpoint still refuse questions.
async function question(t: TestContext) {
  const fixture = await conversation(t);
  const { project, writer, read } = fixture;
  const { projectId, asOwner } = project;
  const { logicalTurn, runId, assignmentId, itemId } = writer;
  const empty = { itemId, pipelineId: itemId, runId, revision: "0", reviewedThrough: 0, entries: [] };
  const options = ["No", "Yes"];
  const text = "Warn?";
  const requestIdentity = { logicalTurn, publicationSlot: 1 };
  const proposal = { question: text, options, to: { variant: "human" } };
  const inputDigest = digest(proposal);
  const request = {
    requestIdentity,
    state: "staged",
    inputDigest,
    proposalRef: "ask",
    originatingFence: writer.fence,
    adoptedFences: [],
  };
  await asOwner(`insert into public.staged_messages values ($1,$2,1,1,'pipeline_ask',decode($3,'hex'),$4)`, [
    projectId,
    assignmentId,
    inputDigest.slice(7),
    JSON.stringify(request),
  ]);
  await asOwner(
    `insert into public.asks(project_id,ask_id,run_id,assignment_id,logical_turn_seq,publication_slot,proposal,open)
      values ($1,'ask',$2,$3,1,1,$4,false)`,
    [projectId, runId, assignmentId, JSON.stringify(proposal)],
  );
  assert.deepEqual(await read(), empty);
  const message: C.Message = {
    projectId,
    messageId: "ask",
    pipelineId: itemId,
    sequence: 1,
    correlationId: "ask",
    identity: { variant: "turn", requestIdentity },
    from: { kind: "run", instanceId: "local", actorId: runId },
    address: "human",
    resolvedAssignmentIds: [],
    kind: "question",
    artifactRefs: [],
    createdAt: now,
    body: {
      schemaId: "urn:factory:messaging:TypedMessageBody:1",
      value: { variant: "inline", data: { variant: "question", text, options } },
      labels: clear,
      provenanceRef: "ask",
      disclosureScopeRef: "local",
    },
  };
  await asOwner("insert into public.messages values ($1,'ask',$2,1,1,$3,1,$4)", [
    projectId,
    assignmentId,
    itemId,
    JSON.stringify(message),
  ]);
  await asOwner("update public.staged_messages set request=$1", [
    JSON.stringify({ ...request, state: "posted", dispositionRef: "checkpoint" }),
  ]);
  await asOwner("update public.turns set reserved=false,checkpoint_id='checkpoint'");
  await asOwner(
    `update public.asks set open=true,message_id=ask_id,respondent_id='owner',
    revision='v1',opened_at=$1,wait_until=$2`,
    [now, later],
  );
  return { ...fixture, empty, text, options };
}

// The two projects use the same writer and item IDs. Only the addressed owner can see the posted question.
test("conversation hides staging and reserves room for an answer while the question is open", async (t) => {
  const { project, writer, read, post, owner, empty, text, options } = await question(t);
  const { context, asOwner } = project;
  const { runId, itemId } = writer;
  const app = await login("factory_app");
  t.after(() => app.end());
  await assert.rejects(app.query("select proposal from public.asks"), { code: "42501" });
  assert.throws(() => session.readConversation(context, itemId), /Owner login required/);
  const other = await conversation(t);
  assert.deepEqual(await other.read(), empty);
  assert.deepEqual(await other.project.asOwner("select ask_id from public.asks"), []);
  assert.deepEqual((await read())?.entries, [
    {
      kind: "question",
      id: "ask",
      runId,
      sequence: 1,
      text,
      options,
      revision: "v1",
      respondentId: "owner",
      state: "open",
      openedAt: now,
      waitUntil: later,
      answerId: null,
    },
  ]);
  // Ten bytes for question and options plus three for the longer reply.
  assert.deepEqual((await post(1, "é".repeat(32762))).decline?.recovery, {
    variant: "ref",
    recoveryRef: "conversation_full",
  });
  assert.equal((await post(1, "é".repeat(32761))).disposition, "applied");
  await assert.rejects(asOwner("update public.asks set open=false,cancel_reason='item_cancelled'"), { code: "23514" });
  await asOwner("update public.asks set open=false,cancel_reason='item_cancelled',proof_ref='cancel'");
  assert.equal((await read())?.entries[0]?.state, "cancelled");
  assert.equal((await session.writerTalk(owner, itemId))?.entries.length, 1);
});

for (const sequence of [0, 2, 3])
  test(`conversation rejects question sequence ${sequence} with a remark at 2`, async (t) => {
    const { project, read, post } = await question(t);
    assert.equal((await post(1)).disposition, "applied");
    await project.asOwner("update public.messages set body=jsonb_set(body,'{sequence}',$1::jsonb)", [sequence]);
    await assert.rejects(read(), /Invalid conversation sequence/);
  });

// A selection is its own citation. The label stays with the question and is never attributed to the owner.
test("conversation links the selected option and supplies the gate only the owner's evidence", async (t) => {
  const { project, writer, read, post, owner } = await question(t);
  const { context, asOwner } = project;
  const { itemId, runId } = writer;
  // The gate must stop for an open choice, then treat the answer as evidence for review.
  const open = () => session.readTogether(context, (r) => r.openQuestions(itemId));
  assert.deepEqual(await open(), ["ask"]);
  // Seed the same citation and turn binding a selection will use.
  const id = (await post(1, "o2")).resultingRef?.id;
  assert.ok(id);
  await asOwner("update public.asks set open=false,answer_id=$1,option_id='o2'", [id]);
  assert.deepEqual(await open(), []);
  const digest = digestBytes(Buffer.from("o2"));
  const answer = { kind: "answer", id, runId, sequence: 2, state: "pending", askId: "ask", optionId: "o2", digest };
  const thread = await read();
  assert.equal(thread?.entries[0]?.state, "answered");
  assert.deepEqual(thread?.entries[1], { ...answer, text: "o2" });
  assert.deepEqual(await session.readTogether(context, (r) => r.ownerInput(itemId)), [answer]);
  assert.deepEqual((await session.writerTalk(owner, itemId))?.entries, []);
  await asOwner("update public.asks set respondent_id='another'");
  await assert.rejects(read(), /Wrong respondent/);
  await asOwner("update public.turns set checkpoint_id='different'");
  await assert.rejects(read(), code("rejected"));
});

// A decision must name this project's exact attempt and snapshot. A report can predate metering.
test("turn decisions and usage detail are scoped to their complete keys", async (t) => {
  const project = await openProject(t);
  const { projectId, asOwner } = project;
  const { itemId, runId, fence, logicalTurn } = await startRun(project, "meter");
  const { generation, attemptId } = fence;
  const turn = logicalTurn.logicalTurnSeq;
  const [snapshot] = await asOwner("select snapshot_id from public.settings_snapshots");
  assert.ok(snapshot);
  const decide = (attempt: string, settings: unknown, decision: string) =>
    asOwner(
      `insert into public.turn_meter(project_id,run_id,generation,attempt_id,logical_turn_seq,snapshot_id,decided_at,decision)
       values ($1,$2,$3,$4,$5,$6,clock_timestamp(),$7)`,
      [projectId, runId, generation, attempt, turn, settings, decision],
    );
  await assert.rejects(decide("other", snapshot.snapshot_id, "allow"), { code: "23503" });
  await assert.rejects(decide(attemptId, "other", "allow"), { code: "23503" });
  await assert.rejects(decide(attemptId, snapshot.snapshot_id, "other"), { code: "23514" });
  await decide(attemptId, snapshot.snapshot_id, "allow");
  await assert.rejects(decide(attemptId, snapshot.snapshot_id, "spend_limit"), { code: "23505" });
  const attempts = () => session.readTogether(project.context, (read) => read.itemSpendAttempts(itemId));
  assert.equal((await attempts()).length, 1);
  await asOwner("update public.turn_meter set not_launched=true");
  const empty = await startRun(project, "empty", { item: "meter" });
  await session.abandonTurn(
    project.context,
    { logicalTurn: empty.logicalTurn, fence: empty.fence, event: "nothing_presented" },
    runRules,
  );
  assert.deepEqual(await attempts(), []);
  await assert.rejects(asOwner("update public.turn_meter set decision='spend_unknown'"), { code: "23514" });
  await assert.rejects(
    asOwner("insert into public.turn_usage_detail values ($1,$2,$3,$4,0,clock_timestamp())", [
      projectId,
      runId,
      generation,
      turn,
    ]),
    { code: "23503" },
  );
  const other = await openProject(t);
  assert.deepEqual(await other.asOwner("select * from public.turn_meter"), []);
});

// A failure writing detail must leave the entire report open for retry, including its original totals.
test("a failed usage detail insert rolls back the counts and concurrent retries keep one report", async (t) => {
  const project = await openProject(t);
  const { context, asOwner } = project;
  const { runId, itemId, fence, logicalTurn } = await startRun(project, "report");
  const send = (writes: number) =>
    session.recordTurnUsage(context, {
      runId,
      generation: fence.generation,
      turn: logicalTurn.logicalTurnSeq,
      newInputTokens: 10,
      cachedInputTokens: 20,
      outputTokens: writes + 1,
      cacheWriteTokens: writes,
    });
  await asOwner("alter table public.turn_usage_detail add constraint refuse_detail check (false) not valid");
  try {
    await assert.rejects(send(3), { code: "rejected" });
  } finally {
    await asOwner("alter table public.turn_usage_detail drop constraint refuse_detail");
  }
  assert.deepEqual(await asOwner("select * from public.turn_usage"), []);
  await Promise.all([send(0), send(7)]);
  const attempts = await session.readTogether(context, (read) => read.itemAttemptUsage(itemId));
  assert.equal(attempts.length, 1);
  const counts = attempts[0]?.counts;
  assert.ok(counts && (counts.cacheWriteTokens === 0 || counts.cacheWriteTokens === 7));
  assert.equal(counts.outputTokens, counts.cacheWriteTokens + 1);
  const other = await openProject(t);
  assert.deepEqual(await other.asOwner("select * from public.turn_usage_detail"), []);
});

// A repeated intake must not multiply usage, and an item can be waiting for its first transition.
test("project spend reads numbered starts and isolated usage without ticket or launch text", async (t) => {
  const project = await openProject(t);
  const { projectId, context, asOwner } = project;
  const { itemId, runId, logicalTurn, fence } = await startRun(project, "first", { model: "pinned" });
  await startRun(await openProject(t), "first", { model: "other" });
  const unlinked = await startRun(project, "unlinked");
  const ticket = { identifier: "key", title: "private title", objective: { text: "private objective" } };
  for (const [id, number, item] of [
    ["one", 1, itemId],
    ["duplicate", null, itemId],
    ["two", 2, "item-next"],
  ])
    await asOwner(
      `insert into public.intakes values ($1,$2,'tracker','source',$3,$4,'task','{}',$5,null,null,clock_timestamp())`,
      [projectId, id, number, item, JSON.stringify(ticket)],
    );
  await asOwner("insert into public.turn_usage values ($1,$2,$3,$4,20,10,5)", [
    projectId,
    runId,
    fence.generation,
    logicalTurn.logicalTurnSeq,
  ]);
  const rows = await session.readTogether(context, (read) => read.projectSpendRows());
  const identity = { connectorId: "tracker", sourceObjectId: "source", ticketIdentifier: "key" };
  assert.equal(rows.projectId, projectId);
  assert.deepEqual(
    rows.starts.map((s) => [s.itemId, s.ticket]),
    [
      [itemId, { ...identity, tryNumber: 1 }],
      ["item-next", { ...identity, tryNumber: 2 }],
      [unlinked.itemId, null],
    ],
  );
  assert.equal(rows.attempts.length, 2);
  assert.deepEqual(rows.attempts[0], {
    itemId,
    runId,
    generation: fence.generation,
    turn: logicalTurn.logicalTurnSeq,
    provider: "local",
    model: "pinned",
    counts: { newInputTokens: 20, cachedInputTokens: 10, outputTokens: 5 },
    receivedAt: null,
    decidedAt: null,
    pending: false,
  });
  assert.doesNotMatch(JSON.stringify(rows), /private|rules|objective|effort|provenance/);
});

test("project spend rejects a snapshot with only one spend setting", async (t) => {
  for (const key of ["spend.hard_cap", "spend.warn_thresholds"]) {
    const project = await openProject(t);
    await startRun(project, "partial");
    await project.asOwner("update public.settings_snapshots set snapshot=jsonb_set(snapshot,$1,'null')", [
      ["values", key],
    ]);
    await assert.rejects(
      session.readTogether(project.context, (read) => read.projectSpendRows()),
      { code: "rejected" },
    );
  }
});

// A broken run can leave both its fence and turn open.
test("project spend stops waiting when the item ends or leaves the run's traversal", async (t) => {
  const project = await openProject(t);
  await startRun(project, "broken");
  await startRun(project, "later", { item: "broken" });
  const pending = () =>
    session.readTogether(project.context, async (read) =>
      (await read.projectSpendRows()).attempts.map(({ runId, pending }) => [runId, pending]),
    );
  assert.deepEqual(await pending(), [
    ["run-broken", false],
    ["run-later", true],
  ]);
  await project.asOwner("update public.items_projection set status='failed'");
  assert.deepEqual(await pending(), [
    ["run-broken", false],
    ["run-later", false],
  ]);
});

// A late report replaces a gap in the next snapshot. Refusals still pin the last spend settings.
test("project spend distinguishes live, replaced and unlaunched attempts and pins the last decision", async (t) => {
  const project = await openProject(t);
  const { context, asOwner } = project;
  const run = await startRun(project, "allowed");
  await startRun(project, "stopped", { item: "allowed", traversal: "allowed" });
  await startRun(project, "refused", { item: "allowed", traversal: "allowed" });
  await startRun(project, "before");
  await asOwner(`update public.settings_snapshots set snapshot=jsonb_set(snapshot,'{values,spend.warn_thresholds}',
    case machine_id when 'machine-refused' then '[0.8]'::jsonb else '[0.5]'::jsonb end)`);
  await asOwner(`update public.settings_snapshots set snapshot=jsonb_set(snapshot,'{resolvedAt}','"2026-03-03T00:00:00Z"')
    where machine_id='machine-before'`);
  await asOwner(`insert into public.turn_meter
    select t.project_id,t.run_id,t.generation,t.attempt_id,t.logical_turn_seq,a.snapshot_id,
      case t.run_id when 'run-refused' then '2026-02-02' else '2026-02-01 00:30+01' end::timestamptz,
      case t.run_id when 'run-refused' then 'spend_limit' else 'allow' end, t.run_id='run-stopped'
    from public.turns t join public.session_assemblies a using(project_id,run_id) where t.run_id<>'run-before'`);
  const readRows = () => session.readTogether(context, (read) => read.projectSpendRows());
  const rows = await readRows();
  assert.deepEqual(
    rows.starts.map((s) => s.settings?.warnThresholds),
    [[0.8], [0.5]],
  );
  assert.deepEqual(
    rows.attempts.map((a) => [a.runId, a.pending, a.decidedAt]),
    [
      [run.runId, true, "2026-01-31T23:30:00.000Z"],
      ["run-before", true, null],
    ],
  );
  await run.replace();
  const counts = { newInputTokens: 7, cachedInputTokens: 8, outputTokens: 9, cacheWriteTokens: 4 };
  await session.readTogether(context, async (read) => {
    const before = await read.projectSpendRows();
    assert.equal(before.attempts[0]?.pending, false);
    assert.equal(before.attempts[0]?.counts, null);
    await project.asOwner("insert into public.turn_usage values ($1,$2,$3,$4,7,8,9)", [
      project.projectId,
      run.runId,
      run.fence.generation,
      run.logicalTurn.logicalTurnSeq,
    ]);
    await asOwner(`insert into public.turn_usage_detail
      select project_id,run_id,generation,logical_turn_seq,4,'2026-02-02T00:00:00Z' from public.turn_usage`);
    assert.deepEqual(await read.projectSpendRows(), before);
  });
  const [late] = (await readRows()).attempts;
  assert.deepEqual(late?.counts, counts);
  assert.equal(late?.receivedAt, "2026-02-02T00:00:00.000Z");
  assert.equal(late?.decidedAt, "2026-01-31T23:30:00.000Z");
});

test("a project change spends its proof, moves setup and settles one receipt together", async (t) => {
  const { db, owner } = await repositories(t);
  const directory = openDirectory({
    ...connection,
    password: config.password("factory_migrator"),
    max: 2,
    ready: { open: true },
  });
  t.after(() => directory.close());
  const client = proofChannels(crypto.randomUUID());
  const projectId = crypto.randomUUID();
  assert.ok(validateProjectId(projectId));
  await owner.query("insert into public.projects values ($1,1,2,7)", [projectId]);
  await enrol(owner, client.actor, [
    [instance, "owner"],
    [projectId, "owner"],
  ]);
  await owner.query(`set app.project_id='${projectId}'`);
  const opened = await db.resolveScope(client, projectId);
  assert.ok(opened.ok);
  const ctx = opened.value;
  const source = { layer: "project", subjectId: projectId } as const;
  const user = { layer: "user", subjectId: client.actor.actorId, values: {}, hash: digest({}), revision: 3 } as const;
  await recordSettingsLayer(ctx, identity("initial"), {
    ...source,
    expectedRevision: 0,
    effectiveFrom: now,
    values: { "policy.protected_paths": ["old"] },
  });
  const host = { layer: "machine", subjectId: projectId } as const;
  const snapshot = (machine?: SettingsLayerRevision) =>
    recordSnapshot(
      ctx,
      {
        ...identity("snapshot", machine?.revision ?? 0),
        user,
        machineId: host.subjectId,
        ...(machine && { machine }),
        resolvedAt: now,
        labels: clear,
        provenanceRef: "project-setup",
      },
      { scope: { projectId }, applyPoint: "next_session" },
      resolveTestSettings,
    );
  const initial = await snapshot();
  const setup = {
    provider: "claude",
    profileId: "main",
    workType: "ticket",
    allowedTeamIds: ["team"],
    configuration: { configId: "config", repos: [], connectors: [], profileImports: [] },
  };
  await owner.query("insert into public.project_setups values ($1,$2,sha256('file'),null,$3,$4,now())", [
    projectId,
    JSON.stringify(setup),
    JSON.stringify(initial),
    JSON.stringify(user),
  ]);

  const request = {
    commandId: "protect",
    operationName: "add_protected_path",
    target: projectId,
    payload: { path: "new" },
    preconditions: {},
    originalSchemaId: "urn:factory:settings:SettingsWriteCommand:1",
    causation: observation.causation,
    servingBuild: "test",
  } as const;
  const proof = {
    tag: "verified",
    challenge: { challengeId: "first", aggregateDigest: digest([7, 1]), expiresAt: Date.now() + 300_000 },
  } as const;
  const check = ({ principal, projectVersion, layer, stored, request, now }: Parameters<CheckProjectChange>[0]) => {
    assert.deepEqual(principal, client);
    assert.equal(stored.ownerLayer.subjectId, client.actor.actorId);
    assert.ok(now > 0);
    assert.equal(request.operationName, "add_protected_path");
    const paths = [...(layer.values["policy.protected_paths"] ?? []), request.payload.path].sort();
    return {
      subjectDigest: digest([projectVersion, layer.revision]),
      subject: { patch: { "policy.protected_paths": paths } },
      resolve: resolveTestSettings,
    };
  };
  const commit = () => directory.commitChange(ctx, request, proof, check);
  const counts = async () =>
    (
      await owner.query(`select
    (select count(*)::int from public.settings_layers) as layers,
    (select count(*)::int from public.policy_revisions) as policies,
    (select count(*)::int from public.settings_snapshots) as snapshots,
    (select count(*)::int from public.project_changes) as changes,
    (select count(*)::int from public.command_receipts) as receipts,
    (select count(*)::int from public.command_channels) as channels`)
    ).rows[0];
  const before = await counts();

  // A start already holds the row. Its ticket becomes visible only after the operator has begun waiting.
  await owner.query("begin");
  await owner.query("select from public.projects where id=$1 for share", [projectId]);
  const pending = assert.rejects(commit(), { code: "ticket_open" });
  await blockedWriter(owner, "projects");
  await owner.query(
    `insert into public.intakes values
    ($1,'fresh','source','one',1,'ticket','task','{"disposition":"observed"}','{}',null,null,now())`,
    [projectId],
  );
  await owner.query("commit");
  await pending;
  await owner.query('update public.intakes set record=\'{"disposition":"dismissed"}\'');
  await owner.query("update public.projects set version=8 where id=$1", [projectId]);
  await assert.rejects(commit(), { code: "stale_revision" });
  await owner.query("update public.projects set version=7 where id=$1", [projectId]);
  const expired = { ...proof, challenge: { ...proof.challenge, expiresAt: 1 } };
  await assert.rejects(directory.commitChange(ctx, request, expired, check), { code: "step_up_required" });
  const { channel: _, ...unverified } = client;
  const bare = await db.resolveScope({ ...unverified, verifiedOwnerChannel: false }, projectId);
  assert.ok(bare.ok);
  await assert.rejects(directory.commitChange(bare.value, request, proof, check), { code: "not_owner" });

  // The pinned owner copy must still be the one that contributed to this snapshot.
  const replaceOwner = (revision: number) =>
    owner.query("update public.project_setups set owner_layer=$1", [JSON.stringify({ ...user, revision })]);
  await replaceOwner(4);
  await assert.rejects(commit(), { code: "stale_revision" });
  await replaceOwner(3);

  // Even a check returning the expected digest cannot authorize a different target or a replacement list.
  const invalid = { code: "invalid_request" };
  await assert.rejects(directory.commitChange(ctx, { ...request, target: crypto.randomUUID() }, proof, check), invalid);
  const missing = structuredClone(request);
  Reflect.deleteProperty(missing.payload, "path");
  await assert.rejects(
    directory.commitChange(ctx, missing, proof, () => undefined),
    invalid,
  );
  const incomplete = ["old", "new"];
  incomplete.length = 3; // A hole cannot be stored as a path.
  for (const paths of [["new"], ["old"], incomplete]) {
    const replace: CheckProjectChange = () => ({
      subjectDigest: proof.challenge.aggregateDigest,
      subject: { patch: { "policy.protected_paths": paths } },
      resolve: resolveTestSettings,
    });
    await assert.rejects(directory.commitChange(ctx, request, proof, replace), invalid);
  }

  // Fail at COMMIT, after even the receipt has been settled.
  await owner.query(`create function public.reject_change() returns trigger language plpgsql
    as $$begin raise exception 'abort'; end;$$;
    create constraint trigger fail_change after insert on public.project_changes deferrable initially deferred
    for each row execute function public.reject_change()`);
  try {
    await assert.rejects(commit(), code("rejected"));
  } finally {
    await owner.query("drop function public.reject_change() cascade");
  }
  assert.deepEqual(await counts(), before);
  assert.deepEqual((await readProjectSetup(ctx))?.snapshot, initial);

  const fresh = { ...proof, challenge: { ...proof.challenge, challengeId: "fresh" } };
  const send = () => directory.commitChange(ctx, request, fresh, check);
  const [first, repeat] = await raceWrites(owner, "project_changes", send, async () => {
    await assert.rejects(
      directory.exclusively(async () => {}),
      { code: "busy" },
    );
    return send();
  });
  assert.equal(first.disposition, "applied");
  assert.deepEqual(repeat, first);
  assert.deepEqual(await readReceipt(ctx, request), first);
  assert.deepEqual(await counts(), { layers: 2, policies: 2, snapshots: 2, changes: 1, receipts: 1, channels: 1 });
  const saved = (await readProjectSetup(ctx))?.snapshot;
  assert.ok(saved);
  assert.deepEqual(first.resultingRef, saved.snapshotRef);
  assert.deepEqual((await readSettingsLayer(ctx, source))?.values["policy.protected_paths"], ["new", "old"]);
  assert.ok(saved.values["policy.protected_paths"].includes("new"));
  assert.deepEqual(
    (
      await owner.query(`select actor_id,challenge_id,encode(subject_digest,'hex') as digest,
    old_revision,new_revision,old_snapshot_id,new_snapshot_id from public.project_changes`)
    ).rows,
    [
      {
        actor_id: client.actor.actorId,
        challenge_id: "fresh",
        digest: fresh.challenge.aggregateDigest.slice(7),
        old_revision: "1",
        new_revision: "2",
        old_snapshot_id: initial.snapshotRef.id,
        new_snapshot_id: saved.snapshotRef.id,
      },
    ],
  );

  const changed = { ...request, payload: { path: "another" } };
  await assert.rejects(directory.commitChange(ctx, changed, fresh, check), conflict);
  const reused = { ...fresh, challenge: { ...fresh.challenge, aggregateDigest: digest([7, 2]) } };
  await assert.rejects(directory.commitChange(ctx, { ...changed, commandId: "other" }, reused, check), {
    code: "challenge_closed",
  });
  assert.deepEqual((await readProjectSetup(ctx))?.snapshot, saved);
  assert.equal(await readReceipt(ctx, { commandId: "other" }), undefined);

  // A machine edit between preview and commit invalidates both an absent and a pinned revision.
  const shared = await db.resolveScope(client, "_instance");
  assert.ok(shared.ok);
  const edit = (expectedRevision: number) =>
    recordSettingsLayer(shared.value, identity(projectId, expectedRevision), {
      ...host,
      expectedRevision,
      values: { "machine.parallelism.max_sessions": expectedRevision + 1 },
      effectiveFrom: now,
    });
  const attempt = { ...changed, commandId: "after-edit" };
  const next = { ...reused, challenge: { ...reused.challenge, challengeId: "next" } };
  await edit(0);
  await assert.rejects(directory.commitChange(ctx, attempt, next, check), { code: "stale_revision" });
  const machine = await readSettingsLayer(shared.value, host);
  assert.ok(machine);
  const pinned = await snapshot(machine);
  await owner.query("update public.project_setups set snapshot=$1", [JSON.stringify(pinned)]);
  await edit(1);
  const unchanged = await counts();
  const withMachine: CheckProjectChange = (input) => ({ ...check(input), machine });
  await assert.rejects(directory.commitChange(ctx, attempt, next, withMachine), { code: "stale_revision" });
  assert.deepEqual(await counts(), unchanged);

  await owner.query("update public.projects set lifecycle=4 where id=$1", [projectId]);
  assert.deepEqual(await directory.commitChange(ctx, request, expired, check), first);
  await assert.rejects(directory.commitChange(ctx, { ...request, commandId: "new" }, proof, check), {
    code: "not_available",
  });
  for (const id of [projectId, instance]) {
    const grant =
      "update public.project_grants set state=$1 where target_project_id=$2 and principal_id=decode($3,'hex')";
    await owner.query(grant, [2, id, key(client.actor)]);
    await assert.rejects(send(), { code: "identity_closed" });
    await owner.query(grant, [1, id, key(client.actor)]);
  }
  await owner.query("delete from public.project_grants where target_project_id=$1 and principal_id=decode($2,'hex')", [
    instance,
    key(client.actor),
  ]);
});
