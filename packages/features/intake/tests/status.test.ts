import { describe, expect, it } from "bun:test";
import type { ItemState } from "@acharapakha/factory-contracts";
import type { WorkflowStateInfo } from "@acharapakha/factory-ports/work-source";
import { desired, trackerTarget } from "../src/api/index.ts";

const states = {
  received: ["started", "started"],
  triaging: ["started", "started"],
  ready: ["started", "started"],
  awaiting_type: ["started", "started"],
  running: ["started", "started"],
  paused: ["started", "started"],
  parked_migration: ["started", "started"],
  parked_runtime: ["started", "started"],
  stopping: ["pause", "pause"],
  delivered: [null, "completed"],
  failed: ["unstarted", null],
  closed: [null, "completed"],
  cancelled: ["unstarted", null],
} as const satisfies Record<ItemState, readonly [ReturnType<typeof desired>, ReturnType<typeof desired>]>;

it("keeps the owner's ticket in progress even after ordinary cancellation", () => {
  for (const status of ["cancelled", "failed"] as const)
    expect(desired({ status, takenOver: true, accepted: false, unsettledMerge: false })).toBe("started");
});

it("reconciles an owner's manual completion after takeover", () => {
  expect(
    desired({
      status: "cancelled",
      takenOver: true,
      ownerCompleted: true,
      accepted: false,
      unsettledMerge: false,
    }),
  ).toBe("completed");
});

it("completes a delivered report unless a person took it over", () => {
  const report = { accepted: false, deliveredReport: true, unsettledMerge: false };
  for (const status of ["delivered", "closed"] as const) {
    expect(desired({ status, ...report })).toBe("completed");
    expect(desired({ status, takenOver: true, ...report })).toBe("started");
  }
});

describe("status", () => {
  for (const status of [null, ...(Object.keys(states) as ItemState[])]) {
    it(`tracker status for ${status ?? "an admission"} with and without a merge`, () => {
      const [before, after] = status === null ? ["started", "started"] : states[status];
      for (const unsettledMerge of [false, true]) {
        expect<unknown>(desired({ status, accepted: true, unsettledMerge })).toBe(after);
        expect<unknown>(desired({ status, accepted: false, unsettledMerge })).toBe(
          unsettledMerge && before === "unstarted" ? null : before,
        );
      }
    });
  }
});

describe("tracker status targets", () => {
  const state = (id: string, name: string, category: WorkflowStateInfo["category"]): WorkflowStateInfo => ({
    id,
    name,
    category,
    teamId: "team",
  });
  const active = state("working", "Doing", "started");
  const open = state("open", "To Do", "unstarted");
  const done = state("done", "Done", "completed");

  // Why: each write chooses only among valid states of the wanted kind in the ticket's team.
  it.each([
    [
      "known name among alternatives",
      "started",
      [open, active, state("progress", "In  Progress", "started"), done],
      "progress",
    ],
    ["renamed single state", "started", [open, active, done], "working"],
    ["several renamed states", "started", [active, state("building", "Building", "started")], null],
    [
      "no valid state",
      "started",
      [
        open,
        done,
        state("wrong-kind", "In Progress", "unstarted"),
        state("", "Invalid", "started"),
        { ...active, teamId: "elsewhere" },
      ],
      undefined,
    ],
    ["another step's name is missing", "completed", [open, done], "done"],
    ["known name has the wrong kind", "started", [active, state("wrong-kind", "In Progress", "unstarted")], "working"],
    [
      "known name occurs twice",
      "started",
      [state("first", "In Progress", "started"), state("second", "In Progress", "started")],
      null,
    ],
  ] as const)("%s", (_label, desired, states, target) => {
    expect(trackerTarget("team", states, desired)).toBe(target);
  });
});
