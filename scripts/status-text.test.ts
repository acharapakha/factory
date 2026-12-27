import assert from "node:assert/strict";
import { test } from "node:test";
import { workText } from "../apps/cli/src/status-text.ts";
import { statusFacts } from "./apple-words.ts";

const now = Date.parse("2030-01-02T12:00:00Z");

// Why: a stopped run needs both commands, even when another agent is still working.
test("status puts a stopped run first and names the project in both commands", () => {
  const facts = statusFacts({
    status: "running",
    lastChange: "2030-01-02T11:55:00Z",
    stage: "implement",
    tasks: [
      { state: "running", phase: "in_turn" },
      { state: "unknown", phase: "stopped" },
    ],
    openApprovals: 0,
  });
  assert.equal(
    workText({ ...facts, project: "project" }, now),
    [
      "The agent's run on the change was stopped. It doesn't go on by itself.",
      "Next: somebody has to let it go on or end the item. If the agent hadn't finished this step, it starts the step again and its work so far is lost.",
      "  Let it go on: node apps/cli/src/main.ts --project project resume item",
      "  End the item now: node apps/cli/src/main.ts --project project cancel item --revision 1",
      "Last change: 2030-01-02 11:55 UTC, 5 min ago",
      "Pull request: None yet",
      "Item: item",
    ].join("\n"),
  );
});

// Why: on an older server the deadline alone distinguishes waiting from a worker that may have stopped.
test("status changes at the exact deadline even without a progress read", () => {
  const facts = statusFacts({ status: "running", waitUntil: "2030-01-02T12:00:00Z", openApprovals: 0 });
  const waiting = { ...facts, progress: {} };
  const lines = (at: number) => workText(waiting, at).split("\n").slice(0, 2);
  assert.deepEqual(lines(now - 1), [
    "Shipping: waiting for the checks or for the code host.",
    "Next: the change is merged when the checks are green. Nobody has to do anything now. If they are not green by 2030-01-02 12:00 UTC, nothing is merged and the item ends.",
  ]);
  assert.deepEqual(lines(now), [
    "The time to wait for the checks or for the code host was over at 2030-01-02 12:00 UTC. Nothing newer is recorded.",
    "Next: the item ends by itself. If it doesn't, somebody has to check that the factory's worker runs.",
  ]);
});
