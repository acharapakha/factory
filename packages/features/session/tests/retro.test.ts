import assert from "node:assert/strict";
import { test } from "node:test";
import { type RetroItem, retroNumbers, shippedSummary } from "../src/api/index.ts";

const MONDAY = Date.parse("2026-01-05T00:00:00.000Z");
const WEEK = 7 * 24 * 3600 * 1000;
const id = { runId: "run-1", generation: 1, attemptId: "attempt-1", logicalTurnSeq: 1 };
const counts = { newInputTokens: 100, cachedInputTokens: 20, outputTokens: 3 };

/** Times are seconds from Monday. */
const interval = (kind: string, from: number, to: number) => ({
  kind,
  startMs: MONDAY + from * 1000,
  endMs: MONDAY + to * 1000,
  incomplete: false,
  ...id,
});
const summary = (additions: number, truncated = false) =>
  ({ truncated, files: [{ additions }, { additions: 1 }] }) as unknown as RetroItem["summary"];

function item(name: string, more: Partial<RetroItem> & { end?: number | null }): RetroItem {
  const { end = 100, ...rest } = more;
  return {
    projectId: "proj-1" as RetroItem["projectId"],
    itemId: name as RetroItem["itemId"],
    ticket: name,
    status: "delivered",
    endReason: null,
    startMs: MONDAY,
    endMs: end === null ? null : MONDAY + end * 1000,
    timing: { intervals: [], turns: [] },
    attempts: [],
    returns: [],
    joins: 0,
    summary: null,
    ...rest,
  };
}

test("counts a week, and leaves what wasn't recorded out of the sums", () => {
  const week = [
    item("one-again", {
      ticket: "one",
      timing: {
        intervals: [interval("slot", 0, 10), interval("ci_pending", 10, 30), interval("approval", 30, 35)],
        turns: [],
      },
      attempts: [{ counts }, { counts }],
      returns: [{ kind: "sent_back" }, { kind: "review_return" }, { kind: "review_return" }],
      joins: 1,
      summary: summary(40),
    }),
    item("one-first", { ticket: "one", status: "failed", endReason: "spend_limit", end: 50, summary: summary(9) }),
    // One of its attempts never reported, so its tokens are unknown.
    item("two", {
      status: "closed",
      end: 300,
      timing: { intervals: [interval("slot", 0, 4)], turns: [] },
      attempts: [{ counts }, { counts: null }],
      summary: summary(5, true),
    }),
    item("three", { status: "failed", end: 400, attempts: [{ counts }] }),
    item("four", { status: "cancelled", end: 500 }),
    item("before", { end: -1, joins: 5 }),
    item("after", { end: WEEK / 1000, joins: 5 }),
    item("running", { status: "running", end: null, joins: 5 }),
  ];
  assert.deepEqual(retroNumbers(week, MONDAY, MONDAY + WEEK), {
    tickets: 4,
    tries: 5,
    delivered: 2,
    cancelled: 1,
    failed: [
      { reason: "spend_limit", tries: 1 },
      { reason: null, tries: 1 },
    ],
    returns: { sent_back: 1, automatic_return: 0, review_return: 2 },
    joins: 1,
    medianMs: { value: 300_000, tries: 5 },
    waitingMs: {
      owner: { value: 5_000, tries: 1 },
      checks: { value: 20_000, tries: 1 },
      place: { value: 14_000, tries: 2 },
    },
    tokens: { value: 369, tries: 2 },
    addedLines: { value: 41, tries: 1 },
  });
});

test("a joined change counts with its joined commit, until a return replaces that pass", async () => {
  const read = {
    traversalRuns: async () => [{ runId: "run-1", phase: "completed", headRevision: "written" }],
    stageFinal: async () => null,
    delegation: async () => null,
    changeSummary: async (_: string, head: string) => head,
  } as unknown as Parameters<typeof shippedSummary>[0];
  const join = (number: number, headRevision: string) => ({
    request: { traversalId: "ship-1", number },
    result: { variant: "joined", headRevision },
    writerTraversalId: "write-1",
  });
  const joins = [join(2, "joined-again"), join(1, "joined")];
  const shipped = (...passes: string[]) => {
    const route = passes.map((traversalId) => ({ traversalId, stageId: traversalId.replace(/-\d$/, "") }));
    return shippedSummary(read, "one", route, joins);
  };
  assert.equal(await shipped("write-1", "ship-1"), "joined-again");
  assert.equal(await shipped("write-2", "ship-2"), "written");
});

test("without a join, the pass's final commit counts, and else its one writer that wasn't replaced", async () => {
  const run = (runId: string) => ({ runId, phase: "completed", headRevision: runId });
  const shipped = (final: string | null, replaced: string[], ...runs: string[]) => {
    const read = {
      traversalRuns: async (_: string, pass: string) => (pass === "write-1" ? runs : ["reviewed"]).map(run),
      stageFinal: async () => final && { headRevision: final },
      delegation: async (runId: string) => ({ replaced: replaced.includes(runId) }),
      changeSummary: async (_: string, head: string) => head,
    } as unknown as Parameters<typeof shippedSummary>[0];
    const route = [
      { traversalId: "write-1", stageId: "implement" },
      { traversalId: "review-1", stageId: "review" },
    ];
    return shippedSummary(read, "one", route, []);
  };
  assert.equal(await shipped("writer", [], "helper", "writer"), "writer");
  assert.equal(await shipped(null, ["old"], "old", "successor"), "successor");
  assert.equal(await shipped(null, [], "one", "other"), null);
});

test("a period without recorded values gives null, never zero", () => {
  const unknown = { value: null, tries: 0 };
  const numbers = retroNumbers([], MONDAY, MONDAY + WEEK);
  assert.deepEqual(
    [numbers.medianMs, numbers.waitingMs.owner, numbers.tokens, numbers.addedLines],
    [unknown, unknown, unknown, unknown],
  );
});
