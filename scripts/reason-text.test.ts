// The command line may import no feature, so only here can its words meet the reasons of the workflow.
import assert from "node:assert/strict";
import { test } from "node:test";
import { missingWorkflowCommand } from "../apps/cli/src/program.ts";
import { reasonText } from "../apps/cli/src/reason-text.ts";
import { commandFor } from "../apps/web/src/page/commands.ts";
import { reasonText as boardReasonText } from "../apps/web/src/page/reason-text.ts";
import { END_REASONS } from "../packages/features/pipeline/src/workflows/index.ts";
import { WORK_TYPE_MISMATCH } from "../packages/platform-db/src/repositories/intakes.ts";
import {
  acceptMissingReason,
  GONE_WHILE_SHIPPING,
  WORKFLOW_END_UNPROVEN,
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

test("the owner sees both reasons automatic provider switching can stop", () => {
  const words = reasonText("run_needs_another_provider");
  assert.match(words, /no other provider could take over.*or.*limit.*automatic switches/i);
  assert.equal(boardReasonText("run_needs_another_provider"), words);
});

// A later pass may already have updated the pull request before the target branch moved.
test("a move after a push tells the owner to review the pull request", () => {
  const words = reasonText("base_moved_after_push");
  assert.match(
    words,
    /moved after a push\. Nothing was merged\. Review the pull request before starting the ticket again\./,
  );
  assert.equal(boardReasonText("base_moved_after_push"), words);
});

// Why: the owner needs to know which part of the run the factory could not check.
test("a journal outage explains the missing end of the last turn", () => {
  const words = reasonText("journal_unread");
  assert.match(words, /five minutes.*could not read.*last turn/i);
  assert.equal(boardReasonText("journal_unread"), words);
});

// Why: these come from the relay when no workflow is left, so the list above does not hold them.
test("the end of an item without a workflow has words, and names the operation that was sent", () => {
  assert.notEqual(reasonText(WORKFLOW_GONE), WORKFLOW_GONE);
  assert.match(reasonText(WORKFLOW_MISSING), /server and namespace.*may still run/);
  const expected = `node apps/cli/src/main.ts --project p cancel i "${acceptMissingReason("i")}" --revision 2`;
  assert.equal(missingWorkflowCommand("p", "i", "2"), expected);
  assert.equal(commandFor("p", "cancel", "i", "2", true), expected);
  assert.match(reasonText(`${WORKFLOW_END_UNPROVEN}:operation-1`), /may still.*repository.*operation-1/);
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

// Why: the owner can still finish open work while new starts are closed.
test("a drain refusal explains what can continue on both clients", () => {
  const words = reasonText("admission_draining");
  assert.match(words, /New starts are closed.*this project.*Existing work continues/);
  assert.equal(boardReasonText("admission_draining"), words);
});

// Why: a refused work-type selection must explain why the start was declined and name any open item under another type.
test("every work-type refusal has words for the owner", () => {
  for (const code of ["review_weakened", "unsupported_work_type"]) assert.notEqual(reasonText(code), code);
  assert.match(reasonText(`${WORK_TYPE_MISMATCH}:item-1`), /another work type.*item-1/);
  const releaseMismatch = reasonText("work_type_release_mismatch");
  assert.match(
    releaseMismatch,
    /open ticket finish or cancel it.*pnpm factory:up again.*activate the installed version/,
  );
  assert.doesNotMatch(releaseMismatch, /selected work type/);
  assert.equal(boardReasonText("work_type_release_mismatch"), releaseMismatch);
});
