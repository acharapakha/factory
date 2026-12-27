import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { ApiError, createClient } from "@acharapakha/factory-contracts/sdk";

const MINUTE = 60_000;
/** How many tickets the tracker has in its backlog, or no answer. */
type Reply = number | "timeout" | "one-ticket";

/** The service with a tracker whose answers the test gives, one for each question, and a clock that the test moves. */
async function setup(t: TestContext, patienceMs = 10_000) {
  const code = `
    import { startHttp } from "./src/bindings/http.ts";
    import { ticketBindings, ticketQueues } from "./src/bindings/tickets.ts";
    import { clientAuth } from "./tests/fixtures/items-service.ts";
    let now = Date.parse("2026-01-02T03:00:00.000Z");
    let steady = 0;
    let callers = 0;
    const questions = [];
    const open = () => ({ listQueue: () => {
      const question = Promise.withResolvers();
      questions.push(question);
      return question.promise;
    } });
    let reader = open();
    const db = { resolveScope: async (_caller, projectId) => {
      callers += 1;
      return { ok: true, value: { projectId } };
    } };
    const source = async ({ projectId }) =>
      projectId === "no-tracker" ? undefined : { reader, project: { connectorInstanceId: "tracker:workspace-1" } };
    const queue = ticketQueues({ now: () => now, steady: () => steady, patienceMs: ${patienceMs} });
    const server = await startHttp({ host: "127.0.0.1", port: 0, clientAuth: clientAuth("proj-1") },
      ticketBindings(db, source, queue));
    process.on("message", ({ passed = 0, slept = 0, reply, changed }) => {
      steady += passed;
      now += passed + slept;
      if (changed) reader = open();
      if (reply !== undefined) questions.at(-1).resolve(reply === "timeout"
        ? { ok: false, error: { kind: "timeout", operation: "listQueue", timeoutMs: 1 } }
        : { ok: true, value: {
            tickets: reply === "one-ticket"
              ? [{ key: "EX-1", title: "Title", url: "https://tracker.example/EX-1", category: "unstarted",
                  priority: 0, createdAtMs: 1, dependsOn: [] }]
              : [],
            complete: true, backlog: { count: Number(reply) || 0, complete: true },
          } });
      process.send({ callers, asked: questions.length });
    });
    process.send(server.address().port);
  `;
  const child = spawn(process.execPath, ["--input-type=module", "--eval", code], {
    cwd: new URL("../", import.meta.url),
    stdio: ["ignore", "ignore", "inherit", "ipc"],
  });
  const closed = once(child, "close");
  t.after(async () => {
    child.kill("SIGKILL");
    await closed;
  });
  const [port]: unknown[] = await Promise.race([once(child, "message"), closed]);
  assert.equal(typeof port, "number");
  const tell = async (message: { passed?: number; slept?: number; reply?: Reply; changed?: true }) => {
    const answered = once(child, "message");
    child.send(message);
    const [state]: { callers: number; asked: number }[] = await answered;
    return state ?? assert.fail("no state");
  };
  let calls = 0;
  const look = (refresh: "now" | "when_old" = "when_old", projectId = "proj-1") => {
    calls += 1;
    const baseUrl = `http://127.0.0.1:${port}`;
    return createClient({ baseUrl, token: "token-owner", projectId, onDeprecation: () => {} }).getTicketQueue({
      refresh,
    });
  };
  /** Gives the tracker's answer once every call has arrived. */
  const reply = async (answer: Reply) => {
    while ((await tell({})).callers < calls);
    await tell({ reply: answer });
  };
  /** One look for which the tracker must be asked. */
  const askedLook = async (answer: Reply, ...how: Parameters<typeof look>) => {
    const looking = look(...how);
    await reply(answer);
    return looking;
  };
  const asked = async () => (await tell({})).asked;
  return {
    look,
    reply,
    askedLook,
    asked,
    pass: (passed: number) => tell({ passed }),
    /** Moves only the clock that shows the time, as a correction or the machine's sleep does. */
    set: (slept: number) => tell({ slept }),
    change: () => tell({ changed: true }),
  };
}
type Queue = Awaited<ReturnType<Awaited<ReturnType<typeof setup>>["look"]>>;
const count = ({ answer }: Queue) => answer?.list.backlog.count;
const limit = { timeout: 20_000 };

// Why: each question uses up a part of the owner's plan, so open pages and repeated commands must share one.
test("callers share one question, and its answer serves for ten minutes", limit, async (t) => {
  const { look, reply, askedLook, asked, pass } = await setup(t);
  const together = [look(), look(), look("now")];
  await reply(1);
  assert.deepEqual((await Promise.all(together)).map(count), [1, 1, 1]);
  await pass(10 * MINUTE - 1);
  assert.equal(count(await look()), 1);
  assert.equal(await asked(), 1);
  await pass(1);
  assert.equal(count(await askedLook(2)), 2);
});

// Why: the owner has just changed a ticket and wants to see it, but no caller may use up the owner's plan.
test("a refresh asks at once, but only once a minute for all callers", limit, async (t) => {
  const { look, askedLook, asked, pass } = await setup(t);
  await askedLook(1);
  await pass(MINUTE - 1);
  const early = await look("now");
  assert.deepEqual([count(early), early.answer?.at], [1, "2026-01-02T03:00:00.000Z"]);
  assert.equal(early.refreshFrom, "2026-01-02T03:01:00.000Z");
  assert.equal((await look()).refreshFrom, undefined);
  assert.equal(await asked(), 1);
  await pass(1);
  const refreshed = await askedLook(2, "now");
  assert.deepEqual([count(refreshed), refreshed.refreshFrom], [2, undefined]);
});

// Why: a clock that is set back would keep an old answer for hours, and so would a clock that stops while the machine
// sleeps.
test("an answer grows old although the clock is set back or the machine sleeps", limit, async (t) => {
  const { askedLook, pass, set } = await setup(t);
  await askedLook(1);
  await set(-60 * MINUTE);
  await pass(10 * MINUTE);
  assert.equal(count(await askedLook(2)), 2);
  await set(10 * MINUTE);
  assert.equal(count(await askedLook(3)), 3);
});

// Why: an old list is still useful, but only if it says how old it is. A tracker that is down must not be asked by
// every caller.
test("an old answer stays with its time while the tracker fails, and the failure counts as asked", limit, async (t) => {
  const { look, askedLook, asked, pass } = await setup(t);
  await askedLook(1);
  await pass(10 * MINUTE);
  const old = await askedLook("timeout");
  assert.deepEqual([count(old), old.answer?.at], [1, "2026-01-02T03:00:00.000Z"]);
  assert.deepEqual(old.failure, { at: "2026-01-02T03:10:00.000Z", reason: "timeout" });
  assert.deepEqual(await look(), old);
  assert.equal(await asked(), 2);
  await pass(MINUTE);
  assert.equal((await askedLook(3, "now")).failure, undefined);
});

// Why: a client gives up before a slow tracker answers, and would then never learn that an answer is on its way.
test(
  "a slow tracker leaves the caller with what is known, and the answer comes with a later call",
  limit,
  async (t) => {
    const { look, reply, asked } = await setup(t, 1);
    assert.deepEqual(await look(), { projectId: "proj-1", source: "tracker", asking: true });
    await reply(1);
    const later = await look();
    assert.deepEqual([count(later), later.asking, await asked()], [1, false, 1]);
  },
);

// Why: a ticket that the factory works on would look ready, and a person would start it again.
test("without knowing its own work the factory names no ticket", limit, async (t) => {
  const { askedLook } = await setup(t);
  // This service has no database behind it, so the look at its own work fails.
  await assert.rejects(askedLook("one-ticket"), (error) => {
    return error instanceof ApiError && error.problem.code === "POLICY_STORE_UNAVAILABLE";
  });
});

// Why: one project's tickets must never be shown in another.
test("each project has its own answer, and one without a tracker says so", limit, async (t) => {
  const { look, askedLook } = await setup(t);
  await askedLook(1);
  assert.equal(count(await askedLook(2, "when_old", "proj-2")), 2);
  assert.equal(count(await look()), 1);
  assert.deepEqual(await look("now", "no-tracker"), { projectId: "no-tracker", asking: false });
});

// Why: a changed project file can take a team away, and its tickets must go at once.
test("an answer is not shown any more once the project's file has changed", limit, async (t) => {
  const { look, askedLook, change } = await setup(t, 100);
  await askedLook(1);
  await change();
  assert.deepEqual(await look(), { projectId: "proj-1", source: "tracker", asking: true });
});

// Why: the same must hold for a caller who was already waiting when the file changed.
test("an answer is not shown when the project's file changed during the question", limit, async (t) => {
  const { look, reply, change } = await setup(t);
  const looking = look();
  await reply(1);
  await looking;
  await change();
  const waiting = look();
  while ((await change()).asked < 2);
  await reply(2);
  assert.deepEqual(await waiting, { projectId: "proj-1", source: "tracker", asking: true });
});

// Why: restarting the API must not spend the shared login again while the worker still sees a refusal.
test("a tracker refusal reaches the worker and delays a new reader with a visible reason", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "tracker-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const plugin = join(root, "tickets");
  mkdirSync(join(plugin, ".claude-plugin"), { recursive: true });
  writeFileSync(join(plugin, ".claude-plugin/plugin.json"), '{"name":"tickets"}');
  writeFileSync(join(plugin, ".mcp.json"), '{"mcpServers":{"linear":{"url":"https://mcp.linear.app/mcp"}}}');
  const executable = join(plugin, "stand-in");
  const calls = join(plugin, "calls");
  writeFileSync(
    executable,
    `#!/bin/sh
echo call >> "${calls}"
echo '{"type":"rate_limit_event","rate_limit_info":{"status":"rejected"}}'
exit 1
`,
    { mode: 0o755 },
  );
  const code = `
    import assert from "node:assert/strict";
    import { linearTracker, projectSource } from "./src/bindings/project-source.ts";
    import { ticketBindings } from "./src/bindings/tickets.ts";
    const projectId = "proj-1";
    const worker = { limit: null, outage: null, readings: [] };
    const db = { resolveScope: async (who, projectId) => ({ ok: true, value: { projectId, who } }) };
    function check(context, account) {
      assert.equal(context.projectId, projectId);
      assert.equal(context.who.actorId, "gateway");
      assert.deepEqual(account, { provider: "claude", providerAccountRef: "host-login" });
    }
    const store = {
      async readProjectSetup() {
        const connector = { port: "work-source", connectorInstanceId: "linear:agent:example:tickets" };
        return {
          digest: "setup", snapshot: { values: { "project.bindings.{role}": {} } },
          setup: { configuration: { connectors: [connector] }, allowedTeamIds: ["team"] },
        };
      },
      async readQuotaAccount(context, account) {
        check(context, account);
        return worker;
      },
      async recordQuotaActivity(context, request, write) {
        return write({ area: { async retry(account, cause, decide) {
          check(context, account);
          assert.equal(cause, "limit");
          worker.limit = decide(worker);
          return 1;
        } } });
      },
    };
    async function ask(reason = "rate_limited") {
      const source = await projectSource(linearTracker(process.env), db, process.env, store);
      const queue = new Map(ticketBindings(db, source)).get("GetTicketQueue");
      const result = await queue({}, { refresh: "now" }, { projectId });
      assert.equal(result.failure?.reason, reason);
    }
    await ask();
    assert.ok(worker.limit?.retryAt);
    assert.equal(Date.parse(worker.limit.retryAt) - Date.parse(worker.limit.observedAt), 30_000);
    await ask();
    worker.limit = null;
    worker.readings = [{ observedAt: new Date().toISOString(), window: { limitReached: true } }];
    await ask();
    worker.readings[0].observedAt = new Date(Date.now() - 60_000).toISOString();
    worker.outage = { retryAt: new Date(Date.now() + 60_000).toISOString() };
    await ask("unavailable");
    worker.outage = null;
    await ask();
  `;
  execFileSync(process.execPath, ["--input-type=module", "--eval", code], {
    cwd: new URL("../", import.meta.url),
    env: {
      ...process.env,
      FACTORY_INSTANCE_ID: "test",
      FACTORY_CLAUDE_PROGRAM: executable,
      FACTORY_LINEAR_PLUGIN: plugin,
    },
    timeout: 30_000,
  });
  assert.equal(readFileSync(calls, "utf8"), "call\ncall\n");
});
