// The step-up challenge as typed code. The table is generated from machines/step_up_challenge.machine.json; this
// file holds each state's data, the guards and what each transition builds. Verifying the one-time code itself (the
// TOTP window) and remembering used time steps belong to the step-up connector, which passes its findings in.

import { err, type Instant, ok, type Transition } from "@acharapakha/factory-kernel";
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

/** How long a challenge accepts a code. */
export const STEP_UP_TTL_MS = 5 * 60_000;
/** The failure that locks a challenge. */
export const STEP_UP_MAX_FAILURES = 5;
/** How long a locked challenge blocks a new one. */
export const STEP_UP_LOCK_MS = 15 * 60_000;

/** `ms` after `at`; a result past the safe integer range fails clearly rather than rounding. */
function later(at: Instant, ms: number): Instant {
  const t = at + ms;
  if (!isInstant(t)) throw new RangeError(`${at} + ${ms} is not a whole-millisecond instant`);
  return t;
}

/** One challenge, bound to one approval and the digest the owner is shown. */
export interface StepUpChallenge {
  readonly challengeId: string;
  readonly approvalId: string;
  readonly aggregateDigest: string;
  readonly issuedAt: Instant;
  readonly expiresAt: Instant;
}

export type StepUpState =
  | { readonly tag: "issued"; readonly challenge: StepUpChallenge; readonly failures: number }
  | {
      readonly tag: "verified";
      readonly challenge: StepUpChallenge;
      readonly timeStep: number;
      readonly verifiedAt: Instant;
    }
  | { readonly tag: "locked"; readonly challenge: StepUpChallenge; readonly lockedUntil: Instant }
  | { readonly tag: "expired"; readonly challenge: StepUpChallenge }
  | { readonly tag: "cancelled"; readonly challenge: StepUpChallenge };

export type StepUpEvent =
  | {
      readonly type: "code_submitted";
      readonly at: Instant;
      /** The connector found the code valid within one time step either side. */
      readonly codeValid: boolean;
      /** The time step the code matched. */
      readonly timeStep: number;
      /** That time step was already used by an earlier challenge. */
      readonly timeStepUsed: boolean;
      /** The digest the answer names; it must be the approval's. */
      readonly expectedDigest: string;
    }
  | { readonly type: "ttl_elapsed" }
  | { readonly type: "approval_closed" };

/** What the caller does after a transition; the domain does none of it. */
export type StepUpEffect =
  /** Mark `timeStep` used, then let the approval proceed with this challenge as its step-up proof. */
  | {
      readonly kind: "step_up_verified";
      readonly challengeId: string;
      readonly approvalId: string;
      readonly timeStep: number;
    }
  | { readonly kind: "notify_owner_locked"; readonly challengeId: string; readonly lockedUntil: Instant };

/**
 * `challenge_closed`: a code for a challenge already in a final state, recorded as late-answer evidence and applied
 * to nothing. `challenge_expired`: a code at or after the expiry, before the timer fired; nothing changes and no
 * attempt is spent. `invalid_input`: a code whose time is unreadable or before the challenge was issued, or a stored
 * challenge that cannot be read; nothing changes and no attempt is spent.
 */
export type StepUpRejection = "challenge_closed" | "challenge_expired" | "invalid_input" | "invalid_transition";

type Id = StepUpChallengeTransitionId;
type Build<K extends Id> = Builder<StepUpState, StepUpEvent, StepUpEffect, FromOf<K>, EventOf<K>, ToOf<K>>;

const guards: Readonly<Record<StepUpChallengeGuard, (state: StepUpState, event: StepUpEvent) => boolean>> = {
  code_valid_unused_digest_matches: (s, e) =>
    s.tag === "issued" &&
    e.type === "code_submitted" &&
    e.codeValid === true &&
    e.timeStepUsed === false &&
    isWithin(e.timeStep, 0, Number.MAX_SAFE_INTEGER) &&
    e.expectedDigest === s.challenge.aggregateDigest,
  attempts_left: (s, e) => s.tag === "issued" && e.type === "code_submitted" && s.failures + 1 < STEP_UP_MAX_FAILURES,
};

const build: { readonly [K in Id]: Build<K> } = {
  "issued.code_submitted.verified": ({ challenge }, { at, timeStep }) => ({
    state: { tag: "verified", challenge, timeStep, verifiedAt: at },
    effects: [
      { kind: "step_up_verified", challengeId: challenge.challengeId, approvalId: challenge.approvalId, timeStep },
    ],
  }),
  "issued.code_submitted.issued": ({ challenge, failures }) => ({
    state: { tag: "issued", challenge, failures: failures + 1 },
    effects: [],
  }),
  "issued.code_submitted.locked": ({ challenge }, { at }) => {
    const lockedUntil = later(at, STEP_UP_LOCK_MS);
    return {
      state: { tag: "locked", challenge, lockedUntil },
      effects: [{ kind: "notify_owner_locked", challengeId: challenge.challengeId, lockedUntil }],
    };
  },
  "issued.ttl_elapsed.expired": ({ challenge }) => ({ state: { tag: "expired", challenge }, effects: [] }),
  "issued.approval_closed.cancelled": ({ challenge }) => ({ state: { tag: "cancelled", challenge }, effects: [] }),
};

const fire = bind(stepUpChallengeStep, guards, build);

/** A new challenge for one approval, open for `STEP_UP_TTL_MS`. Throws when an id, the digest or the instant is missing. */
export function issueChallenge(input: Omit<StepUpChallenge, "expiresAt">): StepUpState {
  const { challengeId, approvalId, aggregateDigest, issuedAt } = input;
  if (![challengeId, approvalId, aggregateDigest].every(isText))
    throw new RangeError("a challenge needs its id, its approval and the digest it is bound to");
  if (!isInstant(issuedAt)) throw new RangeError(`${issuedAt} is not a whole-millisecond instant`);
  return {
    tag: "issued",
    challenge: { challengeId, approvalId, aggregateDigest, issuedAt, expiresAt: later(issuedAt, STEP_UP_TTL_MS) },
    failures: 0,
  };
}

/**
 * True while an earlier challenge for the same owner is locked: no new challenge may be issued before its
 * `lockedUntil`. A time that cannot be read keeps the lock. The caller passes the latest challenge it holds, or nothing.
 */
export function challengeBlocked(latest: StepUpState | undefined, now: Instant): boolean {
  if (latest?.tag !== "locked") return false;
  const lockedUntil = latest.lockedUntil;
  return !(isInstant(now) && isInstant(lockedUntil) && now >= lockedUntil);
}

/**
 * The one check of a stored challenge: its ids and digest are present, it lives no longer than `STEP_UP_TTL_MS`, and
 * its state's own data is what this machine writes. Anything else was not made here and proves nothing.
 */
export function isStored(state: StepUpState | undefined): state is StepUpState {
  if (!isRecord(state) || !isRecord(state.challenge)) return false;
  const { challengeId, approvalId, aggregateDigest, issuedAt, expiresAt } = state.challenge;
  if (![challengeId, approvalId, aggregateDigest].every(isText) || !isInstant(issuedAt) || !isInstant(expiresAt))
    return false;
  if (expiresAt <= issuedAt || expiresAt - issuedAt > STEP_UP_TTL_MS) return false;
  switch (state.tag) {
    case "issued":
      return isWithin(state.failures, 0, STEP_UP_MAX_FAILURES - 1);
    case "verified": {
      const { timeStep, verifiedAt } = state;
      return (
        isWithin(timeStep, 0, Number.MAX_SAFE_INTEGER) &&
        isInstant(verifiedAt) &&
        issuedAt <= verifiedAt &&
        verifiedAt < expiresAt
      );
    }
    case "locked":
      return isInstant(state.lockedUntil);
    case "expired":
    case "cancelled":
      return true;
    default:
      return false;
  }
}

/** The step-up challenge machine. */
export const stepUpTransition: Transition<StepUpState, StepUpEvent, StepUpEffect, StepUpRejection> = (state, event) => {
  if (event.type === "code_submitted") {
    if (state.tag !== "issued") return err({ rejected: "challenge_closed", state, event });
    const at = event.at;
    if (!isStored(state) || !isInstant(at) || at < state.challenge.issuedAt)
      return err({ rejected: "invalid_input", state, event });
    if (at >= state.challenge.expiresAt) return err({ rejected: "challenge_expired", state, event });
    const next = fire(state, {
      type: "code_submitted",
      at,
      codeValid: event.codeValid,
      timeStep: event.timeStep,
      timeStepUsed: event.timeStepUsed,
      expectedDigest: event.expectedDigest,
    });
    return next === null ? err({ rejected: "invalid_transition", state, event }) : ok(next);
  }
  const next = fire(state, event);
  return next === null ? err({ rejected: "invalid_transition", state, event }) : ok(next);
};
