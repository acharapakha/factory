import { describe, expect, it } from "bun:test";
import type { ItemState } from "@acharapakha/factory-contracts";
import { desired } from "../src/api/index.ts";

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
