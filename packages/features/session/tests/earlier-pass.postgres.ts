// Where a stage that is worked on again finds its earlier change. Run by packages/platform-db/tests/postgres.sh.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readTogether } from "@acharapakha/factory-platform-db";
import { openProject, startRun } from "@acharapakha/factory-platform-db/live-run";

// Why: the item's route forgets a pass once its stage is entered again. A lookup that went by the route found nothing,
// so the agent got an empty start and the owner's correction had no change to correct.
test("a later pass finds the last change that its assignment finished", async (t) => {
  const s = await openProject(t);
  const pass = async (name: string, assignment = "build") => {
    const run = await startRun(s, name, { assignment, item: "returned" });
    const { itemId, runId } = run;
    return {
      earlier: () => readTogether(s.context, (read) => read.earlierPass(itemId, assignment, `traversal-${name}`)),
      async end(tag: string, head: string | null) {
        await s.asOwner("update public.turns set reserved=false where run_id=$1", [runId]);
        await s.asOwner(
          "update public.run_fences set run_state=jsonb_set(run_state,'{tag}',to_jsonb($2::text)) where run_id=$1",
          [runId, tag],
        );
        if (head === null) return;
        await s.asOwner("update public.runs set head_revision=$2 where run_id=$1", [runId, head]);
        await s.asOwner(
          `insert into public.change_summaries select project_id,item_id,head_revision,sha256('summary'),'{}'
           from public.runs where run_id=$1`,
          [runId],
        );
      },
    };
  };

  const first = await pass("first");
  assert.equal(await first.earlier(), null);
  await first.end("completed", "1".repeat(40));
  const second = await pass("second");
  assert.equal(await second.earlier(), "traversal-first");
  await second.end("completed", "2".repeat(40));
  // A pass that ended without a change leaves the one before it as the last.
  await (await pass("failed")).end("failed", null);
  assert.equal(await (await pass("third")).earlier(), "traversal-second");
  // Another assignment of the ticket has no change of its own to go on with.
  assert.equal(await (await pass("review", "review")).earlier(), null);
});
