// The connector has already spent the credential or counted the failure when this machine runs.
import type { ApprovalScope } from "@acharapakha/factory-contracts";
import { err, type Instant, ok, type Transition } from "@acharapakha/factory-contracts/kernel";
import { isInstant, isRecord, isText, isWithin } from "./input.ts";
import { type Builder, bind } from "./machine.ts";
import {
  type EventOf,
  type FromOf,
  type StepUpChallengeGuard,
  type StepUpChallengeTransitionId,
  stepUpChallengeStep,
  type ToOf,
} from "./machines/step_up_challenge.generated.ts";

export const STEP_UP_TTL_MS = 5 * 60_000;

interface Binding {
  readonly challengeId: string;
  readonly approvalId: string;
  readonly aggregateDigest: string;
}

export interface StepUpChallenge extends Binding {
  readonly issuedAt: Instant;
  readonly expiresAt: Instant;
}

// Structural counterparts of the step-up port's two verification outcomes.
export type StepUpRef = Binding &
  ({ readonly method: "totp"; readonly timeStep: number } | { readonly method: "recovery" | "yes" });
export type StepUpError =
  | { readonly kind: "invalid_input" | "challenge_closed" | "challenge_expired" | "unavailable" }
  | { readonly kind: "invalid_code"; readonly attemptsLeft: number }
  | { readonly kind: "locked"; readonly lockedUntil: number; readonly notifyOwner: boolean };

export type StepUpState =
  | { readonly tag: "issued"; readonly challenge: StepUpChallenge }
  | {
      readonly tag: "verified";
      readonly challenge: StepUpChallenge;
      readonly proof: StepUpRef;
      readonly verifiedAt: Instant;
    }
  | { readonly tag: "expired"; readonly challenge: StepUpChallenge }
  | { readonly tag: "cancelled"; readonly challenge: StepUpChallenge };

type ScopeKind = ApprovalScope["kind"] | "project_change";

export type StepUpEvent =
  /** The caller names the scope only when it permits a plain yes. */
  | {
      readonly type: "proof_received";
      readonly proof: StepUpRef;
      readonly at: Instant;
      readonly scopeKind?: ScopeKind | undefined;
    }
  /** Deliver a locked result to every issued challenge for this owner. Only the connector signals the notice. */
  | { readonly type: "verification_failed"; readonly error: StepUpError }
  | { readonly type: "ttl_elapsed" }
  | { readonly type: "approval_closed" };

export type StepUpRejection =
  "challenge_closed" | "challenge_expired" | "invalid_input" | "invalid_code" | "unavailable" | "invalid_transition";

export function issueChallenge(input: Omit<StepUpChallenge, "expiresAt">): StepUpState {
  const { challengeId, approvalId, aggregateDigest, issuedAt } = input;
  if (!isInstant(issuedAt)) throw new RangeError("invalid challenge issue time");
  const challenge = { challengeId, approvalId, aggregateDigest, issuedAt, expiresAt: issuedAt + STEP_UP_TTL_MS };
  if (!validChallenge(challenge)) throw new RangeError("invalid challenge binding or lifetime");
  return { tag: "issued", challenge };
}

function validChallenge(c: Binding & { issuedAt: number; expiresAt: number }): c is StepUpChallenge {
  return (
    isRecord(c) &&
    [c.challengeId, c.approvalId, c.aggregateDigest].every(isText) &&
    isInstant(c.issuedAt) &&
    isInstant(c.expiresAt) &&
    c.issuedAt < c.expiresAt &&
    c.expiresAt - c.issuedAt <= STEP_UP_TTL_MS
  );
}

/** The one place that says which proof counts. */
function matches(c: StepUpChallenge, proof: StepUpRef, scopeKind?: ScopeKind): boolean {
  return (
    isRecord(proof) &&
    proof.challengeId === c.challengeId &&
    proof.approvalId === c.approvalId &&
    proof.aggregateDigest === c.aggregateDigest &&
    (((proof.method === "recovery" ||
      (proof.method === "yes" && (scopeKind === "gate" || scopeKind === "project_change"))) &&
      !("timeStep" in proof)) ||
      (proof.method === "totp" && isWithin(proof.timeStep, 0, Number.MAX_SAFE_INTEGER)))
  );
}

/** Recheck persisted evidence against its original challenge and the time of use. */
export function isVerifiedAt(
  state: StepUpState | undefined,
  now: Instant | undefined,
  scopeKind?: "project_change",
): state is Extract<StepUpState, { tag: "verified" }> {
  return (
    state?.tag === "verified" &&
    validChallenge(state.challenge) &&
    matches(state.challenge, state.proof, scopeKind) &&
    isInstant(state.verifiedAt) &&
    isInstant(now) &&
    state.challenge.issuedAt <= state.verifiedAt &&
    state.verifiedAt <= now &&
    now < state.challenge.expiresAt
  );
}

type Id = StepUpChallengeTransitionId;
type Build<K extends Id> = Builder<StepUpState, StepUpEvent, never, FromOf<K>, EventOf<K>, ToOf<K>>;

const guards: Readonly<Record<StepUpChallengeGuard, (state: StepUpState, event: StepUpEvent) => boolean>> = {
  proof_matches: (s, e) => e.type === "proof_received" && matches(s.challenge, e.proof, e.scopeKind),
  owner_locked_or_challenge_closed: (_, e) =>
    e.type === "verification_failed" && (e.error?.kind === "locked" || e.error?.kind === "challenge_closed"),
  challenge_expired: (_, e) => e.type === "verification_failed" && e.error?.kind === "challenge_expired",
};

const build: { readonly [K in Id]: Build<K> } = {
  "issued.proof_received.verified": ({ challenge }, { proof, at }) => ({
    state: { tag: "verified", challenge, proof, verifiedAt: at },
    effects: [],
  }),
  "issued.verification_failed.cancelled": ({ challenge }) => ({ state: { tag: "cancelled", challenge }, effects: [] }),
  "issued.verification_failed.expired": ({ challenge }) => ({ state: { tag: "expired", challenge }, effects: [] }),
  "issued.ttl_elapsed.expired": ({ challenge }) => ({ state: { tag: "expired", challenge }, effects: [] }),
  "issued.approval_closed.cancelled": ({ challenge }) => ({ state: { tag: "cancelled", challenge }, effects: [] }),
};

const fire = bind(stepUpChallengeStep, guards, build);

export const stepUpTransition: Transition<StepUpState, StepUpEvent, never, StepUpRejection> = (state, event) => {
  if (state.tag !== "issued" && (event.type === "proof_received" || event.type === "verification_failed"))
    return err({ rejected: "challenge_closed", state, event });
  if (event.type === "proof_received") {
    const { at, proof, scopeKind } = event;
    if (!validChallenge(state.challenge) || !isInstant(at) || at < state.challenge.issuedAt)
      return err({ rejected: "invalid_input", state, event });
    if (at >= state.challenge.expiresAt) return err({ rejected: "challenge_expired", state, event });
    const next = fire(state, { type: "proof_received", proof, at, scopeKind });
    return next === null ? err({ rejected: "invalid_input", state, event }) : ok(next);
  }
  const next = fire(state, event);
  if (next !== null) return ok(next);
  if (event.type === "verification_failed") {
    const kind = event.error?.kind;
    return err({ rejected: kind === "invalid_code" || kind === "unavailable" ? kind : "invalid_input", state, event });
  }
  return err({ rejected: "invalid_transition", state, event });
};
