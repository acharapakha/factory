import {
  type AcceptedRevision,
  type BoundIntakeSignal,
  type CommandReceipt,
  type IntakeRecord,
  type ItemState,
  type Labels,
  type MainVerificationRequest,
  type QuotaQuery,
  type Ref,
  type RepairStart,
  validateContract,
  validateId,
  validateItemId,
  validateWorkTicketUrl,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import type { Result } from "@acharapakha/factory-contracts/kernel";
import type { ProjectContext } from "../bindings.ts";
import { installedPool } from "../statements/capacity.ts";
import * as sql from "../statements/intakes.ts";
import { item, pendingShipment } from "../statements/items.ts";
import { projectActive } from "../statements/project-active.ts";
import { placeChoice, readSetup } from "../statements/projects.ts";
import type { QuotaAccount } from "../statements/quota.ts";
import { release as storedRelease } from "../statements/releases.ts";
import { itemLabels } from "../statements/run-evidence.ts";
import { clock } from "../statements/step-up.ts";
import type { Tx } from "../transaction.ts";
import { rejectNul, repository } from "./activity.ts";
import { labelCursor } from "./evidence.ts";
import { enqueueIntent } from "./outbox.ts";
import { lockQuotaAccount } from "./quota.ts";
import { type CommandRequest, disposeCommand } from "./receipts.ts";
import { invalid } from "./refusal.ts";
import { runtimeReleaseOf } from "./releases.ts";
import { json } from "./runs.ts";

export type { AdmissionPolicy, Intake, IntakeTicket } from "../statements/intakes.ts";

/** The states an item never leaves. A delivered item is still observed. */
const ended = ["failed", "closed", "cancelled"];
/** The start found the ticket's item still at work. */
export const DUPLICATE_START = "duplicate_start";
/** No place is free. The oldest holder's ID follows after a colon unless every place is reserved. */
export const OPEN_ITEM = "open_item";
export const MACHINE_TICKET_OPEN = "machine_ticket_open";
/** The project got another file after the caller read its setup. */
export const PROJECT_CHANGED = "project_changed";
/** The start could not be handed to the item's workflow. */
export const START_NOT_DELIVERED = "start_not_delivered";
/** The ticket's open item runs under another work type. The item's ID follows after a colon. */
export const WORK_TYPE_MISMATCH = "work_type_mismatch";
/** The loaded ticket definition does not belong to the project's live release. */
export const WORK_TYPE_RELEASE_MISMATCH = "work_type_release_mismatch";

interface Source {
  readonly connectorInstanceId: string;
  readonly sourceObjectId: string;
  readonly ticket: sql.IntakeTicket;
  /** Read before the ticket. Without a version, every confirmation of this issue counts as newer. */
  readonly trackerVersion?: number;
  readonly workType: string;
  /** Of the setup that the start was made from. If the project has another one by now, the start is refused. */
  readonly setupDigest?: string;
  /** The active release that matched the caller's loaded packs before it read the ticket. */
  readonly releaseId?: string;
}
interface Start {
  readonly itemId: string;
  readonly [field: string]: unknown;
}

export function itemRef(projectId: string, kind: "item" | "running_item", itemId: string, provenanceRef: string): Ref {
  const labels: Labels = { untrusted: false, sensitive: false, uSources: [], sSources: [] };
  const ref = {
    projectId,
    kind,
    id: itemId,
    schemaId: "urn:factory:work:WorkStatus:1",
    labels,
    provenanceRef,
  };
  if (!isRef(ref)) throw new Error("Invalid item reference");
  return ref;
}
const isRef = (value: object): value is Ref => validateContract("urn:factory:common:Ref:1", value).ok;

/** Whether an item can't do anything any more, so that a new one may start. */
export const over = (item: ReturnType<typeof sql.openTries.decode> | { status: ItemState }) =>
  item.status === null ? item.record.disposition === "dismissed" || item.undelivered : ended.includes(item.status);

export const activeTries = async (query: Tx["query"]) =>
  (await query(sql.openTries)).filter((found) => found.status !== null || !over(found));

const MAX_TRIES = 3;
/** The owner's no or end, a protected value and a spending limit. Only a person may go on after one of these. */
const FINAL = new Set([
  "rejected",
  "direction_declined",
  // It can have been a no.
  "answer_unreadable",
  "workflow_gone",
  "workflow_gone_while_shipping",
  "workflow_end_unproven",
  "protected_value_shown",
  "spend_limit",
  "spend_unknown",
]);
/** The repository could not be fetched, so the try ended before it had an item. */
const NOT_FETCHED = "source_update_failed";

/** Whether how a suggestion's last try ended lets the factory start it again. */
function mayTryAgain(
  { status, endReason, record }: Pick<ReturnType<typeof sql.latestTry.decode>, "status" | "endReason" | "record">,
  counted: number | undefined,
) {
  if (counted === undefined || counted >= MAX_TRIES) return false;
  if (status === null) return record.disposition === "dismissed" && record.rejectionRef === NOT_FETCHED;
  // A reason can have a case after it, and that case can be the owner's no.
  return status === "failed" && endReason !== null && !endReason.split(":").some((part) => FINAL.has(part));
}

async function canRetry(tx: Tx, id: string, last: ReturnType<typeof sql.latestTry.decode>) {
  return (
    !last.takenOver &&
    mayTryAgain(last, (await tx.query(sql.countedSuggestionTries, SUGGESTION_SOURCE, id))[0]) &&
    !(await tx.query(sql.ruledOut, last.itemId))[0]
  );
}

/** Read the latest try of a suggestion and whether an automatic start may replace it. */
export async function suggestionTry(tx: Tx, id: string) {
  const [last] = await tx.query(sql.latestTry, SUGGESTION_SOURCE, id);
  if (!last) return null;
  const { itemId, status } = last;
  if (!validateItemId(itemId)) throw new Error("Invalid suggestion work item");
  const failed = !last.takenOver && (status === "failed" || status === "cancelled" || (status === null && over(last)));
  return { itemId, status, failed, retryable: failed && (await canRetry(tx, id, last)) };
}

/** The oldest ticket at work in this project, if there is one. */
export const openTicket = async (query: Tx["query"]) => (await activeTries(query))[0];

/** Projects without a policy, including those set up before the table existed, keep their original behaviour. */
export async function policy(tx: Tx): Promise<sql.AdmissionPolicy> {
  return (await tx.query(sql.admissionPolicy))[0] ?? { mode: "manual", maxOpen: 1, revision: 0, draining: false };
}

export async function agentLimit(tx: Tx, maxOpen: number) {
  const installed = (await tx.query(installedPool))[0]?.totalSlots ?? 2;
  return { installed, limit: Math.min(maxOpen, installed) };
}

type Active = Awaited<ReturnType<typeof activeTries>>;

// New starts come after every request. A delivery returning to work only yields to earlier ones.
export async function takenPlaces(tx: Tx, active: Active, returning?: string) {
  const waits = new Map((await tx.query(sql.deliveryWaits)).map(({ itemId, requestedAt }) => [itemId, requestedAt]));
  const before = returning === undefined ? null : waits.get(returning);
  if (before === undefined) throw new Error("Missing delivery wait");
  const working = active.filter(({ itemId }) => !waits.has(itemId));
  const reserved = active.filter(({ itemId }) => {
    const requested = waits.get(itemId);
    return itemId !== returning && requested && (before === null || requested < before);
  });
  return { working, count: working.length + reserved.length };
}

async function agentPlaces(tx: Tx, active: Active, maxOpen: number) {
  const pending = active.filter((row) => row.status !== "delivered" && !over(row)).map(({ itemId }) => itemId);
  const [occupied] = await tx.query(sql.occupiedAgents, pending);
  if (occupied === undefined) throw new Error("Missing agent count");
  const { limit } = await agentLimit(tx, maxOpen);
  return Math.max(0, limit - occupied);
}

/** Where new tickets work: the owner's last confirmed choice, else what the file said at setup. */
export async function runPlaceIn(tx: Tx) {
  const [setup] = await tx.query(readSetup);
  if (!setup) return undefined;
  const file = setup.setup.run === "machine" ? "machine" : "sandbox";
  const chosen = (await tx.query(placeChoice))[0];
  return { place: chosen?.place ?? file, file, choices: chosen?.choices ?? 0, chosen: !!chosen } as const;
}

/**
 * May this project open another ticket now? Start, the automatic starter, status and a return ask here.
 * A machine project takes another only when no ticket is open, also none in delivery or verification. That is a
 * default for calm, not a safety rule: two at once could find a fixed port in use, and as far as the code shows damage
 * nothing. The repair of a failed main branch is the exception: it opens beside the ticket, as it exceeds any limit.
 */
async function ticketRoom(tx: Tx, active: Active) {
  const machine = (await runPlaceIn(tx))?.place === "machine";
  const maxOpen = machine ? 1 : (await policy(tx)).maxOpen;
  const { working, count } = await takenPlaces(tx, active);
  // Delivery and verification free a place, but not the machine's one.
  return { machine, maxOpen, working, free: Math.max(0, maxOpen - (machine ? active.length : count)) };
}

/** A hint before asking the tracker. Zero machine places means an open ticket, so the queue can identify who is waiting. */
export async function automaticPlaces(
  tx: Tx,
  updateWaiting: () => boolean,
): Promise<number | { readonly machinePlaces: 0 | 1 }> {
  if (updateWaiting()) return 0;
  const { mode, draining } = await policy(tx);
  if (mode !== "auto" || draining || !(await tx.query(projectActive))[0]) return 0;
  const { machine, maxOpen, working, free } = await ticketRoom(tx, await activeTries(tx.query));
  if (!free) return machine ? { machinePlaces: 0 } : 0;
  const places = Math.min(free, await agentPlaces(tx, working, maxOpen));
  return machine && places ? { machinePlaces: 1 } : places;
}

/** Every open item, including a start still with the relay or a delivery that waits without a place. Other work can still prevent shutdown. */
export function readAdmission(ctx: ProjectContext) {
  return repository(ctx).snapshot(async (tx) => {
    const active = await activeTries(tx.query);
    return {
      ...(await policy(tx)),
      maxOpen: (await ticketRoom(tx, active)).maxOpen,
      ...(!(await tx.query(projectActive))[0] && { draining: true }),
      activeItemIds: active.map(({ itemId }) => itemId),
    };
  });
}

/** The command receipt and the change commit together. Draining and reopening leave the owner's choices alone. */
export async function changeAdmission(ctx: ProjectContext, request: CommandRequest, resultingRef: Ref) {
  const { owner, ownerChannel } = repository(ctx);
  if (!owner || !ownerChannel) invalid("Verified owner required");
  const command = structuredClone(request);
  const ref = structuredClone(resultingRef);
  const { operationName, payload } = command;
  if (!payload || typeof payload !== "object") invalid("Invalid admission change");
  return disposeCommand(ctx, command, async (tx) => {
    await tx.query(sql.lockStarts, ctx.projectId);
    const current = await policy(tx);
    let { mode, maxOpen, draining, revision } = current;
    if (operationName === "DrainAdmission" && "draining" in payload && typeof payload.draining === "boolean") {
      draining = payload.draining;
    } else if (
      operationName === "SetAdmission" &&
      "mode" in payload &&
      (payload.mode === "manual" || payload.mode === "auto") &&
      "maxOpen" in payload &&
      typeof payload.maxOpen === "number" &&
      Number.isSafeInteger(payload.maxOpen) &&
      payload.maxOpen >= 1 &&
      payload.maxOpen <= 2_147_483_647
    ) {
      mode = payload.mode;
      maxOpen = payload.maxOpen;
    } else invalid("Invalid admission change");
    if (current.mode !== mode || current.maxOpen !== maxOpen || current.draining !== draining) {
      // Serialize changes to the agent limit with grants across all profiles.
      if (current.maxOpen !== maxOpen) await labelCursor(tx);
      revision++;
      await tx.query(sql.saveAdmissionPolicy, ctx.projectId, mode, maxOpen, revision, draining);
    }
    return { variant: "applied", resultingRef: { ...ref, revision: String(revision) } };
  });
}

export function readOpenIntake(ctx: ProjectContext): Promise<sql.Intake | undefined> {
  return repository(ctx).run((tx) => openTicket(tx.query));
}

/** The tracker's tickets that the project works on, in one read. Unlike for a start, a delivered item is done here. */
export async function ticketsAtWork(tx: Tx, connectorInstanceId: string) {
  const keys = (rows: readonly sql.Intake[]) =>
    new Map(rows.map(({ record, ticket }) => [record.sourceObject.sourceObjectId, ticket.identifier]));
  const takenOver = keys(await tx.query(sql.heldTickets, connectorInstanceId));
  const working = (await activeTries(tx.query)).filter(
    ({ status, record: { sourceObject } }) =>
      status !== "delivered" &&
      sourceObject.connectorInstanceId === connectorInstanceId &&
      !takenOver.has(sourceObject.sourceObjectId),
  );
  return { working: keys(working), takenOver };
}

/** Explain the same stored blockers to the queue and to admission under its start lock. */
export async function blockerRefusals(tx: Tx, connectorInstanceId: string, ids: readonly string[], active?: Active) {
  const refusals = new Map<string, "blocker_open" | "blocker_unknown">();
  if (!ids.length) return refusals;
  const wanted = new Set(ids);
  for (const {
    record: { sourceObject },
  } of active ?? (await activeTries(tx.query))) {
    if (sourceObject.connectorInstanceId === connectorInstanceId && wanted.has(sourceObject.sourceObjectId))
      refusals.set(sourceObject.sourceObjectId, "blocker_open");
  }
  const remaining = ids.filter((id) => !refusals.has(id));
  if (remaining.length)
    for (const id of await tx.query(sql.unconfirmedBlockers, connectorInstanceId, remaining))
      refusals.set(id, "blocker_unknown");
  return refusals;
}

type OwnerStart = [
  request: CommandRequest,
  input: Source,
  build: (tryNumber: number) => Result<Start, string>,
  refuse: (reason: string) => NonNullable<CommandReceipt["decline"]>,
  ready?: () => boolean,
];
interface AutomaticStart extends Automatic {
  readonly source: Source & { setupDigest: string; releaseId: string; trackerVersion: number };
  readonly build: (tryNumber: number) => Result<Start, string>;
  readonly ready: () => boolean;
}
interface Automatic {
  readonly blockerIds: readonly string[];
  readonly account: QuotaQuery;
  readonly deadlines: (account: QuotaAccount) => { limit: number; outage: number };
}
type Decision =
  | { variant: "applied"; resultingRef: Ref }
  | { variant: "refused"; reason: string; unroutable?: boolean; itemId?: string; intakeId?: string };

/** A service has no command receipt. Only a successful claim leaves an intake and relay entry. */
export function submitIntake(ctx: ProjectContext, automatic: AutomaticStart): Promise<Decision>;
/**
 * The first start stores the ticket, its intake and the start for the relay,
 * in one transaction. A second start of its ticket with the same work type is stored as a duplicate, and its receipt
 * names the item; one with another work type is refused with the name of the open item.
 * At capacity, a start of another ticket is refused naming the oldest occupied place, if any.
 * After the end of an item the next start is a new try with an item ID of its own.
 * `build` makes the start of one try. What it refuses becomes the receipt's refusal.
 */
export function submitIntake(ctx: ProjectContext, ...request: OwnerStart): Promise<CommandReceipt>;
export async function submitIntake(
  ctx: ProjectContext,
  ...args: OwnerStart | [AutomaticStart]
): Promise<Decision | CommandReceipt> {
  if (args.length === 1) return admitAuto(ctx, args[0]);
  const [request, input, build, refuse, ready = () => true] = args;
  const decide = startIntake(ctx, input, build, ready);
  return disposeCommand(ctx, request, async (tx, key) => {
    const result = await decide(tx, key);
    if (result.variant === "applied") return result;
    const decline = refuse(result.reason);
    return { variant: "declined", decline: result.unroutable ? { ...decline, code: "unroutable" } : decline };
  });
}

function admitAuto(
  ctx: ProjectContext,
  { source: input, build, ready, blockerIds, account, deadlines }: AutomaticStart,
) {
  const { actor, client, run } = repository(ctx);
  if (client || actor.kind !== "service") invalid("Service required");
  const { sourceObjectId } = input;
  if (!input.setupDigest || !input.releaseId || !blockerIds.every(validateId) || blockerIds.includes(sourceObjectId))
    invalid("Invalid automatic start");
  const decide = startIntake(ctx, input, build, ready, { ...structuredClone({ blockerIds, account }), deadlines });
  return run((tx) => decide(tx));
}

function startIntake(
  ctx: ProjectContext,
  input: Source,
  build: (tryNumber: number) => Result<Start, string>,
  ready: () => boolean,
  auto?: Automatic,
) {
  const source = structuredClone(input);
  const { projectId } = ctx;
  const { connectorInstanceId, sourceObjectId, ticket, workType, setupDigest, releaseId } = source;
  if (!validateId(connectorInstanceId) || !validateId(sourceObjectId) || !validateId(workType))
    throw new Error("Invalid intake source");
  if (ticket.tracker && (!validateId(ticket.tracker.teamId) || !validateId(ticket.tracker.stateId)))
    throw new Error("Invalid initial tracker state");
  if (ticket.url !== undefined && !validateWorkTicketUrl(ticket.url)) throw new Error("Invalid tracker address");
  rejectNul(ticket);
  const refused = (reason: string): Decision => ({ variant: "refused", reason });
  return async (tx: Tx, command?: string): Promise<Decision> => {
    await tx.query(sql.lockStarts, projectId);
    const [activeProject] = await tx.query(projectActive);
    if (auto && !activeProject) return refused("project_suspended");
    if (!activeProject || !ready()) return { variant: "refused", reason: "project_not_ready", unroutable: true };
    const { draining, mode, revision } = await policy(tx);
    if (draining) return refused("admission_draining");
    if (repository(ctx).updateWaiting()) return refused("update_waiting");
    if (auto) {
      if (mode !== "auto") return refused("manual_mode");
      // Accounting locks its row before labels. Stage changes and host cleanup hold the label lock.
      const account = await lockQuotaAccount(tx, projectId, auto.account);
      await labelCursor(tx);
      const [now] = await tx.query(clock);
      if (now === undefined) throw new Error("Missing database time");
      const { limit, outage } = auto.deadlines(account);
      // A retro without readable work ends at its admission, before any agent needs the account.
      if (!ticket.objective.nothingReadable) {
        if (limit > now) return refused("quota_limited");
        if (outage > now) return refused("provider_unavailable");
      }
    }
    // Reading the ticket takes a while. The setup can't change any more now, because this holds the project's row.
    const [setup] = await tx.query(readSetup);
    if (setupDigest !== undefined && setup?.digest !== setupDigest) return refused(PROJECT_CHANGED);
    if (releaseId !== undefined) {
      const release = await runtimeReleaseOf(tx);
      if (!release || release.revoked) return refused(WORK_TYPE_RELEASE_MISMATCH);
      if (release.releaseId !== releaseId) {
        const [earlier] = await tx.query(storedRelease, releaseId, null);
        if (!earlier || earlier.reason !== null) return refused(WORK_TYPE_RELEASE_MISMATCH);
      }
    }
    const [last] = await tx.query(sql.latestTry, connectorInstanceId, sourceObjectId);
    if (last?.takenOver && !auto) return refused("ticket_taken_over");
    const active = await activeTries(tx.query);
    const running = last !== undefined && active.some(({ itemId }) => itemId === last.itemId);
    if (
      auto &&
      last &&
      (connectorInstanceId !== SUGGESTION_SOURCE || running || !(await canRetry(tx, sourceObjectId, last)))
    )
      return { variant: "refused", reason: "earlier_try", itemId: last.itemId, intakeId: last.record.intakeId };
    const { machine, maxOpen, working, free } = await ticketRoom(tx, active);
    const [holder] = active;
    // Said before the blockers: the machine's ticket is what such a project waits for.
    if (machine && !running && !free && holder)
      return refused(auto ? MACHINE_TICKET_OPEN : `${OPEN_ITEM}:${holder.itemId}`);
    if (auto) {
      const blockers = await blockerRefusals(tx, connectorInstanceId, auto.blockerIds, active);
      const blocker = blockers.values().next().value;
      if (blocker) return refused(blocker);
      if (!(await agentPlaces(tx, working, maxOpen))) return refused("agent_busy");
    }
    if (running && last.workType !== workType) return refused(`${WORK_TYPE_MISMATCH}:${last.itemId}`);
    if (!running) {
      if (!free) return refused(working[0] ? `${OPEN_ITEM}:${working[0].itemId}` : OPEN_ITEM);
      if (last) {
        const [conflict] = await tx.query(
          sql.trackerStartConflict,
          connectorInstanceId,
          sourceObjectId,
          source.trackerVersion ?? 0,
        );
        if (conflict) return refused(conflict);
      }
    }
    const tryNumber = (last?.tryNumber ?? 0) + 1;
    const start = running ? undefined : build(tryNumber);
    if (start && !start.ok) return refused(start.error);
    const itemId = start?.value.itemId ?? last?.itemId;
    if (!validateItemId(itemId)) throw new Error("Invalid item start");

    return saveStart(
      tx,
      projectId,
      command ??
        `auto-${digest([projectId, connectorInstanceId, sourceObjectId, ...(last ? [tryNumber] : [])]).slice(7)}`,
      { ...source, ticket: auto ? { ...ticket, automaticRevision: revision } : ticket },
      itemId,
      tryNumber,
      start?.value,
    );
  };
}

async function saveStart(
  tx: Tx,
  projectId: ProjectContext["projectId"],
  key: string,
  { connectorInstanceId, sourceObjectId, ticket, workType }: Source,
  itemId: string,
  tryNumber: number,
  start?: Start,
): Promise<Extract<Decision, { variant: "applied" }>> {
  const running = !start;
  const intakeId = `intake-${key}`;
  const receivedAt = new Date().toISOString();
  const sourceEvent = {
    connectorInstanceId,
    sourceEventId: key,
    observedAt: receivedAt,
    provenanceRef: intakeId,
  };
  const record: IntakeRecord = {
    intakeId,
    sourceObject: { projectId, connectorInstanceId, sourceObjectId },
    sourceEvent,
    bindingRef: connectorInstanceId,
    contentRef: {
      projectId,
      kind: "ticket",
      id: intakeId,
      schemaId: "urn:factory:intake:IntakeRecord:1",
      labels: ticket.objective.labels,
      provenanceRef: intakeId,
    },
    ...(running ? { disposition: "dismissed", rejectionRef: DUPLICATE_START } : { disposition: "observed" }),
  };
  if (!validateContract("urn:factory:intake:IntakeRecord:1", record, { projectId }).ok)
    throw new Error("Invalid intake");
  await tx.query(
    sql.insertIntake,
    projectId,
    intakeId,
    connectorInstanceId,
    sourceObjectId,
    running ? null : tryNumber,
    itemId,
    workType,
    JSON.stringify(record),
    JSON.stringify(ticket),
    receivedAt,
  );
  if (start) {
    const signal: BoundIntakeSignal = { projectId, intakeId, bindingRef: connectorInstanceId, sourceEvent };
    // Without the receipt's key: the receipt is settled here, and the relay only reports the delivery.
    await enqueueIntent(tx, projectId, {
      kind: "dispatch",
      dedupeKey: intakeId,
      target: itemId,
      contract: "urn:factory:pipeline:BoundIntakeSignal:1",
      payload: json(signal),
      preconditions: { start: json(start) },
    });
  }
  return {
    variant: "applied",
    resultingRef: itemRef(projectId, running ? "running_item" : "item", itemId, intakeId),
  };
}

/** Resolve a takeover and, for a returned change, enqueue the continuation in one transaction. */
export function resolveTakenOverWork(ctx: ProjectContext, request: CommandRequest, checkLogin?: () => Promise<void>) {
  const { owner, ownerChannel, takeoverGrant, client, actor } = repository(ctx);
  const delegated = takeoverGrant && client?.origin === "mcp-takeover" && checkLogin !== undefined;
  if (!(owner && ownerChannel) && !delegated) invalid("Verified owner required");
  const { target, payload, operationName } = request;
  if (operationName !== "ReturnWork" || !validateItemId(target)) invalid("Invalid return");
  const change = payload === "done" ? undefined : payload;
  if (delegated && change === undefined) invalid("An MCP return requires a working folder");
  if (change !== undefined && !sql.isReturnedChange(change)) invalid("Invalid returned change");
  const refused = (reason: string) => ({
    variant: "declined" as const,
    decline: { code: "invalid_request" as const, recovery: { variant: "ref" as const, recoveryRef: reason } },
  });

  return disposeCommand(ctx, request, async (tx, key) => {
    await tx.query(sql.lockStarts, ctx.projectId);
    if (!(await tx.query(sql.unresolvedTakeover, target))[0]) return refused("return_requires_takeover");
    if (delegated && (await tx.query(item, target))[0]?.takeoverActorId !== actor.actorId)
      return refused("return_requires_takeover");
    await checkLogin?.();
    if ((await tx.query(pendingShipment, target)).length) return refused("takeover_pending_shipment");
    const original = await intakeOf(tx, target);
    if (!original) return refused("return_missing_intake");
    const { connectorInstanceId, sourceObjectId } = original.record.sourceObject;
    const [last] = await tx.query(sql.latestTry, connectorInstanceId, sourceObjectId);
    if (last?.itemId !== target) return refused("return_requires_latest");
    if (!change) {
      await tx.query(sql.resolveTakeover, ctx.projectId, target, "done", key);
      return { variant: "applied", resultingRef: itemRef(ctx.projectId, "item", target, key) };
    }
    const { draining } = await policy(tx);
    if (draining || repository(ctx).updateWaiting() || !(await tx.query(projectActive))[0])
      return refused("return_project_unavailable");
    if (!(await ticketRoom(tx, await activeTries(tx.query))).free) return refused("return_no_place");
    if ((await tx.query(sql.trackerStartConflict, connectorInstanceId, sourceObjectId, Number.MAX_SAFE_INTEGER)).length)
      return refused("tracker_write_unsettled");
    const [start] = await tx.query(sql.originalStart, original.record.intakeId, target, false);
    const [stored] = await tx.query(item, target);
    const base = stored?.route.findLast((step) => step.round)?.round?.baseRevision ?? original.baseRevision;
    if (
      start?.kind !== "start" ||
      start.itemId !== target ||
      start.projectId !== ctx.projectId ||
      start.recovery ||
      original.workType === "research" ||
      change.repository !== original.repository ||
      change.baseRevision !== base
    )
      return refused("return_missing_start");
    const tryNumber = (last.tryNumber ?? 0) + 1;
    const suffix = digest([ctx.projectId, connectorInstanceId, sourceObjectId, tryNumber]).slice(7);
    const itemId = `item-${suffix}`;
    const stagePlans = returnedPlans(start.stagePlans, suffix);
    if (!stagePlans) return refused("return_missing_start");

    if (
      original.ticket.objective.labels.sensitive ||
      (await tx.query(itemLabels, target)).some(({ sensitive }) => sensitive)
    )
      return refused("return_sensitive");
    const { automaticRevision: _automatic, ...ticket } = original.ticket;
    const [tracked] = ticket.tracker ? await tx.query(sql.trackerFacts, target) : [];
    const result = await saveStart(
      tx,
      ctx.projectId,
      key,
      {
        connectorInstanceId,
        sourceObjectId,
        workType: original.workType,
        ticket: {
          ...ticket,
          ...(ticket.tracker && tracked && { tracker: { ...ticket.tracker, stateId: tracked.expectedStateId } }),
          returned: change,
        },
      },
      itemId,
      tryNumber,
      { ...start, itemId, correlationId: `corr-${suffix}`, stagePlans, waiters: [] },
    );
    await tx.query(sql.resolveTakeover, ctx.projectId, target, itemId, key);
    return result;
  });
}

/** Standard ticket starts have independent tasks. Refuse an older plan with dependencies. */
function returnedPlans(plans: unknown, key: string) {
  if (!plans || typeof plans !== "object" || Array.isArray(plans)) return;
  const result: Record<string, unknown> = {};
  let sequence = 0;
  let ships = false;
  for (const [stage, plan] of Object.entries(plans)) {
    if (!plan || typeof plan !== "object" || !Array.isArray(plan.tasks)) return;
    if (plan.tasks.some((task: unknown) => !task || typeof task !== "object" || "dependsOn" in task)) return;
    ships ||= Array.isArray(plan.gates) && plan.gates.includes("ship_gate");
    result[stage] = {
      ...plan,
      tasks: plan.tasks.map((task: object) => ({ ...task, taskId: `task-${key}-${sequence++}` })),
    };
  }
  return ships ? result : undefined;
}

export const RETRO_SOURCE = "factory-retro";
export const SUGGESTION_SOURCE = "factory-suggestion";

/** A synthetic source has one try for the lifetime of the original, even if the host later selects another job. */
export const REPAIR_SOURCE = "factory-repair";

type RepairSource = {
  original: sql.Intake;
  target: AcceptedRevision["target"];
  start: Record<string, unknown>;
};

async function repairSource(tx: Tx, input: MainVerificationRequest): Promise<RepairSource | RepairStart> {
  const { itemId, revisionRef, traversalId } = input;
  const refused = { variant: "refused", reason: "ineligible" } as const;
  const original = await intakeOf(tx, itemId);
  if (original?.record.disposition !== "admitted" || original.record.sourceObject.connectorInstanceId === REPAIR_SOURCE)
    return refused;
  const merge = (await tx.query(sql.acceptedOnRoute, itemId)).find(
    (r) => r.revisionRef === revisionRef && r.traversalId === traversalId,
  );
  if (!merge) return refused;
  const [prior] = await tx.query(sql.latestTry, REPAIR_SOURCE, itemId);
  if (prior && validateItemId(prior.itemId)) return { variant: "started", repairItemId: prior.itemId };
  const { mode, draining } = await policy(tx);
  if (mode !== "auto" || !(await tx.query(projectActive))[0]) return { variant: "refused", reason: "admission_closed" };
  if (draining) return { variant: "refused", reason: "draining" };
  const [start] = await tx.query(sql.originalStart, original.record.intakeId, itemId, true);
  if (start?.kind !== "start" || start.itemId !== itemId || start.projectId !== input.projectId) return refused;
  return { original, target: merge.target, start };
}

export function readRepairSource(ctx: ProjectContext, input: MainVerificationRequest) {
  if (ctx.projectId !== input.projectId) invalid("Invalid repair project");
  return repository(ctx).snapshot((tx) => repairSource(tx, input));
}

/** Repeat the checks under the same lock as policy changes. Only this path may exceed max_open. */
export function submitRepair(
  ctx: ProjectContext,
  input: MainVerificationRequest,
  jobId: number,
  build: (source: RepairSource, key: string) => { ticket: sql.IntakeTicket; start: Start },
): Promise<RepairStart> {
  const { run, client, actor } = repository(ctx);
  if (
    client ||
    actor.kind !== "service" ||
    ctx.projectId !== input.projectId ||
    !Number.isSafeInteger(jobId) ||
    jobId < 1
  )
    invalid("Invalid repair");
  return run(async (tx) => {
    await tx.query(sql.lockStarts, ctx.projectId);
    const source = await repairSource(tx, input);
    if ("variant" in source) return source;
    if (repository(ctx).updateWaiting()) return { variant: "refused", reason: "update_waiting" };
    const key = digest([ctx.projectId, source.target.revision, jobId]).slice(7);
    const { ticket, start } = build(source, key);
    const repairItemId = start.itemId;
    if (
      ticket.tracker ||
      repairItemId !== `repair-${key}` ||
      !validateItemId(repairItemId) ||
      !validateId(ticket.identifier)
    )
      invalid("Invalid repair");
    rejectNul(ticket);
    await saveStart(
      tx,
      ctx.projectId,
      repairItemId,
      { connectorInstanceId: REPAIR_SOURCE, sourceObjectId: input.itemId, ticket, workType: source.original.workType },
      repairItemId,
      1,
      start,
    );
    return { variant: "started", repairItemId };
  });
}

/** The intake that made the item, with the ticket's text. Give the text on only with its labels. */
export async function readItemIntake(ctx: ProjectContext, itemId: string): Promise<sql.Intake | undefined> {
  if (!validateItemId(itemId)) throw new Error("Invalid item");
  return repository(ctx).run((tx) => intakeOf(tx, itemId));
}
export async function intakeOf(tx: Tx, itemId: string) {
  const [row] = await tx.query(sql.triesOfItems, [itemId]);
  if (!row) return undefined;
  const { status: _, ...intake } = row;
  return intake;
}

export async function readIntake(ctx: ProjectContext, intakeId: string): Promise<sql.Intake | undefined> {
  if (!validateId(intakeId)) throw new Error("Invalid intake");
  return repository(ctx).run(async (tx) => (await tx.query(sql.byIntake, intakeId))[0]);
}

export type AdmissionOutcome =
  | { readonly variant: "admitted"; readonly repository: string; readonly baseRevision: string }
  | { readonly variant: "dismissed" | "held"; readonly reason: string };

/** Only admission and dismissal are final. */
export async function recordAdmission(
  ctx: ProjectContext,
  intakeId: string,
  outcome: AdmissionOutcome,
): Promise<sql.Intake> {
  const detail = outcome.variant === "admitted" ? [outcome.repository, outcome.baseRevision] : [outcome.reason];
  if (!validateId(intakeId) || !detail.every((value) => validateId(value))) throw new Error("Invalid admission");
  return repository(ctx).run(async (tx) => {
    await tx.query(sql.lockStarts, ctx.projectId);
    const [intake] = await tx.query(sql.byIntake, intakeId);
    if (!intake) throw new Error("Unknown intake");
    if (intake.record.disposition !== "observed" && intake.record.disposition !== "held") return intake;
    const { itemId } = intake;
    if (!validateItemId(itemId)) throw new Error("Invalid stored intake");
    const { rejectionRef: _, ...original } = intake.record;
    const record: IntakeRecord =
      outcome.variant === "admitted"
        ? { ...original, disposition: "admitted", admittedItemId: itemId }
        : { ...original, disposition: outcome.variant, rejectionRef: outcome.reason };
    if (!validateContract("urn:factory:intake:IntakeRecord:1", record, { projectId: ctx.projectId }).ok)
      throw new Error("Invalid intake");
    const source =
      outcome.variant === "admitted"
        ? { repository: outcome.repository, baseRevision: outcome.baseRevision }
        : { repository: null, baseRevision: null };
    if (outcome.variant === "admitted" && intake.tryNumber !== null && intake.tryNumber > 1) {
      const { connectorInstanceId, sourceObjectId } = intake.record.sourceObject;
      await tx.query(sql.supersedeEarlierTries, connectorInstanceId, sourceObjectId, intake.tryNumber);
    }
    await tx.query(sql.settleIntake, intakeId, JSON.stringify(record), source.repository, source.baseRevision);
    return { ...intake, record, ...source };
  });
}
