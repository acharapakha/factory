import { expect, onTestFinished, test } from "bun:test";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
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

async function factory(looks: readonly Look[], operations: readonly string[] = OPERATIONS) {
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
  onTestFinished(() => {
    server.closeAllConnections();
    server.close();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const env = await factoryEnvironment(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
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

test("the wait ends at the look that finds something, with the answer of waiting", async () => {
  const { run, inboxReads } = await factory(["empty", "approval"]);
  const waited = await run("--wait", "60");
  expect(waited.status, waited.stderr).toBe(0);
  expect(inboxReads()).toBe(2);
  expect(waited.stdout).toMatch(/^Approval /);
  expect(waited).toStrictEqual(await run());
});

test("something that waits already ends the wait at the first look", async () => {
  const { run, inboxReads } = await factory(["approval"]);
  const { status, stdout, stderr } = await run("--wait", "60", "--json");
  expect(status, stderr).toBe(0);
  expect(inboxReads()).toBe(1);
  expect(Object.keys(JSON.parse(stdout))).toStrictEqual([
    "approvals",
    "questions",
    "steps",
    "stopped",
    "unknown",
    "more",
  ]);
});

test("a wait ends when its time is over", async () => {
  const { run } = await factory(["empty"]);
  const started = performance.now();
  expect(await run("--wait", "1")).toStrictEqual({ status: 0, stdout: "Nothing waits for the owner.\n", stderr: "" });
  const took = performance.now() - started;
  expect(took >= 1000 && took < 8000, `took ${took} ms`).toBeTruthy();
});

// Why: the factory is restarted for an update while somebody waits for it.
test("a connection lost after an answer doesn't end the wait", async () => {
  const { run, inboxReads } = await factory(["empty", "lost", "approval"]);
  const { status, stdout, stderr } = await run("--wait", "60");
  expect(status, stderr).toBe(0);
  expect(stdout).toMatch(/^Approval /);
  expect(inboxReads()).toBe(3);
});

test("a connection lost at the first look ends the wait", async () => {
  const { run, inboxReads } = await factory(["lost"]);
  const { status, stdout, stderr } = await run("--wait", "60", "--json");
  expect({ status, stdout }).toStrictEqual({ status: 1, stdout: "" });
  expect(JSON.parse(stderr).code).toBe("request_failed");
  expect(inboxReads()).toBe(1);
});

// Why: silence must never look like "nothing waits".
test("a part that can't be read ends the wait at the first look", async () => {
  const operations = OPERATIONS.filter((operation) => operation !== "ListHumanSteps");
  const { run, inboxReads } = await factory(["empty"], operations);
  const answer = { status: 0, stdout: "Unknown, because it can't be read: steps.\n", stderr: "" };
  expect(await run("--wait", "60")).toStrictEqual(answer);
  expect(inboxReads()).toBe(1);
});

test("a wait that is no whole number from 1 to 86400 is wrong usage and asks nothing", async () => {
  const { run, requests } = await factory(["empty"]);
  for (const value of ["0", "-1", "1.5", "soon", "86401"]) {
    const { status, stdout } = await run("--wait", value);
    expect({ value, status, stdout }).toStrictEqual({ value, status: 2, stdout: "" });
  }
  expect(requests()).toBe(0);
});
