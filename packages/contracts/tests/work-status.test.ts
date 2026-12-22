import assert from "node:assert/strict";
import { test } from "node:test";
import waiting from "../fixtures/valid/work/WorkStatus/waiting.json" with { type: "json" };
import { validateContract } from "../src/index.ts";

const valid = (value: unknown) => validateContract("urn:factory:work:WorkStatus:1", value).ok;
const snapshot = waiting.value;
const { tasks, openSteers, spend } = snapshot;
const task = tasks.items[0];
assert.ok(task);

// Why: unknown coverage must never read as no work left, and only visible rows can be counted.
test("unknown sections carry no counts and known sections require bounded rows and omissions", () => {
  const unknown = { variant: "unknown" };
  assert.ok(valid({ projectId: "proj-1", itemId: "item-1", status: "unknown", tasks: unknown, openSteers: unknown }));
  assert.ok(valid(snapshot));
  for (const section of ["tasks", "openSteers"]) {
    for (const value of [
      { ...unknown, omitted: 0 },
      { variant: "known", items: [] },
      { ...tasks, items: [], omitted: -1 },
    ])
      assert.ok(!valid({ ...snapshot, [section]: value }));
  }
  const items = Array.from({ length: 201 }, (_, i) => ({ assignmentId: `task-${i}`, state: "pending" }));
  assert.ok(valid({ ...snapshot, tasks: { ...tasks, items: items.slice(1) } }));
  assert.ok(!valid({ ...snapshot, tasks: { ...tasks, items } }));
});

// Why: a summary must not smuggle message bodies, guessed phases or unmeasured costs into a reader's view.
test("a status keeps one item's typed metadata and measured totals only", () => {
  assert.ok(valid(snapshot));
  for (const override of [
    { status: "done" },
    { lastTransition: { ...snapshot.lastTransition, itemId: "other" } },
    { stage: { ...snapshot.stage, state: "finished" } },
    { tasks: { ...tasks, items: [{ ...task, state: "waiting" }] } },
    { tasks: { ...tasks, items: [{ ...task, run: { runId: "run-1", phase: "busy" } }] } },
    { tasks: { ...tasks, items: [task, { ...task, state: "running" }] } },
    { openSteers: { ...openSteers, items: [{ ...openSteers.items[0], text: "private" }] } },
    { openSteers: { ...openSteers, items: [{ messageId: "msg-1", createdAt: "2026-01-02" }] } },
    { spend: { ...spend, totalsByCurrency: [] } },
    { spend: { ...spend, totalsByCurrency: [{ ...spend.totalsByCurrency[0], measurementQuality: "estimated" }] } },
  ])
    assert.ok(!valid({ ...snapshot, ...override }), JSON.stringify(override));
});
