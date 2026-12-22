// Pure OAuth2 app-actor token lifecycle state machine.
// Tracks token generations so concurrent 401 responses never trigger thundering-herd re-mints
// and mutations never auto-replay.

/** Proactive re-mint lead time before token expiry (5 minutes). */
export const TOKEN_REFRESH_LEAD_MS = 300_000;
/** Minimum retryable backoff after a token fetch failure (1 second). */
export const TOKEN_BACKOFF_MIN_MS = 1_000;
/** Maximum retryable backoff after repeated token fetch failures (30 seconds). */
export const TOKEN_BACKOFF_MAX_MS = 30_000;
/** Cooldown after a non-retryable (400/401/403) token exchange failure (30 seconds). */
export const TOKEN_NON_RETRYABLE_BACKOFF_MS = 30_000;

export type TokenState =
  | { readonly kind: "unauthenticated"; readonly generation: number }
  | { readonly kind: "fetching"; readonly generation: number; readonly previousFailures?: number }
  | {
      readonly kind: "valid";
      readonly generation: number;
      readonly accessToken: string;
      readonly expiresAtMs: number;
    }
  | {
      readonly kind: "refreshing";
      readonly generation: number;
      readonly previousExpiresAtMs: number;
    }
  | {
      readonly kind: "auth_failed";
      readonly generation: number;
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
    };

export type TokenAction =
  | { readonly kind: "start_fetch"; readonly generation: number }
  | { readonly kind: "join_inflight" }
  | { readonly kind: "reuse"; readonly accessToken: string; readonly generation: number }
  | { readonly kind: "retry_with_current"; readonly accessToken: string; readonly generation: number }
  | { readonly kind: "retry_after_inflight" }
  | { readonly kind: "resolved"; readonly accessToken: string; readonly generation: number }
  | { readonly kind: "fail_waiters"; readonly errorKind: "unauthenticated" | "unavailable"; readonly reason: string }
  | { readonly kind: "return_unauthenticated"; readonly reason: string }
  | { readonly kind: "fast_fail"; readonly retryAfterMs: number; readonly reason: string };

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

function invalid(state: TokenState, event: TokenEvent): TokenTransitionResult {
  return { ok: false, kind: "invalid_state", from: state.kind, event: event.type };
}

/** Pure transition function for the OAuth2 app-actor token lifecycle. */
export function transitionTokenState(state: TokenState, event: TokenEvent): TokenTransitionResult {
  switch (event.type) {
    case "acquire": {
      if (state.kind === "unauthenticated") {
        const generation = state.generation + 1;
        return {
          ok: true,
          state: { kind: "fetching", generation },
          action: { kind: "start_fetch", generation },
        };
      }
      if (state.kind === "fetching" || state.kind === "refreshing") {
        return { ok: true, state, action: { kind: "join_inflight" } };
      }
      if (state.kind === "valid") {
        if (event.nowMs < state.expiresAtMs - TOKEN_REFRESH_LEAD_MS) {
          return {
            ok: true,
            state,
            action: { kind: "reuse", accessToken: state.accessToken, generation: state.generation },
          };
        }
        const generation = state.generation + 1;
        return {
          ok: true,
          state: { kind: "refreshing", generation, previousExpiresAtMs: state.expiresAtMs },
          action: { kind: "start_fetch", generation },
        };
      }
      // auth_failed
      if (event.nowMs < state.retryAfterMs) {
        return {
          ok: true,
          state,
          action: { kind: "fast_fail", retryAfterMs: state.retryAfterMs - event.nowMs, reason: state.reason },
        };
      }
      const generation = state.generation + 1;
      return {
        ok: true,
        state: {
          kind: "fetching",
          generation,
          ...(state.consecutiveFailures > 0 ? { previousFailures: state.consecutiveFailures } : {}),
        },
        action: { kind: "start_fetch", generation },
      };
    }

    case "token_received": {
      if (state.kind !== "fetching" && state.kind !== "refreshing") {
        return invalid(state, event);
      }
      if (event.accessToken.length === 0 || !Number.isFinite(event.expiresAtMs) || event.expiresAtMs <= event.nowMs) {
        const reason = "OAuth token response was empty or already expired";
        return {
          ok: true,
          state: {
            kind: "auth_failed",
            generation: state.generation,
            reason,
            retryAfterMs: event.nowMs + TOKEN_NON_RETRYABLE_BACKOFF_MS,
            consecutiveFailures: 1,
          },
          action: { kind: "fail_waiters", errorKind: "unauthenticated", reason },
        };
      }
      return {
        ok: true,
        state: {
          kind: "valid",
          generation: state.generation,
          accessToken: event.accessToken,
          expiresAtMs: event.expiresAtMs,
        },
        action: { kind: "resolved", accessToken: event.accessToken, generation: state.generation },
      };
    }

    case "fetch_failed": {
      if (state.kind !== "fetching" && state.kind !== "refreshing") {
        return invalid(state, event);
      }
      const prev = state.kind === "fetching" ? (state.previousFailures ?? 0) : 0;
      const consecutiveFailures = prev + 1;
      const delayMs = event.retryable ? boundedRetryableBackoffMs(consecutiveFailures) : TOKEN_NON_RETRYABLE_BACKOFF_MS;
      return {
        ok: true,
        state: {
          kind: "auth_failed",
          generation: state.generation,
          reason: event.reason,
          retryAfterMs: event.nowMs + delayMs,
          consecutiveFailures,
        },
        action: {
          kind: "fail_waiters",
          errorKind: event.retryable ? "unavailable" : "unauthenticated",
          reason: event.reason,
        },
      };
    }

    case "unauthorized_401": {
      if (state.kind === "valid") {
        if (event.tokenGeneration < state.generation) {
          if (!event.isMutation && !event.alreadyRetried) {
            return {
              ok: true,
              state,
              action: {
                kind: "retry_with_current",
                accessToken: state.accessToken,
                generation: state.generation,
              },
            };
          }
          return {
            ok: true,
            state,
            action: { kind: "return_unauthenticated", reason: "Linear API rejected request with 401" },
          };
        }
        if (event.tokenGeneration === state.generation) {
          const nextGen = state.generation + 1;
          if (!event.isMutation && !event.alreadyRetried) {
            return {
              ok: true,
              state: { kind: "refreshing", generation: nextGen, previousExpiresAtMs: state.expiresAtMs },
              action: { kind: "start_fetch", generation: nextGen },
            };
          }
          if (event.isMutation) {
            return {
              ok: true,
              state: { kind: "unauthenticated", generation: nextGen },
              action: { kind: "return_unauthenticated", reason: "Linear API rejected mutation with 401" },
            };
          }
          return {
            ok: true,
            state: {
              kind: "auth_failed",
              generation: nextGen,
              reason: "Linear API rejected retried read with 401",
              retryAfterMs: event.nowMs + TOKEN_NON_RETRYABLE_BACKOFF_MS,
              consecutiveFailures: 1,
            },
            action: { kind: "return_unauthenticated", reason: "Linear API rejected retried read with 401" },
          };
        }
        return invalid(state, event);
      }

      if (state.kind === "fetching" || state.kind === "refreshing") {
        if (event.tokenGeneration < state.generation) {
          if (!event.isMutation && !event.alreadyRetried) {
            return { ok: true, state, action: { kind: "retry_after_inflight" } };
          }
          return {
            ok: true,
            state,
            action: { kind: "return_unauthenticated", reason: "Linear API rejected request with 401" },
          };
        }
        return invalid(state, event);
      }

      if (state.kind === "unauthenticated" || state.kind === "auth_failed") {
        if (event.tokenGeneration < state.generation) {
          if (event.isMutation || event.alreadyRetried) {
            return {
              ok: true,
              state,
              action: { kind: "return_unauthenticated", reason: "Linear API rejected request with 401" },
            };
          }
          if (state.kind === "unauthenticated") {
            const nextGen = state.generation + 1;
            return {
              ok: true,
              state: { kind: "fetching", generation: nextGen },
              action: { kind: "start_fetch", generation: nextGen },
            };
          }
          return {
            ok: true,
            state,
            action: { kind: "return_unauthenticated", reason: state.reason },
          };
        }
        return invalid(state, event);
      }

      return invalid(state, event);
    }
  }
}
