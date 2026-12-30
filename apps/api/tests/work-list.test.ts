import { afterEach, expect, it, mock, spyOn } from "bun:test";
import { hash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { validateProjectId } from "@acharapakha/factory-contracts";
import { AGENT_REPORTS_HEADER } from "@acharapakha/factory-contracts/words";
import * as session from "@acharapakha/factory-features/session/api";
import * as db from "@acharapakha/factory-platform-db";
import { workBindings } from "../src/bindings/work.ts";
import { principal } from "./fixtures/client-sessions.ts";
import { closeFixtures, privateRoot } from "./fixtures/folder.ts";
import { service } from "./fixtures/http.ts";

afterEach(async () => {
  mock.restore();
  await closeFixtures();
});

async function workService(login: "owner" | "member") {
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
  const reads = {
    work: async (id: string) => (id === "item-2" ? refused : undefined),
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
        work: refused,
      },
    ],
    itemEffects: async () => new Map(),
    waitingForSlot: async () => new Set(),
    missingWorkflows: async () => new Set(),
    repairWaits: async () => new Map(),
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
    ),
  );
  const read = (path: string) =>
    fetch(`/v1/projects/${projectId}/${path}`, { headers: { authorization: `Bearer synthetic-${login}-credential` } });
  return { read, projectId, report, url, changedAt, failure, scanner };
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
