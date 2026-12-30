import {
  type DeliveryOrder,
  type Labels,
  validateId,
  validateItemId,
  validateSettingsSnapshotResult,
  validateTransitionRecordRequest,
  validateWorkTypePackEntry,
  type WorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import { sortSet } from "@acharapakha/factory-contracts/digest";
import type { ProjectContext } from "../bindings.ts";
import { StorageRefusal } from "../errors.ts";
import { read as approval, newestOfItem } from "../statements/approvals.ts";
import {
  direction,
  earlierLabels,
  handoverRuns,
  itemReviews,
  lastReviews,
  type ReviewRow,
  recentRetros,
  researchReport,
  researchResult,
  runStart,
  type StoredReview,
  selectedRun,
  suggestionAnswers,
  summary,
  workRuns,
} from "../statements/assemblies.ts";
import { agentSeconds, waitingForSlot } from "../statements/capacity.ts";
import { byItem } from "../statements/citations.ts";
import { head, priorActivity } from "../statements/core.ts";
import { helperReports, stageFinal } from "../statements/delegations.ts";
import { bodiesOfItems, read as effect, publications, publicationUpdates } from "../statements/effects.ts";
import { acceptedOnRoute, originalStart, repairWaits, startedItems, triesOfItems } from "../statements/intakes.ts";
import * as items from "../statements/items.ts";
import { missingWorkflows } from "../statements/lost-items.ts";
import { type ItemTiming, itemIntervals, itemTurnTimings } from "../statements/observations.ts";
import { questionsHeld } from "../statements/releases.ts";
import { continuation, openQuestions, remarks } from "../statements/remarks.ts";
import { itemEvidence, maxItemEvidence } from "../statements/run-evidence.ts";
import { itemAttemptUsage, itemTurns, itemUsage, reviewLabels, runReport, runResult } from "../statements/runs.ts";
import { lastSnapshot, snapshotByRef } from "../statements/settings.ts";
import * as ship from "../statements/ship.ts";
import { itemSpendAttempts, runSpendAttempts, spendAttempts, spendRuns, spendStarts } from "../statements/spend.ts";
import type { Tx } from "../transaction.ts";
import { page, repository } from "./activity.ts";
import { delegation } from "./delegations.ts";
import { activeTries, automaticPlaces, intakeOf, REPAIR_SOURCE, suggestionTry, ticketsAtWork } from "./intakes.ts";
import { bugInput, chosenBrief, outlineId, workOf, worksOf } from "./items.ts";
import { invalid } from "./refusal.ts";
import { runtimeReleaseOf, stageRuntimeOf } from "./releases.ts";
import { latest, type Source, snapshotId } from "./settings.ts";

/**
 * Both reviews of a big change as one. An objection counts even without the other answer. A missing answer comes next.
 * Only two approvals of the same commit approve, and `whole` says that both reviewers are there.
 */
function bothReviews(found: readonly [ReviewRow, ...ReviewRow[]], whole: boolean): StoredReview {
  const said = (review: ReviewRow) => (review.phase === "completed" ? review.answer : null);
  const objection = found.find((review) => said(review)?.answer === "ask_owner");
  const first = objection ?? found.find((review) => !said(review)) ?? found[0];
  const { revoked: _, launched: __, focus: ___, ...review } = first;
  const other = found.find((one) => one !== first);
  const answer = objection || whole ? said(first) : null;
  const answers = found.flatMap((one) => said(one) ?? []);
  const reasons = answers.flatMap((one) => one.reasons);
  // The published list has a limit, and what the gate decides by is the codes. So the first of each code comes first.
  const firsts = reasons.filter(({ code }, at) => reasons.findIndex((one) => one.code === code) === at);
  return {
    ...review,
    ...(other && { other: { runId: other.runId, answer: said(other) } }),
    answer: answer && {
      ...answer,
      reasons: [...new Set([...firsts, ...reasons])].slice(0, 50),
      lookedAt: answers.flatMap((one) => one.lookedAt).slice(0, 100),
    },
  };
}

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
    roundShipment: async (itemId: string, traversalId: string) =>
      (await tx.query(items.roundShipment, known(itemId), known(traversalId)))[0] ?? null,
    canClosePublication: async (operationId: string) =>
      (await tx.query(items.endedPublications, known(operationId))).length > 0,
    publicationUpdates: (itemId: string) => tx.query(publicationUpdates, known(itemId)),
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
      // A repair can deliver beside the holder. The oldest claim is named.
      const [standing] = claims.filter(({ lapsed }) => !lapsed);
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
    /** The entry captured at intake, or the shipped definition for a start without a snapshot. */
    async itemWorkType(
      itemId: string,
      workType: string | null | undefined,
      shipped: readonly WorkTypePackEntry[] = [],
    ) {
      const intake = await intakeOf(tx, known(itemId));
      if (intake) {
        const [start] = await tx.query(originalStart, intake.record.intakeId, itemId, false);
        const entry = start?.workTypeEntry;
        if (entry !== undefined) {
          if (
            !validateWorkTypePackEntry(entry) ||
            entry.definition.typeId !== intake.workType ||
            (workType && entry.definition.typeId !== workType)
          )
            invalid("The item's stored work type is invalid.");
          return { entry, own: true };
        }
      }
      return { entry: shipped.find(({ definition }) => definition.typeId === workType), own: false };
    },
    /** What `readWork` gives. */
    work: async (itemId: string) => (await workOf(tx, known(itemId))) ?? null,
    handoverRuns: (id: string) => tx.query(handoverRuns, known(id)),
    async handoverHistory(id: string) {
      const [snapshot] = await tx.query(itemEvidence, known(id), maxItemEvidence);
      if (!snapshot?.content) throw new Error("Incomplete item evidence");
      const { entries, artifacts } = snapshot.content;
      const rounds = entries.flatMap(({ body }) => {
        if (body.variant !== "fact" || body.factType !== "item.transition") return [];
        const request = body.data?.value;
        return validateTransitionRecordRequest(request) &&
          request.itemId === id &&
          request.enteredStage &&
          request.reasonRef
          ? [{ visit: request.enteredStage.traversalId, reason: request.reasonRef }]
          : [];
      });
      return {
        rounds,
        artifacts: artifacts.filter((a) => a.mediaKind === "stage_finding"),
        citations: await tx.query(byItem, id, false),
      };
    },
    workRuns: (itemId: string) => tx.query(workRuns, known(itemId)),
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
    helperReports: (itemId: string, traversalId: string, parentRunId: string) =>
      tx.query(helperReports, known(itemId), known(traversalId), known(parentRunId)),
    stageFinal: async (itemId: string, traversalId: string) =>
      (await tx.query(stageFinal, known(itemId), known(traversalId)))[0] ?? null,
    traversalRuns: (itemId: string, traversalId: string) =>
      tx.query(items.traversalRuns, [known(itemId)], [known(traversalId)]),
    /** The last other pass with a finished change. A null assignment searches the whole item. */
    earlierPass: async (itemId: string, assignmentId: string | null, traversalId: string) =>
      (await tx.query(items.earlierPass, known(itemId), assignmentId && known(assignmentId), known(traversalId)))[0] ??
      null,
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
    questionsHeld: async (itemId: string) => (await tx.query(questionsHeld, known(itemId))).length > 0,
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
    stageRuntime: (itemId: string, traversalId: string) => stageRuntimeOf(tx, known(itemId), known(traversalId)),
    runtimeRelease: (ref: string) => runtimeReleaseOf(tx, known(ref)),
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
    changeJournal: async (itemId: string, head: string) =>
      (await tx.query(items.changeJournal, known(itemId), known(head)))[0],
    earlierLabels: (itemId: string, headRevision: string) =>
      tx.query(earlierLabels, known(itemId), known(headRevision)),
    bugInput: (itemId: string, stage: "reproduce" | "implement") => bugInput(tx, known(itemId), stage),
    untrustedReproduction: async (itemId: string, traversalId: string) =>
      (await tx.query(items.reproduction, known(itemId), known(traversalId)))[0] ?? null,
    stageResult,
    researchBrief: stageResult,
    suggestionTry: (id: string) => suggestionTry(tx, known(id)),
    async retroReports(itemId: string | null) {
      const reports = [];
      for (const id of await tx.query(recentRetros, itemId)) {
        const stored = await stageResult(id);
        if (!stored) continue;
        const answers = (await tx.query(suggestionAnswers, id)).filter(
          (answer) => answer.resultDigest === stored.resultDigest,
        );
        reports.push({ itemId: id, stored, answers });
      }
      return reports;
    },
    researchReport: async (itemId: string, traversalId: string | null = null) =>
      (await tx.query(researchReport, known(itemId), traversalId === null ? null : known(traversalId)))[0] ?? null,
    direction: async (itemId: string) => (await tx.query(direction, known(itemId)))[0] ?? null,
    chosenBrief: (itemId: string) => chosenBrief(tx, known(itemId)),
    /** The individual answers before combining or shortening the reasons of a big change. */
    async reviewRuns(itemId: string, traversalId: string, previous = false) {
      if (!previous) return tx.query(lastReviews, known(itemId), known(traversalId), null);
      // The other reviewer may already have started this traversal under the same assignment as last time.
      const rows = await tx.query(lastReviews, known(itemId), null, known(traversalId));
      return rows.filter((row) => row.traversalId === rows[0]?.traversalId);
    },
    /**
     * The last review of the item's finished change, if one has started. None when its runtime was withdrawn, unless
     * `evenRevoked`: for what was decided by it before. The two reviews of a big change count as one: an objection of
     * either is the answer, and without both there is no approval.
     */
    async review(itemId: string, evenRevoked = false) {
      const rows = await tx.query(lastReviews, known(itemId), null, null);
      const [first, ...others] = rows
        .filter(({ traversalId }) => traversalId === rows[0]?.traversalId)
        .toSorted((a, b) => (a.focus ?? "").localeCompare(b.focus ?? ""));
      if (!first) return null;
      const found = [first, ...others] as const;
      if (found.some(({ revoked }) => revoked) && !evenRevoked) return null;
      // A replacement may have selected its runtime but never reached assembly.
      const [latest] = await tx.query(selectedRun, itemId, first.traversalId);
      const there = found.some(({ runId }) => runId === latest) && found.every(({ launched }) => launched);
      if (first.focus)
        return bothReviews(found, there && others.length === 1 && others[0]?.headRevision === first.headRevision);
      const { revoked: _, launched: __, focus: ___, ...review } = first;
      return there ? review : null;
    },
    /** Every completed review of the item with a valid answer, the oldest first. */
    reviews: async (itemId: string) =>
      (await tx.query(itemReviews, known(itemId))).flatMap(({ runId, answer }) => (answer ? [{ runId, answer }] : [])),
    /** The effective labels of the review run's committed turns, or null if none can be verified. */
    async reviewLabels(runId: string): Promise<Labels | null> {
      const rows = await tx.query(reviewLabels, known(runId));
      if (!rows.some((r) => r.reviewed)) return null;
      const all: Labels[] = [];
      for (const { labels } of rows) {
        if (!labels) return null;
        all.push(labels);
      }
      const uSources = sortSet([...new Set(all.flatMap((l) => l.uSources))]);
      const sSources = sortSet([...new Set(all.flatMap((l) => l.sSources))]);
      return { untrusted: uSources.length > 0, sensitive: sSources.length > 0, uSources, sSources };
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
    /** Complete publications, newest approval first. Only the broker can read the bodies. */
    publications: (itemId: string) => tx.query(publications, known(itemId)),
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
    async itemRunSpendRows(itemId: string) {
      const all = await tx.query(spendStarts);
      const target = all.find((start) => start.itemId === itemId);
      if (!target) return null;
      const { ticket } = target;
      const starts = ticket
        ? all.filter(
            (start) =>
              start.ticket?.connectorId === ticket.connectorId && start.ticket.sourceObjectId === ticket.sourceObjectId,
          )
        : [target];
      const ids = starts.map((start) => start.itemId);
      return { starts, runs: await tx.query(spendRuns, ids), attempts: await tx.query(runSpendAttempts, ids) };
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
    /** The keys of the tracker's tickets whose item can still do something. */
    ticketsAtWork: (connectorInstanceId: string) => ticketsAtWork(tx, known(connectorInstanceId)),
  });
}
export type Reads = ReturnType<typeof reads>;

/** Only a completed review by another provider of this exact report can decide a plan. */
export async function readPlanAnswer(
  read: Reads,
  itemId: string,
  traversalId: string,
  report: { runId: string; traversalId: string; resultDigest: string | null },
  revision: string | undefined,
  evenRevoked = false,
) {
  const review = await read.review(itemId, evenRevoked);
  if (
    review?.traversalId !== traversalId ||
    review.phase !== "completed" ||
    !review.answer ||
    review.answer.diffDigest !== report.resultDigest ||
    review.answer.headRevision !== revision
  )
    return null;
  const [writers, reviewers] = await Promise.all([
    read.traversalRuns(itemId, report.traversalId),
    read.traversalRuns(itemId, traversalId),
  ]);
  const author = writers.find(({ runId }) => runId === report.runId);
  const reviewer = reviewers.find(({ runId }) => runId === review.runId);
  return author && reviewer && author.provider !== reviewer.provider ? { ...review, answer: review.answer } : null;
}

/** Serialize the final host write with the owner's takeover of an already-ended item. */
export function closePublication(
  ctx: ProjectContext,
  itemId: string,
  operationId: string,
  close: () => Promise<boolean>,
) {
  return repository(ctx).run(async (tx) => {
    await tx.query(ship.holdItem, itemId);
    if (!(await tx.query(items.endedPublications, operationId)).length) return false;
    return close();
  });
}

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
