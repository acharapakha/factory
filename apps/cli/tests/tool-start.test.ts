import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { factoryEnvironment } from "./terminal-fixture.ts";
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
async function chat(
  t: TestContext,
  { work = "answers", padding = "" }: { work?: "answers" | "fails" | "reviewing"; padding?: string } = {},
) {
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url ?? "", "http://localhost");
    const send = (body: unknown, status = 200) =>
      response
        .writeHead(status, { "content-type": "application/json", "cache-control": "no-store" })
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
      const row = page.items[0] ?? assert.fail();
      const items = ["first", "second"].map((runId) => ({
        assignmentId: runId,
        state: "running",
        run: { runId, phase: "in_turn" },
      }));
      row.status.stage = { stageId: "review", traversalSeq: 1, state: "running" };
      row.status.tasks = { variant: "known", items, omitted: 0 };
      const at = new Date(Date.now() - 125_000).toISOString();
      response.setHeader(
        "Factory-Agent-Reports",
        JSON.stringify([
          { runId: "first", at, line: "Progress: checking tests | 60% | 15 min" },
          { runId: "second", at, line: "Progress: reading code | 30% | 8 min" },
        ]),
      );
      return send(pathname === `${PROJECT}/work` ? page : row.status);
    }
    if (pathname === `${PROJECT}/work`) return work === "answers" ? send(WORK) : send({}, 500);
    const itemId = /^\/v1\/projects\/proj-1\/work\/([^/]+)$/.exec(pathname)?.[1];
    if (itemId) return send({ ...fixture("work/WorkStatus/waiting"), itemId, status: "failed" });
    return response.writeHead(404).end();
  });
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const env = await factoryEnvironment(t, `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  const file = join(env.FACTORY_STATE_DIR, "login");
  await writeFile(file, "synthetic-chat\n", { mode: 0o600 });
  const client = await toolClient({ ...env, FACTORY_TOKEN_FILE: file });
  t.after(() => client.close());
  return client;
}

// Why: without them a chat starts a ticket again without knowing that it failed, or that nothing of it is run.
test("the first page of a ticket gives its commands and how the last try ended", async (t) => {
  const { call } = await chat(t);
  const { isError, json } = await call("ticket", { ticket: "EX-1" });
  assert.equal(isError, false, JSON.stringify(json));
  assert.deepEqual(json.commands, [COMMAND]);
  assert.equal(json.lastTry.itemId, "item-3");
  assert.match(json.lastTry.now, /^Failed/);
});

test("a later page of a long ticket has neither commands nor the last try", async (t) => {
  const { call } = await chat(t, { padding: "x".repeat(18_000) });
  const { json: first } = await call("ticket", { ticket: "EX-1" });
  assert.deepEqual([first.commands, first.lastTry.itemId], [[COMMAND], "item-3"]);
  const { isError, json } = await call("ticket", { ticket: "EX-1", from: first.next, revision: first.revision });
  assert.equal(isError, false, JSON.stringify(json));
  assert.equal(json.digest, REVISION);
  assert.deepEqual(["commands" in json, "lastTry" in json], [false, false]);
});

test("the queue gives each ticket the last try that has ended", async (t) => {
  const { call } = await chat(t);
  const { json } = await call("queue");
  const tries = [...json.ready, ...json.waiting].map(({ key, lastTry }) => [key, lastTry]);
  assert.deepEqual(tries, [
    ["EX-1", { itemId: "item-3", ended: "Failed" }],
    ["EX-2", undefined],
    ["EX-3", { itemId: "item-2", ended: "Cancelled" }],
  ]);
  assert.equal("lastTries" in json, false);
});

// Why: silence must not be taken for "never tried".
test("the queue says that the past tries are unknown when the work can't be read", async (t) => {
  const { call } = await chat(t, { work: "fails" });
  const { isError, json } = await call("queue");
  assert.equal(isError, false, JSON.stringify(json));
  assert.deepEqual([json.ready.length, json.waiting.length, json.lastTries], [2, 1, "unknown"]);
  assert.equal(
    [...json.ready, ...json.waiting].some((ticket) => "lastTry" in ticket),
    false,
  );
});

test("status takes a ticket's key and gives the state of its newest item", async (t) => {
  const { call } = await chat(t);
  const { isError, json } = await call("status", { item: "EX-1" });
  assert.equal(isError, false, JSON.stringify(json));
  assert.deepEqual([json.itemId, json.status], ["item-3", "failed"]);
});

test("the list and a single status show both reviewers in now", async (t) => {
  const { call } = await chat(t, { work: "reviewing" });
  const list = await call("status");
  const one = await call("status", { item: "item-1" });
  assert.equal(list.isError, false, JSON.stringify(list));
  assert.equal(one.isError, false, JSON.stringify(one));
  assert.equal(list.json.items[0].now, one.json.now);
  assert.match(one.json.now, /checking tests, 60 % done.*said 2 min ago.*reading code, 30 % done.*said 2 min ago/);
});
