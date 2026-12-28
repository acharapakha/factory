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
const OPERATIONS = ["ListWork", "GetWriterConversation", "GetInbox", "ListHumanSteps"];

const fixture = (path: string) =>
  JSON.parse(readFileSync(new URL(`../../../packages/contracts/fixtures/valid/${path}.json`, import.meta.url), "utf8"))
    .value;

interface Row {
  readonly itemId: string;
  readonly status: string;
  readonly waitsFor?: { readonly kind: string; readonly reason?: string };
  readonly asks?: boolean;
}

const PAUSED: Row = { itemId: "item-1", status: "paused" };

function workPage(rows: readonly Row[]) {
  const [row] = fixture("work/WorkList/two-items").items;
  const items = rows.map(({ itemId, status, waitsFor }) => ({
    ticket: { ...row.ticket, key: itemId.replace("item", "EX") },
    startedAt: row.startedAt,
    status: { ...row.status, itemId, status },
    reason: { projectId: "proj-1", itemId },
    progress: { projectId: "proj-1", itemId, pullRequest: { variant: "none" }, ...(waitsFor && { waitsFor }) },
  }));
  return { projectId: "proj-1", items };
}

function conversation(itemId: string, asks: boolean) {
  const question = {
    variant: "question",
    id: "question-1",
    sequence: 1,
    runId: "run-1",
    text: "Old or new?",
    options: ["Old", "New"],
    revision: "1",
    openedAt: "2026-01-02T03:04:05.000Z",
    waitUntil: "2026-01-02T04:04:05.000Z",
    state: "open",
  };
  const empty = fixture("human-desk/WriterConversation/empty");
  return { ...empty, itemId, runId: "run-1", entries: asks ? [question] : [] };
}

async function factory(t: TestContext, rows: readonly Row[], operations: readonly string[] = OPERATIONS) {
  let workReads = 0;
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url ?? "", "http://localhost");
    const send = (body: unknown) =>
      response
        .writeHead(200, { "content-type": "application/json", "cache-control": "no-store" })
        .end(JSON.stringify(body));
    if (pathname === "/versions") return send(VERSIONS);
    if (pathname === "/v1/capabilities")
      return send({ versions: VERSIONS, authorizedChoices: ["proj-1"], operations: [] });
    if (pathname === `${PROJECT}/capabilities`)
      return send({ versions: VERSIONS, projectId: "proj-1", name: "one", operations, channels: [] });
    if (pathname === `${PROJECT}/work`) {
      workReads++;
      return send(workPage(rows));
    }
    const asked = rows.find(({ itemId }) => pathname === `${PROJECT}/work/${itemId}/talk/thread`);
    if (asked) return send(conversation(asked.itemId, asked.asks === true));
    if (pathname === `${PROJECT}/human-steps`) return send({ projectId: "proj-1", items: [] });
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
        execFile(process.execPath, [MAIN, ...args], { env, timeout: 40_000 }, (error, stdout, stderr) =>
          resolve({ status: error ? (error.code ?? null) : 0, stdout, stderr }),
        );
      }),
    workReads: () => workReads,
  };
}

const entry = (next: string, now: string, command = "node apps/cli/src/main.ts status item-1") =>
  `Stopped EX-1 (item-1): ${now}\n  Next: ${next}\n  See what to do: ${command}\n`;
const PAUSED_ENTRY = entry("somebody has to let it go on.", "The work is paused.");

test("a paused item is shown with what has to happen", async (t) => {
  const { run, workReads } = await factory(t, [PAUSED]);
  assert.deepEqual(await run("waiting"), { status: 0, stdout: PAUSED_ENTRY, stderr: "" });
  assert.equal(workReads(), 1);
  const { stopped } = JSON.parse((await run("waiting", "--json")).stdout);
  assert.deepEqual(stopped, [
    { itemId: "item-1", ticket: "EX-1", now: "The work is paused.", next: "somebody has to let it go on." },
  ]);
});

test("a running item with a failed check is shown", async (t) => {
  const waitsFor = { kind: "checks", reason: "ci_failed:test" };
  const { run } = await factory(t, [{ itemId: "item-1", status: "running", waitsFor }]);
  const { stdout, stderr } = await run("waiting");
  assert.match(stdout, /^Stopped EX-1 \(item-1\): A check on the pull request failed: test\.\n {2}Next: /, stderr);
});

test("items that need nobody or are over are not shown", async (t) => {
  const statuses = ["running", "delivered", "failed", "cancelled"];
  const { run } = await factory(
    t,
    statuses.map((status, index) => ({ itemId: `item-${index}`, status })),
  );
  assert.deepEqual(await run("waiting"), { status: 0, stdout: "Nothing waits for the owner.\n", stderr: "" });
});

test("a paused item with an open question is shown once, under the questions", async (t) => {
  const { run } = await factory(t, [{ ...PAUSED, asks: true }]);
  const { stdout, stderr } = await run("waiting");
  assert.match(stdout, /^Question of the agent on item-1, [^\n]*\n {2}1 {2}"Old"\n {2}2 {2}"New"\n$/, stderr);
});

// Only logins that can answer should be pointed at the command for this particular question.
test("waiting gives the owner the question ID and the answer command", async (t) => {
  const { run } = await factory(t, [{ ...PAUSED, asks: true }], [...OPERATIONS, "AnswerAsk"]);
  assert.match((await run("waiting")).stdout, / answer item-1 question-1\n$/);
});

test("the wait ends at the first look that finds a paused item", async (t) => {
  const { run, workReads } = await factory(t, [PAUSED]);
  assert.deepEqual(await run("waiting", "--wait", "60"), { status: 0, stdout: PAUSED_ENTRY, stderr: "" });
  assert.equal(workReads(), 1);
});

test("without ListWork the questions and the stopped work are unknown", async (t) => {
  const operations = OPERATIONS.filter((operation) => operation !== "ListWork");
  const { run, workReads } = await factory(t, [PAUSED], operations);
  const stdout = "Unknown, because it can't be read: questions, stopped.\n";
  assert.deepEqual(await run("waiting"), { status: 0, stdout, stderr: "" });
  assert.equal(workReads(), 0);
});

// Why: a question that nobody could look for must not be taken for none.
test("without the conversations the stopped work is shown and says that questions were not checked", async (t) => {
  const operations = OPERATIONS.filter((operation) => operation !== "GetWriterConversation");
  const { run } = await factory(t, [PAUSED], operations);
  const next = "somebody has to let it go on. Writer questions were not checked.";
  const stdout = `${entry(next, "The work is paused.")}Unknown, because it can't be read: questions.\n`;
  assert.deepEqual(await run("waiting"), { status: 0, stdout, stderr: "" });
});

test("the command names the project that was named", async (t) => {
  const { run } = await factory(t, [PAUSED]);
  const command = "node apps/cli/src/main.ts --project proj-1 status item-1";
  const stdout = entry("somebody has to let it go on.", "The work is paused.", command);
  assert.deepEqual(await run("--project", "proj-1", "waiting"), { status: 0, stdout, stderr: "" });
});
