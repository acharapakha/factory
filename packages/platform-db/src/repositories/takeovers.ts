import { validateItemId, validateTakeOverWork } from "@acharapakha/factory-contracts";
import type { ProjectContext } from "../bindings.ts";
import * as sql from "../statements/intakes.ts";
import { pendingShipment } from "../statements/items.ts";
import { repository } from "./activity.ts";
import { itemRef } from "./intakes.ts";
import { type confirmLost, endLost, holdLost } from "./lost-items.ts";
import { type CommandRequest, disposeCommand } from "./receipts.ts";
import { invalid } from "./refusal.ts";

interface OfflineEnd {
  readonly item: Exclude<Awaited<ReturnType<typeof confirmLost>>, string>;
  /** After storage checks, close only the workflow executions checked under the local start lock. */
  close(): Promise<void>;
}

/** The first command keeps its time, including when a repeat uses a fresh command ID. */
export function takeOverWork(ctx: ProjectContext, request: CommandRequest, offline?: OfflineEnd) {
  const { owner, ownerChannel } = repository(ctx);
  if (!owner || !ownerChannel) invalid("Verified owner required");
  const { target, payload, operationName } = request;
  if (operationName !== "TakeOverWork" || !validateItemId(target) || !validateTakeOverWork(payload))
    invalid("Invalid takeover");
  if (offline && (offline.item.itemId !== target || offline.item.unproven)) invalid("Invalid offline takeover item");
  return disposeCommand(ctx, request, async (tx, key, receipt) => {
    await tx.query(sql.lockStarts, ctx.projectId);
    const held = offline && (await holdLost(tx, offline.item));
    if (offline ? !held : !(await tx.query(sql.lockEndedItem, target))[0])
      return {
        variant: "declined",
        decline: { code: "invalid_request", recovery: { variant: "ref", recoveryRef: "takeover_requires_end" } },
      };
    if ((await tx.query(pendingShipment, target)).length)
      return {
        variant: "declined",
        decline: { code: "invalid_request", recovery: { variant: "ref", recoveryRef: "takeover_pending_shipment" } },
      };
    if (offline && held) await endLost(tx, ctx, offline.item, held, receipt, key, "cancelled");
    await tx.query(sql.takeOver, ctx.projectId, target, key);
    await tx.query(sql.supersedeTrackerUpdates, target, "pending", "unstarted");
    await offline?.close();
    return { variant: "applied", resultingRef: itemRef(ctx.projectId, "item", target, key) };
  });
}
