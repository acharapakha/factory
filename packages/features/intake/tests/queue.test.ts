import { describe, expect, it } from "bun:test";
import type { QueueTicket } from "@acharapakha/factory-ports/work-source";
import { readQueue, withQueueWork } from "../src/api/index.ts";

const ticket = (key: string, more: Partial<QueueTicket> = {}): QueueTicket => ({
  key,
  title: "Title",
  url: `https://tracker.example/${key}`,
  category: "unstarted",
  priority: 0,
  createdAtMs: 1,
  dependsOn: [],
  ...more,
});
const read = (...tickets: readonly QueueTicket[]) =>
  readQueue({
    listQueue: async () => ({ ok: true, value: { tickets, complete: true, backlog: { count: 0, complete: true } } }),
  });

describe("queue", () => {
  it("a taken-over ticket leaves its dependents ready once the tracker closes it", async () => {
    const queue = await read(ticket("EX-2", { dependsOn: [{ key: "EX-1", sourceId: "one", state: "closed" }] }));
    if (!queue.ok) expect.unreachable();
    const work = { working: new Map(), takenOver: new Map([["one", "EX-1"]]) };
    expect(withQueueWork(queue.value.list, work, queue.value.ids).tickets[0]?.ready).toBe(true);
  });

  // Why: a tracker numbers "no priority" as 0, which would otherwise come before what is urgent, and equal ages need a stable key tie-breaker.
  it("tickets are ordered by priority, those without one last, then by age and key", async () => {
    const queue = await read(
      ticket("EX-1"),
      ticket("EX-2", { priority: 4 }),
      ticket("EX-6", { priority: 3 }),
      ticket("EX-7", { priority: 2 }),
      ticket("EX-3", { priority: 1, createdAtMs: 2 }),
      ticket("EX-5", { priority: 1, createdAtMs: 1 }),
      ticket("EX-4", { priority: 1, createdAtMs: 1 }),
    );
    if (!queue.ok) expect.unreachable();
    expect(queue.value.list.tickets.map(({ key, priority }) => [key, priority])).toStrictEqual([
      ["EX-4", "urgent"],
      ["EX-5", "urgent"],
      ["EX-3", "urgent"],
      ["EX-7", "high"],
      ["EX-6", "medium"],
      ["EX-2", "low"],
      ["EX-1", "none"],
    ]);
  });

  // Why: work that starts before what it needs is done has to be thrown away.
  it("a ticket is ready only when everything it waits for is known to be closed", async () => {
    const after = (...states: readonly QueueTicket["dependsOn"][number]["state"][]) =>
      states.map((state, index) => ({ key: `EX-${index + 10}`, state }));
    const queue = await read(
      ticket("EX-1"),
      ticket("EX-2", { dependsOn: after("closed", "closed") }),
      ticket("EX-3", { dependsOn: after("closed", "open") }),
      ticket("EX-4", { dependsOn: after("unknown") }),
      ticket("EX-5", { dependsOn: after("closed", "cancelled") }),
    );
    if (!queue.ok) expect.unreachable();
    expect(queue.value.list.tickets.map(({ ready }) => ready)).toStrictEqual([true, true, false, false, false]);
  });

  // Why: the text comes from outside and goes to every client, so what does not fit is not passed on.
  it("a long title is cut, and an answer in another shape is refused as a whole", async () => {
    const long = await read(ticket("EX-1", { title: "x".repeat(5000) }));
    if (!long.ok) expect.unreachable();
    expect(long.value.list.tickets[0]?.title).toBe(`${"x".repeat(499)}…`);
    for (const wrong of [
      { url: "http://tracker.example/EX-2" },
      { key: "EX 2\n" },
      { priority: 9 },
      { createdAtMs: Number.NaN },
    ])
      expect(await read(ticket("EX-1"), ticket("EX-2", wrong))).toStrictEqual({
        ok: false,
        error: "malformed_payload",
      });
    // Two tickets under one key: nobody could say which of them waits.
    expect(await read(ticket("EX-1"), ticket("EX-1"))).toStrictEqual({ ok: false, error: "malformed_payload" });
  });
});
