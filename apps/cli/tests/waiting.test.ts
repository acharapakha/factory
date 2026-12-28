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

/** An inbox page with one pending approval. */
function approvalPage() {
  const page = fixture("human-desk/DeskPage/basic");
  const [entry] = page.entries;
  const { voidCause: _, successorApprovalId: __, ...view } = fixture("human-desk/ApprovalView/replacement");
  const { entryId, revision, labels, provenanceRef, disclosureScopeRef } = view;
  const action = {
    operationId: "SubmitApprovalDecision",
    targetId: view.scope.approvalId,
    expectedDigest: view.scope.scopeDigest,
    stepUpRequired: true,
  };
  const data = { variant: "approval", view: { ...view, state: "pending", actions: [action] } };
  const value = { variant: "inline", data };
  const body = { ...entry.body, value, labels, provenanceRef, disclosureScopeRef };
  return { ...page, entries: [{ ...entry, entryId, revision, thread: { itemId: "item-1" }, actions: [action], body }] };
}

/** What one read of the inbox gets. The last one holds for every later read. */
type Look = "empty" | "approval" | "lost";

async function factory(t: TestContext, looks: readonly Look[], operations: readonly string[] = OPERATIONS) {
  let inboxReads = 0;
  let requests = 0;
  const server = createServer((request, response) => {
    requests++;
    const { pathname } = new URL(request.url ?? "", "http://localhost");
    const send = (body: unknown) =>
      response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (pathname === "/versions") return send(VERSIONS);
    if (pathname === "/v1/capabilities")
      return send({ versions: VERSIONS, authorizedChoices: ["proj-1"], operations: [] });
    if (pathname === `${PROJECT}/capabilities`)
      return send({ versions: VERSIONS, projectId: "proj-1", name: "one", operations, channels: [] });
    if (pathname === `${PROJECT}/work`) return send({ projectId: "proj-1", items: [] });
    if (pathname === `${PROJECT}/human-steps`) return send({ projectId: "proj-1", items: [] });
    if (pathname === `${PROJECT}/inbox`) {
      const look = looks[Math.min(inboxReads++, looks.length - 1)];
      if (look === "lost") return response.destroy();
      return send(look === "approval" ? approvalPage() : { ...approvalPage(), entries: [] });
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
    run: (...args: string[]) =>
      new Promise<{ status: number | string | null; stdout: string; stderr: string }>((resolve) => {
        execFile(process.execPath, [MAIN, "waiting", ...args], { env, timeout: 40_000 }, (error, stdout, stderr) =>
          resolve({ status: error ? (error.code ?? null) : 0, stdout, stderr }),
        );
      }),
    inboxReads: () => inboxReads,
    requests: () => requests,
  };
}

test("the wait ends at the look that finds something, with the answer of waiting", async (t) => {
  const { run, inboxReads } = await factory(t, ["empty", "approval"]);
  const waited = await run("--wait", "60");
  assert.equal(waited.status, 0, waited.stderr);
  assert.equal(inboxReads(), 2);
  assert.match(waited.stdout, /^Approval /);
  assert.deepEqual(waited, await run());
});

test("something that waits already ends the wait at the first look", async (t) => {
  const { run, inboxReads } = await factory(t, ["approval"]);
  const { status, stdout, stderr } = await run("--wait", "60", "--json");
  assert.equal(status, 0, stderr);
  assert.equal(inboxReads(), 1);
  assert.deepEqual(Object.keys(JSON.parse(stdout)), ["approvals", "questions", "steps", "stopped", "unknown", "more"]);
});

test("a wait ends when its time is over", async (t) => {
  const { run } = await factory(t, ["empty"]);
  const started = performance.now();
  assert.deepEqual(await run("--wait", "1"), { status: 0, stdout: "Nothing waits for the owner.\n", stderr: "" });
  const took = performance.now() - started;
  assert.ok(took >= 1000 && took < 8000, `took ${took} ms`);
});

// Why: the factory is restarted for an update while somebody waits for it.
test("a connection lost after an answer doesn't end the wait", async (t) => {
  const { run, inboxReads } = await factory(t, ["empty", "lost", "approval"]);
  const { status, stdout, stderr } = await run("--wait", "60");
  assert.equal(status, 0, stderr);
  assert.match(stdout, /^Approval /);
  assert.equal(inboxReads(), 3);
});

test("a connection lost at the first look ends the wait", async (t) => {
  const { run, inboxReads } = await factory(t, ["lost"]);
  const { status, stdout, stderr } = await run("--wait", "60", "--json");
  assert.deepEqual({ status, stdout }, { status: 1, stdout: "" });
  assert.equal(JSON.parse(stderr).code, "request_failed");
  assert.equal(inboxReads(), 1);
});

// Why: silence must never look like "nothing waits".
test("a part that can't be read ends the wait at the first look", async (t) => {
  const operations = OPERATIONS.filter((operation) => operation !== "ListHumanSteps");
  const { run, inboxReads } = await factory(t, ["empty"], operations);
  const answer = { status: 0, stdout: "Unknown, because it can't be read: steps.\n", stderr: "" };
  assert.deepEqual(await run("--wait", "60"), answer);
  assert.equal(inboxReads(), 1);
});

test("a wait that is no whole number from 1 to 86400 is wrong usage and asks nothing", async (t) => {
  const { run, requests } = await factory(t, ["empty"]);
  for (const value of ["0", "-1", "1.5", "soon", "86401"]) {
    const { status, stdout } = await run("--wait", value);
    assert.deepEqual({ value, status, stdout }, { value, status: 2, stdout: "" });
  }
  assert.equal(requests(), 0);
});
