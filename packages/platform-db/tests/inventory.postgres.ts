import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";
import { digest } from "@acharapakha/factory-contracts/digest";
import { Client } from "pg";
import { openDirectory } from "../src/provision.ts";

const instance = "00000000-0000-4000-8000-000000000000";
const [active, archived, evaluation] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()].sort();
const owner = {
  kind: "client",
  actor: { instanceId: "local", actorId: crypto.randomUUID(), kind: "human" },
  origin: "human",
  verifiedOwnerChannel: true,
  channel: "cli",
  principalScopeId: "owner",
  accountId: "account",
  sessionId: "session",
  clientId: "cli",
} as const;

// A file can disappear after a start. Its intake must still prevent an update before the first item is stored.
test("operator inventory waits for starts and checks every stored project", async (t) => {
  const at = { host: "127.0.0.1", port: Number(process.env.POSTGRES_PORT), database: "factory" };
  const password = process.env.FACTORY_MIGRATOR_PASSWORD;
  assert.ok(password);
  const db = new Client({ ...at, user: "factory_migrator", password });
  await db.connect();
  const directory = openDirectory({ ...at, password: { revealText: () => password }, max: 1, ready: { open: true } });
  const key = Buffer.from(digest(owner.actor).slice(7), "hex");
  t.after(async () => {
    await directory.close();
    try {
      await db.query("rollback");
      for (const id of [active, evaluation]) {
        await db.query(`set app.project_id='${id}'`);
        await db.query("delete from public.intakes where intake_id='fresh'");
      }
      await db.query("delete from public.project_grants where principal_id=$1", [key]);
      await db.query("delete from public.principals where id=$1", [key]);
      await db.query("delete from public.projects where id in ($1,$2,$3)", [active, archived, evaluation]);
    } finally {
      await db.end();
    }
  });

  assert.deepEqual(await directory.inventory(owner), { projects: [], idle: true });
  await db.query("insert into public.projects values ($1,1,2,7),($2,1,4,11),($3,2,2,1)", [
    active,
    archived,
    evaluation,
  ]);
  await db.query("insert into public.principals values ($1,1,1)", [key]);
  for (const id of [instance, active, archived, evaluation])
    await db.query("insert into public.project_grants values ($1,$2,1,1,3)", [key, id]);

  const projects = [
    { projectId: active, lifecycle: "active", version: 7, openWork: false },
    { projectId: archived, lifecycle: "archived", version: 11, openWork: false },
  ];
  assert.deepEqual(await directory.inventory(owner), { projects, idle: true });

  await t.test("only the verified owner of the installation and every project can inspect work", async () => {
    const { channel: _, ...session } = owner;
    await assert.rejects(directory.inventory({ ...session, verifiedOwnerChannel: false }), { code: "invalid" });
    for (const id of [instance, archived]) {
      await db.query("update public.project_grants set state=2 where target_project_id=$1 and principal_id=$2", [
        id,
        key,
      ]);
      await assert.rejects(directory.inventory(owner), { code: "identity_closed" });
      await db.query("update public.project_grants set state=1 where target_project_id=$1 and principal_id=$2", [
        id,
        key,
      ]);
    }
  });

  const start = `insert into public.intakes values
    ($1,'fresh','source','one',1,'ticket','task','{"disposition":"observed"}','{}',null,null,now())`;
  await db.query(`set app.project_id='${active}'`);
  await db.query("begin");
  await db.query("select from public.projects where id=$1 for share", [active]);
  await db.query(start, [active]);
  const pending = directory.inventory(owner);
  const blocked = "select from pg_locks where not granted and pg_backend_pid()=any(pg_blocking_pids(pid))";
  const deadline = Date.now() + 3000;
  while (!(await db.query(blocked)).rows.length) {
    assert.ok(Date.now() < deadline, "inventory did not wait for the start");
    await setTimeout(5);
  }
  await db.query("commit");
  assert.deepEqual(await pending, { projects: [{ ...projects[0], openWork: true }, projects[1]], idle: false });

  await db.query(`update public.intakes set record='{"disposition":"dismissed"}'`);
  assert.deepEqual(await directory.inventory(owner), { projects, idle: true });
  await db.query(`set app.project_id='${evaluation}'`);
  await db.query(start, [evaluation]);
  assert.deepEqual(await directory.inventory(owner), { projects, idle: false });
});
