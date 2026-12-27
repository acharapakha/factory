// The command line may import no feature, so only here can its words meet the reasons of the workflow.
import assert from "node:assert/strict";
import { test } from "node:test";
import { reasonText } from "../apps/cli/src/reason-text.ts";
import { END_REASONS } from "../packages/features/pipeline/src/workflows/index.ts";
import {
  GONE_WHILE_SHIPPING,
  WORKFLOW_GONE,
  WORKFLOW_MISSING,
} from "../packages/platform-db/src/repositories/lost-items.ts";

// Why: the end of an item is often all the owner sees. A bare code would tell them nothing.
test("every reason an item can end with has words for the owner", () => {
  assert.deepEqual(
    END_REASONS.filter((code) => reasonText(code) === code),
    [],
  );
});

// Why: these come from the relay when no workflow is left, so the list above does not hold them.
test("the end of an item without a workflow has words, and names the operation that was sent", () => {
  assert.notEqual(reasonText(WORKFLOW_GONE), WORKFLOW_GONE);
  assert.match(reasonText(WORKFLOW_MISSING), /cancel again.*seven days.*last start attempt/);
  assert.match(reasonText(`${GONE_WHILE_SHIPPING}:operation-1`), /may be merged.*operation-1/);
});

// Why: each of these asks something else of the owner, and only the detail tells them apart.
test("a program that doesn't fit gets the advice for what was seen", () => {
  for (const [detail, advice] of [
    ["frame_after_result", /Update the factory/],
    ["hook_ran", /Setting sources/],
    ["host_tool_answered", /Start the factory again/],
  ] as const)
    assert.match(reasonText(`program_mismatch:${detail}`), advice);
});
