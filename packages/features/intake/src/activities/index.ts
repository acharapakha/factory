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
  readIntake,
  recordAdmission,
  recordItemText,
  StorageRefusal,
} from "@acharapakha/factory-platform-db";
import type { ArtifactStore } from "@acharapakha/factory-ports/artifact-store";
import { ApplicationFailure } from "@temporalio/activity";

export interface IntakeOptions {
  /** The one project this worker serves. */
  readonly context: ProjectContext;
  /** The identity this worker writes under. */
  readonly producer: ActorRef;
  readonly files: Pick<ArtifactStore, "put">;
  /**
   * Fetches the project's repository and answers with its head. An error refuses the start for good. It throws for
   * a failure that is worth another try. It never answers with a revision from before the call.
   */
  readonly updateSource: () => Promise<Result<{ readonly repository: string; readonly baseRevision: string }, string>>;
}

/** The project's repository could not be brought up to date, so there is no revision to start from. */
export const SOURCE_UPDATE_FAILED = "source_update_failed";

const refuse = (message: string) => ApplicationFailure.nonRetryable(message, "invalid_request");

export function intakeActivities({ context, producer, files, updateSource }: IntakeOptions) {
  /** The agent's first turn is built from this text, so no item starts before it is stored. */
  async function storeObjective({ record, ticket, itemId }: Intake) {
    if (!validateItemId(itemId)) throw refuse("the intake names no item");
    const { text, labels } = ticket.objective;
    const bytes = Buffer.from(text);
    const digest = digestBytes(bytes);
    const put = await files.put(context.projectId, bytes, digest);
    if (!put.ok) throw new Error(`The file store refused the ticket text: ${put.error.kind}`);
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
          sourceKind: "tracker",
          connectorInstanceId: sourceObject.connectorInstanceId,
          sourceObjectId: sourceObject.sourceObjectId,
          producer,
          parentRefs: [],
          observedAt: sourceEvent.observedAt,
          labels,
        },
      },
    );
  }

  function answer({ record }: Intake): AdmissionAssessment {
    const { disposition, rejectionRef } = record;
    if (disposition === "admitted") return { variant: "admit" };
    if (disposition === "dismissed" && rejectionRef) return { variant: "dismissed", reasonRef: rejectionRef };
    throw refuse(`the intake is ${disposition}`);
  }

  async function prepare(intakeId: string): Promise<AdmissionAssessment> {
    const intake = await readIntake(context, intakeId);
    if (!intake) throw refuse("the intake is not stored");
    if (intake.record.disposition !== "observed") return answer(intake);
    const source = await updateSource();
    if (!source.ok)
      return answer(await recordAdmission(context, intakeId, { variant: "dismissed", reason: SOURCE_UPDATE_FAILED }));
    await storeObjective(intake);
    return answer(await recordAdmission(context, intakeId, { variant: "admitted", ...source.value }));
  }

  return registerActivities([
    implementActivity("intake.prepareAdmission.v1", async ({ projectId, intakeId }) => {
      if (projectId !== context.projectId) throw refuse("the intake belongs to another project");
      try {
        return await prepare(intakeId);
      } catch (error) {
        if (error instanceof StorageRefusal) throw ApplicationFailure.nonRetryable(error.message, error.code);
        throw error;
      }
    }),
  ]);
}
