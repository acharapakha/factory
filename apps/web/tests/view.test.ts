import assert from "node:assert/strict";
import { test } from "node:test";
import { clock, itemOf, viewOf } from "../src/page/view.ts";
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
  assert.match(card.says, /may have stopped trying.*workflow is missing.*check the server and namespace/);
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
  const green = ` If they are not green by ${clock(LATER)}, nothing is merged and the item ends.`;
  const lasts = ` If this lasts until ${clock(LATER)}, nothing is merged and the item ends.`;
  const waits = "Waits for the checks on the pull request.";
  const cases = [
    ["checks", undefined, `${waits}${green}`],
    ["checks", "ci_check_missing:build", `${waits} A check that the merge needs has not passed yet: build.${green}`],
    ["checks", "ci_check_missing", `${waits} A check that the merge needs has not passed yet.${green}`],
    ["checks", "ci_only_skipped", `${waits} So far every check was skipped or neutral.${green}`],
    ["checks", "ci_never_started", `No check has appeared on the pull request yet.${green}`],
    ["code_host", undefined, `The code host can't be read at the moment. The factory asks again.${lasts}`],
  ] as const;
  for (const [kind, reason, says] of cases) {
    const told = card(kind, reason, LATER);
    assert.deepEqual([told?.state, told?.says], ["waiting", says]);
  }
  assert.equal(
    card("checks", "ci_check_missing:test: unit")?.says,
    `${waits} A check that the merge needs has not passed yet: test: unit.`,
  );
});

test("a failed check and a wait that is over keep their own words", () => {
  const failed = card("checks", "ci_failed:build", LATER);
  assert.deepEqual(
    [failed?.state, failed?.says],
    [
      "needs_you",
      `A check failed: build. You can rerun it at the code host by ${clock(LATER)}. If it still fails, the factory may send the change back to the agent. A new commit needs your approval.`,
    ],
  );
  const over = card("checks", "ci_failed:build", EARLIER);
  assert.equal(over?.state, "stuck");
  assert.match(over?.says ?? "", /^The time to wait for the checks is over, and nothing newer is recorded\. /);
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
    [undefined, ""],
  ] as const;
  for (const [reason, says] of cases) {
    const told = endedCard("cancelled", reason);
    assert.deepEqual([told?.state, told?.says], ["cancelled", says]);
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
  assert.equal(endedCard("failed", "ci_failed")?.says, "CI failed. Nothing was merged. (ci_failed)");
  assert.equal(endedCard("failed")?.says, "The reason is unknown.");
});
