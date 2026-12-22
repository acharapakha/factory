import assert from "node:assert/strict";
import { test } from "node:test";
import { validateWorkStatus } from "@acharapakha/factory-contracts";
import { runTransition } from "../src/index.ts";
import { accept, RUN, T1 } from "./fixtures.ts";

// Why: an outstanding approval leaves the run waiting even if the task projection has not caught up.
test("a committed turn's approval wait round trips through work status", () => {
  const { state } = accept(
    runTransition,
    { tag: "in_turn", runId: RUN, turn: T1, attachActive: false },
    { type: "turn_committed", outcome: "approval_requested" },
  );
  const decoded: unknown = JSON.parse(
    JSON.stringify({
      projectId: T1.projectId,
      itemId: "item-1",
      revision: "rev-1",
      status: "running",
      tasks: {
        variant: "known",
        items: [{ assignmentId: T1.assignmentId, state: "unknown", run: { runId: state.runId, phase: state.tag } }],
        omitted: 0,
      },
      openSteers: { variant: "unknown" },
      spend: { variant: "unknown" },
    }),
  );
  assert.ok(validateWorkStatus(decoded));
  assert.equal(decoded.tasks.variant, "known");
  assert.deepEqual(decoded.tasks.items[0]?.run, { runId: RUN, phase: "awaiting_approval" });
});
