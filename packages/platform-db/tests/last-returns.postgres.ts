// Why an item last went back, on PostgreSQL. Run by packages/platform-db/tests/postgres.sh.
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { readTogether } from "../src/index.ts";
import { closeLiveProjects, openProject } from "./live-run.ts";

const itemId = "item-1";
const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 0, minute));

describe("last returns", () => {
  let project: Awaited<ReturnType<typeof openProject>>;
  beforeEach(async () => {
    project = await openProject();
  });
  afterEach(closeLiveProjects);

  type Step = { stageId: string; traversalId: string; round?: { traversalId: string; reason: string } };
  /** Each step waits for its turn one minute after the step before it. */
  async function goes(route: readonly Step[], returned: readonly string[] = []) {
    await project.asOwner(
      `insert into public.items_projection values ($1,$2,'ticket','running',0,'{"variant":"stable"}',null,$3,1,'fact')
       on conflict (project_id,item_id) do update set route=excluded.route`,
      [project.projectId, itemId, JSON.stringify(route)],
    );
    for (const [index, { stageId, traversalId }] of route.entries())
      await project.asOwner(
        `insert into public.stage_turns values ($1,$2,$3,$4,$5,$6,false,$7,null,null,$7) on conflict do nothing`,
        [
          project.projectId,
          itemId,
          traversalId,
          stageId === "ship" ? "delivery" : "agent",
          index + 1,
          returned.includes(traversalId),
          at(index + 1),
        ],
      );
  }
  const record = (kind: string, id: string, body: object) =>
    project.asOwner("insert into public.ship_records values ($1,$2,$3,$4,$5)", [
      project.projectId,
      kind,
      id,
      itemId,
      JSON.stringify(body),
    ]);
  const approval = (id: string, minute: number, state: string, approver: object | null = { actorId: "owner" }) =>
    project.asOwner(
      `insert into public.approvals (project_id,approval_id,item_id,scope,binding_digest,state,approver,opened_at,changed_at)
       values ($1,$2,$3,'{}','digest',$4,$5,$6,$6)`,
      [project.projectId, id, itemId, state, approver && JSON.stringify(approver), at(minute).getTime()],
    );
  const denied = (traversalId: string, recoveryRef: string, id = `merge-${traversalId}`) =>
    project.asOwner("insert into public.operations values ($1,$2,$2,'digest',$3,'superseded_by_route','digest',$4)", [
      project.projectId,
      id,
      JSON.stringify({ scope: { itemId, traversalId } }),
      JSON.stringify({ attempts: [{ answer: { recoveryRef } }] }),
    ]);
  const last = async () => (await readTogether(project.context, (read) => read.lastReturns([itemId]))).get(itemId);

  const work = { stageId: "implement", traversalId: "work" };
  const ship = { stageId: "ship", traversalId: "ship" };
  const repair = { stageId: "implement", traversalId: "repair" };
  const again = { stageId: "ship", traversalId: "again" };

  it("a failed check stays the reason until approval when there is no correction review", async () => {
    await goes([work, ship]);
    expect(await last()).toBeUndefined();
    await approval("first", 2, "approved");
    // Another operation of the same pass comes first in the table.
    await denied("ship", "ci_failed:other", "another");
    await denied("ship", "ci_failed:unit");
    await record("automatic_return", "check", { traversalId: "ship", operationId: "merge-ship", number: 1 });
    const check = {
      kind: "automatic_return",
      operation: { attempts: [{ answer: { recoveryRef: "ci_failed:unit" } }] },
    };
    expect(await last()).toMatchObject(check);
    await goes([work, ship, repair], ["repair"]);
    expect(await last()).toMatchObject(check);
    await goes([work, ship, repair, again], ["repair"]);
    await approval("open", 4, "requested", null);
    expect(await last()).toMatchObject(check);
    await approval("no", 4, "denied");
    expect(await last()).toMatchObject(check);
    await approval("yes", 4, "approved");
    expect(await last()).toBeUndefined();
  });

  it.each(["review_return", "automatic_return"])(
    "identifies the review on the correction route for %s",
    async (kind) => {
      const firstReview = { stageId: "review", traversalId: "review-1" };
      const nextReview = { stageId: "review", traversalId: "review-2" };
      await goes([work, firstReview, ship]);
      await record(kind, "return-1", { traversalId: "ship", number: 1 });
      expect((await last())?.correctionReview).toBeUndefined();
      await goes([work, firstReview, ship, repair], ["repair"]);
      expect((await last())?.correctionReview).toBeUndefined();
      await goes([work, firstReview, ship, repair, nextReview, again], ["repair"]);
      await goes([repair, nextReview, again]);
      expect(await last()).toMatchObject({ kind, correctionReview: nextReview.traversalId });
    },
  );

  it("identifies when the route has moved beyond the restarted stage", async () => {
    const round = { traversalId: repair.traversalId, reason: "progress_silent" };
    const trying = { ...repair, round };
    const review = { stageId: "review", traversalId: "review" };
    await goes([work, trying]);
    expect(await last()).toMatchObject({ kind: "round", reason: "progress_silent" });
    expect((await last())?.roundAdvanced).toBeUndefined();
    await goes([work, trying, review]);
    await goes([trying, review]);
    expect(await last()).toMatchObject({ kind: "round", roundAdvanced: true });
  });

  it("the newest return wins, and an ended item has none", async () => {
    await goes([work, ship, repair, again], ["repair"]);
    await record("automatic_return", "check", { traversalId: "ship", operationId: "merge-ship", number: 1 });
    await approval("no", 4, "denied");
    await record("sent_back", "no", { approvalId: "no", number: 2 });
    expect(await last()).toMatchObject({ kind: "sent_back", operation: null });
    await project.asOwner("update public.items_projection set status='failed' where item_id=$1", [itemId]);
    expect(await last()).toBeUndefined();
  });

  it("a round that began again gives its reason and the check that ended the one before", async () => {
    await denied("ship", "ci_failed:unit");
    const round = { traversalId: "repair", reason: "ci_log_withheld" };
    await goes([work, ship, { ...repair, round }], ["repair"]);
    expect(await last()).toMatchObject({
      kind: "round",
      reason: "ci_log_withheld",
      operation: { attempts: [{ answer: { recoveryRef: "ci_failed:unit" } }] },
    });
    // The round doesn't record its merge, so with two of them neither is named.
    await denied("ship", "ci_failed:other", "another");
    expect(await last()).toMatchObject({ kind: "round", reason: "ci_log_withheld", operation: null });
  });

  it("a writer's second turn that nothing explains is unknown, even after an older failed check", async () => {
    await goes([work, ship, repair], ["repair"]);
    expect(await last()).toMatchObject({ kind: "unknown" });
    await denied("ship", "ci_failed:unit");
    await record("automatic_return", "check", { traversalId: "ship", operationId: "merge-ship", number: 1 });
    const third = { stageId: "implement", traversalId: "third" };
    await goes([work, ship, repair, again, third], ["repair", "third"]);
    expect(await last()).toMatchObject({ kind: "unknown", operation: null });
  });

  it("an unknown reason stays while the repair is reviewed and shipped, until it is approved", async () => {
    const review = { stageId: "review", traversalId: "review" };
    await goes([work, ship, repair], ["repair"]);
    for (const route of [
      [work, ship, repair, review],
      [work, ship, repair, review, again],
    ]) {
      await goes(route, ["repair"]);
      expect(await last()).toMatchObject({ kind: "unknown" });
    }
    await approval("yes", 5, "approved");
    expect(await last()).toBeUndefined();
    // A return from the present pass is newer, although no turn has followed it yet.
    await record("automatic_return", "check", { traversalId: "again", operationId: "merge-again", number: 1 });
    expect(await last()).toMatchObject({ kind: "automatic_return" });
  });

  it("a later stage that writes for the first time is no return", async () => {
    await goes([{ stageId: "investigate", traversalId: "look" }, repair], ["look", "repair"]);
    expect(await last()).toBeUndefined();
  });
});
