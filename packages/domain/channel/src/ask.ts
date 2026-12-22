import type { AssignmentId, Delivery, Id, ProjectId } from "@acharapakha/factory-contracts";
import { validateAssignmentId, validateId, validateProjectId } from "@acharapakha/factory-contracts";
import type { Result, Transition } from "@acharapakha/factory-contracts/kernel";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import { deliveryTransition } from "./delivery.ts";
import type { InvalidTransition } from "./machine.ts";
import { next, reject } from "./machine.ts";
import type { AskTag } from "./machines/ask.generated.ts";
import { askStep } from "./machines/ask.generated.ts";

export type AskTarget =
  | { readonly variant: "agent"; readonly assignmentId?: AssignmentId; readonly deadline: number }
  | { readonly variant: "human"; readonly respondentId: Id };

type Cancellation = "item_cancelled" | "assignment_cancelled" | "withdrawn_authority" | "failed_admission";

export interface AskState {
  readonly tag: AskTag;
  readonly projectId: ProjectId;
  readonly pipelineId: Id;
  readonly askId: Id;
  readonly correlationId: Id;
  readonly target: AskTarget;
  readonly resolutionRef?: Id;
  readonly reason?: Cancellation;
}

type Answer = {
  readonly type: "answer_committed";
  readonly projectId: ProjectId;
  readonly pipelineId: Id;
  readonly answerMessageId: Id;
  readonly replyTo: Id;
  readonly correlationId: Id;
  readonly publishedAt: number;
  readonly eligible: boolean;
} & ({ readonly assignmentId: AssignmentId } | { readonly respondentId: Id });

export type AskEvent =
  | Answer
  | {
      readonly type: "ask_deadline_expired";
      readonly now: number;
      readonly noAnswerMessageId: Id;
      readonly triggerId: Id;
    }
  | { readonly type: "reminder_due"; readonly reminderRef: Id }
  | { readonly type: "addressee_dead"; readonly noticeMessageId: Id }
  | { readonly type: "addressee_dead_or_stopped"; readonly lifecycleRef: Id; readonly now: number }
  | {
      readonly type: "successor_started_or_resumed";
      readonly lifecycleRef: Id;
      readonly assignmentId: AssignmentId;
      readonly now: number;
    }
  | { readonly type: "ask_cancelled"; readonly reason: Cancellation; readonly proofRef: Id };

export type AskEffect =
  | { readonly kind: "wake_asker"; readonly askId: Id }
  | { readonly kind: "human_reminder"; readonly askId: Id; readonly reminderRef: Id }
  | { readonly kind: "no_answer"; readonly askId: Id; readonly messageId: Id; readonly triggerId: Id };

export function askDeadlineDue(state: AskState, now: number): boolean {
  return (
    (state.tag === "open" || state.tag === "held") &&
    state.target.variant === "agent" &&
    Number.isSafeInteger(state.target.deadline) &&
    state.target.deadline > 0 &&
    Number.isSafeInteger(now) &&
    now >= state.target.deadline
  );
}

export function askDeadline(publishedAt: number, maximumMs: number, requestedMs = maximumMs) {
  const deadline = publishedAt + requestedMs;
  return Number.isSafeInteger(publishedAt) &&
    publishedAt >= 0 &&
    Number.isSafeInteger(maximumMs) &&
    Number.isSafeInteger(requestedMs) &&
    requestedMs > 0 &&
    requestedMs <= maximumMs &&
    Number.isSafeInteger(deadline)
    ? ok(deadline)
    : err("invalid_request" as const);
}

function live(target: AskTarget, now: number): boolean {
  return (
    target.variant === "agent" &&
    Number.isSafeInteger(target.deadline) &&
    Number.isSafeInteger(now) &&
    now >= 0 &&
    now < target.deadline
  );
}

export const askTransition: Transition<AskState, AskEvent, AskEffect, InvalidTransition> = (state, event) => {
  const edge = askStep(state.tag, event.type, () => state.target.variant === "agent");
  if (
    !edge ||
    !validateProjectId(state.projectId) ||
    !validateId(state.pipelineId) ||
    !validateId(state.askId) ||
    !validateId(state.correlationId)
  )
    return reject(state, event);
  const target = state.target;
  const wake: AskEffect = { kind: "wake_asker", askId: state.askId };
  const finish = (resolutionRef: Id, effects: readonly AskEffect[] = [wake]) =>
    validateId(resolutionRef) ? next({ ...state, tag: edge.to, resolutionRef }, effects) : reject(state, event);

  switch (event.type) {
    case "answer_committed": {
      const senderMatches =
        target.variant === "human"
          ? "respondentId" in event && validateId(target.respondentId) && target.respondentId === event.respondentId
          : live(target, event.publishedAt) &&
            "assignmentId" in event &&
            validateAssignmentId(target.assignmentId) &&
            target.assignmentId === event.assignmentId;
      if (
        event.eligible === true &&
        event.projectId === state.projectId &&
        event.pipelineId === state.pipelineId &&
        event.replyTo === state.askId &&
        event.correlationId === state.correlationId &&
        senderMatches
      ) {
        return finish(event.answerMessageId);
      }
      break;
    }
    case "ask_deadline_expired":
      if (askDeadlineDue(state, event.now) && validateId(event.triggerId)) {
        return finish(event.noAnswerMessageId, [
          { kind: "no_answer", askId: state.askId, messageId: event.noAnswerMessageId, triggerId: event.triggerId },
          wake,
        ]);
      }
      break;
    case "reminder_due":
      if (target.variant === "human" && validateId(event.reminderRef)) {
        return next(state, [{ kind: "human_reminder", askId: state.askId, reminderRef: event.reminderRef }]);
      }
      break;
    case "addressee_dead":
      return finish(event.noticeMessageId);
    case "addressee_dead_or_stopped":
      if (live(target, event.now)) return finish(event.lifecycleRef, []);
      break;
    case "successor_started_or_resumed":
      if (
        target.variant === "agent" &&
        live(target, event.now) &&
        validateAssignmentId(event.assignmentId) &&
        (target.assignmentId === undefined || target.assignmentId === event.assignmentId) &&
        validateId(event.lifecycleRef)
      ) {
        return next({
          ...state,
          tag: "open",
          target: { ...target, assignmentId: event.assignmentId },
          resolutionRef: event.lifecycleRef,
        });
      }
      break;
    case "ask_cancelled":
      if (
        validateId(event.proofRef) &&
        ["item_cancelled", "assignment_cancelled", "withdrawn_authority", "failed_admission"].includes(event.reason)
      ) {
        return next({ ...state, tag: "cancelled", resolutionRef: event.proofRef, reason: event.reason }, [wake]);
      }
      break;
  }
  return reject(state, event);
};

/** Decide under the ask lock. Answers must come from the committed, scoped reply snapshot. */
export function resolveAsk(
  ask: AskState,
  replies: readonly (Answer & { readonly sequence: number })[],
  event: Exclude<AskEvent, Answer>,
  leaf?: Delivery,
): Result<
  { state: AskState; effects: readonly AskEffect[]; delivery?: Delivery },
  { rejected: InvalidTransition; state: AskState; event: AskEvent }
> {
  const reply = [...replies]
    .sort((a, b) => a.sequence - b.sequence)
    .find((answer) => Number.isSafeInteger(answer.sequence) && answer.sequence > 0 && askTransition(ask, answer).ok);
  const resolved = askTransition(ask, reply ?? event);
  if (!resolved.ok) return resolved;
  const terminal = resolved.value.state.tag;
  if (
    !leaf ||
    (terminal !== "cancelled" && terminal !== "timed_out") ||
    (leaf.state !== "pending" && leaf.state !== "presented" && leaf.state !== "held")
  )
    return resolved;
  if (
    leaf.projectId !== ask.projectId ||
    leaf.messageId !== ask.askId ||
    ask.target.variant !== "agent" ||
    leaf.recipientAssignmentId !== ask.target.assignmentId ||
    resolved.value.state.resolutionRef === undefined
  )
    return reject(ask, event);
  const delivery = deliveryTransition(
    { tag: leaf.state, delivery: leaf },
    {
      type: terminal === "timed_out" && leaf.state === "held" ? "ask_deadline_expired" : "policy_refuses",
      resolutionRef: resolved.value.state.resolutionRef,
    },
  );
  return delivery.ok && delivery.value.state.tag !== "posted"
    ? ok({ ...resolved.value, delivery: delivery.value.state.delivery })
    : reject(ask, event);
}
