import assert from "node:assert/strict";
import { test } from "node:test";
import { setup } from "./terminal-fixture.ts";

const minutes = (count: number) => count * 60_000;
const timing = {
  projectId: "proj-1",
  itemId: "item-1",
  startedAt: "2026-01-02T03:00:00.000Z",
  endedAt: "2026-01-02T03:42:00.000Z",
  status: "delivered",
  totalMs: minutes(42),
  buckets: [
    { kind: "slot", ms: minutes(1) },
    { kind: "preparation", ms: minutes(2) },
    { kind: "model", ms: minutes(20) },
    { kind: "tool", ms: minutes(9) },
    { kind: "other", ms: minutes(10) },
  ],
  toolCalls: 3,
  coverage: "partial",
  gaps: ["missing_sample"],
};

async function status(t: Parameters<typeof setup>[0], answer: Parameters<typeof setup>[3]) {
  const { run } = await setup(t, "closed", undefined, answer);
  const text = await run("status", "item-1");
  assert.equal(text.status, 0, text.stderr);
  const json = await run("status", "item-1", "--json");
  assert.equal(json.status, 0, json.stderr);
  return { text: text.stdout, data: JSON.parse(json.stdout) };
}

const told = (lines: readonly string[]) => `\n${lines.join("\n")}\n`;

test("status says where the time of a ticket went", async (t) => {
  const { text, data } = await status(t, timing);
  const expected = told([
    "Time: 42 min",
    "  Waiting for a free place: 1 min",
    "  Preparing: 2 min",
    "  Agent: about 20 min",
    "  Its tools: 9 min",
    "  Waiting for you: Not measured",
    "  Checks: Not measured",
    "  Everything else: 10 min",
    "Some of the time could not be assigned, because not every step was recorded.",
  ]);
  assert.ok(text.includes(expected), text);
  assert.deepEqual(data.timing, timing);
});

test("a measured zero is none, and a kind that this program doesn't know is everything else", async (t) => {
  const { text } = await status(t, {
    ...timing,
    endedAt: null,
    status: "running",
    buckets: [
      { kind: "slot", ms: 0 },
      { kind: "approval", ms: 30_000 },
      { kind: "review_queue", ms: minutes(32) },
      { kind: "other", ms: minutes(10) - 30_000 },
    ],
    gaps: [],
  });
  assert.match(text, /^Time so far: 42 min\n {2}Waiting for a free place: None\n {2}Preparing: Not measured$/m);
  assert.match(text, /^ {2}Agent: Not measured$/m);
  assert.match(text, /^ {2}Waiting for you: less than a minute$/m);
  assert.match(text, /^ {2}Everything else: 41 min$/m);
  assert.doesNotMatch(text, /could not be assigned/);
});

test("status names an end that was never recorded and a division that wasn't measured", async (t) => {
  const unended = { ...timing, endedAt: null, totalMs: null };
  const buckets = [...timing.buckets.slice(0, -1), { kind: "other", ms: null }];
  const { text } = await status(t, { ...unended, buckets });
  assert.match(text, /^Time: Unknown\. The end was not recorded\.$/m);
  assert.match(text, /^ {2}Everything else: Unknown$/m);

  const none = { ...timing, buckets: [{ kind: "other", ms: minutes(42) }], toolCalls: 0, coverage: "none" };
  const undivided = (await status(t, none)).text;
  assert.ok(undivided.includes(told(["Time: 42 min", "How it divides was not recorded."])), undivided);
  assert.doesNotMatch(undivided, /Not measured|Everything else|could not be assigned/);
});

test("without the read, after a refusal or a lost connection the rest of status stands", async (t) => {
  const old = await status(t, undefined);
  assert.doesNotMatch(old.text, /^Time/m);
  assert.equal(old.data.timing, null);
  for (const answer of [null, "lost"] as const) {
    const read = await status(t, answer);
    assert.equal(read.text.replace(/\d+ days/g, ""), old.text.replace(/\d+ days/g, ""));
    assert.deepEqual(read.data, old.data);
  }
});
