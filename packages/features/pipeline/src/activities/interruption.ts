import type { RunTransitionRequest } from "@acharapakha/factory-contracts";
import {
  type ProjectContext,
  readDeliveredCommand,
  readItemIntake,
  readRunItem,
} from "@acharapakha/factory-platform-db";

/**
 * An item ends its runs if the workflow fails, a stage cannot finish, or a stage or helper runs out of time.
 * The item stores what follows only after its runs have closed, so nothing stored can confirm these.
 */
const ITEM_REASONS: readonly string[] = ["stage_time_over", "helper_time_over", "unfinishable", "workflow_failed"];
/** An item and its tasks share this part of their names. */
const ITEM_OR_TASK = /^(?:((?:item|repair)-[0-9a-f]{64})|task-([0-9a-f]{64})-\d+(?:-design)?)$/;

const runNamedBy = (payload: unknown) =>
  payload && typeof payload === "object" && "runId" in payload ? payload.runId : undefined;

/**
 * What the owner's stored command asked of this run, or that the run's own item gave it up. A command that was
 * declined, or that is for another item or run, asks nothing of it. A run is linked to its item when its first session
 * is assembled; before that only the run that a command names can be compared. Nothing in this version revokes a
 * release or starts a successor, so a run that names another cause is refused.
 */
export async function readInterruption(
  context: ProjectContext,
  { runId, commandKey, causeRef }: Pick<RunTransitionRequest, "runId" | "commandKey" | "causeRef">,
): Promise<{ readonly type: "stop_authorized" | "resume_explicit" | "run_cancelled" } | undefined> {
  const itemId = await readRunItem(context, runId);
  const another = (named: string) => itemId !== undefined && named !== itemId;
  if (commandKey !== undefined) {
    const command = await readDeliveredCommand(context, commandKey);
    if (!command || command.receipt.disposition === "declined" || another(command.target)) return undefined;
    const named = runNamedBy(command.payload);
    if (named !== undefined && named !== runId) return undefined;
    const { operationName } = command.receipt;
    if (operationName === "StopWork") return { type: "stop_authorized" };
    if (operationName === "ResumeWork") return { type: "resume_explicit" };
    return operationName === "CancelWork" || operationName === "TakeOverWork" ? { type: "run_cancelled" } : undefined;
  }
  if (causeRef === undefined) return undefined;
  if (ITEM_REASONS.includes(causeRef)) return { type: "run_cancelled" };
  const [, item, ofTask] = ITEM_OR_TASK.exec(causeRef) ?? [];
  if (!item && !ofTask) return undefined;
  const candidates = item ? [item] : [`item-${ofTask}`, `repair-${ofTask}`];
  for (const id of candidates)
    if (!another(id) && (await readItemIntake(context, id))) return { type: "run_cancelled" };
  return undefined;
}
