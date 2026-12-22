import type { Id } from "@acharapakha/factory-contracts";
import { validateId } from "@acharapakha/factory-contracts";
import type { Result, Transition } from "@acharapakha/factory-contracts/kernel";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import type { InvalidTransition } from "./machine.ts";
import { next, reject } from "./machine.ts";
import type { SteerComplianceTag } from "./machines/steer_compliance.generated.ts";
import { steerComplianceStep } from "./machines/steer_compliance.generated.ts";
import type { SteerPublicationTag } from "./machines/steer_publication.generated.ts";
import { steerPublicationStep } from "./machines/steer_publication.generated.ts";

export interface SteerReview {
  readonly baseRevision: Id;
  readonly reviewedThrough: number;
}

export interface SteerHistory {
  readonly initialRevision: Id;
  readonly pipelineSequence: number;
  readonly steers: readonly { readonly revision: Id; readonly sequence: number }[];
  readonly knownSequences: readonly number[];
}

function sequence(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

/** Read the reviewed target's history under the item publication lock. */
export function evaluateSteerConflict(
  route: "direct" | "relay",
  review: SteerReview | undefined,
  history: SteerHistory,
): Result<"current" | "held_stale", "invalid_request" | "stale_revision"> {
  if (
    (route !== "direct" && route !== "relay") ||
    !review ||
    !validateId(review.baseRevision) ||
    !validateId(history.initialRevision) ||
    !sequence(review.reviewedThrough) ||
    !sequence(history.pipelineSequence) ||
    review.reviewedThrough > history.pipelineSequence ||
    (review.reviewedThrough !== 0 && !history.knownSequences.includes(review.reviewedThrough))
  )
    return err("invalid_request");

  let latest = 0;
  let reviewedSequence = 0;
  let reviewedRevision = history.initialRevision;
  const sequences = new Set<number>();
  const revisions = new Set([history.initialRevision]);
  for (const steer of history.steers) {
    if (
      !validateId(steer.revision) ||
      !sequence(steer.sequence) ||
      steer.sequence === 0 ||
      steer.sequence > history.pipelineSequence ||
      sequences.has(steer.sequence) ||
      revisions.has(steer.revision)
    )
      return err("invalid_request");
    sequences.add(steer.sequence);
    revisions.add(steer.revision);
    latest = Math.max(latest, steer.sequence);
    if (steer.sequence <= review.reviewedThrough && steer.sequence > reviewedSequence) {
      reviewedSequence = steer.sequence;
      reviewedRevision = steer.revision;
    }
  }
  if (!revisions.has(review.baseRevision)) return err("invalid_request");
  if (reviewedRevision !== review.baseRevision || latest > review.reviewedThrough) {
    return route === "relay" ? ok("held_stale") : err("stale_revision");
  }
  return ok("current");
}

export interface SteerPublicationState {
  readonly tag: SteerPublicationTag;
  readonly text: string;
  readonly targetRef: Id;
  readonly citationRef: Id;
  readonly confirmationRef?: Id;
  readonly review?: SteerReview;
  readonly revision?: Id;
  readonly messageId?: Id;
}

type ReviewContext = { readonly review?: SteerReview; readonly history: SteerHistory };
export type SteerPublicationEvent =
  | ({ readonly type: "stale_relay_detected" } & ReviewContext)
  | ({
      readonly type: "owner_confirm";
      readonly route: "direct" | "relay";
      readonly ownerAuthorized: boolean;
      readonly revision: Id;
      readonly text: string;
      readonly targetRef: Id;
      readonly citationRef: Id;
      readonly conflictsResolved: boolean;
    } & ReviewContext)
  | { readonly type: "owner_discard"; readonly ownerAuthorized: boolean; readonly citationRef: Id }
  | { readonly type: "post"; readonly messageId: Id; readonly history: SteerHistory };

export const steerPublicationTransition: Transition<
  SteerPublicationState,
  SteerPublicationEvent,
  never,
  InvalidTransition
> = (state, event) => {
  const edge = steerPublicationStep(state.tag, event.type, () => false);
  if (
    !edge ||
    !validateId(state.targetRef) ||
    !validateId(state.citationRef) ||
    typeof state.text !== "string" ||
    state.text.trim().length === 0 ||
    state.text.length > 65_536
  )
    return reject(state, event);
  switch (event.type) {
    case "owner_confirm": {
      if (
        event.ownerAuthorized !== true ||
        event.conflictsResolved !== true ||
        state.text !== event.text ||
        state.targetRef !== event.targetRef ||
        !validateId(event.citationRef) ||
        !validateId(event.revision) ||
        !event.review ||
        (state.tag === "held_stale" && event.route !== "relay")
      )
        break;
      const verdict = evaluateSteerConflict(event.route, event.review, event.history);
      if (verdict.ok && verdict.value === "current")
        return next({
          ...state,
          tag: edge.to,
          review: event.review,
          revision: event.revision,
          confirmationRef: event.citationRef,
        });
      break;
    }
    case "stale_relay_detected": {
      const verdict = evaluateSteerConflict("relay", event.review, event.history);
      if (verdict.ok && verdict.value === "held_stale") return next({ ...state, tag: edge.to });
      break;
    }
    case "owner_discard":
      if (event.ownerAuthorized === true && validateId(event.citationRef))
        return next({ ...state, tag: edge.to, confirmationRef: event.citationRef });
      break;
    case "post":
      if (
        validateId(event.messageId) &&
        validateId(state.confirmationRef) &&
        validateId(state.revision) &&
        evaluateSteerConflict("direct", state.review, event.history).ok
      )
        return next({ ...state, tag: edge.to, messageId: event.messageId });
      break;
  }
  return reject(state, event);
};

export interface SteerComplianceState {
  readonly tag: SteerComplianceTag;
  readonly steerId: Id;
  readonly evidenceRefs?: readonly Id[];
  readonly supersedingSteerId?: Id;
}

export type SteerComplianceEvent =
  | { readonly type: "verified_compliant"; readonly evidenceRefs: readonly Id[] }
  | {
      readonly type: "violation_found";
      readonly evidenceRefs: readonly Id[];
      readonly response: "pause_and_ask" | "urgent_stop";
      readonly repeated: boolean;
    }
  | {
      readonly type: "newer_contradicting_steer";
      readonly evidenceRefs: readonly Id[];
      readonly supersedingSteerId: Id;
    };

export type SteerComplianceEffect =
  | { readonly kind: "request_control"; readonly steerId: Id; readonly response: "pause_and_ask" | "urgent_stop" }
  | { readonly kind: "record_assessment_cause"; readonly steerId: Id };

export const steerComplianceTransition: Transition<
  SteerComplianceState,
  SteerComplianceEvent,
  SteerComplianceEffect,
  InvalidTransition
> = (state, event) => {
  const edge = steerComplianceStep(state.tag, event.type, () => false);
  if (
    !edge ||
    !validateId(state.steerId) ||
    !Array.isArray(event.evidenceRefs) ||
    !event.evidenceRefs.length ||
    !event.evidenceRefs.every(validateId)
  )
    return reject(state, event);
  const updated = { ...state, tag: edge.to, evidenceRefs: event.evidenceRefs };
  if (event.type === "newer_contradicting_steer") {
    return validateId(event.supersedingSteerId) && event.supersedingSteerId !== state.steerId
      ? next({ ...updated, supersedingSteerId: event.supersedingSteerId })
      : reject(state, event);
  }
  if (event.type === "violation_found") {
    if ((event.response !== "pause_and_ask" && event.response !== "urgent_stop") || typeof event.repeated !== "boolean")
      return reject(state, event);
    const effects: SteerComplianceEffect[] = [
      { kind: "request_control", steerId: state.steerId, response: event.response },
    ];
    if (event.repeated) effects.push({ kind: "record_assessment_cause", steerId: state.steerId });
    return next(updated, effects);
  }
  return next(updated);
};
