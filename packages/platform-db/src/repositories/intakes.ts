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
  type RunId,
  validateContract,
  validateId,
  validateItemId,
  validateTakeOverWork,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import type { Result } from "@acharapakha/factory-contracts/kernel";
import type { ProjectContext } from "../bindings.ts";
import { installedPool } from "../statements/capacity.ts";
import * as sql from "../statements/intakes.ts";
import { pendingShipment } from "../statements/items.ts";
import { projectActive } from "../statements/project-active.ts";
import { readSetup } from "../statements/projects.ts";
import type { QuotaAccount } from "../statements/quota.ts";
import { release as storedRelease } from "../statements/releases.ts";
import { clock } from "../statements/step-up.ts";
import type { Tx } from "../transaction.ts";
import { rejectNul, repository } from "./activity.ts";
import { labelCursor } from "./evidence.ts";
import { enqueueIntent } from "./outbox.ts";
import { lockQuotaAccount } from "./quota.ts";
import { type CommandRequest, disposeCommand, disposeWithin, replayCommand } from "./receipts.ts";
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

function itemRef(projectId: string, kind: "item" | "running_item", itemId: string, provenanceRef: string): Ref {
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

/** The first command keeps its time, including when a repeat uses a fresh command ID. */
export async function takeOverWork(
  ctx: ProjectContext,
  request: CommandRequest,
  live?: { open: RunId[]; wait(): Promise<void> },
) {
  const { owner, ownerChannel } = repository(ctx);
  if (!owner || !ownerChannel) invalid("Verified owner required");
  const { target, payload, operationName } = request;
  if (operationName !== "TakeOverWork" || !validateItemId(target) || !validateTakeOverWork(payload))
    invalid("Invalid takeover");
  const { projectId } = ctx;
  const decline = (recoveryRef: string) =>
    ({
      variant: "declined",
      decline: { code: "invalid_request", recovery: { variant: "ref", recoveryRef } },
    }) as const;
  const lock = async (tx: Tx) => {
    await tx.query(sql.lockStarts, projectId);
    const [status] = await tx.query(sql.lockTakeover, target);
    if ((await tx.query(pendingShipment, target)).length) return decline("takeover_pending_shipment");
    if (status === "taken" || status === "failed" || status === "cancelled") return "ended";
    if (!status || status === "closed" || status === "delivered" || status === "stopping")
      return decline("takeover_requires_end");
    return live ? status : decline("takeover_requires_end");
  };
  async function control(tx: Tx, variant: "stop" | "cancel", runId?: RunId) {
    const operationName = variant === "stop" ? "StopWork" : "CancelWork";
    const originalSchemaId = `urn:factory:work:${operationName}:1`;
    const payload = variant === "cancel" ? { target: { variant: "item" } } : runId ? { runId } : {};
    const command = { ...request, commandId: crypto.randomUUID(), operationName, originalSchemaId, payload };
    await disposeWithin(tx, ctx, command, async (_, commandKey) => {
      const contract = "urn:factory:pipeline:OwnerCommand:1";
      const payload = {
        variant,
        commandKey,
        projectId,
        itemId: target,
        ...(runId && { runId }),
        ...(variant === "cancel" && { reasonRef: "owner_cancelled" }),
      };
      const intent = {
        kind: "dispatch",
        dedupeKey: commandKey,
        target,
        preconditions: request.preconditions,
        contract,
        payload,
      } as const;
      await enqueueIntent(tx, projectId, intent, commandKey);
      return undefined;
    });
  }
  let pending: ReturnType<typeof decline> | "ended" | undefined;
  if (live) {
    const replay = await replayCommand(ctx, request);
    if (replay) return replay;
    pending = await repository(ctx).run(async (tx) => {
      const state = await lock(tx);
      if (state === "ended" || typeof state !== "string") return state;
      if (
        !(await tx.query(sql.takeoverRequested, target)).length &&
        !(await tx.query(sql.reserveTakeover, projectId, target)).length
      )
        return decline("takeover_control_pending");
      // The workflow's item-wide stop also pauses new work. Paused items accept individual stops.
      if (state === "running") await control(tx, "stop");
      else for (const run of live.open) await control(tx, "stop", run);
      return undefined;
    });
    if (!pending) {
      try {
        await live.wait();
      } catch (error) {
        await repository(ctx).run(async (tx) => {
          await tx.query(sql.lockStarts, projectId);
          await tx.query(sql.releaseTakeover, target);
        });
        throw error;
      }
    }
  }
  return disposeCommand(ctx, request, async (tx, key) => {
    if (pending && pending !== "ended") return pending;
    const state = await lock(tx);
    if (typeof state !== "string") return state;
    if (state === "running" || (state !== "ended" && !(await tx.query(sql.takeoverRequested, target)).length))
      return decline("takeover_under_way");
    await tx.query(sql.takeOver, projectId, target, key);
    await tx.query(sql.supersedeTrackerUpdates, target, "pending", "unstarted");
    // The relay cannot deliver the cancel before the takeover protects the publication.
    if (state !== "ended") await control(tx, "cancel");
    return { variant: "applied", resultingRef: itemRef(ctx.projectId, "item", target, key) };
  });
}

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

/** A hint before asking the tracker. Each start checks again under the project and label locks. */
export async function automaticPlaces(tx: Tx) {
  const { mode, draining, maxOpen } = await policy(tx);
  if (mode !== "auto" || draining || !(await tx.query(projectActive))[0]) return 0;
  const { working, count } = await takenPlaces(tx, await activeTries(tx.query));
  return count >= maxOpen ? 0 : Math.min(maxOpen - count, await agentPlaces(tx, working, maxOpen));
}

/** Every open item, including a start still with the relay or a delivery that waits without a place. Other work can still prevent shutdown. */
export function readAdmission(ctx: ProjectContext) {
  return repository(ctx).snapshot(async (tx) => ({
    ...(await policy(tx)),
    ...(!(await tx.query(projectActive))[0] && { draining: true }),
    activeItemIds: (await activeTries(tx.query)).map(({ itemId }) => itemId),
  }));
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
  rejectNul(ticket);
  const refused = (reason: string): Decision => ({ variant: "refused", reason });
  return async (tx: Tx, command?: string): Promise<Decision> => {
    await tx.query(sql.lockStarts, projectId);
    const [activeProject] = await tx.query(projectActive);
    if (auto && !activeProject) return refused("project_suspended");
    if (!activeProject || !ready()) return { variant: "refused", reason: "project_not_ready", unroutable: true };
    const { draining, maxOpen, mode, revision } = await policy(tx);
    if (draining) return refused("admission_draining");
    if (auto) {
      if (mode !== "auto") return refused("manual_mode");
      // Accounting locks its row before labels. Stage changes and host cleanup hold the label lock.
      const account = await lockQuotaAccount(tx, projectId, auto.account);
      await labelCursor(tx);
      const [now] = await tx.query(clock);
      if (now === undefined) throw new Error("Missing database time");
      const { limit, outage } = auto.deadlines(account);
      if (limit > now) return refused("quota_limited");
      if (outage > now) return refused("provider_unavailable");
    }
    // Reading the ticket takes a while. The setup can't change any more now, because this holds the project's row.
    if (setupDigest !== undefined && (await tx.query(readSetup))[0]?.digest !== setupDigest)
      return refused(PROJECT_CHANGED);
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
    const { working, count } = await takenPlaces(tx, active);
    if (auto) {
      if (
        active.some(
          ({ record: { sourceObject: obj } }) =>
            obj.connectorInstanceId === connectorInstanceId && auto.blockerIds.includes(obj.sourceObjectId),
        )
      )
        return refused("blocker_open");
      if (auto.blockerIds.length && (await tx.query(sql.unconfirmedBlocker, connectorInstanceId, auto.blockerIds))[0])
        return refused("blocker_unknown");
      if (!(await agentPlaces(tx, working, maxOpen))) return refused("agent_busy");
    }
    if (running && last.workType !== workType) return refused(`${WORK_TYPE_MISMATCH}:${last.itemId}`);
    if (!running) {
      if (count >= maxOpen) return refused(working[0] ? `${OPEN_ITEM}:${working[0].itemId}` : OPEN_ITEM);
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
): Promise<Decision> {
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
  if (mode !== "auto" || !(await tx.query(projectActive))[0]) return refused;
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
  | { readonly variant: "dismissed"; readonly reason: string };

/** Ends an observed intake. The first outcome stays, and every later call gets the stored intake. */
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
    if (intake.record.disposition !== "observed") return intake;
    const { itemId } = intake;
    if (!validateItemId(itemId)) throw new Error("Invalid stored intake");
    const record: IntakeRecord =
      outcome.variant === "admitted"
        ? { ...intake.record, disposition: "admitted", admittedItemId: itemId }
        : { ...intake.record, disposition: "dismissed", rejectionRef: outcome.reason };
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
