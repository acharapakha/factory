import { afterEach, expect, it, mock, spyOn } from "bun:test";
import { hash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { validateProjectId } from "@acharapakha/factory-contracts";
import { AGENT_REPORTS_HEADER, WORK_LIST_OPEN_COUNT_HEADER } from "@acharapakha/factory-contracts/words";
import * as session from "@acharapakha/factory-features/session/api";
import * as db from "@acharapakha/factory-platform-db";
import { takeoverTracker } from "../src/bindings/takeover-tracker.ts";
import { workBindings } from "../src/bindings/work.ts";
import { principal } from "./fixtures/client-sessions.ts";
import { closeFixtures, privateRoot } from "./fixtures/folder.ts";
import { service } from "./fixtures/http.ts";

afterEach(async () => {
  mock.restore();
  await closeFixtures();
});

async function workService(login: "owner" | "member", newerEnded = 0, additionalOpen = 0) {
  const projectId = "proj-1";
  if (!validateProjectId(projectId)) expect.unreachable();
  const url = "https://tracker.example/issue/41/original";
  const startedAt = new Date("2026-01-02T03:04:05.000Z");
  const changedAt = "2026-01-02T03:05:06.000Z";
  const report = { runId: "run-working", at: changedAt };
  const labels = { sensitive: false, untrusted: false, sSources: [], uSources: [] };
  const data = privateRoot();
  const root = join(data, projectId, "host");
  await mkdir(root, { recursive: true, mode: 0o700 });
  const failure = "Step 2/3 : RUN install\nPackage missing";
  await writeFile(join(root, `environment-${hash("sha256", "item-2")}.json.failure`), failure);
  const refused = { intake: { record: { disposition: "dismissed", rejectionRef: "environment_refused" } }, runs: [] };
  const takenOver = {
    item: { status: "cancelled", revision: 3, takenOverAt: changedAt },
    intake: { record: { sourceObject: { connectorInstanceId: "tracker", sourceObjectId: "ticket-3" } } },
    runs: [],
  };
  let queueReads = 0;
  let trackerAvailable = true;
  const tracker = takeoverTracker(
    {
      async listQueue(ids) {
        expect(ids).toEqual(["ticket-3"]);
        queueReads++;
        if (!trackerAvailable) return { ok: false, error: { kind: "timeout", operation: "listQueue", timeoutMs: 1 } };
        return {
          ok: true,
          value: {
            complete: true,
            backlog: { count: 0, complete: true },
            tickets: [],
            observations: [{ sourceId: "ticket-3", state: "done" }],
          },
        };
      },
    },
    async () => ["ticket-3"],
    () => Date.parse(changedAt),
  );
  const original = [
    {
      itemId: "item-1",
      ticket: { identifier: "TICKET", url, objective: { labels } },
      startedAt,
      work: {
        item: { status: "running", revision: 1 },
        movedAt: startedAt,
        runs: ["run-finished", report.runId].map((runId) => ({
          assignmentId: runId,
          runId,
          phase: "in_turn",
          reserved: true,
        })),
      },
    },
    // Why: a refused environment ends only the start. No agent has failed the ticket.
    {
      itemId: "item-2",
      ticket: { identifier: "SECOND", objective: { labels } },
      startedAt,
      work: refused,
    },
    {
      itemId: "item-3",
      ticket: { identifier: "THIRD", objective: { labels } },
      startedAt,
      work: takenOver,
    },
  ];
  const newer = Array.from({ length: newerEnded }, (_, index) => ({
    ticket: { identifier: `NEW-${index}`, objective: { labels } },
    work: refused,
    itemId: `item-new-${index}`,
    startedAt: new Date(startedAt.getTime() + newerEnded - index),
  }));
  const retained = Array.from({ length: additionalOpen }, (_, index) => ({
    ticket: { identifier: `RETAINED-${index}`, objective: { labels } },
    work: { item: { status: "failed", revision: 1 }, runs: [] },
    itemId: `item-retained-${index}`,
    startedAt: new Date(startedAt.getTime() + newerEnded + additionalOpen - index),
  }));
  const rows = [...retained, ...newer, ...original];
  const openIds = [...retained.map(({ itemId }) => itemId), "item-1"];
  const reads = {
    work: async (id: string) => rows.find(({ itemId }) => itemId === id)?.work,
    intake: async (id: string) => rows.find(({ itemId }) => itemId === id),
    openIntakes: async () => openIds.map((itemId) => ({ itemId })),
    startedWork: async (
      after: string | null,
      limit: number,
      selection?: { ids: readonly string[]; include: boolean },
    ) =>
      rows
        .slice(after === null ? 0 : rows.findIndex(({ itemId }) => itemId === after) + 1)
        .filter(({ itemId }) => !selection || selection.ids.includes(itemId) === selection.include)
        .slice(0, limit),
    itemEffects: async () => new Map(),
    waitingForSlot: async () => new Set(),
    missingWorkflows: async () => new Set(),
    standstills: async () => new Map(),
    repairWaits: async () => new Map(),
    providerWaits: async () => new Map(),
    lastReturns: async () => new Map(),
  } as unknown as db.Reads;
  spyOn(db, "readTogether").mockImplementation(async (_context, read) => read(reads));
  spyOn(db, "isOwner").mockReturnValue(login === "owner");
  spyOn(session, "readAgentStatus").mockImplementation(async (_context, runId) =>
    runId === report.runId ? { finished: false, reports: [report] } : { finished: true, changedAt, reports: [] },
  );
  const scanner = { withhold: false };
  const fetch = service(
    {
      clientAuth: () => ({ authenticate: async () => ({ ok: true, value: principal(login) }) }),
      checks: {
        protectedValues: [],
        scanner: {
          scan: async () => ({
            ok: true,
            value: scanner.withhold
              ? [{ kind: "rule", rule: "synthetic", startLine: 1, startColumn: 1, endLine: 1, endColumn: 2 }]
              : [],
          }),
        },
      },
    },
    workBindings(
      { resolveScope: async () => ({ ok: true, value: { projectId } }) },
      "test",
      {
        output: session.outputBuffer(),
        activity: session.activityBuffer(),
      },
      { data, ownsInstance: async () => false },
      async () => (instance, id) => {
        expect([instance, id]).toEqual(["tracker", "ticket-3"]);
        return tracker.read(id);
      },
    ),
  );
  const read = (path: string) =>
    fetch(`/v1/projects/${projectId}/${path}`, { headers: { authorization: `Bearer synthetic-${login}-credential` } });
  return {
    read,
    projectId,
    report,
    openIds,
    url,
    changedAt,
    failure,
    scanner,
    refreshTracker: () => tracker.listQueue(),
    queueReads: () => queueReads,
    trackerOffline: () => {
      trackerAvailable = false;
    },
  };
}

it("a project member can read the refusal reason without the private build output", async () => {
  const { read, projectId } = await workService("member");
  const reason = await read("work/item-2/reason");
  expect(await reason.json()).toEqual({ projectId, itemId: "item-2", endReason: "environment_refused" });
  expect(reason.headers.get("Factory-Environment-Failure")).toBeNull();
});

it("the list with ticket URLs shows live transitions and returns only scanned agent reports", async () => {
  const { read, projectId, report, url, changedAt, failure, scanner } = await workService("owner");
  const original = await read("work");
  const linked = await read("work-with-ticket-urls");
  expect(linked.status, await linked.clone().text()).toBe(200);
  expect(original.status, await original.clone().text()).toBe(200);
  expect(session.readAgentStatus).toHaveBeenCalled();
  expect(linked.headers.get(AGENT_REPORTS_HEADER)).toBe(JSON.stringify([report]));
  expect(linked.headers.get(AGENT_REPORTS_HEADER)).toBe(original.headers.get(AGENT_REPORTS_HEADER));
  const page = await linked.json();
  expect(page.items[1]).toMatchObject({
    status: { status: "cancelled" },
    reason: { endReason: "environment_refused" },
  });
  expect(page.items[0].ticket.url).toBe(url);
  expect(page.items[0].status).toEqual((await original.json()).items[0].status);
  expect(page.items[0].status.lastTransitionAt).toBe(changedAt);
  expect(page.items[0].status.tasks.items[0].run.phase).toBe("finishing");
  // Why: only a scanned single-item reply may carry the project's untrusted output.
  const reason = await read("work/item-2/reason");
  expect(await reason.json()).toEqual({ projectId, itemId: "item-2", endReason: "environment_refused" });
  expect(reason.headers.get("Factory-Environment-Failure")).toBe(Buffer.from(failure).toString("base64"));
  expect(reason.headers.get("cache-control")).toBe("no-store");
  expect(linked.headers.get("Factory-Environment-Failure")).toBeNull();
  scanner.withhold = true;
  expect((await read("work/item-2/reason")).headers.get("Factory-Environment-Failure")).toBeNull();
  const withheld = await read("work-with-ticket-urls");
  expect(withheld.headers.get(AGENT_REPORTS_HEADER)).toBeNull();
  expect((await withheld.json()).items[0].status).toEqual(page.items[0].status);
});

it("work reads show fresh tracker observations in row order without refreshing the tracker", async () => {
  const { read, changedAt, refreshTracker, queueReads, trackerOffline } = await workService("owner");
  expect((await read("work/item-3")).headers.has("Factory-Tracker-Status")).toBe(false);
  await refreshTracker();
  for (const [path, expected] of [
    ["work", [null, null, ["done", changedAt]]],
    ["work-with-ticket-urls", [null, null, ["done", changedAt]]],
    ["work/item-3", [["done", changedAt]]],
  ] as const) {
    const response = await read(path);
    const current = await response.json();
    expect((current.items ? current.items[2].status : current).trackerStatus).toBeUndefined();
    expect(JSON.parse(response.headers.get("Factory-Tracker-Status") ?? "null")).toEqual(expected);
  }
  expect(queueReads()).toBe(1);
  trackerOffline();
  await refreshTracker();
  expect((await read("work/item-3")).headers.has("Factory-Tracker-Status")).toBe(false);
});

it("both lists show an old open ticket before a full page of newer ended tickets", async () => {
  const { read, openIds } = await workService("member", 26);
  for (const path of ["work", "work-with-ticket-urls"]) {
    const response = await read(path);
    expect(response.status).toBe(200);
    expect(response.headers.get(WORK_LIST_OPEN_COUNT_HEADER)).toBe(String(openIds.length));
    const first = await response.json();
    const ids = first.items.map((row: { status: { itemId: string } }) => row.status.itemId);
    expect(ids.slice(0, openIds.length)).toEqual(openIds);
    expect(ids).toHaveLength(25);
    expect(first.next).toBe(Buffer.from("item-new-23").toString("base64url"));
    const older = await read(`${path}?cursor=${first.next}`);
    expect(older.status).toBe(200);
    expect(older.headers.get(WORK_LIST_OPEN_COUNT_HEADER)).toBe("0");
    expect((await older.json()).items.map((row: { status: { itemId: string } }) => row.status.itemId)).toEqual([
      "item-new-24",
      "item-new-25",
      "item-2",
      "item-3",
    ]);
  }
});

it("keeps all open items and an ended cursor when open items exceed the requested page size", async () => {
  const { read, openIds } = await workService("member", 2, 25);
  const response = await read("work");
  expect(response.status).toBe(200);
  expect(response.headers.get(WORK_LIST_OPEN_COUNT_HEADER)).toBe("26");
  const page = await response.json();
  expect(page.items.map((row: { status: { itemId: string } }) => row.status.itemId)).toEqual([
    ...openIds,
    "item-new-0",
  ]);
  expect(page.next).toBe(Buffer.from("item-new-0").toString("base64url"));
});

it.each([100, 101])("lists open and ended rows when %i items are open", async (count) => {
  const { read, openIds } = await workService("member", 2, count - 1);
  for (const path of ["work", "work-with-ticket-urls"]) {
    const response = await read(path);
    expect(response.status).toBe(200);
    expect(response.headers.get(WORK_LIST_OPEN_COUNT_HEADER)).toBe(`99/${count}`);
    const page = await response.json();
    expect(page.items.map((row: { status: { itemId: string } }) => row.status.itemId)).toEqual([
      ...openIds.slice(0, 99),
      "item-new-0",
    ]);
    expect(page.next).toBe(Buffer.from("item-new-0").toString("base64url"));
    const older = await read(`${path}?cursor=${page.next}`);
    expect(older.headers.get(WORK_LIST_OPEN_COUNT_HEADER)).toBe("0");
    expect((await older.json()).items.map((row: { status: { itemId: string } }) => row.status.itemId)).toEqual([
      "item-new-1",
      "item-2",
      "item-3",
    ]);
  }
});
