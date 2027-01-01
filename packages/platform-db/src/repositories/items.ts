import {
  type Cohort,
  checkRules,
  type ItemLink,
  type Labels,
  type TransitionRecordRequest,
  type UntrustedReproduction,
  validateAnswerSuggestion,
  validateCohort,
  validateId,
  validateItemId,
  validateItemLink,
  validateSubmitDirection,
  validateTransitionRecordReceipt,
  validateTransitionRecordRequest,
  validateUntrustedReproduction,
} from "@acharapakha/factory-contracts";
import { canonicalJson, digest, type JsonValue } from "@acharapakha/factory-contracts/digest";
import type { Result } from "@acharapakha/factory-contracts/kernel";
import type { ProjectContext } from "../bindings.ts";
import { openOfItem } from "../statements/approvals.ts";
import {
  direction,
  recentRetros,
  researchResult,
  saveDirection,
  saveSuggestionAnswer,
} from "../statements/assemblies.ts";
import { deliveredCommand } from "../statements/delivery.ts";
import * as steps from "../statements/human-steps.ts";
import { dismissObserved, lockStarts, supersedeTrackerUpdates, takeOver } from "../statements/intakes.ts";
import * as sql from "../statements/items.ts";
import { item as storedManifest } from "../statements/releases.ts";
import type { Tx } from "../transaction.ts";
import { recordActivityWith, repository } from "./activity.ts";
import { type LedgerEntry, labelCursor } from "./evidence.ts";
import { activeTries, intakeOf, itemRef, policy, REPAIR_SOURCE, takenPlaces } from "./intakes.ts";
import { enqueueIntent, type Intent } from "./outbox.ts";
import { type CommandRequest, type Disposed, disposeCommand, settleReceipt } from "./receipts.ts";
import { conflict, invalid, stale } from "./refusal.ts";

type AddWaitForEdge = (
  graph: readonly sql.WaitForEdge[],
  edge: sql.WaitForEdge,
) => Result<readonly sql.WaitForEdge[], { rejected: "wait_cycle" }>;

interface Change {
  /** The request can name it, too. The stored state is always compared with `fromState`. */
  expectedRevision?: number;
  /** Without them the item keeps its own, or gets those of its intake and its stored manifest. */
  workType?: string;
  manifestId?: string;
  cohort?: Cohort;
  links?: ItemLink[];
  edge?: { edgeId: string; cap?: number };
  enter?: Pick<sql.Traversal, "stageId" | "traversalId">;
  /** Supplied by the pipeline from the stage plan when entering a traversal that needs a claim. */
  turnKind?: sql.TurnKind;
  round?: sql.Traversal["round"];
  headRevision?: string;
}
type Fact = Omit<Extract<LedgerEntry, { eventId: string }>, "aggregate" | "body" | "labelCursor" | "inputs">;
const schemaId = "urn:factory:pipeline:TransitionRecordRequest:1";

export async function readItem(ctx: ProjectContext, itemId: string) {
  if (!validateId(itemId)) invalid("item");
  return repository(ctx).run(async (tx) => (await tx.query(sql.item, itemId))[0]);
}
export async function readStageOutputs(ctx: ProjectContext, itemId: string) {
  if (!validateId(itemId)) throw new Error("Invalid item");
  return repository(ctx).run((tx) => tx.query(sql.outputs, itemId));
}

export async function listStageTurns(ctx: ProjectContext, kind: sql.TurnKind) {
  if (kind !== "agent" && kind !== "delivery") invalid("Invalid stage turn kind");
  return repository(ctx).run((tx) => tx.query(sql.stageTurns, kind, false));
}

interface Stage {
  itemId: string;
  traversalId: string;
}

async function deliveryTurn(tx: Tx, project: string, itemId: string, traversalId: string) {
  if (!validateId(itemId) || !validateId(traversalId)) invalid("Invalid stage claim");
  await tx.query(lockStarts, project);
  await labelCursor(tx);
  const [turn] = await tx.query(sql.stageTurn, itemId, traversalId);
  return turn?.kind === "delivery" ? turn : undefined;
}

/**
 * People outside may take days, and so may a repair of the target branch. Meanwhile the delivery takes no place. A
 * wait for people names the operation of the finished publication they look at: an earlier one of the ticket says nothing
 * about a newer change. Without one it waits for the target branch, which can break before anything was sent.
 */
export async function startDeliveryWait(
  ctx: ProjectContext,
  { itemId, traversalId, publication }: Stage & { publication: string | null },
): Promise<{ variant: "waiting" } | { variant: "refused"; reason: "cannot_wait" }> {
  return repository(ctx).run(async (tx) => {
    if (publication !== null && !validateId(publication)) invalid("Invalid delivery wait");
    const turn = await deliveryTurn(tx, ctx.projectId, itemId, traversalId);
    const refused = { variant: "refused", reason: "cannot_wait" } as const;
    if (turn?.status !== "running") return refused;
    const [allowed] = await tx.query(sql.canWait, itemId, publication);
    if (allowed === undefined) throw new Error("Missing publication check");
    if (!allowed) return refused;
    if ((!turn.waiting || turn.requested) && !(await tx.query(sql.beginWait, itemId, traversalId))[0])
      stale("STALE_TRAVERSAL");
    return { variant: "waiting" };
  });
}

export async function endDeliveryWait(
  ctx: ProjectContext,
  { itemId, traversalId }: Stage,
): Promise<"granted" | "waiting"> {
  return repository(ctx).run(async (tx) => {
    const turn = await deliveryTurn(tx, ctx.projectId, itemId, traversalId);
    if (!turn || turn.status === "stopping" || turn.status === "closed" || isOutcome(turn.status))
      stale("STALE_TRAVERSAL");
    if (!turn.waiting) return "granted";
    const { maxOpen } = await policy(tx);
    const { count } = await takenPlaces(tx, await activeTries(tx.query), itemId);
    const grant = count < maxOpen;
    if (!grant && turn.requested) return "waiting";
    if (!(await tx.query(grant ? sql.endWait : sql.requestPlace, itemId, traversalId))[0]) stale("STALE_TRAVERSAL");
    return grant ? "granted" : "waiting";
  });
}

/**
 * Claims follow queue order. Pools govern parallel agent runs, but a delivery is exclusive until its merge was sent to the
 * host's queue. A repair waits for no other.
 */
export async function takeStageTurn(
  ctx: ProjectContext,
  { itemId, traversalId, claimId }: { itemId: string; traversalId: string; claimId: string },
): Promise<"granted" | "waiting"> {
  if (!validateId(itemId) || !validateId(traversalId) || !validateId(claimId)) invalid("Invalid stage claim");
  return repository(ctx).run(async (tx) => {
    await labelCursor(tx);
    const [turn] = await tx.query(sql.stageTurn, itemId, traversalId);
    if (!turn || turn.status === "stopping" || turn.status === "closed" || isOutcome(turn.status))
      stale("STALE_TRAVERSAL");
    if (turn.waiting) return "waiting";
    if (turn.claimId !== null) return turn.claimId === claimId ? "granted" : "waiting";
    if (turn.status !== "running") return "waiting";
    if (turn.kind === "delivery") await tx.query(sql.clearLapsedDelivery);
    // The change that holds the turn may be waiting for this very repair of the target branch.
    const repairs =
      turn.kind === "delivery" &&
      (await intakeOf(tx, itemId))?.record.sourceObject.connectorInstanceId === REPAIR_SOURCE;
    if (!repairs) {
      const queue = await tx.query(sql.stageTurns, turn.kind, true);
      if (queue.find((entry) => !entry.held)?.itemId !== itemId) return "waiting";
      if ((await tx.query(sql.blockedTurn, turn.kind))[0]) return "waiting";
    }
    return (await tx.query(sql.claimStageTurn, itemId, traversalId, claimId))[0] ? "granted" : "waiting";
  });
}

/** One read of an item: its state and since when, the intake that made it and the runs of its current traversal. */
export async function readWork(ctx: ProjectContext, itemId: string) {
  if (!validateId(itemId)) throw new Error("Invalid item");
  return repository(ctx).run((tx) => workOf(tx, itemId));
}
type Intake = Awaited<ReturnType<typeof intakeOf>>;
export async function workOf(tx: Tx, itemId: string) {
  const work = (await worksOf(tx, new Map([[itemId, await intakeOf(tx, itemId)]]))).get(itemId);
  return work?.item || work?.intake ? work : undefined;
}
/** The same for many items, whose intakes are read already. The number of queries doesn't grow with them. */
export async function worksOf(tx: Tx, intakes: ReadonlyMap<string, Intake>) {
  const items = new Map((await tx.query(sql.itemsOf, [...intakes.keys()])).map((row) => [row.itemId, row]));
  const current = [...items].flatMap(
    ([
      itemId,
      {
        item: { route },
      },
    ]) => {
      const traversal = route.at(-1);
      return traversal ? [[itemId, traversal] as const] : [];
    },
  );
  const traversals = new Map(current);
  const ids = current.map(([, { traversalId }]) => traversalId);
  const runs = Map.groupBy(
    current.length ? await tx.query(sql.traversalRuns, [...traversals.keys()], ids) : [],
    ({ itemId }) => itemId,
  );
  const facts = [...items.values()].map(({ item }) => item.factRef);
  const times = new Map(
    (facts.length ? await tx.query(sql.factTimes, facts) : []).map(({ factRef, at }) => [factRef, at]),
  );
  return new Map(
    [...intakes].map(([itemId, intake]) => {
      const { item, lastRunChangeAt } = items.get(itemId) ?? {};
      const traversal = traversals.get(itemId);
      const movedAt = item && times.get(item.factRef);
      return [
        itemId,
        {
          ...(item && { item }),
          ...(movedAt && { movedAt }),
          ...(lastRunChangeAt && { lastRunChangeAt }),
          ...(intake && { intake }),
          ...(traversal && { traversal }),
          runs: runs.get(itemId) ?? [],
        },
      ];
    }),
  );
}

export function takeoverShipmentPending(): Disposed {
  return {
    variant: "declined",
    decline: { code: "invalid_request", recovery: { variant: "ref", recoveryRef: "takeover_pending_shipment" } },
  };
}

export async function recordTakeover(
  tx: Tx,
  project: string,
  item: string,
  key: string,
  agentId?: string,
): Promise<Disposed> {
  await tx.query(takeOver, project, item, key);
  if (agentId && (await tx.query(sql.item, item))[0]?.takeoverActorId !== agentId)
    return {
      variant: "declined",
      decline: { code: "access_denied", recovery: { variant: "none" } },
    };
  await tx.query(supersedeTrackerUpdates, item, "pending", "unstarted");
  return { variant: "applied", resultingRef: itemRef(project, "item", item, key) };
}

/** The delegated cancellation and takeover become final in the same transaction. */
async function finishTakeoverCancellation(tx: Tx, project: string, item: string, key: string) {
  const command = (await tx.query(deliveredCommand, key))[0];
  if (
    command?.target !== item ||
    command.receipt.operationName !== "TakeOverWork" ||
    command.receipt.disposition !== "accepted"
  )
    return;
  const answer = (await tx.query(sql.pendingShipment, item)).length
    ? takeoverShipmentPending()
    : await recordTakeover(tx, project, item, key, command.receipt.actor.actorId);
  await settleReceipt(tx, project, key, answer);
}

/** The write of an item's state within a transaction that holds the label lock. */
export const itemArea = (tx: Tx, project: string) => ({
  async projectTransition(
    request: TransitionRecordRequest,
    change: Change,
    eventId: string,
    addWaitForEdge?: AddWaitForEdge,
  ) {
    const { itemId, stageEvidence, fromState, toState } = request;
    const [prior] = await tx.query(sql.item, itemId);
    const current = prior?.revision ?? 0;
    const expected = request.expectedRevision ?? change.expectedRevision ?? current;
    if (expected !== current || (prior?.status ?? "received") !== fromState) stale("STALE_ITEM");
    const revision = current + 1;
    let waits: readonly sql.WaitForEdge[] | undefined;
    let depth = prior?.depth ?? 0;
    for (const link of change.links ?? []) {
      if (
        !validateItemLink(link) ||
        checkRules(link, { projectId: project }).length ||
        link.targetItemId !== itemId ||
        !["spawned", "blocks", "informs"].includes(link.kind)
      )
        throw new Error("Invalid item link");
      if (link.kind === "blocks") {
        if (!addWaitForEdge) throw new Error("Missing wait rule");
        waits ??= await tx.query(sql.waits, project);
        const result = addWaitForEdge(waits, { waiter: itemId, waitsOn: link.sourceItemId });
        if (!result.ok) throw new Error(result.error.rejected);
        waits = result.value;
      }
      if (link.kind === "spawned") {
        if (prior || depth !== 0) throw new Error("Item already has lineage");
        const [parent] = await tx.query(sql.item, link.sourceItemId);
        if (!parent) throw new Error("Missing spawn parent");
        depth = parent.depth + 1;
      }
    }
    const route = prior?.route ?? [];
    const active = route.at(-1);
    let outputLabels: Labels | undefined;
    if (prior?.workType === "bug" && (stageEvidence || toState === "delivered")) {
      const [current] = await tx.query(researchResult, itemId, null);
      const output = stageEvidence?.outputs[0];
      if (
        !current ||
        fromState !== "running" ||
        toState !== "running" ||
        stageEvidence?.outputs.length !== 1 ||
        stageEvidence.acceptedRevisionRef ||
        output?.outputRef !== current.artifactId
      )
        invalid("Missing bug evidence");
      if (stageEvidence.stageId === "reproduce" && output.outputId === "test") {
        if (!(await untrustedRed(tx, itemId, current)) || !(await bugInput(tx, itemId, "reproduce")))
          invalid("Missing untrusted red report or triage");
      } else if (stageEvidence.stageId !== "triage" || output.outputId !== "triage") invalid("Unknown bug output");
      outputLabels = current.labels;
    }
    if (prior?.workType === "research" && (stageEvidence || toState === "delivered")) {
      const [decision] = await tx.query(direction, itemId);
      const [current] = await tx.query(researchResult, itemId, null);
      const output = stageEvidence?.outputs[0];
      const decidedPlan = !decision && (await intakeOf(tx, itemId))?.ticket.title?.startsWith("Plan:") === true;
      if (
        decision?.choice === "decline" ||
        (!decision && !decidedPlan) ||
        !current ||
        stageEvidence?.outputs.length !== 1 ||
        output?.outputRef !== current.artifactId ||
        fromState !== "running"
      )
        invalid("Missing research evidence");
      outputLabels = current.labels;
      if (toState === "delivered") {
        if (
          (stageEvidence.stageId !== "investigate" &&
            (stageEvidence.stageId !== "review" || route.at(-2)?.stageId !== "investigate")) ||
          output.outputId !== "report" ||
          current.mediaKind === "research_direction" ||
          !(await chosenBrief(tx, itemId))
        )
          invalid("Research delivery requires the chosen brief and report");
      } else if (
        stageEvidence.stageId === "investigate" ||
        (stageEvidence.stageId === "review" &&
          route.at(-2)?.stageId === "investigate" &&
          (await intakeOf(tx, itemId))?.ticket.title?.startsWith("Plan:") === true)
      ) {
        if (
          toState !== "running" ||
          output.outputId !== "report" ||
          current.mediaKind === "research_direction" ||
          !(await chosenBrief(tx, itemId))
        )
          invalid("Research review requires the chosen brief and report");
      } else if (
        stageEvidence.stageId !== "brief" ||
        output.outputId !== "brief" ||
        (decision
          ? current.mediaKind === "research_direction" ||
            current.traversalId !== decision.traversalId ||
            current.resultDigest !== decision.resultDigest ||
            !stageEvidence.checkpoints.some(
              (c) => c.checkpointId === "direction" && c.evidenceRef === decision.commandKey,
            )
          : current.mediaKind !== "research_direction" || stageEvidence.checkpoints.length > 0)
      )
        invalid("The direction does not match the brief");
    }
    if (stageEvidence) {
      const { traversalId, stageId, outputs } = stageEvidence;
      if (active?.traversalId !== traversalId || active.stageId !== stageId) stale("STALE_TRAVERSAL");
      if (new Set(outputs.map((o) => o.outputId)).size !== outputs.length) throw new Error("Duplicate stage output");
      for (const { outputId, outputRef } of outputs) {
        const fields = [itemId, traversalId, outputId, outputRef, change.headRevision ?? null] as const;
        if (
          !(await tx.query(sql.saveOutput, project, ...fields))[0] &&
          !(await tx.query(sql.matchingOutput, ...fields))[0]
        )
          conflict();
      }
    }
    const enter = change.enter ?? request.enteredStage;
    if (active) {
      if (request.roundRetry && fromState === "running" && toState === "running" && !enter)
        active.roundRetry = request.roundRetry;
      else delete active.roundRetry;
      if (!enter && request.roundFailure && (toState === "running" || toState === "paused"))
        active.roundFailure = request.roundFailure;
      else delete active.roundFailure;
    }
    const { turnKind } = change;
    if (turnKind !== undefined && (!enter || (turnKind !== "agent" && turnKind !== "delivery")))
      invalid("Invalid stage turn");
    const { edge } = change;
    if (enter) {
      if (
        toState !== "running" ||
        !sql.traversal(enter) ||
        route.some((r) => r.traversalId === enter.traversalId) ||
        (await tx.query(sql.usedTraversal, itemId, enter.traversalId))[0]
      )
        invalid("Invalid traversal");
      const traversalSeq = (active?.traversalSeq ?? route.length) + 1;
      const previous = route.findIndex((r) => r.stageId === enter.stageId);
      const round = change.round ?? route[previous]?.round;
      const roundHistory = request.enteredStage?.roundHistory;
      const planCorrection =
        prior?.workType === "research" && active?.stageId === "review" && enter.stageId === "investigate";
      if (previous >= 0 && !planCorrection) {
        // Keep the report and its objection while the planner corrects it, then replace that pair at review.
        if (prior?.workType === "research" && enter.stageId === "review" && active?.stageId === "investigate")
          route.splice(previous - 1, 2);
        else route.splice(previous);
      }
      const { roundFailure } = request;
      const step = {
        ...enter,
        traversalSeq,
        ...(round && { round }),
        ...(roundHistory && { roundHistory }),
        ...(roundFailure && { roundFailure }),
      };
      if (!sql.traversal(step)) invalid("Invalid round");
      route.push(step);
    }
    const workType = change.workType ?? prior?.workType ?? (await intakeOf(tx, itemId))?.workType ?? null;
    const cohort = change.cohort ?? prior?.cohort ?? { variant: "stable" };
    const manifest =
      change.manifestId ??
      prior?.manifestId ??
      (await tx.query(storedManifest, itemId, null, null))[0]?.manifest.manifestId ??
      null;
    if (
      !validateCohort(cohort) ||
      (workType !== null && !validateId(workType)) ||
      (manifest !== null && !validateId(manifest))
    )
      throw new Error("Invalid item selection");
    // A resume answers the reason that the item stood still for.
    const kept = fromState === "paused" && toState === "running" ? undefined : prior?.endReason;
    const endReason = (change.round ? undefined : request.reasonRef) ?? kept ?? null;
    await tx.query(
      sql.saveItem,
      project,
      itemId,
      workType,
      toState,
      depth,
      JSON.stringify(cohort),
      manifest,
      JSON.stringify(route),
      revision,
      eventId,
      endReason,
      request.ciWaitUntil ?? null,
    );
    if (active && (enter || toState === "stopping" || toState === "closed" || isOutcome(toState)))
      await tx.query(sql.endWait, itemId, active.traversalId);
    if (enter) {
      if (active && (await tx.query(sql.pendingShipment, itemId)).length) stale("SHIPMENT_PENDING");
      const [previous] = active ? await tx.query(sql.releaseStageTurn, itemId, active.traversalId) : [];
      if (previous === "delivery" && (await tx.query(openOfItem, itemId)).length) stale("APPROVAL_PENDING");
      if (turnKind) {
        const returned =
          turnKind === "agent" &&
          (previous === "delivery" ||
            (prior?.workType === "research" && active?.stageId === "review" && enter.stageId === "investigate") ||
            (await intakeOf(tx, itemId))?.record.sourceObject.connectorInstanceId === REPAIR_SOURCE);
        await tx.query(sql.queueStageTurn, project, itemId, enter.traversalId, turnKind, returned);
      }
    } else if (active && (isOutcome(toState) || toState === "closed")) await tx.query(sql.releaseFinished, itemId);
    // Also used by lost-item cancellation. A late fetch cannot reopen a stopped intake.
    if (fromState === "received" && (toState === "stopping" || toState === "failed" || toState === "cancelled"))
      await tx.query(dismissObserved, itemId, toState === "failed" ? "workflow_failed" : "item_cancelled");
    if ((fromState === "received" || fromState === "stopping") && (toState === "failed" || toState === "cancelled")) {
      const [stepId] = await tx.query(steps.orphan, itemId);
      if (stepId) {
        const outcome = { variant: "cancelled", stepId, reason: "item_cancelled" };
        await tx.query(steps.close, stepId, outcome.variant, JSON.stringify(outcome));
      }
    }
    for (const link of change.links ?? [])
      await tx.query(sql.link, project, link.sourceItemId, itemId, link.kind, link.evidenceRef);
    if (edge) {
      const previousCap = prior?.edges.find((e) => e.edgeId === edge.edgeId)?.cap;
      if (previousCap != null && edge.cap === undefined) throw new Error("Missing edge cap");
      if (!validateId(edge.edgeId) || (edge.cap !== undefined && (!Number.isSafeInteger(edge.cap) || edge.cap < 1)))
        throw new Error("Invalid edge");
      const [count] = await tx.query(sql.takeEdge, project, itemId, edge.edgeId, edge.cap ?? null, revision);
      if (!count || (edge.cap !== undefined && count > edge.cap)) throw new Error("EDGE_CAP_EXCEEDED");
    }
    if (fromState === "stopping" && toState === "cancelled" && request.commandKey)
      await finishTakeoverCancellation(tx, project, itemId, request.commandKey);
    return { revision, stageId: route.at(-1)?.stageId, endReason, outputLabels };
  },
});
const activity = recordActivityWith(itemArea);

const OUTCOMES = {
  delivered: "Delivered",
  failed: "Failed",
  cancelled: "Cancelled",
} as const;
type OutcomeState = keyof typeof OUTCOMES;

const isOutcome = (state: TransitionRecordRequest["toState"]): state is OutcomeState =>
  state === "delivered" || state === "failed" || state === "cancelled";

// Only fixed codes may be published in the outline. The stored transition keeps the full reason.
const OUTLINE_REASONS = new Set([
  "acceptance_not_recorded",
  "access_withdrawn",
  "approval_expired",
  "approval_lost_midway",
  "approval_mismatch",
  "approval_outdated",
  "approval_reused",
  "approval_scope_incomplete",
  "approval_voided_repeatedly",
  "approvals_exhausted",
  "base_moved",
  "brief_withheld",
  "bug_result_withheld",
  "bug_shipping_unavailable",
  "cancelled_after_merge",
  "cancelled_with_ship_operation_in_progress",
  "change_checks_failed",
  "ci_check_missing",
  "ci_failed",
  "ci_never_started",
  "ci_only_skipped",
  "ci_wait_exhausted",
  "clean_pass",
  "cleared_false_positive",
  "conflicting_findings",
  "contract_unamended",
  "direction_declined",
  "gate_not_assessed",
  "head_moved",
  "host_unreadable",
  "in_merge_queue",
  "merge_queue_unconfirmed",
  "inputs_unbound",
  "invalid_brief",
  "invalid_bug_result",
  "invalid_report",
  "journal_unread",
  "local_fix",
  "main_repair",
  "main_red",
  "main_red_before",
  "main_red_once",
  "main_unverified",
  "max_transitions",
  "merge_forbidden",
  "merge_refused",
  "no_approval",
  "no_change_summary",
  "no_route",
  "not_ready",
  "nothing_to_ship",
  "out_of_scope",
  "owner_cancelled",
  "owner_clearance_required",
  "policy_changed",
  "preparation_failed",
  "program_mismatch",
  "progress_loop",
  "progress_silent",
  "proposal_not_allowed",
  "protected_path",
  "protected_value_shown",
  "rejected",
  "remediation_closed",
  "remediation_unresolved",
  "report_withheld",
  "reproduction_refused",
  "route_needs_a_choice",
  "run_end_unproven",
  "run_needs_another_provider",
  "run_not_resumed",
  "runtime_revoked",
  "ship_condition_unmet",
  "ship_not_planned",
  "ship_refused",
  "ship_unresolved",
  "ship_verified",
  "stage_assessment_escalated",
  "still_active",
  "successful_end_without_a_pass",
  "systemic_redesign",
  "task_failed_after_retries",
  "task_text_unsafe",
  "task_text_unusable",
  "triage_duplicate",
  "triage_feature_request",
  "triage_insufficient_information",
  "triage_non_bug",
  "triage_systemic_cause",
  "unclassified_finding",
  "unknown_frame",
  "unsupported_gate_kind",
  "validation_failed",
  "workflow_end_unproven",
  "workflow_failed",
  "workflow_gone",
  "workflow_gone_while_shipping",
]);

function outlineStatement(toState: OutcomeState, stageId: string | undefined, endReason: string | null): string {
  const parts = [`${OUTCOMES[toState]}.`];
  if (stageId !== undefined) parts.push(`Stage: ${stageId}.`);
  if (endReason !== null) {
    const [code = ""] = endReason.split(":", 1);
    parts.push(`Reason: ${OUTLINE_REASONS.has(code) ? code : "other"}.`);
  }
  const statement = parts.join(" ");
  if (statement.length >= 512) throw new Error("Item outline exceeds statement limit");
  return statement;
}

/** The ID of the one outline that an item gets when it enters its end. */
export const outlineId = (projectId: string, itemId: string) =>
  `outline-${digest(["item.outline", projectId, itemId]).slice(7)}`;

/** The fact that goes with the change, followed by the item's outline when the item enters its end. */
export function transitionEntries(
  request: TransitionRecordRequest,
  fact: Fact,
  statement: string,
  labelCursor: number,
  projected: { stageId: string | undefined; endReason: string | null },
): LedgerEntry[] {
  const { projectId, itemId, stageEvidence, fromState, toState } = request;
  const causation = request.causation ?? fact.causation;
  const aggregate = { kind: "item", id: itemId };
  const inputs = [...new Set(stageEvidence?.outputs.map((o) => o.outputRef))].map((id) => ({ kind: "artifact", id }));
  const transition: LedgerEntry = {
    eventId: fact.eventId,
    contexts: fact.contexts,
    labels: fact.labels,
    provenance: fact.provenance,
    servingBuild: fact.servingBuild,
    causation,
    aggregate,
    inputs,
    labelCursor,
    body: {
      variant: "fact",
      factType: "item.transition",
      subjectId: itemId,
      statement,
      data: { schemaId, value: { ...request } },
      evidence: [],
    },
  };
  if (fromState === toState || !isOutcome(toState)) return [transition];
  const eventId = outlineId(projectId, itemId);
  const outline: LedgerEntry = {
    eventId,
    contexts: fact.contexts,
    labels: fact.labels,
    provenance: {
      ...fact.provenance,
      provenanceId: eventId,
      parentRefs: [fact.provenance.provenanceId],
    },
    servingBuild: fact.servingBuild,
    causation,
    aggregate,
    inputs: [{ kind: "ledger", id: fact.eventId }],
    labelCursor,
    body: {
      variant: "fact",
      factType: "item.outline",
      subjectId: itemId,
      statement: outlineStatement(toState, projected.stageId, projected.endReason),
      evidence: [],
    },
  };
  return [transition, outline];
}

// The workflow supplies the machine decision. Only a new activity may advance the read model.
export async function recordItemTransition(
  ctx: ProjectContext,
  input: TransitionRecordRequest,
  decision: Change,
  metadata: Fact,
  outbox: readonly Intent[] = [],
  addWaitForEdge?: AddWaitForEdge,
) {
  const [request, change, fact, intents] = structuredClone([input, decision, metadata, outbox] as const);
  if (
    !validateTransitionRecordRequest(request) ||
    request.projectId !== ctx.projectId ||
    checkRules(request, { projectId: ctx.projectId }).length
  )
    invalid("Invalid item transition");
  if (
    Object.keys(change).some(
      (key) =>
        ![
          "expectedRevision",
          "workType",
          "cohort",
          "manifestId",
          "links",
          "edge",
          "enter",
          "turnKind",
          "round",
          "headRevision",
        ].includes(key),
    ) ||
    (change.links !== undefined && !Array.isArray(change.links)) ||
    (change.edge !== undefined &&
      (!change.edge || Object.keys(change.edge).some((key) => key !== "edgeId" && key !== "cap"))) ||
    (change.enter !== undefined && (!sql.traversal(change.enter) || Object.keys(change.enter).length !== 2))
  )
    throw new Error("Unsupported item change");
  const statement = canonicalJson(change as unknown as JsonValue);
  if (statement.length > 4000) throw new Error("Item change exceeds fact limit");
  if (change.headRevision !== undefined && (!request.stageEvidence || !validateId(change.headRevision)))
    throw new Error("Invalid output head");
  const { workflowId, effectSeq, itemId } = request;
  const result = await activity(
    ctx,
    {
      workflowId,
      effectSeq,
      operation: "pipeline.recordTransition.v1",
      input: { request, change, eventId: fact.eventId, intents } as unknown as JsonValue,
    },
    async ({ area, labelCursor }) => {
      // The project label lock also serializes first inserts, where there is no item row to lock yet.
      const cursor = await labelCursor();
      const projected = await area.projectTransition(request, change, fact.eventId, addWaitForEdge);
      if (projected.outputLabels) {
        fact.labels = projected.outputLabels;
        fact.provenance.labels = projected.outputLabels;
      }
      const entries = transitionEntries(request, fact, statement, cursor, projected);
      return {
        result: { itemId, revision: projected.revision, recordedAt: fact.provenance.observedAt },
        entries,
        intents,
      };
    },
  );
  if (!validateTransitionRecordReceipt(result) || result.itemId !== itemId)
    throw new Error("Invalid stored transition");
  return result;
}

/** A brief counts in a later stage only while it is a committed output on the active route. */
export async function chosenBrief(tx: Tx, itemId: string) {
  const [decision] = await tx.query(direction, itemId);
  if (decision) {
    if (decision.choice === "decline") return null;
    const [brief] = await tx.query(researchResult, itemId, decision.traversalId);
    if (!brief || brief.resultDigest !== decision.resultDigest || brief.mediaKind === "research_direction") return null;
    const outputs = await tx.query(sql.outputs, itemId);
    return outputs.some(
      (o) => o.outputId === "brief" && o.outputRef === brief.artifactId && o.traversalId === decision.traversalId,
    )
      ? { ...brief, choice: decision.choice }
      : null;
  }
  const [item] = await tx.query(sql.item, itemId);
  const briefStep = item?.route.find((r) => r.stageId === "brief");
  if (!briefStep || (await intakeOf(tx, itemId))?.ticket.title?.startsWith("Plan:") !== true) return null;
  const [brief] = await tx.query(researchResult, itemId, briefStep.traversalId);
  if (brief?.mediaKind !== "research_direction") return null;
  const outputs = await tx.query(sql.outputs, itemId);
  return outputs.some(
    (o) => o.outputId === "brief" && o.outputRef === brief.artifactId && o.traversalId === briefStep.traversalId,
  )
    ? { ...brief, choice: null }
    : null;
}

/** Check the same visit under the transition lock. The signal carries no authority or research text. */
export function submitDirection(ctx: ProjectContext, request: CommandRequest, choices: number) {
  const { projectId } = ctx;
  const { owner, ownerChannel } = repository(ctx);
  if (!owner || !ownerChannel) invalid("Owner login required");
  const { target: itemId, payload, preconditions } = structuredClone(request);
  if (
    !validateSubmitDirection(payload) ||
    !preconditions ||
    typeof preconditions !== "object" ||
    !("expectedRevision" in preconditions)
  )
    invalid("Expected the brief and its revision");
  const { traversalId, resultDigest, choice } = payload;
  return disposeCommand(ctx, request, async (tx, key) => {
    await labelCursor(tx);
    const [item] = await tx.query(sql.item, itemId);
    const [brief] = await tx.query(researchResult, itemId, null);
    if (
      item?.workType !== "research" ||
      item.status !== "running" ||
      item.route.at(-1)?.stageId !== "brief" ||
      String(item.revision) !== preconditions.expectedRevision ||
      brief?.traversalId !== traversalId ||
      brief.resultDigest !== resultDigest ||
      brief.mediaKind === "research_direction" ||
      (await tx.query(direction, itemId)).length
    )
      return { variant: "declined", decline: { code: "stale_revision", recovery: { variant: "none" } } };
    if (choice !== "decline" && (!choices || Number(choice) > choices))
      return { variant: "declined", decline: { code: "invalid_request", recovery: { variant: "none" } } };
    await tx.query(saveDirection, projectId, itemId, traversalId, resultDigest, choice, key);
    await enqueueIntent(tx, projectId, {
      kind: "dispatch",
      dedupeKey: key,
      target: itemId,
      contract: "urn:factory:pipeline:DirectionReceived:1",
      payload: { projectId, itemId, traversalId },
      preconditions: {},
    });
    return {
      variant: "applied",
      resultingRef: {
        projectId,
        kind: "item",
        id: itemId,
        schemaId: "urn:factory:work:WorkStatus:1",
        labels: brief.labels,
        provenanceRef: brief.artifactId,
      },
    };
  });
}

/** Bind the verified suggestion count to the report under the transition lock. */
export function answerSuggestion(ctx: ProjectContext, request: CommandRequest, suggestions: number) {
  const { projectId } = ctx;
  const { owner, ownerChannel } = repository(ctx);
  if (!owner || !ownerChannel) invalid("Owner login required");
  const { target: itemId, payload } = structuredClone(request);
  if (!validateItemId(itemId) || !validateAnswerSuggestion(payload)) invalid("Expected a numbered suggestion");
  const { number, resultDigest, choice } = payload;
  return disposeCommand(ctx, request, async (tx, key) => {
    await labelCursor(tx);
    const [retro] = await tx.query(recentRetros, itemId);
    const [report] = retro ? await tx.query(researchResult, itemId, null) : [];
    if (!report || report.resultDigest !== resultDigest)
      return { variant: "declined", decline: { code: "stale_revision", recovery: { variant: "none" } } };
    if (number > suggestions)
      return { variant: "declined", decline: { code: "invalid_request", recovery: { variant: "none" } } };
    if (!(await tx.query(saveSuggestionAnswer, projectId, itemId, number, resultDigest, choice, key)).length)
      return { variant: "declined", decline: { code: "stale_revision", recovery: { variant: "none" } } };
    return {
      variant: "applied",
      resultingRef: {
        projectId,
        kind: "item",
        id: itemId,
        schemaId: "urn:factory:work:WorkStatus:1",
        labels: report.labels,
        provenanceRef: report.artifactId,
      },
    };
  });
}

/** The first answer wins, even when it refused the test. A replacement run cannot reuse the answer. */
export function recordReproduction(
  ctx: ProjectContext,
  itemId: string,
  traversalId: string,
  input: UntrustedReproduction,
) {
  const report = structuredClone(input);
  if (!validateUntrustedReproduction(report)) invalid("Invalid untrusted report");
  return repository(ctx).run(async (tx) => {
    await labelCursor(tx);
    const [item] = await tx.query(sql.item, itemId);
    const [current] = await tx.query(researchResult, itemId, null);
    if (
      item?.workType !== "bug" ||
      !["running", "paused"].includes(item.status) ||
      item.route.at(-1)?.stageId !== "reproduce" ||
      current?.traversalId !== traversalId ||
      current.resultDigest !== report.resultDigest ||
      (report.outcome.variant === "red" && report.outcome.baseRevision !== (await intakeOf(tx, itemId))?.baseRevision)
    )
      stale("STALE_TRAVERSAL");
    const [saved] = await tx.query(sql.reproduction, itemId, traversalId);
    if (saved) return saved;
    await tx.query(sql.saveReproduction, ctx.projectId, itemId, traversalId, JSON.stringify(report));
    return report;
  });
}

async function untrustedRed(tx: Tx, itemId: string, result: { traversalId: string; resultDigest: string }) {
  const [report] = await tx.query(sql.reproduction, itemId, result.traversalId);
  return report?.outcome.variant === "red" &&
    report.resultDigest === result.resultDigest &&
    report.outcome.baseRevision === (await intakeOf(tx, itemId))?.baseRevision
    ? report.outcome
    : null;
}

/** Only an active, completed producer whose output was recorded can supply the next session. */
export async function bugInput(tx: Tx, itemId: string, stage: "reproduce" | "implement") {
  const [item] = await tx.query(sql.item, itemId);
  const outputId = stage === "reproduce" ? "triage" : "test";
  const previous = item?.route.at(-2);
  if (
    item?.workType !== "bug" ||
    item.route.at(-1)?.stageId !== stage ||
    previous?.stageId !== (stage === "reproduce" ? "triage" : "reproduce")
  )
    return null;
  const { traversalId } = previous;
  const [stored] = await tx.query(researchResult, itemId, traversalId);
  if (
    !stored ||
    !(await tx.query(sql.outputs, itemId)).some(
      (o) => o.outputId === outputId && o.traversalId === traversalId && o.outputRef === stored.artifactId,
    )
  )
    return null;
  if (stage === "reproduce") return { ...stored, untrustedRed: null };
  const red = await untrustedRed(tx, itemId, stored);
  return red ? { ...stored, untrustedRed: red } : null;
}
