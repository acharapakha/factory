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

function workPage(rows: readonly (readonly [string, string])[]) {
  const [row] = fixture("work/WorkList/two-items").items;
  const items = rows.map(([itemId, status]) => ({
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
    reason: { projectId: "proj-1", itemId },
    progress: { projectId: "proj-1", itemId, pullRequest: { variant: "none" } },
  }));
  return { projectId: "proj-1", items, ...(items.length > 0 && { next: "aXRlbS0x" }) };
}

/** One pending approval for item-1 and one for item-2. */
function inboxPage() {
  const page = fixture("human-desk/DeskPage/basic");
  const [entry] = page.entries;
  const { voidCause: _, successorApprovalId: __, ...view } = fixture("human-desk/ApprovalView/replacement");
  const { entryId, revision, labels, provenanceRef, disclosureScopeRef } = view;
  const entries = ["item-1", "item-2"].map((itemId) => {
    const scope = { ...view.scope, approvalId: `approval-of-${itemId}` };
    const action = {
      operationId: "SubmitApprovalDecision",
      targetId: scope.approvalId,
      expectedDigest: scope.scopeDigest,
      stepUpRequired: true,
    };
    const data = { variant: "approval", view: { ...view, state: "pending", actions: [action], scope } };
    const value = { variant: "inline", data };
    const body = { ...entry.body, value, labels, provenanceRef, disclosureScopeRef };
    return { ...entry, entryId, revision, thread: { itemId }, actions: [action], body };
  });
  return { ...page, entries };
}

/** A service with one page of work, a row for each `[itemId, status]`. Its inbox drops the connection unless told. */
async function listOf(
  t: TestContext,
  rows: readonly (readonly [string, string])[],
  inbox: "lost" | "answers" = "lost",
) {
  const page = workPage(rows);
  let inboxReads = 0;
  const cursors: (string | null)[] = [];
  const server = createServer((request, response) => {
    const { pathname, searchParams } = new URL(request.url ?? "", "http://localhost");
    const send = (body: unknown) =>
      response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (pathname === "/versions") return send(VERSIONS);
    if (pathname === "/v1/capabilities")
      return send({ versions: VERSIONS, authorizedChoices: ["proj-1"], operations: [] });
    if (pathname === `${PROJECT}/capabilities`) {
      const operations = ["ListWork", "GetInbox"];
      return send({ versions: VERSIONS, projectId: "proj-1", name: "one", operations, channels: [] });
    }
    if (pathname === `${PROJECT}/work`) {
      cursors.push(searchParams.get("cursor"));
      return send(page);
    }
    if (pathname === `${PROJECT}/inbox`) {
      inboxReads++;
      return inbox === "lost" ? response.destroy() : send(inboxPage());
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
    page,
    run: (...args: string[]) =>
      new Promise<{ status: number | string | null; stdout: string; stderr: string }>((resolve) => {
        execFile(process.execPath, [MAIN, "list", ...args], { env, timeout: 10_000 }, (error, stdout, stderr) =>
          resolve({ status: error ? (error.code ?? null) : 0, stdout, stderr }),
        );
      }),
    inboxReads: () => inboxReads,
    cursors,
  };
}

const ENDED = [
  ["item-delivered", "delivered"],
  ["item-closed", "closed"],
  ["item-failed", "failed"],
  ["item-cancelled", "cancelled"],
] as const;

const OPEN = ["item-1", "running"] as const;

// Why: the inbox adds nothing to finished tickets, so a connection lost there must not take the list with it.
test("list without an open ticket never reads the inbox", async (t) => {
  const { page, run, inboxReads } = await listOf(t, ENDED);
  assert.deepEqual(await run(), {
    status: 0,
    stdout: `Ended:
  ITEM-DELIVERED "Title of item-delivered": Delivered. Item: item-delivered
  ITEM-CLOSED "Title of item-closed": Delivered. Item: item-closed
  ITEM-FAILED "Title of item-failed": Failed. Item: item-failed
  ITEM-CANCELLED "Title of item-cancelled": Cancelled. Item: item-cancelled

Older items: node apps/cli/src/main.ts list --after aXRlbS0x
`,
    stderr: "",
  });
  // The command adds what goes on now and what comes next to each row.
  const { items, ...rest } = JSON.parse((await run("--json")).stdout);
  const rows = items.map(({ now: _, next: __, ...row }: Record<string, unknown>) => row);
  assert.deepEqual({ ...rest, items: rows }, page);
  const again = "nothing more happens with this item. A new start of the ticket makes a new one.";
  const done = ["Delivered.", "nothing. The work on this ticket is done."];
  assert.deepEqual(
    items.map(({ now, next }: Record<string, unknown>) => [now, next]),
    [done, done, ["Failed. The reason is unknown.", again], ["Cancelled. The reason is unknown.", again]],
  );
  assert.equal(inboxReads(), 0);
});

// Why: a cursor comes from an earlier ticket, so "none was started" would be wrong behind it.
test("an empty list says whether there are no tickets or only no older ones", async (t) => {
  const { run, inboxReads, cursors } = await listOf(t, []);
  assert.equal(
    (await run()).stdout,
    "No ticket of this project was started yet. Start one: node apps/cli/src/main.ts start <ticket>\n",
  );
  assert.equal((await run("--after", "aXRlbS0x")).stdout, "There are no older items.\n");
  assert.deepEqual(cursors, [null, "aXRlbS0x"]);
  assert.equal(inboxReads(), 0);
});

test("list with several open tickets reads the inbox once and shows its approvals", async (t) => {
  const { run, inboxReads } = await listOf(t, [...ENDED, OPEN, ["item-2", "running"]], "answers");
  const { status, stdout, stderr } = await run();
  assert.equal(status, 0, stderr);
  // Each approval stands under its own ticket.
  const [, one = "", two = ""] = stdout.split(/^ITEM-[12] /m);
  assert.match(one, /approval-of-item-1/);
  assert.match(two, /approval-of-item-2/);
  assert.doesNotMatch(one, /approval-of-item-2/);
  assert.equal(inboxReads(), 1);
});

test("a connection lost at the inbox still fails a list with an open ticket", async (t) => {
  const { run, inboxReads } = await listOf(t, [...ENDED, OPEN]);
  const { status, stdout, stderr } = await run("--json");
  assert.deepEqual({ status, stdout }, { status: 1, stdout: "" });
  assert.equal(JSON.parse(stderr).code, "request_failed");
  assert.equal(inboxReads(), 1);
});
