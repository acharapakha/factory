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
async function factory(work: object[] | "error") {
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
  onTestFinished(() => {
    server.closeAllConnections();
    server.close();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const env = await factoryEnvironment(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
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
      expect(status, stderr).toBe(0);
      return stdout.trimEnd().split("\n");
    },
    async json() {
      const { status, stdout, stderr } = await run(["ticket", "EX-1", "--json"]);
      expect(status, stderr).toBe(0);
      return JSON.parse(stdout);
    },
    start: () => run(["start", "EX-1"], "no"),
  };
}

const first = "The last try of this ticket ended 2 h 5 min ago: Failed. CI failed. Nothing was merged. (ci_failed)";
const more = "  See more with: node apps/cli/src/main.ts status item-1";
const advice = "If the ticket should be done differently now, change its text before you start it again.";

test("ticket and start name how the last try ended, above the lines about the commands", async () => {
  const { ticket, json, start } = await factory([row("failed", known)]);
  const block = [first, `  Its pull request: ${PULL_REQUEST}`, more, advice];
  const lines = await ticket();
  expect(lines.slice(-6, -2)).toStrictEqual(block);
  expect(lines.at(-1)).toBe(DIGEST);
  expect((await json()).lastTry).toStrictEqual({
    itemId: "item-1",
    now: "Failed. CI failed. Nothing was merged. (ci_failed)",
    pullRequest: PULL_REQUEST,
  });
  const started = await start();
  const { stderr } = started;
  expect(stderr.includes(block.join("\n")), stderr).toBeTruthy();
  expect(stderr.indexOf(advice) < stderr.indexOf("Type yes to start this ticket:"), stderr).toBeTruthy();
});

test("without a pull request its line is missing", async () => {
  const { ticket, json } = await factory([row("failed")]);
  expect((await ticket()).slice(-5, -2)).toStrictEqual([first, more, advice]);
  expect("pullRequest" in (await json()).lastTry).toBe(false);
});

for (const [name, work] of [
  ["a ticket without a try", []],
  ["a newest try that is running", [row("running"), row("failed", known)]],
  ["a failed read of the work", "error"],
] as const) {
  test(`${name} gives no lines`, async () => {
    const { ticket, json, workReads } = await factory(work === "error" ? work : [...work]);
    const lines = await ticket();
    expect(lines.join("\n")).not.toMatch(/last try|See more with|Its pull request|done differently/);
    expect(lines.at(-1)).toBe(DIGEST);
    expect("lastTry" in (await json())).toBe(false);
    expect(workReads() > 0).toBeTruthy();
  });
}
