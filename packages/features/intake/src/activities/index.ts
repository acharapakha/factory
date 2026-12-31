import {
  type ActorRef,
  type AdmissionAssessment,
  implementActivity,
  type Labels,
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
  readItemIntake,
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
   * An item ID asks for its environment before admission. A refusal dismisses just this start.
   * Other fetch failures leave the same intake open. A prior revision is never returned.
   */
  readonly updateSource: (
    itemId?: string,
  ) => Promise<Result<{ readonly repository: string; readonly baseRevision: string }, string>>;
  /** The task text of the item's ticket as its tracker has it now, or null for work without a ticket. Throws if unread. */
  readonly currentTicket: (itemId: string) => Promise<{ readonly text: string; readonly labels: Labels } | null>;
}

/** The project's repository could not be brought up to date, so there is no revision to start from. */
export const SOURCE_UPDATE_FAILED = "source_update_failed";

const HEARTBEAT_MS = 10_000;

/** The ticket's text could not be stored. */
export const TICKET_NOT_STORED = "ticket_not_stored";

/** A retro has no finished work that its agent may read. */
const NOTHING_READABLE = "retro_nothing_readable";

const refuse = (message: string) => ApplicationFailure.nonRetryable(message, "invalid_request");

export function intakeActivities({
  context,
  producer,
  files,
  updateSource,
  currentTicket,
  readFailure,
}: IntakeOptions) {
  let last: Promise<unknown> = Promise.resolve();
  /**
   * One update at a time. A try that Temporal gave up can still run here when the next one comes, and the next one
   * needs a fetch of its own.
   */
  function update(itemId: string) {
    const next = last.then(() => updateSource(itemId));
    last = next.catch(() => {});
    return next;
  }

  async function storeObjective(
    { record, ticket, itemId }: Intake,
    artifactId = `objective-${record.intakeId}`,
    observedAt = record.sourceEvent.observedAt,
  ) {
    if (!validateItemId(itemId)) throw refuse("the intake names no item");
    const { text, labels } = ticket.objective;
    const bytes = Buffer.from(text);
    const digest = digestBytes(bytes);
    const put = await files.put(context.projectId, bytes, digest);
    if (!put.ok) {
      if (record.disposition !== "admitted")
        await recordAdmission(context, record.intakeId, { variant: "held", reason: TICKET_NOT_STORED });
      throw new Error("The file store could not keep the ticket text");
    }
    const { sourceObject } = record;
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
          observedAt,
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

  async function assess(intakeId: string, dismissal?: string): Promise<AdmissionAssessment> {
    const intake = await readIntake(context, intakeId);
    if (!intake) throw refuse("the intake is not stored");
    if (intake.record.disposition !== "observed" && intake.record.disposition !== "held") return answer(intake);
    const dismiss = async (reason: string) =>
      answer(await recordAdmission(context, intakeId, { variant: "dismissed", reason }));
    if (dismissal !== undefined) return dismiss(dismissal);
    if (intake.ticket.objective.nothingReadable) return dismiss(NOTHING_READABLE);
    const source = await update(intake.itemId);
    if (!source.ok) {
      if (source.error === "environment_refused") return dismiss(source.error);
      if (source.error === "auth_failed" || source.error === "permission_denied")
        return { variant: "held", reasonRef: "repository_read" };
      throw ApplicationFailure.nonRetryable(SOURCE_UPDATE_FAILED, "unroutable");
    }
    const returned = intake.ticket.returned;
    if (returned && returned.repository !== source.value.repository) return dismiss("returned_repository_changed");
    await storeObjective(intake);
    return answer(
      await recordAdmission(context, intakeId, {
        variant: "admitted",
        ...source.value,
        ...(returned && { baseRevision: returned.baseRevision }),
      }),
    );
  }

  function failure(error: unknown): never {
    if (error instanceof StorageError && error.final) throw ApplicationFailure.nonRetryable(error.message, error.code);
    throw error;
  }

  return registerActivities([
    implementActivity("intake.startRepair.v1", (input) => startRepair(context, input, readFailure)),
    implementActivity("intake.refreshTicket.v1", async ({ projectId, itemId, effectSeq }) => {
      if (projectId !== context.projectId) throw refuse("the item belongs to another project");
      const intake = await readItemIntake(context, itemId).catch(failure);
      if (intake?.record.disposition !== "admitted") throw refuse("the item has no admitted intake");
      const objective = await currentTicket(itemId);
      if (!objective) return "no_ticket";
      // A turn is built from the text that was read last. The earlier ones stay as the evidence of earlier turns.
      const artifactId = `objective-${intake.record.intakeId}-${effectSeq}`;
      const current = { ...intake, ticket: { ...intake.ticket, objective } };
      await storeObjective(current, artifactId, new Date().toISOString()).catch(failure);
      return "stored";
    }),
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
