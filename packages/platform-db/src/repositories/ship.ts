import { randomInt } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { type ChangeSummary, checkRules, validateChangeSummary, validateId } from "@acharapakha/factory-contracts";
import { canonicalJson } from "@acharapakha/factory-contracts/digest";
import type { ProjectContext } from "../bindings.ts";
import { TransactionError } from "../errors.ts";
import { openOfItem } from "../statements/approvals.ts";
import { pendingShipment, recordJoinTurn, releaseStageTurn, stageTurn } from "../statements/items.ts";
import * as sql from "../statements/ship.ts";
import { rejectNul, repository } from "./activity.ts";
import { insertChangeSummary } from "./assemblies.ts";
import { labelCursor } from "./evidence.ts";
import { type Reads, reads } from "./reads.ts";
import { invalid } from "./refusal.ts";
import { json } from "./runs.ts";

const JOIN_ATTEMPTS = 20;

/**
 * Stores a record once and returns what is stored. `build` runs only while the ID is free, and all its reads see one
 * commit. The first of two writers wins and both get its record. The caller compares when a difference matters.
 * `change` is the summary of a new commit of the item that the record is about. Either both are stored or none, and none
 * when the item changed after `build` read it. For a join, `build` may run again. Do the Git work before calling.
 * With `turn`, a new record releases the traversal's delivery turn if its approvals and shipments are settled.
 */
export async function keepShipRecord(
  ctx: ProjectContext,
  kind: sql.ShipRecordKind,
  id: string,
  build: (read: Reads) => Promise<{
    body: unknown;
    subjectId?: string;
    turn?: { itemId: string; traversalId: string };
    change?: { itemId: string; summary: ChangeSummary };
  }>,
): Promise<unknown> {
  if (!validateId(id)) invalid("ship record");
  const repo = repository(ctx);
  let original: { itemId: string; revision: number; status: string } | undefined;
  let lockingLabels = false;
  const store = () =>
    repo.runOnSnapshot(async (tx) => {
      const [prior] = await tx.query(sql.read, kind, id);
      if (prior) return prior.body;
      const read = reads(tx, ctx.projectId);
      if (original) {
        const item = await read.item(original.itemId);
        if (item?.revision !== original.revision || item.status !== original.status)
          throw new TransactionError("conflict");
      }
      const { body: built, subjectId, change, turn } = await build(read);
      const body = json(built);
      rejectNul(body);
      if (subjectId !== undefined && !validateId(subjectId)) invalid("ship record");
      if (change && (!validateChangeSummary(change.summary) || checkRules(change.summary).length))
        invalid("change summary");
      if (kind === "joined") {
        // A transition can also take the label lock. Keep the first snapshot's item across retries.
        if (change && !original) {
          const item = await read.item(change.itemId);
          if (!item) throw new TransactionError("conflict");
          original = { itemId: change.itemId, revision: item.revision, status: item.status };
        }
        lockingLabels = true;
        await labelCursor(tx);
        lockingLabels = false;
      }
      if (change) await tx.query(sql.holdItem, change.itemId);
      await tx.query(sql.save, ctx.projectId, kind, id, subjectId ?? null, canonicalJson(body));
      if (kind === "joined" && subjectId) await tx.query(recordJoinTurn, id, subjectId);
      if (change) await insertChangeSummary(tx, ctx.projectId, change.itemId, change.summary);
      if (turn) {
        const { itemId, traversalId } = turn;
        const [active] = await tx.query(stageTurn, itemId, traversalId);
        if (
          active?.kind === "delivery" &&
          !(await tx.query(pendingShipment, itemId)).length &&
          !(await tx.query(openOfItem, itemId)).length
        )
          await tx.query(releaseStageTurn, itemId, traversalId);
      }
      return body;
    });
  for (let attempt = 1; ; attempt++) {
    lockingLabels = false;
    try {
      return await store();
    } catch (error) {
      if (!(error instanceof TransactionError && error.code === "conflict")) throw error;
      const winner = await repo.run(async (tx) => (await tx.query(sql.read, kind, id))[0]);
      if (winner) return winner.body;
      // Even a rival's poll writes the label row. Only a conflict taking that lock gets a fresh snapshot here.
      if (!lockingLabels || attempt >= JOIN_ATTEMPTS) throw error;
      await delay(randomInt(5, 31));
    }
  }
}
