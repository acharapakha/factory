import type { AssignmentId, Delivery, Id, Message, RequestIdentity } from "@acharapakha/factory-contracts";
import { checkRules, epochMilliseconds, validateId, validateMessage } from "@acharapakha/factory-contracts";
import type { Result } from "@acharapakha/factory-contracts/kernel";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import type { AddressInput } from "./addressing.ts";
import { resolveAddress } from "./addressing.ts";
import type { AskEvent, AskState, AskTarget } from "./ask.ts";
import { askTransition } from "./ask.ts";
import { spawnKey } from "./checkpoint.ts";
import { deliveryTransition } from "./delivery.ts";
import { sameTurn } from "./machine.ts";

export interface PublicationInput extends Pick<AddressInput, "address" | "humanAuthorized" | "reply"> {
  /** Labelled content and sender resolved under current authority by the interpreter. */
  readonly message: Omit<Message, "sequence" | "resolvedAssignmentIds" | "correlationId" | "replyTo">;
  /** Text resolved by the interpreter for an answer carried by reference. Inline answers supply their own text. */
  readonly replyText?: string;
  readonly admittedAssignments: readonly AssignmentId[];
  readonly recipients: readonly { readonly assignmentId: AssignmentId; readonly deliveryId: Id }[];
  readonly wait?: {
    readonly target:
      | { readonly variant: "agent"; readonly assignmentId?: AssignmentId }
      | { readonly variant: "human"; readonly respondentId: Id };
    readonly spawn?: { readonly stageId: Id; readonly ladderStep: 0 | 1 | 2 | 3 };
    readonly lostRecipient?: Extract<
      AskEvent,
      { type: "ask_cancelled" | "addressee_dead" | "addressee_dead_or_stopped" }
    >;
  };
}

export interface PublicationMutation {
  readonly message: Message;
  readonly deliveries: readonly Delivery[];
  readonly ask?: AskState;
  readonly spawn?: {
    readonly key: string;
    readonly stageId: Id;
    readonly targetRole: Id;
    readonly ladderStep: 0 | 1 | 2 | 3;
  };
  readonly wakeAssignments: readonly AssignmentId[];
  readonly refusal?: "no_eligible_recipient";
}

/** Compute all inserts after the interpreter freezes labels, audience, time and the sequence range under lock. */
export function publicationMutations(
  input: Pick<AddressInput, "projectId" | "pipelineId" | "senderAssignmentId" | "roster"> & {
    readonly latestSequence: number;
    readonly promoted: readonly RequestIdentity[];
    readonly publications: readonly PublicationInput[];
  },
): Result<readonly PublicationMutation[], "invalid_request" | "access_denied" | "unroutable"> {
  const { promoted, publications, latestSequence } = input;
  if (
    !Number.isSafeInteger(latestSequence) ||
    latestSequence < 0 ||
    !Number.isSafeInteger(latestSequence + promoted.length) ||
    promoted.length !== publications.length
  )
    return err("invalid_request");

  const bySlot = new Map<number, PublicationInput>();
  for (const publication of publications) {
    const identity = publication.message.identity;
    if (identity.variant !== "turn" || bySlot.has(identity.requestIdentity.publicationSlot))
      return err("invalid_request");
    bySlot.set(identity.requestIdentity.publicationSlot, publication);
  }

  const result: PublicationMutation[] = [];
  const messages = new Set<Id>();
  const deliveryIds = new Set<Id>();
  let questionSeen = false;
  for (const identity of [...promoted].sort((a, b) => a.publicationSlot - b.publicationSlot)) {
    const proposal = bySlot.get(identity.publicationSlot);
    if (!proposal) return err("invalid_request");
    bySlot.delete(identity.publicationSlot);
    const { message, recipients, wait, ...routing } = proposal;
    if (
      message.identity.variant !== "turn" ||
      !sameTurn(identity.logicalTurn, message.identity.requestIdentity.logicalTurn) ||
      identity.logicalTurn.projectId !== input.projectId ||
      identity.logicalTurn.assignmentId !== input.senderAssignmentId ||
      message.projectId !== input.projectId ||
      message.pipelineId !== input.pipelineId
    )
      return err("access_denied");
    const { address, reply } = routing;
    const targetRef = address.variant === "role" ? address.role : address.variant === "run" ? address.runId : undefined;
    if (
      message.address !== address.variant ||
      message.targetRef !== targetRef ||
      messages.has(message.messageId) ||
      (message.kind === "question") !== (wait !== undefined) ||
      (wait && questionSeen)
    )
      return err("invalid_request");
    messages.add(message.messageId);
    questionSeen ||= wait !== undefined;

    const body = message.body?.value;
    const audience = resolveAddress({
      ...input,
      ...routing,
      kind: message.kind,
      ...(body?.variant === "inline" && body.data?.variant === "answer" ? { replyText: body.data.text } : {}),
    });
    if (!audience.ok) return audience;
    const posted: Message = {
      ...message,
      sequence: latestSequence + result.length + 1,
      resolvedAssignmentIds: [...audience.value],
      correlationId: reply?.correlationId ?? message.messageId,
      ...(reply ? { replyTo: reply.messageId } : {}),
    };
    if (
      !validateMessage(posted) ||
      checkRules(posted).length ||
      (address.variant === "human" && posted.ask_deadline !== undefined) ||
      (posted.ask_deadline !== undefined && posted.ask_deadline <= posted.createdAt)
    )
      return err("invalid_request");

    const deliveries: Delivery[] = [];
    for (const assignmentId of audience.value) {
      const row = recipients.find((recipient) => recipient.assignmentId === assignmentId);
      const runs = new Set(
        input.roster
          .filter(
            (entry) =>
              entry.projectId === posted.projectId &&
              entry.pipelineId === posted.pipelineId &&
              entry.assignmentId === assignmentId &&
              entry.eligible === true,
          )
          .map((entry) => entry.runId),
      );
      const [resolvedRunId] = runs;
      if (!row || deliveryIds.has(row.deliveryId) || runs.size !== 1 || resolvedRunId === undefined)
        return err("invalid_request");
      deliveryIds.add(row.deliveryId);
      const pending = deliveryTransition(
        {
          tag: "posted",
          delivery: {
            projectId: posted.projectId,
            messageId: posted.messageId,
            deliveryId: row.deliveryId,
            recipientAssignmentId: assignmentId,
            resolvedRunId,
            successorChain: [],
            possibly_seen: false,
          },
        },
        { type: "resolve_recipients" },
      );
      if (!pending.ok || pending.value.state.tag !== "pending") return err("invalid_request");
      deliveries.push(pending.value.state.delivery);
    }

    const unrouted = address.variant !== "human" && audience.value.length === 0;
    const base = { message: posted, deliveries, wakeAssignments: audience.value };
    if (!wait) {
      result.push(unrouted ? { ...base, refusal: "no_eligible_recipient" } : base);
      continue;
    }
    let target: AskTarget;
    if (address.variant === "human") {
      if (wait.target.variant !== "human" || !validateId(wait.target.respondentId)) return err("invalid_request");
      target = wait.target;
    } else {
      if (wait.target.variant !== "agent" || posted.ask_deadline === undefined) return err("invalid_request");
      const deadline = epochMilliseconds(posted.ask_deadline);
      if (deadline === undefined || deadline <= 0 || (!unrouted && wait.target.assignmentId !== audience.value[0]))
        return err("invalid_request");
      target = { ...wait.target, deadline };
    }
    const ask: AskState = {
      tag: "open",
      projectId: posted.projectId,
      pipelineId: posted.pipelineId,
      askId: posted.messageId,
      correlationId: posted.correlationId,
      target,
    };
    if (wait.spawn) {
      const { stageId, ladderStep } = wait.spawn;
      if (
        !unrouted ||
        address.variant !== "role" ||
        routing.admittedAssignments.length !== 0 ||
        input.roster.some(
          (entry) =>
            entry.projectId === posted.projectId &&
            entry.pipelineId === posted.pipelineId &&
            entry.role === address.role,
        ) ||
        target.variant !== "agent" ||
        target.assignmentId !== undefined ||
        !validateId(stageId) ||
        ![0, 1, 2, 3].includes(ladderStep) ||
        wait.lostRecipient
      )
        return err("invalid_request");
      result.push({
        ...base,
        ask,
        spawn: { key: spawnKey(identity, ladderStep), stageId, targetRole: address.role, ladderStep },
      });
    } else if (unrouted) {
      if (!wait.lostRecipient) return err("unroutable");
      const resolved = askTransition(ask, wait.lostRecipient);
      if (!resolved.ok) return err("invalid_request");
      const { state, effects } = resolved.value;
      if (
        state.tag === "held" &&
        (target.variant !== "agent" ||
          target.assignmentId === undefined ||
          !routing.admittedAssignments.includes(target.assignmentId))
      )
        return err("invalid_request");
      result.push({
        ...base,
        ask: state,
        ...(state.tag === "held" ? {} : { refusal: "no_eligible_recipient" }),
        wakeAssignments: effects.some((effect) => effect.kind === "wake_asker") ? [input.senderAssignmentId] : [],
      });
    } else {
      if (wait.lostRecipient) return err("invalid_request");
      result.push({ ...base, ask });
    }
  }
  return ok(result);
}
