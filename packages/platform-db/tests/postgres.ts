import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { aProjectPair } from "@acharapakha/factory-testkit";
import { Client, DatabaseError } from "pg";
import { readiness } from "../src/index.ts";
import { type Expansion, migrationPlan } from "../src/migrate.ts";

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
const fixture: Expansion = {
  tables: {
    attempts: {
      scope: "tenant",
      columns: { project_id: "uuid", run_id: "integer", generation: "integer", attempt_id: "integer" },
      key: ["project_id", "run_id", "generation", "attempt_id"],
    },
    turns: {
      scope: "tenant",
      columns: { project_id: "uuid", run_id: "integer", generation: "integer", attempt_id: "integer" },
      key: ["project_id", "run_id", "generation", "attempt_id"],
      references: { attempts: ["project_id", "run_id", "generation", "attempt_id"] },
    },
    notes: { scope: "tenant", columns: { project_id: "uuid", id: "integer" }, key: ["project_id", "id"] },
    protected_rows: { scope: "tenant", columns: { project_id: "uuid", id: "integer" }, key: ["project_id", "id"] },
  },
  sql: [
    "grant select,insert on public.turns to factory_app",
    "grant select,insert on public.notes to factory_app",
    "grant update(project_id) on public.turns to factory_app",
    "create view public.visible_rows with (security_barrier=true) as select id from public.protected_rows",
    "grant select on public.visible_rows to factory_app",
    "create schema auth",
    "grant usage on schema auth to factory_app, factory_proxy",
    "create function auth.lookup_run_token(bytea) returns boolean language sql security definer set search_path=pg_catalog,pg_temp as 'SELECT false'",
    "grant execute on function auth.lookup_run_token(bytea) to factory_app,factory_proxy",
    tombstone(""),
    tombstone(namedArgs),
    "create function auth.tombstone() returns boolean language sql security definer set search_path=pg_catalog,pg_temp as 'SELECT false'",
    "grant execute on function public.tombstone() to factory_remediation_svc",
  ],
  facts: [
    ["grant", "table", "public", "turns", "", "factory_app", "SELECT"],
    ["grant", "table", "public", "turns", "", "factory_app", "INSERT"],
    ["grant", "table", "public", "notes", "", "factory_app", "SELECT"],
    ["grant", "table", "public", "notes", "", "factory_app", "INSERT"],
    ["grant", "column", "public", "turns", "project_id", "factory_app", "UPDATE"],
    ["view", "visible_rows", "SELECT id FROM public.protected_rows;"],
    ["grant", "view", "public", "visible_rows", "", "factory_app", "SELECT"],
    ["schema", "auth"],
    ...["factory_app", "factory_proxy"].map((role) => ["grant", "schema", "", "auth", "", role, "USAGE"]),
    ["function", "auth", "lookup_run_token", "bytea", "boolean", "SELECT false"],
    ["function", "public", "tombstone", "", "boolean", "SELECT false"],
    ["grant", "function", "auth", "lookup_run_token", "bytea", "factory_app", "EXECUTE"],
    ["grant", "function", "auth", "lookup_run_token", "bytea", "factory_proxy", "EXECUTE"],
    ["function", "public", "tombstone", namedArgs, "boolean", "SELECT false"],
    ["function", "auth", "tombstone", "", "boolean", "SELECT false"],
    ["grant", "function", "public", "tombstone", "", "factory_remediation_svc", "EXECUTE"],
  ],
};

const plan = migrationPlan([fixture]);

// The real entry must serialize installs and leave the original record untouched on replay.
test("fresh install and reboot through the app and service logins", async (t) => {
  const gate = readiness("factory_app");
  t.after(() => gate.close());
  assert.equal(await gate.selfCheck(appConfig), false);
  const run = () => spawnSync(process.execPath, ["apps/migrate/src/main.ts"], { encoding: "utf8" });
  assert.equal(run().status, 0);
  assert.equal(await gate.selfCheck(appConfig), true);
  const client = await login("factory_migrator");
  t.after(() => client.end());
  const history = async () => (await client.query("select xmin::text,* from public.schema_migrations")).rows;
  const before = await history();
  assert.equal(before.length, 2);
  assert.equal(run().status, 0);
  assert.deepEqual(await history(), before);
  await client.query("update public.schema_migrations set checksum=sha256('wrong'::bytea)");
  assert.equal(run().status, 1);
  assert.equal(await gate.selfCheck(appConfig), false);
  for (const row of before)
    await client.query("update public.schema_migrations set checksum=$1 where sequence=$2", [
      row.checksum,
      row.sequence,
    ]);
  assert.deepEqual(await Promise.all([plan.run(config), plan.run(config)]), ["ready", "ready"]);
  assert.equal(await migrationPlan([]).run(config), "RECOVERY_PLAN_REQUIRED");
});

async function login(user: string) {
  const client = new Client({ ...connection, user, password: password(user) });
  await client.connect();
  return client;
}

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
    await owner.query("select set_config('app.project_id',$1,true)", [project]);
    await owner.query("insert into public.attempts values ($1,1,1,1),($1,2,1,$2)", [project, id]);
    if (project === p2) await owner.query("insert into public.attempts values ($1,3,1,1)", [p2]);
    await owner.query("insert into public.protected_rows values ($1,$2)", [project, id]);
    await owner.query("commit");
  }
  for (const {
    turn: { projectId: project },
    canary: id,
  } of [first, second]) {
    await app.query("begin");
    await app.query("select set_config('app.project_id',$1,true)", [project]);
    await app.query("insert into public.turns values ($1,1,1,1)", [project]);
    assert.deepEqual((await app.query("select * from public.visible_rows")).rows, [{ id }]);
    const visible = (id: number) => app.query("select id from public.visible_rows where id=$1", [id]);
    const foreignId = project === p1 ? second.canary : first.canary;
    const missing = await visible(0);
    assert.deepEqual(missing.rows, []);
    assert.deepEqual((await visible(foreignId)).rows, missing.rows);
    assert.deepEqual((await app.query("select project_id from public.turns")).rows, [{ project_id: project }]);
    await app.query("commit");
  }
  const worker = await login("factory_app");
  t.after(() => worker.end());
  for (const client of [worker, app, owner]) {
    assert.deepEqual((await client.query("select * from public.turns")).rows, []);
    assert.deepEqual((await client.query("select * from public.visible_rows")).rows, []);
  }
  await worker.query("begin");
  await worker.query("select set_config('app.project_id','',true)");
  assert.deepEqual((await worker.query("select * from public.turns")).rows, []);
  assert.deepEqual((await worker.query("select * from public.visible_rows")).rows, []);
  await worker.query("rollback");
  const denied = async (sql: string, code: string, project?: string) => {
    await worker.query("begin");
    if (project) await worker.query("select set_config('app.project_id',$1,true)", [project]);
    await assert.rejects(worker.query(sql), (err: unknown) => err instanceof DatabaseError && err.code === code);
    await worker.query("rollback");
  };
  const foreign = `insert into public.turns values ('${p2}',2,1,2)`;
  await denied(foreign, "42501");
  await denied(foreign, "42501", p1);
  await denied(`update public.turns set project_id='${p2}'`, "42501", p1);
  await denied("select * from public.turns", "22P02", "bad");
  await denied(`insert into public.turns values ('${p1}',3,1,1)`, "23503", p1);
  await denied(`insert into public.turns values ('${p1}',2,1,2)`, "23503", p1);
  await denied("select * from public.protected_rows", "42501", p1);
  for (const project of [p1, p2]) {
    await app.query("begin");
    await app.query("select set_config('app.project_id',$1,true)", [project]);
    assert.deepEqual((await app.query("select * from public.turns")).rows, [
      { project_id: project, run_id: 1, generation: 1, attempt_id: 1 },
    ]);
    await app.query("commit");
  }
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
  const replaceNamed = (args: string) =>
    `set role factory_migrator; drop function public.tombstone(uuid,uuid); ${tombstone(args)}; reset role`;
  for (const [change, restore] of [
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
    ["alter role factory_proxy bypassrls", "alter role factory_proxy nobypassrls"],
    ["grant factory_remediation_svc to factory_app", "revoke factory_remediation_svc from factory_app"],
    ["alter table public.turns no force row level security", "alter table public.turns force row level security"],
    [
      "alter policy project_scope on public.turns using(true)",
      `alter policy project_scope on public.turns using(${scope})`,
    ],
    [
      "alter policy project_scope on public.turns with check(true)",
      `alter policy project_scope on public.turns with check(${scope})`,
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
      "create or replace function auth.lookup_run_token(bytea) returns boolean language sql security definer set search_path=pg_catalog,pg_temp as 'SELECT true'",
      "create or replace function auth.lookup_run_token(bytea) returns boolean language sql security definer set search_path=pg_catalog,pg_temp as 'SELECT false'",
    ],
    ["create policy extra on public.turns using (true)", "drop policy extra on public.turns"],
    ["create schema extra", "drop schema extra"],
    ["create table public.extra(id uuid)", "drop table public.extra"],
    ["create index extra on public.turns(run_id)", "drop index public.extra"],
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
    } finally {
      await admin.query(restore);
    }
  }
  assert.equal(await gate.selfCheck(appConfig), true);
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
  await owner.query("select set_config('app.project_id',$1,true)", [p2]);
  await owner.query("insert into public.protected_rows values ($1,3)", [p2]);
  await owner.query("commit");
  assert.equal(await copy.run(config), "stopped");
  const gate = copy.readiness("factory_app");
  t.after(() => gate.close());
  assert.equal(await gate.selfCheck(appConfig), false);
  for (const project of [p1, p2]) {
    await owner.query("begin");
    await owner.query("select set_config('app.project_id',$1,true)", [project]);
    assert.deepEqual((await owner.query("select id from public.copied")).rows, project === p1 ? [{ id: 1 }] : []);
    if (project === p2) await owner.query("delete from public.protected_rows where id=3");
    await owner.query("commit");
  }
  assert.equal(await copy.run(config), "ready");
  assert.equal(await gate.selfCheck(appConfig), true);
  await owner.query("begin");
  await owner.query("select set_config('app.project_id',$1,true)", [p2]);
  assert.deepEqual((await owner.query("select id from public.copied")).rows, [{ id: 2 }]);
  assert.deepEqual((await owner.query("select id from public.protected_rows")).rows, [{ id: 2 }]);
  await owner.query("rollback");
  await owner.query("update public.schema_migrations set status=2 where sequence=4");
  assert.equal(await gate.selfCheck(appConfig), false);
  assert.equal(await copy.run(config), "stopped");
});
