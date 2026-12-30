import { expect, it } from "bun:test";
import { validateProjectId } from "@acharapakha/factory-contracts";
import type { QueueObservation } from "@acharapakha/factory-ports/work-source";
import { takeoverTracker } from "../src/bindings/takeover-tracker.ts";
import { ticketQueues } from "../src/bindings/tickets.ts";

it("reports unknown when a queue entry has no tracker observation", async () => {
  const tracker = takeoverTracker(
    {
      async listQueue() {
        return {
          ok: true,
          value: {
            complete: true,
            backlog: { count: 0, complete: true },
            tickets: [
              {
                sourceId: "taken",
                key: "T-1",
                title: "Taken over",
                url: "https://tracker.example/T-1",
                category: "started",
                priority: 1,
                createdAtMs: 0,
                dependsOn: [],
              },
            ],
          },
        };
      },
    },
    async () => ["taken"],
  );
  await tracker.listQueue();
  expect(tracker.read("taken")).toBeUndefined();
});

it("keeps a Linear observation across count-only reads at the normal queue interval", async () => {
  let now = Date.parse("2026-01-02T03:04:05.000Z");
  const clock = () => now;
  const queue = ticketQueues({ now: clock, steady: clock });
  let asked = 0;
  let state: QueueObservation["state"] = "open";
  const tracker = takeoverTracker(
    {
      async listQueue(ids) {
        expect(ids).toEqual(["taken"]);
        const lookup = ++asked % 2 === 0;
        return {
          ok: true,
          value: {
            complete: true,
            backlog: { count: 0, complete: true },
            tickets: [],
            ...(lookup && { observationCycleReads: 2, observations: [{ sourceId: "taken", state }] }),
          },
        };
      },
    },
    async () => ["taken"],
    clock,
    clock,
  );
  const source = {
    name: "linear",
    reader: tracker,
    working: () => {
      throw new Error("Empty queue");
    },
  };
  const projectId = "proj-1";
  if (!validateProjectId(projectId)) throw new Error("Invalid test project ID");
  const read = () => queue(projectId, source, false);
  await read();
  expect(tracker.read("taken")).toBeUndefined();
  state = "done";
  now += 600_000;
  await read();
  const first = { state: "done", readAt: new Date(now).toISOString() } as const;
  expect(tracker.read("taken")).toEqual(first);
  now += 600_000;
  await read();
  expect(tracker.read("taken")).toEqual(first);
  now += 600_000;
  expect(tracker.read("taken")).toEqual(first);
  await read();
  expect(tracker.read("taken")).toEqual({ state: "done", readAt: new Date(now).toISOString() });
  expect(asked).toBe(4);
  now += 1_260_000;
  expect(tracker.read("taken")).toBeUndefined();
});

it("keeps the read time across a count-only answer and drops expired or unavailable observations", async () => {
  let now = Date.parse("2026-01-02T03:04:05.000Z");
  let asked = 0;
  let failed = false;
  let observations: readonly QueueObservation[] | undefined;
  const tracker = takeoverTracker(
    {
      async listQueue(ids) {
        expect(ids).toEqual(["taken"]);
        asked++;
        return failed
          ? { ok: false, error: { kind: "timeout", operation: "listQueue", timeoutMs: 1 } }
          : {
              ok: true,
              value: {
                complete: true,
                backlog: { count: 0, complete: true },
                tickets: [],
                ...(observations && { observations }),
              },
            };
      },
    },
    async () => ["taken"],
    () => now,
    () => now,
  );

  expect(tracker.read("taken")).toBeUndefined();
  observations = [
    { sourceId: "taken", state: "done" },
    { sourceId: "other", state: "open" },
  ];
  await tracker.listQueue();
  const first = { state: "done", readAt: new Date(now).toISOString() } as const;
  expect(tracker.read("taken")).toEqual(first);
  expect(tracker.read("other")).toBeUndefined();

  now += 300_000;
  observations = undefined;
  await tracker.listQueue(["taken"]);
  expect(tracker.read("taken")).toEqual(first);
  now += 300_000;
  expect(tracker.read("taken")).toBeUndefined();

  observations = [{ sourceId: "taken", state: "cancelled" }];
  await tracker.listQueue();
  expect(tracker.read("taken")?.state).toBe("cancelled");
  observations = [{ sourceId: "taken", state: "unknown" }];
  await tracker.listQueue();
  expect(tracker.read("taken")).toBeUndefined();

  observations = [{ sourceId: "taken", state: "open" }];
  await tracker.listQueue();
  expect(tracker.read("taken")?.state).toBe("open");
  failed = true;
  await tracker.listQueue();
  expect(tracker.read("taken")).toBeUndefined();
  expect(asked).toBe(6);
});
