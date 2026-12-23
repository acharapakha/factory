// One authenticated owner per binding. Only the caller knows whether the approval is still open.
export type ChallengeId = string;

/** Evidence for exactly one challenge and the approval contents the owner confirmed. */
export type StepUpRef = {
  readonly challengeId: ChallengeId;
  readonly approvalId: string;
  readonly aggregateDigest: string;
} & (
  | { readonly method: "totp"; readonly timeStep: number }
  | { readonly method: "recovery" }
  /** Confirmed without a code. It proves the login, not that a person answered. */
  | { readonly method: "yes" }
);

/** A wrong digest, a replay and a wrong answer are indistinguishable. Only the call that locks signals a notice. */
export type StepUpError =
  | { readonly kind: "invalid_input" }
  | { readonly kind: "invalid_code"; readonly attemptsLeft: number }
  | { readonly kind: "challenge_closed" }
  | { readonly kind: "challenge_expired" }
  | { readonly kind: "locked"; readonly lockedUntil: number; readonly notifyOwner: boolean }
  | { readonly kind: "unavailable" };

/** The same shape as kernel's Result. Ports have no runtime dependencies. */
export type StepUpResult<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: StepUpError };

export interface StepUpCapabilities {
  readonly port: "step-up";
  readonly connector: string;
}

export type StepUpHealth = { readonly status: "ok" } | { readonly status: "unavailable"; readonly reason: string };

export interface StepUp {
  capabilities(): StepUpCapabilities;
  health(): Promise<StepUpHealth>;
  /** A locked owner cannot start a new challenge. One of the same session for the same approval replaces the older one. */
  challenge(approvalId: string, aggregateDigest: string, session?: string): Promise<StepUpResult<ChallengeId>>;
  /** A successful answer consumes the challenge and its one-time credential atomically. */
  verify(challengeId: ChallengeId, code: string, expectedDigest: string): Promise<StepUpResult<StepUpRef>>;
}
