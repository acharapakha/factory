import type { Fence, Id, StagedRequest } from "@acharapakha/factory-contracts";
import {
  checkRules,
  checkStagedAdoption,
  validateFence,
  validateId,
  validateStagedRequest,
} from "@acharapakha/factory-contracts";
import type { Transition } from "@acharapakha/factory-contracts/kernel";
import type { InvalidTransition } from "./machine.ts";
import { next, reject, sameFence } from "./machine.ts";
import { stagedMessageStep } from "./machines/staged_message.generated.ts";

export type StagedMessageState =
  { readonly tag: "allocated" } | { readonly tag: StagedRequest["state"]; readonly request: StagedRequest };

export type StagedMessageEvent =
  | {
      readonly type: "staged_insert";
      readonly request: StagedRequest;
      readonly currentFence: Fence;
      readonly admissionRef: Id;
    }
  | { readonly type: "adopt"; readonly fence: Fence; readonly transferRef: Id }
  | { readonly type: "commit_promote"; readonly fence: Fence; readonly checkpointId: Id }
  | {
      readonly type: "fresh_rehydration" | "regenerated_turn" | "failover_new_run" | "stop_or_cancel";
      readonly dispositionRef: Id;
    };

export function currentStagedFence(row: StagedRequest): Fence {
  return row.adoptedFences.at(-1) ?? row.originatingFence;
}

export const stagedMessageTransition: Transition<StagedMessageState, StagedMessageEvent, never, InvalidTransition> = (
  state,
  event,
) => {
  const edge = stagedMessageStep(state.tag, event.type, () => false);
  if (!edge) return reject(state, event);
  if (state.tag === "allocated") {
    if (
      event.type !== "staged_insert" ||
      !validateId(event.admissionRef) ||
      !validateStagedRequest(event.request) ||
      event.request.state !== "staged" ||
      event.request.adoptedFences.length !== 0 ||
      !sameFence(event.currentFence, event.request.originatingFence)
    )
      return reject(state, event);
    return next({ tag: "staged", request: event.request });
  }

  const row = state.request;
  if (!validateStagedRequest(row) || row.state !== state.tag || checkRules(row).length !== 0)
    return reject(state, event);
  if (event.type === "adopt") {
    if (!validateId(event.transferRef) || !validateFence(event.fence)) return reject(state, event);
    const adopted = { ...row, adoptedFences: [...row.adoptedFences, event.fence] };
    if (checkRules(adopted).length || checkStagedAdoption(row, adopted).length) return reject(state, event);
    return next({ tag: "staged", request: adopted });
  }
  if (event.type === "commit_promote") {
    if (!sameFence(currentStagedFence(row), event.fence) || !validateId(event.checkpointId))
      return reject(state, event);
    return next({ tag: "posted", request: { ...row, state: "posted", dispositionRef: event.checkpointId } });
  }
  if (!("dispositionRef" in event) || !validateId(event.dispositionRef)) return reject(state, event);
  return next({ tag: "abandoned", request: { ...row, state: "abandoned", dispositionRef: event.dispositionRef } });
};
