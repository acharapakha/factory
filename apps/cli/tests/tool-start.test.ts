import { afterEach, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { closeCliFixtures, factoryEnvironment, api as fakeApi, registerCliCleanup } from "./cli-fixture.ts";
import { toolClient } from "./tool-client.ts";

const VERSIONS = { bootstrap: 1, families: [{ family: "public", majors: [1], current: 1, deprecated: [] }] };
const PROJECT = "/v1/projects/proj-1";
const OPERATIONS = ["GetTicket", "GetTicketQueue", "ListWork", "GetWorkStatus"];
const COMMAND = "pnpm run lint";
const REVISION = `sha256:${"b".repeat(64)}`;

const fixture = (path: string) =>
  JSON.parse(readFileSync(new URL(`../../../packages/contracts/fixtures/valid/${path}.json`, import.meta.url), "utf8"))
    .value;

/** A row of work for each `[key, itemId, status]`, the newest start first. */
function workPage(rows: readonly (readonly [string, string, string])[]) {
  const [row] = fixture("work/WorkList/two-items").items;
  const items = rows.map(([key, itemId, status]) => ({
    ticket: { ...row.ticket, key },
    startedAt: row.startedAt,
    status: { ...row.status, itemId, status },
    reason: { projectId: "proj-1", itemId },
    progress: { projectId: "proj-1", itemId, pullRequest: { variant: "none" } },
  }));
  return { projectId: "proj-1", items };
}

const queued = (key: string, ready = true) => ({
  key,
  title: `Title of ${key}`,
  url: `https://tracker.example/${key}`,
  state: "unstarted",
  priority: "high",
  createdAt: "2026-01-02T03:04:05.000Z",
  ready,
  dependsOn: ready ? [] : [{ key: "EX-9", state: "open" }],
});

// EX-1 failed twice and waits for nothing, EX-2 was never started and EX-3 waits and was cancelled.
const TICKETS = [queued("EX-1"), queued("EX-2"), queued("EX-3", false)];
const WORK = workPage([
  ["EX-1", "item-3", "failed"],
  ["EX-3", "item-2", "cancelled"],
  ["EX-1", "item-1", "cancelled"],
]);

/** The tools of a chat against a service whose list of work answers or fails. */
async function chat({
  work = "answers",
  padding = "",
  recovery = false,
}: {
  work?: "answers" | "fails" | "reviewing";
  padding?: string;
  recovery?: boolean;
} = {}) {
  const baseUrl = fakeApi((request, response) => {
    const { pathname } = new URL(request.url ?? "", "http://localhost");
    const send = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
      response
        .writeHead(status, { "content-type": "application/json", "cache-control": "no-store", ...headers })
        .end(JSON.stringify(body));
    if (pathname === "/versions") return send(VERSIONS);
    if (pathname === "/v1/capabilities")
      return send({ versions: VERSIONS, authorizedChoices: ["proj-1"], operations: [] });
    if (pathname === `${PROJECT}/capabilities`)
      return send({ versions: VERSIONS, projectId: "proj-1", name: "one", operations: OPERATIONS, channels: [] });
    if (pathname === `${PROJECT}/tickets`) {
      const list = { tickets: TICKETS, complete: true, backlog: { count: 0, complete: true } };
      const answer = { at: new Date().toISOString(), list };
      return send({ projectId: "proj-1", source: "tracker", asking: false, answer });
    }
    if (pathname === `${PROJECT}/tickets/EX-1`) {
      const answer = {
        variant: "ticket",
        title: "A title",
        description: `- [ ] \`${COMMAND}\` passes.\n${padding}`,
        comments: [],
        labels: { untrusted: true, sensitive: false, uSources: ["issue"], sSources: [] },
        revision: REVISION,
      };
      return send({ projectId: "proj-1", key: "EX-1", answer });
    }
    if (pathname.startsWith(`${PROJECT}/work`) && work === "reviewing") {
      const page = workPage([["EX-1", "item-1", "running"]]);
      const row = page.items[0] ?? expect.unreachable();
      const items = ["first", "second"].map((runId) => ({
        assignmentId: runId,
        state: "running",
        run: { runId, phase: "in_turn" },
      }));
      row.status.stage = { stageId: "review", traversalSeq: 1, state: "running" };
      row.status.tasks = { variant: "known", items, omitted: 0 };
      const at = new Date(Date.now() - 125_000).toISOString();
      return send(pathname === `${PROJECT}/work` ? page : row.status, 200, {
        "Factory-Agent-Reports": JSON.stringify([
          { runId: "first", at, line: "Progress: checking tests | 60% | 15 min" },
          {
            runId: "second",
            at,
            line: recovery
              ? "A new agent took over because the program refused the previous conversation"
              : "Progress: reading code | 30% | 8 min",
          },
        ]),
      });
    }
    if (pathname === `${PROJECT}/work`) return work === "answers" ? send(WORK) : send({}, 500);
    const itemId = /^\/v1\/projects\/proj-1\/work\/([^/]+)$/.exec(pathname)?.[1];
    if (itemId) return send({ ...fixture("work/WorkStatus/waiting"), itemId, status: "failed" });
    return response.writeHead(404).end();
  });

  const env = await factoryEnvironment(baseUrl);
  const file = join(env.FACTORY_STATE_DIR, "login");
  await writeFile(file, "synthetic-chat\n", { mode: 0o600 });
  const client = await toolClient({ ...env, FACTORY_TOKEN_FILE: file });
  registerCliCleanup(() => client.close());
  return client;
}

describe("tool start", () => {
  afterEach(closeCliFixtures);

  // Why: without them a chat starts a ticket again without knowing that it failed, or that nothing of it is run.
  it("the first page of a ticket gives how the last try ended", async () => {
    const { call } = await chat();
    const { isError, json } = await call("ticket", { ticket: "EX-1" });
    expect(isError, JSON.stringify(json)).toBe(false);
    expect("commands" in json).toBe(false);
    expect(json.lastTry.itemId).toBe("item-3");
    expect(json.lastTry.now).toMatch(/^Failed/);
  });

  // Why: A partial page cannot authorize a start.
  it("a later page of a long ticket omits the last try", async () => {
    const { call } = await chat({ padding: "x".repeat(18_000) });
    const { json: first } = await call("ticket", { ticket: "EX-1" });
    expect(first.lastTry.itemId).toBe("item-3");
    const { isError, json } = await call("ticket", { ticket: "EX-1", from: first.next, revision: first.revision });
    expect(isError, JSON.stringify(json)).toBe(false);
    expect(json.digest).toBe(REVISION);
    expect(["commands" in json, "lastTry" in json]).toStrictEqual([false, false]);
  });

  // Why: A chat should see earlier failures before attempting a ticket again.
  it("the queue gives each ticket the last try that has ended", async () => {
    const { call } = await chat();
    const { json } = await call("queue");
    const tries = [...json.ready, ...json.waiting].map(({ key, lastTry }) => [key, lastTry]);
    expect(tries).toStrictEqual([
      ["EX-1", { itemId: "item-3", ended: "Failed" }],
      ["EX-2", undefined],
      ["EX-3", { itemId: "item-2", ended: "Cancelled" }],
    ]);
    expect("lastTries" in json).toBe(false);
  });

  // Why: silence must not be taken for "never tried".
  it("the queue says that the past tries are unknown when the work can't be read", async () => {
    const { call } = await chat({ work: "fails" });
    const { isError, json } = await call("queue");
    expect(isError, JSON.stringify(json)).toBe(false);
    expect([json.ready.length, json.waiting.length, json.lastTries]).toStrictEqual([2, 1, "unknown"]);
    expect([...json.ready, ...json.waiting].some((ticket) => "lastTry" in ticket)).toBe(false);
  });

  // Why: Agents often know only the tracker key.
  it("status takes a ticket's key and gives the state of its newest item", async () => {
    const { call } = await chat();
    const { isError, json } = await call("status", { item: "EX-1" });
    expect(isError, JSON.stringify(json)).toBe(false);
    expect([json.itemId, json.status]).toStrictEqual(["item-3", "failed"]);
  });

  it("the list and a single status show both reviewers in now", async () => {
    const { call } = await chat({ work: "reviewing" });
    const list = await call("status");
    const one = await call("status", { item: "item-1" });
    expect(list.isError, JSON.stringify(list)).toBe(false);
    expect(one.isError, JSON.stringify(one)).toBe(false);
    expect(list.json.items[0].now).toBe(one.json.now);
    expect(one.json.now).toMatch(
      /checking tests, 60 % of this turn done.*said 2 min ago.*reading code, 30 % of this turn done.*said 2 min ago/,
    );
  });

  it("shows why an agent was replaced in status", async () => {
    const { call } = await chat({ work: "reviewing", recovery: true });
    const { isError, json } = await call("status", { item: "item-1" });
    expect(isError, JSON.stringify(json)).toBe(false);
    expect(json.now).toContain("A new agent took over because the program refused the previous conversation");
  });
});
