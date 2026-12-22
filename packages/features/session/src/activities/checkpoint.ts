import { isDeepStrictEqual } from "node:util";
import type { PrepareCommitRequest, TurnCommit } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import {
  checkpointMutations,
  deliveryTransition,
  publicationMutations,
  stagedMessageTransition,
} from "@acharapakha/factory-domain/channel";
import { logicalTurnTransition } from "@acharapakha/factory-domain/runs";
import * as db from "@acharapakha/factory-platform-db";
import type { ControlOptions } from "./control.ts";
import { refuse } from "./failures.ts";
import { readSealed, readSummary, type Sealed } from "./journal.ts";

const channel = {
  checkpointMutations,
  deliveryTransition,
  logicalTurnTransition,
  publicationMutations,
  stagedMessageTransition,
};

/** The command is a function of the seal, so a repeat gives the same one and a new attempt keeps the checkpoint. */
function commandFor({ record, completion }: Sealed, fence: TurnCommit["fence"]): TurnCommit {
  if (completion.turnOutcome === "waiting_for" || completion.turnOutcome === "approval_requested")
    refuse("invalid_request", "A turn that waits for an answer or an approval can't be committed yet");
  if (completion.stagedRequests.length)
    refuse("invalid_request", "A turn that posts messages or asks can't be committed yet");
  const { logicalTurn, batchId, journalId } = record;
  const { projectId, assignmentId, logicalTurnSeq } = logicalTurn;
  return {
    logicalTurn,
    fence,
    batchId,
    checkpointId: `checkpoint-${digest({ projectId, assignmentId, logicalTurnSeq }).slice(7)}`,
    consumedDeliveryIds: completion.consumedDeliveryIds,
    stagedRequestIds: [],
    evidenceIds: [],
    journalRef: journalId,
    outcomeRef: journalId,
  };
}

export async function prepareCommit({ context, files }: ControlOptions, request: PrepareCommitRequest) {
  const { logicalTurn, fence, batchId, journalRef, journalDigest } = request;
  // The binding is read under the live fence and reservation, so an old attempt stops before the file is opened.
  const binding = await db.readBinding(context, { logicalTurn, fence });
  if (!binding || binding.batch.variant === "empty" || binding.batch.batchId !== batchId)
    refuse("IDEMPOTENCY_CONFLICT", "The turn was bound to another batch");
  const sealed = await readSealed(files, logicalTurn, journalRef);
  if (sealed.record.digest !== journalDigest || sealed.record.batchId !== batchId)
    refuse("IDEMPOTENCY_CONFLICT", "The sealed journal differs from the reported one");
  await readSummary(files, sealed);
  return commandFor(sealed, fence);
}

export async function commitTurn({ context, files }: ControlOptions, command: TurnCommit) {
  const { logicalTurn, fence, journalRef } = command;
  const sealed = await readSealed(files, logicalTurn, journalRef);
  if (!isDeepStrictEqual(commandFor(sealed, fence), command))
    refuse("IDEMPOTENCY_CONFLICT", "The checkpoint differs from the sealed journal");
  const { completion } = sealed;
  const summary = await readSummary(files, sealed);
  // Stored first: a committed result without its summary could never ship. A summary alone changes nothing.
  if (summary) await db.recordChangeSummary(context, { logicalTurn, fence }, summary);
  return db.commitTurn(
    context,
    command,
    { completion, ...(completion.turnOutcome === "result" && { resultRef: journalRef }) },
    channel,
  );
}
