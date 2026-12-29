import { describe, expect, it } from "bun:test";
import { validateWorkStatus } from "@acharapakha/factory-contracts";
import { runTransition } from "../src/index.ts";
import { accept, RUN, T1 } from "./fixtures.ts";

describe("work status", () => {
  // Why: an outstanding approval leaves the run waiting even if the task projection has not caught up.
  it("a committed turn's approval wait round trips through work status", () => {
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
    if (!validateWorkStatus(decoded)) expect.unreachable();
    if (decoded.tasks.variant !== "known") expect.unreachable();
    expect(decoded.tasks.items[0]?.run).toStrictEqual({ runId: RUN, phase: "awaiting_approval" });
  });
});
