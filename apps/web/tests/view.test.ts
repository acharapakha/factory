import assert from "node:assert/strict";
import { test } from "node:test";
import { itemOf, viewOf } from "../src/page/view.ts";
import { sampleBoard } from "./examples.ts";

const NOW = Date.parse("2030-01-01T10:00:00Z");
const LATER = "2030-01-01T11:00:00Z";
const EARLIER = "2030-01-01T09:00:00Z";

test("a stalled start offers cancellation and asks the owner to check the workflow server", () => {
  const board = sampleBoard();
  const [row] = board.items;
  assert.ok(row);
  const status = { ...row.status, status: "received" as const, lastTransitionAt: EARLIER };
  const { card } = itemOf({ ...board, items: [{ ...row, status }] }, status.itemId, NOW);
  assert.equal(card?.way, "end");
  assert.match(card.next ?? "", /may have stopped trying.*workflow is missing.*check the server and namespace/);
});

test("the board offers an explicit decision at the revision whose workflow was missing", () => {
  const board = sampleBoard();
  const [row] = board.items;
  assert.ok(row);
  const progress = { ...row.progress, waitsFor: { kind: "workflow_missing" } };
  const status = { ...row.status, status: "received" as const, revision: "0" };
  const item = itemOf({ ...board, items: [{ ...row, status, progress }] }, status.itemId, NOW);
  assert.match(item.card?.says ?? "", /server and namespace/);
  assert.equal(
    item.cancel,
    'node apps/cli/src/main.ts --project proj-1 cancel item-1 "End item-1 even though its workflows may still run and publish" --revision 0',
  );
});

// Why: copying the command from an old row must not cancel work that has since resumed.
test("the cancel command names the revision of the stopped run's item", () => {
  const board = sampleBoard();
  const [row] = board.items;
  assert.ok(row);
  const progress = { ...row.progress, waitsFor: { kind: "resume" as const } };
  const cancel = (revision: string) => {
    const status = { ...row.status, revision };
    return itemOf({ ...board, items: [{ ...row, status, progress }] }, status.itemId, NOW).cancel;
  };
  assert.equal(cancel("7"), "node apps/cli/src/main.ts --project proj-1 cancel item-1 --revision 7");
  assert.equal(cancel("7; exit"), undefined);
});

// A wait left over from a run says nothing about an item without a type. A paused item has a resume of its own.
test("a paused item offers only to go on, and one without a type offers nothing", () => {
  const board = sampleBoard();
  const [row] = board.items;
  assert.ok(row);
  const progress = { ...row.progress, waitsFor: { kind: "resume" } };
  for (const [status, says, way] of [
    ["paused", "The work is paused.", "resume"],
    ["awaiting_type", "The kind of work is not chosen yet.", undefined],
  ] as const) {
    const items = [{ ...row, status: { ...row.status, status }, progress }];
    const item = itemOf({ ...board, items }, row.status.itemId, NOW);
    assert.deepEqual([item.card?.says, item.card?.way, item.cancel], [says, way, undefined]);
  }
});

// Why: a finished brief waits for the owner, so it must not stand among the work that goes on by itself.
test("a ready research brief needs the owner", () => {
  const board = sampleBoard();
  const [row] = board.items;
  assert.ok(row);
  const task = { assignmentId: "a", state: "done", run: { runId: "r", phase: "completed" } };
  const status = {
    ...row.status,
    status: "running",
    stage: { stageId: "brief", traversalSeq: 1, state: "running" },
    tasks: { variant: "known", items: [task], omitted: 0 },
  } as unknown as typeof row.status;
  const progress = { itemId: row.progress.itemId, projectId: row.progress.projectId, pullRequest: { variant: "none" } };
  const items = [{ ...row, status, progress: progress as typeof row.progress }];
  const { card } = itemOf({ ...board, items, approvals: [] }, status.itemId, NOW);
  assert.deepEqual([card?.state, card?.says, card?.way], ["needs_you", "The research brief is ready.", undefined]);
});

/** The card of a running item in its last stage, with only what the words of a wait are made of. */
function card(kind: "checks" | "code_host", reason?: string, ciWaitUntil?: string) {
  const row = {
    ticket: { key: "EX-1" },
    startedAt: EARLIER,
    status: { itemId: "item-1", status: "running", stage: { stageId: "ship" }, tasks: { variant: "unknown" } },
    progress: { waitsFor: { kind, reason }, pullRequest: { variant: "unknown" } },
    reason: { ciWaitUntil },
  };
  const board = { items: [row], approvals: [] } as unknown as Parameters<typeof viewOf>[0];
  const view = viewOf(board, NOW);
  return [...view.look, ...view.underWay, ...view.unknown][0];
}

// Why: the owner has to see what a change still waits for, and that the wait ends without a merge.
test("a card says which check is missing, and until when the factory waits", () => {
  const waits = "Waiting for the checks on the pull request.";
  for (const [reason, detail] of [
    [undefined, ""],
    ["ci_check_missing:build", " A check that the merge needs has not passed yet: build."],
    ["ci_check_missing", " A check that the merge needs has not passed yet."],
    ["ci_only_skipped", " So far every check was skipped or neutral."],
    ["ci_never_started", " No check has appeared for the commit yet."],
  ] as const) {
    const told = card("checks", reason, LATER);
    assert.deepEqual([told?.state, told?.says], ["waiting", waits + detail]);
    assert.match(
      told?.next ?? "",
      /If they are not green by 2030-01-01 11:00 UTC, nothing is merged and the item ends\./,
    );
  }
  const host = card("code_host", undefined, LATER);
  assert.equal(host?.state, "waiting");
  assert.match(host.next ?? "", /the factory asks again until 2030-01-01 11:00 UTC/);
  assert.equal(
    card("checks", "ci_check_missing:test: unit")?.says,
    `${waits} A check that the merge needs has not passed yet: test: unit.`,
  );
});

test("a failed check and a wait that is over keep their own words", () => {
  const failed = card("checks", "ci_failed:build", LATER);
  assert.equal(failed?.state, "needs_you");
  assert.equal(failed.way, undefined);
  assert.equal(failed.says, "A check on the pull request failed: build.");
  assert.match(failed.next ?? "", /rerun the check.*until 2030-01-01 11:00 UTC.*A new commit needs your approval/);
  const over = card("checks", "ci_failed:build", new Date(NOW).toISOString());
  assert.equal(over?.state, "stuck");
  assert.match(over.says, /was over at 2030-01-01 10:00 UTC\. Nothing newer is recorded\./);
  assert.doesNotMatch(over.next ?? "", /rerun/);
});

// The deadline can pass between polls, before the server clears the wait.
test("every expired check or code host wait is stuck", () => {
  for (const told of [
    card("checks", undefined, EARLIER),
    card("checks", "ci_check_missing:build", EARLIER),
    card("checks", "ci_only_skipped", EARLIER),
    card("checks", "ci_never_started", EARLIER),
    card("code_host", undefined, EARLIER),
  ]) {
    assert.equal(told?.state, "stuck");
    assert.match(told.says, /was over at 2030-01-01 09:00 UTC/);
    assert.match(told.next ?? "", /check that the factory's worker runs/);
  }
});

test("an open approval cannot extend a rerun window", () => {
  const board = sampleBoard();
  const row = board.items[1];
  assert.ok(row);
  const reason = { ...row.reason, ciWaitUntil: EARLIER };
  const progress = { ...row.progress, waitsFor: { kind: "checks", reason: "ci_failed:build" } };
  const answer = { ...board, items: [{ ...row, reason, progress }] };
  const view = viewOf(answer, NOW);
  assert.equal(view.look.length, 0);
  for (const told of [view.approvals[0]?.card, itemOf(answer, row.status.itemId, NOW).card]) {
    assert.equal(told?.state, "stuck");
    assert.match(told.says, /Nothing newer is recorded/);
    assert.doesNotMatch(told.next ?? "", /rerun/);
  }
});

// The tab slept past both the start grace period and the deadline for a check.
test("an old board keeps the attention count and item status at the time of the read", () => {
  const board = sampleBoard({ approvals: [] });
  const [start, ship] = board.items;
  assert.ok(start && ship);
  const status = { ...start.status, status: "received", lastTransitionAt: board.asOf };
  const reason = { ...ship.reason, ciWaitUntil: LATER };
  const progress = { ...ship.progress, waitsFor: { kind: "checks", reason: "ci_failed:build" } };
  const answer = {
    ...board,
    items: [
      { ...start, status },
      { ...ship, reason, progress },
    ],
  };
  const later = Date.parse(LATER);
  const old = viewOf(answer, later, false);
  assert.equal(old.approvals.length + old.look.length, 1);
  assert.equal(old.now, NOW);
  assert.equal(old.underWay[0]?.state, "waiting");
  assert.equal(old.look[0]?.state, "needs_you");
  for (const listed of [old.underWay[0], old.look[0]]) {
    assert.ok(listed);
    const item = itemOf(answer, listed.itemId, later, false);
    assert.equal(item.now, NOW);
    assert.equal(item.card?.says, itemOf(answer, listed.itemId, NOW).card?.says);
    assert.deepEqual(item.card, listed);
  }
  assert.equal(viewOf(answer, later).look.length, 2);
});

/** The card of an item that has ended, with only what the words of an end are made of. */
function endedCard(status: "failed" | "cancelled" | "closed", endReason?: string) {
  const row = {
    ticket: { key: "EX-1" },
    startedAt: EARLIER,
    status: { itemId: "item-1", status },
    progress: { pullRequest: { variant: "unknown" } },
    reason: { endReason },
  };
  const board = { items: [row], approvals: [] } as unknown as Parameters<typeof viewOf>[0];
  const view = viewOf(board, NOW);
  return view.ended[0] ?? view.look[0];
}

// Why: a cancel can leave a merged or half shipped change behind, and the owner has to learn that from the board.
test("a cancelled card says why, as far as a reason is stored", () => {
  assert.match(endedCard("closed", "workflow_end_unproven:op-1")?.says ?? "", /may still run.*op-1/);
  const cases = [
    ["owner_cancelled", "You cancelled it. (owner_cancelled)"],
    ["cancelled_after_merge", "You cancelled it after the change was merged. (cancelled_after_merge)"],
    [
      "cancelled_with_ship_operation_in_progress",
      "You cancelled it while it was shipping. Check the repository. (cancelled_with_ship_operation_in_progress)",
    ],
    [undefined, "The reason is unknown."],
  ] as const;
  for (const [reason, says] of cases) {
    const told = endedCard("cancelled", reason);
    assert.deepEqual([told?.state, told?.says], ["cancelled", `Cancelled. ${says}`]);
  }
});

test("only today's failures stand with tickets that need the owner, until local midnight", () => {
  const board = sampleBoard({ approvals: [] });
  const [row, start] = board.items;
  assert.ok(row && start);
  const at = new Date(2030, 0, 1, 23, 59, 59);
  const status = { ...row.status, status: "failed" as const, lastTransitionAt: at.toISOString() };
  // A start can fail before the first transition is recorded.
  const { lastTransitionAt, ...intake } = start.status;
  const failedStart = { ...start, startedAt: at.toISOString(), status: { ...intake, status: "failed" as const } };
  const failed = { ...board, items: [{ ...row, status }, failedStart] };
  const today = viewOf(failed, at.getTime());
  assert.deepEqual(
    today.look.map((card) => card.itemId),
    [status.itemId, intake.itemId],
  );
  assert.equal(today.ended.length, 0);
  const tomorrow = viewOf(failed, at.getTime() + 1000);
  assert.equal(tomorrow.look.length, 0);
  assert.deepEqual(
    tomorrow.ended.map((card) => card.at),
    [at.toISOString(), at.toISOString()],
  );
});

test("a failed card says why, or that the reason is unknown", () => {
  assert.equal(endedCard("failed", "ci_failed")?.says, "Failed. CI failed. Nothing was merged. (ci_failed)");
  assert.equal(endedCard("failed")?.says, "Failed. The reason is unknown.");
});

// Why: an old list or an incomplete inbox cannot rule out a request, even on an otherwise ordinary run.
test("only a fresh, complete answer says that nobody is needed", () => {
  const board = sampleBoard({ approvals: [] });
  assert.match(itemOf(board, "item-1", NOW).card?.next ?? "", /Nobody has to do anything now/);
  assert.equal(itemOf(board, "item-1", NOW, false).card?.next, undefined);
  const partial = { ...board, allApprovals: false };
  assert.doesNotMatch(itemOf(partial, "item-1", NOW).card?.next ?? "", /Nobody/);
  assert.equal(itemOf(partial, "item-2", NOW).card?.state, "unknown");
  for (const answer of [partial, sampleBoard({ approvals: null })]) {
    const ship = viewOf(answer, NOW).unknown.find(({ itemId }) => itemId === "item-2");
    assert.equal(ship?.note, "The change may wait for your approval. The inbox can't be read in full.");
  }
  const pending = itemOf(sampleBoard({ allApprovals: false }), "item-2", NOW);
  assert.equal(pending.card?.says, "The change is ready and waits for an approval.");
  assert.equal(pending.cancel, undefined);
});

// Why: the merge can be visible before the last wait is cleared. Neither rerunning nor cancelling can undo it.
test("a merged change takes precedence over an old failed check", () => {
  const board = sampleBoard();
  const [row] = board.items;
  assert.ok(row);
  const progress = {
    ...row.progress,
    waitsFor: { kind: "checks", reason: "ci_failed:build" },
    pullRequest: { variant: "known" as const, repository: "owner/repo", number: 1, mergeRevision: "revision" },
  };
  const item = itemOf({ ...board, items: [{ ...row, progress }] }, row.status.itemId, NOW);
  assert.equal(item.card?.says, "The change is merged.");
  assert.equal(item.cancel, undefined);
});
