import { type ChangeSummary, checkRules, validateChangeSummary, validateId } from "@acharapakha/factory-contracts";
import { canonicalJson } from "@acharapakha/factory-contracts/digest";
import type { ProjectContext } from "../bindings.ts";
import { TransactionError } from "../errors.ts";
import { openOfItem } from "../statements/approvals.ts";
import { pendingShipment, releaseStageTurn, stageTurn } from "../statements/items.ts";
import * as sql from "../statements/ship.ts";
import { rejectNul, repository } from "./activity.ts";
import { insertChangeSummary } from "./assemblies.ts";
import { type Reads, reads } from "./reads.ts";
import { invalid } from "./refusal.ts";
import { json } from "./runs.ts";

/**
 * Stores a record once and returns what is stored. `build` runs only while the ID is free, and all its reads see one
 * commit. The first of two writers wins and both get its record. The caller compares when a difference matters.
 * `change` is the summary of a new commit of the item that the record is about. Either both are stored or none, and none
 * when the item changed after `build` read it. The caller then tries again.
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
  try {
    return await repo.runOnSnapshot(async (tx) => {
      const [prior] = await tx.query(sql.read, kind, id);
      if (prior) return prior.body;
      const { body: built, subjectId, change, turn } = await build(reads(tx, ctx.projectId));
      const body = json(built);
      rejectNul(body);
      if (subjectId !== undefined && !validateId(subjectId)) invalid("ship record");
      if (change && (!validateChangeSummary(change.summary) || checkRules(change.summary).length))
        invalid("change summary");
      // `build` read the item without a lock, and it can have ended since. Then nothing new may be stored for it.
      if (change) await tx.query(sql.holdItem, change.itemId);
      await tx.query(sql.save, ctx.projectId, kind, id, subjectId ?? null, canonicalJson(body));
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
  } catch (error) {
    if (!(error instanceof TransactionError && error.code === "conflict")) throw error;
    // The snapshot cannot show a record that another writer committed meanwhile. A new transaction can.
    const winner = await repo.run(async (tx) => (await tx.query(sql.read, kind, id))[0]);
    if (!winner) throw error;
    return winner.body;
  }
}
