import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { type TestContext, test } from "node:test";
import { fileURLToPath } from "node:url";
import { factoryEnvironment } from "./terminal-fixture.ts";

const MAIN = fileURLToPath(new URL("../src/main.ts", import.meta.url));
const VERSIONS = { bootstrap: 1, families: [{ family: "public", majors: [1], current: 1, deprecated: [] }] };
const PROJECT = "/v1/projects/proj-1";
const OPERATIONS = ["GetWorkStatus", "GetWriterConversation", "GetInbox", "ListWork"];

const fixture = (path: string) =>
  JSON.parse(readFileSync(new URL(`../../../packages/contracts/fixtures/valid/${path}.json`, import.meta.url), "utf8"))
    .value;

/** A row of the list of work: the ticket's key and the item started for it. */
type Row = readonly [key: string, itemId: string];

function workPage(rows: readonly Row[], next: string | undefined) {
  const { projectId, items } = fixture("work/WorkList/two-items");
  const [row] = items;
  return {
    projectId,
    items: rows.map(([key, itemId]) => ({
      ticket: { ...row.ticket, key },
      startedAt: row.startedAt,
      status: { ...row.status, itemId },
      reason: { ...row.reason, itemId },
      progress: { ...row.progress, itemId },
    })),
    ...(next && { next }),
  };
}

/** The server holds the pages of the list of work, newest start first. Each item is delivered but item-1. */
async function factory(t: TestContext, pages: readonly (readonly Row[])[], withRuns = false) {
  const requests: string[] = [];
  const server = createServer((request, response) => {
    const { pathname, searchParams } = new URL(request.url ?? "", "http://localhost");
    requests.push(pathname);
    const send = (body: unknown) =>
      response
        .writeHead(200, { "content-type": "application/json", "cache-control": "no-store" })
        .end(JSON.stringify(body));
    if (pathname === "/versions") return send(VERSIONS);
    if (pathname === "/v1/capabilities")
      return send({ versions: VERSIONS, authorizedChoices: ["proj-1"], operations: [] });
    if (pathname === `${PROJECT}/capabilities`)
      return send({
        versions: VERSIONS,
        projectId: "proj-1",
        name: "one",
        operations: withRuns ? [...OPERATIONS, "GetWorkRuns"] : OPERATIONS,
        channels: [],
      });
    if (pathname === `${PROJECT}/work`) {
      const at = Number(searchParams.get("cursor") ?? 0);
      return send(workPage(pages[at] ?? [], at + 1 < pages.length ? String(at + 1) : undefined));
    }
    if (withRuns && pathname === `${PROJECT}/work/item-2/runs`) return send(fixture("work/WorkRuns/finished"));
    const [, itemId, talk] = /^\/v1\/projects\/proj-1\/work\/([^/]+)(\/talk\/thread)?$/.exec(pathname) ?? [];
    if (itemId && talk) return send({ ...fixture("human-desk/WriterConversation/empty"), itemId });
    if (itemId) {
      const status = itemId === "item-1" ? "failed" : "delivered";
      return send({ ...fixture("work/WorkStatus/waiting"), itemId, status });
    }
    if (pathname === `${PROJECT}/inbox`) return send({ ...fixture("human-desk/DeskPage/basic"), entries: [] });
    return response.writeHead(404).end();
  });
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const env = await factoryEnvironment(t, `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  return {
    run: (...args: string[]) =>
      new Promise<{ status: number | string | null; stdout: string; stderr: string }>((resolve) => {
        execFile(process.execPath, [MAIN, "status", ...args], { env, timeout: 40_000 }, (error, stdout, stderr) =>
          resolve({ status: error ? (error.code ?? null) : 0, stdout, stderr }),
        );
      }),
    lists: () => requests.filter((path) => path === `${PROJECT}/work`).length,
    statuses: () => requests.filter((path) => path.startsWith(`${PROJECT}/work/`)).length,
  };
}

test("status of a ticket's key is the status of its item", async (t) => {
  const { run } = await factory(t, [
    [
      ["EX-2", "item-2"],
      ["EX-1", "item-1"],
    ],
  ]);
  for (const format of [[], ["--json"]]) {
    const byKey = await run("EX-1", ...format);
    assert.equal(byKey.status, 0, byKey.stderr);
    assert.equal(byKey.stdout, (await run("item-1", ...format)).stdout);
  }
});

test("a ticket with two items gives the newer one", async (t) => {
  const { run } = await factory(t, [
    [
      ["EX-1", "item-2"],
      ["EX-1", "item-1"],
    ],
  ]);
  const { status, stdout, stderr } = await run("EX-1", "--json");
  assert.equal(status, 0, stderr);
  assert.equal(JSON.parse(stdout).itemId, "item-2");
});

test("status shows the program, model and part of each run", async (t) => {
  const { run } = await factory(t, [[["EX-2", "item-2"]]], true);
  const output = await run("EX-2");
  assert.equal(output.status, 0, output.stderr);
  assert.match(output.stdout, /^Worked: Starling, starling-v2 \(run-worker\)$/m);
  assert.match(output.stdout, /^Reviewed: Heron, unknown \(run-reviewer\)$/m);
  const json = await run("EX-2", "--json");
  assert.equal(json.status, 0, json.stderr);
  assert.deepEqual(JSON.parse(json.stdout).runs, fixture("work/WorkRuns/finished").runs);
});

test("a ticket on the second page of the list is found", async (t) => {
  const { run, lists } = await factory(t, [[["EX-2", "item-2"]], [["EX-1", "item-1"]]]);
  const { status, stdout, stderr } = await run("EX-1", "--json");
  assert.equal(status, 0, stderr);
  assert.equal(JSON.parse(stdout).itemId, "item-1");
  assert.equal(lists(), 2);
});

test("a ticket without an item is refused and no status is asked for", async (t) => {
  const { run, lists, statuses } = await factory(t, [[["EX-2", "item-2"]], [["EX-3", "item-3"]]]);
  const refused = await run("EX-1", "--wait", "60");
  assert.deepEqual(refused, {
    status: 1,
    stdout: "",
    stderr:
      "factory: refused: ticket_not_started. No work on this ticket was started in this project. See the tickets with: node apps/cli/src/main.ts queue\n",
  });
  assert.equal(lists(), 2);
  assert.equal(statuses(), 0);
});

test("status of an item's ID doesn't read the list of work", async (t) => {
  const { run, lists } = await factory(t, [[["EX-1", "item-1"]]]);
  const { status, stderr } = await run("item-1");
  assert.equal(status, 0, stderr);
  assert.equal(lists(), 0);
});

test("a wait on a ticket's key asks for the list only once", async (t) => {
  const { run, lists } = await factory(t, [[["EX-1", "item-1"]]]);
  const waited = await run("EX-1", "--wait", "60");
  assert.equal(waited.status, 0, waited.stderr);
  assert.match(waited.stdout, /^Failed\./);
  assert.equal(lists(), 1);
});
