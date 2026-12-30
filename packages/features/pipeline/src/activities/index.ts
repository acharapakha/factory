import { createHash } from "node:crypto";
import {
  type ActorRef,
  type Causation,
  type Digest,
  type ItemId,
  implementActivity,
  type Labels,
  type RoundState,
  registerActivities,
  type StageAssessment,
  type StageRequest,
  type TransitionRecordRequest,
  type WorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import { digestBytes, readStageResult } from "@acharapakha/factory-contracts/digest";
import { isBigChange, isPlanTitle, kindOfWork } from "@acharapakha/factory-domain/work";
import {
  endDeliveryWait,
  type ProjectContext,
  type Reads,
  readPlanAnswer,
  readReceipt,
  readTogether,
  recordItemTransition,
  recordReproduction,
  StorageError,
  startDeliveryWait,
  takeStageTurn,
} from "@acharapakha/factory-platform-db";
import { ApplicationFailure } from "@temporalio/activity";
import { assessChangeCheck, failedChangeCheck, keptStageRun, stageChange } from "./change.ts";
import { advanceDelegation } from "./delegation.ts";

export { changeSize } from "@acharapakha/factory-domain/work";
export { readHelperResult } from "./delegation.ts";
export { readInterruption } from "./interruption.ts";
export { workflowTiming } from "./timing.ts";
export { assessChangeCheck, failedChangeCheck, isBigChange, keptStageRun, stageChange };

export interface PipelineOptions {
  /** The one project this worker serves. */
  readonly context: ProjectContext;
  /** The identity this worker writes under. */
  readonly producer: ActorRef;
  readonly servingBuild: string;
  /**
   * Closes any approvals left open at the end of the item or before waiting for or entering another round.
   */
  readonly closeApprovals: (itemId: ItemId) => Promise<void>;
  /** Whether this revision is stored as accepted for the traversal. Without it no shipped stage passes. */
  readonly isAccepted?: (request: StageRequest & { readonly acceptedRevisionRef: string }) => Promise<boolean>;
  readonly lastChange?: (
    itemId: ItemId,
    read: Reads,
  ) => Promise<Pick<RoundState, "headRevision" | "finishedRevision"> | undefined>;
  readonly refresh?: () => Promise<{ repository: string; baseRevision: string } | undefined>;
  readonly hostId?: string;
  readonly readResult?: (digest: Digest) => Promise<Uint8Array | undefined>;
  readonly planPublication?: (
    itemId: ItemId,
    reportDigest: Digest,
  ) => Promise<
    | "ready"
    | "pending"
    | "plan_ticket_list_invalid"
    | "plan_publication_disabled"
    | "plan_ticket_not_in_team"
    | "plan_tickets_quarantined"
    | "plan_publication_refused"
  >;
  readonly joinLabels?: (left: Labels, right: Labels) => Labels;
  readonly workTypes?: readonly WorkTypePackEntry[];
  /** Whether the writers of this project may ask for helpers. */
  readonly helpers?: boolean;
  /** Whether the agents of this stage change the repository. Those of a review don't. Default: they do. */
  readonly writes?: (workType: string | null | undefined, stageId: string, entry?: WorkTypePackEntry) => boolean;
}

/** The stage's agents ended without a stored change to go on with. */
export const NO_CHANGE_SUMMARY = "no_change_summary";

const clear: Labels = { untrusted: false, sensitive: false, uSources: [], sSources: [] };

function fail(code: "invalid_request" | "stale_revision", message: string): never {
  throw ApplicationFailure.nonRetryable(message, code);
}

/** What storage refuses for good fails for good. Anything else, such as a database outage, can be tried again. */
async function settle<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (error) {
    if (error instanceof StorageError && error.final) throw ApplicationFailure.nonRetryable(error.message, error.code);
    throw error;
  }
}

/** Nothing new may be sent for the item from here on. */
const OVER: readonly TransitionRecordRequest["toState"][] = ["stopping", "delivered", "failed", "closed", "cancelled"];

export function pipelineActivities({
  context,
  producer,
  servingBuild,
  closeApprovals,
  lastChange,
  refresh,
  isAccepted,
  hostId,
  readResult,
  planPublication,
  workTypes,
  helpers,
  joinLabels,
  writes = () => true,
}: PipelineOptions) {
  /** The command whose delivery key the workflow was given. Its receipt is stored before it is delivered. */
  async function commandCause(commandKey: string): Promise<Causation> {
    const receipt = await readReceipt(context, { commandKey });
    if (!receipt) return fail("invalid_request", "the command behind the transition is not stored");
    const { commandId, causation } = receipt;
    return { variant: "command", commandId, correlationId: causation.correlationId };
  }

  async function denied(read: Reads, itemId: ItemId) {
    if ((await read.direction(itemId))?.choice === "decline") return true;
    const id = await read.latestApprovalId(itemId);
    return (
      !!id &&
      (await read.approval(id))?.state.tag === "denied" &&
      !(await read.sentBack(itemId)).some((entry) => entry.approvalId === id)
    );
  }

  function readRound(itemId: ItemId): Promise<RoundState> {
    return readTogether(context, async (read) => {
      const item = await read.item(itemId);
      const traversalId = item?.route.at(-1)?.traversalId;
      const delivery = traversalId ? await read.roundShipment(itemId, traversalId) : null;
      const position = {
        status: item?.status ?? "received",
        revision: item?.revision ?? 0,
        denied: await denied(read, itemId),
        implemented: item?.route.some(({ stageId }) => stageId === "implement") ?? false,
      } satisfies RoundState;
      if (delivery?.merged) {
        const { operationId, operationKey, approvalId, traversalId, stepId } = delivery;
        return {
          ...position,
          mergedOperationId: operationId,
          ...(approvalId && {
            mergedAcceptance: {
              scope: { projectId: context.projectId, itemId, traversalId },
              operationKey,
              approvalId,
              mergeStepId: stepId,
            },
          }),
        };
      }
      const round = { ...position, ...(await lastChange?.(itemId, read)) };
      if (!delivery) {
        if (item?.workType === "research" && item.route.at(-1)?.stageId === "review") {
          const intake = await read.intake(itemId);
          const stored = isPlanTitle(intake?.ticket.title) ? await read.researchReport(itemId) : null;
          const bytes = stored?.resultDigest && (await readResult?.(stored.resultDigest));
          const report = bytes && stored?.resultDigest && readStageResult(bytes, stored.resultDigest);
          // A report is resealed on every pass. Only changes to the findings count as progress.
          if (report && report.kind === "report")
            return { ...round, finishedRevision: digestBytes(Buffer.from(report.body.findings)) };
        }
        return round;
      }
      const { operationId, traversalId: oldTraversal, stepId, operationKey } = delivery;
      if (delivery.published) return { ...round, completedPublication: { traversalId: oldTraversal, operationKey } };
      const approvalId = delivery.dispatchable && traversalId === oldTraversal && delivery.approvalId;
      const approval = approvalId ? (await read.approval(approvalId))?.state : undefined;
      const step = approval?.scope.steps.find((step) => step.operationKey === operationKey && step.stepId === stepId);
      const publication = approvalId &&
        step && { operationKey, approval: { approvalId, stepScopeDigest: step.stepScopeDigest } };
      return {
        ...round,
        shipment: { operationId, traversalId: oldTraversal, stepId, ...(publication && { publication }) },
      };
    });
  }

  async function restart(itemId: ItemId, traversalId: string, reason: string) {
    const saved = await readTogether(context, async (read) => {
      const item = await read.item(itemId);
      return item?.route.find((step) => step.traversalId === traversalId)?.round;
    });
    if (saved) return saved;
    const intake = await readTogether(context, (read) => read.intake(itemId));
    if (!intake?.repository) return undefined;
    if (!refresh) return fail("invalid_request", "Missing repository binding");
    const refreshed = await refresh().catch(() => undefined);
    if (!refreshed) return fail("stale_revision", "Cannot refresh the target branch");
    const { repository, baseRevision } = refreshed;
    if (repository !== intake.repository) return fail("invalid_request", "Repository changed during work");
    await closeApprovals(itemId);
    const { headRevision, denied } = await readRound(itemId);
    if (denied) return fail("stale_revision", "The owner declined the work");
    return { traversalId, reason, baseRevision, ...(headRevision && { headRevision }) };
  }

  async function record(request: TransitionRecordRequest) {
    const { workflowId, effectSeq, itemId, commandKey } = request;
    // Without it a late record could undo a newer one.
    if (request.expectedRevision === undefined) return fail("invalid_request", "the transition names no revision");
    const eventId = `transition-${createHash("sha256")
      .update(JSON.stringify([context.projectId, workflowId, effectSeq]))
      .digest("hex")}`;
    const causation = commandKey === undefined ? request.causation : await commandCause(commandKey);
    if (!causation) return fail("invalid_request", "the transition names no cause");
    // Keep the queue decision out of the stored route.
    const entry = request.enteredStage;
    if (
      causation.variant === "request" &&
      (request.toState === "stopping" || request.toState === "cancelled") &&
      (causation.requestId !== itemId || !(await readTogether(context, (read) => denied(read, itemId))))
    )
      return fail("invalid_request", "No stored refusal for this item");
    if (request.toState === "delivered" && !request.stageEvidence) {
      if (causation.variant !== "operation") return fail("invalid_request", "Missing merge proof");
      const merged = await readTogether(context, async (read) => {
        const effect = await read.effect(causation.operationId);
        return (
          effect?.state === "complete" &&
          effect.proposal.effectClass === "merge" &&
          effect.proposal.scope.itemId === itemId &&
          effect.proposal.scope.traversalId === (await read.item(itemId))?.route.at(-1)?.traversalId
        );
      });
      if (!merged) return fail("invalid_request", "Missing completed merge");
    }
    const round = entry && request.reasonRef && (await restart(itemId, entry.traversalId, request.reasonRef));
    const receipt = await recordItemTransition(
      context,
      request,
      entry?.turnKind === undefined
        ? {}
        : {
            ...(round && { round }),
            turnKind: entry.turnKind,
            enter: { stageId: entry.stageId, traversalId: entry.traversalId },
          },
      {
        eventId,
        contexts: [{ kind: "item", id: itemId }],
        labels: clear,
        provenance: {
          provenanceId: eventId,
          sourceKind: "factory_control",
          producer,
          parentRefs: [],
          observedAt: new Date().toISOString(),
          labels: clear,
        },
        servingBuild,
        causation,
      },
    );
    // Not in one transaction: a failure here fails the activity, and its repeat finds the stored transition.
    if (request.roundRetry || OVER.includes(request.toState)) await closeApprovals(itemId);
    return receipt;
  }

  async function judge(request: StageRequest): Promise<StageAssessment> {
    const { projectId, itemId, traversalId, stageId, requestId, acceptedRevisionRef, planCheck } = request;
    const { work, change, red, kept, type } = await readTogether(context, async (read) => {
      const work = await read.work(itemId);
      if (work?.traversal?.traversalId !== traversalId || work.traversal.stageId !== stageId)
        return fail("stale_revision", "the item is not in this traversal");
      const { entry: type } = await read.itemWorkType(itemId, work.item?.workType, workTypes);
      const kind = type && kindOfWork(type);
      const second = kind?.ok && kind.value.variant === "change" ? kind.value.secondWriter : undefined;
      const change =
        stageId === "implement" && acceptedRevisionRef === undefined
          ? await stageChange(read, itemId, traversalId, work.runs, type)
          : undefined;
      const kept =
        second && stageId === second && acceptedRevisionRef === undefined
          ? await keptStageRun(read, itemId, traversalId, work.runs)
          : undefined;
      const candidates = kept
        ? [{ phase: "completed", headRevision: kept.start.headRevision }]
        : change
          ? [change.run]
          : [...new Map(work.runs.map((run) => [run.assignmentId, run])).values()];
      const red = kept?.failed
        ? ({ variant: "finding", findingId: requestId, kind: "local_fix", reasonRef: "change_checks_failed" } as const)
        : acceptedRevisionRef === undefined &&
            writes(work.item?.workType, stageId, type) &&
            !(second && stageId === "implement")
          ? await assessChangeCheck(read, itemId, requestId, candidates)
          : undefined;
      return { work, change, red, kept, type };
    });
    const evidence = {
      projectId,
      itemId,
      traversalId,
      stageId,
      assessmentRef: `assessment-${requestId}`,
      outputs: [],
      checkpoints: [],
    };
    const reject = (reasonRef: string): StageAssessment => ({
      variant: "finding",
      kind: "rejected",
      findingId: requestId,
      reasonRef,
    });
    if (change === null) return reject(NO_CHANGE_SUMMARY);
    if (work.item?.workType === "bug") {
      const { repository, baseRevision } = work.intake ?? {};
      if (!baseRevision || !repository || acceptedRevisionRef) return reject("invalid_bug_result");
      if (stageId === "implement") {
        const last = work.runs.at(-1);
        return reject(
          last?.phase === "completed" && last.headRevision ? "bug_shipping_unavailable" : NO_CHANGE_SUMMARY,
        );
      }
      const { stored, previous, saved } = await readTogether(context, async (read) => ({
        stored: await read.stageResult(itemId),
        previous: stageId === "reproduce" && (await read.bugInput(itemId, "reproduce")),
        saved: await read.untrustedReproduction(itemId, traversalId),
      }));
      if (stored?.traversalId !== traversalId) return reject("invalid_bug_result");
      const { artifactId, runId, resultDigest } = stored;
      const bytes = await readResult?.(resultDigest);
      const result = bytes && readStageResult(bytes, resultDigest);
      if (
        !result ||
        result.runId !== runId ||
        result.itemId !== itemId ||
        result.traversalId !== traversalId ||
        result.projectId !== projectId ||
        result.sourceRevision !== baseRevision
      )
        return reject("invalid_bug_result");
      if (stageId === "triage" && result.kind === "triage") {
        if (result.body.verdict !== "bug") return reject(`triage_${result.body.verdict}`);
      } else if (stageId === "reproduce" && result.kind === "test" && previous && hostId) {
        const answer = saved ?? request.untrustedReproduction;
        if (!answer)
          return {
            variant: "pending",
            evidenceRef: artifactId,
            reproduction: { projectId, itemId, traversalId, resultDigest, hostId, repository },
          };
        const { outcome } = answer;
        if (
          answer.resultDigest !== resultDigest ||
          (outcome.variant === "red" &&
            (outcome.baseRevision !== baseRevision ||
              outcome.path !== result.body.path ||
              outcome.testDigest !== digestBytes(Buffer.from(result.body.source))))
        )
          return reject("invalid_bug_result");
        const kept = saved ?? (await recordReproduction(context, itemId, traversalId, answer));
        if (kept.outcome.variant !== "red" || kept.resultDigest !== resultDigest) return reject("reproduction_refused");
      } else return reject("invalid_bug_result");
      return {
        variant: "passed",
        evidence: { ...evidence, outputs: [{ outputId: result.kind, outputRef: artifactId }] },
      };
    }
    if (work.item?.workType === "research") {
      const first = stageId === "brief";
      const plan = isPlanTitle(work.intake?.ticket.title);
      const { stored, direction, chosen } = await readTogether(context, async (read) => ({
        stored: await read.researchBrief(itemId),
        direction: await read.direction(itemId),
        chosen: first ? null : await read.chosenBrief(itemId),
      }));
      const readVerified = async (ref: typeof stored) => {
        if (!ref) return undefined;
        const bytes = await readResult?.(ref.resultDigest);
        const result = bytes && readStageResult(bytes, ref.resultDigest);
        return result &&
          result.itemId === itemId &&
          result.projectId === projectId &&
          result.runId === ref.runId &&
          result.traversalId === ref.traversalId &&
          result.sourceRevision === work.intake?.baseRevision
          ? result
          : undefined;
      };
      const outputId = first ? "brief" : "report";
      const producer =
        stageId === "review" && work.item.route.at(-2)?.stageId === "investigate"
          ? work.item.route.at(-2)?.traversalId
          : traversalId;
      if (
        acceptedRevisionRef ||
        (!first && stageId !== "investigate" && stageId !== "review") ||
        !stored ||
        stored.traversalId !== producer
      )
        return reject(first ? "invalid_brief" : "invalid_report");
      if (first && direction) {
        if (direction.traversalId !== traversalId) return reject("invalid_brief");
        // A replacement run keeps the traversal, but the owner's direction belongs to the revoked run.
        if (direction.resultDigest !== stored.resultDigest) return reject("runtime_revoked");
        if (direction.choice === "decline") return reject("direction_declined");
      }
      const current = await readVerified(stored);
      const validCurrent = first
        ? current?.kind === "brief" || (plan && !direction && current?.kind === "direction")
        : current?.kind === "report";
      if (!current || !validCurrent) return reject(first ? "invalid_brief" : "invalid_report");
      if (first && current.kind === "brief" && !direction)
        return { variant: "pending", evidenceRef: stored.artifactId };
      if (!first) {
        const prior = await readVerified(chosen);
        const validPrior = chosen?.choice
          ? prior?.kind === "brief" && Boolean(prior.body.directions[Number(chosen.choice) - 1])
          : plan && prior?.kind === "direction";
        if (!validPrior) return reject("invalid_brief");
      }
      let planApproved: true | undefined;
      if (plan && planCheck) {
        if (stageId !== "review" || current.kind !== "report") return reject("plan_reviewer_missing");
        if (stored.labels.sensitive) return reject("report_withheld");
        if (planCheck === "review") {
          const review = await readTogether(context, (read) =>
            readPlanAnswer(read, itemId, traversalId, stored, current.sourceRevision),
          );
          if (!review) return reject("plan_review_unavailable");
          if (review.answer.answer === "ask_owner")
            return { variant: "finding", kind: "local_fix", findingId: requestId, reasonRef: "plan_review_objected" };
          planApproved = true;
        } else {
          const outputs = await readTogether(context, (read) => read.stageOutputs(itemId));
          if (
            !outputs.some(
              (o) => o.traversalId === traversalId && o.outputId === "report" && o.outputRef === stored.artifactId,
            )
          )
            return reject("plan_review_unavailable");
          const publication = await planPublication?.(itemId, stored.resultDigest);
          if (publication === "pending") return { variant: "pending", evidenceRef: stored.artifactId };
          if (publication === "plan_ticket_list_invalid")
            return { variant: "finding", kind: "local_fix", findingId: requestId, reasonRef: publication };
          if (publication !== "ready") return reject(publication ?? "plan_publication_disabled");
        }
      }
      return {
        variant: "passed",
        ...(planApproved && { planApproved }),
        evidence: {
          ...evidence,
          outputs: [{ outputId, outputRef: stored.artifactId }],
          checkpoints: first && direction ? [{ checkpointId: "direction", evidenceRef: direction.commandKey }] : [],
        },
      };
    }
    if (acceptedRevisionRef !== undefined)
      // Something may have been merged. Only a person can say what follows when its acceptance is missing.
      return (await isAccepted?.({ ...request, acceptedRevisionRef }))
        ? { variant: "passed", evidence: { ...evidence, acceptedRevisionRef } }
        : { variant: "escalated", findingId: requestId };
    if (red) return red;
    if (change || kept) return { variant: "passed", evidence };
    // Only the run that began last counts: what an earlier one stored is not the result the workflow accepted.
    const last = [...new Map(work.runs.map((run) => [run.assignmentId, run])).values()];
    const changes = writes(work.item?.workType, stageId, type);
    return last.length > 0 && last.every((run) => run.phase === "completed" && (!changes || run.headRevision !== null))
      ? { variant: "passed", evidence }
      : { variant: "finding", findingId: requestId, kind: "local_fix", reasonRef: NO_CHANGE_SUMMARY };
  }

  const own = ({ projectId }: { readonly projectId: string }) => {
    if (projectId !== context.projectId) fail("invalid_request", "the item belongs to another project");
  };
  return registerActivities([
    implementActivity("pipeline.readRound.v1", (request) => {
      own(request);
      if (!request.itemId) return fail("invalid_request", "Missing item");
      return settle(readRound(request.itemId));
    }),
    implementActivity("pipeline.recordTransition.v1", (request) => {
      own(request);
      return settle(record(request));
    }),
    implementActivity("pipeline.takeTurn.v1", (request) => {
      own(request);
      return settle(takeStageTurn(context, request));
    }),
    implementActivity("pipeline.startWait.v1", (request) => {
      own(request);
      return settle(startDeliveryWait(context, request));
    }),
    implementActivity("pipeline.endWait.v1", async (request) => {
      own(request);
      return { status: await settle(endDeliveryWait(context, request)) };
    }),
    implementActivity("pipeline.advanceDelegation.v1", (request) => {
      own(request);
      if (!joinLabels || !workTypes) return fail("invalid_request", "Missing delegation bindings");
      return settle(advanceDelegation(context, workTypes, joinLabels, request, helpers));
    }),
    implementActivity("pipeline.assessStage.v1", (request) => {
      own(request);
      return settle(judge(request));
    }),
  ]);
}
