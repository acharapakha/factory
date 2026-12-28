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
const OPERATIONS = ["GetTicket", "SubmitIntake", "GetCommand", "ListWork"];
const PULL_REQUEST = "https://github.com/acme/docs/pull/12";

const fixture = (path: string) =>
  JSON.parse(readFileSync(new URL(`../../../packages/contracts/fixtures/valid/${path}.json`, import.meta.url), "utf8"))
    .value;
const TICKET = fixture("intake/TicketText/ticket");
const DIGEST = `Digest: ${TICKET.answer.revision}`;
const known = { variant: "known", repository: "acme/docs", number: 12, url: PULL_REQUEST };

/** A row of the example page for EX-1: its failed one, or its running one under the same key. */
function row(status: "failed" | "running", pullRequest: object = { variant: "none" }) {
  const [running, failed] = fixture("work/WorkList/two-items").items;
  const base = status === "failed" ? failed : running;
  const { itemId } = base.status;
  return {
    ...base,
    ticket: { ...base.ticket, key: "EX-1" },
    status: {
      ...base.status,
      projectId: "proj-1",
      // 2 h 5 min and some seconds, so that the minute doesn't turn while the test runs.
      lastTransitionAt: new Date(Date.now() - (125 * 60 + 5) * 1000).toISOString(),
    },
    reason: { ...base.reason, projectId: "proj-1", itemId },
    progress: { projectId: "proj-1", itemId, pullRequest },
  };
}

/** The real command against a server with one ticket and these rows of work, or an error for them. */
async function factory(t: TestContext, work: object[] | "error") {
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
      return send({ versions: VERSIONS, projectId: "proj-1", name: "one", operations: OPERATIONS, channels: [] });
    if (pathname === `${PROJECT}/tickets/EX-1`) return send(TICKET);
    if (pathname === `${PROJECT}/work`) {
      workReads++;
      return work === "error" ? response.writeHead(500).end() : send({ projectId: "proj-1", items: work });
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
  const run = (args: string[], answer?: string) =>
    new Promise<{ status: number | string | null; stdout: string; stderr: string }>((resolve) => {
      const tty = answer ? ["--import", "data:text/javascript,process.stdin.isTTY=true"] : [];
      const child = execFile(
        process.execPath,
        [...tty, MAIN, ...args],
        { env, timeout: 40_000 },
        (error, stdout, stderr) => resolve({ status: error ? (error.code ?? null) : 0, stdout, stderr }),
      );
      if (answer)
        child.stderr?.on("data", (chunk: string) => {
          if (chunk.includes("Type yes to start this ticket:")) child.stdin?.write(`${answer}\n`);
        });
    });
  return {
    workReads: () => workReads,
    async ticket() {
      const { status, stdout, stderr } = await run(["ticket", "EX-1"]);
      assert.equal(status, 0, stderr);
      return stdout.trimEnd().split("\n");
    },
    async json() {
      const { status, stdout, stderr } = await run(["ticket", "EX-1", "--json"]);
      assert.equal(status, 0, stderr);
      return JSON.parse(stdout);
    },
    start: () => run(["start", "EX-1"], "no"),
  };
}

const first = "The last try of this ticket ended 2 h 5 min ago: Failed. CI failed. Nothing was merged. (ci_failed)";
const more = "  See more with: node apps/cli/src/main.ts status item-1";
const advice = "If the ticket should be done differently now, change its text before you start it again.";

test("ticket and start name how the last try ended, above the lines about the commands", async (t) => {
  const { ticket, json, start } = await factory(t, [row("failed", known)]);
  const block = [first, `  Its pull request: ${PULL_REQUEST}`, more, advice];
  const lines = await ticket();
  assert.deepEqual(lines.slice(-6, -2), block);
  assert.equal(lines.at(-1), DIGEST);
  assert.deepEqual((await json()).lastTry, {
    itemId: "item-1",
    now: "Failed. CI failed. Nothing was merged. (ci_failed)",
    pullRequest: PULL_REQUEST,
  });
  const started = await start();
  const { stderr } = started;
  assert.ok(stderr.includes(block.join("\n")), stderr);
  assert.ok(stderr.indexOf(advice) < stderr.indexOf("Type yes to start this ticket:"), stderr);
});

test("without a pull request its line is missing", async (t) => {
  const { ticket, json } = await factory(t, [row("failed")]);
  assert.deepEqual((await ticket()).slice(-5, -2), [first, more, advice]);
  assert.equal("pullRequest" in (await json()).lastTry, false);
});

for (const [name, work] of [
  ["a ticket without a try", []],
  ["a newest try that is running", [row("running"), row("failed", known)]],
  ["a failed read of the work", "error"],
] as const) {
  test(`${name} gives no lines`, async (t) => {
    const { ticket, json, workReads } = await factory(t, work === "error" ? work : [...work]);
    const lines = await ticket();
    assert.doesNotMatch(lines.join("\n"), /last try|See more with|Its pull request|done differently/);
    assert.equal(lines.at(-1), DIGEST);
    assert.equal("lastTry" in (await json()), false);
    assert.ok(workReads() > 0);
  });
}
