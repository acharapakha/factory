import {
  type DeliveryOrder,
  type HandoffSearch,
  type Labels,
  validateId,
  validateItemId,
  validateSettingsSnapshotResult,
  validateWorkTypePackEntry,
  type WorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import { digest, sortSet } from "@acharapakha/factory-contracts/digest";
import type { ProjectContext } from "../bindings.ts";
import { StorageRefusal } from "../errors.ts";
import { read as approval, newestOfItem, openOfItem } from "../statements/approvals.ts";
import {
  direction,
  earlierLabels,
  itemChangeLabels,
  itemReviewHistory,
  itemReviews,
  lastAssignmentReview,
  lastReviews,
  providerWaits,
  type ReviewRow,
  recentRetros,
  researchReport,
  researchResult,
  reviewPlan,
  runStart,
  type StoredReview,
  selectedRun,
  suggestionAnswers,
  summary,
  workRuns,
} from "../statements/assemblies.ts";
import { agentSeconds, holdingSlot, waitingForSlot } from "../statements/capacity.ts";
import { head, priorActivity } from "../statements/core.ts";
import { helperReports, stageFinal } from "../statements/delegations.ts";
import { bodiesOfItems, read as effect, publications, publicationUpdates } from "../statements/effects.ts";
import { findHandoffs } from "../statements/handoffs.ts";
import {
  acceptedOnRoute,
  lastTryStates,
  lockStarts,
  originalStart,
  repairWaits,
  startedItems,
  triesOfItems,
  waitingForStep,
} from "../statements/intakes.ts";
import * as items from "../statements/items.ts";
import { missingWorkflows, standstills } from "../statements/lost-items.ts";
import { type ItemTiming, itemIntervals, itemTurnTimings } from "../statements/observations.ts";
import { projectActive } from "../statements/project-active.ts";
import { questionsHeld } from "../statements/releases.ts";
import { continuation, openQuestions, remarks } from "../statements/remarks.ts";
import {
  committedTurn,
  itemAttemptUsage,
  itemTurns,
  itemUsage,
  reviewLabels,
  runReport,
  runResult,
} from "../statements/runs.ts";
import { lastSnapshot, snapshotByRef } from "../statements/settings.ts";
import * as ship from "../statements/ship.ts";
import { itemSpendAttempts, runSpendAttempts, spendAttempts, spendRuns, spendStarts } from "../statements/spend.ts";
import type { Tx } from "../transaction.ts";
import { page, repository } from "./activity.ts";
import { delegation } from "./delegations.ts";
import {
  activeTries,
  automaticPlaces,
  blockerRefusals,
  intakeOf,
  REPAIR_SOURCE,
  suggestionTry,
  ticketsAtWork,
} from "./intakes.ts";
import { bugInput, chosenBrief, outlineId, workOf, worksOf } from "./items.ts";
import { invalid } from "./refusal.ts";
import { runtimeReleaseOf, stageRuntimeOf } from "./releases.ts";
import { latest, type Source, snapshotId } from "./settings.ts";

/** Bind a comparison to the individual answers, including a companion carried by an earlier correction. */
export function reviewDigest(rows: readonly ReviewRow[]) {
  return digest(
    rows.map(({ runId, focus, answer, other }) => ({
      runId,
      focus,
      answer: answer && { ...answer },
      ...(other && { other: { runId: other.runId, answer: other.answer && { ...other.answer } } }),
    })),
  );
}

function withUnanswered(review: StoredReview, found: readonly ReviewRow[]): StoredReview {
  const unanswered = found.flatMap(({ phase, answer, refusal, focus }) =>
    phase === "completed" && !answer && !refusal && focus ? [focus] : [],
  );
  return unanswered.length ? { ...review, unanswered } : review;
}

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
export function reads(tx: Tx, projectId: string, updateWaiting = () => false) {
  const known = (id: string) => {
    if (!validateId(id)) invalid("Invalid ID");
    return id;
  };
  // Recheck the chain at use. An assignment which never assembled must not inherit its predecessor's answer.
  async function covered(
    itemId: string,
    rows: readonly ReviewRow[],
    previous = false,
    seen = new Set<string>(),
  ): Promise<readonly ReviewRow[]> {
    const first = rows[0];
    if (!first) return [];
    const { traversalId } = first;
    const [saved] = await tx.query(reviewPlan, itemId, traversalId);
    if (!saved) return rows;
    const { plan } = saved;
    if (
      seen.has(traversalId) ||
      rows.some(
        (row) => row.headRevision !== plan.headRevision || (row.answer && row.answer.diffDigest !== plan.diffDigest),
      )
    )
      return [];
    seen.add(traversalId);
    if (plan.kind !== "rewrite") {
      const earlier = await covered(itemId, await tx.query(lastReviews, itemId, plan.previous, null), false, seen);
      const [selected] = await tx.query(selectedRun, itemId, plan.previous);
      if (
        !earlier.some((r) => r.runId === selected) ||
        earlier.some((r) => r.revoked || !r.launched || r.refusal || r.phase !== "completed" || !r.answer) ||
        reviewDigest(earlier) !== plan.priorDigest
      )
        return [];
      // A silent correction settles nothing. Keep its own outcome for the gate.
      const silent = previous && (!first.answer || first.phase !== "completed" || first.refusal);
      if (plan.only) {
        const objector = earlier.find((row) => row.focus === plan.only && row.answer?.answer === "ask_owner");
        const other =
          earlier.find((row) => row.focus !== plan.only && row.answer?.answer === "approve") ?? objector?.other;
        if (!objector || other?.answer?.answer !== "approve" || rows.length !== 1 || first.focus !== plan.only)
          return [];
        if (silent) return earlier;
        return [{ ...first, judgement: plan.kind, other: { runId: other.runId, answer: other.answer } }];
      }
      const sole = earlier.length === 1 && earlier[0]?.focus === null && earlier[0].answer?.answer === "ask_owner";
      if (silent && plan.kind === "item" && sole && rows.length === 1 && first.focus === null) return earlier;
    }
    return rows.map((row) => ({ ...row, judgement: plan.kind }));
  }
  const ticketStarts = async (itemId: string) => {
    const all = await tx.query(spendStarts);
    const target = all.find((start) => start.itemId === itemId);
    if (!target) return null;
    const { ticket } = target;
    return ticket
      ? all.filter(
          (start) =>
            start.ticket?.connectorId === ticket.connectorId && start.ticket.sourceObjectId === ticket.sourceObjectId,
        )
      : [target];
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
    async providerWaits(itemIds: readonly string[]) {
      return new Map((await tx.query(providerWaits, itemIds)).map(({ itemId, reason }) => [itemId, reason]));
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
    itemRuns: (itemId: string) => tx.query(spendRuns, [known(itemId)]),
    workRuns: (itemId: string) => tx.query(workRuns, known(itemId)),
    /** The items that tickets started, each with its work, the newest start first, from the one that follows `after`. */
    async startedWork(after: string | null, limit: number, selection?: { ids: readonly string[]; include: boolean }) {
      const started = await tx.query(
        startedItems,
        after === null ? null : known(after),
        limit,
        selection?.ids.map(known) ?? [],
        selection?.include ?? false,
      );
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
    traversalRuns: (itemId: string, traversalId: string): Promise<readonly items.TraversalRun[]> =>
      tx.query(items.traversalRuns, [known(itemId)], [known(traversalId)]),
    /** The last other pass with a finished change. A null assignment searches the whole item. */
    earlierPass: async (itemId: string, assignmentId: string | null, traversalId: string) =>
      (await tx.query(items.earlierPass, known(itemId), assignmentId && known(assignmentId), known(traversalId)))[0] ??
      null,
    /** The journal of the turn that gave the run's result. */
    runResult: async (runId: string) => (await tx.query(runResult, known(runId)))[0] ?? null,
    /** The committed turn of the run that a checkpoint or result reference names. */
    committedTurn: async (runId: string, reference: string) =>
      (await tx.query(committedTurn, known(runId), known(reference)))[0] ?? null,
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
    itemChangeLabels: (itemId: string) => tx.query(itemChangeLabels, known(itemId)),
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
    reviewPlan: async (itemId: string, traversalId: string) =>
      (await tx.query(reviewPlan, known(itemId), known(traversalId)))[0]?.plan,
    lastReview: async (itemId: string, assignmentId: string, traversalId: string) =>
      (await tx.query(lastAssignmentReview, known(itemId), known(assignmentId), known(traversalId)))[0] ?? null,
    /** The individual answers before combining or shortening the reasons of a big change. */
    async reviewRuns(itemId: string, traversalId: string, previous = false) {
      if (!previous) return covered(itemId, await tx.query(lastReviews, known(itemId), known(traversalId), null));
      // The other reviewer may already have started this traversal under the same assignment as last time.
      const rows = await tx.query(lastReviews, known(itemId), null, known(traversalId));
      return covered(
        itemId,
        rows.filter((row) => row.traversalId === rows[0]?.traversalId),
        true,
      );
    },
    /**
     * The last review of the item's finished change, if one has started. None when its runtime was withdrawn, unless
     * `evenRevoked`: for what was decided by it before. The two reviews of a big change count as one: an objection of
     * either is the answer, and without both there is no approval.
     */
    async review(itemId: string, evenRevoked = false, selectBy?: "answered" | { traversalId: string }) {
      if (!selectBy) return reviewAt(null);
      if (typeof selectBy === "object") return reviewAt(known(selectBy.traversalId));
      const rows = await tx.query(itemReviews, known(itemId));
      const ids = rows.toReversed().flatMap((row) => (row.answer ? [row.traversalId] : []));
      for (const id of new Set(ids)) {
        const review = await reviewAt(id);
        if (review?.answer && review.phase === "completed") return review;
      }
      return null;

      async function reviewAt(id: string | null) {
        const rows = await tx.query(lastReviews, known(itemId), id, null);
        const latestRows = await covered(
          itemId,
          rows.filter(({ traversalId }) => traversalId === rows[0]?.traversalId),
        );
        const [first, ...others] = latestRows.toSorted((a, b) => (a.focus ?? "").localeCompare(b.focus ?? ""));
        if (!first) return null;
        const found = [first, ...others] as const;
        if (found.some(({ revoked }) => revoked) && !evenRevoked) return null;
        // A replacement may have selected its runtime but never reached assembly.
        const [latest] = await tx.query(selectedRun, itemId, first.traversalId);
        const there = found.some(({ runId }) => runId === latest) && found.every(({ launched }) => launched);
        const { revoked: _, launched: __, focus: ___, ...single } = first;
        const pair = first.focus && !first.other;
        const companion = others[0];
        const whole =
          there &&
          others.length === 1 &&
          companion?.headRevision === first.headRevision &&
          first.focus === "correctness" &&
          companion.focus === "design" &&
          !first.refusal &&
          !companion.refusal &&
          companion.answer?.diffDigest === first.answer?.diffDigest;
        const review = pair
          ? withUnanswered(bothReviews(found, whole), found)
          : there && !others.length
            ? single.refusal && single.answer?.answer === "approve"
              ? { ...single, answer: null }
              : withUnanswered(single, found)
            : null;
        if (id) return review;
        const [saved] = await tx.query(reviewPlan, itemId, null);
        if (saved?.plan.kind !== "mechanical") return review;
        const { plan, traversalId } = saved;
        if (
          review?.phase !== "completed" ||
          review.answer?.answer !== "approve" ||
          review.refusal ||
          found.some((row) => row.revoked) ||
          plan.previous !== first.traversalId ||
          reviewDigest(latestRows) !== plan.priorDigest ||
          (await tx.query(selectedRun, itemId, traversalId)).length
        )
          return null;
        const [before] = await tx.query(summary, itemId, first.headRevision);
        const [after] = await tx.query(summary, itemId, plan.headRevision);
        if (
          !before ||
          !after ||
          before.repository !== after.repository ||
          before.headRevision !== first.headRevision ||
          after.headRevision !== plan.headRevision ||
          before.truncated ||
          after.truncated ||
          (plan.joinedBase ?? before.baseRevision) !== after.baseRevision ||
          before.diffDigest !== review.answer.diffDigest ||
          after.diffDigest !== before.diffDigest ||
          after.diffDigest !== plan.diffDigest
        )
          return null;
        // The aggregate covers this traversal. Keep the actual run and its original commit for display.
        return { ...review, traversalId, judgement: plan.kind, coveredHead: plan.headRevision };
      }
    },
    /** Review runs across traversals, including attempts that ended without an answer. */
    reviewHistory: (itemId: string) => tx.query(itemReviewHistory, known(itemId)),
    /** Every completed review of the item with a valid answer, the oldest first. */
    reviews: async (itemId: string) =>
      (await tx.query(itemReviews, known(itemId))).flatMap(({ runId, traversalId, answer }) =>
        answer ? [{ runId, traversalId, answer }] : [],
      ),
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
    /** Why the last look at the waiting items found that they stand still. */
    standstills: async (itemIds: readonly string[]) =>
      new Map((await tx.query(standstills, itemIds.map(known))).map(({ itemId, found }) => [itemId, found])),
    /** Those of the items whose next run waits for a slot. */
    waitingForSlot: async (itemIds: readonly string[]) => new Set(await tx.query(waitingForSlot, itemIds.map(known))),
    /** Those of the items with a run that was granted a slot, also before its session is assembled. */
    holdingSlot: async (itemIds: readonly string[]) => new Set(await tx.query(holdingSlot, itemIds.map(known))),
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
    ticketStarts,
    async itemRunSpendRows(itemId: string) {
      const starts = await ticketStarts(itemId);
      if (!starts) return null;
      const ids = starts.map((start) => start.itemId);
      return { starts, runs: await tx.query(spendRuns, ids), attempts: await tx.query(runSpendAttempts, ids) };
    },
    /** The handoffs that fit, the newest first, with what their runs used. An item stands for all starts of its ticket. */
    async handoffs({ itemId, words, author, role, typeOfWork, result, smooth, cursor, limit = 25 }: HandoffSearch) {
      const starts = itemId === undefined ? undefined : await ticketStarts(known(itemId));
      if (starts === null) return null;
      const found = await tx.query(
        findHandoffs,
        starts?.map((start) => start.itemId) ?? null,
        words?.split(/\s+/).filter(Boolean) ?? [],
        author ?? null,
        role ?? null,
        typeOfWork ?? null,
        result ?? null,
        smooth ?? null,
        cursor ?? null,
        limit + 1,
      );
      const rows = found.slice(0, limit);
      const ids = [...new Set(rows.map(({ record }) => record.itemId))];
      return {
        rows,
        more: found.length > limit,
        runs: ids.length ? await tx.query(spendRuns, ids) : [],
        attempts: ids.length ? await tx.query(runSpendAttempts, ids) : [],
      };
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
    /**
     * Whether this review was given all the words with which the owner sent the change back. What it answered is left to
     * the caller. Of two reviewers, one that only read an earlier commit doesn't count. `look`: the owner asked to see
     * the next version and has approved none since. Nobody else can approve one before that.
     */
    async ownerReturn(
      itemId: string,
      review: Pick<StoredReview, "runId" | "headRevision" | "other"> | null,
    ): Promise<"read" | "unread" | "look" | false> {
      const own = (await tx.query(ship.returns, known(itemId))).filter(
        (one) => one.kind === "sent_back" && !one.program,
      );
      const last = own.at(-1);
      if (!last) return false;
      if (last.body.showNext !== undefined && !(await tx.query(ship.givenSince, itemId, last.approvalId))[0])
        return "look";
      if (!review) return "unread";
      const { runId, headRevision, other } = review;
      const runs = other && other.answer?.headRevision === headRevision ? [runId, other.runId] : [runId];
      for (const id of runs) {
        const words = await tx.query(ship.reviewedWords, itemId, known(id));
        if (own.some(({ body }) => !words.some((word) => word === body.citationRef))) return "unread";
      }
      return "read";
    },
    /** Returns with a note and its citation, the oldest first. */
    sentBack: (itemId: string) => tx.query(ship.sentBack, known(itemId)),
    /** Why each of the open items last went back, until an approval after it was given. */
    lastReturns: async (itemIds: readonly string[]) =>
      new Map((await tx.query(ship.lastReturns, itemIds.map(known))).map((row) => [row.itemId, row])),
    automaticPlaces: () => automaticPlaces(tx, updateWaiting),
    openIntakes: () => activeTries(tx.query),
    waitingForStep: async () => new Set(await tx.query(waitingForStep)),
    /** The keys of the tracker's tickets whose item can still do something. */
    ticketsAtWork: (connectorInstanceId: string) => ticketsAtWork(tx, known(connectorInstanceId)),
    blockerRefusals: (connectorInstanceId: string, sourceIds: readonly string[]) =>
      blockerRefusals(tx, known(connectorInstanceId), sourceIds.map(known)),
    /** The state of the last try of each named source ID. One that was never tried is missing. */
    lastTryStates: async (connectorInstanceId: string, sourceIds: readonly string[]) =>
      new Map(
        (await tx.query(lastTryStates, known(connectorInstanceId), sourceIds)).map(({ id, status }) => [id, status]),
      ),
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

/** Runs `work` on one read-only snapshot: all its reads see the same commit. */
export function readTogether<T>(ctx: ProjectContext, work: (read: Reads) => Promise<T>): Promise<T> {
  const repo = repository(ctx);
  return repo.snapshot((tx) => work(reads(tx, ctx.projectId, repo.updateWaiting)));
}

/** Read committed so the first read after the lock sees a start that was already past its admission check. */
export function readAfterStarts<T>(
  ctx: ProjectContext,
  work: (read: Reads, active: boolean, pendingApproval: (itemId: string) => Promise<boolean>) => Promise<T>,
) {
  const repo = repository(ctx);
  return repo.run(async (tx) => {
    await tx.query(lockStarts, ctx.projectId);
    const read = reads(tx, ctx.projectId, repo.updateWaiting);
    return work(read, (await tx.query(projectActive))[0] === true, async (itemId) => {
      for (const id of await tx.query(openOfItem, itemId))
        if ((await read.approval(id))?.state.tag === "pending") return true;
      return false;
    });
  });
}
export function readApproval(ctx: ProjectContext, approvalId: string) {
  return repository(ctx).run((tx) => reads(tx, ctx.projectId).approval(approvalId));
}
export function readEffect(ctx: ProjectContext, ref: string | { operationKey: string }) {
  return repository(ctx).run((tx) => reads(tx, ctx.projectId).effect(ref));
}
