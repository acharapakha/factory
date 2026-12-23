import type { RunTransitionRequest } from "@acharapakha/factory-contracts";
import { type ProjectContext, readItemIntake, readReceipt } from "@acharapakha/factory-platform-db";

/** Why an item ends its runs without a command: its workflow failed, or its stage can't be finished. */
const ITEM_REASONS: readonly string[] = ["unfinishable", "workflow_failed"];
/** An item and its tasks share this part of their names. */
const ITEM_OR_TASK = /^(?:item-([0-9a-f]{64})|task-([0-9a-f]{64})-\d+)$/;

/**
 * What the owner's stored command asked for, or that an item of this project gave its run up. Nothing in this version
 * revokes a release or starts a successor, so a run that names another cause is refused.
 */
export async function readInterruption(
  context: ProjectContext,
  { commandKey, causeRef }: Pick<RunTransitionRequest, "commandKey" | "causeRef">,
): Promise<{ readonly type: "stop_authorized" | "run_cancelled" } | undefined> {
  if (commandKey !== undefined) {
    const operation = (await readReceipt(context, { commandKey }))?.operationName;
    if (operation === "StopWork") return { type: "stop_authorized" };
    return operation === "CancelWork" ? { type: "run_cancelled" } : undefined;
  }
  if (causeRef === undefined) return undefined;
  if (ITEM_REASONS.includes(causeRef)) return { type: "run_cancelled" };
  const [, item, ofTask] = ITEM_OR_TASK.exec(causeRef) ?? [];
  const id = item ?? ofTask;
  return id && (await readItemIntake(context, `item-${id}`)) ? { type: "run_cancelled" } : undefined;
}
