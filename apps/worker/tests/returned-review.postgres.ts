import { afterEach, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import { readTogether } from "@acharapakha/factory-platform-db";
import { closeLiveProjects, openProject, startRun, untrusted } from "@acharapakha/factory-platform-db/live-run";
import { baseRevision, change, headRevision, read, resolver, stored } from "./shipping-fixture.ts";

afterEach(closeLiveProjects);

it("assembles review of a sealed change started from an owner return", async () => {
  const project = await openProject();
  const { projectId, context, asOwner } = project;
  const { itemId: original } = await startRun(project, "original", { writing: baseRevision });
  const { runId, itemId } = await startRun(project, "writer", { writing: baseRevision, baseRevision });
  const snapshot = "c".repeat(40);
  const journal = "9".repeat(64);
  const returned = { repository: "repo", baseRevision, headRevision: snapshot, journalId: `returned-${journal}` };
  const labels = untrusted("returned-ticket");
  const ticket = { objective: { labels }, returned };

  await asOwner(
    "update public.session_assemblies set launch_content=jsonb_set(launch_content,'{workspace,start}',$2) where run_id=$1",
    [runId, { headRevision: snapshot, journalId: `journal-${journal}`, adoptable: false }],
  );
  await asOwner("update public.runs set head_revision=$2 where run_id=$1", [runId, headRevision]);
  await asOwner("insert into public.change_summaries values ($1,$2,$3,sha256('summary'),$4)", [
    projectId,
    itemId,
    headRevision,
    change,
  ]);
  const takeKey = randomUUID();
  const returnKey = randomUUID();
  await asOwner(
    `insert into public.command_receipts values
       ($1,'owner','take',$2,sha256('take'),'{}'),($1,'owner','return',$3,sha256('return'),'{}')`,
    [projectId, takeKey, returnKey],
  );
  await asOwner("insert into public.item_takeovers values ($1,$2,$3,now())", [projectId, original, takeKey]);
  await asOwner("insert into public.intakes values ($1,$2,'tracker','ticket',2,$3,'work','{}',$4,'repo',$5,now())", [
    projectId,
    `intake-${returnKey}`,
    itemId,
    ticket,
    baseRevision,
  ]);

  const reviewed = () =>
    readTogether(context, (db) =>
      resolver().reviewed(
        itemId,
        "review",
        read({ intake: async () => ({ ...stored, itemId }), earlierLabels: db.earlierLabels }),
      ),
    );
  // A ticket blob by itself cannot vouch for a start.
  await expect(reviewed()).rejects.toMatchObject({ code: "rejected" });
  await asOwner("insert into public.takeover_resolutions values ($1,$2,$3,$4,now())", [
    projectId,
    original,
    itemId,
    returnKey,
  ]);
  expect(await reviewed()).toMatchObject({
    workspace: { repository: "repo", baseRevision: headRevision },
    review: { baseRevision, diffDigest: change.diffDigest },
  });
  expect(await readTogether(context, (db) => db.earlierLabels(itemId, headRevision))).toEqual([labels]);
});
