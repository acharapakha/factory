import type { AssignmentId, Delivery, Fence, Id, RunId } from "@acharapakha/factory-contracts";
import { checkRules, validateDelivery, validateFence, validateId, validateRunId } from "@acharapakha/factory-contracts";
import type { Transition } from "@acharapakha/factory-contracts/kernel";
import type { InvalidTransition } from "./machine.ts";
import { next, reject, sameFence } from "./machine.ts";
import type { DeliveryTag } from "./machines/delivery.generated.ts";
import { deliveryStep } from "./machines/delivery.generated.ts";

export type DeliverySnapshot = { readonly tag: Delivery["state"]; readonly delivery: Delivery };
export type DeliveryMachineState =
  DeliverySnapshot | { readonly tag: "posted"; readonly delivery: Omit<Delivery, "state"> };

export interface RedirectInput {
  readonly delivery: Delivery;
  readonly reason: "dead" | "owner_stopped";
  readonly deadRunId: RunId;
  readonly policy: "role" | "hold" | "bounce";
  readonly resolutionRef: Id;
  readonly successor?: {
    readonly assignmentId: AssignmentId;
    readonly previousRunId: RunId;
    readonly runId: RunId;
    readonly eligible: boolean;
  };
  readonly successorDeliveryId?: Id;
  readonly noticeMessageId?: Id;
}

export type DeliveryEffect =
  | { readonly kind: "wake"; readonly assignmentId: AssignmentId }
  | { readonly kind: "insert_successor"; readonly delivery: Delivery }
  | { readonly kind: "redirect_notice"; readonly deliveryId: Id; readonly noticeMessageId: Id };

export type DeliveryEvent =
  | { readonly type: "resolve_recipients" }
  | { readonly type: "bind_batch"; readonly batchId: Id; readonly fence: Fence; readonly verdict: "present" | "strip" }
  | { readonly type: "bind_batch"; readonly verdict: "refuse"; readonly resolutionRef: Id }
  | {
      readonly type: "uncertain_recovery";
      readonly batchId: Id;
      readonly previousFence: Fence;
      readonly fence: Fence;
      readonly adoptionRef: Id;
    }
  | { readonly type: "turn_committed"; readonly batchId: Id; readonly presentedFence: Fence; readonly checkpointId: Id }
  | { readonly type: "processing_interrupted"; readonly batchId: Id; readonly presentedFence: Fence }
  | ({ readonly type: "addressee_dead" } & Omit<RedirectInput, "delivery">)
  | {
      readonly type: "recipient_available";
      readonly runId: RunId;
      readonly assignmentId: AssignmentId;
      readonly askLive: boolean;
      readonly resolutionRef: Id;
    }
  | { readonly type: "ask_deadline_expired" | "policy_refuses"; readonly resolutionRef: Id };

function unbind(delivery: Delivery): Delivery {
  const { batchId, presentedFence, ...row } = delivery;
  return { ...row, possibly_seen: delivery.possibly_seen || delivery.state === "presented" };
}

export const deliveryTransition: Transition<DeliveryMachineState, DeliveryEvent, DeliveryEffect, InvalidTransition> = (
  state,
  event,
) => {
  const row = state.delivery;
  const disposition =
    event.type === "addressee_dead"
      ? event.reason === "owner_stopped" || (event.policy === "role" && event.successor === undefined)
        ? "hold"
        : event.policy
      : undefined;
  const edge = deliveryStep(state.tag, event.type, (guard) => {
    switch (guard) {
      case "recipient_authority_ok":
        return event.type === "bind_batch" && (event.verdict === "present" || event.verdict === "strip");
      case "redirect_role":
        return disposition === "role";
      case "redirect_hold":
        return disposition === "hold";
    }
  });
  if (!edge) return reject(state, event);
  const result = (delivery: Delivery, effects: readonly DeliveryEffect[] = []) =>
    delivery.state === edge.to && validateDelivery(delivery) && !checkRules(delivery).length
      ? next({ tag: delivery.state, delivery }, effects)
      : reject(state, event);
  if (state.tag === "posted") {
    return result({ ...row, state: "pending" }, [{ kind: "wake", assignmentId: row.recipientAssignmentId }]);
  }
  const delivery = state.delivery;
  if (!validateDelivery(delivery) || delivery.state !== state.tag || checkRules(delivery).length)
    return reject(state, event);

  switch (event.type) {
    case "bind_batch":
      if (event.verdict === "refuse")
        return result({ ...delivery, state: "refused", resolutionRef: event.resolutionRef });
      if (
        !validateFence(event.fence) ||
        (delivery.resolvedRunId !== undefined && delivery.resolvedRunId !== event.fence.runId)
      )
        break;
      return result({
        ...delivery,
        state: "presented",
        batchId: event.batchId,
        presentedFence: event.fence,
        resolvedRunId: event.fence.runId,
      });
    case "uncertain_recovery": {
      const current = delivery.presentedFence;
      if (
        !current ||
        delivery.batchId !== event.batchId ||
        !sameFence(current, event.previousFence) ||
        !validateFence(event.fence) ||
        !validateId(event.adoptionRef) ||
        current.attemptId === event.fence.attemptId ||
        (current.runId === event.fence.runId && current.generation >= event.fence.generation) ||
        (current.runId !== event.fence.runId && delivery.successorChain.includes(event.fence.runId))
      )
        break;
      const successorChain =
        current.runId === event.fence.runId ? delivery.successorChain : [...delivery.successorChain, current.runId];
      return result({
        ...delivery,
        successorChain,
        presentedFence: event.fence,
        resolvedRunId: event.fence.runId,
        possibly_seen: true,
      });
    }
    case "turn_committed":
    case "processing_interrupted":
      if (event.batchId !== delivery.batchId || !sameFence(event.presentedFence, delivery.presentedFence)) break;
      return event.type === "turn_committed"
        ? result({ ...delivery, state: "acknowledged", acknowledgementRef: event.checkpointId })
        : result({ ...unbind(delivery), state: "pending" });
    case "addressee_dead": {
      if (
        !validateId(event.resolutionRef) ||
        !validateRunId(event.deadRunId) ||
        event.deadRunId !== delivery.resolvedRunId ||
        (event.reason !== "dead" && event.reason !== "owner_stopped")
      )
        break;
      const base = {
        ...delivery,
        possibly_seen: delivery.possibly_seen || state.tag === "presented",
        resolutionRef: event.resolutionRef,
      };
      if (disposition === "hold") return result({ ...base, state: "held", redirectDisposition: "hold" });
      if (disposition === "bounce" && validateId(event.noticeMessageId)) {
        return result({ ...base, state: "bounced", redirectDisposition: "bounce" }, [
          { kind: "redirect_notice", deliveryId: delivery.deliveryId, noticeMessageId: event.noticeMessageId },
        ]);
      }
      const successor = event.successor;
      if (
        disposition !== "role" ||
        !successor ||
        successor.eligible !== true ||
        successor.assignmentId !== delivery.recipientAssignmentId ||
        successor.previousRunId !== delivery.resolvedRunId ||
        !validateRunId(successor.runId) ||
        successor.runId === successor.previousRunId ||
        delivery.successorChain.includes(successor.runId) ||
        !validateId(event.successorDeliveryId) ||
        event.successorDeliveryId === delivery.deliveryId
      )
        break;
      const child: Delivery = {
        projectId: delivery.projectId,
        deliveryId: event.successorDeliveryId,
        messageId: delivery.messageId,
        recipientAssignmentId: delivery.recipientAssignmentId,
        resolvedRunId: successor.runId,
        successorChain: [...delivery.successorChain, successor.previousRunId],
        state: "pending",
        possibly_seen: base.possibly_seen,
      };
      return result({ ...base, state: "redirected", redirectDisposition: "role" }, [
        { kind: "insert_successor", delivery: child },
        { kind: "wake", assignmentId: delivery.recipientAssignmentId },
      ]);
    }
    case "recipient_available": {
      if (
        event.askLive !== true ||
        event.assignmentId !== delivery.recipientAssignmentId ||
        !validateRunId(event.runId) ||
        (event.runId !== delivery.resolvedRunId && delivery.successorChain.includes(event.runId))
      )
        break;
      const previous = delivery.resolvedRunId;
      return result(
        {
          ...unbind(delivery),
          state: "pending",
          resolvedRunId: event.runId,
          resolutionRef: event.resolutionRef,
          successorChain:
            previous !== undefined && previous !== event.runId
              ? [...delivery.successorChain, previous]
              : delivery.successorChain,
        },
        [{ kind: "wake", assignmentId: delivery.recipientAssignmentId }],
      );
    }
    case "ask_deadline_expired":
    case "policy_refuses":
      return result({
        ...delivery,
        state: event.type === "policy_refuses" ? "refused" : "timed_out",
        possibly_seen: delivery.possibly_seen || state.tag === "presented",
        resolutionRef: event.resolutionRef,
      });
    case "resolve_recipients":
      break;
  }
  return reject(state, event);
};

export function redirect({ delivery, ...input }: RedirectInput) {
  return deliveryTransition(
    { tag: delivery.state satisfies DeliveryTag, delivery },
    { type: "addressee_dead", ...input },
  );
}
