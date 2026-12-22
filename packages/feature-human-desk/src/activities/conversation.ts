import {
  type AskDesk,
  type AssignmentId,
  type DeskBody,
  type DeskClaim,
  type Message,
  type RunId,
  validateAskDesk,
  validateAssignmentId,
  validateDeskBody,
  validateId,
  validateRunId,
} from "@acharapakha/factory-contracts";
import { err, ok, type Transition } from "@acharapakha/factory-kernel";
import {
  type DraftBasis,
  statusClaim,
  type ValidatedDraft,
  validateDraft,
  validateInterpretation,
} from "./interpretation.ts";
import {
  buildDeskSummary,
  type DeskScope,
  type DeskSummary,
  type SummaryFacts,
  scopedMessage,
  validScope,
} from "./summary.ts";

type Prompt = Extract<DeskBody, { variant: "prompt" }>;
type MissingReason = "bounced" | "refused" | "redirect_unavailable";
type Destination = { readonly assignmentId: AssignmentId; readonly runId: RunId };
type Request = Destination & { readonly requestRef: string; readonly correlationId: string };
type Outcome =
  | { readonly type: "replied"; readonly at: number; readonly message: Message }
  | { readonly type: "missing"; readonly at: number; readonly reason: MissingReason };
type Recipient = Request & { readonly visited: readonly Destination[]; readonly outcome?: Outcome };

interface Active {
  readonly at: number;
  readonly scope: DeskScope;
  readonly prompt: Prompt;
  readonly intent: AskDesk["intent"];
  readonly budgetDue: number;
  readonly liveWindowMs: number;
  readonly checksEnabled: boolean;
}

interface Briefed extends Active {
  readonly facts: SummaryFacts;
  readonly summary: DeskSummary;
  readonly reviewedThrough?: number;
}

export interface DeskResult {
  readonly checkState: "stored_only" | "current" | "partial" | "unavailable";
  readonly reason?: "briefing_unavailable" | "facts_unavailable";
  readonly summary?: DeskSummary;
  readonly pendingRunIds: readonly RunId[];
  readonly missing: readonly { readonly runId: RunId; readonly reason: MissingReason }[];
  readonly replies: readonly Message[];
  readonly claims: readonly DeskClaim[];
  readonly draft?: ValidatedDraft;
}

type Waiting = Briefed & {
  readonly tag: "waiting";
  readonly liveDue: number;
  readonly remaining: number;
  readonly recipients: readonly Recipient[];
};

export type DeskState =
  | { readonly tag: "new" }
  | { readonly tag: "cancelled" }
  | (Active & { readonly tag: "briefing" })
  | (Briefed & { readonly tag: "requesting" | "composing_initial" })
  | Waiting
  | (Briefed & { readonly tag: "composing_final"; readonly recipients: readonly Recipient[] })
  | { readonly tag: "answered" | "unavailable"; readonly result: DeskResult };

export type DeskEvent = { readonly at: number } & (
  | {
      readonly type: "accepted";
      readonly scope: DeskScope;
      readonly prompt: Prompt;
      readonly intent: AskDesk["intent"];
      readonly budgetDue: number;
      readonly liveWindowMs: number;
      readonly checksEnabled: boolean;
    }
  | ({
      readonly type: "briefing_ready";
      readonly needsInterpretation: boolean;
      readonly requestsLiveCheck: boolean;
      readonly reviewedThrough?: number;
    } & SummaryFacts)
  | { readonly type: "briefing_failed" | "admitted" | "runtime_unavailable" | "interpretation_failed" }
  | { readonly type: "batch_committed"; readonly recipients: readonly Request[] }
  | { readonly type: "batch_refused" }
  | { readonly type: "message_committed"; readonly message: Message }
  | { readonly type: "delivery_failed"; readonly requestRef: string; readonly reason: "bounced" | "refused" }
  | { readonly type: "redirected"; readonly requestRef: string; readonly successor?: Destination }
  | {
      readonly type: "interpretation_ready";
      readonly output: unknown;
      readonly draft?: { readonly basis: DraftBasis; readonly output: unknown };
    }
  | { readonly type: "all_recipients_terminal" | "live_window_elapsed" | "budget_elapsed" | "cancelled" | "grant_lost" }
);

export type DeskEffect =
  | { readonly type: "publish_progress"; readonly at: number; readonly summary: DeskSummary }
  | { readonly type: "publish_result"; readonly result: DeskResult }
  | { readonly type: "request_admission" | "compose_final" | "release" };

const transitions: Record<DeskState["tag"], readonly DeskEvent["type"][]> = {
  new: ["accepted"],
  briefing: ["briefing_ready", "briefing_failed", "runtime_unavailable", "budget_elapsed"],
  requesting: ["admitted", "runtime_unavailable", "budget_elapsed"],
  composing_initial: [
    "interpretation_ready",
    "interpretation_failed",
    "runtime_unavailable",
    "budget_elapsed",
    "batch_committed",
    "batch_refused",
  ],
  waiting: [
    "message_committed",
    "delivery_failed",
    "redirected",
    "live_window_elapsed",
    "all_recipients_terminal",
    "runtime_unavailable",
  ],
  composing_final: [
    "interpretation_ready",
    "interpretation_failed",
    "runtime_unavailable",
    "budget_elapsed",
    "batch_committed",
    "batch_refused",
  ],
  answered: [],
  unavailable: [],
  cancelled: [],
};

const next = (state: DeskState, effects: readonly DeskEffect[] = []) => ok({ state, effects });
const reject = (state: DeskState, event: DeskEvent) => err({ rejected: "invalid_transition" as const, state, event });

function time(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

function terminal(result: DeskResult) {
  const tag = result.checkState === "unavailable" ? "unavailable" : "answered";
  return next({ tag, result }, [{ type: "publish_result", result }, { type: "release" }]);
}

function availableStatus(recipients: readonly Recipient[]): Message[] {
  return recipients.flatMap(({ outcome }) => (outcome?.type === "replied" ? [outcome.message] : []));
}

function finish(
  summary?: DeskSummary,
  recipients: readonly Recipient[] = [],
  interpretation?: { readonly claims: readonly DeskClaim[]; readonly draft?: ValidatedDraft },
  reason: NonNullable<DeskResult["reason"]> = "facts_unavailable",
) {
  const replies = availableStatus(recipients);
  const claims = interpretation?.claims ?? replies.flatMap((message) => statusClaim(message) ?? []);
  const available = summary?.checkState === "stored_only" || replies.length > 0 || interpretation?.draft !== undefined;
  const checkState = !available
    ? "unavailable"
    : recipients.length === 0
      ? "stored_only"
      : replies.length === recipients.length
        ? "current"
        : "partial";
  return terminal({
    checkState,
    ...(available ? {} : { reason }),
    ...(summary === undefined ? {} : { summary }),
    pendingRunIds: recipients.filter(({ outcome }) => outcome === undefined).map(({ runId }) => runId),
    missing: recipients.flatMap(({ outcome, runId }) =>
      outcome?.type === "missing" ? [{ runId, reason: outcome.reason }] : [],
    ),
    replies,
    claims: available ? claims : [],
    ...(interpretation?.draft === undefined ? {} : { draft: interpretation.draft }),
  });
}

function validDestination(destination: Destination): boolean {
  return validateAssignmentId(destination.assignmentId) && validateRunId(destination.runId);
}

function validBatch(recipients: readonly Request[]): boolean {
  return (
    recipients.length > 0 &&
    recipients.every(
      (recipient) =>
        validDestination(recipient) && validateId(recipient.requestRef) && validateId(recipient.correlationId),
    ) &&
    new Set(recipients.map(({ requestRef }) => requestRef)).size === recipients.length &&
    new Set(recipients.map(({ runId }) => runId)).size === recipients.length &&
    new Set(recipients.map(({ assignmentId }) => assignmentId)).size === recipients.length
  );
}

function recordRecipient(
  state: Waiting,
  event: Extract<DeskEvent, { type: "message_committed" | "delivery_failed" | "redirected" }>,
) {
  const at = event.at;
  const requestRef = event.type === "message_committed" ? event.message.replyTo : event.requestRef;
  const target = state.recipients.find((recipient) => recipient.requestRef === requestRef);
  if (target === undefined || target.outcome !== undefined) return reject(state, event);

  let updated: Recipient;
  switch (event.type) {
    case "message_committed": {
      const { message } = event;
      if (
        !scopedMessage(state.scope, message) ||
        message.from.kind !== "run" ||
        message.from.actorId !== target.runId ||
        message.identity.variant !== "turn" ||
        message.identity.requestIdentity.logicalTurn.assignmentId !== target.assignmentId ||
        message.correlationId !== target.correlationId ||
        state.recipients.some(
          ({ outcome }) => outcome?.type === "replied" && outcome.message.messageId === message.messageId,
        )
      )
        return reject(state, event);
      if (message.kind === "ack") return next({ ...state, at });
      if (statusClaim(message) === undefined) return reject(state, event);
      updated = { ...target, outcome: { type: "replied", at, message } };
      break;
    }
    case "delivery_failed":
      updated = { ...target, outcome: { type: "missing", at, reason: event.reason } };
      break;
    case "redirected": {
      const { successor } = event;
      if (successor !== undefined && !validDestination(successor)) return reject(state, event);
      // A replacement may retain the assignment but must be a new run. Do not
      // bind another recipient's assignment or follow a run twice.
      const seen =
        successor !== undefined &&
        state.recipients.some((recipient) =>
          recipient.visited.some(
            (prior) =>
              prior.runId === successor.runId ||
              (recipient !== target && prior.assignmentId === successor.assignmentId),
          ),
        );
      updated =
        successor === undefined || seen
          ? { ...target, outcome: { type: "missing", at, reason: "redirect_unavailable" } }
          : { ...target, ...successor, visited: [...target.visited, successor] };
      break;
    }
  }

  return next({
    ...state,
    at,
    recipients: state.recipients.map((recipient) => (recipient === target ? updated : recipient)),
  });
}

function resume(state: Waiting, event: DeskEvent) {
  const allTerminal = state.recipients.every(({ outcome }) => outcome !== undefined);
  if (event.type === "all_recipients_terminal" ? !allTerminal : event.at < state.liveDue) {
    return reject(state, event);
  }
  const lastTerminalAt = state.recipients.reduce((last, { outcome }) => Math.max(last, outcome?.at ?? 0), 0);
  const resumeAt = allTerminal ? Math.min(lastTerminalAt, state.liveDue) : state.liveDue;
  const budgetDue = resumeAt + state.remaining;
  if (!time(budgetDue) || event.at >= budgetDue) return finish(state.summary, state.recipients);
  const { remaining, liveDue, ...frozen } = state;
  return next({ ...frozen, tag: "composing_final", at: event.at, budgetDue }, [{ type: "compose_final" }]);
}

type Apply = Transition<DeskState, DeskEvent, DeskEffect, "invalid_transition">;

/** Apply one serialized event. The caller supplies the fresh disclosure verdict. */
export function deskTransition(state: DeskState, event: DeskEvent, canDisclose: boolean): ReturnType<Apply> {
  const { at, type } = event;
  if (!time(at) || state.tag === "cancelled" || "result" in state) {
    return reject(state, event);
  }
  if (state.tag === "new") {
    if (
      type !== "accepted" ||
      canDisclose !== true ||
      !validScope(event.scope) ||
      !validateDeskBody(event.prompt) ||
      event.prompt.variant !== "prompt" ||
      !validateAskDesk({ text: event.prompt.text, intent: event.intent }) ||
      !time(event.budgetDue) ||
      event.budgetDue <= at ||
      !time(event.liveWindowMs) ||
      event.liveWindowMs === 0
    )
      return reject(state, event);
    const { scope, prompt, intent, budgetDue, liveWindowMs, checksEnabled } = event;
    return next({ tag: "briefing", at, scope, prompt, intent, budgetDue, liveWindowMs, checksEnabled });
  }
  if (canDisclose !== true || type === "cancelled" || type === "grant_lost") {
    return next({ tag: "cancelled" }, [{ type: "release" }]);
  }
  if (at < state.at || !transitions[state.tag].includes(type)) return reject(state, event);

  if (state.tag === "waiting") {
    if (type === "live_window_elapsed" || type === "all_recipients_terminal") return resume(state, event);
    if (at >= state.liveDue) return reject(state, event);
    if (type === "runtime_unavailable") return finish(state.summary, state.recipients);
    if (type === "message_committed" || type === "delivery_failed" || type === "redirected") {
      return recordRecipient(state, event);
    }
    return reject(state, event);
  }

  const summary = "summary" in state ? state.summary : undefined;
  const recipients = state.tag === "composing_final" ? state.recipients : [];
  if (type === "budget_elapsed") {
    return at >= state.budgetDue ? finish(summary, recipients) : reject(state, event);
  }
  if (at >= state.budgetDue) {
    return type === "batch_committed" ? finish(summary, recipients) : reject(state, event);
  }

  switch (type) {
    case "briefing_failed":
      return finish(undefined, [], undefined, "briefing_unavailable");
    case "briefing_ready": {
      const { status, context, history, reviewedThrough } = event;
      const facts = {
        ...(status === undefined ? {} : { status }),
        ...(context === undefined ? {} : { context }),
        ...(history === undefined ? {} : { history }),
      };
      const built = buildDeskSummary(state.scope, facts);
      if (!built.ok || (reviewedThrough !== undefined && !time(reviewedThrough))) {
        return finish(undefined, [], undefined, "briefing_unavailable");
      }
      if (
        built.value.checkState === "stored_only" &&
        state.intent !== "draft_steer" &&
        !event.needsInterpretation &&
        !(event.requestsLiveCheck && state.checksEnabled)
      )
        return finish(built.value);
      const effects: DeskEffect[] = [{ type: "request_admission" }];
      if (built.value.checkState === "stored_only")
        effects.unshift({ type: "publish_progress", at, summary: built.value });
      return next(
        {
          ...state,
          tag: "requesting",
          at,
          facts,
          summary: built.value,
          ...(reviewedThrough === undefined ? {} : { reviewedThrough }),
        },
        effects,
      );
    }
    case "admitted":
      return state.tag === "requesting" ? next({ ...state, tag: "composing_initial", at }) : reject(state, event);
    case "runtime_unavailable":
    case "interpretation_failed":
    case "batch_refused":
      return finish(summary, recipients);
    case "batch_committed": {
      if (state.tag !== "composing_initial" || state.checksEnabled !== true || event.recipients.length === 0) {
        return finish(summary, recipients);
      }
      const liveDue = at + state.liveWindowMs;
      if (!validBatch(event.recipients) || !time(liveDue)) return finish(summary);
      return next({
        ...state,
        tag: "waiting",
        at,
        liveDue,
        remaining: state.budgetDue - at,
        recipients: event.recipients.map((recipient) => ({ ...recipient, visited: [recipient] })),
      });
    }
    case "interpretation_ready": {
      if (state.tag !== "composing_initial" && state.tag !== "composing_final") return reject(state, event);
      const claims = validateInterpretation(
        state.scope,
        state.facts.context,
        availableStatus(recipients),
        event.output,
      );
      if (!claims.ok) return finish(summary, recipients);
      if (event.draft === undefined) return finish(summary, recipients, { claims: claims.value });
      const { basis, output } = event.draft;
      if (
        state.intent !== "draft_steer" ||
        basis.citation.citationId !== state.prompt.citationRef ||
        basis.citation.text !== state.prompt.text ||
        basis.baseRevision !== state.facts.context?.asOfRevision ||
        basis.reviewedThrough !== state.reviewedThrough
      ) {
        return finish(summary, recipients);
      }
      const draft = validateDraft(state.scope, basis, output);
      return draft.ok
        ? finish(summary, recipients, { claims: claims.value, draft: draft.value })
        : finish(summary, recipients);
    }
    default:
      return reject(state, event);
  }
}
