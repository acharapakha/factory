import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import { validateAssemblyRequest } from "@acharapakha/factory-contracts";
import { aFence, aLogicalTurn } from "@acharapakha/factory-testkit";
import { Pool } from "pg";
import { keepShipRecord, openRepositories, recordAssembly } from "../src/index.ts";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

const projectId = "10000000-0000-4000-8000-000000000001";
const worker = { kind: "service", actorId: "worker", instanceId: "local" } as const;
async function session(respond: (sql: string, params: readonly unknown[]) => unknown[]) {
  const pool: {
    connect(): Promise<{
      escapeLiteral(value: string): string;
      release(destroy: boolean): void;
      getTransactionStatus(): string | null;
      query(q: string | { text: string }, params: readonly unknown[]): Promise<unknown>;
    }>;
  } = Pool.prototype;
  spyOn(pool, "connect").mockImplementation(async () => ({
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
  registerTestCleanup(() => db.close());
  const scope = await db.resolveScope(worker, projectId);
  if (!scope.ok) expect.unreachable();
  return scope.value;
}

describe("accepted turn", () => {
  afterEach(() => {
    mock.restore();
  });

  for (const scenario of ["settled", "open approval", "unfinished step", "agent", "missing", "repeat"]) {
    it(`recording acceptance releases only a settled delivery turn (${scenario})`, async () => {
      const turn = { itemId: "item", traversalId: "pass" };
      let saved = false;
      let released = false;
      const ctx = await session((sql, params) => {
        if (sql.startsWith("select body")) return scenario === "repeat" ? [{ body: "prior" }] : [];
        if (sql.startsWith("insert into public.ship_records")) {
          saved = true;
          return [{}];
        }
        if (!saved) expect.unreachable();
        if (sql.startsWith("select case")) {
          expect(params).toStrictEqual(["item", "pass"]);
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
        expect(sql).toMatch(/update public.stage_turns set active=false/);
        expect(params).toStrictEqual(["item", "pass"]);
        released = true;
        return [{ kind: "delivery" }];
      });
      const result = await keepShipRecord(ctx, "accepted", "merge", async () => {
        expect(scenario).not.toBe("repeat");
        return { body: "new", turn };
      });
      expect(result).toBe(scenario === "repeat" ? "prior" : "new");
      expect(released).toBe(scenario === "settled");
    });
  }

  // Why: the commit of a finished turn reads this row too. A refused row would lose the writer's change.
  it("a stored assembly request that names the reason for its writer can still be read", async () => {
    const fence = aFence();
    const request = {
      projectId,
      itemId: "item",
      traversalId: "pass",
      assignmentId: aLogicalTurn().assignmentId,
      fence,
      runtimeManifestRef: "runtime",
      selectionRevision: 0,
      sessionId: "session",
      provider: "claude",
      profileId: "claude",
      roleMode: "code",
      purpose: "standard",
    };
    if (!validateAssemblyRequest(request)) expect.unreachable();
    const refusal: Parameters<typeof recordAssembly>[2] = { refused: true, errors: [{ variant: "invalid_input" }] };
    let extra: object = { providerReason: "claude, because a draw decided." };
    const ctx = await session((sql) => {
      if (sql.includes("public.run_fences"))
        return [
          {
            run_id: fence.runId,
            generation: String(fence.generation),
            attempt_id: fence.attemptId,
            prior_attempt_id: fence.attemptId,
            reason: "new_attempt",
            terminal: false,
            run_state: { runId: fence.runId, tag: "provisioning" },
          },
        ];
      expect(sql).toMatch(/^select request,result from public.assembly_results/);
      return [{ request: { ...request, ...extra }, result: refusal }];
    });
    expect(await recordAssembly(ctx, request, refusal)).toStrictEqual(refusal);
    extra = { other: "field" };
    await expect(recordAssembly(ctx, request, refusal)).rejects.toThrow();
  });
});

afterEach(async () => {
  const errors: unknown[] = [];
  for (const cleanup of testCleanups.splice(0).reverse()) {
    try {
      await cleanup();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "Test cleanup failed");
});
