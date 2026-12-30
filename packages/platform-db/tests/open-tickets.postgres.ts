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

  // Why: an update that waits for the last open ticket never comes in a factory that always works.
  it("a new step of the schema goes in while a ticket is open", async () => {
    const { rows } = await operator.query("select id::text from public.projects");
    let open = 0;
    for (const { id } of rows) {
      await operator.query("begin");
      await operator.query(`set local app.project_id='${id}'`);
      const found = await operator.query(
        "select from public.items_projection where status not in ('failed','closed','cancelled')",
      );
      open += found.rowCount ?? 0;
      await operator.query("commit");
    }
    expect(open).toBeGreaterThan(0);
    expect(await migrationPlan([{ tables: {}, sql: ["select 1"] }]).run(login)).toBe("ready");
  });
});
