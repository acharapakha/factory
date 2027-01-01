import { isDeepStrictEqual } from "node:util";
import type { PrepareCommitRequest, TurnCommit } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import {
  checkpointMutations,
  deliveryTransition,
  publicationMutations,
  stagedMessageTransition,
} from "@acharapakha/factory-domain/channel";
import { joinLabels } from "@acharapakha/factory-domain/policy";
import { logicalTurnTransition } from "@acharapakha/factory-domain/runs";
import * as db from "@acharapakha/factory-platform-db";
import { type ControlOptions, none } from "./control.ts";
import { refuse } from "./failures.ts";
import { json, readAnswer, readReport, readResearch, readSealed, readSummary, type Sealed } from "./journal.ts";

const channelRules = {
  checkpointMutations,
  deliveryTransition,
  joinLabels,
  logicalTurnTransition,
  publicationMutations,
  stagedMessageTransition,
};

/**
 * The command is a function of the seal, so a repeat gives the same one and a new attempt keeps the checkpoint. The
 * checkpoint ID covers the seal, so a commit with any other completion than the prepared one is another command.
 */
function commandFor({ record, completion }: Sealed, fence: TurnCommit["fence"]): TurnCommit {
  if (completion.turnOutcome === "approval_requested")
    refuse("invalid_request", "A turn that waits for an approval can't be committed yet");
  if (completion.turnOutcome === "waiting_for" && !completion.stagedRequests.length)
    refuse("invalid_request", "Waiting requires a staged question");
  if (completion.stagedRequests.length > 1) refuse("invalid_request", "Only one staged request can be committed");
  const { logicalTurn, batchId, journalId, digest: seal } = record;
  const { projectId, assignmentId, logicalTurnSeq } = logicalTurn;
  return {
    logicalTurn,
    fence,
    batchId,
    checkpointId: `checkpoint-${digest({ projectId, assignmentId, logicalTurnSeq, seal }).slice(7)}`,
    consumedDeliveryIds: completion.consumedDeliveryIds,
    stagedRequestIds: completion.stagedRequests,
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
  // Only the attempt that ran the turn, or the exact completion that this attempt adopted, may commit.
  const { writer, sealed: adopted } = await db.readTurnSeal(context, { logicalTurn, fence });
  if (!isDeepStrictEqual(sealed.record.fence, writer) || (adopted && adopted !== digest(json(sealed.completion))))
    refuse("attempt_superseded", "The journal is not the one that this attempt holds");
  if (sealed.completion.stagedRequests.length) {
    const { delegation, question } = await db.readMailbox(context, { logicalTurn, fence });
    const expected = sealed.completion.turnOutcome === "waiting_for" ? question : delegation;
    if (!expected || !isDeepStrictEqual(sealed.completion.stagedRequests, [expected]))
      refuse("invalid_request", "Staged request does not match the turn");
  }
  const command = commandFor(sealed, fence);
  return command;
}

export async function commitTurn({ context, files }: ControlOptions, command: TurnCommit) {
  // The answer comes first: after the commit the journal may be gone.
  const stored = await db.readCommit(context, command);
  if (stored) return stored;
  const { logicalTurn, fence, journalRef } = command;
  const sealed = await readSealed(files, logicalTurn, journalRef);
  if (!isDeepStrictEqual(commandFor(sealed, fence), command))
    refuse("IDEMPOTENCY_CONFLICT", "The checkpoint differs from the sealed journal");
  const { completion } = sealed;
  // Stored with the commit: a turn that is given up must not leave its change behind.
  const summary = await readSummary(files, sealed);
  const research = await readResearch(files, sealed);
  const review = await readAnswer(files, sealed);
  const report = await readReport(files, sealed);
  return db.commitTurn(
    context,
    command,
    {
      completion,
      labels: none,
      ...(summary && { summary }),
      ...(research && { research }),
      ...(review && { review }),
      ...(report && { report }),
      ...(sealed.handoffs && { handoffs: sealed.handoffs }),
      ...(completion.turnOutcome === "result" && { resultRef: journalRef }),
    },
    channelRules,
  );
}
