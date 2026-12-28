import {
  type DeliveryOrder,
  validateId,
  validateItemId,
  validateSettingsSnapshotResult,
} from "@acharapakha/factory-contracts";
import type { ProjectContext } from "../bindings.ts";
import { StorageRefusal } from "../errors.ts";
import { read as approval, newestOfItem } from "../statements/approvals.ts";
import {
  direction,
  earlierLabels,
  lastReview,
  researchResult,
  runStart,
  selectedRun,
  summary,
} from "../statements/assemblies.ts";
import { agentSeconds, helperSettings, waitingForSlot } from "../statements/capacity.ts";
import { head, priorActivity } from "../statements/core.ts";
import { helperReports, stageFinal } from "../statements/delegations.ts";
import { bodiesOfItems, read as effect } from "../statements/effects.ts";
import { acceptedOnRoute, repairWaits, startedItems, triesOfItems } from "../statements/intakes.ts";
import * as items from "../statements/items.ts";
import { missingWorkflows } from "../statements/lost-items.ts";
import { type ItemTiming, itemIntervals, itemTurnTimings } from "../statements/observations.ts";
import { continuation, openQuestions, remarks } from "../statements/remarks.ts";
import { itemAttemptUsage, itemTurns, itemUsage, runReport, runResult } from "../statements/runs.ts";
import { lastSnapshot, snapshotByRef } from "../statements/settings.ts";
import * as ship from "../statements/ship.ts";
import { itemSpendAttempts, spendAttempts, spendStarts } from "../statements/spend.ts";
import type { Tx } from "../transaction.ts";
import { page, repository } from "./activity.ts";
import { delegation } from "./delegations.ts";
import { activeTries, agentLimit, automaticPlaces, intakeOf, policy, REPAIR_SOURCE, ticketsAtWork } from "./intakes.ts";
import { bugInput, chosenBrief, outlineId, workOf, worksOf } from "./items.ts";
import { invalid } from "./refusal.ts";
import { latest, type Source, snapshotId } from "./settings.ts";

/**
 * The project's reads on an open transaction. Storage hands them to a callback that may open no transaction of its own.
 * Each gives null or an empty list on a miss.
 */
export function reads(tx: Tx, projectId: string) {
  const known = (id: string) => {
    if (!validateId(id)) invalid("Invalid ID");
    return id;
  };
  const stageResult = async (itemId: string) => (await tx.query(researchResult, known(itemId), null))[0] ?? null;
  return Object.freeze({
    item: async (itemId: string) => (await tx.query(items.item, known(itemId)))[0] ?? null,
    async repairWaits(itemIds: readonly string[]) {
      return new Map(
        (await tx.query(repairWaits, REPAIR_SOURCE, itemIds)).map(({ itemId, reason }) => [itemId, reason]),
      );
    },
    acceptedOnRoute: (itemId: string) => tx.query(acceptedOnRoute, known(itemId)),
    async repairIntake(itemId: string) {
      const [row] = await tx.query(triesOfItems, [known(itemId)]);
      return row ?? null;
    },
    /** What the next grant would find: its own order, with lapsed claims seen as cleared. It writes and locks nothing. */
    async deliveryOrder(): Promise<Pick<DeliveryOrder, "holder" | "next">> {
      const claims = await tx.query(items.deliveryClaims);
      const [standing, another] = claims.filter(({ lapsed }) => !lapsed);
      if (another) throw new Error("Multiple delivery claims");
      const holder = standing ? { variant: "held" as const, ...standing.claim } : { variant: "none" as const };
      // A shipment without a turn still prevents a grant.
      if (!standing && (await tx.query(items.anyShipment))[0]) return { holder, next: { variant: "undecided" } };
      const lapsed = new Set<string>(claims.filter((one) => one.lapsed).map(({ claim }) => claim.itemId));
      const waiting = async (contendersOnly: boolean) =>
        (await tx.query(items.stageTurns, "delivery", contendersOnly)).filter(
          ({ held, itemId }) => !held || lapsed.has(itemId),
        );
      const itemIds = (await waiting(true)).map(({ itemId }) => {
        if (!validateItemId(itemId)) throw new Error("Invalid delivery item");
        return itemId;
      });
      // With only unanswered gates the next change depends on which approval comes first.
      if (!itemIds.length && (await waiting(false)).length) return { holder, next: { variant: "undecided" } };
      return { holder, next: { variant: "ordered", itemIds } };
    },
    /** The ticket of an item and where its work starts from. */
    intake: async (itemId: string) => (await intakeOf(tx, known(itemId))) ?? null,
    /** What `readWork` gives. */
    work: async (itemId: string) => (await workOf(tx, known(itemId))) ?? null,
    /** The items that tickets started, each with its work, the newest start first, from the one that follows `after`. */
    async startedWork(after: string | null, limit: number) {
      const started = await tx.query(startedItems, after === null ? null : known(after), limit);
      const works = await worksOf(tx, new Map(started.map(({ itemId, intake }) => [itemId, intake])));
      return started.map(({ itemId, intake: { ticket }, startedAt }) => {
        const work = works.get(itemId);
        if (!work) throw new Error("A started item can't be read");
        return { itemId, ticket, startedAt, work };
      });
    },
    delegation: (runId: string) => delegation(tx, known(runId)),
    /** Choose once when admitting a new round. Recovery uses the width stored with its decision. */
    async helperWidth(writerRunId: string, parts: number): Promise<1 | 2> {
      if (!Number.isSafeInteger(parts) || parts < 1) invalid("Invalid part count");
      if (parts === 1 || (await agentLimit(tx, (await policy(tx)).maxOpen)).limit === 1) return 1;
      const [writer] = await tx.query(helperSettings, known(writerRunId));
      if (!writer?.uncapped) return 1;
      const project = await latest(tx, projectId, { layer: "project", subjectId: projectId });
      const cap = project?.values["spend.hard_cap"];
      if (cap && cap.variant !== "off") return 1;
      const attempts = await tx.query(itemSpendAttempts, writer.itemId);
      return attempts.some((a) => a.runId === writerRunId) && attempts.every((a) => a.counts) ? 2 : 1;
    },
    helperReports: (itemId: string, traversalId: string, parentRunId: string) =>
      tx.query(helperReports, known(itemId), known(traversalId), known(parentRunId)),
    stageFinal: async (itemId: string, traversalId: string) =>
      (await tx.query(stageFinal, known(itemId), known(traversalId)))[0] ?? null,
    traversalRuns: (itemId: string, traversalId: string) =>
      tx.query(items.traversalRuns, [known(itemId)], [known(traversalId)]),
    /** The last other pass in which this assignment finished a change, or null on its first pass. */
    earlierPass: async (itemId: string, assignmentId: string, traversalId: string) =>
      (await tx.query(items.earlierPass, known(itemId), known(assignmentId), known(traversalId)))[0] ?? null,
    /** The journal of the turn that gave the run's result. */
    runResult: async (runId: string) => (await tx.query(runResult, known(runId)))[0] ?? null,
    /** The digest of a completed helper run's scanned report. */
    runReport: async (runId: string) => (await tx.query(runReport, known(runId)))[0] ?? null,
    /** The earlier-pass start commit pinned on a run's launch, if any. */
    runStart: async (runId: string) => (await tx.query(runStart, known(runId)))[0] ?? null,
    continuation: async (runId: string) => (await tx.query(continuation, known(runId)))[0] ?? null,
    /** All owner evidence for the gate, including inputs already received by an earlier writer. */
    openQuestions: (itemId: string) => tx.query(openQuestions, known(itemId)),
    async ownerInput(itemId: string) {
      return (await tx.query(remarks, known(itemId))).map(({ text: _, ...entry }) => entry);
    },
    stageOutputs: (itemId: string) => tx.query(items.outputs, known(itemId)),
    settingsLayer: async (source: Source) => (await latest(tx, projectId, source)) ?? null,
    /** Which snapshot the activity recorded, without running it again. */
    async settingsSnapshotId(workflowId: string, effectSeq: number) {
      const [saved] = await tx.query(priorActivity, workflowId, effectSeq);
      return saved?.operation === "settings.snapshot.v1" && validateSettingsSnapshotResult(saved.result)
        ? saved.result.snapshotRef.id
        : null;
    },
    /** The settings last resolved for the project on this machine. */
    async settingsSnapshot(machineId: string) {
      const [snapshot] = await tx.query(lastSnapshot, known(machineId));
      return snapshot ? { snapshotId: snapshotId(snapshot), snapshot } : null;
    },
    /** The settings pinned by the stored stage runtime, even after later resolutions on the same machine. */
    async settingsSnapshotByRef(ref: string) {
      const [snapshot] = await tx.query(snapshotByRef, known(ref));
      if (!snapshot) return null;
      if (snapshot.projectId !== projectId || snapshotId(snapshot) !== ref) invalid("Invalid settings snapshot");
      return snapshot;
    },
    ledger: (after: number, limit: number) => page(tx, after, limit),
    async changeSummary(itemId: string, headRevision: string) {
      if (!validateItemId(itemId)) invalid("Invalid ID");
      return (await tx.query(summary, itemId, known(headRevision)))[0] ?? null;
    },
    earlierLabels: (itemId: string, headRevision: string) =>
      tx.query(earlierLabels, known(itemId), known(headRevision)),
    bugInput: (itemId: string, stage: "reproduce" | "implement") => bugInput(tx, known(itemId), stage),
    untrustedReproduction: async (itemId: string, traversalId: string) =>
      (await tx.query(items.reproduction, known(itemId), known(traversalId)))[0] ?? null,
    stageResult,
    researchBrief: stageResult,
    direction: async (itemId: string) => (await tx.query(direction, known(itemId)))[0] ?? null,
    chosenBrief: (itemId: string) => chosenBrief(tx, known(itemId)),
    /**
     * The last review of the item's finished change, if one has started. None when its runtime was withdrawn, unless
     * `evenRevoked`: for what was decided by it before.
     */
    async review(itemId: string, evenRevoked = false) {
      const [found] = await tx.query(lastReview, known(itemId));
      if (!found || (found.revoked && !evenRevoked)) return null;
      const { revoked: _, ...review } = found;
      // A replacement may have selected its runtime but never reached assembly.
      const [latest] = await tx.query(selectedRun, itemId, review.traversalId);
      return latest === review.runId ? review : null;
    },
    selectedRun: async (itemId: string, traversalId: string) =>
      (await tx.query(selectedRun, known(itemId), known(traversalId)))[0] ?? null,
    latestApprovalId: async (itemId: string) => (await tx.query(newestOfItem, known(itemId)))[0],
    approval: async (approvalId: string) => (await tx.query(approval, approvalId))[0] ?? null,
    async effect(ref: string | { operationKey: string }) {
      const byId = typeof ref === "string";
      const [saved] = await tx.query(effect, byId ? ref : null, byId ? null : ref.operationKey);
      if (saved && saved.proposal.scope.projectId !== projectId) throw new StorageRefusal("scope_mismatch");
      return saved ?? null;
    },
    /** The broker's records of the operations that the items last asked their owner about. Only the broker can read them. */
    itemEffects: async (itemIds: readonly string[]) =>
      new Map((await tx.query(bodiesOfItems, itemIds.map(known))).map(({ itemId, body }) => [itemId, body])),
    missingWorkflows: async (itemIds: readonly string[]) =>
      new Set(await tx.query(missingWorkflows, itemIds.map(known))),
    /** Those of the items whose next run waits for a slot. */
    waitingForSlot: async (itemIds: readonly string[]) => new Set(await tx.query(waitingForSlot, itemIds.map(known))),
    /** What the item's runs have used so far, and up to which fact of the project that is known. */
    async itemUsage(itemId: string) {
      const [counted = { turns: 0, uncounted: 0 }] = await tx.query(itemTurns, known(itemId));
      const [seconds = 0] = await tx.query(agentSeconds, itemId);
      const [position = 0] = await tx.query(head);
      return { ...counted, attempts: await tx.query(itemUsage, itemId), agentSeconds: seconds, position };
    },
    /** The stored intervals of the item and the turn samples of its runs. */
    async itemTiming(itemId: string): Promise<ItemTiming> {
      return {
        intervals: await tx.query(itemIntervals, known(itemId)),
        turns: await tx.query(itemTurnTimings, itemId),
      };
    },
    /** When the item's outline was stored, which closing a delivered item leaves as it is. */
    async deliveredAt(itemId: string): Promise<Date | null> {
      const [outline] = await tx.query(items.factTimes, [outlineId(projectId, known(itemId))]);
      return outline?.at ?? null;
    },
    async projectSpendRows() {
      return { projectId, starts: await tx.query(spendStarts), attempts: await tx.query(spendAttempts) };
    },
    itemSpendAttempts: (itemId: string) => tx.query(itemSpendAttempts, known(itemId)),
    itemAttemptUsage: (itemId: string) => tx.query(itemAttemptUsage, known(itemId)),
    /** The bodies stored under a record ID. */
    shipRecord: async (kind: ship.ShipRecordKind, id: string) => (await tx.query(ship.read, kind, id))[0] ?? null,
    /** The bodies stored for a subject: plans by operation key, assessments by approval ID, acceptances by revision. */
    shipRecords: (kind: ship.ShipRecordKind, subject: string) => tx.query(ship.bySubject, kind, subject),
    /** All returns of the item's change, the oldest first. */
    returns: async (itemId: string) =>
      (await tx.query(ship.returns, known(itemId))).map(({ body: _body, ...summary }) => summary),
    /** Returns with a note and its citation, the oldest first. */
    sentBack: (itemId: string) => tx.query(ship.sentBack, known(itemId)),
    automaticPlaces: () => automaticPlaces(tx),
    openIntakes: () => activeTries(tx.query),
    /**
     * The runs of this item and of all unfinished ones that could write, the unfinished items with the oldest start
     * first, and whether a helper worked on this item. A delivered item is done here.
     */
    async writers(itemId: string) {
      const open = (await activeTries(tx.query))
        .filter(
          ({ status }) =>
            status !== "delivered" && status !== "closed" && status !== "failed" && status !== "cancelled",
        )
        .map(({ itemId, workType }) => ({ itemId, workType }));
      return {
        open,
        runs: await tx.query(items.writerRuns, [known(itemId), ...open.map((item) => item.itemId)]),
        helped: (await tx.query(items.helped, itemId)).length > 0,
      };
    },
    /** The keys of the tracker's tickets whose item can still do something. */
    ticketsAtWork: (connectorInstanceId: string) => ticketsAtWork(tx, known(connectorInstanceId)),
  });
}
export type Reads = ReturnType<typeof reads>;

/** Runs `work` on one read-only snapshot: all its reads see the same commit. */
export function readTogether<T>(ctx: ProjectContext, work: (read: Reads) => Promise<T>): Promise<T> {
  return repository(ctx).snapshot((tx) => work(reads(tx, ctx.projectId)));
}
export function readApproval(ctx: ProjectContext, approvalId: string) {
  return repository(ctx).run((tx) => reads(tx, ctx.projectId).approval(approvalId));
}
export function readEffect(ctx: ProjectContext, ref: string | { operationKey: string }) {
  return repository(ctx).run((tx) => reads(tx, ctx.projectId).effect(ref));
}
