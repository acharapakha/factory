import { type OwnerCommand, validateItemId, validateTakeOverWork } from "@acharapakha/factory-contracts";
import type { ProjectContext } from "../bindings.ts";
import * as sql from "../statements/intakes.ts";
import { pendingShipment } from "../statements/items.ts";
import { repository } from "./activity.ts";
import { recordTakeover, takeoverShipmentPending } from "./items.ts";
import { type confirmLost, holdLost, moveLost } from "./lost-items.ts";
import { enqueueIntent } from "./outbox.ts";
import { type CommandRequest, disposeCommand } from "./receipts.ts";
import { invalid } from "./refusal.ts";

interface OfflineEnd {
  readonly item: Exclude<Awaited<ReturnType<typeof confirmLost>>, string>;
  /** After storage checks, close only the workflow executions checked under the local start lock. */
  close(): Promise<void>;
}

/** The first command keeps its time, including when a repeat uses a fresh command ID. */
export function takeOverWork(
  ctx: ProjectContext,
  request: CommandRequest,
  offline?: OfflineEnd,
  checkLogin?: () => Promise<void>,
) {
  const { owner, ownerChannel, takeoverGrant } = repository(ctx);
  if (!(owner && ownerChannel) && (!takeoverGrant || offline || !checkLogin))
    invalid("Verified owner or takeover login required");
  const { target, payload, operationName } = request;
  if (operationName !== "TakeOverWork" || !validateItemId(target) || !validateTakeOverWork(payload))
    invalid("Invalid takeover");
  if (offline && (offline.item.itemId !== target || offline.item.unproven)) invalid("Invalid offline takeover item");
  return disposeCommand(ctx, request, async (tx, key, receipt) => {
    await tx.query(sql.lockStarts, ctx.projectId);
    const held = offline && (await holdLost(tx, offline.item));
    const ended = offline ? !!held : !!(await tx.query(sql.lockEndedItem, target))[0];
    const expectedRevision =
      !ended && takeoverGrant ? (await tx.query(sql.lockActiveTakeoverItem, target))[0] : undefined;
    if (!ended && expectedRevision === undefined)
      return {
        variant: "declined",
        decline: { code: "invalid_request", recovery: { variant: "ref", recoveryRef: "takeover_requires_end" } },
      };
    if ((await tx.query(pendingShipment, target)).length) return takeoverShipmentPending();
    await checkLogin?.();
    if (expectedRevision !== undefined) {
      const payload: OwnerCommand = {
        variant: "cancel",
        itemId: target,
        projectId: ctx.projectId,
        commandKey: key,
        expectedRevision,
        reasonRef: "owner_cancelled",
      };
      await enqueueIntent(
        tx,
        ctx.projectId,
        {
          kind: "dispatch",
          dedupeKey: key,
          target,
          preconditions: { takeover: true, expectedRevision },
          contract: "urn:factory:pipeline:OwnerCommand:1",
          payload: { ...payload },
        },
        key,
      );
      return;
    }
    if (offline && held) await moveLost(tx, ctx, offline.item, held, receipt, key, "cancelled");
    const result = await recordTakeover(
      tx,
      ctx.projectId,
      target,
      key,
      takeoverGrant ? receipt.actor.actorId : undefined,
    );
    await offline?.close();
    return result;
  });
}
