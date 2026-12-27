// Where a stage that is worked on again finds its earlier change. Run by packages/platform-db/tests/postgres.sh.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readTogether } from "@acharapakha/factory-platform-db";
import { openProject, startRun, untrusted } from "@acharapakha/factory-platform-db/live-run";

// Why: the item's route forgets a pass once its stage is entered again. A lookup that went by the route found nothing,
// so the agent got an empty start and the owner's correction had no change to correct.
test("a later pass finds the last change that its assignment finished", async (t) => {
  const s = await openProject(t);
  const pass = async (name: string, assignment = "build") => {
    const run = await startRun(s, name, { assignment, item: "returned", writing: "a".repeat(40) });
    const { itemId, runId } = run;
    return {
      earlier: () => readTogether(s.context, (read) => read.earlierPass(itemId, assignment, `traversal-${name}`)),
      async end(tag: string, head: string | null, start?: string) {
        await s.asOwner("update public.turns set reserved=false where run_id=$1", [runId]);
        await s.asOwner(
          "update public.run_fences set run_state=jsonb_set(run_state,'{tag}',to_jsonb($2::text)) where run_id=$1",
          [runId, tag],
        );
        if (head === null) return;
        if (start)
          await s.asOwner(
            "update public.session_assemblies set launch_content=jsonb_set(launch_content,'{workspace,start}',$2) where run_id=$1",
            [runId, { headRevision: start, journalId: `journal-${"b".repeat(64)}` }],
          );
        await s.asOwner("update public.runs set head_revision=$2 where run_id=$1", [runId, head]);
        await s.asOwner(
          `insert into public.change_summaries select project_id,item_id,head_revision,sha256('summary'),$2
           from public.runs where run_id=$1`,
          [runId, { labels: untrusted(name) }],
        );
      },
    };
  };

  const first = await pass("first");
  assert.equal(await first.earlier(), null);
  await first.end("completed", "1".repeat(40));
  const second = await pass("second");
  assert.equal(await second.earlier(), "traversal-first");
  await second.end("completed", "2".repeat(40), "1".repeat(40));
  // A pass that ended without a change leaves the one before it as the last.
  await (await pass("failed")).end("failed", null);
  const third = await pass("third");
  assert.equal(await third.earlier(), "traversal-second");
  await third.end("completed", "3".repeat(40), "2".repeat(40));
  const labels = (head: string) => readTogether(s.context, (read) => read.earlierLabels("item-returned", head));
  assert.deepEqual(new Set(await labels("3".repeat(40))), new Set([untrusted("first"), untrusted("second")]));
  // Starting from the base again drops both the work and its sources.
  await (await pass("fresh")).end("completed", "4".repeat(40));
  assert.deepEqual(await labels("4".repeat(40)), []);
  // Unfinished commits that the same run goes on with have no summary, and their sources are already the run's own.
  const resumed = await pass("resumed");
  await resumed.end("completed", "5".repeat(40), "4".repeat(40));
  await s.asOwner(
    "update public.session_assemblies set launch_content=jsonb_set(launch_content,'{workspace,continueFrom}',$1) where launch_content->'workspace'->'start'->>'headRevision'=$2",
    [{ headRevision: "6".repeat(40), journalId: `journal-${"c".repeat(64)}` }, "4".repeat(40)],
  );
  assert.deepEqual(await labels("5".repeat(40)), [untrusted("fresh")]);
  // A start whose sources can't be read must stop the change, not ship without them.
  await (await pass("unknown")).end("completed", "7".repeat(40), "8".repeat(40));
  await assert.rejects(labels("7".repeat(40)), /Invalid earlier change labels/);
  // Another assignment of the ticket has no change of its own to go on with.
  assert.equal(await (await pass("review", "review")).earlier(), null);
});
