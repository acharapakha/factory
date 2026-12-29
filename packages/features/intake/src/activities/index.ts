import {
  type ActorRef,
  type AdmissionAssessment,
  implementActivity,
  registerActivities,
  validateItemId,
} from "@acharapakha/factory-contracts";
import { digestBytes } from "@acharapakha/factory-contracts/digest";
import type { Result } from "@acharapakha/factory-contracts/kernel";
import {
  type Intake,
  type ProjectContext,
  REPAIR_SOURCE,
  readIntake,
  recordAdmission,
  recordItemText,
  StorageError,
} from "@acharapakha/factory-platform-db";
import type { ArtifactStore } from "@acharapakha/factory-ports/artifact-store";
import { ApplicationFailure, asyncLocalStorage } from "@temporalio/activity";

import { type ReadFailure, startRepair } from "./repair.ts";

export { type ReadFailure, startRepair };

export interface IntakeOptions {
  readonly readFailure?: ReadFailure;
  /** The one project this worker serves. */
  readonly context: ProjectContext;
  /** The identity this worker writes under. */
  readonly producer: ActorRef;
  readonly files: Pick<ArtifactStore, "put">;
  /**
   * Fetches the project's repository and answers with its head. An access error holds the start.
   * Other failures leave the same intake open. A prior revision is never returned.
   */
  readonly updateSource: () => Promise<Result<{ readonly repository: string; readonly baseRevision: string }, string>>;
}

/** The project's repository could not be brought up to date, so there is no revision to start from. */
export const SOURCE_UPDATE_FAILED = "source_update_failed";

const HEARTBEAT_MS = 10_000;

/** The ticket's text can't be stored, however often it is tried. */
export const TICKET_NOT_STORED = "ticket_not_stored";

const refuse = (message: string) => ApplicationFailure.nonRetryable(message, "invalid_request");

export function intakeActivities({ context, producer, files, updateSource, readFailure }: IntakeOptions) {
  let last: Promise<unknown> = Promise.resolve();
  /**
   * One update at a time. A try that Temporal gave up can still run here when the next one comes, and the next one
   * needs a fetch of its own.
   */
  function update() {
    const next = last.then(updateSource);
    last = next.catch(() => {});
    return next;
  }

  /**
   * The agent's first turn is built from this text, so no item starts before it is stored. False means that it never
   * will be. It throws for a failure that is worth another try.
   */
  async function storeObjective({ record, ticket, itemId }: Intake): Promise<boolean> {
    if (!validateItemId(itemId)) throw refuse("the intake names no item");
    const { text, labels } = ticket.objective;
    const bytes = Buffer.from(text);
    const digest = digestBytes(bytes);
    const put = await files.put(context.projectId, bytes, digest);
    if (!put.ok) {
      if (put.error.kind === "io") throw new Error("The file store could not keep the ticket text");
      return false;
    }
    const { intakeId, sourceObject, sourceEvent } = record;
    const artifactId = `objective-${intakeId}`;
    await recordItemText(
      context,
      { workflowId: artifactId, effectSeq: 0 },
      {
        kind: "ticket_objective",
        itemId,
        artifactId,
        digest,
        size: bytes.length,
        provenance: {
          provenanceId: artifactId,
          sourceKind: sourceObject.connectorInstanceId === REPAIR_SOURCE ? "check" : "tracker",
          connectorInstanceId: sourceObject.connectorInstanceId,
          sourceObjectId: sourceObject.sourceObjectId,
          producer,
          parentRefs: [],
          observedAt: sourceEvent.observedAt,
          labels,
        },
      },
    );
    return true;
  }

  function answer({ record }: Intake): AdmissionAssessment {
    const { disposition, rejectionRef } = record;
    if (disposition === "admitted") return { variant: "admit" };
    if (disposition === "dismissed" && rejectionRef) return { variant: "dismissed", reasonRef: rejectionRef };
    throw refuse(`the intake is ${disposition}`);
  }

  async function assess(intakeId: string, dismissal?: string): Promise<AdmissionAssessment> {
    const intake = await readIntake(context, intakeId);
    if (!intake) throw refuse("the intake is not stored");
    if (intake.record.disposition !== "observed") return answer(intake);
    const dismiss = async (reason: string) =>
      answer(await recordAdmission(context, intakeId, { variant: "dismissed", reason }));
    if (dismissal !== undefined) return dismiss(dismissal);
    const source = await update();
    if (!source.ok) {
      if (source.error === "auth_failed" || source.error === "permission_denied")
        return { variant: "held", reasonRef: "repository_read" };
      throw ApplicationFailure.nonRetryable(SOURCE_UPDATE_FAILED, "unroutable");
    }
    if (!(await storeObjective(intake))) return dismiss(TICKET_NOT_STORED);
    return answer(await recordAdmission(context, intakeId, { variant: "admitted", ...source.value }));
  }

  function failure(error: unknown): never {
    if (error instanceof StorageError && error.final) throw ApplicationFailure.nonRetryable(error.message, error.code);
    throw error;
  }

  return registerActivities([
    implementActivity("intake.startRepair.v1", (input) => startRepair(context, input, readFailure)),
    implementActivity("intake.dismissAdmission.v1", async ({ projectId, intakeId, reason }) => {
      if (projectId !== context.projectId) throw refuse("the intake belongs to another project");
      return assess(intakeId, reason).catch(failure);
    }),
    implementActivity("intake.prepareAdmission.v1", async ({ projectId, intakeId }) => {
      if (projectId !== context.projectId) throw refuse("the intake belongs to another project");
      const activity = asyncLocalStorage.getStore();
      activity?.heartbeat();
      const heartbeat = activity && setInterval(() => activity.heartbeat(), HEARTBEAT_MS);
      try {
        return await assess(intakeId).catch(failure);
      } finally {
        clearInterval(heartbeat);
      }
    }),
  ]);
}
