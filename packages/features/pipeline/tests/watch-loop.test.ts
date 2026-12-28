import assert from "node:assert/strict";
import { test } from "node:test";
import type { PrObservation } from "@acharapakha/factory-contracts";
import type { ItemId, ProjectId } from "@acharapakha/factory-contracts/kernel";
import { watch as prWatching } from "../src/workflows/index.ts";

const { PR_WATCH, watchPr } = prWatching;
type PrWatch = prWatching.PrWatch;
type WatchHost = prWatching.WatchHost;

const [ours, theirs] = ["a".repeat(40), "b".repeat(40)];
type Open = Extract<Extract<PrObservation, { variant: "observed" }>["status"], { variant: "open" }>;
const good: Open = {
  variant: "open",
  mergeability: "mergeable",
  review: "enough",
  checks: "passed",
  baseRevision: theirs,
  requiresUpToDate: true,
  route: "direct",
};
const pr = (status: object, change: object = {}) =>
  ({
    variant: "observed",
    observationId: "set by the look",
    observedAt: "2026-01-01T00:00:00.000Z",
    operationId: "operation",
    prNumber: 7,
    publishedRevision: ours,
    headRevision: ours,
    baseBranch: "main",
    targetBranch: "main",
    status,
    ...change,
  }) as PrObservation;
const open = (change: Partial<Open> = {}) => pr({ ...good, ...change });
const missing = open({ review: "missing" });
const merged = pr({ variant: "merged", mergedRevision: theirs });
const unreadable: PrObservation = { variant: "unavailable", reason: "host_unreadable" };

/** Shows the looks one after the other, the last one for ever, and writes down what the watch does between them. */
function watching(looks: (PrObservation | null)[], places: boolean[] = [], leaves: boolean[] = []) {
  const watch: PrWatch = {
    projectId: "project" as ProjectId,
    itemId: "item" as ItemId,
    traversalId: "pass",
    stageId: "ship",
    operationKey: "publication",
    looks: 0,
  };
  const log: string[] = [];
  let count = 0;
  let left = false;
  const host: WatchHost = {
    look: async () => {
      log.push("look");
      count += 1;
      const seen = (looks.length > 1 ? looks.shift() : looks[0]) ?? null;
      return seen?.variant === "observed" ? { ...seen, observationId: `seen-${count}` } : seen;
    },
    leave: async () => {
      // Only what changes something is written down.
      if (left) return true;
      left = leaves.shift() ?? true;
      log.push(left ? "leave" : "stay");
      return left;
    },
    comeBack: async () => {
      const back = places.shift() ?? true;
      left = false;
      log.push(back ? "back" : "full");
      return back;
    },
    show: async (reason) => void log.push(reason),
    running: async () => {},
    rest: async (ms) => void log.push(`${ms / 60_000}m`),
  };
  return { watch, log, host, end: () => watchPr(watch, host) };
}

// Why: a project that needs nobody outside must merge as it did before, also while checks run or rules are hidden.
test("without anybody outside the first look goes on to the merge", async () => {
  for (const first of [
    open(),
    open({ checks: "running" }),
    open({ checks: "failed" }),
    open({ mergeability: "conflict" }),
    open({ review: "unknown", route: "unknown" }),
  ]) {
    const { log, end } = watching([first]);
    assert.deepEqual(await end(), { step: "merge" });
    assert.deepEqual(log, ["look"]);
  }
});

// Why: the merge sends something, so the ticket must hold a place again. Each try uses what was seen just before it.
test("a review that comes later leads to the merge, with a place again", async () => {
  const { watch, log, end } = watching([missing, missing, open()], [false, true]);
  assert.deepEqual(await end(), { step: "merge" });
  assert.deepEqual(log, [
    ...["look", "review", "leave", "5m", "look", "5m"],
    ...["look", "full", "place", "5m", "look", "back", "look"],
  ]);
  assert.equal(watch.away, undefined);
});

// Why: the project can be full for hours. Somebody can merge the pull request meanwhile.
test("what happens during the wait for a place counts", async () => {
  for (const places of [[false], [true]])
    assert.deepEqual(await watching([missing, open(), merged], places).end(), {
      step: "accept",
      observationId: "seen-3",
    });
});

// Why: a request for a place holds back new starts. It must not stay when people are needed again.
test("a request for a place is taken back when the pull request must wait for people again", async () => {
  const { log, end } = watching([missing, open(), missing, missing, open()], [false, true], [true, false, true]);
  assert.deepEqual(await end(), { step: "merge" });
  assert.deepEqual(log, [
    ...["look", "review", "leave", "5m", "look", "full", "place", "5m"],
    ...["look", "review", "stay", "5m", "look", "leave", "5m", "look", "back", "look"],
  ]);
});

// Why: a place can come together with a withdrawn approval. What was seen before it must not lead on.
test("a review withdrawn before the place came back is waited for again", async () => {
  const { log, end } = watching([missing, open(), missing, pr({ variant: "closed" })]);
  assert.deepEqual(await end(), { step: "stop", reason: "pr_closed" });
  assert.deepEqual(log, ["look", "review", "leave", "5m", "look", "back", "look", "leave", "5m", "look"]);
});

// Why: nothing is sent any more after a merge, a closure or a foreign change, so a full project can't hold the end back.
test("what somebody outside did ends the watch without a place", async () => {
  for (const [seen, end] of [
    [pr({ variant: "merged", mergedRevision: theirs }), { step: "accept", observationId: "seen-2" }],
    [
      pr({ variant: "merged", mergedRevision: theirs }, { headRevision: theirs }),
      { step: "stop", reason: "pr_merged_other_commit" },
    ],
    [pr({ variant: "closed" }), { step: "stop", reason: "pr_closed" }],
    [pr(good, { headRevision: theirs }), { step: "stop", reason: "pr_pushed_by_other" }],
    [pr(good, { targetBranch: "side" }), { step: "stop", reason: "pr_target_changed" }],
    [
      pr({ variant: "merged", mergedRevision: theirs }, { targetBranch: "side" }),
      { step: "stop", reason: "pr_target_changed" },
    ],
  ] as const) {
    const watched = watching([missing, seen], [false]);
    assert.deepEqual(await watched.end(), end);
    assert.ok(!watched.log.includes("full"));
  }
});

// Why: once people are asked, a conflict or a red check would otherwise stay unnoticed until they approve.
test("a conflict and a failed check go back to work while people are waited for", async () => {
  for (const [change, end] of [
    [{ mergeability: "conflict" }, { step: "join" }],
    [{ mergeability: "behind" }, { step: "join" }],
    [{ checks: "failed" }, { step: "return", observationId: "seen-3" }],
  ] as const) {
    const { log, end: ended } = watching([missing, open({ review: "missing", ...change })]);
    assert.deepEqual(await ended(), end);
    assert.deepEqual(log.slice(-2), ["back", "look"]);
  }
});

// Why: where only others may merge, a complete pull request still isn't the factory's to merge.
test("an external merge is only waited for", async () => {
  const { log, end } = watching([open({ route: "external" }), pr({ variant: "merged", mergedRevision: theirs })]);
  assert.deepEqual(await end(), { step: "accept", observationId: "seen-2" });
  assert.deepEqual(log, ["look", "outside", "leave", "5m", "look"]);
});

// Why: an outage of the host or a lost login says nothing about the change, and it can last for days.
test("a host that can't be read ends nothing and holds nobody up", async () => {
  const { log, end } = watching([null, unreadable, { variant: "unavailable", reason: "access_withdrawn" }, open()]);
  assert.deepEqual(await end(), { step: "merge" });
  assert.deepEqual(log, [
    ...["look", "host_unreadable", "leave", "5m", "look", "5m"],
    ...["look", "access_withdrawn", "5m", "look", "back", "look"],
  ]);
});

// Why: people were needed once. Facts that can't be read any more don't show that they have answered.
test("an unknown fact never ends a wait for people", async () => {
  const unknown = [
    { review: "unknown" },
    { checks: "unknown" },
    { route: "unknown" },
    { mergeability: "blocked" },
    { requiresUpToDate: "unknown" },
    { baseRevision: null },
  ] as const;
  const { log, end } = watching([missing, ...unknown.map((change) => open(change)), open()]);
  assert.deepEqual(await end(), { step: "merge" });
  assert.equal(log.filter((entry) => entry === "back").length, 1);
  assert.equal(log.filter((entry) => entry === "look").length, unknown.length + 3);
});

// Why: the turn can still be settling at the first try. A refusal must not make the ticket keep its place for weeks.
test("a refused departure is tried again at the next look", async () => {
  const { log, end } = watching([missing, missing, open()], [], [false, true]);
  await end();
  assert.deepEqual(log, ["look", "review", "stay", "5m", "look", "leave", "5m", "look", "back", "look"]);
});

// Why: a new run of the workflow and newer code get only this value. Nothing may start over, be forgotten or come sooner.
test("a watch that continues at every rest does the same as one that never does", async () => {
  const looks = () => [missing, unreadable, open({ review: "unknown" }), open(), missing, open()];
  const whole = watching(looks(), [false, true]);
  const end = await whole.end();
  const parts = watching(looks(), [false, true]);
  const rest = parts.host.rest;
  parts.host.rest = async (ms) => {
    await rest(ms);
    throw new Error("continue");
  };
  let stored: PrWatch = parts.watch;
  let last: unknown;
  for (let runs = 0; last === undefined && runs < 10; runs += 1) {
    stored = JSON.parse(JSON.stringify(stored));
    last = await watchPr(stored, parts.host).catch((error: Error) => assert.equal(error.message, "continue"));
  }
  assert.deepEqual(last, end);
  assert.deepEqual(parts.log, whole.log);
  assert.deepEqual(stored, JSON.parse(JSON.stringify(whole.watch)));
});

// Why: a cancel or a withdrawn runtime must end the watch wherever it is, and nothing may be asked or sent after it.
test("what ends the workflow ends the watch at once", async () => {
  for (const [at, times] of [
    ["running", 1],
    ["running", 2],
    ["look", 1],
    ["show", 1],
    ["leave", 1],
    ["rest", 1],
    ["comeBack", 1],
  ] as const) {
    const { log, host, end } = watching([missing, open()]);
    const call: (...args: never[]) => Promise<unknown> = host[at];
    let calls = 0;
    let after = 0;
    Object.assign(host, {
      [at]: async (...args: never[]) => {
        if (++calls < times) return call(...args);
        after = log.length;
        throw new Error("over");
      },
    });
    await assert.rejects(end(), { message: "over" });
    assert.equal(calls, times);
    assert.equal(log.length, after);
  }
});

// Why: nobody may ever answer. A wait without an end would keep the ticket and its copy for good.
test("the watch gives up right after its last look", async () => {
  const { watch, log, end } = watching([missing]);
  watch.looks = PR_WATCH.maxLooks - 1;
  assert.deepEqual(await end(), { step: "stop", reason: "pr_watch_exhausted" });
  assert.deepEqual(log, ["look", "review"]);
  // No look is left that could use a place.
  const late = watching([open()]);
  Object.assign(late.watch, { looks: PR_WATCH.maxLooks - 1, waits: true, away: true });
  assert.deepEqual(await late.end(), { step: "stop", reason: "pr_watch_exhausted" });
  assert.deepEqual(late.log, ["look"]);
});
