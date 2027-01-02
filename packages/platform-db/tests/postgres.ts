import { afterAll, afterEach, it as bunTest, describe, expect, jest, mock, spyOn } from "bun:test";
import { AsyncResource } from "node:async_hooks";
import { fork, spawnSync } from "node:child_process";
import { once } from "node:events";
import { createServer, connect as dial } from "node:net";
import { setTimeout } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import type {
  AssemblyRequest,
  Fence,
  LogicalTurn,
  ReviewAnswer,
  SessionAssembly,
  TurnCommit,
} from "@acharapakha/factory-contracts";
import * as C from "@acharapakha/factory-contracts";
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
import { approvalScopeDigest, digest, digestBytes, stepScopeDigest } from "@acharapakha/factory-contracts/digest";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import {
  addWaitForEdge,
  aFence,
  aLogicalTurn,
  aProjectPair,
  approvalPolicy,
  aTurnCommit,
  testChannelRules as channelRules,
  effectMachines,
  localProof,
  postgresStepUpConformance,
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
  effectTransaction,
  keepShipRecord,
  type LedgerEntry,
  listCitations,
  listPositions,
  listStageTurns,
  openRepositories,
  type ProjectContext,
  ProvisionError,
  type Reads,
  readApproval,
  readCapacityPools,
  readEffect,
  readIntake,
  readItem,
  readItemIntake,
  readItemManifest,
  readiness,
  readLedger,
  readProjectSetup,
  readQuotaAccount,
  readReceipt,
  readReleaseReceipt,
  readRuntimeProfile,
  readSettingsLayer,
  readStageOutputs,
  readStageRuntime,
  readTogether,
  readWork,
  recordActivity,
  recordAdmission,
  recordApproval,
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
  StorageError,
  StorageRefusal,
  stepUpStore,
  submitIntake,
  takeStageTurn,
} from "../src/index.ts";
import { type Expansion, migrationPlan } from "../src/migrate.ts";
import { type CheckProjectChange, openDirectory, openSetupRepositories } from "../src/provision.ts";
import { authorities, declareForLiveProofOnly, recordAudit } from "../src/statements.ts";
import { type TurnWrite, write } from "./kill-child.ts";
import { closeLiveProjects, deferLiveCleanup, openOwner, openProject, startRun } from "./live-run.ts";
import { rebuildFromLedger } from "./rebuild-items.ts";

describe("platform-db", () => {
  afterEach(async () => {
    try {
      await closeLiveProjects();
    } finally {
      mock.restore();
      jest.useRealTimers();
    }
  });

  const [first, second] = aProjectPair();
  const p1 = first.turn.projectId;
  const p2 = second.turn.projectId;
  const connection = { host: "127.0.0.1", port: Number(process.env.POSTGRES_PORT), database: "factory" };
  const password = (role: string) => {
    const value = process.env[`${role.toUpperCase()}_PASSWORD`];
    if (!value) expect.unreachable();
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

  const isolationPart = process.env.ISOLATION_PART;
  const loadOnly = isolationPart === "load";
  function it(name: string, run: () => void | Promise<void>, timeout?: number) {
    if (!loadOnly) bunTest(name, run, timeout);
  }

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
  it("fresh install and reboot through the app and service logins", async () => {
    const gate = readiness("factory_app");
    deferLiveCleanup(() => gate.close());
    expect(await gate.selfCheck(appConfig)).toBe(false);
    const run = (...args: string[]) =>
      spawnSync(process.execPath, ["apps/migrate/src/main.ts", ...args], { encoding: "utf8" });
    const check = () => {
      const { status, stdout, stderr } = run("check");
      return { status, stdout, stderr };
    };
    const stopped = { status: 1, stdout: "", stderr: "Database check stopped.\n" };
    const client = await login("factory_migrator");
    deferLiveCleanup(() => client.end());
    expect(check()).toStrictEqual(stopped);
    const verification = run("verify");
    if (verification.status !== 1) expect.unreachable();
    if (verification.stderr !== "Database verification stopped.\n") expect.unreachable();
    expect((await client.query("select to_regclass('public.schema_migrations') as history")).rows).toStrictEqual([
      { history: null },
    ]);
    // An existing pool must survive the upgrade without acquiring a made-up quota reading.
    expect(await installBefore("quota_accounts", config)).toBe("ready");
    if ((await client.query("select to_regclass('public.quota_accounts') as quota")).rows[0]?.quota !== null)
      expect.unreachable();
    const project = await freshProjects("quota-upgrade");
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
    if ((await client.query("select to_regclass('public.stage_turns') as turns")).rows[0]?.turns !== null)
      expect.unreachable();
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
    // An old turn needs no backfill and must keep its history across the expansion.
    expect(await installBefore("delivery_waits", config)).toBe("ready");
    await owner.query(
      "insert into public.stage_turns values ($1,'same','prior','delivery',1,false,false,now(),'claim',now(),now())",
      [ctx.projectId],
    );
    if (run().status !== 0) expect.unreachable();
    expect((await owner.query("select traversal_id,claim_id from public.stage_turns")).rows).toStrictEqual([
      { traversal_id: "prior", claim_id: "claim" },
    ]);
    expect((await owner.query("select * from public.delivery_waits")).rows).toStrictEqual([]);
    expect(await readCapacityPools(ctx, "profile")).toStrictEqual([pool]);
    expect(await readQuotaAccount(ctx, subscription)).toBe(undefined);
    // The current reader needs item_takeovers, so compare against the seeded values after upgrading.
    expect(await readItem(ctx, "same")).toStrictEqual({
      status: "closed",
      depth: 0,
      workType: "task",
      cohort: { variant: "stable" },
      manifestId: null,
      route: [{ stageId: "write", traversalId: "old" }],
      revision: 4,
      factRef: "end",
      edges: [],
      links: [],
      endReason: null,
      ciWaitUntil: null,
    });
    expect(await readStageOutputs(ctx, "same")).toStrictEqual([
      { outputId: "code", outputRef: "proof", traversalId: "old", headRevision: null },
    ]);
    expect(await listStageTurns(ctx, "agent")).toStrictEqual([]);
    expect(await listStageTurns(ctx, "delivery")).toStrictEqual([]);
    await expect(item.take("old", "late")).rejects.toMatchObject({ code: "stale_revision" });
    // Model rework that discarded the old route. Only the output still reserves this traversal ID.
    await owner.query("update public.items_projection set status='running',route='[]' where item_id='same'");
    await expect(item.enter(5, "old", "agent")).rejects.toThrow(/Invalid traversal/);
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
    expect(await gate.selfCheck(appConfig)).toBe(true);
    const history = async () => (await client.query("select xmin::text,* from public.schema_migrations")).rows;
    const before = await history();
    expect(before.length).toBe(migrationPlan().checksums.length);
    expect(check()).toStrictEqual({ status: 0, stdout: "ready\n", stderr: "" });
    // The candidate adds the fixture. Even a compatible expansion must leave the running build usable.
    const { wire, at } = await relay();
    expect(await plan.check({ ...config, port: at.port })).toBe("expand");
    expect(wire.sent).toMatch(/begin isolation level repeatable read read only.*from public.schema_migrations/s);
    expect(await gate.selfCheck(appConfig)).toBe(true);
    if (run("verify").status !== 0) expect.unreachable();
    expect(await plan.verify(config)).toBe("stopped");
    expect(await plan.inventory(config)).toBe("expand");
    expect(await plan.directory(config)).toStrictEqual({ state: "expand", projects: [] });
    expect(await history()).toStrictEqual(before);
    if (run().status !== 0) expect.unreachable();
    expect(await history()).toStrictEqual(before);
    // The owner goes back to an earlier version after an update, and has to read what to do.
    await client.query(
      "insert into public.schema_migrations(sequence,checksum,phase,reader_min,reader_max,status) values($1,sha256('newer'::bytea),1,1,1,1)",
      [before.length + 1],
    );
    const newer = await history();
    expect(check()).toStrictEqual({
      ...stopped,
      stderr: "Database check stopped. The database schema is newer than this build.\n",
    });
    const older = run();
    expect([older.status, older.stdout, older.stderr]).toStrictEqual([
      1,
      "",
      "Migration stopped. This version of the factory is older than its database and can't use it. Nothing in the database was changed. Start the newer version again, or restore the copy of the database from before the update.\n",
    ]);
    expect(await history()).toStrictEqual(newer);
    if (run("verify").status !== 1) expect.unreachable();
    const incompatible = run("inventory");
    expect([incompatible.status, incompatible.stdout, incompatible.stderr]).toStrictEqual([
      1,
      "",
      "Database inventory stopped. The database schema is newer than this build.\n",
    ]);
    await client.query("delete from public.schema_migrations where sequence=$1", [newer.length]);
    await client.query("delete from public.schema_migrations where sequence=$1", [before.length]);
    // A shorter history alone looks compatible, but its catalog still has the last step.
    expect(check()).toStrictEqual(stopped);
    const behind = run("inventory");
    expect([behind.status, behind.stdout, behind.stderr]).toStrictEqual([
      1,
      "",
      "Database inventory stopped. The database schema is older than this build.\n",
    ]);
    await client.query("insert into public.schema_migrations values ($1,$2,1,1,1,1)", [
      before.length,
      before.find((row) => row.sequence === before.length)?.checksum,
    ]);
    await client.query("update public.schema_migrations set checksum=sha256('wrong'::bytea)");
    expect(check()).toStrictEqual(stopped);
    expect(await plan.check(config)).toBe("stopped");
    if (run("verify").status !== 1) expect.unreachable();
    if (run().status !== 1) expect.unreachable();
    expect(await gate.selfCheck(appConfig)).toBe(false);
    for (const row of before)
      await client.query("update public.schema_migrations set checksum=$1 where sequence=$2", [
        row.checksum,
        row.sequence,
      ]);
    await inventoryProof();
    expect(await Promise.all([plan.run(config), plan.run(config)])).toStrictEqual(["ready", "ready"]);
    expect(await migrationPlan([]).run(config)).toBe("RECOVERY_PLAN_REQUIRED");
    expect(
      await plan.verify({
        ...config,
        password(role) {
          if (role !== "factory_migrator") expect.unreachable();
          return config.password(role);
        },
      }),
    ).toBe("ready");
  });

  async function login(user: string) {
    const client = new Client({ ...connection, user, password: password(user) });
    await client.connect();
    return client;
  }

  // The directory has no grants here. A fresh start and the effects of earlier work must still be visible.
  async function inventoryProof() {
    const installed = migrationPlan();
    const inventory = () =>
      spawnSync(process.execPath, ["apps/migrate/src/main.ts", "inventory"], { encoding: "utf8" });
    const owner = await login("factory_migrator");
    deferLiveCleanup(() => owner.end());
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
        await owner.query(
          "insert into public.step_invocations values ($1,'open','digest',$2,'push','reserved','call')",
          [b, operationId],
        );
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
    expect(listed.status, listed.stderr).toBe(0);
    expect(JSON.parse(listed.stdout)).toStrictEqual({
      state: "ready",
      projects: [{ projectId: a, lifecycle: "active", places: 3 }],
    });
    const complete = inventory();
    if (complete.status !== 0) expect.unreachable();
    expect(JSON.parse(complete.stdout)).toStrictEqual(report);

    // Even an ended item can retain a turn. Check the installed inventory used after the API stops.
    await owner.query(
      "insert into public.stage_turns values ($1,'turn','ship','delivery',1,false,true,now(),'claim',now(),null)",
      [b],
    );
    const retained = await installed.inventory(config);
    if (!(typeof retained === "object" && retained.state === "complete")) expect.unreachable();
    expect<unknown>(retained.projects[1]?.items).toStrictEqual([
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
    deferLiveCleanup(() => directory.close());
    const summary = await directory.inventory(client);
    expect(summary.openKinds.sort()).toStrictEqual([
      "approvals",
      "deliveries",
      "effects",
      "intakes",
      "items",
      "runs",
      "turns",
    ]);
    expect(summary.projects.map((p) => [...p.openKinds].sort())).toStrictEqual([["deliveries", "intakes"]]);
    await owner.query("update public.projects set lifecycle=4 where id=$1", [a]);
    expect((await directory.inventory(client)).projects[0]?.openKinds).toStrictEqual([]);
    expect<unknown>(await installed.inventory(config)).toStrictEqual({
      state: "complete",
      projects: [{ ...pending, lifecycle: "archived", intakes: [], deliveries: [] }, suspended],
    });
    await owner.query("update public.projects set lifecycle=2 where id=$1", [a]);
    await owner.query("delete from public.project_grants where principal_id=decode($1,'hex')", [key(client.actor)]);
    await owner.query("delete from public.principals where id=decode($1,'hex')", [key(client.actor)]);

    // Commit a new project and an item in the second project between the two reads.
    const { wire, at } = await relay();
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
    expect<unknown>(await inspect()).toStrictEqual(report);
    expect(wire.sent).toMatch(/begin isolation level repeatable read read only/);
    const setup = { ...pending, projectId: c, lifecycle: "provisioning", intakes: [], deliveries: [] };
    suspended.items.splice(1, 0, { itemId: "later", status: "delivered", revision: 1 });
    expect<unknown>(await installed.inventory(config)).toStrictEqual({
      state: "complete",
      projects: [pending, suspended, setup],
    });

    const partial = {
      state: "incomplete",
      projects: [pending, setup],
      unread: [{ projectId: b, reason: "read_failed" }],
    };
    for (const query of ["set local app.project_id=''", "select 1/0"]) {
      wire.intercept = { scope, run: async () => query };
      expect<unknown>(await inspect(), query).toStrictEqual(partial);
    }
    wire.intercept = { scope, run: async () => null };
    expect<unknown>(await inspect()).toStrictEqual({
      state: "incomplete",
      projects: [pending],
      unread: [b, c].map((projectId) => ({ projectId, reason: "read_failed" })),
    });

    await owner.query("update public.items_projection set revision=-1 where item_id='active'");
    const broken = inventory();
    if (broken.status !== 1) expect.unreachable();
    expect(JSON.parse(broken.stdout)).toStrictEqual({ ...partial, unread: [{ projectId: b, reason: "invalid_row" }] });
    await owner.query("update public.items_projection set revision=4 where item_id='active'");
    await owner.query("update public.operations set state='new_state' where operation_id='n'");
    await owner.query(`set app.project_id='${a}'`);
    await owner.query("update public.outbox set state=4 where kind=2");
    expect<unknown>(await installed.inventory(config)).toStrictEqual({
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
      if (denied.status !== 1) expect.unreachable();
      expect(JSON.parse(denied.stdout)).toStrictEqual({
        state: "incomplete",
        projects: [],
        unread: [a, b, c].map((projectId) => ({ projectId, reason: "read_failed" })),
      });
      if (denied.stderr !== "") expect.unreachable();
    } finally {
      await owner.query("grant select on public.turns to factory_migrator");
    }
  }

  // A finished run needs its latest launch while the fence is locked.
  it("the newest assembly can be looked up by project and run in generation order", async () => {
    const owner = await login("factory_migrator");
    deferLiveCleanup(() => owner.end());
    const { rows } = await owner.query(
      `select indexdef from pg_indexes where schemaname='public' and tablename='session_assemblies'
     and indexdef like '% USING btree (project_id, run_id, generation)'`,
    );
    if (rows.length !== 1) expect.unreachable();
  });

  // A new owner channel needs a database change before its commands can be recorded.
  it("command channels admit exactly the verified owner channels", async () => {
    const owner = await login("factory_migrator");
    deferLiveCleanup(() => owner.end());
    const { rows } = await owner.query(
      `select pg_get_expr(conbin, conrelid) as guard from pg_constraint
     where conrelid='public.command_channels'::regclass and contype='c'`,
    );
    const channels = OWNER_CHANNELS.map((channel) => `'${channel}'::text`).join(", ");
    expect(rows).toStrictEqual([{ guard: `((channel)::text = ANY (ARRAY[${channels}]))` }]);
  });

  // A second receipt cannot spend the same challenge, even for a different operation.
  it("project changes bind one proof to one command and its own project's snapshots", async () => {
    const operator = await login("factory_migrator");
    deferLiveCleanup(() => operator.end());
    const app = await login("factory_app");
    deferLiveCleanup(() => app.end());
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
    await expect(operator.query(insert, [b, next, "archive", null, null, "proof"])).rejects.toMatchObject({
      code: "23505",
    });
    for (const afterAll of [null, "old"])
      await expect(
        operator.query(insert, [b, next, "add_protected_path", "old", afterAll, "other"]),
      ).rejects.toMatchObject({
        code: "23514",
      });
    await expect(
      operator.query(insert, [b, next, "add_protected_path", "old", "missing", "other"]),
    ).rejects.toMatchObject({
      code: "23503",
    });
    await expect(
      operator.query(insert, [b, crypto.randomUUID(), "archive", null, null, "other"]),
    ).rejects.toMatchObject({
      code: "23503",
    });
    await expect(operator.query(insert, archive)).rejects.toMatchObject({ code: "42501" });
    await operator.query(`set app.project_id='${a}'`);
    await expect(operator.query(insert, [a, ...addition.slice(1)])).rejects.toMatchObject({ code: "23503" });
    await operator.query(insert, archive);
    await expect(operator.query(insert, [a, next, "archive", null, null, "other"])).rejects.toMatchObject({
      code: "23505",
    });

    await app.query(`set app.project_id='${b}'`);
    const history = "select project_id,old_snapshot_id,new_snapshot_id from public.project_changes";
    expect((await app.query(history)).rows).toStrictEqual([
      { project_id: b, old_snapshot_id: "old", new_snapshot_id: "new" },
    ]);
    await expect(app.query("select challenge_id from public.project_changes")).rejects.toMatchObject({ code: "42501" });
    await expect(app.query(insert, [b, next, "archive", null, null, "other"])).rejects.toMatchObject({ code: "42501" });
  });

  async function seedIsolationProjects(owner: Client) {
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
  }

  // The load proof uses the same scoped fixture on its own database.
  async function seedLoadProof(owner: Client) {
    expect(await plan.run(config)).toBe("ready");
    await seedIsolationProjects(owner);
    const app = await login("factory_app");
    try {
      for (const project of [p1, p2]) {
        await app.query("begin");
        await app.query(`set local app.project_id='${project}'`);
        await app.query("insert into public.fixture_turns values ($1,1,1,1)", [project]);
        await app.query("commit");
      }
    } finally {
      await app.end();
    }
  }

  // The owner is subject to FORCE too. Only a scoped transaction can seed a tenant.
  it("raw service SQL enforces visibility, write checks and complete references", async () => {
    const owner = await login("factory_migrator");
    deferLiveCleanup(() => owner.end());
    const app = await login("factory_app");
    deferLiveCleanup(() => app.end());
    await seedIsolationProjects(owner);
    for (const {
      turn: { projectId: project },
      canary: id,
    } of [first, second]) {
      await app.query("begin");
      await app.query(`set local app.project_id='${project}'`);
      await app.query("insert into public.fixture_turns values ($1,1,1,1)", [project]);
      expect((await app.query("select * from public.visible_rows")).rows).toStrictEqual([{ id }]);
      const visible = (id: number) => app.query("select id from public.visible_rows where id=$1", [id]);
      const foreignId = project === p1 ? second.canary : first.canary;
      const missing = await visible(0);
      expect(missing.rows).toStrictEqual([]);
      expect((await visible(foreignId)).rows).toStrictEqual(missing.rows);
      expect((await app.query("select project_id from public.fixture_turns")).rows).toStrictEqual([
        { project_id: project },
      ]);
      await app.query("commit");
    }
    const worker = await login("factory_app");
    deferLiveCleanup(() => worker.end());
    for (const client of [worker, app, owner]) {
      expect((await client.query("select * from public.fixture_turns")).rows).toStrictEqual([]);
      expect((await client.query("select * from public.visible_rows")).rows).toStrictEqual([]);
    }
    await worker.query("begin");
    await worker.query("set local app.project_id=''");
    expect((await worker.query("select * from public.fixture_turns")).rows).toStrictEqual([]);
    expect((await worker.query("select * from public.visible_rows")).rows).toStrictEqual([]);
    await worker.query("rollback");
    const denied = async (sql: string, code: string, project?: string) => {
      await worker.query("begin");
      if (project) await worker.query(`set local app.project_id='${project}'`);
      await expect(worker.query(sql)).rejects.toThrow(
        expect.toSatisfy((err: unknown) => err instanceof DatabaseError && err.code === code),
      );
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
      expect((await app.query("select * from public.fixture_turns")).rows).toStrictEqual([
        { project_id: project, run_id: 1, generation: 1, attempt_id: 1 },
      ]);
      await app.query("commit");
    }
  });

  const instance = "00000000-0000-4000-8000-000000000000";
  const missing = "30000000-0000-4000-8000-000000000003";
  const actor = (actorId: string, kind: ActorRef["kind"] = "human"): ActorRef => ({
    instanceId: "local",
    actorId,
    kind,
  });
  const key = ({ instanceId, kind, actorId }: ActorRef) => digest({ instanceId, kind, actorId }).slice(7);
  const grants = { owner: 1, member: 2, operator: 3 };
  const store = (max: number, at: typeof appConfig = appConfig) => {
    const opened = openStore({ ...at, max, ready: { open: true } });
    deferLiveCleanup(() => opened.close());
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
  it("directory access follows live grants, connector bindings and lifecycle", async () => {
    const owner = await login("factory_migrator");
    deferLiveCleanup(() => owner.end());
    const db = store(2);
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
    expect(() => Object.assign(authorities, { grant: authorities.operator })).toThrow(TypeError);
    expect(await open(human, p1)).toStrictEqual(own);
    // A connector reaches the project it is bound to, not one it merely has a grant for.
    expect(await open(connector, p1)).toStrictEqual(own);
    // The second project is an evaluation, which opens only for a caller granted it by name.
    expect(await open(outsider, p2)).toStrictEqual([{ project_id: p2 }]);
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
      expect(await open(who, ref), `${who.kind} ${ref}`).toBe("not_found");

    await owner.query("update public.project_grants set grant_kind=1 where target_project_id=$1", [instance]);
    const reserved = await db.resolveScope(human, "_instance");
    if (!reserved.ok) expect.unreachable();
    expect(await db.withProjectTx(reserved.value, currentScope)).toStrictEqual([{ scope: instance }]);

    await owner.query("update public.connector_bindings set target_project_id=$1", [instance]);
    expect(await open(connector, "_instance")).toBe("not_found");
    await owner.query("update public.connector_bindings set target_project_id=$1", [p1]);

    // A held context loses its authority with the row behind it.
    const held = await db.resolveScope(human, p1);
    const bound = await db.resolveScope(connector, p1);
    if (!(held.ok && bound.ok)) expect.unreachable();
    await expect(db.withProjectTx({ ...held.value }, turns)).rejects.toMatchObject(code("not_found"));
    await expect(store(1).withProjectTx(held.value, turns)).rejects.toMatchObject(code("not_found"));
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
      await expect(db.withProjectTx(context, turns), close).rejects.toMatchObject(code("not_found"));
      await owner.query(`update public.${reopen}`);
      expect(await db.withProjectTx(context, turns), reopen).toStrictEqual(own);
    }

    // Archived work stays readable and accepts no writes. A suspended project finishes work in flight.
    const write = (tx: Tx) => tx.query(sql.addNote, p1, -1);
    await owner.query("update public.projects set lifecycle=4 where id=$1", [p1]);
    expect(await db.withProjectTx(held.value, turns)).toStrictEqual(own);
    await expect(db.withProjectTx(held.value, write)).rejects.toMatchObject(code("rejected"));
    await owner.query("update public.projects set lifecycle=3 where id=$1", [p1]);
    await db.withProjectTx(held.value, write);
    await owner.query("update public.projects set lifecycle=2 where id=$1", [p1]);

    // Revocation waits for the transaction it would otherwise overtake.
    await db.withProjectTx(held.value, async (tx) => {
      await owner.query("set lock_timeout=50");
      await expect(owner.query("update public.project_grants set state=2")).rejects.toThrow(DatabaseError);
      await owner.query("reset lock_timeout");
      return turns(tx);
    });

    // Values the schema refuses today must not open a project if a later schema allows them.
    await owner.query("alter table public.project_grants drop constraint project_grants_grant_kind_check");
    await owner.query("update public.project_grants set grant_kind=4 where target_project_id=$1", [p1]);
    expect(await open(human, p1)).toBe("not_found");
    await owner.query("update public.project_grants set grant_kind=2 where target_project_id=$1", [p1]);
    await owner.query(
      "alter table public.project_grants add constraint project_grants_grant_kind_check check (((grant_kind >= 1) AND (grant_kind <= 3)))",
    );
    // The driver returns a bigint as text, which is no known kind.
    await owner.query("alter table public.project_grants alter column grant_kind type bigint");
    expect(await open(human, p1)).toBe("not_found");
    await owner.query("alter table public.project_grants alter column grant_kind type smallint");
    // For the same reason an archived project would no longer compare as archived.
    await owner.query("alter table public.projects alter column lifecycle type bigint");
    expect(await open(human, p1)).toBe("not_found");
    await owner.query("alter table public.projects alter column lifecycle type smallint");
    expect(await open(human, p1)).toStrictEqual(own);
    expect(await open(human, JSON.parse(`["${p1}"]`))).toBe("not_found");
  });

  /** Forwards to PostgreSQL, records what the store sends, can lose or replace the reply to COMMIT and can fail a reset. */
  async function relay() {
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
        else if (wire.reset === "fail" && chunk.includes("discard all\0"))
          client.write(reply("E", "SERROR\0C55000\0\0"));
        else server.write(chunk);
      });
      server.on("data", (chunk) => (hold ? hold() : losing ? client.destroy() : client.write(chunk)));
      client.on("close", () => server.destroy()).on("error", () => {});
      server.on("close", () => client.destroy()).on("error", () => {});
    });
    deferLiveCleanup(() => void proxy.close());
    proxy.listen(0, "127.0.0.1");
    await once(proxy, "listening");
    const address = proxy.address();
    if (!(address && typeof address === "object")) expect.unreachable();
    return { wire, at: { ...appConfig, port: address.port } };
  }

  // The gate can close, or the role can gain a right, while a caller waits for a connection or for a lock.
  it("a closing gate stops every transaction that has not entered its callback", async () => {
    const owner = await login("factory_migrator");
    deferLiveCleanup(() => owner.end());
    const root = await login("factory");
    deferLiveCleanup(() => root.end());
    const { wire, at } = await relay();
    const ready = { open: true };
    const setConfig = "execute on function pg_catalog.set_config(text,text,boolean)";
    deferLiveCleanup(() => root.query(`revoke ${setConfig} from factory_app`));
    const db = openStore({ ...at, max: 1, ready });
    deferLiveCleanup(() => db.close());
    const who = actor("waiting");
    await enrol(owner, who, [[p1, "member"]]);
    const scope = await db.resolveScope(who, p1);
    if (!scope.ok) expect.unreachable();
    let entered = 0;
    const enter = async () => {
      entered++;
    };
    const refused = (work: Promise<unknown>) => expect(work).rejects.toMatchObject(code("unavailable"));

    let queued: Promise<void> | undefined;
    await db.withMachineTx(async () => {
      // A separate context, so this counts as another caller and not as a nested transaction.
      queued = refused(outside(() => db.withMachineTx(enter)));
      ready.open = false;
      wire.sent = "";
    });
    await queued;
    if (!(wire.sent.includes("commit") && !wire.sent.includes("begin"))) expect.unreachable();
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
      if (entered !== 0) expect.unreachable();
      await root.query(`revoke ${setConfig} from factory_app`);
    }

    ready.open = JSON.parse('"yes"');
    await refused(db.withMachineTx(enter));
    if (entered !== 0) expect.unreachable();
  });

  // A callback that hides a failure, keeps the handle or tries to leave its transaction must not commit.
  it("a poisoned transaction rolls back and never reaches the next one", async () => {
    const owner = await login("factory_migrator");
    deferLiveCleanup(() => owner.end());
    const { wire, at } = await relay();
    const db = store(1, at);
    const writer = actor("writer");
    await enrol(owner, writer, [[p1, "member"]]);
    const scope = await db.resolveScope(writer, p1);
    if (!scope.ok) expect.unreachable();
    const ctx = scope.value;
    const note = (tx: Tx) => tx.query(sql.addNote, p1, -2);
    const refused = async (reason: string, act: (tx: Tx) => Promise<unknown>) => {
      let thrown: unknown;
      await expect(
        db.withProjectTx(ctx, async (tx) => {
          await note(tx);
          await act(tx).catch((error: unknown) => {
            thrown = error;
            throw error;
          });
        }),
        reason,
      ).rejects.toMatchObject(code("rejected"));
      // A poisoned transaction reports its own failure, which would hide a failed assertion of the callback.
      if (thrown instanceof Error && /AssertionError|TestAssertionError/.test(thrown.name)) throw thrown;
      // The single connection serves the next transaction, so a leak would show here.
      const rows = await db.withProjectTx(ctx, (tx) => tx.query(sql.notes, -2, -2));
      expect(rows, reason).toStrictEqual([]);
      expect(await db.withMachineTx(turns), reason).toStrictEqual([]);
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
        await expect(Reflect.apply(tx.query, tx, [candidate]), reason).rejects.toMatchObject(code("rejected"));
        await expect(tx.query(sql.one), reason).rejects.toMatchObject(code("rejected"));
        expect(wire.sent, reason).toBe("");
      });
    expect(() => declare("select 2")).toThrow(/declared when its module loads/);
    await refused("caught statement failure", async (tx) => {
      await expect(tx.query(sql.fail)).rejects.toMatchObject(code("rejected"));
      wire.sent = "";
      await expect(tx.query(sql.one)).rejects.toMatchObject(code("rejected"));
      if (wire.sent !== "") expect.unreachable();
    });
    await refused("unfinished statement", async (tx) => {
      void tx.query(sql.sleep).catch(() => {});
    });
    await refused("swallowed nested transaction", async (tx) => {
      await expect(db.withMachineTx(turns)).rejects.toMatchObject(code("rejected"));
      await tx.query(sql.one).catch(() => {});
    });

    // The database itself refuses to change the project, also when the change would be undone later.
    const app = await login("factory_app");
    deferLiveCleanup(() => app.end());
    for (const [change, value] of [
      [sql.switchLocal, p2],
      [sql.switchSession, p1],
      [sql.updateSetting, "1"],
    ] as const) {
      await refused(change.text, (tx) => tx.query(change, value));
      await expect(app.query(change.text, [value])).rejects.toThrow(/permission denied for function set_config/);
    }

    const refusal = new Error("domain refusal");
    await expect(
      db.withProjectTx(ctx, async (tx) => {
        await note(tx);
        throw refusal;
      }),
    ).rejects.toThrow(expect.toSatisfy((error) => error === refusal));
    let escaped: Tx | undefined;
    await db.withProjectTx(ctx, async (tx) => {
      escaped = tx;
    });
    if (!escaped) expect.unreachable();
    await expect(escaped.query(sql.one)).rejects.toMatchObject(code("rejected"));
    expect(await db.withProjectTx(ctx, (tx) => tx.query(sql.notes, -2, -2))).toStrictEqual([]);
  });

  // Whatever a transaction leaves on its session would otherwise reach the next caller of that connection.
  it("no session state outlives its transaction", async () => {
    const root = await login("factory");
    deferLiveCleanup(() => root.end());
    const { wire, at } = await relay();
    const db = store(1, at);
    const locks = async () =>
      (await root.query("select from pg_locks where locktype='advisory' and objid=7")).rows.length;
    const hold = async (tx: Tx) => {
      const [row] = await tx.query(sql.lock);
      expect(await locks()).toBe(1);
      return row?.pid;
    };
    const abort = new Error("abort");
    const pid = await db.withMachineTx(hold);
    expect(await locks()).toBe(0);
    await expect(
      db.withMachineTx(async (tx) => {
        // The same connection, so the lock was released by the reset and not by a disconnect.
        expect(await hold(tx)).toBe(pid);
        throw abort;
      }),
    ).rejects.toThrow(expect.toSatisfy((error) => error === abort));
    expect(await locks()).toBe(0);

    // A connection that cannot be reset is closed. The transaction on it stays committed.
    wire.reset = "fail";
    expect(await db.withMachineTx(hold)).toBe(pid);
    wire.reset = "deliver";
    expect(await db.withMachineTx(hold)).not.toBe(pid);
    for (const end = Date.now() + 30_000; Date.now() < end && (await locks()) > 0; ) await setTimeout(5);
    expect(await locks()).toBe(0);
  });

  // Readiness checks privileges and role settings once. A later change must stop the next transaction.
  it("a privilege or role change that allows a project switch stops the next transaction", async () => {
    const root = await login("factory");
    const setConfig = "execute on function pg_catalog.set_config(text,text,boolean)";
    deferLiveCleanup(() => root.end());
    const db = store(1);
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
        const next = change.startsWith("alter") ? store(1) : db;
        await expect(next.withMachineTx(enter), change).rejects.toMatchObject(code("unavailable"));
      } finally {
        await root.query(restore);
      }
      expect(entered, change).toBe(0);
    }
    await db.withMachineTx(enter);
    if (entered !== 1) expect.unreachable();
  });

  // Only COMMIT proves a commit. Reporting a rollback after a lost reply would invite a duplicate write.
  it("a lost commit reply is reported as uncertain", async () => {
    const owner = await login("factory_migrator");
    deferLiveCleanup(() => owner.end());
    const { wire, at } = await relay();
    const who = actor("uncertain");
    await enrol(owner, who, [[p1, "member"]]);
    const relayed = store(1, at);
    const scope = await relayed.resolveScope(who, p1);
    if (!scope.ok) expect.unreachable();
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
      await expect(relayed.withProjectTx(scope.value, (tx) => tx.query(sql.addNote, p1, id))).rejects.toMatchObject(
        code(outcome),
      );
    }
    wire.commit = "deliver";
    const kept = await relayed.withProjectTx(scope.value, (tx) => tx.query(sql.notes, -11, -4));
    expect(kept).toStrictEqual([{ id: -4 }]);
  });

  // Two connections alternate between the projects, so any scope that outlives its transaction meets the other one.
  async function interleavedTransactions() {
    const owner = await login("factory_migrator");
    deferLiveCleanup(() => owner.end());
    if (loadOnly) await seedLoadProof(owner);
    const db = store(2);
    const contexts = await Promise.all(
      [p1, p2].map(async (project, index) => {
        const who = actor(`load-${index}`);
        await enrol(owner, who, [[project, "member"]]);
        const scope = await db.resolveScope(who, project);
        if (!scope.ok) expect.unreachable();
        return { project, ctx: scope.value };
      }),
    );
    const revoked = actor("load-revoked");
    await enrol(owner, revoked, [[p1, "member"]]);
    const lost = await db.resolveScope(revoked, p1);
    if (!lost.ok) expect.unreachable();
    await owner.query("update public.project_grants set state=2 where principal_id=decode($1,'hex')", [key(revoked)]);
    const app = await login("factory_app");
    deferLiveCleanup(() => app.end());
    await expect(app.query(sql.cancelled.text)).rejects.toThrow(
      expect.toSatisfy((error) => error instanceof DatabaseError && error.code === "57014"),
    );
    const abort = new Error("abort");
    const served = new Map<unknown, Set<string>>();
    const total = 10_000;
    let next = 0;
    const run = async () => {
      for (let i = next++; i < total; i = next++) {
        const entry = contexts[i % 2];
        if (!entry) expect.unreachable();
        const { project, ctx } = entry;
        const body = async (tx: Tx) => {
          const [row, ...others] = await tx.query(sql.served);
          expect([row?.project_id, others]).toStrictEqual([project, []]);
          served.set(row?.pid, (served.get(row?.pid) ?? new Set()).add(project));
          await tx.query(sql.addNote, project, i);
        };
        switch (Math.floor(i / 2) % 5) {
          case 0:
            await db.withProjectTx(ctx, body);
            break;
          case 1:
            await expect(
              db.withProjectTx(ctx, async (tx) => {
                await body(tx);
                throw abort;
              }),
            ).rejects.toThrow(expect.toSatisfy((error) => error === abort));
            break;
          case 2:
            await expect(
              db.withProjectTx(ctx, async (tx) => {
                await body(tx);
                await tx.query(sql.cancelled);
              }),
            ).rejects.toMatchObject(code("unavailable"));
            break;
          case 3:
            await expect(db.withProjectTx(lost.value, body)).rejects.toMatchObject(code("not_found"));
            break;
          default:
            expect(await db.withMachineTx(turns)).toStrictEqual([]);
        }
      }
    };
    await Promise.all([run(), run(), run()]);
    // A connection found with a project on it is closed. The first two serving to the end means none was.
    expect([...served.values()].map((projects) => [...projects].sort())).toStrictEqual([
      [p1, p2],
      [p1, p2],
    ]);
    const committed = Array.from({ length: total }, (_, i) => i).filter((i) => Math.floor(i / 2) % 5 === 0);
    for (const [index, { project }] of contexts.entries()) {
      await owner.query("begin");
      await owner.query(`set local app.project_id='${project}'`);
      const { rows } = await owner.query("select id from public.notes where id>=0 order by id");
      await owner.query("commit");
      expect(rows.map((row) => row.id)).toStrictEqual(committed.filter((i) => i % 2 === index));
    }
  }
  if (isolationPart !== "storage") {
    const it = bunTest;
    it("10,000 interleaved transactions leave no scope or foreign row behind", interleavedTransactions);
  }

  // An operator's intent has to be on record before anything is read, whatever happens to the read.
  it("an operator read commits its audit first and stops at a lost grant", async () => {
    const owner = await login("factory_migrator");
    deferLiveCleanup(() => owner.end());
    const root = await login("factory");
    deferLiveCleanup(() => root.end());
    let permitted = true;
    const admin = openAdmin({
      ...appConfig,
      max: 1,
      ready: { open: true },
      permit: async (_who, _reason, projects) => {
        // A policy that keeps the list must not be able to add a project to it.
        expect(() => Array.prototype.push.call(projects, p2)).toThrow(TypeError);
        return permitted;
      },
    });
    deferLiveCleanup(() => admin.close());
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
      expect(await audit()).toStrictEqual(both(1));
      expect(await turns(tx)).toStrictEqual([{ project_id: project }]);
      return project;
    });
    expect(seen).toStrictEqual([p1, p2]);
    expect(await audit()).toStrictEqual([...both(1), ...both(2)]);
    const { rows } = await owner.query("select count(distinct correlation_id)::int as runs from public.admin_audit");
    expect(rows).toStrictEqual([{ runs: 1 }]);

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
      await expect(admin.auditedAdmin(who, "incident", projects, never)).rejects.toMatchObject(code("not_found"));
    // A set is no list, even though it holds valid projects.
    await expect(
      Reflect.apply(admin.auditedAdmin, admin, [operator, "incident", new Set([p1]), never]),
    ).rejects.toMatchObject(code("not_found"));
    await expect(admin.auditedAdmin(operator, JSON.parse('["incident"]'), [p1], never)).rejects.toMatchObject(
      code("not_found"),
    );
    permitted = false;
    await expect(admin.auditedAdmin(operator, "incident", [p1], never)).rejects.toMatchObject(code("not_found"));
    permitted = true;
    if ((await audit()).length !== 4) expect.unreachable();

    await root.query("revoke insert on public.admin_audit from factory_app");
    await expect(admin.auditedAdmin(operator, "incident", [p1], never)).rejects.toMatchObject(code("unavailable"));
    await root.query("grant insert on public.admin_audit to factory_app");
    if (calls !== 0) expect.unreachable();

    await owner.query("delete from public.admin_audit");
    const abort = new Error("abort");
    await expect(
      admin.auditedAdmin(operator, "incident", [p1, p2], async () => {
        throw abort;
      }),
    ).rejects.toThrow(expect.toSatisfy((error) => error === abort));
    expect(await audit()).toStrictEqual([...both(1), ...both(3)]);

    await owner.query("delete from public.admin_audit");
    const reached: string[] = [];
    await expect(
      admin.auditedAdmin(operator, "incident", [p1, p2], async (_tx, project) => {
        reached.push(project);
        await owner.query("update public.project_grants set state=2 where target_project_id=$1 and grant_kind=3", [p2]);
      }),
    ).rejects.toMatchObject(code("not_found"));
    expect(reached).toStrictEqual([p1]);
    expect(await audit()).toStrictEqual([...both(1), ...both(3)]);

    await expect(
      admin.auditedAdmin(operator, "incident", [p1], (tx) => tx.query(sql.addNote, p1, -3)),
    ).rejects.toMatchObject(code("rejected"));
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
  async function repositories() {
    const db = openRepositories({ ...appConfig, max: 4, ready: { open: true } });
    deferLiveCleanup(() => db.close());
    const owner = await login("factory_migrator");
    deferLiveCleanup(() => owner.end());
    return { db, owner };
  }

  /** Until this many sessions wait, one behind the other, for the transaction that is open here. */
  async function waitBehind(raw: Client, count: number) {
    const text = `with recursive behind(pid) as (select pg_backend_pid() union
    select l.pid from pg_locks l join behind b on b.pid=any(pg_blocking_pids(l.pid)) where not l.granted)
    select count(*)::int-1 as n from behind`;
    for (const deadline = Date.now() + 30_000; (await raw.query(text)).rows[0]?.n !== count; ) {
      if (!(Date.now() < deadline)) expect.unreachable("The sessions did not wait for each other");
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
  it("a drain and a ticket start take turns, and a replay cannot reopen the project", async () => {
    const { db, owner } = await repositories();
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
    if (!(scope.ok && member.ok)) expect.unreachable();
    const ctx = scope.value;
    const read = () => session.readAdmission(ctx);
    const start = ticketStarter(ctx);
    const change = (
      commandId: string,
      payload: { draining: boolean } | { mode: string; maxOpen: number },
      at = ctx,
    ) => {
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
    expect<unknown>(await read()).toStrictEqual(initial);
    await expect(change("Member", { draining: true }, member.value)).rejects.toThrow(/Verified owner/);
    const { channel: _, ...unverified } = client;
    const plain = await db.resolveScope({ ...unverified, verifiedOwnerChannel: false }, projectId);
    if (!plain.ok) expect.unreachable();
    await expect(change("Unverified", { draining: true }, plain.value)).rejects.toThrow(/Verified owner/);
    await expect(change("Invalid", { mode: "auto", maxOpen: 0 })).rejects.toThrow(/Invalid admission/);
    expect(await readReceipt(ctx, { commandId: "Invalid" })).toBe(undefined);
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
    if (closed.resultingRef?.revision !== "1") expect.unreachable();
    expect(refused.decline?.recovery).toStrictEqual({ variant: "ref", recoveryRef: "admission_draining" });
    await change("StillClosed", { draining: true });
    expect<unknown>(await read()).toStrictEqual({ ...initial, draining: true, revision: 1 });
    expect<unknown>(await session.readAdmission(member.value)).toStrictEqual(initial);
    const reopen = () => change("Abort", { draining: false });
    const opened = await reopen();
    expect<unknown>(await read()).toStrictEqual({ ...initial, revision: 2 });
    expect(await start("Late")).toStrictEqual(refused);

    const [started] = await race(
      () => start("Early"),
      () => change("Again", { draining: true }),
    );
    if (started.disposition !== "applied") expect.unreachable();
    expect(await start("Early")).toStrictEqual(started);
    expect(await reopen()).toStrictEqual(opened);
    const itemId = started.resultingRef?.id;
    if (!validateItemId(itemId)) expect.unreachable();
    expect<unknown>(await read()).toStrictEqual({ ...initial, draining: true, revision: 3, activeItemIds: [itemId] });

    // Changing the policy does not reopen the gate. The start still waiting for the relay occupies one place.
    await change("Raise", { mode: "auto", maxOpen: 2 });
    if ((await start("Blocked", "ticket-2")).disposition !== "declined") expect.unreachable();
    await change("Open", { draining: false });
    expect(await read()).toStrictEqual({
      mode: "auto",
      maxOpen: 2,
      revision: 5,
      draining: false,
      activeItemIds: [itemId],
    });
    if ((await start("Second", "ticket-2")).disposition !== "applied") expect.unreachable();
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
    if ((await start("Full", "ticket-3")).disposition !== "declined") expect.unreachable();
    const commandKey = "00000000-0000-4000-8000-000000000001";
    await recordItemTransition(
      ctx,
      { ...move, commandKey, effectSeq: 3, fromState: "paused", toState: "stopping" },
      {},
      { ...observation, eventId: "stopping" },
    );
    await change("Lower", { mode: "manual", maxOpen: 1 });
    expect((await read()).activeItemIds).toStrictEqual([itemId, "item-ticket-2-1"]);
    if ((await start("Over", "ticket-3")).disposition !== "declined") expect.unreachable();
  });

  // The policy and open items must describe the same commit, even if a writer commits during the read.
  it("admission reads the gate and open items from one snapshot", async () => {
    const { db, owner } = await repositories();
    const projectId = "40000000-0000-4000-8000-0000000000a4";
    await owner.query("insert into public.projects values ($1,1,2,1)", [projectId]);
    const client = proofChannels("admission-snapshot");
    await enrol(owner, client.actor, [[projectId, "owner"]]);
    const scope = await db.resolveScope(client, projectId);
    if (!scope.ok) expect.unreachable();
    const read = () => session.readAdmission(scope.value);
    if ((await ticketStarter(scope.value)("Start")).disposition !== "applied") expect.unreachable();
    const before = { mode: "manual", maxOpen: 1, revision: 0, draining: false, activeItemIds: ["item-ticket-1-1"] };
    const afterAll = { ...before, revision: 1, draining: true, activeItemIds: [] };
    expect<unknown>(await read()).toStrictEqual(before);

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
    expect<unknown>(during).toStrictEqual(during.revision === before.revision ? before : afterAll);
    expect<unknown>(await read()).toStrictEqual(afterAll);
  });

  // A ticket with two items at work would be built twice and merged twice. An ended one must be startable again.
  it("a ticket has one item at work, and a new try after its end", async () => {
    const { relayOnce } = await import("../src/index.ts");
    const { db, owner } = await repositories();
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
    if (!(scope.ok && service.ok)) expect.unreachable();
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
      (
        await owner.query(
          "select target_ref as target,receipt_key,preconditions from public.outbox order by created_at",
        )
      ).rows;

    // The context was active when the caller opened it. Suspension before the write must still win.
    await owner.query("update public.projects set lifecycle=3 where id=$1", [project]);
    expect((await start("Suspended")).decline).toStrictEqual({
      code: "unroutable",
      recovery: { variant: "ref", recoveryRef: "project_not_ready" },
    });
    await owner.query("update public.projects set lifecycle=2 where id=$1", [project]);

    const [one, two] = await Promise.all([start("One"), start("Two")]);
    expect([item(one), item(two)].sort()).toStrictEqual([
      ["applied", "item", "item-ticket-1-1"],
      ["applied", "running_item", "item-ticket-1-1"],
    ]);
    expect(await intents()).toStrictEqual([
      {
        target: "item-ticket-1-1",
        receipt_key: null,
        preconditions: { start: { itemId: "item-ticket-1-1", kind: "start" } },
      },
    ]);
    // The same command gives the same receipt and starts nothing.
    expect(await start("One")).toStrictEqual(one);
    expect(await readReceipt(ctx, { commandId: "One" })).toStrictEqual(one);
    await expect(start("One", "ticket-2")).rejects.toThrow(/IDEMPOTENCY_CONFLICT/);
    expect(builds).toStrictEqual([1]);
    const second = item(one)[1] === "item" ? two : one;
    const duplicate = await readIntake(control, second.resultingRef?.provenanceRef ?? "");
    expect([duplicate?.record.disposition, duplicate?.record.rejectionRef, duplicate?.tryNumber]).toStrictEqual([
      "dismissed",
      "duplicate_start",
      null,
    ]);

    // Another ticket waits for the end of this one, and its refusal names the open item.
    const early = await start("Early", "ticket-2");
    expect(early.decline?.recovery).toStrictEqual({ variant: "ref", recoveryRef: "open_item:item-ticket-1-1" });

    // Only an end opens the ticket again.
    const itemId = "item-ticket-1-1";
    if (!validateItemId(itemId)) expect.unreachable();
    type State = "received" | "running" | "delivered" | "closed" | "failed";
    const move = (effectSeq: number, fromState: State, toState: State, item: string = itemId, more: object = {}) => {
      if (!validateItemId(item)) expect.unreachable();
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
    expect(item(await start("Three"))).toStrictEqual(["applied", "running_item", itemId]);
    await move(2, "running", "failed");
    expect(item(await start("Four"))).toStrictEqual(["applied", "item", "item-ticket-1-2"]);

    // An admission that was refused starts no work, and its first outcome stays.
    const refused = await readItemIntake(control, "item-ticket-1-2");
    if (!refused) expect.unreachable();
    expect(refused.ticket.objective).toStrictEqual({ text: "quoted text", labels: marked });
    const { intakeId } = refused.record;
    await recordAdmission(control, intakeId, { variant: "dismissed", reason: "source_update_failed" });
    expect((await session.readAdmission(control)).activeItemIds).toStrictEqual([]);
    const late = await recordAdmission(control, intakeId, {
      variant: "admitted",
      repository: "repo",
      baseRevision: "base",
    });
    expect([late.record.disposition, late.baseRevision]).toStrictEqual(["dismissed", null]);
    expect(item(await start("Five"))).toStrictEqual(["applied", "item", "item-ticket-1-3"]);
    const admitted = await readItemIntake(control, "item-ticket-1-3");
    await recordAdmission(control, admitted?.record.intakeId ?? "", {
      variant: "admitted",
      repository: "repo",
      baseRevision: "base",
    });
    if ((await readItemIntake(control, "item-ticket-1-3"))?.baseRevision !== "base") expect.unreachable();
    expect(item(await start("Six"))).toStrictEqual(["applied", "running_item", "item-ticket-1-3"]);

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
    if ((await start("Still", "ticket-2")).disposition !== "declined") expect.unreachable();
    expect((await session.readAdmission(control)).activeItemIds).toStrictEqual(["item-ticket-1-3"]);
    await move(4, "delivered", "closed", "item-ticket-1-3");
    // Two tickets at the same moment: one gets in, and a repeat of the other still gets its first answer.
    const pair = await Promise.all([start("Left", "ticket-4"), start("Right", "ticket-5")]);
    expect(pair.map(({ disposition }) => disposition).sort()).toStrictEqual(["applied", "declined"]);
    const winner = pair.find(({ disposition }) => disposition === "applied")?.resultingRef?.id ?? "";
    await move(1, "received", "failed", winner);
    expect([await start("Left", "ticket-4"), await start("Right", "ticket-5")]).toStrictEqual(pair);

    // A new refusal retries. Only an old dead first attempt frees the ticket.
    await start("Seven", "ticket-2");
    await owner.query("update public.outbox set next_try=now()+interval '1 day' where target_ref<>'item-ticket-2-1'");
    const target = {
      check: async () => "absent" as const,
      dispatch: async () => "target_rejected" as const,
      decideItemEnd: () => "cancelled" as const,
      inspect: stillOpen,
      publishWake: async () => {},
    };
    if ((await relayOnce(control, target))?.state !== "pending") expect.unreachable();
    await owner.query("update public.outbox set state=3 where target_ref='item-ticket-2-1'");
    if ((await readWork(control, "item-ticket-2-1"))?.intake?.undelivered !== true) expect.unreachable();
    // Earlier starts are still pending in this fixture. Only the dead first send is accounted for.
    expect(await session.hasOpenItems(control)).toBe(true);
    await owner.query("update public.outbox set state=2 where kind=1 and state=1");
    expect(await session.hasOpenItems(control)).toBe(false);
    expect((await session.readAdmission(control)).activeItemIds).toStrictEqual([]);
    expect(item(await start("Eight", "ticket-2"))).toStrictEqual(["applied", "item", "item-ticket-2-2"]);

    await move(1, "received", "failed", "item-ticket-2-2");
    // A start that can't be built is a stored refusal and leaves the ticket open.
    const declined = await start("Nine", "ticket-3", "unsupported_work_type");
    expect(declined.decline?.recovery).toStrictEqual({ variant: "ref", recoveryRef: "unsupported_work_type" });
    expect(await start("Nine", "ticket-3")).toStrictEqual(declined);
    expect(item(await start("Ten", "ticket-3"))).toStrictEqual(["applied", "item", "item-ticket-3-1"]);
  });

  // A lost response or competing writer must never publish a second intent or reuse another principal's receipt.
  it("command receipts and dispatch are atomic and scoped to the principal", async () => {
    const { db, owner } = await repositories();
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
        if (!scope.ok) expect.unreachable();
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
        await expect(acceptCommand(scope.value, { ...request, payload: {} })).rejects.toThrow(/Invalid outbox intent/);
        const accept = () => acceptCommand(scope.value, request);
        const [a, b] = await Promise.all([accept(), accept()]);
        expect(a).toStrictEqual(b);
        if (a.principalScopeId !== name) expect.unreachable();
        if (a.projectId !== project) expect.unreachable();
        await expect(acceptCommand(scope.value, { ...request, target: "elsewhere" })).rejects.toThrow(
          /IDEMPOTENCY_CONFLICT/,
        );
        await owner.query(`set app.project_id='${project}'`);
        expect(
          (
            await owner.query(
              "select preconditions,payload from public.command_receipts join public.outbox on command_key=receipt_key where principal_scope_id=$1",
              [name],
            )
          ).rows,
        ).toStrictEqual([{ preconditions: request.preconditions, payload: request.payload }]);
        await owner.query("update public.projects set lifecycle=4 where id=$1", [project]);
        try {
          expect(await accept()).toStrictEqual(a);
          await expect(acceptCommand(scope.value, { ...request, commandId: "Archived" })).rejects.toMatchObject(
            code("rejected"),
          );
        } finally {
          await owner.query("update public.projects set lifecycle=2 where id=$1", [project]);
        }
      }
    }
  });

  // A process failure at each write must leave the same durable state as never starting.
  it("interrupted activity writes leave neither partial rows nor feed gaps", async () => {
    const { db, owner } = await repositories();
    await enrol(owner, worker, [
      [p1, "member"],
      [p2, "member"],
    ]);
    const admin = await login("factory");
    deferLiveCleanup(() => admin.end());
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
    if (!scope.ok) expect.unreachable();
    const run = () =>
      recordActivity(scope.value, activity, async (ops) => {
        await ops.raiseContextLabels(observation.aggregate, marked, "source");
        if (!(await ops.consume("reader", "event"))) expect.unreachable();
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
          if (!(error instanceof TransactionError)) expect.unreachable();
          expect(await counts()).toStrictEqual(before);
          if ((await admin.query("select last_value::int as n from public.remaining")).rows[0]?.n !== 0)
            expect.unreachable();
        }
      }
      if (!finished) expect.unreachable();
    } finally {
      await admin.query("drop function public.interrupt_write() cascade; drop sequence public.remaining");
    }
    expect(await run()).toBe(1);
    expect(await listPositions(scope.value)).toStrictEqual([1]);
    const { wire, at } = await relay();
    const retry = openRepositories({ ...at, max: 1, ready: { open: true } });
    deferLiveCleanup(() => retry.close());
    const held = await retry.resolveScope(worker, p1);
    if (!held.ok) expect.unreachable();
    let executions = 0;
    const lost = () =>
      recordActivity(held.value, { ...activity, effectSeq: 99 }, async () => ({ result: ++executions }));
    wire.commit = "lose";
    await expect(lost()).rejects.toMatchObject(code("uncertain"));
    wire.commit = "deliver";
    await owner.query("update public.projects set lifecycle=4 where id=$1", [p1]);
    try {
      expect(await lost()).toBe(1);
    } finally {
      await owner.query("update public.projects set lifecycle=2 where id=$1", [p1]);
    }
    if (executions !== 1) expect.unreachable();
  });

  // Exercise identical local keys through the repository and a raw service connection with the same scope.
  it("project feed, label checks and protected reads follow repository rights", async () => {
    const { db, owner } = await repositories();
    const app = await login("factory_app");
    deferLiveCleanup(() => app.end());
    const raw = store(1);
    for (const { turn, canary } of [first, second]) {
      const project = turn.projectId;
      const scope = await db.resolveScope(worker, project);
      if (!scope.ok) expect.unreachable();
      const ctx = scope.value;
      const entry = { ...claim, turn };
      if (project === p2)
        await recordActivity(ctx, activity, async (ops) => {
          await ops.raiseContextLabels(observation.aggregate, marked, "source");
          if (!(await ops.consume("reader", "event"))) expect.unreachable();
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
          expect(await ops.consume("reader", "event")).toBe(false);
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
      expect(await Promise.all([append(), append()])).toStrictEqual([canary, canary]);
      if (calls !== 1) expect.unreachable();
      await expect(
        recordActivity(ctx, { ...activity, effectSeq: 2, input: { id: 2 } }, async () => ({ result: 0 })),
      ).rejects.toThrow(/IDEMPOTENCY_CONFLICT/);
      const write = (item: LedgerEntry) =>
        recordActivity(ctx, { ...activity, effectSeq: 3 }, async () => ({ result: 0, entries: [item] }));
      await expect(write({ ...entry, input: { ...entry.input, statement: "changed" } })).rejects.toThrow(
        /IDEMPOTENCY_CONFLICT/,
      );
      const next = { ...entry, input: { ...entry.input, clientCallId: "three" } };
      await expect(write({ ...next, labelCursor: 0 })).rejects.toThrow(/STALE_LABEL_CURSOR/);
      const parent = {
        ...observation.provenance,
        sourceKind: "service",
        provenanceId: "parent-check",
        parentRefs: [attachment.id],
        labels: clear,
      };
      await expect(write({ ...next, provenance: parent })).rejects.toMatchObject(code("rejected"));
      await expect(write({ ...next, input: { ...next.input, statement: "bad\0output" } })).rejects.toThrow(
        /INVALID_NUL/,
      );
      await expect(
        write({
          ...next,
          input: { ...next.input, evidence: [{ variant: "object", ref: { kind: "ledger", id: "local" } }] },
        }),
      ).rejects.toThrow(/MISSING_INPUT/);
      expect(await listPositions(ctx)).toStrictEqual([1, 2, 3]);
      const [page] = await readLedger(ctx, 0, 1);
      expect(page?.body).toStrictEqual(entry.input);
      expect((await readLedger(ctx, 1, 2)).map((row) => [row.position, row.body.variant])).toStrictEqual([
        [2, "decision"],
        [3, "fact"],
      ]);
      expect(await readLedger(ctx, 3, 100)).toStrictEqual([]);
      await expect(readLedger(ctx, 0, 101)).rejects.toThrow(/Invalid ledger page/);
      await expect(readLedger(ctx, -1, 1)).rejects.toThrow(/Invalid ledger page/);
      await expect(app.query("select public.read_ledger(0,101)")).rejects.toThrow(/invalid ledger page/);
      const authorized = await raw.resolveScope(worker, project);
      if (!authorized.ok) expect.unreachable();
      if ((await raw.withProjectTx(authorized.value, (tx) => tx.query(readPositions))).length !== 3)
        expect.unreachable();
      await app.query(`set app.project_id='${project}'`);
      for (const name of protectedTables)
        await expect(app.query(`select * from public.${name}`)).rejects.toMatchObject({ code: "42501" });
      await expect(app.query("delete from public.outbox")).rejects.toMatchObject({ code: "42501" });
      expect((await app.query("select distinct project_id from public.visible_ledger")).rows).toStrictEqual([
        { project_id: project },
      ]);
      await owner.query(`set app.project_id='${project}'`);
      for (const table of protectedTables) {
        expect((await owner.query(`select distinct project_id from public.${table}`)).rows).toStrictEqual([
          { project_id: project },
        ]);
      }
      expect((await owner.query("select revision::int from public.fact_feed order by position")).rows).toStrictEqual([
        { revision: 1 },
        { revision: 2 },
        { revision: 3 },
      ]);
    }
  });

  // A second activity can repeat immutable content and delivery without duplicating either one.
  it("artifact metadata, provenance parents and immutable delivery survive retries", async () => {
    const { db, owner } = await repositories();
    const scope = await db.resolveScope(worker, p1);
    if (!scope.ok) expect.unreachable();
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
    await expect(retry(12, {}, marked)).rejects.toThrow(/IDEMPOTENCY_CONFLICT/);
    for (const change of [
      { size: 6 },
      { storageRef: "elsewhere" },
      { mediaKind: "binary" },
      { retainedUntil: "2030-01-01T00:00:00Z" },
      { labels: { ...marked, uSources: ["source", "higher"] } },
      { labels: { ...marked, sensitive: true, sSources: ["private"] } },
      { provenance: { ...artifact.provenance, provenanceId: "other" } },
    ])
      await expect(retry(12, change)).rejects.toThrow(/IDEMPOTENCY_CONFLICT/);
    await owner.query(`set app.project_id='${p1}'`);
    if ((await owner.query("select from public.outbox where dedupe_key in ('event','repeat')")).rowCount !== 2)
      expect.unreachable();
    expect(await listPositions(ctx)).toStrictEqual([1, 2, 3]);
    const provenance = {
      ...observation.provenance,
      provenanceId: "derived",
      sourceKind: "service",
      parentRefs: ["source"],
      labels: clear,
    };
    const derived = { ...claim, provenance, input: { ...claim.input, clientCallId: "derived" } };
    await recordActivity(ctx, { ...activity, effectSeq: 12 }, async () => ({ result: 1, entries: [derived] }));
    expect(await readLedger(ctx, 3, 1).then((rows) => rows[0]?.body)).toStrictEqual(derived.input);
    const foreign = await db.resolveScope(worker, p2);
    if (!foreign.ok) expect.unreachable();
    expect(await readLedger(foreign.value, 3, 1)).toStrictEqual([]);
    const app = await login("factory_app");
    deferLiveCleanup(() => app.end());
    await app.query(`set app.project_id='${p1}'`);
    const node = { ...artifact, kind: "citation", id: "quote", digest: artifact.digest.slice(7) };
    expect((await app.query("select public.append_content($1) as status", [JSON.stringify(node)])).rows).toStrictEqual([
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
    expect((await readLedger(ctx, 4, 1))[0]?.body).toStrictEqual(interpretation.input);
  });

  // Check positive controls around each change so an unavailable database cannot pass as a denial.
  it("service admission closes on reconnect and catalog or role drift", async () => {
    const admin = await login("factory");
    deferLiveCleanup(() => admin.end());
    const gate = plan.readiness("factory_app");
    deferLiveCleanup(() => gate.close());
    const scope = "project_id = NULLIF(current_setting('app.project_id',true),'')::uuid";
    // PostgreSQL has no NOT ENFORCED syntax for NOT NULL. Simulate that flag only on this disposable history column.
    const enforcement = (enabled: boolean) =>
      `update pg_constraint set conenforced=${enabled} where conrelid='public.schema_migrations'::regclass
      and contype='n' and conkey=array[(select attnum from pg_attribute where attrelid=conrelid and attname='phase')]`;
    const lookupDefinition = (
      await admin.query("select pg_get_functiondef('auth.lookup_run_token(bytea)'::regprocedure) as ddl")
    ).rows[0]?.ddl;
    if (!(typeof lookupDefinition === "string")) expect.unreachable();
    const replaceNamed = (args: string) =>
      `set role factory_migrator; drop function public.tombstone(uuid,uuid); ${tombstone(args)}; reset role`;
    for (const [change, restore] of [
      [
        "alter table public.content_nodes disable trigger labels_monotonic",
        "alter table public.content_nodes enable trigger labels_monotonic",
      ],
      [
        "grant select on public.ledger_entries to factory_app",
        "revoke select on public.ledger_entries from factory_app",
      ],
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
      [
        "grant select on public.protected_rows to factory_app",
        "revoke select on public.protected_rows from factory_app",
      ],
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
      expect(await gate.selfCheck(appConfig), change).toBe(true);
      await admin.query(change);
      try {
        const check = gate.selfCheck(appConfig);
        if (gate.open !== false) expect.unreachable();
        expect(await check, change).toBe(false);
        expect(await plan.run(config), change).toBe("stopped");
        expect(await plan.verify(config), change).toBe("stopped");
      } finally {
        await admin.query(restore);
      }
    }
    expect(await gate.selfCheck(appConfig)).toBe(true);
    expect(await plan.verify(config)).toBe("ready");
    await gate.close();
    if (gate.open !== false) expect.unreachable();
  });

  // A failed batch must roll back only its own writes, preserve earlier progress and keep readers out.
  it("resumes a scoped copy and retains the expansion without clearance", async () => {
    const owner = await login("factory_migrator");
    deferLiveCleanup(() => owner.end());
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
    expect(await copy.run(config)).toBe("stopped");
    const gate = copy.readiness("factory_app");
    deferLiveCleanup(() => gate.close());
    expect(await gate.selfCheck(appConfig)).toBe(false);
    for (const project of [p1, p2]) {
      await owner.query("begin");
      await owner.query(`set local app.project_id='${project}'`);
      expect((await owner.query("select id from public.copied")).rows).toStrictEqual(project === p1 ? [{ id: 1 }] : []);
      if (project === p2) await owner.query("delete from public.protected_rows where id=3");
      await owner.query("commit");
    }
    // The pending copy can now succeed. Verification must still leave it pending.
    expect(await copy.check(config)).toBe("stopped");
    expect(await copy.verify(config)).toBe("stopped");
    expect(await gate.selfCheck(appConfig)).toBe(false);
    expect(await copy.run(config)).toBe("ready");
    expect(await gate.selfCheck(appConfig)).toBe(true);
    await owner.query("begin");
    await owner.query(`set local app.project_id='${p2}'`);
    expect((await owner.query("select id from public.copied")).rows).toStrictEqual([{ id: 2 }]);
    expect((await owner.query("select id from public.protected_rows")).rows).toStrictEqual([{ id: 2 }]);
    await owner.query("rollback");
    await owner.query("update public.schema_migrations set status=2 where sequence=$1", [copy.checksums.length]);
    expect(await gate.selfCheck(appConfig)).toBe(false);
    expect(await copy.run(config)).toBe("stopped");
  });

  // Each probe runs first on an app login, then with just its guard removed. Both data and DDL roll back.
  it("each content guard independently rejects its counterexample", async () => {
    const app = await login("factory_app");
    deferLiveCleanup(() => app.end());
    const admin = await login("factory");
    deferLiveCleanup(() => admin.end());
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
        patch: {
          inputs: [attachment],
          labels: marked,
          provenance: { ...clean.provenance, parentRefs: [attachment.id] },
        },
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
          body: {
            ...claim.input,
            evidence: [{ variant: "test", name: "probe", outcome: "passed", report: attachment }],
          },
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
      await (async () => {
        const probe = async (client: Client) => {
          await client.query("begin");
          try {
            if (client === admin) {
              const routine = guard.append ? "append_content(jsonb)" : "labels_monotonic()";
              const definition = (
                await client.query("select pg_get_functiondef($1::regprocedure) as ddl", [`public.${routine}`])
              ).rows[0]?.ddl;
              if (typeof definition !== "string") expect.unreachable();
              const changed = String(definition).replace(guard.remove, "");
              expect(changed).not.toBe(definition);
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
        if (guard.error === "stale") expect(await probe(app)).toBe("stale");
        else await expect(probe(app)).rejects.toMatchObject({ code: "P0001", message: guard.error });
        expect(await probe(admin)).toBe("inserted");
      })();
  });

  const now = observation.provenance.observedAt;
  const identity = (workflowId: string, effectSeq = 1) => ({ workflowId, effectSeq });

  // Concurrent hosts must agree on policy without sharing an operational revision sequence.
  it("machine revisions and pointers commit together and policy stays project scoped", async () => {
    const { db, owner } = await repositories();
    const who = actor("settings-owner");
    await enrol(owner, who, [
      [instance, "owner"],
      [p1, "owner"],
      [p2, "owner"],
    ]);
    const reserved = await db.resolveScope(who, "_instance");
    if (!reserved.ok) expect.unreachable();
    const shared = reserved.value;
    const source = { layer: "machine", subjectId: "east" } as const;
    const change = {
      ...source,
      expectedRevision: 0,
      effectiveFrom: now,
      values: { "machine.parallelism.max_sessions": 5 },
    };
    const write = () => recordSettingsLayer(shared, identity("east"), change);
    await expect(
      recordSettingsLayer(shared, identity("bad"), { ...change, values: { "policy.preset": "supervised" } }),
    ).rejects.toThrow(/Invalid settings layer/);
    expect(await readSettingsLayer(shared, source)).toBe(undefined);
    // Abort after the pointer has been written, at the end of the transaction.
    await owner.query(
      "create function public.interrupt_pointer() returns trigger language plpgsql as $$begin raise exception 'abort'; end;$$; create trigger interrupt_pointer after insert on public.machines for each row execute function public.interrupt_pointer()",
    );
    try {
      await expect(write()).rejects.toMatchObject(code("rejected"));
      expect(await readSettingsLayer(shared, source)).toBe(undefined);
      if ((await owner.query("select from public.machines")).rowCount !== 0) expect.unreachable();
    } finally {
      await owner.query("drop function public.interrupt_pointer() cascade");
    }
    expect(await write()).toBe(1);
    expect(await write()).toBe(1);
    await expect(recordSettingsLayer(shared, identity("east", 2), change)).rejects.toThrow(/STALE_SETTINGS_LAYER/);
    await expect(
      recordSettingsLayer(shared, identity("wrong-scope"), {
        ...change,
        layer: "project",
        subjectId: instance,
        values: { "project.parallelism.max_sessions": 3 },
      }),
    ).rejects.toThrow(/Invalid settings scope/);
    expect(
      await recordSettingsLayer(shared, identity("east", 2), {
        ...change,
        expectedRevision: 1,
        values: { "machine.parallelism.max_sessions": 6 },
      }),
    ).toBe(2);
    await recordSettingsLayer(shared, identity("west"), {
      ...change,
      subjectId: "west",
      values: { "machine.parallelism.max_sessions": 7 },
    });
    const east = await readSettingsLayer(shared, source);
    const west = await readSettingsLayer(shared, { ...source, subjectId: "west" });
    if (!(east && west)) expect.unreachable();
    if (east.revision !== 2) expect.unreachable();
    for (const projectId of [p1, p2]) {
      const scope = await db.resolveScope(who, projectId);
      if (!scope.ok) expect.unreachable();
      const ctx = scope.value;
      await expect(recordSettingsLayer(ctx, identity("machine"), change)).rejects.toThrow(/Invalid settings scope/);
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
      if (a.policyVersion !== 1) expect.unreachable();
      expect(b.policyVersion).toBe(a.policyVersion);
      if (a.snapshotRef.revision !== "1") expect.unreachable();
      if (b.snapshotRef.revision !== "1") expect.unreachable();
      expect(a.snapshotHash).not.toBe(b.snapshotHash);
      if (a.values["project.parallelism.max_sessions"] !== limit) expect.unreachable();
      if (a.values["machine.parallelism.max_sessions"] !== 6) expect.unreachable();
      if (b.values["machine.parallelism.max_sessions"] !== 7) expect.unreachable();
      const revisions: SettingsSnapshotResult[] = await Promise.all([save(bind(east, 2)), save(bind(east, 3))]);
      expect(revisions.map((r) => r.snapshotRef.revision).sort()).toStrictEqual(["2", "3"]);
      await recordSettingsLayer(ctx, identity("local", 2), {
        ...local,
        expectedRevision: 1,
        values: { "ci.tainted_mode": "deny" },
      });
      if ((await save(bind(west, 2))).policyVersion !== 2) expect.unreachable();
      // The stage still names the first west snapshot, even after the policy changed on that machine.
      await readTogether(ctx, async (read) => {
        const pinned = await read.settingsSnapshotByRef(b.snapshotRef.id);
        if (pinned?.machineId !== "west") expect.unreachable();
        if (pinned.revision !== 1) expect.unreachable();
        expect(pinned.values).toStrictEqual(b.values);
        if ((await read.settingsSnapshot("west"))?.snapshot.policyVersion !== 2) expect.unreachable();
      });
      expect(await recordSnapshot(ctx, bind(east), request, () => expect.unreachable("resolved replay"))).toStrictEqual(
        a,
      );
      await expect(save(bind({ ...east, revision: 99 }, 4))).rejects.toThrow(/STALE_SHARED_LAYER/);
      await owner.query(`set app.project_id='${projectId}'`);
      if (
        (await owner.query("select distinct policy_hash from public.settings_snapshots where policy_version=1"))
          .rowCount !== 1
      )
        expect.unreachable();
    }
    const app = await login("factory_app");
    deferLiveCleanup(() => app.end());
    for (const table of ["settings_layers", "machine_layers", "policy_revisions", "settings_snapshots", "machines"]) {
      await expect(app.query(`delete from public.${table}`)).rejects.toMatchObject({ code: "42501" });
      await expect(
        app.query(`update public.${table} set ${table === "machines" ? "layer_revision=1" : "project_id=null"}`),
      ).rejects.toMatchObject({ code: "42501" });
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
        if (typeof ddl !== "string") expect.unreachable();
        const changed = String(ddl).replace(remove, "");
        expect(changed).not.toBe(ddl);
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
  it("machine pointer guards reject invalid raw revisions", async () => {
    const app = await login("factory_app");
    deferLiveCleanup(() => app.end());
    const admin = await login("factory");
    deferLiveCleanup(() => admin.end());
    const stale = "stale machine layer";
    const invalid = "invalid machine revision";
    for (const [_name, id, key, revision, message, remove] of [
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
      await (async () => {
        const probe = (client: Client, edit?: string) =>
          probeRoutine(client, instance, "public.point_machine()", edit, async () => {
            await client.query(
              `insert into public.machine_layers values
          ($1,$2,sha256(convert_to($3,'UTF8')),$4,sha256(''::bytea),'{}','{}',$5)`,
              [instance, id, key, revision, now],
            );
            await client.query("set constraints all immediate");
          });
        await expect(probe(app)).rejects.toMatchObject({ code: "P0001", message });
        await probe(admin, remove);
      })();
    }
  });

  // Seed a matching content node before calling the routine, so a failed insert cannot mask a missing guard.
  it("citation guards bind authority, evidence and replay independently", async () => {
    const app = await login("factory_app");
    deferLiveCleanup(() => app.end());
    const admin = await login("factory");
    deferLiveCleanup(() => admin.end());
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
      await (async () => {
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
            if (
              (await client.query("select public.append_content($1) as status", [JSON.stringify(node)])).rows[0]
                ?.status !== "inserted"
            )
              expect.unreachable();
            const append = async (value: typeof candidate) =>
              (await client.query("select public.append_citation($1) as saved", [JSON.stringify(value)])).rows[0]
                ?.saved;
            if (guard.replay) {
              expect(await append(citation)).toBe(true);
              expect(await append(citation)).toBe(true);
            }
            return append(candidate);
          });
        if (guard.message) await expect(probe(app)).rejects.toMatchObject({ code: "P0001", message: guard.message });
        else expect(await probe(app)).toBe(false);
        expect(await probe(admin, guard.remove)).toBe(true);
      })();
    }
    // A second node matches the bytes but differs in exactly one key. The real target satisfies the FK.
    for (const [_name, project, kind, id, version, remove, replay] of [
      ["node project", p2, "citation", "probe", 1, "and n.project_id=p", false],
      ["node kind", p1, "artifact", "probe", 1, "and n.kind='citation'", false],
      ["node id", p1, "citation", "other", 1, "and n.id=c->>'citationId'", false],
      ["node version", p1, "citation", "probe", 2, "and n.version=1", false],
      ["replay project", p2, "citation", "probe", 1, " project_id=p and", true],
      ["replay id", p1, "citation", "other", 1, "and citation_id=c->>'citationId'", true],
    ] as const) {
      await (async () => {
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
        expect(await probe()).toBe(false);
        expect(await probe(remove)).toBe(true);
      })();
    }
  });

  // Rework must invalidate old evidence, and a rejected write must leave the ledger and every projection unchanged.
  it("item facts rebuild the route, lineage and edge counts within each project", async () => {
    const { db } = await repositories();
    const movedAt = new Map<string, Date | undefined>();
    for (const projectId of [p1, p2]) {
      const scope = await db.resolveScope(worker, projectId);
      if (!scope.ok) expect.unreachable();
      const ctx = scope.value;
      const itemId = "task";
      const parent = "origin";
      if (!(validateItemId(itemId) && validateItemId(parent))) expect.unreachable();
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
      await expect(
        recordItemTransition(ctx, start, { expectedRevision: 0, links: [link("relates")] }, fact("begin-item")),
      ).rejects.toThrow(/Invalid item link/);
      await recordItemTransition(
        ctx,
        start,
        { expectedRevision: 0, links: [link(projectId === p1 ? "spawned" : "blocks")] },
        fact("begin-item"),
        [],
        addWaitForEdge,
      );
      expect((await readItem(ctx, itemId))?.depth).toBe(projectId === p1 ? 1 : 0);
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
      await expect(recordItemTransition(ctx, pass, { ...change, expectedRevision: 2 }, fact("pass"))).rejects.toThrow(
        /STALE_ITEM/,
      );
      const missingArtifact = {
        ...stageEvidence,
        outputs: [{ outputId: "code", outputRef: projectId === p2 ? "localA" : "missing" }],
      };
      await expect(
        recordItemTransition(ctx, { ...pass, stageEvidence: missingArtifact }, change, fact("pass")),
      ).rejects.toMatchObject(code("rejected"));
      expect(await readStageOutputs(ctx, itemId)).toStrictEqual([]);
      const save = () => recordItemTransition(ctx, pass, change, fact("pass"));
      const receipt = await save();
      expect(await save()).toStrictEqual(receipt);
      const changed = { ...stageEvidence, outputs: [{ outputId: "code", outputRef: "proof" }] };
      await expect(
        recordItemTransition(ctx, { ...pass, stageEvidence: changed }, change, fact("pass")),
      ).rejects.toThrow(/IDEMPOTENCY_CONFLICT/);
      await expect(
        recordItemTransition(
          ctx,
          { ...pass, effectSeq: 5, stageEvidence: changed },
          { ...change, expectedRevision: 4 },
          fact("overwrite"),
        ),
      ).rejects.toThrow(/IDEMPOTENCY_CONFLICT/);
      expect(await readStageOutputs(ctx, itemId)).toStrictEqual([
        { outputId: "code", outputRef, traversalId: "build1", headRevision: "head" },
      ]);
      expect<unknown>((await rebuildFromLedger(ctx)).get(itemId)?.outputs).toStrictEqual(
        await readStageOutputs(ctx, itemId),
      );
      const rework = { ...start, fromState: "running", toState: "running", effectSeq: 5 } as const;
      const next = { expectedRevision: 4, edge: change.edge, enter: { ...firstPass, traversalId: "build2" } };
      const before = await listPositions(ctx);
      await expect(recordItemTransition(ctx, rework, next, fact("pass"))).rejects.toThrow(/IDEMPOTENCY_CONFLICT/);
      expect(await listPositions(ctx)).toStrictEqual(before);
      if ((await readItem(ctx, itemId))?.revision !== 4) expect.unreachable();
      const roundFailure = {
        reason: "host_unreadable",
        count: 2,
        firstAt: "2026-01-01T00:00:00.000Z",
        latestAt: "2026-01-01T00:01:00.000Z",
      };
      await recordItemTransition(ctx, { ...rework, roundFailure }, next, fact("rework"));
      expect((await readItem(ctx, itemId))?.route.at(-1)).toMatchObject({ ...next.enter, roundFailure });
      expect(await readStageOutputs(ctx, itemId)).toStrictEqual([]);
      expect((await rebuildFromLedger(ctx)).get(itemId)?.outputs).toStrictEqual([]);
      await expect(
        recordItemTransition(ctx, { ...pass, effectSeq: 6 }, { expectedRevision: 5 }, fact("late")),
      ).rejects.toThrow(/STALE_TRAVERSAL/);
      await expect(
        recordItemTransition(
          ctx,
          { ...rework, effectSeq: 6 },
          { expectedRevision: 5, edge: change.edge },
          fact("extra"),
        ),
      ).rejects.toThrow(/EDGE_CAP_EXCEEDED/);
      await expect(
        recordItemTransition(
          ctx,
          { ...rework, effectSeq: 6 },
          { expectedRevision: 5, enter: firstPass },
          fact("reuse"),
        ),
      ).rejects.toThrow(/Invalid traversal/);
      await expect(
        recordItemTransition(
          ctx,
          { ...rework, effectSeq: 6 },
          { expectedRevision: 5, edge: { edgeId: "repeat" } },
          fact("extra"),
        ),
      ).rejects.toThrow(/Missing edge cap/);
      // Append out of key order and shadow only one of the first stage's outputs.
      const earlier = "alpha";
      if (!validateItemId(earlier)) expect.unreachable();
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
      expect((await readItem(ctx, itemId))?.route.at(-1)).not.toHaveProperty("roundFailure");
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
      expect(await readStageOutputs(ctx, itemId)).toStrictEqual([
        { outputId: "code", outputRef: proof, traversalId: "verify1", headRevision: "verified-head" },
        { outputId: "report", outputRef, traversalId: "build2", headRevision: null },
      ]);
      // One writer in order needs no expected revision. The wait for CI ends with the next record, the reason stays.
      const again = { stageId: "build", traversalId: "build3" };
      const move = (effectSeq: number, change: Partial<TransitionRecordRequest>, eventId = `move-${effectSeq}`) =>
        recordItemTransition(ctx, { ...rework, effectSeq, ...change }, {}, fact(eventId));
      if ((await move(8, { enteredStage: again })).revision !== 8) expect.unreachable();
      const ciWaitUntil = "2030-01-01T00:00:00.000Z";
      await move(9, { ciWaitUntil });
      const waiting = await readWork(ctx, itemId);
      if (!waiting) expect.unreachable();
      expect(waiting.traversal).toStrictEqual({ ...again, traversalSeq: 4 });
      expect([waiting.item?.ciWaitUntil, waiting.item?.endReason]).toStrictEqual([ciWaitUntil, null]);
      movedAt.set(projectId, waiting.movedAt);
      const end = () => move(10, { toState: "failed", reasonRef: "ci_failed" });
      expect(await end()).toStrictEqual(await end());
      await move(11, { fromState: "failed", toState: "failed" }, `last-${projectId}`);
      const over = (await readWork(ctx, itemId))?.item;
      expect([over?.status, over?.ciWaitUntil, over?.endReason, over?.revision]).toStrictEqual([
        "failed",
        null,
        "ci_failed",
        11,
      ]);
      await expect(move(12, {})).rejects.toThrow(/STALE_ITEM/);
      const rebuilt = await rebuildFromLedger(ctx);
      if (rebuilt.size !== 3) expect.unreachable();
      for (const [id, { item, outputs }] of rebuilt) {
        expect(await readStageOutputs(ctx, id)).toStrictEqual(outputs);
        expect(await readItem(ctx, id)).toStrictEqual(item);
      }
    }
    const app = await login("factory_app");
    deferLiveCleanup(() => app.end());
    // Both projects have a "move-9". Each gets the time of its own, and none for a fact that only the other one has.
    const admin = await login("factory_migrator");
    deferLiveCleanup(() => admin.end());
    const own = async (projectId: string) => {
      await admin.query(`set app.project_id='${projectId}'`);
      const { rows } = await admin.query(
        "select committed_at from public.fact_feed where project_id=$1 and event_id='move-9'",
        [projectId],
      );
      return rows[0]?.committed_at;
    };
    expect<unknown>([...movedAt]).toStrictEqual([
      [p1, await own(p1)],
      [p2, await own(p2)],
    ]);
    expect(movedAt.get(p1)).not.toStrictEqual(movedAt.get(p2));
    const known = async (eventId: string) =>
      (await app.query("select public.fact_recorded_at($1) as at", [eventId])).rows[0]?.at;
    await app.query(`set app.project_id='${p1}'`);
    if (!((await known(`last-${p1}`)) instanceof Date)) expect.unreachable();
    expect(await known(`last-${p2}`)).toBe(null);
    await expect(app.query("update public.stage_outputs set output_ref='proof'")).rejects.toMatchObject({
      code: "42501",
    });
    await expect(app.query("delete from public.stage_outputs")).rejects.toMatchObject({ code: "42501" });
    expect(
      (await app.query("select output_ref from public.stage_outputs where traversal_id='build1'")).rows,
    ).toStrictEqual([{ output_ref: "localA" }]);
  });

  // The losing writer must leave no fact, link or revision, even when each proposal alone is valid.
  it("item writers serialize revisions and reject wait cycles", async () => {
    const { db } = await repositories();
    const scope = await db.resolveScope(worker, p1);
    if (!scope.ok) expect.unreachable();
    const ctx = scope.value;
    type Id = ItemLink["sourceItemId"];
    function item(id: string) {
      if (!validateItemId(id)) expect.unreachable();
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
    deferLiveCleanup(() => app.end());
    await app.query(`set app.project_id='${p1}'`);
    await (async () => {
      await expect(
        app.query("insert into public.item_links values ($1,'wait-a','wait-a','blocks','cause')", [p1]),
      ).rejects.toMatchObject({ code: "23514" });
    })();
    const before = await listPositions(ctx);
    await expect(write(a, 2, [d, c])).rejects.toThrow(/wait_cycle/);
    expect(await listPositions(ctx)).toStrictEqual(before);
    expect((await readItem(ctx, a))?.links).toStrictEqual([]);
    const observer = await login("factory");
    deferLiveCleanup(() => observer.end());
    const race = async (left: () => Promise<unknown>, right: () => Promise<unknown>, reason: RegExp) => {
      // Release only after both writers have reached the same lock, before either can read the graph.
      await app.query("begin");
      await app.query("select public.lock_labels()");
      const pending = Promise.allSettled([left(), right()]);
      let blocked = 0;
      try {
        const deadline = Date.now() + 30_000;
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
      if (blocked !== 2) expect.unreachable();
      if (results.filter((r) => r.status === "fulfilled").length !== 1) expect.unreachable();
      for (const r of results) if (r.status === "rejected") expect(String(r.reason)).toMatch(reason);
    };
    await race(
      () => write(a, 2, [d]),
      () => write(d, 2, [a]),
      /wait_cycle/,
    );
    const incoming = async (id: Id) => (await readItem(ctx, id))?.links.length ?? 0;
    if ((await incoming(a)) + (await incoming(d)) !== 1) expect.unreachable();
    await race(
      () => write(b, 2),
      () => write(b, 3),
      /STALE_ITEM/,
    );
    if ((await readItem(ctx, b))?.revision !== 2) expect.unreachable();
    expect((await listPositions(ctx)).length).toBe(before.length + 2);
  });

  // A human actor alone cannot prove a channel. Identical item and citation keys must never widen a listing.
  it("owner citations require the authenticated channel and list only local rows", async () => {
    const { db, owner } = await repositories();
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
    if (!validateItemId(itemId)) expect.unreachable();
    for (const projectId of [p1, p2]) {
      const scope = await db.resolveScope(client, projectId);
      const unverified = await db.resolveScope(human, projectId);
      const service = await db.resolveScope(worker, projectId);
      if (!(scope.ok && unverified.ok && service.ok)) expect.unreachable();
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
      await expect(write(scope.value, { ...citation, projectId: projectId === p1 ? p2 : p1 })).rejects.toThrow(
        /Invalid citation authority/,
      );
      await expect(write(unverified.value)).rejects.toThrow(/Invalid citation authority/);
      await expect(write(service.value, { ...citation, actor: worker })).rejects.toThrow(/Invalid citation authority/);
      await expect(write(scope.value, { ...citation, channel: "web" })).rejects.toThrow(/Invalid citation authority/);
      await expect(write(scope.value, { ...citation, kind: "quoted_third_party" })).rejects.toThrow(
        /Invalid citation evidence/,
      );
      await expect(write(scope.value, { ...citation, text: "changed" })).rejects.toThrow(/Invalid citation evidence/);
      expect(await write(scope.value)).toBe("owner");
      expect(await write(scope.value)).toBe("owner");
      await expect(
        recordCitation(
          scope.value,
          identity("cite", 2),
          { ...citation, text: "changed", textDigest: digestBytes(Buffer.from("changed")) },
          source,
        ),
      ).rejects.toThrow(/IDEMPOTENCY_CONFLICT/);
      if (projectId === p2)
        await recordCitation(scope.value, identity("cite", 3), { ...citation, citationId: "second" }, source);
    }
    for (const project of [p1, p2]) {
      const scope = await db.resolveScope(client, project);
      if (!scope.ok) expect.unreachable();
      const rows = await listCitations(scope.value, itemId);
      expect(rows.length).toBe(project === p1 ? 1 : 2);
      if (!rows.every((c) => c.projectId === project && c.text === (project === p1 ? "First\r\nline" : "Second")))
        expect.unreachable();
      expect(await listCitations(scope.value, "missing")).toStrictEqual([]);
    }
    const reserved = await db.resolveScope(client, "_instance");
    if (!reserved.ok) expect.unreachable();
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
    expect(
      await recordCitation(reserved.value, identity("cite"), quote, {
        ...observation.provenance,
        producer: human,
        provenanceId: "quote",
      }),
    ).toBe(quote.citationId);
    expect(await listCitations(reserved.value, itemId)).toStrictEqual([quote]);
    const app = await login("factory_app");
    deferLiveCleanup(() => app.end());
    await expect(app.query("select count(*) from public.citations")).rejects.toMatchObject({ code: "42501" });
  });

  // Approvals and effects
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
  async function desk(name: string) {
    const { db, owner } = await repositories();
    const client = proofChannels(name);
    await enrol(owner, client.actor, [
      [p1, "owner"],
      [p2, "owner"],
      [instance, "owner"],
    ]);
    async function context(project: string, principal = client) {
      const scope = await db.resolveScope(principal, project);
      if (!scope.ok) expect.unreachable();
      return scope.value;
    }
    return { owner, client, context };
  }
  function command(value: string) {
    if (!C.validateCommandId(value)) expect.unreachable();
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

  it("complete publications of one item give the broker its bodies in newest approval order", async () => {
    const { owner, ctx, other } = await freshProjects("publications");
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
        { private: id, approvalId: id },
      ]);
      await owner.query(
        `insert into public.approvals(project_id,approval_id,item_id,scope,binding_digest,state,opened_at,changed_at)
       values ($1,$2,$3,$4,'binding','consumed',$5,$5)`,
        [projectId, id, itemId, { steps: [{ operationKey: id }, { operationKey: id }] }, at],
      );
    }
    expect(await readTogether(ctx, (read) => read.publications(item))).toStrictEqual([
      { openedAt: 20, body: { private: "second", approvalId: "second" } },
      { openedAt: 10, body: { private: "first", approvalId: "first" } },
    ]);
    expect(await readTogether(other, (read) => read.publications(item))).toStrictEqual([]);
  });

  // Waiters survive replacement. A second successor, wrong item, altered scope and changed receipt must all fail.
  it("approval waiters and successors stay with one item and project", async () => {
    const { client, context } = await desk("waiter");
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
    await expect(
      write(async ({ area }) => {
        await area.open({ scope, waiter: run, bindingDigest, bundle: { operationKey, items: [], labels: clear } });
        return { result: true };
      }),
    ).rejects.toThrow(/invalid_request: approval/);
    await expect(open(altered, run)).rejects.toThrow(/invalid_request: approval/);
    await expect(open({ ...scope, scopeDigest: digest("substitution") }, run)).rejects.toThrow(
      /invalid_request: approval/,
    );
    await expect(open(scope, { ...run, assignmentId: "" })).rejects.toThrow(/invalid_request: approval waiter/);
    await open(scope, run);
    expect(await readApproval(await context(p2), "old")).toBe(null);
    expect((await readApproval(ctx, "old"))?.waiter).toStrictEqual(run);
    await expect(open(gateScope("new"), itemWait, "old")).rejects.toThrow(/approval_conflict/);
    const pendingOld = await readApproval(ctx, "old");
    if (pendingOld?.voidedAt !== null) expect.unreachable();
    await write(async ({ area }) => ({ result: await area.close("old", "digest_changed") }));
    // The owner can later see why and when the question went away.
    const voided = await readApproval(ctx, "old");
    if (!(voided?.state.tag === "voided" && voided.voidedAt !== null)) expect.unreachable();
    if (voided.state.cause !== "digest_changed") expect.unreachable();
    if (!(Math.abs(voided.voidedAt - Date.now()) < 60_000)) expect.unreachable();
    await expect(open(gateScope("new"), { ...itemWait, itemId: "other" }, "old")).rejects.toThrow(/approval_conflict/);
    await open(gateScope("new"), itemWait, "old");
    await expect(open(gateScope("fork"), itemWait, "old")).rejects.toThrow(/approval_conflict/);
    if ((await readApproval(ctx, "old"))?.successorApprovalId !== "new") expect.unreachable();
    if ((await readApproval(ctx, "new"))?.previousApprovalId !== "old") expect.unreachable();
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
    await expect(release({ ...receipt, audience: digest("other") })).rejects.toThrow(
      /invalid_request: release receipt/,
    );
    await release(receipt);
    await expect(release({ ...receipt, sourceLabels: clear })).rejects.toThrow(TransactionError);
    expect(await readReleaseReceipt(ctx, "copy")).toStrictEqual(receipt);
    expect(await readReleaseReceipt(await context(p2), "copy")).toBe(null);
  });

  // Only a matching answer before expiry can win, including while another answer or withdrawal is in flight.
  it("one owner session may spend a matching approval proof once before expiry", async () => {
    const { client, owner, context } = await desk("proof-owner");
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
    await expect(
      write(async ({ area }) => ({ result: await area.issue("bad", { ...subject, expectedDigest: digest("wrong") }) })),
    ).rejects.toThrow(/digest_mismatch: challenge subject/);
    await write(issue);
    const other = proofChannels("different-owner");
    await enrol(owner, other.actor, [[p1, "owner"]]);
    await expect(deskWrite(await context(p1, other), other)(approve)).rejects.toThrow(/challenge_closed/);
    const secondSession = proofChannels("proof-owner", "second-session");
    await expect(deskWrite(await context(p1, secondSession), secondSession)(approve)).rejects.toThrow(
      /challenge_closed/,
    );
    await expect(write(approve, secondSession)).rejects.toThrow(/challenge_closed/);
    const { stepUpEvidenceRef, ...plain } = response;
    expect(stepUpEvidenceRef).toBe(proof.challengeId);
    await expect(write(async ({ area }) => ({ result: await area.decide(plain, true) }))).rejects.toThrow(
      /step_up_required/,
    );
    await expect(
      write(async ({ area }) => ({
        result: await area.decide(response, true, { ...proof, aggregateDigest: digest("other") }),
      })),
    ).rejects.toThrow(/invalid_input/);
    await expect(write(async ({ area }) => ({ result: await area.decide(response, false, proof) }))).rejects.toThrow(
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
    await expect(write(async ({ area }) => ({ result: await area.decide(asked.response, true, yes) }))).rejects.toThrow(
      /invalid_input/,
    );
    if ((await readApproval(ctx, "action"))?.state.tag !== "pending") expect.unreachable();
    await write(asked.approve);
    const race = await Promise.allSettled([write(approve), write(approve)]);
    if (race.filter((r) => r.status === "fulfilled").length !== 1) expect.unreachable();
    if ((await readApproval(ctx, "consent"))?.state.tag !== "approved") expect.unreachable();
    await expect(write(approve)).rejects.toThrow(/invalid_transition/);
    const late = gateScope("late");
    await open(late);
    await write(proofFor(late).issue);
    await owner.query("begin");
    await owner.query(`set local app.project_id='${p1}'`);
    await owner.query(
      "update public.step_up_challenges set issued_at=issued_at-300000,expires_at=expires_at-300000 where challenge_id='challenge-late'",
    );
    await owner.query("commit");
    await expect(write(proofFor(late).approve)).rejects.toThrow(/challenge_expired/);
    await write(async ({ area }) => ({ result: await area.close("late", "revoked") }));
    await expect(write(proofFor(late).approve)).rejects.toThrow(/late_answer/);
    if ((await readApproval(ctx, "late"))?.state.tag !== "voided") expect.unreachable();
  });

  // Why: whoever forgets to ask who calls must still not let a chat answer. A program's same yes counts, so only the kind
  // of login makes the difference. What the owner merely takes part in is no chat's business either.
  it("storage refuses a chat every write on an approval and a direction, and lists only what the owner owns", async () => {
    const { client, owner, context } = await desk("chat-owner");
    const { db } = await repositories();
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
      if (!opened.ok) expect.unreachable();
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
    await expect(deskWrite(await context(p1, member), member)(back)).rejects.toThrow(/ineligible_approver: return/);
    const chat = await as("chat");
    const writes: Write[] = [
      yes,
      async ({ area }) => ({ result: await area.decide({ ...answer, decision: "deny" }, false) }),
      back,
      async ({ area }) => ({ result: await area.close(approvalId, "revoked") }),
    ];
    for (const write of writes) await expect(chat.write(write)).rejects.toThrow(/invalid_request: approval$/);
    if ((await readApproval(ctx, approvalId))?.state.tag !== "pending") expect.unreachable();
    const program = await as("connector");
    await program.write(yes);
    if ((await readApproval(ctx, approvalId))?.state.tag !== "approved") expect.unreachable();
    await expect(
      chat.write(async ({ area }) => ({ result: await area.withdraw(approvalId, expectedDigest) })),
    ).rejects.toThrow(/invalid_request: approval$/);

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
    await expect((async () => session.submitDirection(chat.ctx, direction, 0))()).rejects.toThrow(
      /Owner login required/,
    );

    const listed = () => db.listProjects(chat.login, client.actor);
    expect((await listed()).toSorted()).toStrictEqual([p1, p2].toSorted());
    await owner.query(
      "update public.project_grants set grant_kind=$1 where principal_id=decode($2,'hex') and target_project_id=$3",
      [grants.member, key(client.actor), p2],
    );
    expect(await listed()).toStrictEqual([p1]);
    expect((await db.listProjects(client)).toSorted()).toStrictEqual([p1, p2].toSorted());
  });

  it("only the owner's login can answer a retro suggestion and its first answer stays", async () => {
    const { db, owner } = await repositories();
    const projectId = crypto.randomUUID();
    await owner.query("insert into public.projects values ($1,1,2,1)", [projectId]);
    await owner.query(`set app.project_id='${projectId}'`);
    const login = proofChannels("retro-owner");
    const member = proofChannels("retro-member");
    await enrol(owner, login.actor, [[projectId, "owner"]]);
    await enrol(owner, member.actor, [[projectId, "member"]]);
    const opened = await db.resolveScope(login, projectId);
    const memberContext = await db.resolveScope(member, projectId);
    if (!(opened.ok && memberContext.ok)) expect.unreachable();
    const ctx = opened.value;

    const itemId = "retro-for-answers";
    const resultDigest = digest("retro-report");
    await recordActivity(ctx, { ...activity, workflowId: itemId }, async ({ labelCursor }) => ({
      result: true,
      entries: [
        {
          ...observation,
          eventId: "retro-finished",
          aggregate: { kind: "item", id: itemId },
          body: { variant: "fact", statement: "Retro finished", factType: "saved", subjectId: itemId, evidence: [] },
          labelCursor: await labelCursor(),
        },
      ],
    }));
    await owner.query(
      `insert into public.items_projection values
       ($1,$2,'retro','delivered',0,'{}',null,'[{"stageId":"investigate","traversalId":"visit"}]',1,'retro-finished')`,
      [projectId, itemId],
    );
    await owner.query(
      `insert into public.run_fences values
       ($1,'retro-run',2,null,'attempt','stop',false,'{"tag":"completed","runId":"retro-run"}',2)`,
      [projectId],
    );
    await owner.query("insert into public.runs values ($1,'retro-run',$2,'visit','retro-assignment','provider',null)", [
      projectId,
      itemId,
    ]);
    await owner.query("insert into public.attempts values ($1,'retro-run',1,'attempt')", [projectId]);
    await owner.query(
      `insert into public.turns
       (project_id,assignment_id,logical_turn_seq,run_id,generation,attempt_id,lineage,reserved,checkpoint_id,checkpoint)
       values ($1,'retro-assignment',1,'retro-run',1,'attempt','[]',false,'retro-checkpoint',$2)`,
      [projectId, JSON.stringify({ resultDigest, disposition: { labels: marked } })],
    );

    const request = (name: string, choice: C.AnswerSuggestion["choice"], number = 1, report = resultDigest) => ({
      commandId: command(name),
      operationName: "AnswerSuggestion",
      target: itemId,
      preconditions: {},
      payload: { number, resultDigest: report, choice },
      originalSchemaId: "urn:factory:work:AnswerSuggestion:1",
      causation: observation.causation,
      servingBuild: "test",
    });
    const first = request("retro-first", "accept");
    await expect((async () => session.answerSuggestion(memberContext.value, first, 1))()).rejects.toThrow(
      /Owner login required/,
    );
    if (
      (await session.answerSuggestion(ctx, request("retro-missing", "accept", 2), 1)).decline?.code !==
      "invalid_request"
    )
      expect.unreachable();
    if (
      (await session.answerSuggestion(ctx, request("retro-wrong-report", "accept", 1, digest("other")), 1)).decline
        ?.code !== "stale_revision"
    )
      expect.unreachable();
    const applied = await session.answerSuggestion(ctx, first, 1);
    if (applied.disposition !== "applied") expect.unreachable();
    expect(await session.answerSuggestion(ctx, first, 1)).toStrictEqual(applied);
    if ((await session.answerSuggestion(ctx, request("retro-second", "decline"), 1)).decline?.code !== "stale_revision")
      expect.unreachable();
    const reports = await readTogether(ctx, (read) => read.retroReports(itemId));
    expect(reports.map(({ answers }) => answers)).toStrictEqual([
      [{ ...first.payload, answeredAt: Date.parse(applied.acceptedAt) }],
    ]);
  });

  // Fresh pools and connector instances must share the same replay set, attempt budget and lock deadline.
  it("step-up survives restart and refuses a regressing database clock", async () => {
    const { owner, client, context } = await desk("restart");
    const project = await context(p1);
    expect(() => stepUpStore(project)).toThrow(/Invalid step-up owner/);
    const restart = async () => {
      const db = openRepositories({ ...appConfig, max: 2, ready: { open: true } });
      const scope = await db.resolveScope(client, "_instance");
      if (!scope.ok) expect.unreachable();
      const options = stepUpStore(scope.value);
      return { port: localProof(options), options, close: db.close };
    };
    // Fix both connector clocks at a published test vector. The store still checks database time on every call.
    let vectorTime = 1_111_111_109_000;
    const vectorClock = () => vectorTime;
    const before = await restart();
    const firstPort = localProof({ store: before.options.store, now: vectorClock, monotonicNow: vectorClock });
    const firstCode = await firstPort.challenge("vector", "review");
    if (!firstCode.ok) expect.unreachable();
    if (!(await firstPort.verify(firstCode.value, "081804", "review")).ok) expect.unreachable();
    const pending = await firstPort.challenge("other", "review");
    if (!pending.ok) expect.unreachable();
    await before.close();
    const fresh = await restart();
    const nextPort = localProof({ store: fresh.options.store, now: vectorClock, monotonicNow: vectorClock });
    expect(await nextPort.verify(pending.value, "081804", "review")).toStrictEqual({
      ok: false,
      error: { kind: "invalid_code", attemptsLeft: 4 },
    });
    vectorTime += 300_000;
    expect(await nextPort.verify(pending.value, "fixture-recovery-one", "review")).toStrictEqual({
      ok: false,
      error: { kind: "challenge_expired" },
    });
    await fresh.close();
    const one = await restart();
    const issued = await one.port.challenge("first", "review");
    if (!issued.ok) expect.unreachable();
    await one.close();
    const two = await restart();
    const answer = await two.port.verify(issued.value, "fixture-recovery-one", "review");
    if (!answer.ok) expect.unreachable();
    const other = await two.port.challenge("second", "review");
    if (!other.ok) expect.unreachable();
    expect(await two.port.verify(other.value, "", "review")).toStrictEqual({
      ok: false,
      error: { kind: "invalid_code", attemptsLeft: 4 },
    });
    await two.close();
    const three = await restart();
    expect(await three.port.verify(other.value, "fixture-recovery-one", "review")).toStrictEqual({
      ok: false,
      error: { kind: "invalid_code", attemptsLeft: 3 },
    });
    await expect(
      three.options.store.transact((state) => {
        state.failures = 0;
        throw new Error("interrupt");
      }),
    ).rejects.toThrow(/interrupt/);
    for (const attemptsLeft of [2, 1])
      expect(await three.port.verify(other.value, "", "review")).toStrictEqual({
        ok: false,
        error: { kind: "invalid_code", attemptsLeft },
      });
    const locked = await three.port.verify(other.value, "", "review");
    if (!(!locked.ok && locked.error.kind === "locked" && locked.error.notifyOwner)) expect.unreachable();
    await three.close();
    const four = await restart();
    deferLiveCleanup(() => four.close());
    expect(await four.port.challenge("third", "review")).toStrictEqual({
      ok: false,
      error: { ...locked.error, notifyOwner: false },
    });
    const app = await login("factory_app");
    deferLiveCleanup(() => app.end());
    await owner.query(`set app.project_id='${instance}'`);
    const stored = async (who: ActorRef) =>
      (
        await owner.query("select xmin,high_water,snapshot from public.step_up_store where owner_id=decode($1,'hex')", [
          key(who),
        ])
      ).rows[0];
    // A health check on the database clock writes nothing, so a wrong reading during one cannot stay behind.
    const settled = await stored(client.actor);
    if ((await four.port.health()).status !== "ok") expect.unreachable();
    expect(await stored(client.actor)).toStrictEqual(settled);
    const spare = proofChannels("restart-spare");
    await enrol(owner, spare.actor, [[instance, "owner"]]);
    const spareDb = openRepositories({ ...appConfig, max: 2, ready: { open: true } });
    deferLiveCleanup(() => spareDb.close());
    const spareScope = await spareDb.resolveScope(spare, "_instance");
    if (!spareScope.ok) expect.unreachable();
    const sparePort = localProof(stepUpStore(spareScope.value));
    if ((await sparePort.health()).status !== "ok") expect.unreachable();
    expect(await stored(spare.actor)).toBe(undefined);
    const spend = async () => {
      const opened = await sparePort.challenge("spare", "review");
      if (!opened.ok) expect.unreachable();
      return sparePort.verify(opened.value, "fixture-recovery-one", "review");
    };
    if (!(await spend()).ok) expect.unreachable();

    // As if both owners had used step-up while the clock was an hour ahead.
    const jump = `update public.step_up_store set high_water=high_water+3600000,snapshot=snapshot||jsonb_build_object(
    'lastWall',(snapshot->>'lastWall')::bigint+3600000,'lastTick',(snapshot->>'lastTick')::bigint+3600000,
    'unlockTick',case when snapshot->>'unlockTick'='0' then 0 else (snapshot->>'unlockTick')::bigint+3600000 end)
    where owner_id=decode($1,'hex')`;
    for (const who of [client.actor, spare.actor]) await owner.query(jump, [key(who)]);
    if ((await four.port.health()).status !== "unavailable") expect.unreachable();
    expect(await four.port.challenge("third", "review")).toStrictEqual({ ok: false, error: { kind: "unavailable" } });
    expect(await four.port.verify(other.value, "", "review")).toStrictEqual({
      ok: false,
      error: { kind: "unavailable" },
    });
    // The way out is the database owner's alone. It keeps the lock and the used codes, and works only after a jump.
    const rebase = "select public.rebase_step_up(decode($1,'hex')) as done";
    await expect(app.query(rebase, [key(client.actor)])).rejects.toMatchObject({ code: "42501" });
    for (const who of [client.actor, spare.actor]) {
      if ((await owner.query(rebase, [key(who)])).rows[0]?.done !== true) expect.unreachable();
      if ((await owner.query(rebase, [key(who)])).rows[0]?.done !== false) expect.unreachable();
    }
    const still = await four.port.challenge("third", "review");
    if (!(!still.ok && still.error.kind === "locked")) expect.unreachable();
    expect(await spend()).toStrictEqual({ ok: false, error: { kind: "invalid_code", attemptsLeft: 4 } });
    await expect(app.query("select snapshot from public.step_up_store")).rejects.toMatchObject({ code: "42501" });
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
        const deadline = Date.now() + 30_000;
        while ((await owner.query(waiting)).rows[0]?.n !== running.length)
          if (!(Date.now() < deadline)) expect.unreachable("a racing call did not reach the lock");
      }
    } finally {
      await owner.query("commit");
    }
    return Promise.all(running);
  }

  // A row locked after the labels, or a second approval, could deadlock. A withdrawal must beat a simultaneous answer.
  it("approval storage locks in one order and lets one of two racing decisions win", async () => {
    const { client, owner, context } = await desk("race-owner");
    const ctx = await context(p1);
    const write = deskWrite(ctx, client);
    const open = (approvalId: string) =>
      write(async ({ area }) => {
        await area.open({ scope: gateScope(approvalId), waiter: waitOf(approvalId), bindingDigest });
        return { result: true };
      });
    for (const id of ["order-one", "order-two", "race-close", "race-answer"]) await open(id);
    const order = (error: unknown) => error instanceof StorageRefusal && error.final && error.code === "lock_order";
    await expect(
      write(async ({ area, labelCursor }) => {
        await labelCursor();
        return { result: await area.close("order-one", "revoked") };
      }),
    ).rejects.toMatchObject(order);
    await expect(
      write(async ({ area }) => {
        await area.close("order-two", "revoked");
        return { result: await area.close("order-one", "revoked") };
      }),
    ).rejects.toMatchObject(order);
    if ((await readApproval(ctx, "order-two"))?.state.tag !== "pending") expect.unreachable();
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
      if (!first?.ok) expect.unreachable();
      if (withdrawFirst) if (!(!second?.ok && second?.error instanceof StorageRefusal)) expect.unreachable();
      if (withdrawFirst && !second?.ok) expect(String(second?.error)).toMatch(/late_answer/);
      const saved = await readApproval(ctx, id);
      if (!(saved?.state.tag === "voided" && saved.state.cause === "revoked")) expect.unreachable();
      if ((saved.approver === null) !== withdrawFirst) expect.unreachable();
    }
  });

  // A return and a move must queue on the labels before taking the item. Neither caller should have to retry.
  it("a return and an item's move take turns without a deadlock", async () => {
    const { client, owner, context } = await desk("stuck-owner");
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
      if (!validateItemId(itemId)) expect.unreachable();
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
      expect(tries, name).toBe(1);
      if (!moved?.ok) expect.unreachable(name);
      expect(returned?.ok, name).toBe(answer === "denied");
      if (returned && !returned.ok) expect(String(returned.error)).toMatch(/stale_revision/);
      if ((await readItem(ctx, itemId))?.status !== toState) expect.unreachable();
      if ((await readApproval(ctx, name))?.state.tag !== answer) expect.unreachable();
      const { rows } = await owner.query("select from public.ship_records where kind='sent_back' and subject_id=$1", [
        itemId,
      ]);
      expect(rows.length, name).toBe(answer === "denied" ? 1 : 0);
    }
  });

  // The suite supplies its own deterministic clocks while all credential state goes through PostgreSQL.
  let conformanceOwner = 0;
  let conformanceDb: ReturnType<typeof openRepositories> | undefined;
  afterAll(() => conformanceDb?.close());
  if (!loadOnly)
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
      if (!scope.ok) expect.unreachable();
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
    if (!validateItemId(itemId)) expect.unreachable();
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
    if (!result.ok) expect.unreachable();
    const steps = scope.steps.map(({ stepScopeDigest, maximumInvocations, evidenceDigest, ...step }) => ({
      facts: { ...step, artifactRevision: "revision", observedAt: now },
    }));
    return { operationId: "operation", proposal, bindingDigest, steps, plan: result.value, attempts: [] };
  }
  function moveProof(op: ProofOperation, stepId: string, event: ProofEvent) {
    const next = effectMachines.applyStepEvent(op.plan, stepId, event);
    if (!next.ok) expect.unreachable();
    op.plan = next.value.plan;
  }

  // Independent connections contend for one step, release on definite failure and retain uncertain calls.
  it("approval reservations serialize per step and settle only on definite results", async () => {
    const { client, owner, context } = await desk("broker-owner");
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
      if (!saved) expect.unreachable();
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
    expect((await readEffect(foreign, "operation"))?.proposal.inputDigest).toBe(digest(p2));
    const changed = proposed(p1, scope);
    changed.proposal.inputDigest = digest("different");
    changed.plan = { ...changed.plan, inputDigest: changed.proposal.inputDigest };
    await expect(start(ctx, changed)).rejects.toThrow(/IDEMPOTENCY_CONFLICT/);
    const newCommand = proposed(p1, scope);
    newCommand.proposal.commandId = command("new-command");
    await start(ctx, newCommand);
    const conflict = proposed(p1, scope);
    conflict.operationId = "other";
    conflict.proposal.operationKey = "other";
    conflict.plan = { ...conflict.plan, operationKey: "other" };
    for (const step of conflict.steps) step.facts.operationKey = "other";
    await expect(start(ctx, conflict)).rejects.toThrow(/IDEMPOTENCY_CONFLICT/);
    expect(await readEffect(ctx, "other")).toBe(null);
    const refresh = proposed(p1, scope);
    for (const step of refresh.steps) step.facts.headIncludesBase = true;
    await start(ctx, refresh);
    expect((await readEffect(ctx, "operation"))?.steps).toStrictEqual(refresh.steps.map((s) => s.facts));
    await write(async ({ area }) => {
      await area.open({ scope, waiter: waitOf(scope.approvalId), bindingDigest });
      return { result: true };
    });
    const at = await write(issue);
    if (!(typeof at === "number")) expect.unreachable();
    function dispatchTime(n: number): n is import("@acharapakha/factory-contracts/kernel").Instant {
      return Number.isSafeInteger(n);
    }
    if (!dispatchTime(at)) expect.unreachable();
    type Draft = Parameters<typeof effectTransaction<ProofOperation, void>>[3];
    type Locked = NonNullable<Awaited<ReturnType<Parameters<Draft>[0]["lockApproval"]>>>;
    const change = (work: (op: ProofOperation, grant: Locked) => void, project = ctx) =>
      effectTransaction(project, "operation", decode, async (tx) => {
        const grant = await tx.lockApproval(approvalId);
        if (!(tx.operation && grant)) expect.unreachable();
        work(tx.operation, grant);
        known.push(structuredClone(tx.operation));
      });
    let attempt = 0;
    const reserve = (stepId: string, substitute = false, project = ctx) =>
      change((op, grant) => {
        const step = scope.steps.find((s) => s.stepId === stepId);
        if (!step) expect.unreachable();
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
        if (!row) expect.unreachable();
        row.state = used ? "consumed" : "released";
        moveProof(op, stepId, used ? { type: "call_succeeded" } : { type: "call_failed_definitely" });
        if (used) {
          const result = approvalPolicy.approval(grant.state, { type: "step_consumed", rows: grant.rows });
          if (!result.ok) expect.unreachable();
          grant.state = result.value.state;
        }
      });
    await expect(reserve("first")).rejects.toThrow(/invocation_conflict/);
    await write(approve);
    await expect(reserve("first", true)).rejects.toThrow(/missing fresh reservation/);
    const race = await Promise.allSettled([reserve("first"), reserve("first")]);
    if (race.filter((r) => r.status === "fulfilled").length !== 1) expect.unreachable();
    if (!race.some((r) => r.status === "rejected" && r.reason.message === "at_limit")) expect.unreachable();
    await expect(
      change((op) => {
        op.bindingDigest = digest("stale");
      }),
    ).rejects.toThrow(/operation_already_started/);
    await settle("first", false);
    const otherWrite = (id: string) => effectTransaction(ctx, id, decode, (tx) => tx.otherWrite());
    expect(await otherWrite("another")).toBe(false);
    await Promise.all([reserve("first"), reserve("second")]);
    expect([await otherWrite("another"), await otherWrite("operation")]).toStrictEqual([true, false]);
    await expect(
      change((_, grant) => {
        grant.state = { tag: "consumed", scope };
      }),
    ).rejects.toThrow(/approval_incomplete/);
    await settle("first", true);
    if ((await readApproval(ctx, approvalId))?.state.tag !== "approved") expect.unreachable();
    await expect(reserve("first")).rejects.toThrow(/at_limit/);
    await expect(
      change((_, grant) => {
        for (const r of grant.rows) if (r.state === "consumed") r.state = "released";
      }),
    ).rejects.toThrow(/invocation_conflict/);
    await change((op) => moveProof(op, "second", { type: "call_ambiguous" }));
    await expect(
      change((_, grant) => {
        for (const r of grant.rows) if (r.state === "reserved") r.state = "released";
      }),
    ).rejects.toThrow(/invocation_conflict/);
    await expect(reserve("second")).rejects.toThrow(/at_limit/);
    await change((op, grant) => {
      moveProof(op, "second", { type: "reconcile_started" });
      moveProof(op, "second", { type: "probe_present_matching" });
      for (const r of grant.rows) r.state = "consumed";
      const consumed = approvalPolicy.approval(grant.state, { type: "step_consumed", rows: grant.rows });
      if (!consumed.ok) expect.unreachable();
      grant.state = consumed.value.state;
    });
    if ((await readApproval(ctx, approvalId))?.state.tag !== "consumed") expect.unreachable();
    await expect(reserve("second")).rejects.toThrow(/at_limit/);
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
      if (!row) expect.unreachable();
      row.state = "released";
    }, foreign);
    await change((_, grant) => expect(grant.rows.map((r) => r.state)).toStrictEqual(["released"]), foreign);
    if ((await readEffect(foreign, { operationKey }))?.state !== "refused") expect.unreachable();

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
      const [first, second] = await raceAtDesk(
        owner,
        project,
        approvalId,
        withdrawFirst ? [close, take] : [take, close],
      );
      if (!first?.ok) expect.unreachable();
      if (withdrawFirst) {
        if (!(!second?.ok && /invocation_conflict/.test(String(second?.error)))) expect.unreachable();
      } else if (!second?.ok) expect.unreachable();
      await change((_, grant) => {
        if (grant.state.tag !== "voided") expect.unreachable();
        expect(grant.rows.map((row) => row.state)).toStrictEqual(withdrawFirst ? [] : ["reserved"]);
      }, racing);
    }
    expect(await readEffect(ctx, { operationKey: "missing" })).toBe(null);
    const app = await login("factory_app");
    deferLiveCleanup(() => app.end());
    await expect(app.query("update public.step_invocations set state='released'")).rejects.toMatchObject({
      code: "42501",
    });
  });

  // A resolver may read only on the operation's own transaction. The gate must not mix two commits in one assessment.
  it("reads inside an effect transaction and in one snapshot see one state", async () => {
    const { client, context } = await desk("read-owner");
    const ctx = await context(p1);
    const write = deskWrite(ctx, client);
    const refuse = () => expect.unreachable("no operation is stored");
    const inside = <T>(work: (read: Reads) => Promise<T>) =>
      effectTransaction(ctx, "read-only", refuse, (d) => work(d.read));
    const [known] = await readLedger(ctx, 0, 1);
    expect(
      await inside(async (read) => [
        await read.item("missing"),
        await read.stageOutputs("missing"),
        await read.settingsLayer({ layer: "project", subjectId: p1 }),
        (await read.ledger(0, 1))[0],
      ]),
    ).toStrictEqual([null, [], (await readSettingsLayer(ctx, { layer: "project", subjectId: p1 })) ?? null, known]);
    await expect(inside(() => readLedger(ctx, 0, 1))).rejects.toMatchObject(code("rejected"));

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
    expect(seen).toStrictEqual(["pending", "pending"]);
    if ((await readApproval(ctx, "snapshot"))?.state.tag !== "voided") expect.unreachable();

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
    expect(pinned).toStrictEqual(["pending", "pending"]);
    const keep = (body: string) => keepShipRecord(ctx, "plan", "raced", async () => ({ body }));
    const loser = await keepShipRecord(ctx, "plan", "raced", async () => {
      await outside(() => keep("first"));
      return { body: "second" };
    });
    expect([loser, await keep("third")]).toStrictEqual(["first", "first"]);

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
      await expect(readTogether<unknown>(ctx, bad), String(bad)).rejects.toMatchObject(invalid);
    for (const body of ["nul\0", undefined])
      await expect(keepShipRecord(ctx, "plan", "bad", async () => ({ body }))).rejects.toMatchObject(invalid);

    // Losing the connection is an outage. A caller that took it for a lasting refusal would give up the operation.
    const root = await login("factory");
    deferLiveCleanup(() => root.end());
    const lost = inside(async (read) => {
      await outside(() =>
        root.query(
          "select pg_terminate_backend(pid) from pg_stat_activity where usename='factory_app' and state='idle in transaction'",
        ),
      );
      return read.item("missing");
    });
    await expect(lost).rejects.toThrow(
      expect.toSatisfy((e) => e instanceof StorageError && e.code === "unavailable" && !e.final),
    );
  });

  // Why: a join looks at its item and is stored a moment later. A cancel in between would leave a new commit with an item
  // that has ended. The caller tries again and then finds the end.
  it("a new commit is not stored for an item that changed after the look at it", async () => {
    const { owner, context } = await desk("join-owner");
    const ctx = await context(p1);
    await owner.query(`set app.project_id='${p1}'`);
    const headRevision = "e".repeat(40);
    const summary = {
      ...{ repository: "repo", baseRevision: "d".repeat(40), headRevision, truncated: false, commitCount: 1 },
      ...{ files: [], diffRef: "diff", diffDigest: digest("diff") },
      labels: { untrusted: false, sensitive: false, uSources: [], sSources: [] },
    };
    for (const [itemId, ends] of [
      ["join-ended", true],
      ["join-goes-on", false],
    ] as const) {
      await owner.query(
        `insert into public.items_projection values ($1,$2,'task','running',0,'{"variant":"stable"}','manifest','[]',1,'origin')`,
        [p1, itemId],
      );
      const stored = keepShipRecord(ctx, "joined", `join-${itemId}`, async (read) => {
        if ((await read.item(itemId))?.status !== "running") expect.unreachable();
        if (ends)
          await outside(() =>
            owner.query("update public.items_projection set status='cancelled' where item_id=$1", [itemId]),
          );
        return { body: "joined", subjectId: itemId, change: { itemId, summary } };
      });
      if (ends) await expect(stored).rejects.toMatchObject(code("conflict"));
      else expect(await stored).toBe("joined");
      const kept = await readTogether(ctx, async (read) => [
        await read.shipRecord("joined", `join-${itemId}`),
        (await read.changeSummary(itemId, headRevision))?.headRevision,
      ]);
      expect(kept[1]).toStrictEqual(ends ? undefined : headRevision);
      if ((kept[0] === null || kept[0] === undefined) !== ends) expect.unreachable();
    }
  });

  // A locked row, slow receiver or lost wake must leave other work claimable only in its own project.
  it("relay skips locks, polls missed wakes and fences expired claims", async () => {
    const { relayOnce } = await import("../src/index.ts");
    const { owner, db } = await repositories();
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
    if (!(scope.ok && other.ok)) expect.unreachable();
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
      decideItemEnd: () => "cancelled" as const,
      inspect: stillOpen,
      async publishWake(topic: string, event: string) {
        calls.push(topic, event);
      },
    };
    await expect(relayOnce({ ...ctx }, targets)).rejects.toMatchObject(code("not_found"));
    await expect(relayOnce(ctx, targets, 0)).rejects.toThrow(/Invalid relay lease/);
    await owner.query("begin");
    try {
      await owner.query("select id from public.outbox where kind=1 for update");
      const result = await relayOnce(ctx, {
        ...targets,
        async publishWake() {
          throw new Error("offline");
        },
      });
      if (result?.kind !== "wake") expect.unreachable();
      if (result?.state !== "pending") expect.unreachable();
      const [pending] = (
        await owner.query("select published_at,next_try>now() as deferred from public.outbox where kind=2")
      ).rows;
      expect(pending).toStrictEqual({ published_at: null, deferred: true });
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
      expect(await relayOnce(ctx, targets, 60000, "dispatch")).toBe(null);
      if ((await relayOnce(ctx, targets, 60000, "wake"))?.state !== "published") expect.unreachable();
      expect(await relayOnce(ctx, targets)).toBe(null);
      expect(calls).toStrictEqual(["cancel", "work.ready", "later"]);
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
      if (replacement?.state !== "delivered") expect.unreachable();
      if (replacement?.attempt !== 2) expect.unreachable();
      expect(calls).toStrictEqual(["cancel", "work.ready", "later", `checked:${id}`, "lost_claim"]);
      expect(await relayOnce(ctx, targets)).toBe(null);
      if ((await relayOnce(other.value, targets))?.state !== "published") expect.unreachable();
    } finally {
      release.resolve();
      await sending;
    }
  });

  // A poisoned dispatch must leave the poll set, and only a positive absence check allows a new send.
  it("relay isolates dead contracts and requires evidence before retrying", async () => {
    const { relayOnce, listRelayProblems } = await import("../src/index.ts");
    const { owner, db } = await repositories();
    const local = "40000000-0000-4000-8000-000000000003";
    const who = actor("relayContracts", "service");
    await owner.query("insert into public.projects values ($1,1,2,1)", [local]);
    await enrol(owner, who, [
      [local, "member"],
      [p2, "member"],
    ]);
    const scope = await db.resolveScope(who, local);
    const other = await db.resolveScope(who, p2);
    if (!(scope.ok && other.ok)) expect.unreachable();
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
      decideItemEnd: () => "cancelled" as const,
      inspect: stillOpen,
      async publishWake() {
        calls.push("wake");
      },
    };
    const failed = await relayOnce(ctx, targets);
    if (failed?.state !== "dead") expect.unreachable();
    expect(await listRelayProblems(ctx)).toStrictEqual([
      {
        id: failed.id,
        kind: "dispatch",
        state: "dead",
        outcome: "invalid_dispatch_contract",
        code: "invalid_dispatch_contract",
      },
    ]);
    // Other tests may have left work of the other project overdue.
    if (!(await listRelayProblems(other.value)).every(({ id }) => id !== failed.id)) expect.unreachable();
    expect(await relayOnce(ctx, targets)).toBe(null);
    expect(calls).toStrictEqual([]);
    await recordActivity(ctx, { ...activity, effectSeq: 2 }, async () => ({
      result: 1,
      intents: [{ ...dispatch, dedupeKey: "lost" }],
    }));
    const due = () =>
      owner.query("update public.outbox set next_try=now(),created_at=now()-interval '2 minutes' where state=1");
    if (
      (
        await relayOnce(ctx, {
          ...targets,
          async dispatch() {
            throw new Error("unavailable");
          },
        })
      )?.state !== "pending"
    )
      expect.unreachable();
    await due();
    const unknown = await relayOnce(ctx, {
      ...targets,
      async check() {
        throw new Error("lookup failed");
      },
    });
    if (unknown?.state !== "pending") expect.unreachable();
    if (unknown?.stale !== true) expect.unreachable();
    if (
      !(await listRelayProblems(ctx)).some(
        (r) => r.id === unknown.id && r.state === "pending" && r.code === "uncertain",
      )
    )
      expect.unreachable();
    expect(calls).toStrictEqual([]);
    await due();
    if ((await relayOnce(ctx, targets))?.state !== "delivered") expect.unreachable();
    expect(calls).toStrictEqual(["check", "send"]);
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
    if (expired?.state !== "lost_claim") expect.unreachable();
    if (
      (
        await relayOnce(ctx, {
          ...targets,
          async check() {
            return "route_mismatch";
          },
        })
      )?.state !== "dead"
    )
      expect.unreachable();
    if ((await listRelayProblems(ctx)).length !== 2) expect.unreachable();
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
    expect(calls).toStrictEqual(["check"]);
    if (closed?.state !== "dead") expect.unreachable();
    if (closed.outcome !== "target_rejected") expect.unreachable();
    if (closed.code !== "target_rejected") expect.unreachable();
    if (
      !(await listRelayProblems(ctx)).some(
        (r) => r.id === closed.id && r.code === closed.code && r.outcome === closed.outcome,
      )
    )
      expect.unreachable();
  });

  // A lost Update answer or a crash after the consumer commits must preserve its one result and receipt.
  it("relay recovers consumer results and commits receipts with delivery", async () => {
    const { relayOnce } = await import("../src/index.ts");
    const { commandKey } = await import("@acharapakha/factory-contracts/digest");
    const { validateCommandId } = await import("@acharapakha/factory-contracts");
    const { owner, db } = await repositories();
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
    if (!scope.ok) expect.unreachable();
    const ctx = scope.value;
    await owner.query(`set app.project_id='${local}'`);
    const projectId = ctx.projectId;
    const request = (commandId: string) => {
      if (!validateCommandId(commandId)) expect.unreachable();
      const key = commandKey({
        variant: "project",
        projectId,
        instanceId: who.instanceId,
        principalScopeId,
        commandId,
      });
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
      decideItemEnd: () => "cancelled" as const,
      inspect: stillOpen,
      async publishWake() {},
    };
    const bad = request("wrong");
    const malformed = { ...bad, payload: request("different").payload };
    await acceptCommand(ctx, malformed);
    const dead = await relayOnce(ctx, targets);
    if (dead?.state !== "dead") expect.unreachable();
    if (dead.code !== "invalid_request") expect.unreachable();
    expect((await acceptCommand(ctx, malformed)).decline?.code).toBe(dead.code);
    const aged = request("aged");
    await acceptCommand(ctx, aged);
    await owner.query("update public.outbox set created_at=now()-interval '1 day',attempt_count=2 where state=1");
    const expired = await relayOnce(ctx, targets);
    if (expired?.outcome !== "retry_exhausted") expect.unreachable();
    if (expired.code !== "unroutable") expect.unreachable();
    expect((await acceptCommand(ctx, aged)).decline?.code).toBe(expired.code);
    const accepted = request("accepted");
    const replay = () => acceptCommand(ctx, accepted);
    const original = await replay();
    if (original.disposition !== "accepted") expect.unreachable();
    const app = await login("factory_app");
    deferLiveCleanup(() => app.end());
    await app.query(`set app.project_id='${local}'`);
    await expect(app.query("update public.command_receipts set receipt='{}'")).rejects.toMatchObject({ code: "42501" });
    const settle = (state: string) =>
      app.query("select public.settle_receipt($1,$2,$3) as receipt", [
        accepted.payload.commandKey,
        state,
        { code: "unroutable", recovery: { variant: "none" } },
      ]);
    if ((await settle("replayed")).rows[0]?.receipt !== null) expect.unreachable();
    let effects = 0;
    const lost = await relayOnce(ctx, {
      ...targets,
      async dispatch() {
        effects++;
        return "uncertain";
      },
    });
    if (lost?.state !== "pending") expect.unreachable();
    if ((await replay()).disposition !== "accepted") expect.unreachable();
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
    if (recovered?.state !== "delivered") expect.unreachable();
    if (effects !== 1) expect.unreachable();
    const applied = await replay();
    if (applied.disposition !== "applied") expect.unreachable();
    expect(applied.resultingRef?.id).toBe(accepted.payload.commandKey);
    expect<unknown>(applied).toStrictEqual({ ...original, disposition: "applied", resultingRef: applied.resultingRef });
    if ((await settle("declined")).rows[0]?.receipt !== null) expect.unreachable();
    expect(await replay()).toStrictEqual(applied);
    const rejected = request("rejected");
    const decline = { code: "stale_revision", recovery: { variant: "none" } } as const;
    await acceptCommand(ctx, rejected);
    // Lose the entire completion transaction after the target has answered.
    const admin = await login("factory");
    deferLiveCleanup(() => admin.end());
    await admin.query("revoke execute on function public.settle_receipt(uuid,text,jsonb) from factory_app");
    try {
      await expect(
        relayOnce(ctx, {
          ...targets,
          async dispatch() {
            effects++;
            return { variant: "declined", decline };
          },
        }),
      ).rejects.toMatchObject(code("rejected"));
      if ((await acceptCommand(ctx, rejected)).disposition !== "accepted") expect.unreachable();
      if ((await owner.query("select from public.outbox where state=1 and claim_id is not null")).rowCount !== 1)
        expect.unreachable();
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
    if (retry?.state !== "delivered") expect.unreachable();
    expect<unknown>(effects).toBe(2);
    expect((await acceptCommand(ctx, rejected)).decline).toStrictEqual(decline);
    // A transport duplicate is not an authoritative command disposition.
    const duplicate = request("duplicate");
    await acceptCommand(ctx, duplicate);
    const acknowledged = await relayOnce(ctx, {
      ...targets,
      async dispatch() {
        return "duplicate";
      },
    });
    if (acknowledged?.state !== "pending") expect.unreachable();
    if ((await acceptCommand(ctx, duplicate)).disposition !== "accepted") expect.unreachable();
    await owner.query("update public.outbox set next_try=now(),created_at=now()-interval '1 day' where state=1");
    if ((await relayOnce(ctx, targets))?.state !== "dead") expect.unreachable();
    if ((await acceptCommand(ctx, duplicate)).decline?.code !== "unroutable") expect.unreachable();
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
    if (invalid?.state !== "dead") expect.unreachable();
    expect<unknown>((await acceptCommand(ctx, signal)).decline?.code).toBe(invalid.code);
    expect(await relayOnce(ctx, targets)).toBe(null);
  });

  // Why: an approval that outlives its item could still be answered, and a late step could use it.
  it("the end of a lost item withdraws its open approvals and signals nobody", async () => {
    const { owner, db } = await repositories();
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
    if (!scope.ok) expect.unreachable();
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
    if (accepted.disposition !== "accepted") expect.unreachable();
    const sent: string[] = [];
    const relay = () =>
      session.relayOnce(ctx, {
        check: async () => "absent",
        async dispatch({ contract, target }) {
          sent.push(target);
          return contract.includes("OwnerCommand") ? "target_not_found" : "delivered";
        },
        decideItemEnd: () => "cancelled" as const,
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
    expect(await relay()).toBe(null);
    await due("0");
    if ((await relay())?.state !== "delivered") expect.unreachable();
    // A writer that holds the item, as a late transition does, is not waited for.
    await owner.query("begin");
    await owner.query("select from public.items_projection where item_id='ticket' for update");
    const contended = await relay();
    await owner.query("commit");
    expect([contended?.state, contended?.code]).toStrictEqual(["pending", "uncertain"]);
    await due("0");
    if ((await relay())?.state !== "delivered") expect.unreachable();
    expect(sent).toStrictEqual(["before", "ticket", "ticket"]);
    await startOfRun("after");
    if ((await relay())?.outcome !== "target_rejected") expect.unreachable();
    if (sent.length !== 3) expect.unreachable();
    const item = await session.readItem(ctx, "ticket");
    expect([item?.status, item?.endReason, item?.revision]).toStrictEqual(["cancelled", "workflow_gone", 2]);
    expect((await owner.query("select state,void_cause from public.approvals")).rows).toStrictEqual([
      { state: "voided", void_cause: "item_cancelled" },
    ]);
    if ((await owner.query("select from public.outbox where state=1")).rowCount !== 0) expect.unreachable();
  });

  // Session and channel storage

  // Under read committed, a second query could see a different return history for the same turn.
  it("a turn reads owner and automatic returns in one statement", async () => {
    const project = await openProject();
    const { itemId, logicalTurn, fence, assignmentId } = await startRun(project, "returns");
    await keepShipRecord(project.context, "sent_back", "owner", async () => ({
      subjectId: itemId,
      body: { approvalId: "owner", number: 1, citationRef: "note" },
    }));
    await keepShipRecord(project.context, "automatic_return", "check", async () => ({
      subjectId: itemId,
      body: { approvalId: "check", number: 2, itemId, assignmentId, artifactId: "finding", digest: digest("check") },
    }));
    const queries = spyOn(Client.prototype, "query");
    const sources = await session.readTurnSources(project.context, { logicalTurn, fence });
    const reads = queries.mock.calls.filter(([query]) =>
      /ship_records/.test(typeof query === "string" ? query : query.text),
    );
    if (reads.length !== 1) expect.unreachable();
    if (sources.sentBack?.[0]?.citationRef !== "note") expect.unreachable();
    if (sources.returns?.[1]?.automatic?.artifactId !== "finding") expect.unreachable();
  });

  async function setupRun(name: string, projectId = p1) {
    const { db, owner } = await repositories();
    const scope = await db.resolveScope(worker, projectId);
    if (!scope.ok) expect.unreachable();
    const ctx = scope.value;
    const itemId = `item-${name}`;
    if (!validateItemId(itemId)) expect.unreachable();
    const assignmentId = aLogicalTurn({ assignmentId: name }).assignmentId;
    const { runId, attemptId } = aFence({ runId: name, attemptId: `${name}-first` });
    const start = { projectId, runId, variant: "new_attempt", attemptId, requestId: `${name}-first` } as const;
    const fence = await session.fenceAttempt(ctx, start, runRules);
    expect(await session.fenceAttempt(ctx, start, runRules)).toStrictEqual(fence);
    const base = { projectId, assignmentId, fence };
    await expect(session.reserveTurn(ctx, { ...base, requestId: name }, runRules)).rejects.toThrow(
      /attempt_superseded/,
    );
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
    if ("refused" in receipt) expect.unreachable();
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

  it("turn timing uses the full stored lineage and keeps conflicts incomplete", async () => {
    const { ctx, owner, base, reserve, bump } = await setupRun("timed-turn");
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
    await expect(record({ ...sample, fence: next })).rejects.toThrow(/attempt_superseded/);
    await expect(record({ ...sample, fence: { ...base.fence, attemptId: next.attemptId } })).rejects.toThrow(
      /attempt_superseded/,
    );
    await expect(
      record({ ...sample, logicalTurn: aLogicalTurn({ ...logicalTurn, assignmentId: "other" }) }),
    ).rejects.toThrow(/attempt_superseded/);
    await expect(record({ ...sample, logicalTurn: { ...logicalTurn, projectId: p2 } })).rejects.toThrow(
      /invalid_request/,
    );
    expect(await stored()).toStrictEqual([]);
    await Promise.all([record(), record()]);
    const [first, ...duplicates] = await stored();
    if (!first) expect.unreachable();
    expect(duplicates).toStrictEqual([]);
    expect([first.start_ms, first.end_ms, first.tool_ms, first.call_count, first.incomplete]).toStrictEqual([
      "100",
      "125",
      "10",
      "2",
      false,
    ]);
    if (JSON.stringify(first).includes(sample.privateText)) expect.unreachable();
    await record({ ...sample, toolMs: 11 });
    await record();
    expect(await stored()).toStrictEqual([{ ...first, incomplete: true }]);

    await record({ ...sample, logicalTurn: committed, endMs: 99, toolMs: 0 });
    await record({ ...sample, logicalTurn: abandoned, toolMs: 26 });
    const app = await login("factory_app");
    deferLiveCleanup(() => app.end());
    const read = "select end_ms,tool_ms,incomplete from public.turn_timing where run_id=$1 order by logical_turn_seq";
    await app.query(`set app.project_id='${p1}'`);
    expect((await app.query(read, [base.fence.runId])).rows).toStrictEqual([
      { end_ms: "99", tool_ms: "0", incomplete: true },
      { end_ms: "125", tool_ms: "26", incomplete: true },
      { end_ms: "125", tool_ms: "10", incomplete: true },
    ]);
    await app.query(`set app.project_id='${p2}'`);
    if ((await app.query(read, [base.fence.runId])).rowCount !== 0) expect.unreachable();
  });

  it("the timing read gives the intervals and turns of one item alone", async () => {
    const { ctx, request, reserve } = await setupRun("timing-read");
    const other = await setupRun("timing-other");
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
    expect(await session.readTogether(ctx, (read) => read.itemTiming(request.itemId))).toStrictEqual({
      intervals: [
        { kind: "slot", startMs: 100, endMs: 120, ...stored, logicalTurnSeq: null },
        { kind: "preparation", startMs: 120, endMs: 130, ...stored, logicalTurnSeq: null },
      ],
      turns: [{ startMs: 130, endMs: 160, toolMs: 10, callCount: 2, ...stored, logicalTurnSeq: turn.logicalTurnSeq }],
    });
  });

  it("work intervals are project scoped and key ship polls without their outcome", async () => {
    const { ctx, owner, request, reserve, bump } = await setupRun("timed-work");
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
    await expect(session.recordWorkInterval(ctx, { ...sample, projectId: p2 })).rejects.toThrow(/invalid_request/);
    await session.recordWorkInterval(ctx, sample);
    await session.recordWorkInterval(ctx, sample);
    const read = "select * from public.work_intervals where item_id=$1 order by traversal_id,poll";
    const stored = async () => (await owner.query(read, [itemId])).rows;
    expect((await stored()).map(({ incomplete }) => incomplete)).toStrictEqual([false]);
    await session.recordWorkInterval(ctx, { ...sample, kind: "host_unavailable" });
    await session.recordWorkInterval(ctx, sample);
    await session.recordWorkInterval(ctx, { ...sample, poll: 1 });
    await session.recordWorkInterval(ctx, { ...sample, traversalId: "new-pass", endMs: 99 });
    const rows = await stored();
    expect(
      rows.map(({ traversal_id, poll, kind, start_ms, end_ms, incomplete }) => [
        traversal_id,
        poll,
        kind,
        start_ms,
        end_ms,
        incomplete,
      ]),
    ).toStrictEqual([
      ["new-pass", "0", "ci_pending", "100", "99", true],
      [traversalId, "0", "ci_pending", "100", "120", true],
      [traversalId, "1", "ci_pending", "100", "120", false],
    ]);
    if (JSON.stringify(rows).includes(sample.privateText)) expect.unreachable();
    const app = await login("factory_app");
    deferLiveCleanup(() => app.end());
    for (const [scope, count] of [
      [p1, 3],
      [p2, 0],
    ] as const) {
      await app.query(`set app.project_id='${scope}'`);
      if ((await app.query(read, [itemId])).rowCount !== count) expect.unreachable();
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
    expect(await session.readRunItem(ctx, runId)).toBe(undefined);
    await session.recordWorkInterval(ctx, slot);
    await session.recordWorkInterval(ctx, { ...slot, requestId: "another-slot-request" });
    if (
      (await owner.query("select from public.work_intervals where run_id=$1 and kind='slot'", [runId])).rowCount !== 2
    )
      expect.unreachable();

    const missing = "missing-timed-item";
    if (!validateItemId(missing)) expect.unreachable();
    await expect(session.recordWorkInterval(ctx, { ...sample, itemId: missing })).rejects.toThrow(
      expect.toSatisfy((error) => error instanceof StorageRefusal && error.code === "invalid_request"),
    );
    const superseded = (error: unknown) => error instanceof StorageRefusal && error.code === "attempt_superseded";
    await expect(
      session.recordWorkInterval(ctx, { ...slot, fence: aFence({ runId: "unknown" }) }),
    ).rejects.toMatchObject(superseded);
    const preparation = { ...slot, kind: "preparation", fence: request.fence } as const;
    const { logicalTurnSeq } = await reserve("executed");
    const turn = { ...preparation, kind: "run_turn", logicalTurnSeq } as const;
    const other = await setupRun("other-work");
    await expect(
      session.recordWorkInterval(ctx, { ...slot, fence: request.fence, traversalId: "other" }),
    ).rejects.toMatchObject(superseded);
    await expect(
      session.recordWorkInterval(ctx, { ...preparation, itemId: other.request.itemId }),
    ).rejects.toMatchObject(superseded);
    await expect(session.recordWorkInterval(ctx, { ...preparation, fence })).rejects.toMatchObject(superseded);
    await expect(session.recordWorkInterval(ctx, { ...turn, fence })).rejects.toMatchObject(superseded);
    await expect(
      session.recordWorkInterval(ctx, { ...turn, logicalTurnSeq: logicalTurnSeq + 1 }),
    ).rejects.toMatchObject(superseded);
    await expect(session.recordWorkInterval(ctx, { ...turn, fence: await bump("later") })).rejects.toMatchObject(
      superseded,
    );
    await session.recordWorkInterval(ctx, preparation);
    await session.recordWorkInterval(ctx, turn);
    await session.recordWorkInterval(ctx, { ...sample, kind: "approval" });
    expect(
      (await stored())
        .filter((row) => row.poll === null && row.kind !== "slot")
        .map((row) => row.kind)
        .sort(),
    ).toStrictEqual(["approval", "preparation", "run_turn"]);

    for (const [kind, change] of [
      ["slot", "generation=null"],
      ["preparation", "request_id='extra'"],
      ["run_turn", "logical_turn_seq=-1"],
      ["approval", "operation_key=null"],
      ["ci_pending", "poll=-1"],
    ]) {
      await expect(
        owner.query(`update public.work_intervals set ${change} where item_id=$1 and kind=$2`, [itemId, kind]),
      ).rejects.toMatchObject({ code: "23514" });
    }
  });

  // The first fence grants no launch authority. Every immutable selector and the active traversal must agree.
  it("assemblies pin run identity, launch content and per-head change summaries", async () => {
    const { ctx, owner, request, data, receipt, bump, base, reserve } = await setupRun("assembly");
    expect(await session.recordAssembly(ctx, request, data)).toStrictEqual(receipt);
    expect(await session.readLaunchContent(ctx, receipt)).toStrictEqual(data.content);
    const app = await login("factory_app");
    deferLiveCleanup(() => app.end());
    await app.query(`set app.project_id='${p1}'`);
    for (const [table, column] of [
      ["session_assemblies", "launch_content"],
      ["messages", "body"],
      ["change_summaries", "body"],
    ])
      await expect(app.query(`select ${column} from public.${table}`), table).rejects.toMatchObject({ code: "42501" });
    await expect(
      owner.query(
        "insert into public.run_fences select $1,run_id,generation,attempt_id,attempt_id,'new_attempt',false,run_state,0 from public.run_fences where run_id='assembly'",
        [p2],
      ),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(session.readLaunchContent(ctx, { ...receipt, launchContentDigest: digest("other") })).rejects.toThrow(
      /IDEMPOTENCY_CONFLICT/,
    );
    await expect(session.recordAssembly(ctx, { ...request, selectionRevision: 2 }, data)).rejects.toThrow(
      /IDEMPOTENCY_CONFLICT/,
    );
    await expect(
      session.recordAssembly(ctx, request, { ...data, content: { ...data.content, rules: "changed" } }),
    ).rejects.toThrow(/IDEMPOTENCY_CONFLICT/);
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
    await expect(commit()).rejects.toThrow(/invalid_request/);
    await expect(commit({ ...summary, headRevision: "c".repeat(40) })).rejects.toThrow(/invalid_request/);
    await expect(commit({ ...summary, baseRevision: "stale" })).rejects.toThrow(/STALE_BASE/);
    // This one fails only after the summary was written, and takes it back.
    await expect(commit(summary, [{ kind: "wake", topic: "", eventId: "" }])).rejects.toThrow(/Invalid|invalid/);
    expect(await saved()).toBe(undefined);
    const head = async () =>
      (await owner.query("select head_revision from public.runs where run_id=$1", [base.fence.runId])).rows[0]
        ?.head_revision;
    expect(await head()).toBe(null);
    // An item transition takes the label lock, then the item. A commit in the other order would deadlock with it.
    await owner.query("begin");
    await owner.query("select from public.label_heads for update");
    const committing = commit(summary);
    const blocked = "select from pg_locks where not granted and pg_backend_pid()=any(pg_blocking_pids(pid))";
    while (!(await owner.query(blocked)).rows.length) await setTimeout(5);
    await owner.query("select from public.items_projection where item_id=$1 for update nowait", [request.itemId]);
    await owner.query("commit");
    const stored = await committing;
    expect(await commit(summary)).toStrictEqual(stored);
    await expect(commit({ ...summary, diffDigest: digest("changed") })).rejects.toThrow(/IDEMPOTENCY_CONFLICT/);
    expect(await saved()).toStrictEqual(summary);
    // The stage check finds the work of a run by this link.
    expect(await head()).toBe(summary.headRevision);
    const runs = await readTogether(ctx, (read) => read.traversalRuns(request.itemId, request.traversalId));
    expect(runs.map(({ provider, headRevision }) => [provider, headRevision])).toStrictEqual([
      [request.provider, summary.headRevision],
    ]);
    const foreign = (await repositories()).db;
    const other = await foreign.resolveScope(worker, p2);
    if (!other.ok) expect.unreachable();
    expect(await session.readChangeSummary(other.value, request.itemId, summary.headRevision)).toBe(undefined);
    expect(await readTogether(other.value, (read) => read.settingsSnapshotByRef(data.snapshotId))).toBe(null);
    await expect(session.readLaunchContent(other.value, receipt)).rejects.toThrow(/attempt_superseded/);
    await expect(session.recordTranscript(ctx, receipt, "record", "missing", now)).rejects.toMatchObject(
      code("rejected"),
    );
    await recordActivity(ctx, { ...identity("transcript"), operation: "transcript", input: {} }, async (ops) => ({
      result: true,
      artifacts: [{ ...artifact, artifactId: "transcript", labelCursor: await ops.labelCursor() }],
    }));
    expect(await session.recordTranscript(ctx, receipt, "record", "transcript", now)).toBe("record");
    await expect(
      session.recordTranscript(ctx, receipt, "record", "transcript", "2099-01-01T00:00:00.000Z"),
    ).rejects.toThrow(/IDEMPOTENCY_CONFLICT/);
    const fence = await bump("next");
    await expect(session.recordAssembly(ctx, request, data)).rejects.toThrow(/attempt_superseded/);
    const reject = { refused: true, errors: [{ variant: "invalid_input" }] } satisfies Parameters<
      typeof session.recordAssembly
    >[2];
    await expect(
      session.recordAssembly(ctx, { ...request, fence, traversalId: "absent" }, reject),
    ).rejects.toMatchObject({
      code: "stale_revision",
      final: true,
    });
    await expect(
      session.recordAssembly(ctx, { ...request, fence, assignmentId: first.turn.assignmentId }, reject),
    ).rejects.toThrow(/IDEMPOTENCY_CONFLICT/);
    await expect(
      session.recordAssembly(
        ctx,
        { ...request, fence, sessionId: "new" },
        {
          ...data,
          snapshotId: "missing",
          assembly: { ...data.assembly, sessionId: "new", attemptId: fence.attemptId },
        },
      ),
    ).rejects.toThrow(/IDEMPOTENCY_CONFLICT/);
    expect(await session.recordAssembly(ctx, { ...request, fence }, reject)).toStrictEqual(reject);
    await expect(session.reserveTurn(ctx, { ...base, fence, requestId: "refused" }, runRules)).rejects.toThrow(
      /attempt_superseded/,
    );
    if ((await owner.query("select from public.session_assemblies where session_id='new'")).rowCount !== 0)
      expect.unreachable();
  });

  // A pre-scope hash must not confer authority across projects, through stale reads or after expiry.
  it("both token callers lose the binding on a fence bump or expiry", async () => {
    const { ctx, owner, request, data, receipt, bump, base, start } = await setupRun("token");
    const { assemblyDigest } = receipt;
    const tokenHash = digest("synthetic host binding");
    const token = { projectId: p1, fence: base.fence, assemblyDigest, tokenHash };
    const expiry = "2099-01-01T00:00:00.000Z";
    const roles = await Promise.all(
      ["factory_proxy", "factory_app"].map(async (role) => {
        const client = await login(role);
        deferLiveCleanup(() => client.end());
        return client;
      }),
    );
    const lookup = async (client: Client, hash = tokenHash) =>
      (await client.query("select auth.lookup_run_token(decode($1,'hex')) as result", [hash.slice(7)])).rows[0]?.result;
    for (const client of roles) {
      expect(await lookup(client)).toBe(null);
      await expect(client.query("select token_hash from public.run_tokens")).rejects.toMatchObject({ code: "42501" });
    }
    for (const role of ["factory_ingress", "factory_remediation_svc", "factory_supervisor"]) {
      const other = await login(role);
      deferLiveCleanup(() => other.end());
      await expect(lookup(other)).rejects.toMatchObject({ code: "42501" });
    }
    await expect(session.bindRunToken(ctx, { ...token, assemblyDigest: digest("wrong") }, expiry)).rejects.toThrow(
      /IDEMPOTENCY_CONFLICT/,
    );
    await expect(session.bindRunToken(ctx, token, now)).rejects.toThrow(/IDEMPOTENCY_CONFLICT/);
    const bound = await Promise.all([
      session.bindRunToken(ctx, token, expiry),
      session.bindRunToken(ctx, token, expiry),
    ]);
    expect(bound).toStrictEqual([base.fence, base.fence]);
    await expect(session.bindRunToken(ctx, { ...token, tokenHash: digest("other") }, expiry)).rejects.toThrow(
      /IDEMPOTENCY_CONFLICT/,
    );
    const second = await setupRun("token", p2);
    await expect(
      session.bindRunToken(
        second.ctx,
        { ...token, projectId: p2, assemblyDigest: second.receipt.assemblyDigest },
        expiry,
      ),
    ).rejects.toThrow(/IDEMPOTENCY_CONFLICT/);
    await expect(session.bindRunToken(second.ctx, { ...token, projectId: p2 }, expiry)).rejects.toThrow(
      /IDEMPOTENCY_CONFLICT/,
    );
    for (const client of roles) {
      expect(await lookup(client)).toStrictEqual({ ...base.fence, projectId: p1, assemblyDigest, expiresAt: expiry });
      expect(await lookup(client, digest("unknown"))).toBe(null);
      await client.query(`set app.project_id='${p2}'`);
      expect(await lookup(client)).toBe(null);
      await client.query("reset app.project_id");
    }
    const { db } = await repositories();
    expect(await db.lookupRunToken(tokenHash)).toStrictEqual({
      projectId: p1,
      fence: base.fence,
      assemblyDigest,
      expiresAt: expiry,
    });
    expect(await db.lookupRunToken(digest("unknown"))).toBe(undefined);
    expect(await session.checkRunTokenBinding(ctx, token)).toBe("bound");
    expect(await session.checkRunTokenBinding(ctx, { ...token, tokenHash: digest("other") })).toBe("unbound");
    expect(await session.checkRunTokenBinding(ctx, { ...token, assemblyDigest: digest("wrong") })).toBe("unbound");
    expect(await session.checkRunTokenBinding(second.ctx, { ...token, projectId: p2 }), "another project's hash").toBe(
      "unbound",
    );
    // A sandbox start that was held up asks with a token nobody bound. After the run's end it must not go on.
    const [stored] = (await owner.query("select run_state from public.run_fences where run_id=$1", [base.fence.runId]))
      .rows;
    const become = (state: unknown) =>
      owner.query("update public.run_fences set run_state=$2 where run_id=$1", [
        base.fence.runId,
        JSON.stringify(state),
      ]);
    await become({ tag: "completed", runId: base.fence.runId });
    expect(await session.checkRunTokenBinding(ctx, { ...token, tokenHash: digest("other") })).toBe(
      "attempt_superseded",
    );
    expect(await session.checkRunTokenBinding(ctx, token)).toBe("bound");
    await become(stored?.run_state);
    const fence = await bump("again");
    expect(await db.lookupRunToken(tokenHash)).toBe(undefined);
    expect(await session.checkRunTokenBinding(ctx, token)).toBe("attempt_superseded");
    await expect(session.readLaunchBinding(ctx, fence)).rejects.toThrow(/invalid_request: the attempt has no assembly/);
    for (const client of roles) expect(await lookup(client)).toBe(null);
    await expect(session.bindRunToken(ctx, token, expiry)).rejects.toThrow(/attempt_superseded/);
    await expect(session.readLaunchContent(ctx, receipt)).rejects.toThrow(/attempt_superseded/);
    await expect(session.fenceAttempt(ctx, { ...start, attemptId: fence.attemptId }, runRules)).rejects.toThrow(
      /IDEMPOTENCY_CONFLICT/,
    );
    await expect(
      owner.query(
        "insert into public.run_tokens values (sha256('wrong'::bytea),$1,$2,2,$3,sha256('assembly'::bytea),clock_timestamp(),null)",
        [p1, start.runId, start.attemptId],
      ),
    ).rejects.toMatchObject({ code: "23503" });
    const resume = await session.recordAssembly(ctx, { ...request, fence, resumeFromDigest: assemblyDigest }, data);
    if ("refused" in resume) expect.unreachable();
    // Callers compare the assembly with the live attempt, so a resumed one must name it.
    expect(await session.readLaunchBinding(ctx, fence)).toStrictEqual({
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
    for (const client of roles) expect(await lookup(client, another)).toBe(null);
    await expect(session.bindRunToken(ctx, { ...token, fence, tokenHash: another }, expiry)).rejects.toThrow(
      /IDEMPOTENCY_CONFLICT/,
    );
    const stopped = await session.fenceAttempt(
      ctx,
      { projectId: p1, runId: start.runId, requestId: "stop-token", variant: "stop" },
      runRules,
    );
    await expect(session.recordAssembly(ctx, { ...request, fence: stopped }, data)).rejects.toThrow(
      /attempt_superseded/,
    );
    await session.fenceAttempt(
      ctx,
      { projectId: p1, runId: start.runId, requestId: "end-token", variant: "successor" },
      runRules,
    );
    await expect(bump("terminal")).rejects.toThrow(/attempt_superseded/);
  });

  // A replacement must prove ownership and continuity. Neither a losing race nor failed adoption allocates another number.
  it("one reservation wins and native adoption and cleanup preserve its number", async () => {
    const { ctx, base, reserve, bump, request, data, receipt, owner } = await setupRun("race");
    const results = await Promise.allSettled([reserve("left"), reserve("right")]);
    const winner = results.find((r) => r.status === "fulfilled");
    if (!winner) expect.unreachable();
    if (results.filter((r) => r.status === "rejected" && /turn_already_reserved/.test(r.reason.message)).length !== 1)
      expect.unreachable();
    const turn = winner.value;
    if (turn.logicalTurnSeq !== 1) expect.unreachable();
    const winningRequest = results[0]?.status === "fulfilled" ? "left" : "right";
    expect(await reserve(winningRequest)).toStrictEqual(turn);
    await expect(
      session.reserveTurn(
        ctx,
        { ...base, requestId: `race-${winningRequest}`, assignmentId: first.turn.assignmentId },
        runRules,
      ),
    ).rejects.toThrow(/IDEMPOTENCY_CONFLICT/);
    await expect(
      owner.query(
        "insert into public.turns(project_id,assignment_id,logical_turn_seq,run_id,generation,attempt_id,lineage,reserved) values ($1,$2,99,$3,1,$4,'[]',true)",
        [p1, turn.assignmentId, base.fence.runId, base.fence.attemptId],
      ),
    ).rejects.toMatchObject({ code: "23505" });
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
      await expect(
        session.stageMessage(ctx, commandForBatch(command), { ...proposal, tool }, channelRules),
      ).rejects.toThrow(/Invalid staging request/);
    const staged = await session.stageMessage(ctx, commandForBatch(command), proposal, channelRules);
    const fence = await bump("second");
    await expect(reserve(winningRequest)).rejects.toThrow(/attempt_superseded/);
    await expect(session.commitTurn(ctx, command, completion(command), channelRules)).rejects.toThrow(
      /attempt_superseded/,
    );
    const adoption = { variant: "adopt_native_resume", turn, priorFence: base.fence } as const;
    const take = { ...base, requestId: "adopt", fence, adoption };
    await expect(session.reserveTurn(ctx, take, runRules)).rejects.toThrow(/Missing native continuity/);
    await session.recordAssembly(ctx, { ...request, fence, resumeFromDigest: receipt.assemblyDigest }, data);
    await expect(
      session.reserveTurn(ctx, { ...take, adoption: { ...adoption, priorFence: aFence() } }, runRules),
    ).rejects.toThrow(/invalid_request|attempt_superseded/);
    expect(await session.reserveTurn(ctx, take, runRules)).toStrictEqual(turn);
    expect(await session.readBinding(ctx, { logicalTurn: turn, fence })).toStrictEqual({
      batch,
      objectiveDigest: objective,
    });
    const reused = await session.stageMessage(ctx, { logicalTurn: turn, fence }, proposal, channelRules);
    expect(reused.requestIdentity).toStrictEqual(staged.requestIdentity);
    expect(reused.adoptedFences).toStrictEqual([fence]);
    const abandon = { logicalTurn: turn, fence, event: "nothing_presented" } as const;
    await expect(session.abandonTurn(ctx, { ...abandon, fence: base.fence }, runRules)).rejects.toThrow(
      /attempt_superseded/,
    );
    const disposition = await session.abandonTurn(ctx, abandon, runRules);
    expect(disposition).toStrictEqual({ variant: "abandoned", logicalTurn: turn, event: abandon.event });
    expect(await session.abandonTurn(ctx, abandon, runRules)).toStrictEqual(disposition);
    await expect(session.abandonTurn(ctx, { ...abandon, event: "stop_or_cancel" }, runRules)).rejects.toThrow(
      /IDEMPOTENCY_CONFLICT/,
    );
    await expect(session.stageMessage(ctx, { logicalTurn: turn, fence }, proposal, channelRules)).rejects.toThrow(
      /attempt_superseded/,
    );
    const next = await reserve("after", fence);
    if (next.logicalTurnSeq !== 2) expect.unreachable();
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
    await expect(session.abandonTurn(ctx, { ...abandon, logicalTurn: next }, runRules)).rejects.toThrow(
      /attempt_superseded/,
    );
    if (
      (await session.abandonTurn(ctx, { logicalTurn: next, fence, event: "stop_or_cancel" }, runRules)).variant !==
      "abandoned"
    )
      expect.unreachable();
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
  it("a checkpoint covers the project feed through its own new facts, even on retry", async () => {
    const { owner } = await repositories();
    const project = crypto.randomUUID();
    if (!validateProjectId(project)) expect.unreachable();
    await owner.query("insert into public.projects values ($1,1,2,1)", [project]);
    await owner.query("insert into public.project_grants values (decode($2,'hex'),$1,2,1,1)", [project, key(worker)]);
    const { ctx, owner: reader, base, reserve } = await setupRun("coverage", project);
    const bind = async (name: string) => {
      const { batch, command } = turnInput(await reserve(name), base.fence);
      await session.bindBatch(ctx, commandForBatch(command), batch, channelRules, digest("objective"));
      return command;
    };
    const empty = await bind("empty");
    await session.commitTurn(ctx, empty, completion(empty), channelRules);
    expect(await coverage(reader, empty)).toBe(0);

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
    expect(await coverage(reader, command)).toBe(2);
    await append("after");
    expect(await commit()).toStrictEqual(stored);
    const position = await coverage(reader, command);
    if (position !== 2) expect.unreachable();
    expect((await readLedger(ctx, position, 10)).map((row) => row.eventId)).toStrictEqual(["after"]);
  });

  // A sealed completion can be adopted before replacement provisioning. A different seal cannot be substituted.
  it("a sealed checkpoint survives attempt replacement without a second launch", async () => {
    const { ctx, owner, reserve, base, bump, data, request } = await setupRun("sealed");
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
    await expect(session.reserveTurn(ctx, take, runRules)).rejects.toThrow(/invalid_request: completion journal/);
    await expect(session.reserveTurn(ctx, take, runRules, { ...journal, digest: digest("wrong") })).rejects.toThrow(
      /invalid_request: completion journal/,
    );
    await expect(session.reserveTurn(ctx, take, runRules, { ...journal, batchId: "foreign" })).rejects.toThrow(
      /invalid_request: completion journal/,
    );
    expect(await session.reserveTurn(ctx, take, runRules, journal)).toStrictEqual(turn);
    await expect(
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
    ).rejects.toThrow(/attempt_superseded/);
    await expect(
      session.recordTurnTiming(ctx, {
        logicalTurn: turn,
        fence: second,
        startMs: 100,
        endMs: 120,
        toolMs: 0,
        callCount: 0,
        incomplete: false,
      }),
    ).rejects.toThrow(/attempt_superseded/);
    if ((await session.readBinding(ctx, { logicalTurn: turn, fence: second }))?.batch.variant !== "objective_only")
      expect.unreachable();
    await expect(
      session.stageMessage(ctx, { logicalTurn: turn, fence: second }, proposedMessage("late"), channelRules),
    ).rejects.toThrow(/attempt_superseded/);
    // The attempt that adopted the seal can end too. The next one takes the same result, and only that one.
    const fence = await bump("recovered-again");
    const again = { ...take, fence, requestId: "sealed-again", adoption: { ...take.adoption, priorFence: second } };
    await expect(
      session.reserveTurn(ctx, again, runRules, { ...journal, result: { ...result, usageRef: "changed" } }),
    ).rejects.toThrow(/invalid_request: completion journal/);
    expect(await session.reserveTurn(ctx, again, runRules, journal)).toStrictEqual(turn);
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
    await expect(
      session.commitTurn(ctx, adopted, { ...prepared, completion: { ...result, usageRef: "changed" } }, channelRules),
    ).rejects.toThrow(/attempt_superseded/);
    await expect(
      session.commitTurn(
        ctx,
        adopted,
        { ...prepared, completion: { ...result, journalDigest: digest("wrong") } },
        channelRules,
      ),
    ).rejects.toThrow(/attempt_superseded/);
    // An adopted completion still inherits labels raised since the journal was sealed.
    await owner.query("select public.raise_labels($1)", [
      JSON.stringify({ kind: "run", id: fence.runId, labels: marked, source: "source" }),
    ]);
    const positions = await listPositions(ctx);
    const stored = await session.commitTurn(ctx, adopted, prepared, channelRules);
    expect(await coverage(owner, adopted)).toBe(positions.at(-1));
    expect(await session.readChangeSummary(ctx, request.itemId, summary.headRevision)).toStrictEqual(summary);
    expect(stored.committedFence).toStrictEqual(fence);
    expect(stored.labels).toStrictEqual(marked);
  });

  function publicationTo(
    sender: string,
    { assignmentId, runId }: Pick<LogicalTurn, "assignmentId"> & Pick<Fence, "runId">,
    staged: readonly Awaited<ReturnType<typeof session.stageMessage>>[],
    pipelineId = "pipeline",
  ) {
    const projectId = staged[0]?.requestIdentity.logicalTurn.projectId ?? expect.unreachable();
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
    await owner.query("select public.raise_labels($1)", [
      JSON.stringify({ kind, id, labels: marked, source: "source" }),
    ]);
  }
  const proposedMessage = (proposalRef: string) => ({
    tool: "pipeline_send",
    inputDigest: digest(proposalRef),
    admissionRef: "admitted",
    proposalRef,
  });

  // A failed commit leaves no posted message or consumed delivery. Exact competitors observe one saved checkpoint.
  it("checkpoint replay, publication and delivery acknowledgement are atomic", async () => {
    const { ctx, owner, base, reserve } = await setupRun("sender");
    const recipient = await setupRun("recipient");
    const logicalTurn = await reserve("one");
    const { command, batch } = turnInput(logicalTurn, base.fence);
    const input = commandForBatch(command);
    const objective = digest("objective");
    expect(await session.bindBatch(ctx, input, batch, channelRules, objective)).toStrictEqual(batch);
    await expect(
      session.bindBatch(ctx, input, { ...batch, objectiveRef: "changed" }, channelRules, objective),
    ).rejects.toThrow(/IDEMPOTENCY_CONFLICT/);
    await expect(session.bindBatch(ctx, input, batch, channelRules, digest("changed"))).rejects.toThrow(
      /IDEMPOTENCY_CONFLICT/,
    );
    const stage = (proposalRef: string) =>
      session.stageMessage(
        ctx,
        input,
        { tool: "pipeline_send", inputDigest: digest(proposalRef), admissionRef: "admitted", proposalRef },
        channelRules,
      );
    const first = await stage("first");
    expect(await stage("first")).toStrictEqual(first);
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
    expect(before).toStrictEqual(["staged", "staged", "staged"]);
    for (const turnOutcome of ["waiting_for", "approval_requested"] as const)
      await expect(
        session.commitTurn(
          ctx,
          command,
          { ...prepared, completion: { ...prepared.completion, turnOutcome } },
          channelRules,
        ),
      ).rejects.toThrow(/Invalid wait, spawn or approval request/);
    for (const smuggled of [{ wait: {} }, { spawn: {} }, { ask: {} }]) {
      const proposals = publication.proposals.map((p) => ({ ...p, ...smuggled }));
      await expect(
        session.commitTurn(ctx, command, { ...prepared, publication: { ...publication, proposals } }, channelRules),
      ).rejects.toThrow(/Invalid wait, spawn or approval request/);
    }
    await expect(commit({ ...command, evidenceIds: ["absent"] })).rejects.toThrow(/Missing evidence/);
    const missingSlot = { ...command, stagedRequestIds: [{ logicalTurn, publicationSlot: 100 }] };
    await expect(session.commitTurn(ctx, missingSlot, completion(missingSlot), channelRules)).rejects.toThrow(
      /invalid_request/,
    );
    await expect(commit({ ...command, batchId: "foreign" })).rejects.toThrow(/Invalid batch/);
    await expect(
      session.commitTurn(
        ctx,
        command,
        { ...prepared, intents: [{ kind: "wake", topic: "", eventId: "invalid" }] },
        channelRules,
      ),
    ).rejects.toThrow(/Invalid outbox intent/);
    expect(await status()).toStrictEqual(before);
    if ((await owner.query("select from public.messages where pipeline_id='pipeline'")).rowCount !== 0)
      expect.unreachable();
    // A text received after the commit was prepared still marks what the turn publishes.
    await raiseLabel(owner, "assignment", "sender");
    const [left, right] = await Promise.all([commit(), commit()]);
    expect(left.labels).toStrictEqual(marked);
    expect(left).toStrictEqual(right);
    expect(left.postedMessageIds).toStrictEqual(["first", "last"]);
    expect(await commit({ ...command, stagedRequestIds: [first.requestIdentity, last.requestIdentity] })).toStrictEqual(
      left,
    );
    if (omitted.requestIdentity.publicationSlot !== 2) expect.unreachable();
    expect(await status()).toStrictEqual(["posted", "abandoned", "posted"]);
    await expect(commit({ ...command, outcomeRef: "changed" })).rejects.toThrow(/IDEMPOTENCY_CONFLICT/);
    await expect(commit({ ...command, checkpointId: "changed" })).rejects.toThrow(/IDEMPOTENCY_CONFLICT/);
    const read = { logicalTurn, checkpointId: command.checkpointId };
    if ((await session.readTurn(ctx, read)).turnOutcome !== "continue") expect.unreachable();
    await expect(session.readTurn(ctx, { ...read, checkpointId: "absent" })).rejects.toThrow(/Checkpoint missing/);
    expect(await session.abandonTurn(ctx, { ...input, event: "stop_or_cancel" }, runRules)).toStrictEqual({
      variant: "already_committed",
      ...read,
    });
    const inbox = turnInput(await recipient.reserve("two"), recipient.base.fence);
    const received = { ...inbox.batch, variant: "bound" as const, deliveryIds: ["last", "first"] };
    const waiting = await session.readMailbox(recipient.ctx, commandForBatch(inbox.command));
    expect(waiting.pending.map(({ message }) => [message.messageId, message.body.labels])).toStrictEqual([
      ["first", marked],
      ["last", marked],
    ]);
    await session.bindBatch(recipient.ctx, commandForBatch(inbox.command), received, channelRules, objective);
    const consume = (id: string) => {
      const c = { ...inbox.command, consumedDeliveryIds: [id] };
      return session.commitTurn(recipient.ctx, c, completion(c), channelRules);
    };
    await expect(consume("missing")).rejects.toThrow(/invalid_request/);
    await consume("last");
    const deliveries = await owner.query(
      "select delivery->>'state' as state,delivery->'possibly_seen' as seen from public.deliveries where assignment_id='recipient' order by delivery_id",
    );
    expect(deliveries.rows).toStrictEqual([
      { state: "pending", seen: true },
      { state: "acknowledged", seen: false },
    ]);
  });

  // A caller cannot invent an edge or replay an accepted transition over a different stored state.
  it("run facts follow the machine and compare the prior state before assembly", async () => {
    const { db } = await repositories();
    const scope = await db.resolveScope(worker, p1);
    if (!scope.ok) expect.unreachable();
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
    const fact = {
      ...observation,
      eventId: "provisioning",
      contexts: [{ kind: "run", id: runId }],
    } satisfies Parameters<typeof session.recordRunTransition>[4];
    await expect(
      session.recordRunTransition(ctx, { ...request, toState: "completed" }, decide, runRules, fact),
    ).rejects.toThrow(/invalid_request: run transition/);
    const afterAll = (await listPositions(ctx)).at(-1) ?? 0;
    const saved = await session.recordRunTransition(ctx, request, decide, runRules, fact);
    if (saved.revision !== 1) expect.unreachable();
    expect(await session.recordRunTransition(ctx, request, decide, runRules, fact)).toStrictEqual(saved);
    await expect(
      session.recordRunTransition(ctx, { ...request, effectSeq: 2 }, decide, runRules, fact),
    ).rejects.toThrow(/stale_revision/);
    const page = await readLedger(ctx, afterAll, 2);
    expect(page.map((row) => row.eventId)).toStrictEqual([fact.eventId]);
  });

  // A bump either follows a complete checkpoint or prevents it. Each order is held until the loser waits on the winner.
  it("a concurrent fence bump admits no partial or late checkpoint", async () => {
    for (const order of ["commit", "bump"] as const) {
      const { ctx, owner, base, reserve, bump } = await setupRun(`${order}-first`);
      const { batch, command } = turnInput(await reserve("initial"), base.fence);
      const input = commandForBatch(command);
      await session.bindBatch(ctx, input, batch, channelRules, digest("objective"));
      const staged = await session.stageMessage(ctx, input, proposedMessage(order), channelRules);
      command.stagedRequestIds = [staged.requestIdentity];
      const { assignmentId } = base;
      const reader = (await setupRun(`${order}-reader`)).base;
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
          await owner.query("select from public.turns where assignment_id=$1 and checkpoint is not null", [
            assignmentId,
          ])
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
        if (!(first && typeof first === "object" && "checkpointId" in first)) expect.unreachable(String(first));
        expect(await rows()).toStrictEqual({ checkpoint: 1, posted: 1, staged: "posted" });
      } else {
        const [, late] = await raceWrites(owner, "attempts", () => bump("replacement"), settled);
        expect(String(late)).toMatch(/attempt_superseded/);
        expect(await rows()).toStrictEqual({ checkpoint: 0, posted: 0, staged: "staged" });
      }
      // The stored answer grants nothing to the replaced attempt.
      await expect(commit()).rejects.toThrow(/attempt_superseded/);
      await expect(session.stageMessage(ctx, input, proposedMessage(order), channelRules)).rejects.toThrow(
        /attempt_superseded/,
      );
      await expect(session.bindBatch(ctx, input, batch, channelRules, digest("objective"))).rejects.toThrow(
        /attempt_superseded/,
      );
    }
  });

  // A resumed run has a session for each attempt. An answer to an earlier one must not pass as one about the present change.
  it("a review counts only for the change that its own attempt was started for", async () => {
    const { ctx, owner, base, request, data, bump, reserve } = await setupRun("reviews");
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
    await expect(answered(earlier)).rejects.toThrow(/invalid_request/);
    expect((await answered(present)).checkpointId).toBe(command.checkpointId);
    expect(await readTogether(ctx, (read) => read.lastReview(request.itemId, request.assignmentId, "later"))).toBe(
      null,
    );
    await owner.query("update public.run_fences set run_state=$1 where run_id=$2", [
      JSON.stringify({ runId: fence.runId, tag: "completed" }),
      fence.runId,
    ]);
    expect(
      await readTogether(ctx, (read) => read.lastReview(request.itemId, request.assignmentId, request.traversalId)),
    ).toBe(null);
    expect(await readTogether(ctx, (read) => read.lastReview(request.itemId, "other-task", "later"))).toBe(null);
    expect(
      await readTogether(ctx, (read) => read.lastReview(request.itemId, request.assignmentId, "later")),
    ).toStrictEqual({
      profileId: "profile",
      provider: "local",
      providerAccountRef: null,
      model: "local",
      effort: "medium",
    });
    await recordCapacityPool(ctx, {
      poolId: "reviews-pool",
      hostId: data.assembly.machineId,
      profileId: "profile",
      provider: "local",
      providerAccountRef: "local-account",
      totalSlots: 1,
      updatedAt: now,
    });
    await owner.query("update public.run_fences set run_state=$1 where run_id=$2", [
      JSON.stringify({ runId: fence.runId, tag: "requested" }),
      fence.runId,
    ]);
    expect(
      (
        await admitCapacitySlot(
          ctx,
          {
            projectId: p1,
            runId: fence.runId,
            assignmentId: request.assignmentId,
            fence,
            profileId: "profile",
            requestId: "reviews-slot",
          },
          { hostId: data.assembly.machineId, reservationId: "slot-reviews", grantedAt: now },
        )
      ).variant,
    ).toBe("granted");
    await releaseCapacitySlot(
      ctx,
      { projectId: p1, runId: fence.runId, fence, requestId: "reviews-slot", reason: "ended" },
      now,
    );
    await owner.query("update public.run_fences set run_state=$1 where run_id=$2", [
      JSON.stringify({ runId: fence.runId, tag: "completed" }),
      fence.runId,
    ]);
    expect(
      await readTogether(ctx, (read) => read.lastReview(request.itemId, request.assignmentId, "later")),
    ).toStrictEqual({
      profileId: "profile",
      provider: "local",
      providerAccountRef: "local-account",
      model: "local",
      effort: "medium",
    });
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

  async function watchWrites() {
    const admin = await login("factory");
    deferLiveCleanup(async () => {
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

  async function prepareWrite(run: Awaited<ReturnType<typeof setupRun>>, kind: TurnWrite["kind"]): Promise<TurnWrite> {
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
      if ((await admitCapacitySlot(ctx, request, grant)).variant !== "granted") expect.unreachable();
      return { kind, request: slot, at: later };
    }
    if (kind === "reserve") return { kind, request: { ...base, requestId: "reserve" } };
    const { batch, command } = turnInput(await reserve("turn"), fence);
    const request = commandForBatch(command);
    if (kind === "abandon") return { kind, request: { ...request, event: "nothing_presented" } };

    // Bind one incoming delivery and stage a reply. The checkpoint must acknowledge and publish together.
    const peer = await setupRun("peer", projectId);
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

  async function killWriter(admin: Client, projectId: string, call: TurnWrite, stop: Stop) {
    const { wire, at } = await relay();
    const name = `kill-${projectId}`;
    const child = fork(new URL("./kill-child.ts", import.meta.url), {
      execArgv: [],
      env: { FACTORY_APP_PASSWORD: password("factory_app"), PGAPPNAME: name },
      timeout: 60_000,
    });
    const exited = once(child, "exit");
    const early = exited.then(([code, signal]) => expect.unreachable(`Worker exited early: ${code ?? signal}`));
    try {
      child.send({ port: at.port, worker, projectId });
      const [ready] = await Promise.race([once(child, "message"), early]);
      if (ready !== "ready") expect.unreachable();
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
      if (!child.kill("SIGKILL")) expect.unreachable();
      expect(await exited).toStrictEqual([null, "SIGKILL"]);
    } finally {
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
      await exited;
      if (admin.getTransactionStatus() === "T") await admin.query("rollback");
    }
    // The backend can still be waiting inside the trigger when its client dies.
    const deadline = Date.now() + 30_000;
    while ((await admin.query("select from pg_stat_activity where application_name=$1", [name])).rowCount) {
      if (!(Date.now() < deadline)) expect.unreachable("The killed worker's connection did not close");
      await setTimeout(2);
    }
  }

  async function proveKill(kind: TurnWrite["kind"], stop: Stop) {
    const admin = await login("factory");
    deferLiveCleanup(() => admin.end());
    const projectId = crypto.randomUUID();
    if (!validateProjectId(projectId)) expect.unreachable();
    await admin.query("insert into public.projects values ($1,1,2,1)", [projectId]);
    await admin.query("insert into public.project_grants values (decode($2,'hex'),$1,2,1,1)", [projectId, key(worker)]);
    const run = await setupRun("writer", projectId);
    const { ctx } = run;
    const call = await prepareWrite(run, kind);
    const snapshot = async () => (await admin.query(snapshotSql, [projectId])).rows[0] ?? expect.unreachable();
    const before = await snapshot();
    await killWriter(admin, projectId, call, stop);
    const cut = await snapshot();
    const committed = stop === "after commit";
    if (!committed) expect(cut).toStrictEqual(before);

    const answer = await write(ctx, call);
    const afterAll = await snapshot();
    const changed = [...watched].filter((table) => !isDeepStrictEqual(before[table], afterAll[table]));
    expect(changed.sort()).toStrictEqual([...changes[kind]].sort());
    if (committed) expect(cut).toStrictEqual(afterAll);
    const repeat = await write(ctx, call);
    if (call.kind === "release") {
      expect(answer).toStrictEqual({ variant: committed ? "already_released" : "released" });
      expect(repeat).toStrictEqual({ variant: "already_released" });
    } else expect(repeat).toStrictEqual(answer);
    expect(await snapshot()).toStrictEqual(afterAll);
    if (call.kind === "admit")
      expect(answer).toStrictEqual({ variant: "granted", reservationIds: ["grant"], generation: 1, hostId: "host" });
    if (call.kind === "bind") expect(answer).toStrictEqual(call.batch);
    if (call.kind === "stage")
      expect<unknown>((await session.readMailbox(ctx, call.request)).staged).toStrictEqual([answer]);
    if (call.kind === "abandon")
      expect(answer).toStrictEqual({
        variant: "abandoned",
        logicalTurn: call.request.logicalTurn,
        event: call.request.event,
      });
    if (call.kind === "reserve")
      expect<unknown>(answer).toStrictEqual(await session.readReservation(ctx, call.request));
    if (call.kind === "fence")
      expect<unknown>(answer).toStrictEqual((await session.readRunState(ctx, call.request.runId))?.fence);
    if (call.kind === "checkpoint") {
      expect<unknown>(answer).toStrictEqual(await session.readCommit(ctx, call.request));
      const rows = await admin.query(
        "select delivery_id, delivery->>'state' as state from public.deliveries where project_id=$1 order by 1",
        [projectId],
      );
      expect(rows.rows).toStrictEqual([
        { delivery_id: "letter", state: "acknowledged" },
        { delivery_id: "reply", state: "pending" },
      ]);
    }
    if (!committed) return 0;
    // Only the committed call leaves its write count. Stop a fresh worker at each of those writes.
    const [row] = (await admin.query("select n from public.write_counts where worker=$1", [`kill-${projectId}`])).rows;
    const count = Number(row?.n);
    if (!(count >= changes[kind].length && count < 50)) expect.unreachable();
    return count;
  }

  // A lost worker must leave either the entire change or none of it. A replacement repeats the exact request.
  // How many rows each kind writes. Each stop is a test of its own, so its connections close before the next one opens some.
  const writes: Record<TurnWrite["kind"], number> = {
    fence: 5,
    reserve: 2,
    abandon: 1,
    bind: 2,
    stage: 1,
    checkpoint: 12,
    admit: 3,
    release: 2,
  };
  for (const kind of Object.keys(writes) as TurnWrite["kind"][])
    for (const stop of [
      "after commit",
      "before begin",
      ...Array.from({ length: writes[kind] }, (_, n) => n + 1),
    ] as const)
      it(`killing the worker before begin, after each row write and before the commit reply: ${kind}, ${stop}`, async () => {
        await watchWrites();
        const count = await proveKill(kind, stop);
        if (stop === "after commit") expect(count).toBe(writes[kind]);
      });

  // The caller can't know whether a write whose reply was lost took place, so the same call must find it.
  it("a repeated turn write after a lost commit reply finds the first one", async () => {
    const { owner, base, start } = await setupRun("lost");
    const { wire, at } = await relay();
    const db = openRepositories({ ...at, max: 1, ready: { open: true } });
    deferLiveCleanup(() => db.close());
    const scope = await db.resolveScope(worker, p1);
    if (!scope.ok) expect.unreachable();
    const ctx = scope.value;
    const twice = async <T>(write: () => Promise<T>) => {
      wire.commit = "lose";
      await expect(write()).rejects.toMatchObject(code("uncertain"));
      wire.commit = "deliver";
      return write();
    };
    const turn = await twice(() => session.reserveTurn(ctx, { ...base, requestId: "lost-turn" }, runRules));
    if (turn.logicalTurnSeq !== 1) expect.unreachable();
    const { batch, command } = turnInput(turn, base.fence);
    const input = commandForBatch(command);
    await twice(() => session.bindBatch(ctx, input, batch, channelRules, digest("objective")));
    const staged = await twice(() => session.stageMessage(ctx, input, proposedMessage("lost-text"), channelRules));
    if (staged.requestIdentity.publicationSlot !== 1) expect.unreachable();
    const saved = await twice(() => session.commitTurn(ctx, command, completion(command), channelRules));
    expect(saved.checkpointId).toBe(command.checkpointId);
    const [turns] = (await owner.query("select count(*)::int as n from public.turns where assignment_id='lost'")).rows;
    if (turns?.n !== 1) expect.unreachable();
    const attempt = { ...start, requestId: "lost-second", attemptId: aFence({ attemptId: "lost-second" }).attemptId };
    if ((await twice(() => session.fenceAttempt(ctx, attempt, runRules))).generation !== 2) expect.unreachable();
  });

  // Mail bound to a turn that ends without a checkpoint would otherwise never reach the assignment again.
  it("an abandoned turn gives its mail back to the next one and ends its staged rows", async () => {
    const sender = await setupRun("mail-from");
    const { ctx, base, reserve, bump, start, request, data, receipt } = await setupRun("mail-to");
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
      expect(await scan()).toStrictEqual(found);
      expect(found.pendingDeliveryIds).toStrictEqual(["letter"]);
      const { batch } = turnInput(logicalTurn, fence);
      const bound = { ...batch, variant: "bound" as const, deliveryIds: ["letter"] };
      await session.bindBatch(ctx, input, bound, channelRules, digest("objective"));
      return { input, found };
    };
    const one = await bindLetter("one", base.fence);
    expect(one.found.abandonedStagedRequests).toStrictEqual([]);
    const reply = await session.stageMessage(ctx, one.input, proposedMessage("reply"), channelRules);
    const shown = await session.readMailbox(ctx, one.input);
    expect(shown.pending).toStrictEqual([]);
    expect(shown.staged).toStrictEqual([reply]);
    expect(shown.bound.map(({ delivery, message }) => [delivery.possibly_seen, message.body.value])).toStrictEqual([
      [false, { variant: "inline", data: { variant: "status", text: "ready" } }],
    ]);
    const fence = await bump("mail-next");
    await session.abandonTurn(ctx, { ...one.input, event: "fresh_rehydration" }, runRules);
    await session.recordAssembly(ctx, { ...request, fence, resumeFromDigest: receipt.assemblyDigest }, data);
    const two = await bindLetter("two", fence);
    expect(two.found.abandonedStagedRequests).toStrictEqual([reply.requestIdentity]);
    const ended = await sender.owner.query(
      "select request->>'state' as state from public.staged_messages where assignment_id='mail-to'",
    );
    expect(ended.rows.map((row) => row.state)).toStrictEqual(["abandoned"]);
    const [again] = (await session.readMailbox(ctx, two.input)).bound;
    if (again?.delivery.possibly_seen !== true) expect.unreachable();

    const dead = { variant: "dead_run", projectId: p1, runId: start.runId } as const;
    await expect(session.scanMailbox(ctx, dead, channelRules)).rejects.toThrow(
      /invalid_request: the run has not ended/,
    );
    await session.fenceAttempt(
      ctx,
      { variant: "stop", runId: start.runId, requestId: "mail-stop", projectId: p1 },
      runRules,
    );
    await session.abandonTurn(ctx, { ...two.input, event: "stop_or_cancel" }, runRules);
    await endRun(ctx, start.runId);
    expect((await session.scanMailbox(ctx, dead, channelRules)).pendingDeliveryIds).toStrictEqual(["letter"]);
    await expect(
      session.redirectDelivery(ctx, { projectId: p1, deliveryId: "letter", deadRunId: start.runId }),
    ).rejects.toThrow(
      expect.toSatisfy((error) => error instanceof session.StorageRefusal && error.code === "invalid_request"),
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
  it("a run transition is decided on the locked state, repeats by request and inherits raised labels", async () => {
    const { owner, base, reserve } = await setupRun("decided");
    const { runId } = base.fence;
    const { wire, at } = await relay();
    const db = openRepositories({ ...at, max: 1, ready: { open: true } });
    deferLiveCleanup(() => db.close());
    const scope = await db.resolveScope(worker, p1);
    if (!scope.ok) expect.unreachable();
    const ctx = scope.value;
    const logicalTurn = await reserve("held");
    const held = { logicalTurn, fence: base.fence };
    const first = await session.readRunState(ctx, runId);
    if (!first) expect.unreachable();
    expect(first.state).toStrictEqual({ runId, tag: "requested" });
    expect([first.fence, first.reason, first.turn]).toStrictEqual([base.fence, "new_attempt", held]);

    let calls = 0;
    const grant = () =>
      session.recordRunTransition(
        ctx,
        transition(runId, 1, "requested", "provisioning"),
        (state, reserved) => {
          calls++;
          expect([state, reserved]).toStrictEqual([{ runId, tag: "requested" }, held]);
          return { event: { type: "slots_granted" } as const };
        },
        runRules,
        runFact(runId, `decided-${calls}`),
      );
    wire.commit = "lose";
    await expect(grant()).rejects.toMatchObject(code("uncertain"));
    wire.commit = "deliver";
    if ((await grant()).revision !== 1) expect.unreachable();
    if (calls !== 1) expect.unreachable();
    await expect(
      session.recordRunTransition(
        ctx,
        transition(runId, 1, "requested", "stopped"),
        () => ({}),
        runRules,
        runFact(runId, "x"),
      ),
    ).rejects.toThrow(/IDEMPOTENCY_CONFLICT/);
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
    expect((await session.readRunState(ctx, runId))?.state).toStrictEqual({ runId, tag: "cancelled" });
    const facts = await owner.query(
      "select id,labels from public.content_nodes where kind='ledger' and aggregate_kind='run' and aggregate_id=$1 order by id",
      [runId],
    );
    expect(facts.rows).toStrictEqual([
      { id: "decided-0", labels: clear },
      { id: "ended", labels: marked },
      { id: "unchanged", labels: clear },
    ]);

    // A command can arrive before the first attempt. The late attempt must then find the end.
    const early = aFence({ runId: "early", attemptId: "early-first" });
    expect(await session.readRunState(ctx, early.runId)).toBe(undefined);
    await endRun(ctx, early.runId);
    await expect(
      session.fenceAttempt(
        ctx,
        { variant: "new_attempt", requestId: "early", projectId: p1, runId: early.runId, attemptId: early.attemptId },
        runRules,
      ),
    ).rejects.toThrow(/attempt_superseded: the run has ended/);
  });

  // Each proof needs an empty project. A second project checks visibility under the same principal.
  async function freshProjects(name: string) {
    const { db, owner } = await repositories();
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
    if (!(local.ok && foreign.ok)) expect.unreachable();
    return { db, owner, ctx: local.value, other: foreign.value, who };
  }

  async function blockedWriter(owner: Client, table: string, blocker: number | null = null) {
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
      const [row] = (
        await owner.query(
          "select pid from pg_locks where not granted and coalesce($1::int,pg_backend_pid())=any(pg_blocking_pids(pid))",
          [blocker],
        )
      ).rows;
      if (typeof row?.pid === "number") return row.pid;
    }
    expect.unreachable(`Missing blocked writer for ${table}`);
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
        left.then(() => expect.unreachable("First writer bypassed barrier")),
      ]);
      const right = secondWrite();
      await Promise.race([
        blockedWriter(owner, table, pid),
        right.then(() => expect.unreachable("Second writer bypassed project lock")),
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
    if (!validateItemId(id)) expect.unreachable();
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

  async function publishing(name: string) {
    const project = await freshProjects(name);
    const { ctx, db, owner } = project;
    const client = proofChannels(name);
    await enrol(owner, client.actor, [[ctx.projectId, "owner"]]);
    const scope = await db.resolveScope(client, ctx.projectId);
    if (!scope.ok) expect.unreachable();
    const start = ticketStarter(scope.value);
    await owner.query(`set app.project_id='${ctx.projectId}'`);
    async function publish(id: string) {
      const { resultingRef } = await start(id, id);
      if (!resultingRef) expect.unreachable();
      const item = stageItem(project, resultingRef.id);
      const stage = { itemId: item.itemId, traversalId: "ship" };
      await item.enter(1, "ship", "delivery");
      expect(await item.take("ship", id)).toBe("granted");
      const wait = (publication = id) => session.startDeliveryWait(ctx, { ...stage, publication });
      if ((await wait()).variant !== "refused") expect.unreachable();
      // The target branch can break before anything was sent. The delivery takes its claim again afterwards.
      if ((await session.startDeliveryWait(ctx, { ...stage, publication: null })).variant !== "waiting")
        expect.unreachable();
      expect(await session.endDeliveryWait(ctx, stage)).toBe("granted");
      expect(await item.take("ship", id)).toBe("granted");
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
  it("only a settled publication gives up the delivery and its place", async () => {
    const { ctx, owner, start, publish } = await publishing("publication");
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
    expect(await a.wait()).toStrictEqual({ variant: "refused", reason: "cannot_wait" });
    if ((await start("blocked", "two")).disposition !== "declined") expect.unreachable();
    await owner.query(`update public.steps set receipt='{"tag":"verified"}' where operation_id='push'`);
    // An operation of the item that published nothing says nothing about a pull request.
    expect(await a.wait("push")).toStrictEqual({ variant: "refused", reason: "cannot_wait" });
    if ((await a.wait()).variant !== "waiting") expect.unreachable();
    const stored = async () =>
      (
        await owner.query(
          "select waiting_at,requested_at,claim_id from public.delivery_waits join public.stage_turns using(project_id,item_id,traversal_id)",
        )
      ).rows;
    const firstWait = await stored();
    if (!firstWait[0]?.waiting_at) expect.unreachable();
    if (firstWait[0]?.claim_id !== null) expect.unreachable();
    await a.wait();
    expect(await stored()).toStrictEqual(firstWait);
    expect(await a.take("ship", "one")).toBe("waiting");
    expect(await listStageTurns(ctx, "delivery")).toStrictEqual([]);
    if ((await start("duplicate", "one")).resultingRef?.kind !== "running_item") expect.unreachable();
    expect((await session.readOpenIntake(ctx))?.itemId).toBe(a.itemId);
    const b = await publish("two");
    expect((await session.readAdmission(ctx)).activeItemIds).toStrictEqual([a.itemId, b.itemId]);
    expect(await a.resume()).toBe("waiting");
    await b.move(2, "running", "stopping");
    await b.move(3, "stopping", "cancelled");
    if ((await start("late", "three")).disposition !== "declined") expect.unreachable();
    expect(await a.resume()).toBe("granted");
    expect(await a.resume()).toBe("granted");
    expect(await a.take("ship", "again")).toBe("granted");
    await a.wait();
    await a.enter(2, "fix", "agent");
    await expect(a.resume()).rejects.toMatchObject({ code: "stale_revision" });
    expect(await a.take("fix", "writer")).toBe("granted");
    if ((await start("after", "three")).disposition !== "declined") expect.unreachable();
  });

  // Polling order must not decide who goes first, and a cancellation must not leave a reservation behind.
  it("the first request goes on first even after a retry", async () => {
    const { ctx, owner, publish } = await publishing("return-order");
    const a = await publish("one");
    await a.wait();
    const b = await publish("two");
    await b.wait();
    const c = await publish("three");
    expect(await b.resume()).toBe("waiting");
    expect(await a.resume()).toBe("waiting");
    expect(await b.resume()).toBe("waiting");
    await c.wait();
    expect(await a.resume()).toBe("waiting");
    expect(await b.resume()).toBe("granted");
    expect(await a.resume()).toBe("waiting");
    await a.move(2, "running", "stopping");
    const left = `select from public.delivery_waits where item_id='${a.itemId}' and (waiting_at,requested_at) is distinct from (null,null)`;
    if ((await owner.query(left)).rowCount !== 0) expect.unreachable();
    await expect(a.resume()).rejects.toMatchObject({ code: "stale_revision" });
    await a.move(3, "stopping", "cancelled");
    await expect(a.resume()).rejects.toMatchObject({ code: "stale_revision" });
    expect((await session.readAdmission(ctx)).activeItemIds.toSorted()).toStrictEqual([c.itemId, b.itemId]);
    await b.wait();
    expect(await c.resume()).toBe("granted");
  });

  // Both see the one free place. Only the lock of the starts keeps them from taking it together.
  it("a delivery that goes on and a new start take turns", async () => {
    const { ctx, owner, start, publish } = await publishing("return-race");
    const a = await publish("one");
    await a.wait();
    await owner.query("begin");
    await owner.query("select pg_advisory_xact_lock(hashtextextended($1, 3))", [ctx.projectId]);
    const back = a.resume();
    await waitBehind(owner, 1);
    const late = start("late", "two");
    await waitBehind(owner, 2);
    await owner.query("commit");
    expect(await back).toBe("granted");
    expect((await late).decline?.recovery).toStrictEqual({ variant: "ref", recoveryRef: `open_item:${a.itemId}` });
  });

  // Two workers can race for a traversal. Holding it must leave every other item free to run.
  it("stage turns grant one claimant per traversal, including across retries and pauses", async () => {
    const project = await freshProjects("claimants");
    const { ctx, other, owner } = project;
    const a = stageItem(project, "a");
    const b = stageItem(project, "b");
    await a.enter(1, "first", "agent");
    await b.enter(1, "first", "agent");
    expect(
      await raceWrites(
        owner,
        "stage_turns",
        () => a.take("first", "one"),
        () => a.take("first", "two"),
      ),
    ).toStrictEqual(["granted", "waiting"]);
    await b.move(2, "running", "paused");
    expect(await b.take("first", "one")).toBe("waiting");
    await b.move(3, "paused", "running");
    expect(await b.take("first", "two")).toBe("granted");
    expect(await listStageTurns(other, "agent")).toStrictEqual([]);
    await a.move(2, "running", "paused");
    expect(await a.take("first", "one")).toBe("granted");
    expect(await a.take("first", "two")).toBe("waiting");
    expect((await listStageTurns(ctx, "agent")).map((turn) => turn.held)).toStrictEqual([true, true]);
  });

  // No worker can take a discarded traversal, even when it left no output and its stage was visited again.
  it("stage turns hand off atomically and queue returns before new work in arrival order", async () => {
    const project = await freshProjects("handoff");
    const { ctx } = project;
    const a = stageItem(project, "a");
    const b = stageItem(project, "b");
    const fresh = stageItem(project, "fresh");
    await a.enter(1, "first", "agent");
    expect(await a.take("first", "one")).toBe("granted");
    await a.enter(2, "second", "delivery");
    await expect(a.take("first", "one")).rejects.toThrow(/stale_revision/);
    expect(await listStageTurns(ctx, "agent")).toStrictEqual([]);
    await b.enter(1, "other", "delivery");
    expect(await a.take("second", "one")).toBe("granted");
    expect(await b.take("other", "two")).toBe("waiting");
    expect(await b.take("other", "one")).toBe("waiting");
    await fresh.enter(1, "new", "agent");
    // The edge is checked after the handoff. Its refusal must roll both writes back.
    await expect(a.enter(3, "again", "agent", 0)).rejects.toThrow(/Invalid edge/);
    expect(await a.take("second", "one")).toBe("granted");
    await a.enter(3, "again", "agent", 1);
    expect(await b.take("other", "two")).toBe("granted");
    await b.enter(2, "retry", "agent");
    expect(await listStageTurns(ctx, "delivery")).toStrictEqual([]);
    expect(await listStageTurns(ctx, "agent")).toStrictEqual([
      { itemId: "a", traversalId: "again", sequence: 5, returned: true, held: false },
      { itemId: "b", traversalId: "retry", sequence: 6, returned: true, held: false },
      { itemId: "fresh", traversalId: "new", sequence: 4, returned: false, held: false },
    ]);
    await expect(a.enter(4, "second", "delivery")).rejects.toThrow(/Invalid traversal/);
    expect(await a.take("again", "two")).toBe("granted");
    await a.enter(3, "again", "agent", 1);
    expect(await a.take("again", "one")).toBe("waiting");
    expect(await a.take("again", "two")).toBe("granted");
    expect(await fresh.take("new", "three")).toBe("waiting");
    expect(await b.take("retry", "two")).toBe("granted");
    expect(await fresh.take("new", "three")).toBe("granted");
  });

  async function deliveryPair(name: string, second = "trv_after_approval_b", first = "a") {
    const project = await freshProjects(name);
    const { db, ctx, owner } = project;
    const { projectId } = ctx;
    const client = proofChannels(`${name}-owner`);
    await enrol(owner, client.actor, [[projectId, "owner"]]);
    const context = await db.resolveScope(client, projectId);
    if (!context.ok) expect.unreachable();
    const write = deskWrite(context.value, client);
    async function queue(id: string, traversalId: string) {
      const item = stageItem(project, id);
      const { itemId } = item;
      await item.enter(1, traversalId, "delivery");
      async function ask(approvalId: string, previousApprovalId?: string, pass: Record<string, string> = {}) {
        const scope = gateScope(approvalId);
        const assessment = {
          gateKind: "ship",
          scope: { projectId, itemId, traversalId, ...pass },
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
      return { ...item, ask, claim: (claimId: string) => item.take(traversalId, claimId) };
    }
    const a = await queue(first, "trv_after_approval_a");
    const b = await queue("b", second);
    const close = (id: string) => write(async ({ area }) => ({ result: await area.close(id, "digest_changed") }));
    const withdraw = (id: string) =>
      write(async ({ area }) => ({ result: await area.withdraw(id, gateScope(id).scopeDigest) }));
    return { a, b, ctx, owner, close, withdraw, start: ticketStarter(context.value) };
  }

  // An earlier unanswered gate cannot outrank an approved change. A read cannot grant or clear a claim.
  it("delivery order follows approvals on its snapshot without taking a turn", async () => {
    const { a, b, ctx, withdraw } = await deliveryPair("order");
    const order = () => session.readTogether(ctx, (read) => read.deliveryOrder());
    const first = await a.ask("first");
    const second = await b.ask("second");
    expect((await order()).next).toStrictEqual({ variant: "undecided" });
    await second();
    expect<unknown>((await order()).next).toStrictEqual({ variant: "ordered", itemIds: ["b"] });
    await first();
    expect<unknown>((await order()).next).toStrictEqual({ variant: "ordered", itemIds: ["a", "b"] });
    expect(await a.claim("first")).toBe("granted");
    await withdraw("first");
    // The next grant clears the lapsed claim, so nobody holds the turn.
    expect<unknown>(await order()).toStrictEqual({
      holder: { variant: "none" },
      next: { variant: "ordered", itemIds: ["b"] },
    });
    expect(await b.claim("second")).toBe("granted");
    expect((await order()).next).toStrictEqual({ variant: "undecided" });
  });

  // The earlier waiter needs its own assessment. Once both qualify, queue order wins even across workers.
  it("delivery claims require approval for this traversal and serialize competing grants", async () => {
    const { a, b, owner } = await deliveryPair("approved-turns");
    expect(await a.claim("current")).toBe("waiting");
    const earlier = await a.ask("earlier", undefined, { traversalId: "another-pass" });
    await earlier();
    expect(await a.claim("earlier")).toBe("waiting");
    const extra = await a.ask("run", "earlier", { runId: "run" });
    await extra();
    expect(await a.claim("run")).toBe("waiting");
    const approveA = await a.ask("current", "run");
    const approveB = await b.ask("other");
    await Promise.all([approveA(), approveB()]);
    expect(await a.claim("other")).toBe("waiting");
    expect(await b.claim("other")).toBe("waiting");
    expect(
      await raceWrites(
        owner,
        "stage_turns",
        () => a.claim("current"),
        () => b.claim("other"),
      ),
    ).toStrictEqual(["granted", "waiting"]);
    expect(await a.claim("current")).toBe("granted");
  });

  it("a recorded merge frees delivery while the running item waits without an agent", async () => {
    const { a, b, ctx, owner, start } = await deliveryPair("merged-turn", undefined, "item-first-1");
    await owner.query(`set app.project_id='${ctx.projectId}'`);
    await owner.query(
      "insert into public.admission_policy (project_id,mode,max_open,revision,draining) values ($1,'auto',2,1,false)",
      [ctx.projectId],
    );
    if ((await start("first", "first")).disposition !== "applied") expect.unreachable();
    if ((await start("pending", "pending")).disposition !== "applied") expect.unreachable();
    await (await a.ask("first"))();
    await (await b.ask("second"))();
    expect(await a.claim("first")).toBe("granted");
    expect(await b.claim("second")).toBe("waiting");
    const places = () => readTogether(ctx, (read) => read.automaticPlaces());
    expect(await places()).toBe(0);
    await owner.query("update public.approvals set state='consumed' where approval_id='first'");
    await keepShipRecord(ctx, "accepted", "merge", async () => ({
      body: {},
      turn: { itemId: a.itemId, traversalId: "trv_after_approval_a" },
    }));
    expect(await b.claim("second")).toBe("granted");
    if ((await readItem(ctx, a.itemId))?.status !== "running") expect.unreachable();
    // Only the start that has yet to enter its first stage needs an agent.
    expect(await places()).toBe(1);
    // Nobody else notices when the workflow of a merged item is gone.
    const lost = async (state: "open" | "closed" | "missing") => {
      const reports: string[] = [];
      await session.recoverStageTurns(ctx, {
        inspect: async (w) =>
          w.kind === "work_item" && w.itemId === a.itemId ? { state, runs: [] } : { state: "open" },
        signal: new AbortController().signal,
        clean: async () => expect.unreachable("no turn to clean"),
        probe: async () => expect.unreachable("no shipment"),
        report: (line) => reports.push(line),
      });
      return reports;
    };
    expect(await lost("open")).toStrictEqual([]);
    expect(await lost("closed")).toStrictEqual([
      `Cannot recover ${a.itemId}: missing execution ID, start or position. Will retry.`,
    ]);
    expect(await lost("missing")).toStrictEqual([`Cannot confirm workflow closure for ${a.itemId}`]);
    // The merged item gave up its place, so another ticket starts. It is still open for everything else.
    if ((await start("third", "third")).disposition !== "applied") expect.unreachable();
    expect(JSON.stringify(await start("fourth", "fourth"))).toMatch(/open_item:item-pending-1/);
    if (!(await session.readAdmission(ctx)).activeItemIds.includes(a.itemId)) expect.unreachable();
    // With room to spare, only an agent can be missing.
    await owner.query(
      `update public.intakes set record=record || '{"disposition":"dismissed","rejectionRef":"source_update_failed"}'
     where source_object_id='third'`,
    );
    await owner.query("update public.admission_policy set max_open=4");
    expect(await places()).toBe(1);
    await a.enter(2, "next", "agent");
    expect(await places()).toBe(0);
  });

  // Pause the grant while the earlier approval is being answered. The answer cannot displace the winner.
  it("an earlier pending delivery gives way even when its approval races the grant", async () => {
    const { a, b, ctx, owner } = await deliveryPair("pending-turn");
    const approveA = await a.ask("first");
    const approveB = await b.ask("second");
    await approveB();
    expect(await a.claim("first")).toBe("waiting");
    expect(await raceWrites(owner, "stage_turns", () => b.claim("second"), approveA)).toStrictEqual([
      "granted",
      "approved",
    ]);
    expect(await a.claim("first")).toBe("waiting");
    // The broker has used up the approval. The holder can still retry its grant.
    await owner.query(`set app.project_id='${ctx.projectId}'`);
    await owner.query("update public.approvals set state='consumed' where approval_id='second'");
    expect(await a.claim("first")).toBe("waiting");
    expect(await b.claim("second")).toBe("granted");
  });

  it("a new ship gate after consumption yields the turn until the next approval can claim it", async () => {
    const { a, b, ctx, owner, withdraw } = await deliveryPair("consumed-turn");
    const first = await a.ask("first");
    await first();
    expect(await a.claim("first")).toBe("granted");
    await owner.query(`set app.project_id='${ctx.projectId}'`);
    await owner.query("update public.approvals set state='consumed' where approval_id='first'");
    const rival = await b.ask("rival");
    await rival();
    expect(await b.claim("rival")).toBe("waiting");
    const next = await a.ask("next", "first");
    expect(await b.claim("rival")).toBe("granted");
    await next();
    expect(await a.claim("next")).toBe("waiting");
    await withdraw("rival");
    expect(await a.claim("next")).toBe("granted");
  });

  // A near match would opt in by mistake if the underscores were SQL wildcards.
  it("an approved delivery cannot take a legacy holder's turn during its approval wait", async () => {
    const { a, b } = await deliveryPair("legacy-turn", "trvXafterXapprovalXb");
    const approveA = await a.ask("first");
    expect(await b.claim("legacy-worker")).toBe("granted");
    await b.ask("legacy");
    await approveA();
    expect(await a.claim("first")).toBe("waiting");
    expect(await b.claim("legacy-worker")).toBe("granted");
  });

  it("a delivery waiting for a second approval yields its claim only while running and settled", async () => {
    const { a, b, ctx, owner, close } = await deliveryPair("joined-turn");
    const approveA = await a.ask("original");
    await approveA();
    expect(await a.claim("original")).toBe("granted");
    const approveB = await b.ask("second");
    await approveB();
    await a.ask("overlap");
    expect(await b.claim("second")).toBe("waiting");
    await close("overlap");
    const joined = await a.ask("joined", "original");
    await a.move(2, "running", "paused");
    const holder = async () => (await session.readTogether(ctx, (read) => read.deliveryOrder())).holder.variant;
    expect(await holder()).toBe("held");
    expect(await b.claim("second")).toBe("waiting");
    await a.move(3, "paused", "running");
    expect(await holder()).toBe("none");
    await owner.query(`set app.project_id='${ctx.projectId}'`);
    await owner.query(
      `insert into public.operations values
    ($1,'ship','ship','digest','{"scope":{"itemId":"a"}}','needs_owner','digest','{}')`,
      [ctx.projectId],
    );
    expect(await holder()).toBe("held");
    expect(await b.claim("second")).toBe("waiting");
    expect(await a.claim("original")).toBe("waiting");
    expect(await a.claim("joined")).toBe("waiting");
    if ((await listStageTurns(ctx, "delivery"))[0]?.held !== true) expect.unreachable();
    await owner.query("update public.operations set state='refused' where operation_id='ship'");
    expect(await raceWrites(owner, "stage_turns", () => b.claim("second"), joined)).toStrictEqual([
      "granted",
      "approved",
    ]);
    expect(await listStageTurns(ctx, "delivery")).toStrictEqual([
      { itemId: "a", traversalId: "trv_after_approval_a", sequence: 1, returned: false, held: false },
      { itemId: "b", traversalId: "trv_after_approval_b", sequence: 2, returned: false, held: true },
    ]);
    expect(await a.claim("joined")).toBe("waiting");
    await close("second");
    await b.enter(2, "fix", "agent");
    expect(await a.claim("joined")).toBe("granted");
  });

  // Why: the holder has pushed and may be waiting for the target branch, which only this repair makes green again.
  it("a repair takes its delivery turn beside the holder once it is approved", async () => {
    const { a, b, ctx, owner, start } = await deliveryPair("repair-turn", undefined, "item-red-1");
    if ((await start("red", "red")).disposition !== "applied") expect.unreachable();
    await (await b.ask("holder"))();
    expect(await b.claim("holder")).toBe("granted");
    await owner.query(`set app.project_id='${ctx.projectId}'`);
    await owner.query(
      `insert into public.operations values
    ($1,'ship','ship','digest','{"scope":{"itemId":"b"}}','needs_owner','digest','{}')`,
      [ctx.projectId],
    );
    const approve = await a.ask("repair");
    await owner.query(
      `update public.intakes set record=replace(record::text,'"tracker"',to_jsonb($1::text)::text)::jsonb
     where item_id='item-red-1'`,
      [session.REPAIR_SOURCE],
    );
    expect(await a.claim("repair")).toBe("waiting");
    await approve();
    expect(await a.claim("repair")).toBe("granted");
    const { holder } = await session.readTogether(ctx, (read) => read.deliveryOrder());
    if ((holder.variant === "held" && holder.itemId) !== "b") expect.unreachable();
  });

  // Why: a change can wait in the host's merge queue for half an hour. The queue orders the merges, so the next needn't wait.
  it("a delivery waits for the holder only until the holder's merge was sent to the host's queue", async () => {
    const { a, b, ctx, owner } = await deliveryPair("queued-turn");
    await (await b.ask("holder"))();
    expect(await b.claim("holder")).toBe("granted");
    await (await a.ask("next"))();
    await owner.query(`set app.project_id='${ctx.projectId}'`);
    await owner.query(
      `insert into public.operations values
    ($1,'ship','ship','digest','{"scope":{"itemId":"b"}}','needs_owner','digest','{}')`,
      [ctx.projectId],
    );
    expect(await a.claim("next")).toBe("waiting");
    // The operation has ended without the merge: the mark stays in the record, and the holder still has its claim.
    await owner.query(`update public.operations set state='refused',body='{"queued":true}'`);
    expect(await a.claim("next")).toBe("waiting");
    await owner.query("update public.operations set state='needs_owner'");
    expect(await a.claim("next")).toBe("granted");
    expect(await b.claim("holder")).toBe("granted");
  });

  // Nobody polls while the replacement is pending. The holder itself must clear the old claim.
  it("a delivery can take its next approved turn without another claimant", async () => {
    const { a, withdraw } = await deliveryPair("next-turn");
    const first = await a.ask("first");
    await first();
    expect(await a.claim("first")).toBe("granted");
    const next = await a.ask("next", "first");
    await next();
    expect(await a.claim("next")).toBe("granted");
    await withdraw("next");
    expect(await a.claim("next")).toBe("waiting");
  });

  it("a replacement approval cannot carry a claim past an earlier waiter", async () => {
    const { a, b, ctx, withdraw } = await deliveryPair("reorder-turn");
    const earlier = await a.ask("earlier");
    const first = await b.ask("first");
    await first();
    expect(await b.claim("first")).toBe("granted");
    const next = await b.ask("next", "first");
    const order = () => session.readTogether(ctx, (read) => read.deliveryOrder());
    const holder = { variant: "none" };
    expect<unknown>(await order()).toStrictEqual({ holder, next: { variant: "undecided" } });
    await earlier();
    await next();
    expect<unknown>(await order()).toStrictEqual({ holder, next: { variant: "ordered", itemIds: ["a", "b"] } });
    expect(await b.claim("first")).toBe("waiting");
    expect(await b.claim("next")).toBe("waiting");
    expect(await a.claim("earlier")).toBe("granted");
    await withdraw("earlier");
    expect(await b.claim("next")).toBe("granted");
  });

  // A waiter cannot jump a return by polling first. A paused return must not stall the queue.
  it("stage turns grant the oldest runnable return before fresh work", async () => {
    const project = await freshProjects("priority");
    const fresh = stageItem(project, "fresh");
    const back = stageItem(project, "back");
    await fresh.enter(1, "new", "agent");
    await back.enter(1, "ship", "delivery");
    await back.take("ship", "one");
    await back.enter(2, "fix", "agent");
    expect(await fresh.take("new", "two")).toBe("waiting");
    await back.move(3, "running", "paused");
    expect(await fresh.take("new", "two")).toBe("granted");
  });

  // A stage without a turn ends the previous claim. Closing a delivery must preserve its release time.
  it("stage turns release on unqueued entry and only once across delivery and closure", async () => {
    const project = await freshProjects("release-turn");
    const { ctx, owner } = project;
    const a = stageItem(project, "a");
    await a.enter(1, "first", "agent");
    expect(await a.take("first", "one")).toBe("granted");
    await a.move(2, "running", "running", { enter: { stageId: "check", traversalId: "review" } });
    expect(await listStageTurns(ctx, "agent")).toStrictEqual([]);
    await a.enter(3, "last", "delivery");
    expect(await a.take("last", "two")).toBe("granted");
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
    expect(await listStageTurns(ctx, "delivery")).toStrictEqual([]);
    await owner.query(`set app.project_id='${ctx.projectId}'`);
    const released = async () =>
      (await owner.query("select released_at::text from public.stage_turns where traversal_id='last'")).rows[0]
        ?.released_at;
    const at = await released();
    if (!at) expect.unreachable();
    const delivered = () => session.readTogether(ctx, (read) => read.deliveredAt(a.itemId));
    const deliveredAt = await delivered();
    if (!deliveredAt) expect.unreachable();
    const lost = async (meanwhile?: () => Promise<unknown>) => {
      const reports: string[] = [];
      await session.recoverStageTurns(ctx, {
        async inspect() {
          await meanwhile?.();
          return { state: "closed", runs: [] };
        },
        signal: new AbortController().signal,
        clean: async () => expect.unreachable("no turn to clean"),
        probe: async () => expect.unreachable("no shipment"),
        report: (line) => reports.push(line),
      });
      return reports;
    };
    // A delivered item keeps its place until it is closed, so a workflow lost in between must show.
    expect(await lost()).toStrictEqual([
      `Cannot recover ${a.itemId}: missing execution ID, start or position. Will retry.`,
    ]);
    // The end can be stored between the list and the look at the workflow.
    expect(await lost(() => a.move(5, "delivered", "closed"))).toStrictEqual([]);
    expect(await delivered()).toStrictEqual(deliveredAt);
    expect(await released()).toBe(at);
    expect(await listStageTurns(ctx, "delivery")).toStrictEqual([]);
  });

  // A stop must leave the delivery occupied until the workflow records the end of its outstanding effects.
  it("stage turns stay held through stopping and release once on cancellation", async () => {
    const project = await freshProjects("cancel-turn");
    const a = stageItem(project, "a");
    const b = stageItem(project, "b");
    await a.enter(1, "last", "delivery");
    await b.enter(1, "queued", "delivery");
    expect(await a.take("last", "one")).toBe("granted");
    await b.move(2, "running", "stopping");
    await expect(b.take("queued", "two")).rejects.toThrow(/stale_revision/);
    await a.move(2, "running", "stopping");
    await expect(a.take("last", "one")).rejects.toThrow(/stale_revision/);
    expect(await listStageTurns(project.ctx, "delivery")).toStrictEqual([
      { itemId: "a", traversalId: "last", sequence: 1, returned: false, held: true },
    ]);
    const cancel = () => a.move(3, "stopping", "cancelled");
    expect(await cancel()).toStrictEqual(await cancel());
    expect(await listStageTurns(project.ctx, "delivery")).toStrictEqual([]);
    await expect(a.take("last", "one")).rejects.toThrow(/stale_revision/);
  });

  // Failure and cancellation can both precede cleanup on the host.
  for (const outcome of ["failed", "cancelled"] as const)
    it(`a terminal claim waits for the host after the item is ${outcome}`, async () => {
      const project = await freshProjects(outcome);
      const item = stageItem(project, "ticket");
      await item.enter(1, "work", "agent");
      await item.take("work", "one");
      if (outcome === "cancelled") {
        await item.move(2, "running", "stopping");
        await item.move(3, "stopping", outcome);
      } else await item.move(2, "running", outcome);
      if ((await listStageTurns(project.ctx, "agent")).length !== 1) expect.unreachable();
      expect(await session.hasOpenItems(project.ctx)).toBe(true);
      const next = stageItem(project, "next");
      await next.enter(1, "work", "agent");
      expect(await next.take("work", "two")).toBe("waiting");
    });

  // A route change cannot leave a live approval behind. Voiding it after failure must free the claim.
  it("delivery waits for approval closure on a return and after an outcome", async () => {
    const project = await freshProjects("approval-turn");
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
    await expect(item.enter(2, "fix", "agent")).rejects.toThrow(/stale_revision/);
    await item.move(2, "running", "failed");
    if ((await listStageTurns(ctx, "delivery")).length !== 1) expect.unreachable();
    await write("void", async ({ area }) => ({ result: await area.close("gate", "digest_changed") }));
    expect(await listStageTurns(ctx, "delivery")).toStrictEqual([]);
  });

  // An operation can outlast the stage that sent it.
  it("a pending shipment without a delivery turn still holds the build and the next delivery", async () => {
    const project = await freshProjects("shipment");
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
    await expect(old.enter(2, "fix", "agent")).rejects.toThrow(/stale_revision/);
    await old.move(2, "running", "failed");
    if ((await listStageTurns(ctx, "delivery")).length !== 1) expect.unreachable();
    // Even if the queue entry is lost, the operation alone is enough.
    await owner.query("update public.stage_turns set active=false,released_at=now()");
    expect(await session.hasOpenItems(ctx)).toBe(true);
    const next = stageItem(project, "next");
    await next.enter(1, "send", "delivery");
    expect(await next.take("send", "one")).toBe("waiting");
    // No recorded holder does not mean the queue is free to proceed.
    expect(await session.readTogether(ctx, (read) => read.deliveryOrder())).toStrictEqual({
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
  it("an abandoned stage turn needs a recorded end, closed children and a clean host", async () => {
    const project = await freshProjects("sweep");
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
        probe: async () => expect.unreachable("no shipment"),
        report: (line) => reports.push(line),
      });
      return (await listStageTurns(ctx, "agent")).length;
    };
    expect(await sweep(async () => closed)).toBe(1);
    expect(reports.pop()).toBe("Cannot recover ticket: missing execution ID, start or position. Will retry.");
    expect(await item.take("last", "holder")).toBe("granted");
    await item.move(3, "paused", "running");
    await recordApproval(
      ctx,
      { ...identity("sweep"), operation: "approval", input: 1 },
      approvalPolicy,
      async (ops) => {
        await ops.area.open({ scope: gateScope("sweep"), waiter: itemWait, bindingDigest });
        return { result: true };
      },
    );
    await item.move(4, "running", "stopping");
    await item.move(5, "stopping", "cancelled");
    expect(await sweep(async () => ({ state: "open" }))).toBe(1);
    expect(await session.listOpenApprovals(ctx, "ticket")).toStrictEqual(["sweep"]);
    for (const state of ["open", "missing", "incomplete"] as const)
      expect(await sweep(async () => ({ state, runs: [] }))).toBe(1);
    const runId = "child";
    if (!validateRunId(runId)) expect.unreachable();
    const child = { state: "closed", runs: [runId, runId] } as const;
    expect(await sweep(async (w) => (w.kind === "run" ? { state: "open" } : child))).toBe(1);
    expect(await sweep(async (w) => (w.kind === "run" ? { state: "missing" } : child))).toBe(1);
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
    expect(
      await sweep(async (w) => (w.kind === "run" && w.runId === "other" ? { state: "open" } : closed), false),
    ).toBe(1);
    if ((await session.readRunState(ctx, runId))?.state.tag !== "cancelled") expect.unreachable();
    expect(await session.listOpenApprovals(ctx, "ticket")).toStrictEqual([]);
    const inspected: string[] = [];
    expect(
      await sweep(async (w) => {
        if (w.kind === "run") inspected.push(w.runId);
        return { state: "closed", runs: ["unstored", "unstored"] };
      }),
    ).toBe(0);
    expect(inspected).toStrictEqual(["unstored"]);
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
  it("quota readings keep independent dates and evidence across partial, unavailable and repeated polls", async () => {
    const { ctx } = await freshProjects("quota-reader");
    const middle = "2026-01-01T01:00:00.000Z";
    const exhausted = report("limit", middle, short);
    const old = report("old", measured, { ...short, remaining: 80, limitReached: false }, long);
    expect(await observeQuota(ctx, 1, exhausted)).toStrictEqual({ variant: "accepted", revision: 1 });
    expect(await observeQuota(ctx, 2, old)).toStrictEqual({ variant: "accepted", revision: 2 });
    expect(await observeQuota(ctx, 3, exhausted)).toStrictEqual({ variant: "duplicate", currentRevision: 2 });
    expect(await observeQuota(ctx, 4, report("late", measured, long))).toStrictEqual({
      variant: "superseded",
      currentRevision: 2,
    });
    await observeQuota(ctx, 5, { ...subscription, variant: "unavailable", observedAt: later });
    expect(await readQuotaAccount(ctx, subscription)).toStrictEqual({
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
    expect((await readQuotaAccount(ctx, subscription))?.readings.map((r) => r.window)).toStrictEqual([clear, long]);
  });

  // Shared subscription names must not let a tenant see another tenant's allowance.
  it("quota is scoped by project, provider and opaque account", async () => {
    const { ctx, other } = await freshProjects("quota-member");
    await observeQuota(ctx, 1, report("first", measured, short));
    expect(await readQuotaAccount(other, subscription)).toBe(undefined);
    expect(await readQuotaAccount(ctx, { ...subscription, provider: "another" })).toBe(undefined);
    expect(await readQuotaAccount(ctx, { ...subscription, providerAccountRef: "another" })).toBe(undefined);
    await observeQuota(other, 1, report("second", later, long));
    expect((await readQuotaAccount(ctx, subscription))?.readings[0]?.window).toStrictEqual(short);
    expect((await readQuotaAccount(other, subscription))?.readings[0]?.window).toStrictEqual(long);
  });

  // Hold a changed account until the second poll waits. Reading before taking the lock would lose one window.
  it("concurrent quota observations merge against the last committed revision", async () => {
    const { ctx, owner } = await freshProjects("quota-writers");
    await observeQuota(ctx, 1, { ...subscription, variant: "unavailable", observedAt: measured });
    const held = Promise.withResolvers<void>();
    const first = recordQuotaActivity(ctx, { ...activity, effectSeq: 2 }, async ({ area }) => {
      const result = await area.observe(report("first", later, short));
      held.resolve();
      const deadline = Date.now() + 30_000;
      while (!(await owner.query("select from pg_locks where not granted")).rows.length)
        if (!(Date.now() < deadline)) expect.unreachable("The second poll did not wait for the account");
      return { result };
    });
    await Promise.race([held.promise, first]);
    const second = observeQuota(ctx, 3, report("second", later, long));
    expect(await Promise.all([first, second])).toStrictEqual([
      { variant: "accepted", revision: 2 },
      { variant: "accepted", revision: 3 },
    ]);
    expect((await readQuotaAccount(ctx, subscription))?.readings.map((r) => r.window)).toStrictEqual([short, long]);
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
  it("quota allows at most a minute ahead of the database clock", async () => {
    const { ctx, owner } = await freshProjects("quota-clock");
    const at = (await owner.query("select clock_timestamp() as at")).rows[0]?.at;
    if (!(at instanceof Date)) expect.unreachable();
    const ahead = (seconds: number) => new Date(at.getTime() + seconds * 1000).toISOString();
    jest.useFakeTimers({ now: at.getTime() + 120_000 });
    const invalid = { code: "invalid_request" };
    await expect(observeQuota(ctx, 1, report("fast", ahead(90), long))).rejects.toMatchObject(invalid);
    const block = { observedAt: ahead(90), retryAt: ahead(180), consecutiveFailures: 1 };
    await expect(retryQuota(ctx, 2, "limit", block)).rejects.toMatchObject(invalid);
    expect(await readQuotaAccount(ctx, subscription)).toBe(undefined);
    expect(await observeQuota(ctx, 3, report("near", ahead(60), long))).toStrictEqual({
      variant: "accepted",
      revision: 1,
    });
    expect(await retryQuota(ctx, 4, "limit", { ...block, observedAt: ahead(60) })).toBe(2);
  });

  // A late reset can extend the wait without counting another failed trial.
  it("quota retries at the same time keep the highest failure count and break ties by deadline", async () => {
    const { ctx } = await freshProjects("quota-tie");
    const retry = (seq: number, state: session.QuotaRetry) => retryQuota(ctx, seq, "limit", state);
    const success = { observedAt: measured, retryAt: null, consecutiveFailures: 0 };
    const first = { observedAt: measured, retryAt: "2026-01-01T00:00:30.000Z", consecutiveFailures: 1 };
    const second = { observedAt: measured, retryAt: "2026-01-01T00:01:00.000Z", consecutiveFailures: 2 };
    expect(await retry(1, success)).toBe(1);
    expect(await retry(2, first)).toBe(2);
    expect(await retry(3, second)).toBe(3);
    const longer = { ...second, retryAt: later };
    expect(await retry(4, longer)).toBe(4);
    expect(await retry(5, second)).toBe(4);
    expect(await retry(6, first)).toBe(4);
    expect((await readQuotaAccount(ctx, subscription))?.limit).toStrictEqual(longer);
  });

  // A refusal may have no window at all. A successful trial must clear its wait without erasing a separate outage.
  it("quota retries survive activity replay and clear independently after a trial", async () => {
    const { ctx } = await freshProjects("quota-trial");
    await recordQuotaActivity(ctx, { ...activity, effectSeq: 0 }, async ({ area }) => ({
      result: await area.retry(subscription, "limit", () => undefined),
    }));
    expect(await readQuotaAccount(ctx, subscription)).toBe(undefined);
    const block = { observedAt: measured, retryAt: later, consecutiveFailures: 1 };
    const success = { observedAt: later, retryAt: null, consecutiveFailures: 0 };
    expect(await retryQuota(ctx, 1, "limit", block)).toBe(1);
    expect(await retryQuota(ctx, 2, "outage", block)).toBe(2);
    expect(await retryQuota(ctx, 3, "limit", success)).toBe(3);
    expect(await retryQuota(ctx, 1, "limit", block)).toBe(1);
    expect(await retryQuota(ctx, 4, "limit", block)).toBe(3);
    const account = await readQuotaAccount(ctx, subscription);
    expect(account?.limit).toStrictEqual(success);
    expect(account?.outage).toStrictEqual(block);
  });

  // Only the closed observation shape may enter the account row.
  it("quota rejects extra provider data, repeated window kinds and impossible percentages", async () => {
    const { ctx } = await freshProjects("quota-invalid");
    const raw = { ...report("extra", measured, long), raw: "unexpected" };
    for (const value of [
      raw,
      report("twice", measured, long, long),
      report("bad", measured, { ...short, remaining: 101 }),
    ])
      await expect(observeQuota(ctx, 1, value)).rejects.toThrow(/Invalid quota observation/);
    expect(await readQuotaAccount(ctx, subscription)).toBe(undefined);
  });

  // A release change must see a concurrent open, and a pin must see a concurrent revocation.
  it("runtime releases pin manifests and stage runtimes, refuse revoked releases and block change while items are open", async () => {
    const { owner, ctx, other, who } = await freshProjects("release-writer");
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
    expect([one.revision, two.revision]).toStrictEqual([1, 2]);
    expect(await recordRuntimeRelease(ctx, identity("b"), { ...b, createdAt: later })).toStrictEqual(two);
    const changed = { ...b, manifest: { ...b.manifest, profiles: [{ ...profile, provider: "different" }] } };
    for (const id of ["b", "fresh"])
      await expect(recordRuntimeRelease(ctx, identity(id), changed)).rejects.toMatchObject(conflict);
    await expect(
      recordRuntimeRelease(ctx, identity("canary"), {
        ...a,
        manifest: { ...a.manifest, cohort: { variant: "canary", experimentId: "experiment" } },
      }),
    ).rejects.toThrow(/not supported yet/);
    expect(await readRuntimeProfile(ctx, "runtime-b", "profile")).toStrictEqual(profile);
    expect(await readRuntimeProfile(ctx, "runtime-b", "missing")).toBe(undefined);
    expect(await readRuntimeProfile(other, "runtime-b", "profile")).toBe(undefined);

    const itemId = "item";
    const secondId = "other";
    if (!(validateItemId(itemId) && validateItemId(secondId))) expect.unreachable();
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
      () => expect(activate("c")).rejects.toThrow(/not supported yet/),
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
      () => expect(recordItemManifest(ctx, secondScope, secondManifest)).rejects.toMatchObject(conflict),
    );
    expect(await recordItemManifest(ctx, scope, { ...manifest, admittedAt: later })).toStrictEqual(manifest);
    await expect(recordItemManifest(ctx, { ...scope, workType: "bug" }, manifest)).rejects.toMatchObject(conflict);
    await expect(recordItemManifest(ctx, scope, { ...manifest, followPolicyRef: "changed" })).rejects.toMatchObject(
      conflict,
    );
    expect(await readItemManifest(ctx, itemId)).toStrictEqual(manifest);
    expect(await readItemManifest(other, itemId)).toBe(undefined);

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
    if (resolved.variant !== "resolved") expect.unreachable();
    expect(await recordStageRuntime(ctx, request, { ...pin, pinnedAt: later })).toStrictEqual(resolved);
    await expect(recordStageRuntime(ctx, { ...request, traversalId: "different" }, pin)).rejects.toMatchObject(
      conflict,
    );
    if ((await readStageRuntime(ctx, itemId, "first"))?.runtimeManifestRef !== "runtime-b") expect.unreachable();
    expect(await readStageRuntime(other, itemId, "first")).toBe(undefined);
    await expect(
      recordStageRuntime(
        ctx,
        {
          ...request,
          effectSeq: 4,
          trigger: { variant: "runtime_revoked", revocationId: "unsafe", revokedDigest: sandboxImage.digest },
        },
        pin,
      ),
    ).rejects.toThrow(/runtime_revoked/);

    // The earlier receipt survives, but a new traversal cannot pin the revoked release.
    const revoke = { releaseId: "b", reason: "unsafe", revokedAt: now };
    await raceWrites(
      owner,
      "runtime_revocations",
      () => revokeRuntimeRelease(ctx, identity("revoke"), revoke),
      () =>
        expect(
          recordStageRuntime(
            ctx,
            { ...request, effectSeq: 5, traversalId: "next" },
            { ...pin, stageRuntimeRef: "next" },
          ),
        ).rejects.toThrow(/runtime_revoked/),
    );
    await revokeRuntimeRelease(ctx, identity("revoke"), { ...revoke, revokedAt: later });
    expect(await readStageRuntime(ctx, itemId, "next")).toBe(undefined);
    expect(await recordStageRuntime(ctx, request, pin)).toStrictEqual(resolved);
    await expect(recordItemManifest(ctx, { ...secondScope, admissionId: "new" }, secondManifest)).rejects.toThrow(
      /runtime_revoked/,
    );
    await expect(readRuntimeProfile(ctx, "runtime-b", "profile")).rejects.toThrow(/runtime_revoked/);
    await recordItemTransition(
      ctx,
      { ...start, effectSeq: 2, fromState: "triaging", toState: "closed" },
      { expectedRevision: 1 },
      fact("closed"),
    );
    if ((await activate("c")).revision !== 3) expect.unreachable();
    await expect(recordRuntimeRelease(ctx, identity("restore"), b)).rejects.toThrow(/runtime_revoked/);
    await expect(recordItemManifest(ctx, secondScope, secondManifest)).rejects.toMatchObject(conflict);
    const app = await login("factory_app");
    deferLiveCleanup(() => app.end());
    await app.query(`set app.project_id='${projectId}'`);
    for (const table of ["runtime_releases", "runtime_revocations", "item_manifests", "stage_runtime_pins"]) {
      await expect(app.query(`delete from public.${table}`)).rejects.toMatchObject({ code: "42501" });
      await expect(app.query(`update public.${table} set project_id=project_id`)).rejects.toMatchObject({
        code: "42501",
      });
    }
    await expect(app.query("update public.runtime_revocations set reason='changed'")).rejects.toMatchObject({
      code: "42501",
    });
    // The database also protects the admission ID if a caller bypasses the repository.
    await expect(
      app.query(
        `insert into public.item_manifests
      select project_id,'other','second',admission_id,request_digest,release_id,$1::jsonb from public.item_manifests`,
        [JSON.stringify(secondManifest)],
      ),
    ).rejects.toMatchObject({ code: "23505" });
  });

  // A delayed poll or withdrawal must never acquire or release a different request's slot.
  it("capacity slots serialize polls and withdrawals, preserve host affinity and require the original fence", async () => {
    const { owner, ctx, other } = await freshProjects("slot-writer");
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
    expect(await readCapacityPools(ctx, "profile", "east")).toStrictEqual([stored]);
    expect(await readCapacityPools(ctx, "missing")).toStrictEqual([]);
    expect(await readCapacityPools(other, "profile")).toStrictEqual([]);
    for (const change of [
      { profileId: "other" },
      { hostId: "other" },
      { provider: "other" },
      { providerAccountRef: "other" },
    ])
      await expect(recordCapacityPool(ctx, { ...pool, ...change })).rejects.toMatchObject(conflict);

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
    expect<unknown>(await poll({ ...request("missing"), profileId: "missing" })).toStrictEqual(noSlot);
    const race = <A, B>(left: () => Promise<A>, right: () => Promise<B>) =>
      raceWrites(owner, "capacity_reservations", left, right);
    const [grant, waiting] = await race(
      () => poll(a),
      () => poll(b),
    );
    expect(grant).toStrictEqual({ variant: "granted", reservationIds: ["slot-a"], generation: 2, hostId: "east" });
    expect<unknown>(waiting).toStrictEqual({ ...noSlot, heldBy: ["a"] });
    for (const req of [a, b]) await expect(poll({ ...req, profileId: "changed" })).rejects.toMatchObject(conflict);
    expect(await poll(a, "east", later)).toStrictEqual(grant);

    // The runtime pin identifies a run before assembly. Its final state can precede teardown.
    await pinRun(owner, projectId, "item", "a");
    await owner.query(`insert into public.items_projection values ('${projectId}','item','task','stopping',0,'{}',null,'[{"traversalId":"first"}]',1,'end');
    insert into public.stage_turns values ('${projectId}','item','first','agent',1,false,true,now(),'claim',now(),null);
    update public.run_fences set run_state='{"tag":"completed","runId":"a"}' where run_id='a'`);
    expect(await poll(b)).toStrictEqual(waiting);
    await owner.query(`update public.run_fences set run_state='{"tag":"requested","runId":"a"}' where run_id='a'`);

    // A withdrawal has no grant fields, but it still has to match every part of the fence.
    const withdraw = withdrawal(a);
    const release = { ...withdraw, reservationIds: ["slot-a"], generation: 2 };
    expect(await releaseCapacitySlot(ctx, { ...withdraw, fence: { ...a.fence, generation: 1 } }, now)).toStrictEqual({
      variant: "stale_generation",
      currentGeneration: 2,
    });
    for (const fence of [
      aFence({ runId: a.runId, generation: 2, attemptId: "foreign" }),
      { ...a.fence, generation: 3 },
    ])
      await expect(releaseCapacitySlot(ctx, { ...withdraw, fence }, now)).rejects.toMatchObject(conflict);
    await expect(releaseCapacitySlot(ctx, { ...withdraw, generation: 2 }, now)).rejects.toThrow(
      /Invalid capacity release/,
    );
    await expect(releaseCapacitySlot(ctx, { ...release, reservationIds: ["slot-b"] }, now)).rejects.toMatchObject(
      conflict,
    );
    expect<unknown>(await poll(b)).toStrictEqual({ ...noSlot, heldBy: ["a"] });
    expect(await releaseCapacitySlot(ctx, release, now)).toStrictEqual({ variant: "released" });
    expect(await releaseCapacitySlot(ctx, release, later)).toStrictEqual({ variant: "already_released" });
    const [firstPoll, retry] = await race(
      () => poll(b),
      () => poll(b, "east", later),
    );
    expect(firstPoll).toStrictEqual({ variant: "granted", reservationIds: ["slot-b"], generation: 2, hostId: "east" });
    expect(retry).toStrictEqual(firstPoll);
    expect<unknown>(await poll(a)).toStrictEqual(noSlot);
    await releaseCapacitySlot(ctx, withdrawal(b), now);
    await expect(
      admitCapacitySlot(ctx, request("collision"), { reservationId: "slot-b", grantedAt: now }),
    ).rejects.toMatchObject(conflict);

    // Force both commit orders for a withdrawal and the first poll.
    const early = request("early");
    const late = request("late");
    const cancel = (req: typeof a) => releaseCapacitySlot(ctx, withdrawal(req), now);
    const [, refused] = await race(
      () => cancel(early),
      () => poll(early),
    );
    expect<unknown>(refused).toStrictEqual(noSlot);
    const [racing, removed] = await race(
      () => poll(late),
      () => cancel(late),
    );
    if (racing.variant !== "granted") expect.unreachable();
    if (removed.variant !== "released") expect.unreachable();
    expect<unknown>(await poll(late)).toStrictEqual(noSlot);

    // Two hosts with free pools cannot independently place the same run.
    await recordCapacityPool(ctx, { ...pool, poolId: "west-pool", hostId: "west" });
    const east = request("east-request", "same");
    const west = request("west-request", "same");
    const [placed, denied] = await race(
      () => poll(east),
      () => poll(west, "west"),
    );
    if (placed.variant !== "granted") expect.unreachable();
    expect<unknown>(denied).toStrictEqual({ ...noSlot, heldBy: ["same"] });
    await cancel(east);
    const next = request("next", "same");
    for (const fence of [aFence({ runId: "same" }), aFence({ runId: "same", generation: 2, attemptId: "foreign" })])
      await expect(poll({ ...next, fence })).rejects.toThrow(/attempt_superseded/);
    expect<unknown>(await poll(west, "west")).toStrictEqual(noSlot);
    if ((await poll(request("other"), "west")).variant !== "granted") expect.unreachable();
  });

  // A matching body alone cannot authorize a replay that adds a source or dependency.
  it("every content kind rejects stronger replay metadata", async () => {
    const app = await login("factory_app");
    deferLiveCleanup(() => app.end());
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
    expect(await append({ ...base, ...source })).toBe("inserted");
    const secret = { ...clear, sensitive: true, sSources: ["private"] };
    for (const kind of ["ledger", "artifact", "citation"]) {
      const node = { ...base, kind, id: "retry", inputs: [source] };
      expect(await append(node)).toBe("inserted");
      expect(await append(node)).toBe("replay");
      if (kind === "ledger")
        expect(await append({ ...node, provenance: { ...provenance, observedAt: "2026-02-01T00:00:00Z" } })).toBe(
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
        expect(await append({ ...node, ...change }), `${kind} ${JSON.stringify(change)}`).toBe("conflict");
    }
    // The same context can carry more labels by the time the caller retries.
    await app.query("begin");
    const raised = await app.query("select public.raise_labels($1) as n", [
      JSON.stringify({ ...aggregate, labels: secret, source: "private" }),
    ]);
    for (const kind of ["ledger", "artifact", "citation"]) {
      const node = { ...base, kind, id: "retry", inputs: [source], labelCursor: Number(raised.rows[0]?.n) };
      expect(await append(node), kind).toBe("conflict");
    }
    await app.query("rollback");
  });

  // An area write, its fact and the result must have one lifetime, including deferred failures.
  it("bound activity writes commit and roll back with facts and close before publication", async () => {
    const { db, owner } = await repositories();
    const scope = await db.resolveScope(worker, p1);
    if (!scope.ok) expect.unreachable();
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
      if (project !== p1) expect.unreachable();
      return { save: (id: number) => tx.query(sql.addNote, project, id) };
    });
    const request = { ...activity, workflowId: "bound" };
    const save = (labels: typeof marked) =>
      record(ctx, request, async (ops) => {
        writes++;
        if (!Object.isFrozen(ops.area)) expect.unreachable();
        retained = () => ops.area.save(-104);
        await ops.area.save(-100);
        return { result: writes, entries: [{ ...fact, labels, labelCursor: await ops.labelCursor() }] };
      });
    await expect(save(clear)).rejects.toMatchObject(code("rejected"));
    expect(await notes()).toStrictEqual([]);
    expect(await listPositions(ctx)).toStrictEqual(before);
    expect(await save(marked)).toBe(2);
    expect(await save(marked)).toBe(2);
    if (bindings !== 2) expect.unreachable();
    if (writes !== 2) expect.unreachable();
    if (!retained) expect.unreachable();
    await expect(retained()).rejects.toMatchObject(code("rejected"));
    expect((await readLedger(ctx, before.length, 1))[0]?.eventId).toBe(fact.eventId);

    const next = { ...request, effectSeq: 2 };
    await expect(
      record(ctx, next, async (ops) => {
        void ops.area.save(-101);
        return { result: 3 };
      }),
    ).rejects.toMatchObject(code("rejected"));
    let late: Promise<void> | undefined;
    await expect(
      record(ctx, next, async (ops) => {
        await ops.area.save(-102);
        // The second microtask runs after the continuation awaiting write.
        queueMicrotask(() =>
          queueMicrotask(() => {
            late = expect(ops.area.save(-103)).rejects.toMatchObject(code("rejected"));
          }),
        );
        return { result: 4 };
      }),
    ).rejects.toMatchObject(code("rejected"));
    if (!late) expect.unreachable();
    await late;
    expect(await notes()).toStrictEqual([{ id: -100 }]);
  });

  async function archiveProject(name: string) {
    const { owner: raw, ctx, other } = await freshProjects(name);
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
    deferLiveCleanup(() => directory.close());
    await raw.query(`set app.project_id='${projectId}'`);
    const inspect = async (id = projectId) => (await directory.archivePreview({ projectId: id, owner })).blockers;
    return { raw, ctx, other, inspect };
  }

  // A start holds the project for share. Its new work must be visible even when the check began first.
  it("archive waits for the project and reports only its outstanding work and live bindings", async () => {
    const { raw, ctx, other, inspect } = await archiveProject("archive-work");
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
      for (const deadline = Date.now() + 30_000; !(await raw.query(blocked)).rows.length; ) {
        if (!(Date.now() < deadline)) expect.unreachable("archive did not wait for the project");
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
    expect(await checking).toStrictEqual([
      { kind: "binding", id: key(connector) },
      { kind: "dispatch", id: dispatch },
      { kind: "intake", id: "start" },
      { kind: "item", id: "work" },
      { kind: "run", id: "run" },
    ]);
    expect(await inspect(other.projectId)).toStrictEqual([]);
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
    await raw.query("insert into public.runs values ($1,'run','work','stage','assignment','provider',null)", [
      projectId,
    ]);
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
    expect(await inspect()).toStrictEqual([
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
      expect(await inspect(), state).toStrictEqual([{ kind: "tracker_update", id: "next" }]);
    }
    // Its ticket may have been deleted, so this one may never settle.
    await raw.query("update public.tracker_updates set state='needs_owner',reason='issue_changed'");
    expect(await inspect()).toStrictEqual([]);
    // A delivered item closes by itself. After that nobody can use what never reached it.
    await raw.query(`update public.items_projection set status='delivered';
    update public.outbox set state=3,target_ref='work',contract='urn:factory:pipeline:PipelineApprovalResolved:1' where kind=1`);
    expect(await inspect()).toStrictEqual([
      { kind: "dispatch", id: dispatch },
      { kind: "item", id: "work" },
    ]);
    await raw.query("update public.items_projection set status='closed'");
    expect(await inspect()).toStrictEqual([]);
    // Only the worker can clean the host of a claimed stage, and an archived project has none.
    await raw.query(
      "insert into public.stage_turns values ($1,'work','stage','agent',1,false,true,now(),'claim',now(),null)",
      [projectId],
    );
    expect(await inspect()).toStrictEqual([{ kind: "item", id: "work" }]);
    await raw.query("update public.stage_turns set active=false,released_at=now()");
    expect(await inspect()).toStrictEqual([]);
    await raw.query("update public.projects set lifecycle=4 where id=$1", [projectId]);
    await expect(inspect()).rejects.toMatchObject({ code: "not_available" });
    await raw.query("update public.project_grants set state=2 where target_project_id=$1 and grant_kind=1", [
      other.projectId,
    ]);
    await expect(inspect(other.projectId)).rejects.toMatchObject({ code: "identity_closed" });
  });

  async function archivePlan(name: string) {
    const { raw, ctx, inspect } = await archiveProject(name);
    const scope = gateScope(name);
    const op = proposed(ctx.projectId, scope);
    await effectTransaction<ProofOperation, void>(
      ctx,
      op.operationId,
      () => expect.unreachable("new plan"),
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
  it("archive exempts only a complete unsent plan of an ended item with closed approvals", async () => {
    const { raw, end, inspect, invocation } = await archivePlan("rejected");
    expect<unknown>(await inspect()).toStrictEqual(blockedOperation);
    await end("failed");
    expect(await inspect()).toStrictEqual([]);
    for (const state of ["pending", "approved"]) {
      await raw.query("update public.approvals set state=$1", [state]);
      expect<unknown>(await inspect()).toStrictEqual([{ kind: "approval", id: "rejected" }, ...blockedOperation]);
    }
    await raw.query("update public.approvals set state='denied'");
    await invocation("released");
    expect<unknown>(await inspect()).toStrictEqual(blockedOperation);
    await raw.query("delete from public.step_invocations");
    await raw.query(`update public.operations set body=jsonb_set(body,'{attempts}','[{}]')`);
    expect<unknown>(await inspect()).toStrictEqual(blockedOperation);
    // Withdrawing an approval in time refuses the attempt before anything is reserved or sent.
    await raw.query(`update public.operations set body=jsonb_set(body,'{attempts}',
    '[{"request":{"stepId":"first"},"answer":{"receiptState":"denied"}}]')`);
    expect(await inspect()).toStrictEqual([]);
    await invocation("released");
    expect<unknown>(await inspect()).toStrictEqual(blockedOperation);
    await raw.query("delete from public.step_invocations");
    await raw.query(`update public.operations set body=jsonb_set(body,'{attempts}','[]')`);
    expect(await inspect()).toStrictEqual([]);
    await raw.query(`update public.steps set receipt=jsonb_set(receipt,'{tag}','"authorized"') where step_id='second';
    update public.operations set body=jsonb_set(body,'{plan,steps,1,receipt,tag}','"authorized"')`);
    expect<unknown>(await inspect()).toStrictEqual(blockedOperation);
    await raw.query("delete from public.steps where step_id='second'");
    expect<unknown>(await inspect()).toStrictEqual(blockedOperation);
  });

  // An operation can end before a call does. Check its receipts even after the item and approvals have closed.
  it("archive distinguishes verified effects from uncertain calls, reservations and missing evidence", async () => {
    const { raw, end, inspect, invocation } = await archivePlan("finished");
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
    expect<unknown>(await inspect()).toStrictEqual(blockedOperation);
    await raw.query(`update public.operations set body=jsonb_set(body,'{attempts}',
    '[{"request":{"stepId":"first"}},{"request":{"stepId":"second"}}]')`);
    await raw.query("update public.step_invocations set state='reserved'");
    expect(await inspect()).toStrictEqual([{ kind: "invocation", id: "send" }]);
    await raw.query("update public.step_invocations set state='consumed'");
    expect(await inspect()).toStrictEqual([]);
    await state("in_progress");
    expect<unknown>(await inspect()).toStrictEqual(blockedOperation);
    await state("abandoned");
    await receipt("uncertain");
    expect<unknown>(await inspect()).toStrictEqual(blockedOperation);
    await receipt("denied");
    expect<unknown>(await inspect()).toStrictEqual(blockedOperation);
    await raw.query("update public.step_invocations set state='released'");
    await receipt("denied", "not_applied");
    expect(await inspect()).toStrictEqual([]);
    // An owner's recheck can find a write that landed after a probe had released it. The receipt stays as it was.
    const observe = (result: object) =>
      raw.query(
        `update public.operations set body=jsonb_set(body,'{observations}',
        (body->'observations')||jsonb_build_object('stepId','first','result',$1::jsonb))`,
        [JSON.stringify(result)],
      );
    await observe({ variant: "absent", authoritative: true });
    expect(await inspect()).toStrictEqual([]);
    for (const variant of ["present_matching", "present_conflicting"]) {
      await observe({ variant });
      expect<unknown>(await inspect()).toStrictEqual(blockedOperation);
      // Neither proves that the write is gone.
      await observe({ code: "probe_unavailable" });
      await observe({ variant: "absent", authoritative: false });
      expect<unknown>(await inspect()).toStrictEqual(blockedOperation);
      await observe({ variant: "absent", authoritative: true });
      expect(await inspect()).toStrictEqual([]);
    }
    // Nobody can say what a found write did, but the owner can have dealt with it.
    await observe({ variant: "present_conflicting" });
    await receipt("abandoned");
    expect<unknown>(await inspect()).toStrictEqual(blockedOperation);
    await raw.query(`update public.steps set receipt=receipt||'{"handled":"by_hand","decisionRef":"mine"}'`);
    await raw.query(`update public.operations set body=jsonb_set(body,'{plan,steps}',
    (select jsonb_agg(jsonb_build_object('stepKey',step_id,'receipt',receipt) order by ordinal) from public.steps))`);
    expect<unknown>(await inspect()).toStrictEqual(blockedOperation);
    for (const [answer, decisionRef, left] of [
      ["accept", "mine", blockedOperation],
      ["by-hand", "another", blockedOperation],
      ["by-hand", "mine", []],
    ] as const) {
      await raw.query("update public.operations set body=body||jsonb_build_object('pushAnswer',$1::jsonb)", [
        JSON.stringify({ answer, decisionRef }),
      ]);
      expect<unknown>(await inspect()).toStrictEqual(left);
    }
    await state("complete");
    expect<unknown>(await inspect()).toStrictEqual(blockedOperation);
    await state("abandoned");
    await raw.query("update public.operations set body=body-'pushAnswer'");
    await observe({ variant: "absent", authoritative: true });
    await receipt("denied", "not_applied");
    // The host answered after a probe had already released the invocation.
    await raw.query(`update public.operations set body=jsonb_set(body,'{attempts,0,receipt}','{}')`);
    expect<unknown>(await inspect()).toStrictEqual(blockedOperation);
    await receipt("verified");
    expect(await inspect()).toStrictEqual([]);
    await raw.query("update public.steps set receipt='{}' where step_id='first'");
    expect<unknown>(await inspect()).toStrictEqual(blockedOperation);
  });

  // Setup hands out access to projects. Only the operator's login may do it, and it may never undo a closed right.
  it("a project is set up by the operator alone and opens for its services only when it is active", async () => {
    const raw = await login("factory_migrator");
    deferLiveCleanup(() => raw.end());
    // Earlier proofs opened the reserved project to identities of their own.
    await raw.query("delete from public.project_grants where grant_kind=1 and target_project_id=$1", [instance]);
    const migrator = { ...appConfig, password: { revealText: () => password("factory_migrator") } };
    const options = (at: typeof appConfig) => ({ ...at, max: 2, ready: { open: true } });
    const directory = openDirectory(options(migrator));
    deferLiveCleanup(() => directory.close());
    const setup = openSetupRepositories(options(appConfig));
    deferLiveCleanup(() => setup.close());
    const db = openRepositories(options(appConfig));
    deferLiveCleanup(() => db.close());
    const project = () => {
      const id = crypto.randomUUID();
      if (!validateProjectId(id)) expect.unreachable();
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
    expect(
      (await Promise.all([directory.claim(claim(a)), directory.claim(claim(a))])).map(({ tag }) => tag),
    ).toStrictEqual(["provisioning", "provisioning"]);
    const before = await rows();
    await directory.claim(claim(a));
    expect(await rows()).toStrictEqual(before);
    await directory.claim(claim(b));

    for (const who of [owner, worker]) if ((await db.resolveScope(who, a)).ok !== false) expect.unreachable();
    if ((await setup.resolveScope(worker, a)).ok !== false) expect.unreachable();
    const inside = await setup.resolveScope(owner, a);
    if (!inside.ok) expect.unreachable();
    if ((await readProjectSetup(inside.value))?.setup.workType !== "ticket") expect.unreachable();
    const activate = () => directory.move(claim(a), ({ projectId }) => ({ projectId, tag: "active" }));
    await expect(activate()).rejects.toMatchObject(refused("incomplete"));
    // Setup cannot stand in for the archive command or undo an archive.
    await expect(directory.move(claim(b), (state) => ({ ...state, tag: "archived" }))).rejects.toMatchObject(
      refused("invalid"),
    );
    await raw.query("update public.projects set lifecycle=4 where id=$1", [b]);
    await expect(directory.move(claim(b), (state) => ({ ...state, tag: "provisioning" }))).rejects.toMatchObject(
      refused("not_available"),
    );
    await raw.query("update public.projects set lifecycle=1 where id=$1", [b]);
    await expect(directory.claim({ ...claim(a), owner: actor("intruder") })).rejects.toMatchObject(
      refused("not_owner"),
    );
    await expect(directory.claim({ ...claim(a), owner: worker })).rejects.toMatchObject(refused("invalid"));
    // The project's own owner counts too, when the grant on the installation is gone.
    await raw.query("delete from public.project_grants where grant_kind=1 and target_project_id=$1", [instance]);
    await expect(directory.claim({ ...claim(a), owner: actor("intruder") })).rejects.toMatchObject(
      refused("not_owner"),
    );
    await directory.claim(claim(a));
    await expect(directory.claim({ ...claim(a), services: [owner] })).rejects.toMatchObject(refused("invalid"));

    // The services' own login may read a setup and change nothing about who opens what.
    const app = await login("factory_app");
    deferLiveCleanup(() => app.end());
    for (const [scope, seen] of [
      [a, 1],
      [absent, 0],
    ] as const) {
      await app.query("begin");
      await app.query(`set local app.project_id='${scope}'`);
      if ((await app.query("select 1 from public.project_setups")).rows.length !== seen) expect.unreachable();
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
      await expect(app.query(text), text).rejects.toThrow(
        expect.toSatisfy((e: unknown) => e instanceof DatabaseError && e.code === "42501"),
      );
      await app.query("rollback");
    }

    await raw.query("update public.projects set lifecycle=2 where id=$1", [a]);
    // A claim alone opens nothing: a service gets its grant from a setup that finishes.
    if ((await db.resolveScope(worker, a)).ok !== false) expect.unreachable();
    await enrol(raw, worker, [[a, "member"]]);
    if (!(await db.resolveScope(worker, a)).ok) expect.unreachable();
    if ((await db.resolveScope(worker, instance)).ok !== false) expect.unreachable();
    // While no ticket is open the file can change. The project is closed until its setup has finished again.
    if ((await directory.claim(claim(a, "changed"))).tag !== "provisioning") expect.unreachable();
    if ((await db.resolveScope(worker, a)).ok !== false) expect.unreachable();
    await raw.query("update public.projects set lifecycle=2 where id=$1", [a]);
    await raw.query("begin");
    await raw.query(`set local app.project_id='${a}'`);
    await raw.query(
      `insert into public.items_projection values ($1,'ticket','task','running',0,'{"variant":"stable"}','manifest','[]',1,'origin')`,
      [a],
    );
    await raw.query("commit");
    await expect(directory.claim(claim(a))).rejects.toMatchObject(refused("ticket_open"));
    const same = await directory.claim({ ...claim(a, "changed"), checked: false });
    expect([same.tag, same.used]).toStrictEqual(["active", true]);
    await raw.query("begin");
    await raw.query(`set local app.project_id='${a}'`);
    await raw.query("update public.items_projection set status='closed'");
    await raw.query("commit");
    // The caller found the ticket open and didn't look at the new file.
    await expect(directory.claim({ ...claim(a), checked: false })).rejects.toMatchObject(refused("ticket_open"));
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
        await expect(directory.claim({ ...claim(a, part), setup: changed })).rejects.toMatchObject(
          refused("fixed_part", part),
        );
    }
    await raw.query("update public.projects set lifecycle=2 where id=$1", [a]);
    if ((await directory.claim(claim(a))).tag !== "provisioning") expect.unreachable();
    await directory.claim(claim(a, "changed"));
    await raw.query(
      "update public.project_grants set state=2,revision=revision+1 where target_project_id=$1 and grant_kind=2",
      [a],
    );
    await expect(directory.claim(claim(a, "changed"))).rejects.toMatchObject(refused("identity_closed"));
    await raw.query("update public.projects set lifecycle=3 where id=$1", [a]);
    await expect(directory.claim(claim(a))).rejects.toMatchObject(refused("not_available"));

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
    if (!opened.ok) expect.unreachable();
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
    const refusedStart = expect(start("late")).rejects.toMatchObject(code("not_found"));
    await waiting(2);
    await raw.query("commit");
    if ((await changing).tag !== "provisioning") expect.unreachable();
    await refusedStart;
    await raw.query("update public.projects set lifecycle=2 where id=$1", [b]);
    // A start that was made from the earlier file comes after the whole setup.
    expect((await start("stale")).decline?.recovery).toStrictEqual({ variant: "ref", recoveryRef: "project_changed" });
    // The start comes first: it holds the project and stops before it has stored anything.
    await raw.query("begin");
    await raw.query("select pg_advisory_xact_lock(hashtextextended($1, 3))", [b]);
    const starting = start("first", "changed");
    await waiting(1);
    const refusedFile = expect(directory.claim(claim(b))).rejects.toMatchObject(refused("ticket_open", "EX-1"));
    await waiting(2);
    await raw.query("commit");
    if ((await starting).disposition !== "applied") expect.unreachable();
    await refusedFile;
    if ((await directory.claim(claim(b, "changed"))).tag !== "active") expect.unreachable();
    await raw.query("insert into public.projects values ($1,2,1,1)", [absent]);
    await expect(directory.claim({ ...claim(a), projectId: absent })).rejects.toMatchObject(refused("not_available"));
    await raw.query("delete from public.projects where id=$1", [absent]);
    await raw.query("delete from public.project_grants where grant_kind=1 and target_project_id=$1", [instance]);
  });

  async function conversation() {
    const project = await openProject();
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
    it(`conversation order with the ${ownerFirst ? "owner" : "writer"} posting first`, async () => {
      const { project, writer, read, post } = await conversation();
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
      deferLiveCleanup(() => lock.end());
      const receipt = ownerFirst
        ? (await raceWrites(lock, "owner_remarks", () => post(0), commit))[0]
        : (await raceWrites(lock, "messages", commit, () => post(0)))[1];
      if (ownerFirst) {
        if (receipt.disposition !== "applied") expect.unreachable();
      } else if (receipt.decline?.code !== "stale_revision") expect.unreachable();
      const last = ownerFirst ? 2 : 1;
      if ((await read())?.reviewedThrough !== last) expect.unreachable();
      if ((await post(last)).disposition !== "applied") expect.unreachable();
      expect(
        (
          await project.asOwner(`select sequence from public.messages union all
        select sequence from public.owner_remarks order by sequence`)
        ).map((r) => Number(r.sequence)),
      ).toStrictEqual(ownerFirst ? [1, 2, 3] : [1, 2]);
    });

  // Seed the question at its storage boundary. The tool and the checkpoint still refuse questions.
  async function question() {
    const fixture = await conversation();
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
    expect(await read()).toStrictEqual(empty);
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
  it("conversation hides staging and reserves room for an answer while the question is open", async () => {
    const { project, writer, read, post, owner, empty, text, options } = await question();
    const { context, asOwner } = project;
    const { runId, itemId } = writer;
    const app = await login("factory_app");
    deferLiveCleanup(() => app.end());
    await expect(app.query("select proposal from public.asks")).rejects.toMatchObject({ code: "42501" });
    expect(() => session.readConversation(context, itemId)).toThrow(/Owner login required/);
    const other = await conversation();
    expect(await other.read()).toStrictEqual(empty);
    expect(await other.project.asOwner("select ask_id from public.asks")).toStrictEqual([]);
    expect((await read())?.entries).toStrictEqual([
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
    expect((await post(1, "é".repeat(32762))).decline?.recovery).toStrictEqual({
      variant: "ref",
      recoveryRef: "conversation_full",
    });
    if ((await post(1, "é".repeat(32761))).disposition !== "applied") expect.unreachable();
    await expect(asOwner("update public.asks set open=false,cancel_reason='item_cancelled'")).rejects.toMatchObject({
      code: "23514",
    });
    await asOwner("update public.asks set open=false,cancel_reason='item_cancelled',proof_ref='cancel'");
    if ((await read())?.entries[0]?.state !== "cancelled") expect.unreachable();
    if ((await session.writerTalk(owner, itemId))?.entries.length !== 1) expect.unreachable();
  });

  for (const sequence of [0, 2, 3])
    it(`conversation rejects question sequence ${sequence} with a remark at 2`, async () => {
      const { project, read, post } = await question();
      if ((await post(1)).disposition !== "applied") expect.unreachable();
      await project.asOwner("update public.messages set body=jsonb_set(body,'{sequence}',$1::jsonb)", [sequence]);
      await expect(read()).rejects.toThrow(/Invalid conversation sequence/);
    });

  // A selection is its own citation. The label stays with the question and is never attributed to the owner.
  it("conversation links the selected option and supplies the gate only the owner's evidence", async () => {
    const { project, writer, read, post, owner } = await question();
    const { context, asOwner } = project;
    const { itemId, runId } = writer;
    // The gate must stop for an open choice, then treat the answer as evidence for review.
    const open = () => session.readTogether(context, (r) => r.openQuestions(itemId));
    expect(await open()).toStrictEqual(["ask"]);
    // Seed the same citation and turn binding a selection will use.
    const id = (await post(1, "o2")).resultingRef?.id;
    if (!id) expect.unreachable();
    await asOwner("update public.asks set open=false,answer_id=$1,option_id='o2'", [id]);
    expect(await open()).toStrictEqual([]);
    const digest = digestBytes(Buffer.from("o2"));
    const answer = { kind: "answer", id, runId, sequence: 2, state: "pending", askId: "ask", optionId: "o2", digest };
    const thread = await read();
    if (thread?.entries[0]?.state !== "answered") expect.unreachable();
    expect<unknown>(thread?.entries[1]).toStrictEqual({ ...answer, text: "o2" });
    expect<unknown>(await session.readTogether(context, (r) => r.ownerInput(itemId))).toStrictEqual([answer]);
    expect((await session.writerTalk(owner, itemId))?.entries).toStrictEqual([]);
    await asOwner("update public.asks set respondent_id='another'");
    await expect(read()).rejects.toThrow(/Wrong respondent/);
    await asOwner("update public.turns set checkpoint_id='different'");
    await expect(read()).rejects.toMatchObject(code("rejected"));
  });

  // A decision must name this project's exact attempt and snapshot. A report can predate metering.
  it("turn decisions and usage detail are scoped to their complete keys", async () => {
    const project = await openProject();
    const { projectId, asOwner } = project;
    const { itemId, runId, fence, logicalTurn } = await startRun(project, "meter");
    const { generation, attemptId } = fence;
    const turn = logicalTurn.logicalTurnSeq;
    const [snapshot] = await asOwner("select snapshot_id from public.settings_snapshots");
    if (!snapshot) expect.unreachable();
    const decide = (attempt: string, settings: unknown, decision: string) =>
      asOwner(
        `insert into public.turn_meter(project_id,run_id,generation,attempt_id,logical_turn_seq,snapshot_id,decided_at,decision)
       values ($1,$2,$3,$4,$5,$6,clock_timestamp(),$7)`,
        [projectId, runId, generation, attempt, turn, settings, decision],
      );
    await expect(decide("other", snapshot.snapshot_id, "allow")).rejects.toMatchObject({ code: "23503" });
    await expect(decide(attemptId, "other", "allow")).rejects.toMatchObject({ code: "23503" });
    await expect(decide(attemptId, snapshot.snapshot_id, "other")).rejects.toMatchObject({ code: "23514" });
    await decide(attemptId, snapshot.snapshot_id, "allow");
    await expect(decide(attemptId, snapshot.snapshot_id, "spend_limit")).rejects.toMatchObject({ code: "23505" });
    const attempts = () => session.readTogether(project.context, (read) => read.itemSpendAttempts(itemId));
    if ((await attempts()).length !== 1) expect.unreachable();
    await asOwner("update public.turn_meter set not_launched=true");
    const empty = await startRun(project, "empty", { item: "meter" });
    await session.abandonTurn(
      project.context,
      { logicalTurn: empty.logicalTurn, fence: empty.fence, event: "nothing_presented" },
      runRules,
    );
    expect(await attempts()).toStrictEqual([]);
    await expect(asOwner("update public.turn_meter set decision='spend_unknown'")).rejects.toMatchObject({
      code: "23514",
    });
    await expect(
      asOwner("insert into public.turn_usage_detail values ($1,$2,$3,$4,0,clock_timestamp())", [
        projectId,
        runId,
        generation,
        turn,
      ]),
    ).rejects.toMatchObject({ code: "23503" });
    const other = await openProject();
    expect(await other.asOwner("select * from public.turn_meter")).toStrictEqual([]);
  });

  it("reads conversation decisions for ended runs after reopening the project", async () => {
    const project = await openProject();
    const continued = await startRun(project, "continued");
    const replacement = await startRun(project, "replacement", { item: "continued" });
    const earlier = await startRun(project, "earlier", { item: "continued" });

    await session.recordRunConversation(project.context, continued, "round_resumed");
    await session.recordRunConversation(project.context, continued, "live_resumed");
    await session.recordRunConversation(project.context, replacement, "refused");
    await expect(
      session.recordRunConversation(
        project.context,
        { ...replacement, fence: { ...replacement.fence, attemptId: earlier.fence.attemptId } },
        "missing",
      ),
    ).rejects.toMatchObject(code("attempt_superseded"));

    for (const [run, decision] of [
      [continued, "live_resumed"],
      [replacement, "resumed"],
    ] as const) {
      const { logicalTurn, fence, assignmentId } = run;
      await session.abandonTurn(project.context, { logicalTurn, fence, event: "fresh_rehydration" }, runRules);
      const next = await session.reserveTurn(
        project.context,
        { projectId: project.projectId, assignmentId, fence, requestId: `after-${fence.runId}` },
        runRules,
      );
      expect(next.logicalTurnSeq - logicalTurn.logicalTurnSeq).toBe(1);
      await session.recordRunConversation(project.context, { logicalTurn: next, fence }, decision);
    }

    await project.asOwner(
      "update public.run_fences set run_state=jsonb_build_object('tag','completed','runId',run_id),terminal=true where project_id=$1",
      [project.projectId],
    );
    const db = openRepositories({ ...project.options, ready: { open: true } });
    deferLiveCleanup(() => db.close());
    const client = await openOwner({ ...project, db });
    const result = await session.readTogether(client.context, (read) => read.itemRunSpendRows(continued.itemId));
    expect(new Map(result?.runs.map(({ runId, state, conversation }) => [runId, [state, conversation]]))).toEqual(
      new Map([
        [continued.runId, ["completed", "round_resumed"]],
        [replacement.runId, ["completed", "refused"]],
        [earlier.runId, ["completed", null]],
      ]),
    );
  });

  // A failure writing detail must leave the entire report open for retry, including its original totals.
  it("a failed usage detail insert rolls back the counts and concurrent retries keep one report", async () => {
    const project = await openProject();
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
      await expect(send(3)).rejects.toMatchObject({ code: "rejected" });
    } finally {
      await asOwner("alter table public.turn_usage_detail drop constraint refuse_detail");
    }
    expect(await asOwner("select * from public.turn_usage")).toStrictEqual([]);
    await Promise.all([send(0), send(7)]);
    const attempts = await session.readTogether(context, (read) => read.itemAttemptUsage(itemId));
    if (attempts.length !== 1) expect.unreachable();
    const counts = attempts[0]?.counts;
    if (!(counts && (counts.cacheWriteTokens === 0 || counts.cacheWriteTokens === 7))) expect.unreachable();
    expect(counts.outputTokens).toBe(counts.cacheWriteTokens + 1);
    expect(counts.atMost).toBe(undefined);
    const bounded = await startRun(project, "bounded");
    await session.recordTurnUsage(context, {
      runId: bounded.runId,
      generation: bounded.fence.generation,
      turn: bounded.logicalTurn.logicalTurnSeq,
      newInputTokens: 12,
      cachedInputTokens: 30,
      outputTokens: 8,
      atMost: true,
    });
    const boundedAttempts = await session.readTogether(context, (read) => read.itemAttemptUsage(bounded.itemId));
    expect(boundedAttempts[0]?.counts).toStrictEqual({
      newInputTokens: 12,
      cachedInputTokens: 30,
      outputTokens: 8,
      atMost: true,
    });
    const storedItemUsage = await session.readTogether(context, (read) => read.itemUsage(bounded.itemId));
    expect(storedItemUsage.attempts).toStrictEqual([
      {
        runId: bounded.runId,
        generation: bounded.fence.generation,
        turn: bounded.logicalTurn.logicalTurnSeq,
        newInputTokens: 12,
        cachedInputTokens: 30,
        outputTokens: 8,
        atMost: true,
      },
    ]);
    const other = await openProject();
    expect(await other.asOwner("select * from public.turn_usage_detail")).toStrictEqual([]);
    expect(await other.asOwner("select * from public.turn_usage_bounds")).toStrictEqual([]);
  });

  // A repeated intake must not multiply usage, and an item can be waiting for its first transition.
  it("project spend reads numbered starts and isolated usage without ticket or launch text", async () => {
    const project = await openProject();
    const { projectId, context, asOwner } = project;
    const { itemId, runId, logicalTurn, fence } = await startRun(project, "first", {
      model: "pinned",
      writing: "a".repeat(40),
    });
    await startRun(await openProject(), "first", { model: "other" });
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
    if (rows.projectId !== projectId) expect.unreachable();
    expect<unknown>(rows.starts.map((s) => [s.itemId, s.ticket])).toStrictEqual([
      [itemId, { ...identity, tryNumber: 1 }],
      ["item-next", { ...identity, tryNumber: 2 }],
      [unlinked.itemId, null],
    ]);
    if (rows.attempts.length !== 2) expect.unreachable();
    expect(rows.attempts[0]).toStrictEqual({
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
    expect(JSON.stringify(rows)).not.toMatch(/private|rules|objective|effort|provenance/);

    // A run that failed before assembly has a runtime pin and transitions, but no attempt to charge.
    const owner = await login("factory_migrator");
    deferLiveCleanup(() => owner.end());
    await pinRun(owner, projectId, itemId, "early");
    await asOwner(
      `insert into public.run_fences values
      ($1,'early',0,null,'none','new_attempt',true,'{"tag":"failed","runId":"early"}',2)`,
      [projectId],
    );
    await asOwner(
      `insert into public.activity_results values
      ($1,'run/early',2,'session.recordTransition.v1',sha256('a'),'{"revision":1,"recordedAt":"2026-02-01T10:00:00.000Z"}',null),
      ($1,'run/early',3,'session.recordTransition.v1',sha256('b'),'{"revision":2,"recordedAt":"2026-02-01T10:01:00.000Z"}',null)`,
      [projectId],
    );
    const client = await openOwner(project);
    const spend = await session.readTogether(client.context, (read) => read.itemRunSpendRows(itemId));
    expect(spend?.runs.map((r) => [r.itemId, r.runId, r.part, r.startedAt, r.endedAt])).toStrictEqual([
      [itemId, "early", null, "2026-02-01T10:00:00.000Z", "2026-02-01T10:01:00.000Z"],
      [itemId, runId, "wrote", null, null],
    ]);
    expect(spend?.attempts).toStrictEqual(rows.attempts.slice(0, 1));
  });

  it("project spend rejects a snapshot with only one spend setting", async () => {
    for (const key of ["spend.hard_cap", "spend.warn_thresholds"]) {
      const project = await openProject();
      await startRun(project, "partial");
      await project.asOwner("update public.settings_snapshots set snapshot=jsonb_set(snapshot,$1,'null')", [
        ["values", key],
      ]);
      await expect(session.readTogether(project.context, (read) => read.projectSpendRows())).rejects.toMatchObject({
        code: "rejected",
      });
    }
  });

  // A broken run can leave both its fence and turn open.
  it("project spend stops waiting when the item ends or leaves the run's traversal", async () => {
    const project = await openProject();
    await startRun(project, "broken");
    await startRun(project, "later", { item: "broken" });
    const pending = () =>
      session.readTogether(project.context, async (read) =>
        (await read.projectSpendRows()).attempts.map(({ runId, pending }) => [runId, pending]),
      );
    expect<unknown>(await pending()).toStrictEqual([
      ["run-broken", false],
      ["run-later", true],
    ]);
    await project.asOwner("update public.items_projection set status='failed'");
    expect<unknown>(await pending()).toStrictEqual([
      ["run-broken", false],
      ["run-later", false],
    ]);
  });

  // A late report replaces a gap in the next snapshot. Refusals still pin the last spend settings.
  it("project spend distinguishes live, replaced and unlaunched attempts and pins the last decision", async () => {
    const project = await openProject();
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
    expect(rows.starts.map((s) => s.settings?.warnThresholds)).toStrictEqual([[0.8], [0.5]]);
    expect(rows.attempts.map((a) => [a.runId, a.pending, a.decidedAt])).toStrictEqual([
      [run.runId, true, "2026-01-31T23:30:00.000Z"],
      ["run-before", true, null],
    ]);
    await run.replace();
    const counts = { newInputTokens: 7, cachedInputTokens: 8, outputTokens: 9, cacheWriteTokens: 4 };
    await session.readTogether(context, async (read) => {
      const before = await read.projectSpendRows();
      if (before.attempts[0]?.pending !== false) expect.unreachable();
      if (before.attempts[0]?.counts !== null) expect.unreachable();
      await project.asOwner("insert into public.turn_usage values ($1,$2,$3,$4,7,8,9)", [
        project.projectId,
        run.runId,
        run.fence.generation,
        run.logicalTurn.logicalTurnSeq,
      ]);
      await asOwner(`insert into public.turn_usage_detail
      select project_id,run_id,generation,logical_turn_seq,4,'2026-02-02T00:00:00Z' from public.turn_usage`);
      expect(await read.projectSpendRows()).toStrictEqual(before);
    });
    const [late] = (await readRows()).attempts;
    expect(late?.counts).toStrictEqual(counts);
    if (late?.receivedAt !== "2026-02-02T00:00:00.000Z") expect.unreachable();
    if (late?.decidedAt !== "2026-01-31T23:30:00.000Z") expect.unreachable();
  });

  it("a project change spends its proof, moves setup and settles one receipt together", async () => {
    const { db, owner } = await repositories();
    const directory = openDirectory({
      ...connection,
      password: config.password("factory_migrator"),
      max: 2,
      ready: { open: true },
    });
    deferLiveCleanup(() => directory.close());
    const client = proofChannels(crypto.randomUUID());
    const projectId = crypto.randomUUID();
    if (!validateProjectId(projectId)) expect.unreachable();
    await owner.query("insert into public.projects values ($1,1,2,7)", [projectId]);
    await enrol(owner, client.actor, [
      [instance, "owner"],
      [projectId, "owner"],
    ]);
    await owner.query(`set app.project_id='${projectId}'`);
    const opened = await db.resolveScope(client, projectId);
    if (!opened.ok) expect.unreachable();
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
      expect(principal).toStrictEqual(client);
      expect(stored.ownerLayer.subjectId).toBe(client.actor.actorId);
      if (!(now > 0)) expect.unreachable();
      if (request.operationName !== "add_protected_path") expect.unreachable();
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
    const pending = expect(commit()).rejects.toMatchObject({ code: "ticket_open" });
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
    await expect(commit()).rejects.toMatchObject({ code: "stale_revision" });
    await owner.query("update public.projects set version=7 where id=$1", [projectId]);
    const expired = { ...proof, challenge: { ...proof.challenge, expiresAt: 1 } };
    await expect(directory.commitChange(ctx, request, expired, check)).rejects.toMatchObject({
      code: "step_up_required",
    });
    const { channel: _, ...unverified } = client;
    const bare = await db.resolveScope({ ...unverified, verifiedOwnerChannel: false }, projectId);
    if (!bare.ok) expect.unreachable();
    await expect(directory.commitChange(bare.value, request, proof, check)).rejects.toMatchObject({
      code: "not_owner",
    });

    // The pinned owner copy must still be the one that contributed to this snapshot.
    const replaceOwner = (revision: number) =>
      owner.query("update public.project_setups set owner_layer=$1", [JSON.stringify({ ...user, revision })]);
    await replaceOwner(4);
    await expect(commit()).rejects.toMatchObject({ code: "stale_revision" });
    await replaceOwner(3);

    // Even a check returning the expected digest cannot authorize a different target or a replacement list.
    const invalid = { code: "invalid_request" };
    await expect(
      directory.commitChange(ctx, { ...request, target: crypto.randomUUID() }, proof, check),
    ).rejects.toMatchObject(invalid);
    const missing = structuredClone(request);
    Reflect.deleteProperty(missing.payload, "path");
    await expect(directory.commitChange(ctx, missing, proof, () => undefined)).rejects.toMatchObject(invalid);
    const incomplete = ["old", "new"];
    incomplete.length = 3; // A hole cannot be stored as a path.
    for (const paths of [["new"], ["old"], incomplete]) {
      const replace: CheckProjectChange = () => ({
        subjectDigest: proof.challenge.aggregateDigest,
        subject: { patch: { "policy.protected_paths": paths } },
        resolve: resolveTestSettings,
      });
      await expect(directory.commitChange(ctx, request, proof, replace)).rejects.toMatchObject(invalid);
    }

    // Fail at COMMIT, after even the receipt has been settled.
    await owner.query(`create function public.reject_change() returns trigger language plpgsql
    as $$begin raise exception 'abort'; end;$$;
    create constraint trigger fail_change after insert on public.project_changes deferrable initially deferred
    for each row execute function public.reject_change()`);
    try {
      await expect(commit()).rejects.toMatchObject(code("rejected"));
    } finally {
      await owner.query("drop function public.reject_change() cascade");
    }
    expect(await counts()).toStrictEqual(before);
    expect((await readProjectSetup(ctx))?.snapshot).toStrictEqual(initial);

    const fresh = { ...proof, challenge: { ...proof.challenge, challengeId: "fresh" } };
    const send = () => directory.commitChange(ctx, request, fresh, check);
    const [first, repeat] = await raceWrites(owner, "project_changes", send, async () => {
      await expect(directory.exclusively(async () => {})).rejects.toMatchObject({ code: "busy" });
      return send();
    });
    if (first.disposition !== "applied") expect.unreachable();
    expect(repeat).toStrictEqual(first);
    expect(await readReceipt(ctx, request)).toStrictEqual(first);
    expect(await counts()).toStrictEqual({
      layers: 2,
      policies: 2,
      snapshots: 2,
      changes: 1,
      receipts: 1,
      channels: 1,
    });
    const saved = (await readProjectSetup(ctx))?.snapshot;
    if (!saved) expect.unreachable();
    expect(first.resultingRef).toStrictEqual(saved.snapshotRef);
    expect((await readSettingsLayer(ctx, source))?.values["policy.protected_paths"]).toStrictEqual(["new", "old"]);
    if (!saved.values["policy.protected_paths"].includes("new")) expect.unreachable();
    expect(
      (
        await owner.query(`select actor_id,challenge_id,encode(subject_digest,'hex') as digest,
    old_revision,new_revision,old_snapshot_id,new_snapshot_id from public.project_changes`)
      ).rows,
    ).toStrictEqual([
      {
        actor_id: client.actor.actorId,
        challenge_id: "fresh",
        digest: fresh.challenge.aggregateDigest.slice(7),
        old_revision: "1",
        new_revision: "2",
        old_snapshot_id: initial.snapshotRef.id,
        new_snapshot_id: saved.snapshotRef.id,
      },
    ]);

    const changed = { ...request, payload: { path: "another" } };
    await expect(directory.commitChange(ctx, changed, fresh, check)).rejects.toMatchObject(conflict);
    const reused = { ...fresh, challenge: { ...fresh.challenge, aggregateDigest: digest([7, 2]) } };
    await expect(directory.commitChange(ctx, { ...changed, commandId: "other" }, reused, check)).rejects.toMatchObject({
      code: "challenge_closed",
    });
    expect((await readProjectSetup(ctx))?.snapshot).toStrictEqual(saved);
    expect(await readReceipt(ctx, { commandId: "other" })).toBe(undefined);

    // A machine edit between preview and commit invalidates both an absent and a pinned revision.
    const shared = await db.resolveScope(client, "_instance");
    if (!shared.ok) expect.unreachable();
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
    await expect(directory.commitChange(ctx, attempt, next, check)).rejects.toMatchObject({ code: "stale_revision" });
    const machine = await readSettingsLayer(shared.value, host);
    if (!machine) expect.unreachable();
    const pinned = await snapshot(machine);
    await owner.query("update public.project_setups set snapshot=$1", [JSON.stringify(pinned)]);
    await edit(1);
    const unchanged = await counts();
    const withMachine: CheckProjectChange = (input) => ({ ...check(input), machine });
    await expect(directory.commitChange(ctx, attempt, next, withMachine)).rejects.toMatchObject({
      code: "stale_revision",
    });
    expect(await counts()).toStrictEqual(unchanged);

    await owner.query("update public.projects set lifecycle=4 where id=$1", [projectId]);
    expect(await directory.commitChange(ctx, request, expired, check)).toStrictEqual(first);
    await expect(directory.commitChange(ctx, { ...request, commandId: "new" }, proof, check)).rejects.toMatchObject({
      code: "not_available",
    });
    for (const id of [projectId, instance]) {
      const grant =
        "update public.project_grants set state=$1 where target_project_id=$2 and principal_id=decode($3,'hex')";
      await owner.query(grant, [2, id, key(client.actor)]);
      await expect(send()).rejects.toMatchObject({ code: "identity_closed" });
      await owner.query(grant, [1, id, key(client.actor)]);
    }
    await owner.query(
      "delete from public.project_grants where target_project_id=$1 and principal_id=decode($2,'hex')",
      [instance, key(client.actor)],
    );
  });
});
