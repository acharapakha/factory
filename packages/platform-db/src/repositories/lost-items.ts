// The end of an item whose workflow is gone. Its workflow normally stores it, and nobody else can.
import {
  type CommandReceipt,
  type ItemState,
  type Labels,
  type RunId,
  type TransitionRecordRequest,
  validateId,
  validateItemId,
  validateTransitionRecordRequest,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import type { ProjectContext } from "../bindings.ts";
import * as approvals from "../statements/approvals.ts";
import { item as storedItem } from "../statements/items.ts";
import * as sql from "../statements/lost-items.ts";
import * as runs from "../statements/runs.ts";
import type { Tx } from "../transaction.ts";
import { publishEntries, repository } from "./activity.ts";
import { saveApproval } from "./approvals.ts";
import { labelCursor } from "./evidence.ts";
import { intakeOf } from "./intakes.ts";
import { itemArea, transitionEntry } from "./items.ts";

export const WORKFLOW_GONE = "workflow_gone";
/** The operation follows after a colon. */
export const GONE_WHILE_SHIPPING = "workflow_gone_while_shipping";
/** Why a cancel is declined: the server knows no workflow, and that proves nothing yet. */
export const WORKFLOW_MISSING = "workflow_missing";

export type WorkflowTarget =
  { readonly kind: "work_item"; readonly itemId: string } | { readonly kind: "run"; readonly runId: string };
/** What the workflow server says. `runs` are those that a closed item started. Reject when it can't be asked. */
export type WorkflowPresence =
  { readonly state: "open" | "missing" } | { readonly state: "closed"; readonly runs: readonly string[] };
type Inspect = (target: WorkflowTarget) => Promise<WorkflowPresence>;

interface LostItem {
  readonly itemId: string;
  readonly status: ItemState;
  readonly revision: number;
  /** Confirmed as gone, though their stored state says that they work. */
  readonly runs: readonly RunId[];
}

const ENDED: readonly ItemState[] = ["closed", "failed", "cancelled"];

async function openItem(tx: Tx, itemId: string) {
  const [stored] = await tx.query(storedItem, itemId);
  if (!stored && !(await intakeOf(tx, itemId))) return undefined;
  const { status, revision } = stored ?? { status: "received" as const, revision: 0 };
  return ENDED.includes(status) ? undefined : { status, revision };
}

/**
 * The item, once its workflow and those of its runs are confirmed as gone. `uncertain` means: ask again soon.
 * `not_lost` is an item that has ended or doesn't exist.
 *
 * Closed is proof. Missing is not: a server that was emptied, and another server, know no workflow either. The server
 * forgets a closed workflow only after its retention, so a missing one counts when its last sign is older than that.
 */
export async function confirmLost(
  ctx: ProjectContext,
  itemId: string,
  inspect: Inspect,
): Promise<LostItem | "uncertain" | "not_lost" | typeof WORKFLOW_MISSING> {
  const { run } = repository(ctx);
  const before = await run(async (tx) => {
    const item = await openItem(tx, itemId);
    return item && { ...item, quiet: (await tx.query(sql.itemQuiet, itemId))[0] === true };
  });
  if (!before) return "not_lost";
  const { status, revision, quiet } = before;
  const found = await inspect({ kind: "work_item", itemId });
  if (found.state === "open") return "uncertain";
  if (found.state === "missing" && !quiet) return WORKFLOW_MISSING;
  // Read after the item's workflow has closed: from then on it starts no run.
  const started = found.state === "closed" ? found.runs : [];
  const { unfinished, finished } = await run(async (tx) => ({
    unfinished: await tx.query(sql.unfinishedRuns, itemId),
    finished: await tx.query(sql.finishedRuns, started),
  }));
  const done = new Set<string>(finished);
  const quietRuns = new Map<string, boolean>(unfinished.map((r) => [r.runId, r.quiet]));
  // A run that has recorded nothing yet is known only to the workflow that started it.
  for (const runId of new Set([...quietRuns.keys(), ...started.filter((id) => !done.has(id))])) {
    const { state } = await inspect({ kind: "run", runId });
    if (state === "open" || (state === "missing" && !quietRuns.get(runId))) return "uncertain";
  }
  return { itemId, status, revision, runs: unfinished.map((r) => r.runId) };
}

/**
 * Locks everything that the end will change, in the order of the other writers: approvals, item, runs, labels.
 * Undefined when anything has changed since it was confirmed.
 */
export async function holdLost(tx: Tx, { itemId, status, revision, runs: confirmed }: LostItem) {
  const open = [];
  for (const approvalId of await tx.query(approvals.openOfItem, itemId)) {
    const [approval] = await tx.query(approvals.lock, approvalId);
    if (approval?.state.tag === "pending" || approval?.state.tag === "approved") open.push(approval.state);
  }
  await tx.query(sql.lockItem, itemId);
  await tx.query(sql.lockRuns, confirmed);
  const cursor = await labelCursor(tx);
  const item = await openItem(tx, itemId);
  if (item?.status !== status || item.revision !== revision) return undefined;
  const held = new Set(open.map((state) => state.scope.approvalId));
  if ((await tx.query(approvals.openOfItem, itemId)).some((id) => !held.has(id))) return undefined;
  const unfinished = (await tx.query(sql.unfinishedRuns, itemId)).map((r) => r.runId);
  if (unfinished.some((id) => !confirmed.includes(id))) return undefined;
  return { approvals: open, cursor, unfinished };
}

const clear: Labels = { sensitive: false, untrusted: false, sSources: [], uSources: [] };

/** Ends the item under the locks of `holdLost`, on the owner's cancel that the receipt is of. */
export async function endLost(
  tx: Tx,
  ctx: ProjectContext,
  { itemId, status, revision }: LostItem,
  { approvals: open, cursor, unfinished }: NonNullable<Awaited<ReturnType<typeof holdLost>>>,
  receipt: CommandReceipt,
  commandKey: string,
) {
  const { projectId } = ctx;
  // As when its workflow ends it: nothing approved can be used any more, and no run holds a slot or a token.
  for (const { scope } of open) await saveApproval(tx, projectId, { tag: "voided", scope, cause: "item_cancelled" });
  for (const runId of unfinished) {
    await tx.query(runs.transition, runId, JSON.stringify({ tag: "cancelled", runId }));
    await tx.query(runs.endTokens, runId);
  }
  const [operationId] = await tx.query(sql.sentOperation, itemId);
  // What was delivered is merged, so that stays, and only its watch is over.
  const end =
    status === "delivered"
      ? ({ toState: "closed" } as const)
      : ({
          toState: "failed",
          reasonRef: operationId === undefined ? WORKFLOW_GONE : `${GONE_WHILE_SHIPPING}:${operationId}`,
        } as const);
  if (!validateItemId(itemId)) throw new Error("Invalid lost item");
  const request: TransitionRecordRequest = {
    projectId,
    itemId,
    workflowId: `wi/${itemId}`,
    effectSeq: revision,
    fromState: status,
    expectedRevision: revision,
    commandKey,
    ...end,
  };
  const eventId = `lost-${digest([projectId, itemId, commandKey]).slice(7)}`;
  if (!validateTransitionRecordRequest(request) || !validateId(eventId)) throw new Error("Invalid end of a lost item");
  await itemArea(tx, projectId).projectTransition(request, {}, eventId);
  const { actor } = repository(ctx);
  const { commandId, causation, servingBuild } = receipt;
  const fact = {
    eventId,
    contexts: [{ kind: "item", id: itemId }] as const,
    labels: clear,
    provenance: {
      provenanceId: eventId,
      sourceKind: "factory_control" as const,
      producer: actor,
      parentRefs: [],
      observedAt: new Date().toISOString(),
      labels: clear,
    },
    servingBuild,
    causation: { variant: "command" as const, commandId, correlationId: causation.correlationId },
  };
  const statement = JSON.stringify({ endedWithoutWorkflow: true, cancelledRuns: unfinished });
  await publishEntries(tx, projectId, actor, [transitionEntry(request, fact, statement, cursor)]);
}
