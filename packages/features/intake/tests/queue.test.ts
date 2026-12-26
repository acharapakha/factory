import assert from "node:assert/strict";
import test from "node:test";
import type { QueueTicket } from "@acharapakha/factory-ports/work-source";
import { evaluateTicketQueue, readQueue } from "../src/api/index.ts";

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

// Why: a tracker numbers "no priority" as 0, which would otherwise come before what is urgent, and equal ages need a stable key tie-breaker.
test("tickets are ordered by priority, those without one last, then by age and key", async () => {
  const queue = await read(
    ticket("EX-1"),
    ticket("EX-2", { priority: 4 }),
    ticket("EX-3", { priority: 1, createdAtMs: 2 }),
    ticket("EX-5", { priority: 1, createdAtMs: 1 }),
    ticket("EX-4", { priority: 1, createdAtMs: 1 }),
  );
  assert(queue.ok);
  assert.deepEqual(
    queue.value.tickets.map(({ key, priority }) => [key, priority]),
    [
      ["EX-4", "urgent"],
      ["EX-5", "urgent"],
      ["EX-3", "urgent"],
      ["EX-2", "low"],
      ["EX-1", "none"],
    ],
  );
});

// Why: work that starts before what it needs is done has to be thrown away.
test("a ticket is ready only when everything it waits for is known to be closed", async () => {
  const after = (...states: readonly QueueTicket["dependsOn"][number]["state"][]) =>
    states.map((state, index) => ({ key: `EX-${index + 10}`, state }));
  const queue = await read(
    ticket("EX-1"),
    ticket("EX-2", { dependsOn: after("closed", "closed") }),
    ticket("EX-3", { dependsOn: after("closed", "open") }),
    ticket("EX-4", { dependsOn: after("unknown") }),
    ticket("EX-5", { dependsOn: after("closed", "cancelled") }),
  );
  assert(queue.ok);
  assert.deepEqual(
    queue.value.tickets.map(({ ready }) => ready),
    [true, true, false, false, false],
  );
});

// Why: the text comes from outside and goes to every client, so what does not fit is not passed on.
test("a long title is cut, and an answer in another shape is refused as a whole", async () => {
  const long = await read(ticket("EX-1", { title: "x".repeat(5000) }));
  assert(long.ok);
  assert.equal(long.value.tickets[0]?.title, `${"x".repeat(499)}…`);
  for (const wrong of [
    { url: "http://tracker.example/EX-2" },
    { key: "EX 2\n" },
    { priority: 9 },
    { createdAtMs: Number.NaN },
  ])
    assert.deepEqual(await read(ticket("EX-1"), ticket("EX-2", wrong)), { ok: false, error: "malformed_payload" });
  // Two tickets under one key: nobody could say which of them waits.
  assert.deepEqual(await read(ticket("EX-1"), ticket("EX-1")), { ok: false, error: "malformed_payload" });
});

// Why: automatic choice and the web board must derive the same ready, working, waiting and circular tickets from one TicketList.
test("evaluateTicketQueue agrees with the board's ready, in-progress, waiting and cycle partitions", async () => {
  const after = (...deps: readonly (readonly [number, QueueTicket["dependsOn"][number]["state"]])[]) =>
    deps.map(([n, state]) => ({ key: `EX-${n}`, state }));
  const queue = await read(
    ticket("EX-31", { priority: 1, createdAtMs: 1 }),
    ticket("EX-32", { priority: 2, createdAtMs: 2 }),
    ticket("EX-33", { priority: 2, createdAtMs: 3, dependsOn: after([31, "open"], [34, "open"], [40, "closed"]) }),
    ticket("EX-34", { category: "started", createdAtMs: 4 }),
    ticket("EX-1", { priority: 3, createdAtMs: 5 }),
    ticket("EX-35", { createdAtMs: 6, dependsOn: after([33, "open"], [90, "open"]) }),
    ticket("EX-36", { createdAtMs: 7, dependsOn: after([91, "cancelled"], [92, "unknown"]) }),
    ticket("EX-37", { createdAtMs: 8, dependsOn: after([38, "open"]) }),
    ticket("EX-38", { createdAtMs: 9, dependsOn: after([39, "open"]) }),
    ticket("EX-39", { createdAtMs: 10, dependsOn: after([37, "open"]) }),
    ticket("EX-41", { createdAtMs: 11, dependsOn: after([37, "open"]) }),
  );
  assert(queue.ok);
  const assessed = evaluateTicketQueue(queue.value, { local: new Map([["EX-1", "working"]]) });
  assert(assessed.ok);
  const byState = (wanted: string) =>
    assessed.value.candidates.filter(({ state }) => state === wanted).map(({ key }) => key);
  assert.deepEqual(byState("eligible"), ["EX-31", "EX-32"]);
  assert.deepEqual(byState("working"), ["EX-1", "EX-34"]);
  assert.deepEqual(byState("blocked"), ["EX-33", "EX-35", "EX-36", "EX-37", "EX-38", "EX-39", "EX-41"]);
  assert.deepEqual(
    assessed.value.candidates.filter(({ cycle }) => cycle.length > 0).map(({ key, cycle }) => [key, cycle]),
    [
      ["EX-37", ["EX-37", "EX-38", "EX-39"]],
      ["EX-38", ["EX-37", "EX-38", "EX-39"]],
      ["EX-39", ["EX-37", "EX-38", "EX-39"]],
    ],
  );
  assert.deepEqual(assessed.value.selection, { variant: "selected", key: "EX-31" });
});
