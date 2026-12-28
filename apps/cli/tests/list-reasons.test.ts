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
const EXAMPLE = new URL("../../../packages/contracts/fixtures/valid/work/WorkList/two-items.json", import.meta.url);

type Ended = readonly [itemId: string, status: string, endReason?: string];

/** A service with one page of work, a row for each ticket. Nothing in it is open, so the inbox is never read. */
async function listOf(t: TestContext, rows: readonly Ended[]) {
  const [row] = JSON.parse(readFileSync(EXAMPLE, "utf8")).value.items;
  const items = rows.map(([itemId, status, endReason]) => ({
    ticket: { ...row.ticket, key: itemId.toUpperCase(), title: `Title of ${itemId}` },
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
    reason: { projectId: "proj-1", itemId, ...(endReason !== undefined && { endReason }) },
    progress: { projectId: "proj-1", itemId, pullRequest: { variant: "none" } },
  }));
  const page = { projectId: "proj-1", items };
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url ?? "", "http://localhost");
    const send = (body: unknown) =>
      response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (pathname === "/versions") return send(VERSIONS);
    if (pathname === "/v1/capabilities")
      return send({ versions: VERSIONS, authorizedChoices: ["proj-1"], operations: [] });
    if (pathname === `${PROJECT}/capabilities`)
      return send({ versions: VERSIONS, projectId: "proj-1", name: "one", operations: ["ListWork"], channels: [] });
    if (pathname === `${PROJECT}/work`) return send(page);
    return response.writeHead(404).end();
  });
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const env = await factoryEnvironment(t, `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  const run = (...args: string[]) =>
    new Promise<{ status: number | string | null; stdout: string; stderr: string }>((resolve) => {
      execFile(process.execPath, [MAIN, "list", ...args], { env, timeout: 10_000 }, (error, stdout, stderr) =>
        resolve({ status: error ? (error.code ?? null) : 0, stdout, stderr }),
      );
    });
  return { page, run };
}

// Why: tickets may start by themselves, so the list is where the owner sees what went wrong.
test("list says why a ticket failed", async (t) => {
  const { run } = await listOf(t, [["item-1", "failed", "ci_failed"]]);
  assert.deepEqual(await run(), {
    status: 0,
    stdout: `Ended:
  ITEM-1 "Title of item-1": Failed. Item: item-1
    Reason: CI failed. Nothing was merged. (ci_failed)
`,
    stderr: "",
  });
});

test("list shows a reason code of a cancelled ticket that it doesn't know", async (t) => {
  const { run } = await listOf(t, [["item-1", "cancelled", "new_reason"]]);
  assert.equal(
    (await run()).stdout,
    `Ended:
  ITEM-1 "Title of item-1": Cancelled. Item: item-1
    Reason: new_reason
`,
  );
});

test("list gives one line without a reason, and to a ticket that did not fail", async (t) => {
  const { run } = await listOf(t, [
    ["item-failed", "failed"],
    ["item-delivered", "delivered", "ci_failed"],
    ["item-closed", "closed", "ci_failed"],
  ]);
  assert.equal(
    (await run()).stdout,
    `Ended:
  ITEM-FAILED "Title of item-failed": Failed. Item: item-failed
  ITEM-DELIVERED "Title of item-delivered": Delivered. Item: item-delivered
  ITEM-CLOSED "Title of item-closed": Delivered. Item: item-closed
`,
  );
});

test("list --json keeps each row's own reason", async (t) => {
  const { page, run } = await listOf(t, [["item-1", "failed", "ci_failed"]]);
  const [item] = JSON.parse((await run("--json")).stdout).items;
  assert.deepEqual(item.reason, page.items[0]?.reason);
  assert.equal(item.now, "Failed. CI failed. Nothing was merged. (ci_failed)");
});
