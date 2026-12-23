import { validateId } from "@acharapakha/factory-contracts";
import { canonicalJson } from "@acharapakha/factory-contracts/digest";
import type { ProjectContext } from "../bindings.ts";
import { StorageRefusal } from "../errors.ts";
import * as sql from "../statements/ship.ts";
import { rejectNul, repository } from "./activity.ts";
import { type Reads, reads } from "./reads.ts";
import { json } from "./runs.ts";

/**
 * Stores a record once and returns what is stored. `build` runs only while the ID is free, on the same transaction.
 * The first of two writers wins and both get its record. The caller compares when a difference matters.
 */
export function keepShipRecord(
  ctx: ProjectContext,
  kind: sql.ShipRecordKind,
  id: string,
  build: (read: Reads) => Promise<{ body: unknown; subjectId?: string }>,
): Promise<unknown> {
  return repository(ctx).run(async (tx) => {
    const stored = async () => (await tx.query(sql.read, kind, id))[0];
    const prior = await stored();
    if (prior) return prior.body;
    const { body: built, subjectId } = await build(reads(tx, ctx.projectId));
    const body = json(built);
    rejectNul(body);
    if (!validateId(id) || (subjectId !== undefined && !validateId(subjectId)))
      throw new StorageRefusal("invalid_request", "ship record");
    await tx.query(sql.save, ctx.projectId, kind, id, subjectId ?? null, canonicalJson(body));
    // A concurrent insert made this one wait. A fresh statement reads whichever was committed.
    const saved = await stored();
    if (!saved) throw new Error("Ship record missing");
    return saved.body;
  });
}
