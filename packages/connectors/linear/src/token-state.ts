// Pure OAuth2 app-actor token lifecycle state machine.
// Tracks token generations so concurrent 401 responses share one re-mint,
// mutations never auto-replay, and refresh failure kinds persist through cooldown.

export const TOKEN_REFRESH_LEAD_MS = 300_000;
const TOKEN_BACKOFF_MIN_MS = 1_000;
const TOKEN_BACKOFF_MAX_MS = 30_000;
const TOKEN_NON_RETRYABLE_BACKOFF_MS = 30_000;
const VALID_CREDENTIAL_PATTERN = /^[\x21-\x7e]{16,}$/;

/** Returns true when a credential is at least 16 visible ASCII characters safe for HTTP headers. */
export function isValidCredentialText(value: string): boolean {
  return VALID_CREDENTIAL_PATTERN.test(value);
}

export type TokenFailureKind = "unauthenticated" | "unavailable" | "timeout";

export type TokenState =
  | { readonly kind: "unauthenticated"; readonly generation: number }
  | { readonly kind: "fetching"; readonly generation: number; readonly previousFailures?: number }
  | { readonly kind: "valid"; readonly generation: number; readonly accessToken: string; readonly expiresAtMs: number }
  | { readonly kind: "refreshing"; readonly generation: number }
  | {
      readonly kind: "auth_failed";
      readonly generation: number;
      readonly errorKind: TokenFailureKind;
      readonly statusCode?: number | null;
      readonly reason: string;
      readonly retryAfterMs: number;
      readonly consecutiveFailures: number;
    };

export type TokenEvent =
  | { readonly type: "acquire"; readonly nowMs: number }
  | {
      readonly type: "token_received";
      readonly accessToken: string;
      readonly expiresAtMs: number;
      readonly nowMs: number;
    }
  | {
      readonly type: "unauthorized_401";
      readonly tokenGeneration: number;
      readonly nowMs: number;
      readonly isMutation: boolean;
      readonly alreadyRetried: boolean;
    }
  | {
      readonly type: "fetch_failed";
      readonly reason: string;
      readonly nowMs: number;
      readonly retryable: boolean;
      readonly errorKind?: TokenFailureKind;
      readonly statusCode?: number | null;
      readonly retryAfterAtMs?: number;
    };

export type TokenAction =
  | { readonly kind: "start_fetch"; readonly generation: number }
  | { readonly kind: "join_inflight" }
  | { readonly kind: "reuse"; readonly accessToken: string; readonly generation: number }
  | { readonly kind: "retry_with_current"; readonly accessToken: string; readonly generation: number }
  | { readonly kind: "retry_after_inflight" }
  | { readonly kind: "resolved"; readonly accessToken: string; readonly generation: number }
  | {
      readonly kind: "fail_waiters";
      readonly errorKind: TokenFailureKind;
      readonly statusCode?: number | null;
      readonly reason: string;
    }
  | { readonly kind: "return_unauthenticated"; readonly reason: string }
  | {
      readonly kind: "fast_fail";
      readonly errorKind: TokenFailureKind;
      readonly statusCode?: number | null;
      readonly retryAfterMs: number;
      readonly reason: string;
    };

export type TokenTransitionResult =
  | { readonly ok: true; readonly state: TokenState; readonly action: TokenAction }
  | {
      readonly ok: false;
      readonly kind: "invalid_state";
      readonly from: TokenState["kind"];
      readonly event: TokenEvent["type"];
    };

export function initialTokenState(): TokenState {
  return { kind: "unauthenticated", generation: 0 };
}

function boundedRetryableBackoffMs(consecutiveFailures: number): number {
  const shift = Math.min(Math.max(0, consecutiveFailures - 1), 10);
  return Math.min(TOKEN_BACKOFF_MAX_MS, TOKEN_BACKOFF_MIN_MS * 2 ** shift);
}

function ok(state: TokenState, action: TokenAction): TokenTransitionResult {
  return { ok: true, state, action };
}

function invalid(state: TokenState, event: TokenEvent): TokenTransitionResult {
  return { ok: false, kind: "invalid_state", from: state.kind, event: event.type };
}

function fastFailFrom(
  state: Extract<TokenState, { readonly kind: "auth_failed" }>,
  nowMs: number,
): TokenTransitionResult {
  return ok(state, {
    kind: "fast_fail",
    errorKind: state.errorKind,
    ...(state.statusCode !== undefined ? { statusCode: state.statusCode } : {}),
    retryAfterMs: state.retryAfterMs - nowMs,
    reason: state.reason,
  });
}

function startNextFetch(generation: number, previousFailures = 0): TokenTransitionResult {
  const nextState: TokenState =
    previousFailures > 0 ? { kind: "fetching", generation, previousFailures } : { kind: "fetching", generation };
  return ok(nextState, { kind: "start_fetch", generation });
}

/** Pure transition function for the OAuth2 app-actor token lifecycle. */
export function transitionTokenState(state: TokenState, event: TokenEvent): TokenTransitionResult {
  switch (event.type) {
    case "acquire": {
      if (state.kind === "unauthenticated") return startNextFetch(state.generation + 1);
      if (state.kind === "fetching" || state.kind === "refreshing") return ok(state, { kind: "join_inflight" });
      if (state.kind === "valid") {
        if (event.nowMs < state.expiresAtMs - TOKEN_REFRESH_LEAD_MS) {
          return ok(state, { kind: "reuse", accessToken: state.accessToken, generation: state.generation });
        }
        const generation = state.generation + 1;
        return ok({ kind: "refreshing", generation }, { kind: "start_fetch", generation });
      }
      return event.nowMs < state.retryAfterMs
        ? fastFailFrom(state, event.nowMs)
        : startNextFetch(state.generation + 1, state.consecutiveFailures);
    }

    case "token_received": {
      if (state.kind !== "fetching" && state.kind !== "refreshing") return invalid(state, event);
      if (
        !isValidCredentialText(event.accessToken) ||
        !Number.isFinite(event.expiresAtMs) ||
        event.expiresAtMs <= event.nowMs
      ) {
        const reason = "OAuth token response was invalid or already expired";
        return ok(
          {
            kind: "auth_failed",
            generation: state.generation,
            errorKind: "unauthenticated",
            reason,
            retryAfterMs: event.nowMs + TOKEN_NON_RETRYABLE_BACKOFF_MS,
            consecutiveFailures: 1,
          },
          { kind: "fail_waiters", errorKind: "unauthenticated", reason },
        );
      }
      return ok(
        {
          kind: "valid",
          generation: state.generation,
          accessToken: event.accessToken,
          expiresAtMs: event.expiresAtMs,
        },
        { kind: "resolved", accessToken: event.accessToken, generation: state.generation },
      );
    }

    case "fetch_failed": {
      if (state.kind !== "fetching" && state.kind !== "refreshing") return invalid(state, event);
      const consecutiveFailures = (state.kind === "fetching" ? (state.previousFailures ?? 0) : 0) + 1;
      const delayMs = event.retryable ? boundedRetryableBackoffMs(consecutiveFailures) : TOKEN_NON_RETRYABLE_BACKOFF_MS;
      const defaultRetryAtMs = event.nowMs + delayMs;
      const retryAfterMs =
        event.retryAfterAtMs !== undefined && Number.isFinite(event.retryAfterAtMs)
          ? Math.max(defaultRetryAtMs, event.retryAfterAtMs)
          : defaultRetryAtMs;
      const errorKind: TokenFailureKind = event.errorKind ?? (event.retryable ? "unavailable" : "unauthenticated");
      const status = event.statusCode !== undefined ? { statusCode: event.statusCode } : {};
      return ok(
        {
          kind: "auth_failed",
          generation: state.generation,
          errorKind,
          ...status,
          reason: event.reason,
          retryAfterMs,
          consecutiveFailures,
        },
        { kind: "fail_waiters", errorKind, ...status, reason: event.reason },
      );
    }

    case "unauthorized_401": {
      if (state.kind === "valid") {
        if (event.tokenGeneration < state.generation) {
          return !event.isMutation && !event.alreadyRetried
            ? ok(state, { kind: "retry_with_current", accessToken: state.accessToken, generation: state.generation })
            : ok(state, { kind: "return_unauthenticated", reason: "Linear API returned HTTP 401" });
        }
        if (event.tokenGeneration !== state.generation) return invalid(state, event);
        const nextGen = state.generation + 1;
        if (!event.isMutation && !event.alreadyRetried) {
          return ok({ kind: "refreshing", generation: nextGen }, { kind: "start_fetch", generation: nextGen });
        }
        if (event.isMutation) {
          return ok(
            { kind: "unauthenticated", generation: nextGen },
            { kind: "return_unauthenticated", reason: "Linear API rejected mutation with HTTP 401" },
          );
        }
        const reason = "Linear API rejected retried read with HTTP 401";
        return ok(
          {
            kind: "auth_failed",
            generation: nextGen,
            errorKind: "unauthenticated",
            reason,
            retryAfterMs: event.nowMs + TOKEN_NON_RETRYABLE_BACKOFF_MS,
            consecutiveFailures: 1,
          },
          { kind: "return_unauthenticated", reason },
        );
      }

      if (event.tokenGeneration >= state.generation) return invalid(state, event);
      if (event.isMutation || event.alreadyRetried) {
        return ok(state, { kind: "return_unauthenticated", reason: "Linear API returned HTTP 401" });
      }
      if (state.kind === "fetching" || state.kind === "refreshing") return ok(state, { kind: "retry_after_inflight" });
      if (state.kind === "unauthenticated") return startNextFetch(state.generation + 1);
      return event.nowMs < state.retryAfterMs
        ? fastFailFrom(state, event.nowMs)
        : startNextFetch(state.generation + 1, state.consecutiveFailures);
    }
  }
}

export interface GuardedRequestFlags {
  readonly isMutation: boolean;
}

export type DispatchAttemptOutcome<TResponse, TResult> =
  { readonly kind: "response"; readonly response: TResponse } | { readonly kind: "done"; readonly result: TResult };

export type Unauthorized401Decision<TResult> =
  { readonly retry: true } | { readonly retry: false; readonly result: TResult };

/**
 * Executes a request attempt and, on HTTP 401, consults the caller's 401 policy.
 * Snapshots `flags.isMutation` at entry so mutating request flags mid-flight can never replay a write.
 */
export async function dispatchWith401Policy<TResponse extends { readonly status: number }, TResult>(options: {
  readonly flags: GuardedRequestFlags;
  readonly send: (isMutation: boolean) => Promise<DispatchAttemptOutcome<TResponse, TResult>>;
  readonly on401: (
    response: TResponse,
    isMutation: boolean,
    alreadyRetried: boolean,
  ) => Promise<Unauthorized401Decision<TResult>>;
  readonly onResponse: (response: TResponse, isMutation: boolean) => TResult;
}): Promise<TResult> {
  const isMutation = Boolean(options.flags.isMutation);
  let alreadyRetried = false;

  while (true) {
    const outcome = await options.send(isMutation);
    if (outcome.kind === "done") return outcome.result;
    if (outcome.response.status !== 401) {
      return options.onResponse(outcome.response, isMutation);
    }
    const decision = await options.on401(outcome.response, isMutation, alreadyRetried);
    if (!decision.retry) return decision.result;
    alreadyRetried = true;
  }
}
