import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { Pool } from "pg";
import { keepShipRecord, openRepositories } from "../src/index.ts";

const projectId = "10000000-0000-4000-8000-000000000001";
const worker = { kind: "service", actorId: "worker", instanceId: "local" } as const;
async function session(t: TestContext, respond: (sql: string, params: readonly unknown[]) => unknown[]) {
  t.mock.method(Pool.prototype, "connect", async () => ({
    escapeLiteral: () => "''",
    release() {},
    getTransactionStatus: () => "I",
    async query(q: string | { text: string }, params: readonly unknown[]) {
      if (typeof q === "string") {
        if (q.startsWith("begin ")) return [{}, {}, { rows: [{ unsafe: false }] }];
        return { rows: [{ unsafe: false }], command: q.toUpperCase() };
      }
      if (q.text.includes("public.principals")) return { rows: [{ grant_kind: 1, lifecycle: 2, revision: 1 }] };
      return { rows: respond(q.text, params) };
    },
  }));
  const db = openRepositories({
    host: "local",
    port: 5432,
    database: "factory",
    password: { revealText: () => "test" },
    ready: { open: true },
    max: 1,
  });
  t.after(() => db.close());
  const scope = await db.resolveScope(worker, projectId);
  assert.ok(scope.ok);
  return scope.value;
}

for (const scenario of ["settled", "open approval", "unfinished step", "agent", "missing", "repeat"]) {
  test(`recording acceptance releases only a settled delivery turn (${scenario})`, async (t) => {
    const turn = { itemId: "item", traversalId: "pass" };
    let saved = false;
    let released = false;
    const ctx = await session(t, (sql, params) => {
      if (sql.startsWith("select body")) return scenario === "repeat" ? [{ body: "prior" }] : [];
      if (sql.startsWith("insert into public.ship_records")) {
        saved = true;
        return [{}];
      }
      assert.ok(saved);
      if (sql.startsWith("select case")) {
        assert.deepEqual(params, ["item", "pass"]);
        return scenario === "missing"
          ? []
          : [
              {
                kind: scenario === "agent" ? "agent" : "delivery",
                claim_id: "claim",
                status: "running",
                waiting: false,
                requested: false,
              },
            ];
      }
      if (sql.startsWith("select operation_id"))
        return scenario === "unfinished step" ? [{ operation_id: "merge" }] : [];
      if (sql.startsWith("select approval_id")) return scenario === "open approval" ? [{ approval_id: "gate" }] : [];
      assert.match(sql, /update public.stage_turns set active=false/);
      assert.deepEqual(params, ["item", "pass"]);
      released = true;
      return [{ kind: "delivery" }];
    });
    const result = await keepShipRecord(ctx, "accepted", "merge", async () => {
      assert.notEqual(scenario, "repeat");
      return { body: "new", turn };
    });
    assert.equal(result, scenario === "repeat" ? "prior" : "new");
    assert.equal(released, scenario === "settled");
  });
}
