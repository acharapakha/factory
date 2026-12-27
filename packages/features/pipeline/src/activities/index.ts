import { createHash } from "node:crypto";
import {
  type ActorRef,
  type Causation,
  type Digest,
  type ItemId,
  implementActivity,
  type Labels,
  registerActivities,
  type StageAssessment,
  type StageRequest,
  type TransitionRecordRequest,
} from "@acharapakha/factory-contracts";
import { readResearchResult } from "@acharapakha/factory-contracts/digest";
import {
  type ProjectContext,
  readReceipt,
  readTogether,
  readWork,
  recordItemTransition,
  StorageError,
} from "@acharapakha/factory-platform-db";
import { ApplicationFailure } from "@temporalio/activity";

export { readInterruption } from "./interruption.ts";

export interface PipelineOptions {
  /** The one project this worker serves. */
  readonly context: ProjectContext;
  /** The identity this worker writes under. */
  readonly producer: ActorRef;
  readonly servingBuild: string;
  /**
   * Closes the approvals an item left open when it was cancelled or ended. It runs after that is stored, and again when
   * that is repeated.
   */
  readonly closeApprovals: (itemId: ItemId) => Promise<void>;
  /** Whether this revision is stored as accepted for the traversal. Without it no shipped stage passes. */
  readonly isAccepted?: (request: StageRequest & { readonly acceptedRevisionRef: string }) => Promise<boolean>;
  readonly readResult?: (digest: Digest) => Promise<Uint8Array | undefined>;
  /** Whether the agents of this stage change the repository. Those of a review don't. Default: they do. */
  readonly writes?: (workType: string | null | undefined, stageId: string) => boolean;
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
  isAccepted,
  readResult,
  writes = () => true,
}: PipelineOptions) {
  /** The command whose delivery key the workflow was given. Its receipt is stored before it is delivered. */
  async function commandCause(commandKey: string): Promise<Causation> {
    const receipt = await readReceipt(context, { commandKey });
    if (!receipt) return fail("invalid_request", "the command behind the transition is not stored");
    const { commandId, causation } = receipt;
    return { variant: "command", commandId, correlationId: causation.correlationId };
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
    const receipt = await recordItemTransition(
      context,
      request,
      {},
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
    if (OVER.includes(request.toState)) await closeApprovals(itemId);
    return receipt;
  }

  async function judge(request: StageRequest): Promise<StageAssessment> {
    const { projectId, itemId, traversalId, stageId, requestId, acceptedRevisionRef } = request;
    const work = await readWork(context, itemId);
    if (work?.traversal?.traversalId !== traversalId || work.traversal.stageId !== stageId)
      return fail("stale_revision", "the item is not in this traversal");
    const evidence = {
      projectId,
      itemId,
      traversalId,
      stageId,
      assessmentRef: `assessment-${requestId}`,
      outputs: [],
      checkpoints: [],
    };
    if (work.item?.workType === "research") {
      const first = stageId === "brief";
      const reject = (reasonRef: string): StageAssessment => ({
        variant: "finding",
        kind: "rejected",
        findingId: requestId,
        reasonRef,
      });
      const { stored, direction, chosen } = await readTogether(context, async (read) => ({
        stored: await read.researchBrief(itemId),
        direction: await read.direction(itemId),
        chosen: first ? null : await read.chosenBrief(itemId),
      }));
      const verify = async (ref: typeof stored, kind: "brief" | "report") => {
        if (!ref) return false;
        const bytes = await readResult?.(ref.resultDigest);
        const result = bytes && readResearchResult(bytes, ref.resultDigest);
        return (
          result &&
          result.kind === kind &&
          result.itemId === itemId &&
          result.projectId === projectId &&
          result.runId === ref.runId &&
          result.traversalId === ref.traversalId &&
          result.sourceRevision === work.intake?.baseRevision
        );
      };
      const outputId = first ? "brief" : "report";
      if (acceptedRevisionRef || (!first && stageId !== "investigate") || stored?.traversalId !== traversalId)
        return reject(first ? "invalid_brief" : "invalid_report");
      if (first && direction) {
        if (direction.traversalId !== traversalId) return reject("invalid_brief");
        // A replacement run keeps the traversal, but the owner's direction belongs to the revoked run.
        if (direction.resultDigest !== stored.resultDigest) return reject("runtime_revoked");
        if (direction.choice === "decline") return reject("direction_declined");
      }
      if (!(await verify(stored, outputId))) return reject(first ? "invalid_brief" : "invalid_report");
      if (first && !direction) return { variant: "pending", evidenceRef: stored.artifactId };
      if (!first && !(await verify(chosen, "brief"))) return reject("invalid_brief");
      return {
        variant: "passed",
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
    // Only the run that began last counts: what an earlier one stored is not the result the workflow accepted.
    const last = [...new Map(work.runs.map((run) => [run.assignmentId, run])).values()];
    const changes = writes(work.item?.workType, stageId);
    return last.length > 0 && last.every((run) => run.phase === "completed" && (!changes || run.headRevision !== null))
      ? { variant: "passed", evidence }
      : { variant: "finding", findingId: requestId, kind: "local_fix", reasonRef: NO_CHANGE_SUMMARY };
  }

  const own = ({ projectId }: { readonly projectId: string }) => {
    if (projectId !== context.projectId) fail("invalid_request", "the item belongs to another project");
  };
  return registerActivities([
    implementActivity("pipeline.recordTransition.v1", (request) => {
      own(request);
      return settle(record(request));
    }),
    implementActivity("pipeline.assessStage.v1", (request) => {
      own(request);
      return settle(judge(request));
    }),
  ]);
}
