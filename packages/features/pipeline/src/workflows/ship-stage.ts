// A ship stage's gate: the operation is planned for the current head, the owner approves exactly that, each step is
// dispatched once under that approval and proved by a probe, the merge waits for CI, and the merged revision is
// recorded as accepted and checked on its target branch. No other path returns `shipped`. The phases are the ship_stage machine's.

import type {
  BaseJoinRequest,
  EffectProposal,
  GateVerdict,
  Id,
  RecordAcceptedInput,
  Scope,
  StageEvidence,
  StepReconciliation,
} from "@acharapakha/factory-contracts";
import type { Instant } from "@acharapakha/factory-contracts/kernel";
import {
  applyStepEvent,
  judgedProbe,
  nextStep,
  type OperationPlan,
  planOperation,
  type StepEvent,
} from "@acharapakha/factory-domain/effects";
import { route, type ValidWorkType } from "@acharapakha/factory-domain/work";
import { ApplicationFailure, patched, uuid4 } from "@temporalio/workflow";
import {
  CI_WAIT,
  dispatchEvents,
  effectIntent,
  type GateExit,
  gateDecision,
  legacyMainDecision,
  mainDecision,
  noteAnswer,
  reviewReturn,
  type ShipEvent,
  saidNo,
  shipPlanProblem,
  shipTransition,
  stepScopeDigest,
  unanswered,
} from "./decisions.ts";
import {
  ACCESS_WITHDRAWN,
  APPROVAL_HELD,
  APPROVAL_OUTDATED,
  APPROVAL_WITHDRAWN,
  BASE_MOVED,
  HOST_UNREADABLE,
  IN_MERGE_QUEUE,
  NOTHING_TO_SHIP,
  orFailure,
  orNull,
  POLICY_CHANGED,
} from "./io.ts";
import { type ItemRun, RuntimeRevoked } from "./item-run.ts";
import { beginRepair, waitForRepair } from "./main-repair.ts";
import { type EndReason, reported } from "./reasons.ts";
import { firstPollCiWaitEnabled, itemEndEnabled, roundsEnabled, unlimitedReturnsEnabled } from "./round-patch.ts";
import type { Approval, ShipPhase } from "./types.ts";

/** A void sends the operation back to the gate with fresh facts; at this many the owner has to look. */
const MAX_VOIDS = 3;
/** The approval allowance bounds one round's history. */
const MAX_APPROVALS = 20;
/**
 * How often a round joins its change with a target branch that moved. A move is no
 * fault of the change, so this only keeps the history of one run within what the server takes: 51,200 events, and up to
 * about 1,300 for each join when its checks take the whole two hours.
 */
const MAX_JOINS = 25;
/**
 * How often storage is asked for the answer while the owner is waited for. The relay gives a signal up after a day, and
 * a ticket whose signal was lost would wait for ever. Often enough for that, and few enough for a wait of months.
 */
const ANSWER_POLL_MS = 6 * 60 * 60_000;
/**
 * Only a person can end this wait, so it is asked about every hour of the first day and then once a day. The history of
 * the workflow then has room for years of it. Letting a paused item go on asks at once.
 */
const HELD_POLL_MS = 60 * 60_000;
const HELD_POLLS = 24;
const HELD_LATER_MS = 24 * 60 * 60_000;
const OUTSIDE_REVIEW_POLL_MS = 30 * 60_000;
const OUTSIDE_REVIEW_MAX_MS = 30 * 24 * 60 * 60_000;

const SHIP_ENDS: ReadonlySet<ShipPhase> = new Set(["shipped", "finding", "escalated"]);

const now = () => Date.now() as Instant;

/** A plan without a merge step only publishes. */
interface PassPlan {
  readonly proposal: EffectProposal;
  readonly mergeStepId?: Id;
}

type StageScope = Scope & { readonly itemId: NonNullable<Scope["itemId"]>; readonly traversalId: Id };

export interface DeliveryPlace {
  released: boolean;
  takeTurn(approval: Approval): Promise<boolean>;
}

function legacyReviewAvailable(def: ValidWorkType, counters: Record<string, number>) {
  const again = def.definition.edges.find(({ onOutcome }) => onOutcome === "review_after_join");
  return again?.cap !== undefined && (counters[again.edgeId] ?? 0) < again.cap;
}

export async function ship(
  run: ItemRun,
  def: ValidWorkType,
  scope: StageScope,
  place: DeliveryPlace,
): Promise<GateExit> {
  const { state } = run;
  const joinReviewed = state.reviewingJoin === true;
  // Inside the stage only a revoked runtime leads back here.
  if (state.shipPhase === null || SHIP_ENDS.has(state.shipPhase)) {
    state.shipPhase = "planning";
    // The agent went on from its own commit, which can lack what a join added to the pushed one.
    if (state.secondLookAt) {
      if (!unlimitedReturnsEnabled()) delete state.secondLookAt;
    } else if (state.reviewingJoin) delete state.reviewingJoin;
    else if (state.pushProved) Object.assign(state, { pushTried: false, joinFirst: true });
  } else move(run, "runtime_revoked");
  passes: for (let voids = 0; ; ) {
    state.approval = null;
    state.operation = null;
    await run.waitsForCi(null);
    await run.running();
    const missed = await recordedNo(run, scope);
    if (missed) return leave(run, ...saidNo(missed));
    if (state.joinFirst) {
      const joined = await join(run, scope, baseMoved(uuid4(), true));
      if (joined !== "joined") return joined;
      continue;
    }

    // The pull request comes first. Only a later pass, which finds it open for this head, plans the merge.
    const first = await patiently(run, async () => {
      const answer = await run.call.planPublication(stageRequest(run, scope));
      return answer.variant === "planned" ? answer.plan : null;
    });
    // Storage plans nothing for a paused item.
    await run.running();
    // Planned again at every pass: in one traversal the same head has the same operation key, a new head a new one.
    const request = stageRequest(run, scope);
    const { requestId } = request;
    const plan =
      "failure" in first
        ? first
        : first.answer
          ? { answer: first.answer }
          : await patiently(run, () => run.call.planShip(request));
    if ("failure" in plan) {
      if (plan.failure === HOST_UNREADABLE)
        return leaveUnsent(run, scope, "plan_refused", escalated(HOST_UNREADABLE, requestId));
      if (plan.detail === "non_fast_forward")
        return leaveUnsent(run, scope, "plan_refused", escalated(plan.detail, requestId));
      return plan.failure === NOTHING_TO_SHIP
        ? leaveUnsent(run, scope, "nothing_to_ship", {
            result: "finding",
            findingId: requestId,
            kind: "local_fix",
            reason: "nothing_to_ship",
          })
        : leaveUnsent(run, scope, "plan_refused", escalated("ship_not_planned", requestId));
    }
    const { proposal, mergeStepId }: PassPlan = plan.answer;
    const { operationKey } = proposal;
    const problem = shipPlanProblem(def, plan.answer);
    if (problem !== null) return leaveUnsent(run, scope, "plan_refused", escalated(problem, operationKey));
    move(run, "ship_planned");

    const offer = await patiently(run, () => run.call.proposeEffect(proposal));
    if ("failure" in offer) {
      if (offer.failure === HOST_UNREADABLE)
        return leaveUnsent(run, scope, "gate_unusable", escalated(HOST_UNREADABLE, operationKey));
      const { detail } = offer;
      const reason =
        detail === "non_fast_forward" || detail === "pr_representation_changed" || detail === "unknown_pr"
          ? detail
          : "proposal_not_allowed";
      return leaveUnsent(run, scope, "gate_unusable", escalated(reason, operationKey));
    }
    const proposed = offer.answer;
    const allowed = proposed.disposition === "allowed" || proposed.disposition === "approval_pending";
    if (!allowed || proposed.operationId === undefined) {
      return leaveUnsent(run, scope, "gate_unusable", escalated("proposal_not_allowed", proposed.proposalId));
    }

    // The newest one, whatever commit it was of: through it an earlier no of the owner still counts.
    const previousApprovalId = state.usedApprovals.at(-1)?.approvalId;
    const verdict = await assessGate(run, scope, operationKey, previousApprovalId);
    if (verdict === HOST_UNREADABLE)
      return leaveUnsent(run, scope, "gate_unusable", escalated("host_unreadable", operationKey));
    if (verdict === null) return leaveUnsent(run, scope, "gate_unusable", escalated("gate_not_assessed", operationKey));
    const decision = gateDecision(verdict, proposal);
    if (decision.next === "leave") {
      const denied = await recordedNo(run, scope);
      if (denied) return leave(run, ...saidNo(denied));
      if (decision.exit.result === "finding" && decision.exit.reason === "head_moved") {
        const end = await join(run, scope, decision.exit);
        if (end === "joined") continue;
        return end;
      }
      return leave(run, decision.exit.result === "finding" ? "gate_failed" : "gate_unusable", decision.exit);
    }

    if (verdict.variant === "owner_required" && verdict.reviewAfterJoin) {
      // The gate could not prove that the reviewed change survived the join.
      if (roundsEnabled() || legacyReviewAvailable(def, state.edgeCounters)) {
        const denied = await recordedNo(run, scope);
        if (denied) return leave(run, ...saidNo(denied));
        state.reviewingJoin = true;
        const findingId = verdict.assessmentRef;
        return leave(run, "review_after_join", { result: "finding", findingId, kind: "review_after_join" });
      }
    }

    // The writer never saw the joined commit, so a new round on today's target branch is the way on. An owner who asked
    // to see this version decides first.
    if (
      joinReviewed &&
      verdict.variant === "owner_required" &&
      !verdict.ownerLook &&
      verdict.reasons.includes("unfavourable")
    )
      return leaveUnsent(run, scope, "gate_failed", {
        result: "finding",
        findingId: verdict.assessmentRef,
        kind: "local_fix",
        reason: "review_objected",
      });

    const { approvalId, scopeDigest } = decision.scope;
    const previous = state.usedApprovals.at(-1);
    // The gate returns the existing ID with fresh step digests only for a proved join.
    // Keep the original answer and digest for withdrawals and the delivery turn.
    const carried =
      previous?.approvalId === approvalId &&
      previous.joined &&
      !previous.published &&
      previous.traversalId === scope.traversalId &&
      patched("carry-clean-join");
    if (carried) {
      const denied = await recordedNo(run, scope);
      if (denied) return leave(run, ...saidNo(denied));
      state.approval = previous.answer ?? null;
      move(run, "owner_required");
    } else {
      if (state.usedApprovals.some((used) => used.approvalId === approvalId)) {
        return leaveUnsent(run, scope, "gate_unusable", escalated("approval_reused", approvalId));
      }
      // The owner and the gate use the same return edge. Each correction needs a fresh approval.
      const returned = def.definition.edges.reduce(
        (count, edge) => (edge.onOutcome === "sent_back" ? count + (state.edgeCounters[edge.edgeId] ?? 0) : count),
        0,
      );
      // So does an approval whose commit was replaced by a join, and one that only published.
      const beyond = state.usedApprovals.length - (MAX_APPROVALS + returned);
      const replaced = state.usedApprovals.filter((used) => used.joined || used.published).length;
      if (beyond >= replaced) {
        return leaveUnsent(run, scope, "gate_unusable", escalated("approvals_exhausted", approvalId));
      }
      const before = state.usedApprovals.findLast((used) => used.traversalId === scope.traversalId);
      const decide =
        !before &&
        run.reviewReturn === "available" &&
        reviewReturn(run.correctionRoutes(def), state.nextStageId, state.edgeCounters);
      if (decide) {
        await run.running();
        run.reviewReturn = {};
        const answer = await run.outlast(orNull(run.call.returnReview({ ...stageRequest(run, scope), approvalId })));
        const { revoked } = run.reviewReturn;
        run.reviewReturn = null;
        const exit = decide(answer);
        if (exit)
          return leave(
            run,
            "sent_back",
            exit.result === "finding" && patched("round-review-objections")
              ? { ...exit, reason: "review_objection" }
              : exit,
          );
        const denied = await recordedNo(run, scope);
        if (denied) return leave(run, ...saidNo(denied));
        // A stored return ends this pass. Only an approval still needs a live runtime.
        if (revoked) await run.revoke(revoked);
        await run.running();
      }
      if (mergeStepId && verdict.variant === "owner_required" && verdict.secondLook && state.closedTraversalId) {
        const edge = run
          .correctionRoutes(def)
          .definition.edges.find((e) => e.from === state.nextStageId && e.onOutcome === "second_look");
        if (
          edge?.to.variant === "stage" &&
          edge.to.stageId === "review" &&
          (edge.cap === undefined && unlimitedReturnsEnabled()
            ? !state.secondLookAt
            : !state.edgeCounters[edge.edgeId]) &&
          patched("second-look-before-approval")
        ) {
          const denied = await recordedNo(run, scope);
          if (denied) return leave(run, ...saidNo(denied));
          state.secondLookAt = state.closedTraversalId;
          return leave(run, "second_look", {
            result: "finding",
            findingId: verdict.assessmentRef,
            kind: "second_look",
          });
        }
      }
      // Set before the request: the answer may arrive before the request returns.
      state.approval = { approvalId, scopeDigest, state: "pending" };
      state.usedApprovals.push({ operationKey, approvalId, traversalId: scope.traversalId, answer: state.approval });
      move(run, "owner_required");
      const opened = await run.during(
        orNull(
          run.call.requestApproval({
            variant: "open",
            scope,
            authorizationRef: verdict.assessmentRef,
            proposalRef: proposed.proposalId,
            approvalScope: decision.scope,
          }),
        ),
      );
      if (opened?.approvalId !== approvalId || opened.scopeDigest !== scopeDigest) {
        // Storage opens nothing over an answer that this pass didn't know, so it is asked for that answer.
        const denied = await recordedNo(run, scope);
        if (denied) return leave(run, ...saidNo(denied));
        if (before?.answer?.voidCause !== "revoked")
          return leave(run, "approval_unusable", escalated("approval_mismatch", approvalId));
        // The owner took it back. The next assessment knows that, and counts as after any other void.
        state.approval = { approvalId, scopeDigest, state: "voided" };
      }
    }
    let answerAt = now() + ANSWER_POLL_MS;
    while (state.approval?.state === "pending") {
      const watch = mergeStepId && proposal.steps.length === 1 && patched("watch-conflicts-during-approval");
      const delay = watch ? Math.min(OUTSIDE_REVIEW_POLL_MS, Math.max(0, answerAt - now())) : ANSWER_POLL_MS;
      await run.waitUntil(() => state.approval?.state !== "pending", delay);
      if (state.approval?.state !== "pending") break;
      if (now() >= answerAt) {
        await recordedNo(run, scope);
        answerAt = now() + ANSWER_POLL_MS;
      }
      if (!watch || state.approval?.state !== "pending" || state.item.tag !== "running") continue;
      const result = await run.during(orNull(run.call.outsideReview({ scope, operationKey, approvalId, mergeStepId })));
      if (result !== "conflict") continue;
      const denied = await recordedNo(run, scope);
      if (denied) return leave(run, ...saidNo(denied));
      if (patched("close-pending-merge-on-conflict")) {
        if (state.approval?.state !== "pending") break;
        const closed = await run.outlast(
          run.call.outsideReview({ scope, operationKey, approvalId, mergeStepId, closePending: true }),
        );
        const answered = await recordedNo(run, scope);
        if (answered) return leave(run, ...saidNo(answered));
        if (closed !== "conflict" || state.approval.voidCause !== "target_changed") continue;
      } else if (state.approval?.state !== "pending" && state.approval?.state !== "approved") break;
      const joined = await join(run, scope, baseMoved(approvalId));
      if (joined === "joined") continue passes;
      return joined;
    }
    switch (state.approval?.state) {
      case "denied":
        return leave(run, ...saidNo(state.approval));
      case "expired":
        return leave(run, "approval_unusable", escalated("approval_expired", approvalId));
      case "approved": {
        const approval = state.approval;
        const acceptance = mergeStepId ? { scope, operationKey, approvalId, mergeStepId } : null;
        let outsideMerged = false;
        // Replay recorded waits, including the release and return of the delivery turn.
        const checksOutside =
          acceptance &&
          proposal.steps.length === 1 &&
          !patched("dispatch-without-outside-review") &&
          patched("wait-for-outside-review");
        if (checksOutside) {
          const outside = await waitForOutsideReview(run, acceptance, place);
          if (outside === "expired") {
            return leaveUnsent(run, scope, "approval_unusable", escalated("outside_review_wait_exhausted", approvalId));
          }
          outsideMerged = outside === "merged";
        }
        if (checksOutside && state.approval?.state !== "approved") break;
        if (mergeStepId && place.released) {
          const lost = () => state.approval?.state !== "approved";
          while (!lost()) {
            const answer = await run.outlast(run.call.endWait(scope));
            await run.waitUntil(lost, answer.status === "granted" ? 0 : OUTSIDE_REVIEW_POLL_MS);
            if (answer.status === "granted") break;
          }
          if (lost()) break;
        }
        // Several items can publish at once. Only dispatching a merge takes a turn.
        if (mergeStepId && !outsideMerged && !(await place.takeTurn(approval))) break;
        if (checksOutside && state.approval?.state !== "approved") break;
        if (mergeStepId) place.released = false;
        move(run, "approved");
        if (outsideMerged) {
          run.outsideMerged = true;
          move(run, "all_steps_verified");
        }
        const end = outsideMerged
          ? "complete"
          : await dispatchAll(run, def, scope, plan.answer, {
              operationId: proposed.operationId,
              approvalId,
              digestOf: (stepId) => stepScopeDigest(decision.scope, proposal, stepId),
            });
        if (end === "base_moved") {
          const joined = await join(run, scope, baseMoved(approvalId));
          if (joined === "joined") continue;
          return joined;
        }
        if (end === "joined") continue;
        if (end === "not_started") break;
        if (end !== "complete") return end;
        if (!acceptance) {
          await finishPublication(run, operationKey);
          continue;
        }
        // The operation proves the merge even if the separate acceptance write loses its answer.
        const evidence = {
          ...scope,
          stageId: state.nextStageId,
          assessmentRef: verdict.assessmentRef,
          outputs: [],
          checkpoints: [],
        };
        return finishMerge(run, scope, acceptance, proposed.operationId, evidence);
      }
    }
    // Voided, or used up before anything was sent. A revocation is not the operation's fault, so it is free.
    if (state.approval?.voidCause !== "revoked") voids += 1;
    move(run, "approval_lost", voids < MAX_VOIDS);
    if (voids >= MAX_VOIDS) return escalated("approval_voided_repeatedly", approvalId);
  }
}

/** Only histories that already entered this wait can reach it. */
async function waitForOutsideReview(
  run: ItemRun,
  input: RecordAcceptedInput & { scope: StageScope },
  place: { released: boolean },
) {
  const { scope } = input;
  const approved = () => run.state.approval?.state === "approved";
  const read = () => run.during(orNull(run.call.outsideReview(input)));
  let result = await read();
  if (result !== "wait" || !approved()) return result;

  const until = now() + OUTSIDE_REVIEW_MAX_MS;
  const publication = run.state.usedApprovals.findLast(
    (used) => used.published && used.traversalId === scope.traversalId,
  )?.operationKey;
  if (publication !== undefined) {
    // Capture the stored release before a revocation can restart this traversal's gate.
    const answer = await run.outlast(run.call.startWait({ ...scope, publication }));
    if (answer.variant === "waiting") place.released = true;
    await run.waitUntil(() => true);
  }

  while (result === "wait" && approved()) {
    await run.waitUntil(() => !approved(), Math.max(0, Math.min(OUTSIDE_REVIEW_POLL_MS, until - now())));
    if (!approved()) break;
    if (now() >= until) return "expired" as const;
    await recordedNo(run, scope, input.approvalId);
    if (approved()) result = await read();
  }

  return result;
}

export async function finishPublication(run: ItemRun, operationKey: Id): Promise<void> {
  const { state } = run;
  const used = state.usedApprovals.findLast((approval) => approval.operationKey === operationKey);
  if (used) used.published = true;
  state.pushProved = true;
  await run.operationClosed();
}

export async function finishMerge(
  run: ItemRun,
  scope: StageScope,
  acceptance: RecordAcceptedInput,
  operationId: Id,
  evidence: StageEvidence,
): Promise<GateExit> {
  const { approvalId } = acceptance;
  run.merged = { operationId, evidence };
  run.state.merge ??= { operationId };
  const { merge } = run.state;
  merge.acceptance = acceptance;
  if (run.state.ciWaitUntil !== null && patched("clear-settled-queue-deadline")) await run.waitsForCi(null);
  if (!merge.acceptedRevisionRef || !itemEndEnabled()) {
    const accepted = await run.finish(orNull(run.call.recordAccepted(acceptance)));
    // A stored revision proves this ship only when it names the approval just used.
    if (accepted?.integrityDecisionRef !== approvalId)
      return leave(run, "acceptance_missing", escalated("acceptance_not_recorded", approvalId));
    merge.acceptedRevisionRef = accepted.revisionRef;
  }
  const revisionRef = merge.acceptedRevisionRef;
  run.merged.evidence = { ...evidence, acceptedRevisionRef: revisionRef };
  return verifyMain(run, scope, revisionRef);
}

async function verifyMain(
  run: ItemRun,
  { projectId, itemId, traversalId }: StageScope,
  revisionRef: Id,
): Promise<GateExit> {
  const failed = (reason: EndReason): GateExit => ({
    result: "escalated",
    findingId: revisionRef,
    reason,
    afterMerge: true,
  });
  move(run, "acceptance_stored_unverified");
  const merge = run.state.merge;
  if (!merge) throw new Error("Missing merge");
  merge.verificationStarted ??= now();
  const started = merge.verificationStarted;
  const request = { projectId, itemId, traversalId, revisionRef };
  let failedOnce: string | undefined;
  for (;;) {
    const answer = await run.finish(orNull(run.call.verifyMain(request)));
    const decision = itemEndEnabled()
      ? mainDecision(answer, now() - started, merge.repairFailed)
      : legacyMainDecision(answer, now() - started, failedOnce);
    switch (decision.next) {
      case "retry":
        return leave(run, "main_failed", failed(decision.reason));
      case "verified":
        return leave(run, "main_verified", { result: "shipped", revisionRef, note: decision.note });
      case "repair": {
        const reason = `main_red:${decision.check}` as const;
        const start = await beginRepair(run, request, started);
        if (start.next === "recheck") {
          failedOnce = undefined;
          continue;
        }
        if (start.next === "poll" || "exhausted" in start || !patched("keep-repair-after-temporary-refusal"))
          merge.repairFailed = true;
        if (start.next === "red") return leave(run, "main_failed", failed(reason));
        move(run, "repair_started");
        const { repairItemId } = start;
        if (await waitForRepair(run, { ...request, repairItemId }))
          return leave(run, "main_verified", { result: "shipped", revisionRef });
        // Keep the entire repair ID within the reason's 128 characters.
        return leave(
          run,
          "main_failed",
          failed(`main_red:${decision.check.slice(0, 118 - repairItemId.length)}:${repairItemId}`),
        );
      }
      case "wait":
        if (itemEndEnabled() && run.state.item.tag === "stopping")
          return leave(run, "main_failed", failed("main_unverified"));
        failedOnce = decision.failedOnce;
        await run.settle(() => false, decision.ms);
    }
  }
}

/** The owner's no in this pass, which ends it. It can be to an approval that a revoked runtime left behind. */
const denialIn = ({ state }: ItemRun, { traversalId }: StageScope): Approval | undefined =>
  state.usedApprovals.find((used) => used.traversalId === traversalId && used.answer?.state === "denied")?.answer;

/**
 * The owner's no in this pass, as storage has it. Storage decides, and a signal only wakes the stage: it can be late, or
 * given up after an outage. While polling for a turn, read just its approval. The item is not stopped afterwards, and what was
 * answered during a stop is known. Without an answer from storage the item ends, because nobody knows what the owner said.
 */
export async function recordedNo(run: ItemRun, scope: StageScope, onlyApprovalId?: Id): Promise<Approval | undefined> {
  const { state } = run;
  const { projectId, itemId } = scope;
  const unanswered = () =>
    state.usedApprovals.filter(
      ({ traversalId, answer, approvalId, published }) =>
        (onlyApprovalId === undefined || approvalId === onlyApprovalId) &&
        !published &&
        traversalId === scope.traversalId &&
        (answer?.state === "pending" || answer?.state === "approved"),
    );
  for (let open = unanswered(); open.length > 0 && !denialIn(run, scope); open = unanswered()) {
    const since = run.pauses;
    const asked = open.map((used) => ({ used, before: used.answer?.state }));
    const unread = new Set<string>();
    for (const { approvalId } of open) {
      const stored = await run.during(orNull(run.call.readAnswer({ projectId, itemId, approvalId })));
      if (stored === null) unread.add(approvalId);
      else if (stored.variant === "resolved") noteAnswer(state, stored.resolved);
    }
    if (await run.resumed(since)) continue;
    // A signal can have told an answer during any of the reads.
    const unknown = asked.some(({ used, before }) => unread.has(used.approvalId) && used.answer?.state === before);
    if (unknown && !denialIn(run, scope)) return run.stop("answer_unreadable");
    break;
  }
  return denialIn(run, scope);
}

/** Leaves before anything was sent. A no of the owner goes first: it says more than whatever else ends the stage. */
async function leaveUnsent(run: ItemRun, scope: StageScope, event: ShipEvent, exit: GateExit): Promise<GateExit> {
  const denied = await recordedNo(run, scope);
  return denied ? leave(run, ...saidNo(denied)) : leave(run, event, exit);
}

/** Moves the stage to its next phase. A refused event is a defect of this file, so the workflow fails. */
function move(run: ItemRun, event: ShipEvent, allowed = false): void {
  const { shipPhase } = run.state;
  const next = shipPhase && shipTransition(shipPhase, event, allowed);
  if (!next) throw ApplicationFailure.nonRetryable(`${event} was refused in ${shipPhase}`, "invalid_transition");
  run.state.shipPhase = next;
}

/** Leaves the stage with `exit`, which `event` led to. */
function leave(run: ItemRun, event: ShipEvent, exit: GateExit): GateExit {
  move(run, event);
  run.state.ciWaitUntil = null;
  return exit;
}

/** Whether the broker's reason is a failed check. It may go on with the names of the checks. */
const isCiFailure = (reason: Id) => reason.split(":")[0] === "ci_failed";

const escalated = (reason: EndReason, findingId: Id): GateExit => ({ result: "escalated", findingId, reason });

const stageRequest = (run: ItemRun, { projectId, itemId, traversalId }: StageScope) => ({
  projectId,
  itemId,
  traversalId,
  stageId: run.state.nextStageId,
  requestId: uuid4(),
});

/** The target branch moved, and this change doesn't hold its new commits. */
const baseMoved = (findingId: Id, afterPush = false): Extract<GateExit, { result: "finding" }> => ({
  result: "finding",
  findingId,
  kind: "local_fix",
  reason: afterPush ? "base_moved_after_push" : BASE_MOVED,
});

/**
 * Replan and reassess the exact joined commit before dispatch. `moved` is the end when there is nothing to join, except for a
 * join before the first plan.
 */
async function join(
  run: ItemRun,
  scope: StageScope,
  moved: Extract<GateExit, { result: "finding" }>,
  pushed?: BaseJoinRequest["pushed"],
): Promise<"joined" | GateExit> {
  const { joins } = run.state;
  const atLimit =
    joins - (run.state.joinsBeforeRound ?? 0) >= MAX_JOINS || (joins >= 1000 && !unlimitedReturnsEnabled());
  if (!pushed && run.state.pushTried) {
    // A planned operation sent nothing. Only a proved earlier push can be its replacement's parent.
    if (atLimit || !run.state.pushProved) return leave(run, "target_moved", baseMoved(moved.findingId, true));
  }
  if (atLimit) return leave(run, "target_moved", moved);
  move(run, "target_moved", true);
  run.state.joins += 1;
  // The number is the record's identity, so no two joins of the item can share one, in whatever pass.
  const request = { ...stageRequest(run, scope), number: run.state.joins, ...(pushed && { pushed }) };
  // A pass that began beside an unfinished join would plan the old commit, and the join would then change what ships.
  const asked = await run.outlast(orFailure(run.call.joinBase(request)));
  if ("failure" in asked) {
    // After a timeout a worker can still be at it. Another pass could meet what it stores, so the round ends, also when
    // the runtime was revoked. Storage takes no join for an ended one.
    const revoked = await settledDespiteRevocation(run, scope);
    const denied = denialIn(run, scope);
    // A revoked stage can only be left with a new runtime.
    if (denied && revoked) throw revoked;
    if (denied) return leave(run, ...saidNo(denied));
    move(run, "join_failed");
    return run.stop("join_failed");
  }
  // Known before a revoked runtime can end this pass. The next one ships what is stored.
  const first = run.state.joinFirst;
  if (first && asked.answer.variant !== "refused") run.state.joinFirst = false;
  // An owner denial or withdrawal must carry forward to the next pass.
  const last = run.state.usedApprovals.at(-1);
  if (
    asked.answer.variant === "joined" &&
    last?.traversalId === scope.traversalId &&
    last.answer?.state !== "denied" &&
    last.answer?.voidCause !== "revoked"
  )
    last.joined = true;
  if (pushed && asked.answer.variant === "joined") {
    await run.operationClosed();
    run.state.pushProved = true;
  }
  // The owner can have stopped the item meanwhile. Whatever the join gave waits until they let it go on.
  await run.running();
  const { answer } = asked;
  switch (answer.variant) {
    case "joined":
      move(run, "base_joined");
      return "joined";
    case "unmoved":
      if (first) {
        move(run, "base_joined");
        return "joined";
      }
      return leaveUnsent(run, scope, "join_refused", moved);
    case "refused":
      return leaveUnsent(run, scope, "join_refused", {
        result: "finding",
        findingId: request.requestId,
        kind: "local_fix",
        reason: reported(answer.reason),
      });
  }
}

/**
 * Waits until the item runs and storage was asked for the owner's no. A revoked runtime ends a wait, also one for the
 * resume of a stopped item, so the wait begins again. Gives the last revocation.
 */
async function settledDespiteRevocation(run: ItemRun, scope: StageScope): Promise<RuntimeRevoked | null> {
  for (let revoked: RuntimeRevoked | null = null; ; ) {
    try {
      await run.running();
      await recordedNo(run, scope);
      return revoked;
    } catch (error) {
      if (!(error instanceof RuntimeRevoked)) throw error;
      revoked = error;
    }
  }
}

/**
 * A busy code host says nothing about the change. Ask again every minute, as long as a step would wait for it.
 */
async function patiently<T>(run: ItemRun, call: () => Promise<T>) {
  for (const until = now() + CI_WAIT.maxMs; ; ) {
    const asked = await run.during(orFailure(call()));
    if ("answer" in asked || asked.failure !== HOST_UNREADABLE || now() >= until) return asked;
    await run.waitUntil(() => false, CI_WAIT.pollMs);
    await run.running();
  }
}

async function assessGate(
  run: ItemRun,
  scope: Scope,
  operationKey: Id,
  previousApprovalId: Id | undefined,
): Promise<GateVerdict | typeof HOST_UNREADABLE | null> {
  const assessed = await patiently(run, () =>
    run.call.assessGate({
      gateKind: "ship",
      scope,
      operationKey,
      ...(previousApprovalId === undefined ? {} : { previousApprovalId }),
    }),
  );
  if ("answer" in assessed) return assessed.answer;
  return assessed.failure === HOST_UNREADABLE ? HOST_UNREADABLE : null;
}

interface Authority {
  readonly operationId: Id;
  readonly approvalId: Id;
  digestOf(stepId: Id): `sha256:${string}` | undefined;
}

/**
 * Dispatches the steps in order. Before any was sent the answer can be `not_started`, when the approval went away, or
 * `base_moved`. An exit when it stopped.
 */
async function dispatchAll(
  run: ItemRun,
  def: ValidWorkType,
  scope: StageScope,
  { proposal, mergeStepId }: PassPlan,
  authority: Authority,
): Promise<"complete" | "joined" | "not_started" | "base_moved" | GateExit> {
  const { state } = run;
  const { operationId, approvalId } = authority;
  // A new send clears pushProved. Keep what was known before this operation for the merge decision.
  const earlierPush = state.pushTried;
  const earlierProved = state.pushProved;
  const { operationKey } = proposal;
  const planned = planOperation(effectIntent(proposal), null);
  if (!planned.ok) return leave(run, "operation_stopped", escalated(`ship_plan_${planned.error.problem}`, approvalId));
  let plan: OperationPlan = planned.value;
  state.operation = plan;
  /** Applies one event and gives the time of the next probe, if the machine asks for one. */
  const apply = (stepId: Id, event: StepEvent): Instant | null => {
    const applied = applyStepEvent(plan, stepId, event);
    if (!applied.ok) throw ApplicationFailure.nonRetryable(`${event.type} was refused`, "invalid_transition");
    plan = applied.value.plan;
    state.operation = plan;
    const probe = applied.value.effects.find((effect) => effect.type === "schedule_probe");
    return probe?.at ?? null;
  };
  /** The approval no longer covers the next step. With nothing sent the owner can simply be asked again. */
  const lost = (): "not_started" | GateExit => {
    if (plan.tag === "planned") return "not_started";
    // The approved change no longer fits its target: only new work and a new approval may be merged.
    return state.approval?.voidCause === "target_changed"
      ? leave(run, "target_moved", {
          result: "finding",
          findingId: approvalId,
          kind: "local_fix",
          reason: "head_moved",
        })
      : leave(run, "approval_lost", escalated("approval_lost_midway", approvalId));
  };

  // What the last answer waited for. The broker names it unless a check simply still runs.
  let awaited: Id | undefined;
  let queued = false;
  // Until when the step may wait. It also holds when a call turns out never to have happened.
  let deadline: { readonly stepId: Id; readonly at: Instant } | undefined;
  // The attempt that is held for its approval, and how often it was. It is asked about again under the same ID.
  let held: { readonly attemptId: Id; readonly times: number } | undefined;
  for (let next = nextStep(plan); next !== "done"; next = nextStep(plan)) {
    if (next === "blocked") return leave(run, "operation_stopped", escalated(`operation_${plan.tag}`, approvalId));
    const stepId = next.stepKey;
    const until = deadline?.stepId === stepId ? deadline.at : undefined;
    const settleQueue = queued && until !== undefined && patched("settle-expired-merge-queue");
    // A pause holds the next send back. An expired queue still needs to be settled.
    await run.waitUntil(
      () => state.item.tag === "running" || state.approval?.state !== "approved",
      settleQueue ? Math.max(0, until - now()) : undefined,
    );
    const digest = authority.digestOf(stepId);
    const step = proposal.steps.find((step) => step.stepId === stepId);
    const targetRef = step?.targetRef;
    if (digest === undefined || targetRef === undefined) return lost();
    const dispatch = (dispatchAttemptId: Id) =>
      run.call.dispatchStep({
        operationId,
        operationKey,
        stepId,
        scope,
        dispatchAttemptId,
        approval: { approvalId, stepScopeDigest: digest },
      });
    if (state.approval?.state !== "approved") {
      // The broker denies this one and takes the change out. A paused item doesn't end, so no sweep would do it.
      if (queued) await orNull(dispatch(uuid4()));
      return lost();
    }
    if (until !== undefined && now() >= until) {
      if (settleQueue) {
        const proof = await run.finish(orNull(run.call.settleRound({ operationId, stepId, scope })));
        if (proof && "variant" in proof && proof.variant === "present_matching" && proof.targetRef === targetRef) {
          apply(stepId, { type: "queued_merge_verified" });
          move(run, "all_steps_verified");
          return "complete";
        }
        if (proof && "code" in proof && proof.code === "shipment_refused")
          return leave(run, "wait_exhausted", escalated(IN_MERGE_QUEUE, approvalId));
        // Keep the stored deadline so round recovery can retry settlement.
        move(run, "wait_exhausted");
        return escalated("merge_queue_unconfirmed", approvalId);
      }
      return leave(run, "wait_exhausted", escalated(awaited ? reported(awaited) : "ci_wait_exhausted", approvalId));
    }
    // A merge can enter the queue before it answers. Store its deadline before allowing the send.
    const timedMerge = stepId === mergeStepId && patched("persist-merge-deadline-before-dispatch");
    const dispatchUntil = until ?? (timedMerge ? ((now() + CI_WAIT.maxMs) as Instant) : undefined);
    if (dispatchUntil !== undefined) await run.waitsForCi(dispatchUntil);
    // Not `during`: a cancel must not leave between the dispatch and what is known of it.
    const dispatchAttemptId = held?.attemptId ?? uuid4();
    const dispatched = await orFailure(dispatch(dispatchAttemptId));
    const answer = "answer" in dispatched ? dispatched.answer : null;
    // A broker refusal or wait before the first push sent nothing. Remember every possible send before probing.
    if (
      step?.destination.effectClass === "git_push" &&
      answer?.receiptState !== "denied" &&
      answer?.receiptState !== "proposed"
    )
      Object.assign(state, { pushTried: true, pushProved: false });
    if (answer?.operationId !== operationId || answer.stepId !== stepId) {
      // Whether it was sent is not known, and the broker only probes what it knows to be sent.
      for (const event of unanswered(now())) apply(stepId, event);
      const failure = "failure" in dispatched ? dispatched.failure : "unanswered";
      if (timedMerge) {
        move(run, "operation_stopped");
        return escalated(`dispatch_${failure}`, approvalId);
      }
      return leave(run, "operation_stopped", escalated(`dispatch_${failure}`, approvalId));
    }
    const receipt = answer.receiptState;
    if (receipt === "proposed") {
      // Nothing was sent: CI has not finished, or the host could not be read. The step is asked for again.
      apply(stepId, { type: "final_check_reassessment_required" });
      move(run, "ci_pending");
      if (answer.recoveryRef === APPROVAL_HELD) {
        // No time ends this one: the change is good, and what holds it can be undone. The wait for CI begins again after it.
        deadline = undefined;
        await run.waitsForCi(null);
        held = { attemptId: dispatchAttemptId, times: (held?.times ?? 0) + 1 };
        const { pauses } = run;
        const wait = held.times <= HELD_POLLS ? HELD_POLL_MS : HELD_LATER_MS;
        await run.waitUntil(() => state.approval?.state !== "approved" || run.pauses !== pauses, wait);
        move(run, "wait_ended");
        continue;
      }
      held = undefined;
      awaited = answer.recoveryRef;
      queued ||= awaited === IN_MERGE_QUEUE;
      const at = dispatchUntil ?? ((now() + CI_WAIT.maxMs) as Instant);
      deadline = { stepId, at };
      await run.waitsForCi(at);
      const wait = Math.min(CI_WAIT.pollMs, at - now());
      await run.waitUntil(() => state.approval?.state !== "approved", wait);
      move(run, "wait_ended");
      continue;
    }
    if (receipt === "denied" && answer.recoveryRef === APPROVAL_WITHDRAWN) {
      // The broker saw it first, so storage has it. Its cause decides whether it counts as a void.
      await recordedNo(run, scope);
      return lost();
    }
    if (receipt === "denied" && answer.recoveryRef === BASE_MOVED) {
      if (
        stepId === mergeStepId &&
        step?.destination.effectClass === "merge" &&
        // A merge alone that was never sent leaves nothing to close. Its join goes on top of the published commit.
        plan.steps.length > 1 &&
        state.pushTried &&
        (!earlierPush || earlierProved) &&
        plan.steps.every((s) => s.stepKey === stepId || s.receipt.tag === "verified")
      )
        return join(run, scope, baseMoved(approvalId, true), { operationId, approvalId });
      // A push that was tried can still land, also after a probe proved it absent, and a join would then go over it.
      return plan.tag === "planned" ? "base_moved" : leave(run, "target_moved", baseMoved(approvalId, earlierPush));
    }
    if (receipt === "denied" && answer.recoveryRef?.startsWith("operation_refused:")) {
      if (stepId === mergeStepId) move(run, "merge_denied");
      apply(stepId, { type: "final_check_denied" });
      return leave(
        run,
        stepId === mergeStepId ? "denial_stands" : "operation_stopped",
        escalated(reported(answer.recoveryRef), approvalId),
      );
    }
    if (stepId === mergeStepId && receipt === "denied") {
      move(run, "merge_denied");
      const failed = answer.recoveryRef;
      if (failed !== undefined && isCiFailure(failed)) {
        apply(stepId, { type: "final_check_condition_unmet" });
        return failedCheck(run, def, scope, authority, dispatchAttemptId, failed, held !== undefined);
      }
      if (failed === ACCESS_WITHDRAWN || failed === POLICY_CHANGED || failed === "ci_dispatch_exhausted") {
        apply(stepId, { type: "final_check_denied" });
        return leave(run, "denial_stands", escalated(failed, approvalId));
      }
      // The gate may know more exactly what changed since the approval.
      const assessed = await assessGate(run, scope, operationKey, approvalId);
      const verdict = assessed === HOST_UNREADABLE ? null : assessed;
      const reason = verdict?.variant === "failed" ? verdict.reasonCode : null;
      apply(stepId, { type: "final_check_denied" });
      if (verdict !== null && reason === "head_moved") {
        const decision = gateDecision(verdict, proposal);
        if (decision.next === "leave") return leave(run, "target_moved", decision.exit);
      }
      // A check that failed since the refusal says nothing about why it was refused.
      const unexplained =
        verdict !== null && (reason === null || reason === "inputs_unbound" || reason === "ci_failed");
      const why = assessed === HOST_UNREADABLE ? "host_unreadable" : (reason ?? "gate_not_assessed");
      const known = failed === APPROVAL_OUTDATED && (verdict === null || unexplained) ? APPROVAL_OUTDATED : undefined;
      return leave(run, "denial_stands", escalated(known ?? (unexplained ? "merge_refused" : why), approvalId));
    }
    const events = dispatchEvents(receipt, now());
    if (events.length === 0)
      return leave(run, "operation_stopped", escalated(`dispatch_answer_${receipt}`, approvalId));
    for (const event of events) apply(stepId, event);
    awaited = undefined;
    if (!timedMerge || receipt !== "uncertain") await run.waitsForCi(null);
    await prove(run, scope, operationId, { stepId, targetRef }, () => plan, apply);
    if (timedMerge && receipt === "uncertain") {
      const tag = plan.steps.find((step) => step.stepKey === stepId)?.receipt.tag;
      if (tag === "verified") await run.waitsForCi(null);
      if (tag === "proposed" && dispatchUntil !== undefined) deadline = { stepId, at: dispatchUntil };
      if (nextStep(plan) === "blocked") {
        move(run, "operation_stopped");
        return escalated(`operation_${plan.tag}`, approvalId);
      }
    }
  }
  move(run, mergeStepId ? "all_steps_verified" : "published");
  return "complete";
}

/** Only a recorded finding can send the change back. */
async function failedCheck(
  run: ItemRun,
  def: ValidWorkType,
  scope: StageScope,
  { operationId, approvalId }: Authority,
  dispatchAttemptId: Id,
  failed: Id,
  afterHold: boolean,
): Promise<GateExit> {
  const stop = (reason: EndReason) =>
    leave(run, "ci_failed", {
      result: "finding",
      findingId: approvalId,
      kind: "ship_condition_unmet",
      reason,
    });
  const { state } = run;
  const back = route({
    def: run.correctionRoutes(def),
    stageId: state.nextStageId,
    outcome: "sent_back",
    counters: state.edgeCounters,
    extensions: [],
  });
  if (!back.ok || back.value.decision !== "take") return stop(reported(failed));
  if (back.value.chosenBy === "on_cap") return stop("ci_returns_exhausted");
  if (back.value.edge.to.variant !== "stage") return stop(reported(failed));

  await run.running();
  // Storage takes a finding back only during a CI wait. A first-poll denial has none, and a hold cleared it.
  if (afterHold || (state.ciWaitUntil === null && firstPollCiWaitEnabled()))
    await run.waitsForCi((now() + CI_WAIT.maxMs) as Instant);
  if (state.ciWaitUntil !== null && now() >= state.ciWaitUntil) return stop("ci_wait_exhausted");
  const request = { ...stageRequest(run, scope), operationId, approvalId, dispatchAttemptId };
  const answer = await run.outlast(orNull(run.call.returnCi(request)));
  if (!answer) return leave(run, "denial_stands", escalated("ci_return_unconfirmed", approvalId));
  if (answer.variant === "exhausted") return stop("ci_returns_exhausted");
  if (answer.variant === "ineligible") return stop(answer.reason);
  state.pushTried = true;
  // Also after a retry of a push that was proved absent: each push names the commit it expects on the branch, and the host
  // compares it in the same step, so a late first attempt is refused once the retry has landed, unless somebody
  // sets the branch back.
  state.pushProved = true;
  return leave(run, "sent_back", { result: "finding", findingId: answer.ref, kind: "sent_back" });
}

/**
 * Probes a dispatched step until it is verified, proved never to have happened, or only the owner can say. After such
 * a proof the step is dispatched like the first time. Only an answer about it counts. A cancel
 * does not leave: what was sent has to be known before the item closes.
 */
async function prove(
  run: ItemRun,
  scope: Scope,
  operationId: Id,
  { stepId, targetRef }: Pick<EffectProposal["steps"][number], "stepId" | "targetRef">,
  plan: () => OperationPlan,
  apply: (stepId: Id, event: StepEvent) => Instant | null,
): Promise<void> {
  for (;;) {
    const receipt = plan().steps.find((step) => step.stepKey === stepId)?.receipt;
    if (receipt?.tag !== "observed" && receipt?.tag !== "reconciling") return;
    const probed = await run.finish(orNull(run.call.probeStep({ operationId, stepId, scope, from: receipt.tag })));
    const at = now();
    // The broker alone judges an absence: it knows the connector's settle time and when the call was allowed to leave.
    const ours = probed !== null && (!("targetRef" in probed) || probed.targetRef === targetRef);
    let outcome = judgedProbe(ours ? probed : { code: "no_probe_of_this_target", retryable: true });
    if (
      receipt.tag === "reconciling" &&
      probed !== null &&
      "evidenceRef" in probed &&
      outcome === "probe_present_matching"
    ) {
      const settle: StepReconciliation = {
        variant: "probe",
        operationId,
        stepId,
        scope,
        probeEvidenceRef: probed.evidenceRef,
        reconcileAttempt: receipt.missedProbes + 1,
      };
      const settled = await run.finish(orNull(run.call.reconcileStep(settle)));
      const proven =
        settled?.receiptState === "verified" && settled.operationId === operationId && settled.stepId === stepId;
      if (!proven) outcome = "probe_absent_nonauth_or_unavailable";
    }
    const event: StepEvent =
      outcome === "probe_absent_authoritative" || outcome === "probe_absent_nonauth_or_unavailable"
        ? { type: outcome, at }
        : { type: outcome };
    const probeAt = apply(stepId, event);
    if (probeAt !== null) await run.settle(() => false, probeAt - now());
  }
}
