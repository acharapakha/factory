import { afterEach, expect, it, mock, spyOn } from "bun:test";
import { validateProjectId } from "@acharapakha/factory-contracts";
import { AGENT_REPORTS_HEADER } from "@acharapakha/factory-contracts/words";
import * as session from "@acharapakha/factory-features/session/api";
import * as db from "@acharapakha/factory-platform-db";
import { takeoverTracker } from "../src/bindings/takeover-tracker.ts";
import { workBindings } from "../src/bindings/work.ts";
import { principal } from "./fixtures/client-sessions.ts";
import { closeFixtures } from "./fixtures/folder.ts";
import { service } from "./fixtures/http.ts";

afterEach(async () => {
  mock.restore();
  await closeFixtures();
});

it("the list with ticket URLs shows live transitions and returns only scanned agent reports", async () => {
  const projectId = "proj-1";
  if (!validateProjectId(projectId)) expect.unreachable();
  const url = "https://tracker.example/issue/41/original";
  const startedAt = new Date("2026-01-02T03:04:05.000Z");
  const changedAt = "2026-01-02T03:05:06.000Z";
  const report = { runId: "run-working", at: changedAt };
  const labels = { sensitive: false, untrusted: false, sSources: [], uSources: [] };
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
  const reads = {
    work: async () => takenOver,
    startedWork: async () => [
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
        work: {
          intake: { record: { disposition: "dismissed", rejectionRef: "environment_refused" } },
          runs: [],
        },
      },
      {
        itemId: "item-3",
        ticket: { identifier: "THIRD", objective: { labels } },
        startedAt,
        work: takenOver,
      },
    ],
    itemEffects: async () => new Map(),
    waitingForSlot: async () => new Set(),
    missingWorkflows: async () => new Set(),
    repairWaits: async () => new Map(),
    lastReturns: async () => new Map(),
  } as unknown as db.Reads;
  spyOn(db, "readTogether").mockImplementation(async (_context, read) => read(reads));
  spyOn(db, "isOwner").mockReturnValue(true);
  spyOn(session, "readAgentStatus").mockImplementation(async (_context, runId) =>
    runId === report.runId ? { finished: false, reports: [report] } : { finished: true, changedAt, reports: [] },
  );
  let withhold = false;
  const fetch = service(
    {
      clientAuth: () => ({ authenticate: async () => ({ ok: true, value: principal("owner") }) }),
      checks: {
        protectedValues: [],
        scanner: {
          scan: async () => ({
            ok: true,
            value: withhold
              ? [{ kind: "rule", rule: "synthetic", startLine: 1, startColumn: 1, endLine: 1, endColumn: 2 }]
              : [],
          }),
        },
      },
    },
    workBindings(
      { resolveScope: async () => ({ ok: true, value: { projectId } }) },
      "test",
      { output: session.outputBuffer(), activity: session.activityBuffer() },
      undefined,
      async () => (instance, id) => {
        expect([instance, id]).toEqual(["tracker", "ticket-3"]);
        return tracker.read(id);
      },
    ),
  );
  const read = (path: string) =>
    fetch(`/v1/projects/${projectId}/${path}`, { headers: { authorization: "Bearer synthetic-owner-credential" } });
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
  expect((await read("work/item-3")).headers.has("Factory-Tracker-Status")).toBe(false);
  await tracker.listQueue();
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
  expect(queueReads).toBe(1);
  trackerAvailable = false;
  await tracker.listQueue();
  expect((await read("work/item-3")).headers.has("Factory-Tracker-Status")).toBe(false);
  expect(page.items[0].ticket.url).toBe(url);
  expect(page.items[0].status).toEqual((await original.json()).items[0].status);
  expect(page.items[0].status.lastTransitionAt).toBe(changedAt);
  expect(page.items[0].status.tasks.items[0].run.phase).toBe("finishing");
  withhold = true;
  const withheld = await read("work-with-ticket-urls");
  expect(withheld.headers.get(AGENT_REPORTS_HEADER)).toBeNull();
  expect((await withheld.json()).items[0].status).toEqual(page.items[0].status);
});
