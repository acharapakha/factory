import type { Delivery, Fence, RequestIdentity, StagedRequest, TurnCommit } from "@acharapakha/factory-contracts";
import { checkRules, validateFence, validateRequestIdentity, validateTurnCommit } from "@acharapakha/factory-contracts";
import type { Result } from "@acharapakha/factory-contracts/kernel";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import { deliveryTransition } from "./delivery.ts";
import { sameFence, sameTurn } from "./machine.ts";
import { currentStagedFence, stagedMessageTransition } from "./staged-message.ts";

export interface CheckpointInput {
  readonly command: TurnCommit;
  readonly currentFence: Fence;
  /** Verified reservation lineage, ending at the current fence. */
  readonly lineage: readonly Fence[];
  /** Exact scoped snapshot of the turn's staged rows and presented membership. */
  readonly staged: readonly StagedRequest[];
  readonly bound: readonly Delivery[];
}

export interface CheckpointMutations {
  readonly staged: readonly StagedRequest[];
  readonly deliveries: readonly Delivery[];
}

export function spawnKey(identity: RequestIdentity, step: 0 | 1 | 2 | 3) {
  const { projectId, assignmentId, logicalTurnSeq } = identity.logicalTurn;
  return JSON.stringify([projectId, assignmentId, logicalTurnSeq, identity.publicationSlot, step]);
}

/** Plan mutations for a new checkpoint. The interpreter verifies the digest and handles stored replays first. */
export function checkpointMutations(
  input: CheckpointInput,
): Result<CheckpointMutations, "invalid_request" | "attempt_superseded"> {
  const { command, currentFence, lineage, staged, bound } = input;
  if (!validateTurnCommit(command) || checkRules(command).length || !lineage.every(validateFence))
    return err("invalid_request");
  if (!sameFence(command.fence, currentFence) || !sameFence(lineage.at(-1), currentFence))
    return err("attempt_superseded");
  const selected = new Set(command.stagedRequestIds.map((identity) => identity.publicationSlot));
  const consumed = new Set(command.consumedDeliveryIds);
  if (
    selected.size !== command.stagedRequestIds.length ||
    consumed.size !== command.consumedDeliveryIds.length ||
    command.stagedRequestIds.some((identity) => !sameTurn(identity.logicalTurn, command.logicalTurn)) ||
    (command.batchId === undefined && bound.length !== 0)
  )
    return err("invalid_request");

  const requests: StagedRequest[] = [];
  const slots = new Set<number>();
  for (const row of [...staged].sort((a, b) => a.requestIdentity.publicationSlot - b.requestIdentity.publicationSlot)) {
    const id = row.requestIdentity;
    if (!validateRequestIdentity(id) || !sameTurn(id.logicalTurn, command.logicalTurn) || slots.has(id.publicationSlot))
      return err("invalid_request");
    slots.add(id.publicationSlot);
    if (!sameFence(currentStagedFence(row), currentFence)) return err("attempt_superseded");
    const promote = selected.delete(id.publicationSlot);
    const changed = stagedMessageTransition(
      { tag: row.state, request: row },
      promote
        ? { type: "commit_promote", fence: currentFence, checkpointId: command.checkpointId }
        : { type: "regenerated_turn", dispositionRef: command.checkpointId },
    );
    if (!changed.ok || changed.value.state.tag === "allocated") return err("invalid_request");
    requests.push(changed.value.state.request);
  }
  const deliveries: Delivery[] = [];
  const ids = new Set<string>();
  for (const row of bound) {
    const presentedFence = row.presentedFence;
    const batchId = row.batchId;
    if (
      row.state !== "presented" ||
      row.projectId !== command.logicalTurn.projectId ||
      row.recipientAssignmentId !== command.logicalTurn.assignmentId ||
      ids.has(row.deliveryId) ||
      batchId === undefined ||
      batchId !== command.batchId ||
      presentedFence === undefined ||
      !lineage.some((fence) => sameFence(fence, presentedFence))
    )
      return err("invalid_request");
    ids.add(row.deliveryId);
    const changed = deliveryTransition(
      { tag: "presented", delivery: row },
      consumed.delete(row.deliveryId)
        ? { type: "turn_committed", checkpointId: command.checkpointId, batchId, presentedFence }
        : { type: "processing_interrupted", batchId, presentedFence },
    );
    if (!changed.ok || changed.value.state.tag === "posted") return err("invalid_request");
    deliveries.push(changed.value.state.delivery);
  }
  return selected.size === 0 && consumed.size === 0 ? ok({ staged: requests, deliveries }) : err("invalid_request");
}
