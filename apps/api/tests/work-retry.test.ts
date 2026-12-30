import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import { validateProjectId, validateWorkList, validateWorkReason } from "@acharapakha/factory-contracts";
import { readRoundRetry } from "@acharapakha/factory-contracts/words";
import * as db from "@acharapakha/factory-platform-db";
import { workBindings } from "../src/bindings/work.ts";
import { principal } from "./fixtures/client-sessions.ts";

describe("work retry reads", () => {
  afterEach(() => mock.restore());

  it("reports the scheduled retry in the API reason and list, then shows the item going on", async () => {
    const projectId = "proj-1";
    if (!validateProjectId(projectId)) expect.unreachable();
    const itemId = "item-1";
    const roundRetry = { at: "2099-01-02T05:04:05.000Z", reason: "review_objected" };
    const stage = { stageId: "ship", traversalId: "ship-1", traversalSeq: 4 };
    let traversal = { ...stage, roundRetry } as typeof stage & { roundRetry?: typeof roundRetry };
    const work = () => ({
      item: { status: "running", revision: 12, endReason: null, ciWaitUntil: null },
      traversal,
      movedAt: new Date("2099-01-02T05:03:05.000Z"),
      runs: [],
    });
    const reads = {
      work,
      startedWork: async () => [
        {
          itemId,
          ticket: {
            identifier: "TICKET",
            objective: { labels: { sensitive: false, untrusted: false, sSources: [], uSources: [] } },
          },
          startedAt: new Date("2099-01-02T05:00:00.000Z"),
          work: work(),
        },
      ],
      itemEffects: async () => new Map(),
      lastRunChanges: async () => new Map(),
      waitingForSlot: async () => new Set(),
      missingWorkflows: async () => new Set(),
      repairWaits: async () => new Map(),
    } as unknown as db.Reads;
    spyOn(db, "readTogether").mockImplementation(async (_context, read) => read(reads));
    const handlers = new Map(workBindings({ resolveScope: async () => ({ ok: true, value: { projectId } }) }, "test"));
    const getReason = handlers.get("GetWorkReason");
    const list = handlers.get("ListWork");
    if (!getReason || !list) expect.unreachable();
    const caller = principal("owner");
    const params = { projectId, id: itemId };
    const reason = await getReason(caller, {}, params);
    if (!validateWorkReason(reason)) expect.unreachable();
    expect(readRoundRetry(reason)).toEqual(roundRetry);
    const page = await list(caller, {}, params);
    if (!validateWorkList(page)) expect.unreachable();
    expect(page.items[0]?.reason).toEqual(reason);
    traversal = { ...stage, traversalSeq: 5 };
    expect(await getReason(caller, {}, params)).toEqual({ projectId, itemId });
  });
});
