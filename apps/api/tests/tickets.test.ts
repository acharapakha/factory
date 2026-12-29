import { expect, onTestFinished, test } from "bun:test";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { ApiError, createClient } from "@acharapakha/factory-contracts/sdk";
import "@acharapakha/factory-testkit/leftovers";

const MINUTE = 60_000;
/** How many tickets the tracker has in its backlog, or no answer. */
type Reply = number | "timeout" | "one-ticket";

/** The service with a tracker whose answers the test gives, one for each question, and a clock that the test moves. */
async function setup(patienceMs = 10_000) {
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
  onTestFinished(async () => {
    child.kill("SIGKILL");
    await closed;
  });
  const [port]: unknown[] = await Promise.race([once(child, "message"), closed]);
  if (typeof port !== "number") expect.unreachable();
  const tell = async (message: { passed?: number; slept?: number; reply?: Reply; changed?: true }) => {
    const answered = once(child, "message");
    child.send(message);
    const [state]: { callers: number; asked: number }[] = await answered;
    return state ?? expect.unreachable("no state");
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
test(
  "callers share one question, and its answer serves for ten minutes",
  async () => {
    const { look, reply, askedLook, asked, pass } = await setup();
    const together = [look(), look(), look("now")];
    await reply(1);
    expect((await Promise.all(together)).map(count)).toStrictEqual([1, 1, 1]);
    await pass(10 * MINUTE - 1);
    expect(count(await look())).toBe(1);
    expect(await asked()).toBe(1);
    await pass(1);
    expect(count(await askedLook(2))).toBe(2);
  },
  limit,
);

// Why: the owner has just changed a ticket and wants to see it, but no caller may use up the owner's plan.
test(
  "a refresh asks at once, but only once a minute for all callers",
  async () => {
    const { look, askedLook, asked, pass } = await setup();
    await askedLook(1);
    await pass(MINUTE - 1);
    const early = await look("now");
    expect([count(early), early.answer?.at]).toStrictEqual([1, "2026-01-02T03:00:00.000Z"]);
    if (early.refreshFrom !== "2026-01-02T03:01:00.000Z") expect.unreachable();
    if ((await look()).refreshFrom !== undefined) expect.unreachable();
    expect(await asked()).toBe(1);
    await pass(1);
    const refreshed = await askedLook(2, "now");
    expect([count(refreshed), refreshed.refreshFrom]).toStrictEqual([2, undefined]);
  },
  limit,
);

// Why: a clock that is set back would keep an old answer for hours, and so would a clock that stops while the machine
// sleeps.
test(
  "an answer grows old although the clock is set back or the machine sleeps",
  async () => {
    const { askedLook, pass, set } = await setup();
    await askedLook(1);
    await set(-60 * MINUTE);
    await pass(10 * MINUTE);
    expect(count(await askedLook(2))).toBe(2);
    await set(10 * MINUTE);
    expect(count(await askedLook(3))).toBe(3);
  },
  limit,
);

// Why: an old list is still useful, but only if it says how old it is. A tracker that is down must not be asked by
// every caller.
test(
  "an old answer stays with its time while the tracker fails, and the failure counts as asked",
  async () => {
    const { look, askedLook, asked, pass } = await setup();
    await askedLook(1);
    await pass(10 * MINUTE);
    const old = await askedLook("timeout");
    expect([count(old), old.answer?.at]).toStrictEqual([1, "2026-01-02T03:00:00.000Z"]);
    expect(old.failure).toStrictEqual({ at: "2026-01-02T03:10:00.000Z", reason: "timeout" });
    expect(await look()).toStrictEqual(old);
    expect(await asked()).toBe(2);
    await pass(MINUTE);
    if ((await askedLook(3, "now")).failure !== undefined) expect.unreachable();
  },
  limit,
);

// Why: a client gives up before a slow tracker answers, and would then never learn that an answer is on its way.
test(
  "a slow tracker leaves the caller with what is known, and the answer comes with a later call",
  async () => {
    const { look, reply, asked } = await setup(1);
    expect<unknown>(await look()).toStrictEqual({ projectId: "proj-1", source: "tracker", asking: true });
    await reply(1);
    const later = await look();
    expect([count(later), later.asking, await asked()]).toStrictEqual([1, false, 1]);
  },
  limit,
);

// Why: a ticket that the factory works on would look ready, and a person would start it again.
test(
  "without knowing its own work the factory names no ticket",
  async () => {
    const { askedLook } = await setup();
    // This service has no database behind it, so the look at its own work fails.
    await expect(askedLook("one-ticket")).rejects.toThrow(
      expect.toSatisfy((error) => {
        return error instanceof ApiError && error.problem.code === "POLICY_STORE_UNAVAILABLE";
      }),
    );
  },
  limit,
);

// Why: one project's tickets must never be shown in another.
test(
  "each project has its own answer, and one without a tracker says so",
  async () => {
    const { look, askedLook } = await setup();
    await askedLook(1);
    expect(count(await askedLook(2, "when_old", "proj-2"))).toBe(2);
    expect(count(await look())).toBe(1);
    expect<unknown>(await look("now", "no-tracker")).toStrictEqual({ projectId: "no-tracker", asking: false });
  },
  limit,
);

// Why: a changed project file can take a team away, and its tickets must go at once.
test(
  "an answer is not shown any more once the project's file has changed",
  async () => {
    const { look, askedLook, change } = await setup(100);
    await askedLook(1);
    await change();
    expect<unknown>(await look()).toStrictEqual({ projectId: "proj-1", source: "tracker", asking: true });
  },
  limit,
);

// Why: the same must hold for a caller who was already waiting when the file changed.
test(
  "an answer is not shown when the project's file changed during the question",
  async () => {
    const { look, reply, change } = await setup();
    const looking = look();
    await reply(1);
    await looking;
    await change();
    const waiting = look();
    while ((await change()).asked < 2);
    await reply(2);
    expect<unknown>(await waiting).toStrictEqual({ projectId: "proj-1", source: "tracker", asking: true });
  },
  limit,
);

// Why: the gateway opens quota storage even when the API serves items without the tool server.
test("a missing instance stops the ticket source before its first question", () => {
  const code = `
    import assert from "node:assert/strict";
    import { projectSource } from "./src/bindings/project-source.ts";
    await assert.rejects(projectSource([], {}, {}), /FACTORY_INSTANCE_ID/);
  `;
  execFileSync(process.execPath, ["--input-type=module", "--eval", code], { cwd: new URL("../", import.meta.url) });
});
