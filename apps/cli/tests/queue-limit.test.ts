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
const COMMAND = "node apps/cli/src/main.ts";

const fixture = (path: string) =>
  JSON.parse(readFileSync(new URL(`../../../packages/contracts/fixtures/valid/${path}.json`, import.meta.url), "utf8"))
    .value;

const ticket = (number: number) => ({
  key: `EX-${number}`,
  title: `Title of EX-${number}`,
  url: `https://tracker.example/EX-${number}`,
  state: "unstarted",
  priority: "none",
  createdAt: "2026-01-02T03:04:05.000Z",
  ready: true,
  dependsOn: [],
});

/** The newest items of the project: one running ticket for each number. */
function workPage(open: readonly number[]) {
  const [row] = fixture("work/WorkList/two-items").items;
  const items = open.map((number) => ({
    ticket: { ...row.ticket, key: `EX-${number}`, title: `Title of EX-${number}` },
    startedAt: row.startedAt,
    status: {
      projectId: "proj-1",
      itemId: `item-${number}`,
      status: "running",
      revision: "1",
      tasks: { variant: "unknown" },
      openSteers: { variant: "unknown" },
      spend: { variant: "unknown" },
    },
    reason: { projectId: "proj-1", itemId: `item-${number}` },
    progress: { projectId: "proj-1", itemId: `item-${number}`, pullRequest: { variant: "none" } },
  }));
  return { projectId: "proj-1", items };
}

interface Scenario {
  readonly maxOpen?: number;
  /** The numbers of the open tickets. Each takes a place. */
  readonly open?: readonly number[];
  readonly draining?: boolean;
  readonly mode?: "auto" | "manual";
  readonly complete?: boolean;
  readonly admission?: "answers" | "fails" | "not offered";
  readonly work?: "answers" | "fails";
}

/** What `queue` prints against a service with one ready ticket. */
async function queue(t: TestContext, scenario: Scenario, ...args: string[]) {
  const { maxOpen = 1, open = [], draining = false, mode = "manual" } = scenario;
  const { admission = "answers", work = "answers" } = scenario;
  let admissionReads = 0;
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url ?? "", "http://localhost");
    const send = (body: unknown) =>
      response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (pathname === "/versions") return send(VERSIONS);
    if (pathname === "/v1/capabilities")
      return send({ versions: VERSIONS, authorizedChoices: ["proj-1"], operations: [] });
    if (pathname === `${PROJECT}/capabilities`) {
      const operations = ["GetTicketQueue", "ListWork", ...(admission === "not offered" ? [] : ["GetAdmission"])];
      return send({ versions: VERSIONS, projectId: "proj-1", name: "one", operations, channels: [] });
    }
    if (pathname === `${PROJECT}/tickets`) {
      const list = { tickets: [ticket(9)], complete: scenario.complete ?? true, backlog: { count: 0, complete: true } };
      const answer = { at: new Date().toISOString(), list };
      return send({ projectId: "proj-1", source: "tracker", asking: false, answer });
    }
    if (pathname === `${PROJECT}/work`) return work === "answers" ? send(workPage(open)) : response.destroy();
    if (pathname === `${PROJECT}/admission`) {
      admissionReads++;
      if (admission === "fails") return response.writeHead(500).end();
      const activeItemIds = open.map((number) => `item-${number}`);
      return send({ projectId: "proj-1", revision: 1, draining, mode, maxOpen, activeItemIds });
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
  const result = await new Promise<{ status: number | string | null; stdout: string; stderr: string }>((resolve) => {
    execFile(process.execPath, [MAIN, "queue", ...args], { env, timeout: 10_000 }, (error, stdout, stderr) =>
      resolve({ status: error ? (error.code ?? null) : 0, stdout, stderr }),
    );
  });
  assert.equal(result.status, 0, result.stderr);
  const lines = result.stdout.trimEnd().split("\n");
  return {
    // Without the age of the answer, which is the only part that depends on the clock.
    text: result.stdout.replace(/as of [^.]* ago/, "as of then"),
    order: lines.find((line) => line.startsWith("Order:")),
    last: lines.at(-1),
    admissionReads,
  };
}

const OFFER = `Start a ticket with: ${COMMAND} start <ticket>`;
const BY_ITSELF =
  "Order: by priority, then the oldest first. The factory starts the ready ones by itself, in this order.";
const IF_SWITCHED_ON =
  "Order: by priority, then the oldest first. The factory takes them by itself only if the owner switched that on.";

// Why: with a limit above one, an open ticket leaves room, so the queue must still offer a start.
test("queue offers a start while there is room", async (t) => {
  const { last, admissionReads } = await queue(t, { maxOpen: 3, open: [1] });
  assert.equal(last, OFFER);
  assert.equal(admissionReads, 1);
});

test("queue says that all places are taken", async (t) => {
  const { last } = await queue(t, { maxOpen: 3, open: [1, 2, 3] });
  assert.equal(last, `No other ticket can be started now: 3 of 3 places are taken. See them with: ${COMMAND} list`);
});

test("queue names the open ticket when it takes the only place", async (t) => {
  const { last } = await queue(t, { open: [2] });
  assert.equal(last, `No other ticket can be started now: EX-2 is still open. See it with: ${COMMAND} status item-2`);
});

// Why: the place is taken even when the ticket in it can't be read, so a start would be refused.
test("queue says that the only place is taken when the open ticket can't be read", async (t) => {
  const { last } = await queue(t, { open: [2], work: "fails" });
  assert.equal(last, `No other ticket can be started now: the only place is taken. See it with: ${COMMAND} list`);
});

// Why: closed starts refuse every ticket, whether there is room or not.
test("queue says that new starts are closed, with room and without", async (t) => {
  const closed = `No ticket can be started now: new starts are closed. Open them again with: ${COMMAND} admission abort`;
  assert.equal((await queue(t, { maxOpen: 3, draining: true })).last, closed);
  assert.equal((await queue(t, { draining: true, open: [1] })).last, closed);
});

test("queue says whether the factory starts the ready tickets by itself", async (t) => {
  assert.equal((await queue(t, { mode: "auto" })).order, BY_ITSELF);
  assert.equal((await queue(t, { mode: "auto", draining: true })).order, BY_ITSELF);
  assert.equal((await queue(t, { mode: "manual" })).order, IF_SWITCHED_ON);
});

test("queue explains once why an incomplete list stops automatic starts", async (t) => {
  const { order, text } = await queue(t, { mode: "auto", complete: false });
  assert.equal(
    order,
    "Order: by priority, then the oldest first. No ticket starts by itself because the factory could not read all the open tickets. If this continues, move tickets that can wait to the backlog.",
  );
  assert.doesNotMatch(text, /The list is not complete/);
});

// Why: the admission state only adds to the queue, so without it nothing may change or fail.
test("queue stays as it was when the admission state can't be read or isn't offered", async (t) => {
  for (const admission of ["fails", "not offered"] as const) {
    const scenario = { admission, maxOpen: 3, draining: true, mode: "auto" } as const;
    const { text, admissionReads } = await queue(t, { ...scenario, open: [2] });
    assert.equal(
      text,
      `Tickets in tracker, as of then. Ask again now with: ${COMMAND} queue --refresh
${IF_SWITCHED_ON}
Ready: 1
  EX-9: "Title of EX-9"
    Priority: none. Created ${/Created (.*?) ago/.exec(text)?.[1]} ago. https://tracker.example/EX-9
Waiting for other tickets: None
Already in progress, in the tracker or this factory: None
Not marked as to do (backlog and triage): None
No other ticket can be started now: EX-2 is still open. See it with: ${COMMAND} status item-2
`,
    );
    if (admission === "not offered") assert.equal(admissionReads, 0);
    assert.equal((await queue(t, { admission })).last, OFFER);
  }
});

test("queue names the project that the caller named in its commands", async (t) => {
  const named = `${COMMAND} --project proj-1`;
  const args = ["--project", "proj-1"];
  const full = await queue(t, { maxOpen: 3, open: [1, 2, 3] }, ...args);
  assert.ok(full.last?.endsWith(`See them with: ${named} list`), full.last);
  const closed = await queue(t, { draining: true }, ...args);
  assert.ok(closed.last?.endsWith(`Open them again with: ${named} admission abort`), closed.last);
  const unread = await queue(t, { open: [2], work: "fails" }, ...args);
  assert.ok(unread.last?.endsWith(`See it with: ${named} list`), unread.last);
});
