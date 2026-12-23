// The command line may import no feature, so only here can its words meet the reasons of the workflow.
import assert from "node:assert/strict";
import { test } from "node:test";
import { reasonText } from "../apps/cli/src/reason-text.ts";
import { END_REASONS } from "../packages/features/pipeline/src/workflows/index.ts";

// Why: the end of an item is often all the owner sees. A bare code would tell them nothing.
test("every reason an item can end with has words for the owner", () => {
  assert.deepEqual(
    END_REASONS.filter((code) => reasonText(code) === code),
    [],
  );
});
