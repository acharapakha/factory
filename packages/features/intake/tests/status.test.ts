import assert from "node:assert/strict";
import { test } from "node:test";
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

for (const status of [null, ...(Object.keys(states) as ItemState[])]) {
  test(`tracker status for ${status ?? "an admission"} with and without a merge`, () => {
    const [before, after] = status === null ? ["started", "started"] : states[status];
    for (const unsettledMerge of [false, true]) {
      assert.equal(desired({ status, accepted: true, unsettledMerge }), after);
      assert.equal(
        desired({ status, accepted: false, unsettledMerge }),
        unsettledMerge && before === "unstarted" ? null : before,
      );
    }
  });
}
