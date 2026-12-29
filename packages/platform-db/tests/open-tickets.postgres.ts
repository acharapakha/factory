import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { Client } from "pg";
import { migrationPlan } from "../src/migrate.ts";

describe("open tickets", () => {
  const password = (role: string) => process.env[`${role.toUpperCase()}_PASSWORD`] ?? "";
  const at = { host: "127.0.0.1", port: Number(process.env.POSTGRES_PORT), database: process.env.PGDATABASE ?? "" };
  const login = { ...at, password: (role: string) => ({ revealText: () => password(role) }) };
  let operator: Client;

  beforeEach(async () => {
    const user = "factory_migrator";
    operator = new Client({ ...at, user, password: password(user) });
    await operator.connect();
  });
  afterEach(() => operator.end());

  // Why: the build that an open ticket needs refuses a newer schema, so after the update nothing could end the ticket.
  it("a new step of the schema waits until no ticket is open", async () => {
    const { rows } = await operator.query("select id::text from public.projects");
    const inEach = async (...statements: string[]) => {
      for (const { id } of rows) {
        await operator.query("begin");
        await operator.query(`set local app.project_id='${id}'`);
        for (const statement of statements) await operator.query(statement);
        await operator.query("commit");
      }
    };
    // The proofs above also leave tickets on other builds. The check names any of them, so keep those of one build.
    const onBuild = `exists(select from public.active_release a join public.runtime_releases r on r.release_id=a.release_id
    where r.manifest->'components' @> '[{"kind":"workflow_build","version":"build-1"}]')`;
    await inEach(
      "update public.outbox set state=2 where kind=1 and state=1",
      `update public.items_projection set status='closed' where not ${onBuild}`,
      `update public.intakes set record='{"disposition":"dismissed"}' where not ${onBuild}`,
    );
    const later = migrationPlan([{ tables: {}, sql: ["select 1"] }]);
    expect(await later.run(login)).toStrictEqual({ openTicketsNeed: "build-1" });
    // Nothing changed, so the build that runs now goes on.
    expect(await migrationPlan().run(login)).toBe("ready");

    // A ticket that was started a moment ago has no item yet, and its workflow already belongs to that build.
    await inEach(
      "update public.items_projection set status='closed'",
      `insert into public.intakes select project_id,'fresh','linear','ticket',1,'fresh','task',
      '{"disposition":"observed"}','{}',null,null,clock_timestamp() from public.active_release where ${onBuild}`,
    );
    expect(await later.run(login)).toStrictEqual({ openTicketsNeed: "build-1" });
    // An item can record its end before the last run has left the host.
    await inEach(
      `update public.intakes set record='{"disposition":"dismissed"}'`,
      `insert into public.items_projection select project_id,'held','task','failed',0,'{}',null,'[]',1,'end' from public.active_release where ${onBuild}`,
      `insert into public.stage_turns select project_id,'held','stage','agent',1,false,true,now(),'claim',now(),null from public.active_release where ${onBuild}`,
    );
    expect(await later.run(login)).toStrictEqual({ openTicketsNeed: "build-1" });
    await inEach("update public.stage_turns set active=false,released_at=now() where item_id='held'");
    expect(await later.run(login)).toBe("ready");
  });
});
