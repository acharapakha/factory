import assert from "node:assert/strict";
import { test } from "node:test";
import { Client } from "pg";
import { migrationPlan } from "../src/migrate.ts";

// Why: the build that an open ticket needs refuses a newer schema, so after the update nothing could end the ticket.
test("a new step of the schema waits until no ticket is open", async (t) => {
  const password = (role: string) => process.env[`${role.toUpperCase()}_PASSWORD`] ?? "";
  const at = { host: "127.0.0.1", port: Number(process.env.POSTGRES_PORT), database: process.env.PGDATABASE ?? "" };
  const login = { ...at, password: (role: string) => ({ revealText: () => password(role) }) };
  const user = "factory_migrator";
  const operator = new Client({ ...at, user, password: password(user) });
  await operator.connect();
  t.after(() => operator.end());
  const later = migrationPlan([{ tables: {}, sql: ["select 1"] }]);
  assert.deepEqual(await later.run(login), { openTicketsNeed: "build-1" });
  // Nothing changed, so the build that runs now goes on.
  assert.equal(await migrationPlan().run(login), "ready");

  const { rows } = await operator.query("select id::text from public.projects");
  const inEach = async (...statements: string[]) => {
    for (const { id } of rows) {
      await operator.query("begin");
      await operator.query(`set local app.project_id='${id}'`);
      for (const statement of statements) await operator.query(statement);
      await operator.query("commit");
    }
  };
  // A ticket that was started a moment ago has no item yet, and its workflow already belongs to that build.
  await inEach(
    "update public.items_projection set status='closed'",
    `insert into public.intakes select project_id,'fresh','linear','ticket',1,'fresh','task',
      '{"disposition":"observed"}','{}',null,null,clock_timestamp() from public.active_release`,
  );
  assert.deepEqual(await later.run(login), { openTicketsNeed: "build-1" });
  await inEach(`update public.intakes set record='{"disposition":"dismissed"}'`);
  assert.equal(await later.run(login), "ready");
});
