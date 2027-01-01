// The end of an item whose workflow is gone. Its workflow normally stores it, and nobody else can.
import {
  type CommandReceipt,
  type Fence,
  type ItemState,
  type Labels,
  type LogicalTurn,
  type RunId,
  type TransitionRecordRequest,
  validateId,
  validateItemId,
  validateTransitionRecordRequest,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { acceptMissingReason } from "@acharapakha/factory-contracts/words";
import type { ProjectContext } from "../bindings.ts";
import * as approvals from "../statements/approvals.ts";
import { direction, researchResult } from "../statements/assemblies.ts";
import { ofItem } from "../statements/human-steps.ts";
import {
  activeTurns,
  endedPublications,
  outputs,
  pendingShipment,
  releaseStageTurn,
  item as storedItem,
} from "../statements/items.ts";
import * as sql from "../statements/lost-items.ts";
import * as runs from "../statements/runs.ts";
import { TransactionError, type Tx } from "../transaction.ts";
import { publishEntries, repository } from "./activity.ts";
import { saveApproval } from "./approvals.ts";
import { labelCursor } from "./evidence.ts";
import { closeHandoff } from "./handoffs.ts";
import { intakeOf, over } from "./intakes.ts";
import { itemArea, transitionEntries } from "./items.ts";

export const WORKFLOW_GONE = "workflow_gone";
/** The operation follows after a colon. */
export const GONE_WHILE_SHIPPING = "workflow_gone_while_shipping";
/** The owner accepted that work may still be running. A possible operation follows after a colon. */
export const WORKFLOW_END_UNPROVEN = "workflow_end_unproven";
/** Why a cancel is declined when the server cannot account for all workflows. */
export const WORKFLOW_MISSING = "workflow_missing";

export type WorkflowTarget =
  | { readonly kind: "work_item"; readonly itemId: string }
  | { readonly kind: "human_step"; readonly stepId: string }
  | { readonly kind: "run"; readonly runId: string };
/** What the workflow server says. `runs` are those that a closed item started. Reject when it can't be asked. */
export type WorkflowPresence =
  | { readonly state: "open" | "missing" }
  | { readonly state: "closed" | "incomplete"; readonly execution?: string; readonly runs: readonly string[] };
type Inspect = (target: WorkflowTarget) => Promise<WorkflowPresence>;

type Reservation = ReturnType<typeof sql.reserved.decode>;
export type CanAbandon = (turn: LogicalTurn, lineage: readonly Fence[]) => Promise<boolean>;

export interface TurnReports {
  reported: Set<string>;
  report(line: string): void;
}

interface TurnCheck {
  signal: AbortSignal;
  canAbandon: CanAbandon | undefined;
  reports: TurnReports | undefined;
}

function reportOnce(reports: TurnReports, line: string) {
  if (reports.reported.has(line)) return;
  reports.reported.add(line);
  reports.report(line);
}

interface LostItem {
  readonly itemId: string;
  readonly status: ItemState;
  readonly revision: number;
  readonly execution: string | undefined;
  readonly unproven: boolean;
  readonly abandon: readonly Reservation[];
  /** Runs to stop, in the order of their IDs. */
  readonly runs: readonly RunId[];
  readonly inspected: readonly RunId[];
  readonly isolated: boolean;
}

async function openItem(tx: Tx, itemId: string) {
  const [stored] = await tx.query(storedItem, itemId);
  if (stored) return over(stored) ? undefined : { status: stored.status, revision: stored.revision };
  const intake = await intakeOf(tx, itemId);
  if (!intake || over({ ...intake, status: null })) return undefined;
  return { status: "received" as const, revision: 0 };
}

const unfinishedOf = (runs: readonly ReturnType<typeof sql.itemRuns.decode>[]) =>
  runs.filter((r) => r.unfinished).map((r) => r.runId);

/**
 * A different server and an emptied one give the same answer as expired history.
 * Only the owner can accept that risk. A known open workflow always blocks the end.
 */
export async function confirmLost(
  ctx: ProjectContext,
  itemId: string,
  acceptMissing: boolean,
  inspect: Inspect,
  check: TurnCheck,
): Promise<LostItem | "uncertain" | "not_lost" | typeof WORKFLOW_MISSING> {
  const { run } = repository(ctx);
  const item = await run(async (tx) => {
    const open = await openItem(tx, itemId);
    if (open) return open;
    // The owner can also accept expiry after a terminal transition, without changing its outcome.
    return (await tx.query(activeTurns)).find((turn) => turn.itemId === itemId);
  });
  if (!item) return "not_lost";
  const result = await confirmClosed(ctx, { itemId, ...item }, acceptMissing, inspect, check);
  return over(item) && !acceptMissing && typeof result === "object" ? "not_lost" : result;
}

/** Only a stop or a lost database ends the sweep. What the database refuses for one item must not hold up the others. */
function rethrowInterruption(error: unknown, signal: AbortSignal) {
  signal.throwIfAborted();
  const lost = error instanceof TransactionError && error.code === "unavailable";
  if (lost || (error instanceof Error && error.name === "AbortError")) throw error;
}

async function canRecover(candidate: Reservation, { canAbandon, signal, reports }: TurnCheck) {
  if (!canAbandon) return false;
  if (!candidate.sealed) {
    try {
      if (await canAbandon(candidate.turn, candidate.lineage)) return true;
    } catch (error) {
      // An unreadable journal blocks this reservation alone.
      rethrowInterruption(error, signal);
    }
  }
  if (reports)
    reportOnce(
      reports,
      `Run ${candidate.runId} ended with a reserved turn. Check host cleanup and look for a sealed or unreadable journal. Will retry.`,
    );
  return false;
}

async function confirmClosed(
  ctx: ProjectContext,
  item: Pick<LostItem, "itemId" | "status" | "revision">,
  acceptMissing: boolean,
  inspect: Inspect,
  check: TurnCheck,
): Promise<LostItem | "uncertain" | typeof WORKFLOW_MISSING> {
  const { run } = repository(ctx);
  const { itemId } = item;
  const found = await inspect({ kind: "work_item", itemId });
  if (found.state === "open") return "uncertain";
  const gone = found.state !== "closed";
  if (gone && !acceptMissing) return WORKFLOW_MISSING;
  const children = await confirmChildren(ctx, itemId, "runs" in found ? found.runs : [], acceptMissing, gone, inspect);
  if (typeof children === "string") return children;
  const { known, unproven, isolated, alreadyEnded } = children;
  // Only a run we stop ourselves can give back its turn without proof of closure and a host check.
  const abandon: Reservation[] = [];
  if (check.canAbandon && alreadyEnded.length) {
    for (const candidate of await run((tx) => tx.query(sql.reserved, alreadyEnded)))
      if (await canRecover(candidate, check)) abandon.push(candidate);
  }
  const execution = "execution" in found ? found.execution : undefined;
  const inspected = known.map((r) => r.runId);
  return { ...item, execution, unproven, isolated, runs: unfinishedOf(known), abandon, inspected };
}

/** Whether the server can say that the item's step and all its runs have closed. `started` are those in its history. */
async function confirmChildren(
  ctx: ProjectContext,
  itemId: string,
  started: readonly string[],
  acceptMissing: boolean,
  gone: boolean,
  inspect: Inspect,
) {
  const { run } = repository(ctx);
  let unproven = gone;
  // Admission children terminate with their parent. Wait for the server to carry that out before freeing the item.
  const [stepId] = await run((tx) => tx.query(ofItem, itemId));
  if (stepId) {
    const { state } = await inspect({ kind: "human_step", stepId });
    if (state === "open") return "uncertain";
    if (state !== "closed") {
      if (!acceptMissing) return WORKFLOW_MISSING;
      unproven = true;
    }
  }
  const known = await run((tx) => tx.query(sql.itemRuns, itemId, started));
  let isolated = false;
  const alreadyEnded: RunId[] = [];
  // Also inspect runs that stored their end before cleaning up their host.
  for (const { runId, unfinished, unidentified, foreign } of known) {
    if (foreign) return "uncertain";
    const { state } = await inspect({ kind: "run", runId });
    if (state === "open") return "uncertain";
    if (state !== "closed") {
      if (!acceptMissing) return WORKFLOW_MISSING;
      if (unidentified && !gone) return "uncertain";
      isolated ||= unidentified;
      unproven = true;
    } else if (!unfinished) alreadyEnded.push(runId);
  }
  return { known, unproven, isolated, alreadyEnded };
}

/**
 * Locks everything that the end will change: approvals, runs, labels, item. Some writers take the item before the
 * labels and others after them, so a run or an item that is held is not waited for: the transaction fails as a
 * conflict. Undefined when anything has changed since it was confirmed.
 */
export async function holdLost(
  tx: Tx,
  { itemId, status, revision, runs: confirmed, inspected, isolated, abandon }: LostItem,
) {
  const open = [];
  for (const approvalId of await tx.query(approvals.openOfItem, itemId)) {
    const [approval] = await tx.query(approvals.lock, approvalId);
    if (approval?.state.tag === "pending" || approval?.state.tag === "approved") open.push(approval.state);
  }
  const fences = new Map<RunId, ReturnType<typeof runs.holdFence.decode>>();
  // Keep the database order across both groups. Only the unfinished runs may be cancelled.
  const lock = new Set([...confirmed, ...abandon.map((a) => a.runId)]);
  for (const runId of inspected) {
    if (!lock.has(runId)) continue;
    const [fence] = await tx.query(runs.holdFence, runId);
    if (!fence) return undefined;
    fences.set(runId, fence);
  }
  const cursor = await labelCursor(tx);
  await tx.query(sql.lockItem, itemId);
  const item = over({ status }) ? (await tx.query(storedItem, itemId))[0] : await openItem(tx, itemId);
  if (item?.status !== status || item.revision !== revision) return undefined;
  const held = new Set(open.map((state) => state.scope.approvalId));
  if ((await tx.query(approvals.openOfItem, itemId)).some((id) => !held.has(id))) return undefined;
  const current = await tx.query(sql.itemRuns, itemId, inspected);
  if (isolated && (await tx.query(sql.otherWork, itemId))[0]) return undefined;
  if (current.some((r) => r.foreign || !inspected.includes(r.runId))) return undefined;
  const unfinished = unfinishedOf(current);
  if (unfinished.some((id) => !confirmed.includes(id))) return undefined;
  return { approvals: open, cursor, unfinished, fences, abandon };
}

type Held = NonNullable<Awaited<ReturnType<typeof holdLost>>>;

async function abandonTurn(tx: Tx, { runId, turn, lineage }: Reservation) {
  await tx.query(sql.abandonLeftover, runId, turn.assignmentId, turn.logicalTurnSeq, JSON.stringify(lineage));
}

// A closed workflow alone says nothing about whether someone still owes an answer.
async function heldForAnswer(tx: Tx, { itemId, status, inspected }: LostItem, held: Held) {
  if (status === "paused" || status === "awaiting_type") return true;
  if (status !== "running") return false;
  if (held.approvals.some((a) => a.tag === "pending")) return true;
  const owed = await owedAnswer(tx, itemId, inspected);
  if (owed === "expired" || owed === "review") await tx.query(sql.markMissing, itemId, `wait_${owed}`);
  return owed !== null;
}

/** What keeps a running item without a pending approval from a restart. */
async function owedAnswer(tx: Tx, itemId: string, inspected: readonly RunId[]) {
  const [wait] = await tx.query(sql.heldForOwner, itemId, inspected);
  if (wait) return wait;
  const [item] = await tx.query(storedItem, itemId);
  if (item?.workType !== "research") return null;
  const visit = item.route.at(-1);
  if (visit?.stageId === "brief") {
    const [brief] = await tx.query(researchResult, itemId, null);
    const undecided = brief && brief.mediaKind !== "research_direction" && !(await tx.query(direction, itemId)).length;
    return undecided ? "held" : null;
  }
  if (
    visit?.stageId === "review" &&
    !(await tx.query(outputs, itemId)).some((o) => o.outputId === "report" && o.traversalId === visit.traversalId)
  )
    return "review";
  return null;
}

async function stopRuns(tx: Tx, { unfinished, fences, abandon }: Held) {
  for (const runId of unfinished) {
    // As a stop does, so a turn that comes late is refused.
    const held = fences.get(runId);
    if (held?.active) await tx.query(runs.advanceFence, runId, held.fence.generation, null, "stop", held.terminal);
    await tx.query(runs.transition, runId, JSON.stringify({ tag: "cancelled", runId }));
    await tx.query(runs.endTokens, runId);
    await tx.query(sql.abandonReserved, runId);
    await closeHandoff(tx, runId);
  }
  for (const candidate of abandon) await abandonTurn(tx, candidate);
}

const unconfirmedClosure = (itemId: string) => `Cannot confirm workflow closure for ${itemId}`;

/** Inspect outside transactions. Restart open items only after confirmed closure and cleanup. */
export async function recoverStageTurns(
  ctx: ProjectContext,
  options: {
    inspect(target: WorkflowTarget, deadline: number): Promise<WorkflowPresence>;
    canAbandon?: CanAbandon;
    /** Keep across sweeps of one project so a blocked page cannot hide later runs. */
    progress?: { afterRunId?: string; reported: Set<string> };
    clean(runIds: readonly RunId[]): Promise<boolean>;
    probe(operationId: string): Promise<void>;
    report(line: string): void;
    signal: AbortSignal;
  },
) {
  const { run } = repository(ctx);
  const { progress = { reported: new Set<string>() } } = options;
  const reports = { reported: progress.reported, report: options.report };
  const check = { canAbandon: options.canAbandon, signal: options.signal, reports };
  const inspect: Inspect = (target) => options.inspect(target, Date.now() + 30_000);
  const probed = new Set<string>();
  for (const turn of await run((tx) => tx.query(activeTurns))) {
    if (options.signal.aborted) break;
    const { itemId, traversalId } = turn;
    try {
      const accepted =
        turn.endReason?.split(":")[0] === WORKFLOW_END_UNPROVEN || turn.acceptedReason === acceptMissingReason(itemId);
      const ended = over(turn);
      const confirmed = await confirmClosed(ctx, turn, ended && accepted, inspect, check);
      if (!ended && typeof confirmed === "string")
        await run((tx) => tx.query(sql.markMissing, itemId, confirmed === WORKFLOW_MISSING ? WORKFLOW_MISSING : null));
      if (confirmed === "uncertain") continue;
      if (confirmed === WORKFLOW_MISSING) {
        options.report(unconfirmedClosure(itemId));
        continue;
      }
      for (const id of ended ? await run((tx) => tx.query(pendingShipment, itemId)) : []) {
        if (options.signal.aborted) return;
        probed.add(id);
        await options.probe(id);
      }
      if (options.signal.aborted) return;
      // Check the host again after committing the fence. A delayed provision checks it after writing its marker.
      const ready = await run(async (tx) => {
        const held = await holdLost(tx, confirmed);
        if (!held || (ended && (await tx.query(pendingShipment, itemId)).length)) return false;
        if (!ended && !confirmed.execution) {
          await tx.query(sql.markMissing, itemId, WORKFLOW_MISSING);
          reportOnce(reports, `Cannot recover ${itemId}: missing execution ID, start or position. Will retry.`);
          return false;
        }
        if (!ended && (await heldForAnswer(tx, confirmed, held))) return false;
        await stopRuns(tx, held);
        if (!ended) return true;
        for (const { scope } of held.approvals)
          await saveApproval(tx, ctx.projectId, { tag: "voided", scope, cause: "item_cancelled" });
        if (!turn.needsHost && traversalId) await tx.query(releaseStageTurn, itemId, traversalId);
        return turn.needsHost;
      });
      if (!ready || options.signal.aborted) continue;
      if ((ended || confirmed.inspected.length) && !(await options.clean(confirmed.inspected))) continue;
      const restarted = await run(async (tx) => {
        const held = await holdLost(tx, confirmed);
        if (!held || held.unfinished.length || options.signal.aborted) return;
        if (!ended) {
          if (await heldForAnswer(tx, confirmed, held)) return;
          const id = confirmed.execution;
          const queued = id ? (await tx.query(sql.restart, itemId, id))[0] : undefined;
          if (queued === undefined) {
            await tx.query(sql.markMissing, itemId, WORKFLOW_MISSING);
            reportOnce(reports, `Cannot recover ${itemId}: missing execution ID, start or position. Will retry.`);
          } else if (queued) {
            await tx.query(sql.markMissing, itemId, "wait_restart");
            return true;
          }
        } else if (traversalId && !held.approvals.length && !(await tx.query(pendingShipment, itemId)).length)
          await tx.query(releaseStageTurn, itemId, traversalId);
      });
      if (restarted)
        options.report(`Ticket ${itemId} lost its workflow. Queued a restart from its last saved position.`);
    } catch (error) {
      rethrowInterruption(error, options.signal);
      options.report(`Stage turn inspection failed for ${itemId}. Will retry.`);
    }
  }
  if (options.signal.aborted) return;
  for (const id of await run((tx) => tx.query(endedPublications, null))) {
    if (options.signal.aborted) return;
    if (probed.has(id)) continue;
    try {
      await options.probe(id);
    } catch (error) {
      rethrowInterruption(error, options.signal);
      options.report(`Publication cleanup failed for operation ${id}. Will retry.`);
    }
  }
  // A later stage can have released the claim before the run gave back its logical turn.
  if (!options.canAbandon || options.signal.aborted) return;
  const deadline = Date.now() + 30_000;
  const expired = () => options.signal.aborted || Date.now() >= deadline;
  const page = await run((tx) => tx.query(sql.leftovers, progress.afterRunId ?? ""));
  const full = page.length === sql.leftoverLimit;
  if (full)
    reportOnce(
      reports,
      `Reached the limit of ${sql.leftoverLimit} reserved turns. Continuing by run ID on the next sweep.`,
    );
  for (const candidate of page) {
    if (expired()) return;
    const { runId } = candidate;
    // A single slow history must not keep the next sweep from reaching later runs.
    progress.afterRunId = runId;
    let found: WorkflowPresence;
    try {
      found = await options.inspect({ kind: "run", runId }, deadline);
    } catch (error) {
      rethrowInterruption(error, options.signal);
      options.report(`Turn inspection failed for ${runId}. Will retry.`);
      return;
    }
    if (found.state === "open") continue;
    if (found.state !== "closed") {
      reportOnce(
        reports,
        `Run ${runId} has a reserved turn. Workflow history is ${found.state}. Check the Temporal server and namespace. Ending the item cannot release this turn without proof of closure.`,
      );
      continue;
    }
    if (expired()) return;
    if (!(await canRecover(candidate, check))) continue;
    if (expired()) return;
    try {
      await run(async (tx) => {
        if ((await tx.query(runs.holdFence, runId))[0]) await abandonTurn(tx, candidate);
      });
    } catch (error) {
      rethrowInterruption(error, options.signal);
      options.report(`Turn inspection failed for ${runId}. Will retry.`);
    }
  }
  if (!full) progress.afterRunId = "";
}

export type Standstill = "answer" | "restart" | "lost" | "unknown";

/** Whether the item waits for runs alone, all have closed and the sweep would restart it once its workflow has, too. */
async function canRestart(tx: Tx, itemId: string, waits: sql.ItemWaits, started = waits.runIds) {
  if (waits.approvalId || waits.direction || waits.stepIds.length || !waits.runClosed) return false;
  const known = await tx.query(sql.itemRuns, itemId, started);
  if (known.some((r) => r.foreign)) return false;
  const inspected = known.map((r) => r.runId);
  return !(await owedAnswer(tx, itemId, inspected)) && (await tx.query(sql.restartable, itemId)).length > 0;
}

/**
 * The last check before the workflow of an item is ended that `settleStandstill` would restart. `started` are the runs
 * in its history. The sweep needs proof that each has closed, and the server forgets a run after a while.
 */
export async function confirmRestart(
  ctx: ProjectContext,
  itemId: string,
  waits: sql.ItemWaits,
  started: readonly string[],
  inspect: Inspect,
): Promise<boolean> {
  if (typeof (await confirmChildren(ctx, itemId, started, false, false, inspect)) === "string") return false;
  return repository(ctx).run(async (tx) => {
    const [found] = await tx.query(sql.standing, itemId, JSON.stringify(waits));
    if (!found || found.held || found.sending || found.answerId) return false;
    return canRestart(tx, itemId, waits, started);
  });
}

/**
 * Why an open item that its workflow leaves waiting stands still, or null when it may still go on or is held on purpose.
 * `answer`: an answer is stored and no longer on its way, but the item still waits, so it is sent once more.
 * `restart`: it waits for runs alone, all ended without one, and once its workflow is ended the sweep starts it again.
 * `lost`: something that it waits for has ended without one, but only the owner can help. `unknown`: no answer is
 * stored, or the repeat didn't help either.
 */
export function settleStandstill(
  ctx: ProjectContext,
  itemId: string,
  waits: sql.ItemWaits,
): Promise<Standstill | null> {
  return repository(ctx).run(async (tx) => {
    const [found] = await tx.query(sql.standing, itemId, JSON.stringify(waits));
    if (!found) throw new Error("Missing waits");
    if (found.held || found.sending) return null;
    if (found.answerId) return (await tx.query(sql.sendAgain, found.answerId))[0] ? "answer" : "unknown";
    if (waits.runClosed || waits.closedStepIds.length)
      return (await canRestart(tx, itemId, waits)) ? "restart" : "lost";
    return found.expected || (waits.approvalId && !waits.approved) || waits.stepIds.length ? "unknown" : null;
  });
}

/** Stores for the status of each item why it stands still, or that it doesn't. */
export const noteStandstills = (ctx: ProjectContext, found: ReadonlyMap<string, Standstill | null>) =>
  repository(ctx).run((tx) =>
    tx.query(
      sql.noteStandstills,
      JSON.stringify(Object.fromEntries([...found].map(([itemId, why]) => [itemId, why && `wait_${why}`]))),
    ),
  );

const clear: Labels = { sensitive: false, untrusted: false, sSources: [], uSources: [] };

export type LostMove = "cancelled" | "paused" | "running";

/** Whether the sweep has already queued the restart of the closed execution. Call it under the locks of `holdLost`. */
export const hasRestart = async (tx: Tx, { itemId, execution }: LostItem) =>
  execution !== undefined && (await tx.query(sql.restartOf, itemId, execution)).length > 0;

/**
 * Cancels, pauses or resumes the item under the locks of `holdLost`, on the owner's command that the receipt is of.
 * The sweep leaves a paused item alone and restarts a running one.
 */
export async function moveLost(
  tx: Tx,
  ctx: ProjectContext,
  { itemId, status, revision, unproven }: LostItem,
  held: Held,
  receipt: CommandReceipt,
  commandKey: string,
  to: LostMove,
) {
  const { projectId } = ctx;
  const { approvals: open, cursor, unfinished } = held;
  const ends = to === "cancelled";
  if (ends) {
    // Stop further use of approvals and run tokens. A retained claim still holds its slot.
    for (const { scope } of open) await saveApproval(tx, projectId, { tag: "voided", scope, cause: "item_cancelled" });
    await stopRuns(tx, held);
  }
  // An acceptance after the end is recorded by the applied command at this revision.
  if (over({ status })) return;
  const [operationId] = await tx.query(sql.sentOperation, itemId);
  const reason = unproven ? WORKFLOW_END_UNPROVEN : operationId === undefined ? WORKFLOW_GONE : GONE_WHILE_SHIPPING;
  if (!validateItemId(itemId)) throw new Error("Invalid lost item");
  const request: TransitionRecordRequest = {
    projectId,
    itemId,
    workflowId: `wi/${itemId}`,
    effectSeq: revision,
    fromState: status,
    expectedRevision: revision,
    commandKey,
    // Closing a delivered item keeps the delivery and its outline.
    toState: status === "delivered" ? "closed" : to,
    ...(ends &&
      (status !== "delivered" || unproven) && {
        reasonRef: operationId === undefined ? reason : `${reason}:${operationId}`,
      }),
  };
  const eventId = `lost-${digest([projectId, itemId, commandKey]).slice(7)}`;
  if (!validateTransitionRecordRequest(request) || !validateId(eventId)) throw new Error("Invalid move of a lost item");
  const projected = await itemArea(tx, projectId).projectTransition(request, {}, eventId);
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
  const end = { endedWithoutWorkflow: true, cancelledRuns: unfinished, ...(unproven && { workflowEndUnproven: true }) };
  const statement = JSON.stringify(ends ? end : {});
  await publishEntries(tx, projectId, actor, transitionEntries(request, fact, statement, cursor, projected));
}
