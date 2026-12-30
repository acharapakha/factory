import { afterEach, beforeEach, describe, expect, it } from "bun:test";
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

describe("inventory", () => {
  let db: Client;
  let directory: ReturnType<typeof openDirectory>;
  const key = Buffer.from(digest(owner.actor).slice(7), "hex");

  beforeEach(async () => {
    const at = { host: "127.0.0.1", port: Number(process.env.POSTGRES_PORT), database: "factory" };
    const password = process.env.FACTORY_MIGRATOR_PASSWORD;
    if (!password) expect.unreachable();
    db = new Client({ ...at, user: "factory_migrator", password });
    await db.connect();
    directory = openDirectory({ ...at, password: { revealText: () => password }, max: 1, ready: { open: true } });
  });

  afterEach(async () => {
    try {
      if (!directory) return;
      await directory.close();
      await db.query("rollback");
      for (const id of [active, evaluation]) {
        await db.query(`set app.project_id='${id}'`);
        await db.query("delete from public.run_fences where run_id='new'");
        await db.query("delete from public.outbox");
        await db.query("delete from public.human_steps");
        await db.query("delete from public.command_receipts");
        await db.query("delete from public.items_projection");
        await db.query("delete from public.intakes where intake_id='fresh'");
      }
      await db.query("delete from public.project_grants where principal_id=$1", [key]);
      await db.query("delete from public.principals where id=$1", [key]);
      await db.query("delete from public.projects where id in ($1,$2,$3)", [active, archived, evaluation]);
    } finally {
      await db?.end();
    }
  });

  // A file can disappear after a start. Its intake must still prevent an update before the first item is stored.
  it("operator inventory waits for starts and checks every stored project", async () => {
    const other = { ...owner, actor: { ...owner.actor, actorId: crypto.randomUUID() } };
    const empty = { projects: [], idle: true, openKinds: [] };
    expect(await directory.inventory(owner)).toStrictEqual(empty);
    await db.query("insert into public.principals values ($1,1,1)", [key]);
    await db.query("insert into public.project_grants values ($1,$2,1,1,3)", [key, instance]);
    await (async () => {
      expect(await directory.inventory(owner)).toStrictEqual(empty);
      await expect(directory.inventory(other)).rejects.toMatchObject({ code: "not_owner" });
      await db.query("update public.project_grants set state=2 where principal_id=$1", [key]);
      await expect(directory.inventory(owner)).rejects.toMatchObject({ code: "identity_closed" });
    })();
    await db.query("update public.project_grants set state=1 where principal_id=$1", [key]);
    await db.query("insert into public.projects values ($1,1,2,7),($2,1,4,11),($3,2,2,1)", [
      active,
      archived,
      evaluation,
    ]);
    for (const id of [active, archived, evaluation])
      await db.query("insert into public.project_grants values ($1,$2,1,1,3)", [key, id]);

    const projects = [
      { projectId: active, lifecycle: "active", version: 7, openWork: false, openKinds: [] },
      { projectId: archived, lifecycle: "archived", version: 11, openWork: false, openKinds: [] },
    ];
    expect<unknown>(await directory.inventory(owner)).toStrictEqual({ ...empty, projects });

    await (async () => {
      const { channel: _, ...session } = owner;
      await expect(directory.inventory({ ...session, verifiedOwnerChannel: false })).rejects.toMatchObject({
        code: "invalid",
      });
      for (const id of [instance, archived]) {
        await db.query("update public.project_grants set state=2 where target_project_id=$1 and principal_id=$2", [
          id,
          key,
        ]);
        await expect(directory.inventory(owner)).rejects.toMatchObject({ code: "identity_closed" });
        await db.query("update public.project_grants set state=1 where target_project_id=$1 and principal_id=$2", [
          id,
          key,
        ]);
      }
    })();

    const start = `insert into public.intakes values
    ($1,'fresh','source','one',1,'ticket','task','{"disposition":"observed"}','{}',null,null,now())`;
    await db.query(`set app.project_id='${active}'`);
    await db.query("begin");
    await db.query("select from public.projects where id=$1 for share", [active]);
    // An unrelated login must be refused even while the project row is held by a start.
    await expect(directory.inventory(other)).rejects.toMatchObject({ code: "identity_closed" });
    await db.query(start, [active]);
    const pending = directory.inventory(owner);
    const blocked = "select from pg_locks where not granted and pg_backend_pid()=any(pg_blocking_pids(pid))";
    const deadline = Date.now() + 30_000;
    while (!(await db.query(blocked)).rows.length) {
      if (!(Date.now() < deadline)) expect.unreachable("inventory did not wait for the start");
      await setTimeout(5);
    }
    // An unrelated setup can still take the directory lock while the inventory waits.
    const lock = await db.query("select pg_try_advisory_xact_lock(hashtextextended('project-directory', 1)) as free");
    await db.query("commit");
    const openKinds = ["intakes"];
    expect<unknown>(await pending).toStrictEqual({
      projects: [{ ...projects[0], openWork: true, openKinds }, projects[1]],
      idle: false,
      openKinds,
    });
    if (lock.rows[0]?.free !== true) expect.unreachable();

    await db.query(`update public.intakes set record='{"disposition":"dismissed"}'`);
    expect<unknown>(await directory.inventory(owner)).toStrictEqual({ ...empty, projects });
    // A dead dispatch still needs attention unless the exact start, receipt or target accounts for it.
    await db.query(
      `insert into public.command_receipts values
    ($1,'owner','cancel',$1,sha256('cancel'::bytea),'{"disposition":"declined"}')`,
      [active],
    );
    await db.query(
      `insert into public.outbox(project_id,id,kind,dedupe_key,target_ref,contract,payload,state,created_at,next_try,attempt_count,delivery_outcome,receipt_key,preconditions)
    values ($1,gen_random_uuid(),1,'fresh','ticket','urn:factory:pipeline:BoundIntakeSignal:1','{}',3,now(),now(),2,'never_sent',null,null),
           ($1,gen_random_uuid(),1,$1::uuid::text,'ticket','urn:factory:pipeline:OwnerCommand:1','{"variant":"cancel"}',3,now(),now(),1,'workflow_missing',$1,'{}'),
           ($1,gen_random_uuid(),1,'result','other','urn:factory:pipeline:PipelineApprovalResolved:1','{}',3,now(),now(),1,'target_not_found',null,null)`,
      [active],
    );
    await db.query(
      `insert into public.outbox(project_id,id,kind,dedupe_key,event_id,topic,state,created_at,next_try,attempt_count)
     values ($1,gen_random_uuid(),2,'wake','event','topic',3,now(),now(),2)`,
      [active],
    );
    await db.query(
      `insert into public.outbox(project_id,id,kind,dedupe_key,target_ref,contract,payload,state,created_at,next_try,attempt_count)
     values ($1,gen_random_uuid(),1,'close','other','urn:factory:human-desk:HumanStepClosedSignal:1','{}',3,now(),now(),1),
            ($1,gen_random_uuid(),1,'choice','other','urn:factory:pipeline:DirectionReceived:1','{}',3,now(),now(),1),
            ($1,gen_random_uuid(),1,'report','step','urn:factory:human-desk:HumanReportRef:1','{}',3,now(),now(),1)`,
      [active],
    );
    expect((await directory.inventory(owner)).openKinds).toStrictEqual(["deliveries"]);
    await db.query(`insert into public.items_projection values ($1,'other','task','failed',0,'{}',null,'[]',1,'end')`, [
      active,
    ]);
    if ((await directory.inventory(owner)).idle !== false) expect.unreachable();
    await db.query(
      `insert into public.human_steps(project_id,step_id,item_id,assignment_id,owner_key,setup,state,waiter,revision,outcome)
     values ($1,'step','other','a',sha256('owner'::bytea),'{}','done','done',2,'{}')`,
      [active],
    );
    if ((await directory.inventory(owner)).idle !== true) expect.unreachable();
    await db.query(`set app.project_id='${evaluation}'`);
    // An evaluation can have a run before there is an item or even an intake.
    await db.query(
      `insert into public.run_fences values
    ($1,'new',0,null,'none','new_attempt',false,'{"tag":"requested","runId":"new"}',0)`,
      [evaluation],
    );
    expect<unknown>(await directory.inventory(owner)).toStrictEqual({ projects, idle: false, openKinds: ["runs"] });
  });
});
