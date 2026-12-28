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

const fixture = (path: string) =>
  JSON.parse(readFileSync(new URL(`../../../packages/contracts/fixtures/valid/${path}.json`, import.meta.url), "utf8"))
    .value;

/** A row of work for each `[key, itemId, status]`, the newest start first. */
function workPage(rows: readonly (readonly [string, string, string])[]) {
  const [row] = fixture("work/WorkList/two-items").items;
  const items = rows.map(([key, itemId, status]) => ({
    ticket: { ...row.ticket, key, title: `Title of ${key}` },
    startedAt: row.startedAt,
    status: {
      projectId: "proj-1",
      itemId,
      status,
      revision: "1",
      tasks: { variant: "unknown" },
      openSteers: { variant: "unknown" },
      spend: { variant: "unknown" },
    },
    reason: { projectId: "proj-1", itemId },
    progress: { projectId: "proj-1", itemId, pullRequest: { variant: "none" } },
  }));
  return { projectId: "proj-1", items };
}

const ticket = (key: string, ready = true) => ({
  key,
  title: `Title of ${key}`,
  url: `https://tracker.example/${key}`,
  state: "unstarted",
  priority: "high",
  createdAt: "2026-01-02T03:04:05.000Z",
  ready,
  dependsOn: ready ? [] : [{ key: "EX-9", state: "open" }],
});

// EX-1 failed, EX-2 was cancelled, EX-3 was never started and EX-4 is open again. EX-5 waits and was delivered.
const TICKETS = [ticket("EX-1"), ticket("EX-2"), ticket("EX-3"), ticket("EX-4"), ticket("EX-5", false)];
const WORK = workPage([
  ["EX-4", "item-5", "running"],
  ["EX-1", "item-4", "failed"],
  ["EX-2", "item-3", "cancelled"],
  ["EX-4", "item-2", "failed"],
  ["EX-5", "item-1", "closed"],
]);

/** The real command against a service whose list of work answers or fails. */
async function queueAt(t: TestContext, work: "answers" | "fails" = "answers") {
  const limits: (string | null)[] = [];
  const server = createServer((request, response) => {
    const { pathname, searchParams } = new URL(request.url ?? "", "http://localhost");
    const send = (body: unknown, status = 200) =>
      response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (pathname === "/versions") return send(VERSIONS);
    if (pathname === "/v1/capabilities")
      return send({ versions: VERSIONS, authorizedChoices: ["proj-1"], operations: [] });
    if (pathname === `${PROJECT}/capabilities`) {
      const operations = ["GetTicketQueue", "ListWork"];
      return send({ versions: VERSIONS, projectId: "proj-1", name: "one", operations, channels: [] });
    }
    if (pathname === `${PROJECT}/tickets`) {
      const list = { tickets: TICKETS, complete: true, backlog: { count: 0, complete: true } };
      const answer = { at: new Date().toISOString(), list };
      return send({ projectId: "proj-1", source: "tracker", asking: false, answer });
    }
    if (pathname === `${PROJECT}/work`) {
      limits.push(searchParams.get("limit"));
      return work === "answers" ? send(WORK) : send({}, 500);
    }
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
    limits,
    run: (...args: string[]) =>
      new Promise<{ status: number | string | null; stdout: string; stderr: string }>((resolve) => {
        execFile(process.execPath, [MAIN, "queue", ...args], { env, timeout: 10_000 }, (error, stdout, stderr) =>
          resolve({ status: error ? (error.code ?? null) : 0, stdout, stderr }),
        );
      }),
  };
}

const line = (ended: string, itemId: string, named = "") =>
  `    An earlier try ended: ${ended}. It isn't started by itself again. See why with: node apps/cli/src/main.ts ${named}status ${itemId}`;

/** The lines of each ticket that follow its priority, by its key. */
function afterPriority(text: string) {
  const lines = text.split("\n");
  return Object.fromEntries(
    lines.flatMap((one, index) => {
      const key = /^ {2}(EX-\d+):/.exec(one)?.[1];
      return key ? [[key, lines[index + 2]?.startsWith("    An earlier") ? lines[index + 2] : undefined]] : [];
    }),
  );
}

// Why: such a ticket is never started by itself again, so without the line it stays ready for ever and nothing says why.
test("queue says which tickets had a try that ended", async (t) => {
  const { run, limits } = await queueAt(t);
  const { status, stdout, stderr } = await run();
  assert.equal(status, 0, stderr);
  assert.deepEqual(afterPriority(stdout), {
    "EX-1": line("Failed", "item-4"),
    "EX-2": line("Cancelled", "item-3"),
    "EX-3": undefined,
    "EX-4": undefined,
    "EX-5": line("Delivered", "item-1"),
  });
  assert.deepEqual(limits, ["100"]);
  assert.deepEqual(JSON.parse((await run("--json")).stdout).lastTries, [
    { key: "EX-1", itemId: "item-4", ended: "Failed" },
    { key: "EX-2", itemId: "item-3", ended: "Cancelled" },
    { key: "EX-5", itemId: "item-1", ended: "Delivered" },
  ]);
});

test("the command for an earlier try names the project the caller named", async (t) => {
  const { run } = await queueAt(t);
  const { stdout } = await run("--project", "proj-1");
  assert.equal(afterPriority(stdout)["EX-1"], line("Failed", "item-4", "--project proj-1 "));
});

// Why: the lines are an addition. A list of work that can't be read must not take the queue away or claim there are none.
test("queue is shown without these lines when the work can't be read", async (t) => {
  const { run } = await queueAt(t, "fails");
  const { status, stdout, stderr } = await run();
  assert.equal(status, 0, stderr);
  assert.match(stdout, /\nReady: 4\n/);
  assert.doesNotMatch(stdout, /earlier try/);
  const json = await run("--json");
  assert.equal(json.status, 0, json.stderr);
  assert.equal("lastTries" in JSON.parse(json.stdout), false);
});
