// Pure rate-limit budget guard and Linear rate-limit header parser.

import type { WorkSourceRateLimitSnapshot } from "@acharapakha/factory-ports/work-source";

export type RateLimitScope = "requests" | "complexity";

export type RateLimitState =
  | { readonly kind: "open"; readonly snapshot?: WorkSourceRateLimitSnapshot }
  | {
      readonly kind: "throttled";
      readonly resetAtMs: number;
      readonly scope: RateLimitScope;
      readonly snapshot?: WorkSourceRateLimitSnapshot;
    };

export type RateLimitEvent =
  | { readonly type: "check"; readonly nowMs: number }
  | {
      readonly type: "headers";
      readonly remaining: number;
      readonly resetAtMs: number;
      readonly scope: RateLimitScope;
      readonly nowMs: number;
      readonly snapshot?: WorkSourceRateLimitSnapshot;
    }
  | {
      readonly type: "rate_limited";
      readonly resetAtMs: number;
      readonly scope: RateLimitScope;
      readonly nowMs: number;
      readonly snapshot?: WorkSourceRateLimitSnapshot;
    };

export type RateLimitDecision =
  | { readonly allowed: true; readonly state: RateLimitState }
  | {
      readonly allowed: false;
      readonly state: RateLimitState;
      readonly retryAfterMs: number;
      readonly scope: RateLimitScope;
    };

export interface ParsedRateLimitHeaders {
  readonly snapshot?: WorkSourceRateLimitSnapshot;
  readonly exhausted?: { readonly scope: RateLimitScope; readonly resetAtMs: number };
  readonly latestResetAtMs?: number;
}

const MIN_THROTTLE_MS = 1_000;
const EPOCH_MS_THRESHOLD = 100_000_000_000;
const MAX_REQUESTS_REMAINING = 1_000_000;
const MAX_COMPLEXITY_REMAINING = 10_000_000;
const MAX_RESET_PAST_MS = 60_000;
const MAX_RESET_FUTURE_MS = 86_400_000;

export function initialRateLimitState(): RateLimitState {
  return { kind: "open" };
}

function mergeSnapshot(
  prev: WorkSourceRateLimitSnapshot | undefined,
  next: WorkSourceRateLimitSnapshot | undefined,
): WorkSourceRateLimitSnapshot | undefined {
  if (next === undefined) return prev;
  if (prev === undefined) return next;
  return { ...prev, ...next };
}

function openState(snapshot?: WorkSourceRateLimitSnapshot): RateLimitState {
  return snapshot !== undefined ? { kind: "open", snapshot } : { kind: "open" };
}

function throttledState(
  resetAtMs: number,
  scope: RateLimitScope,
  snapshot?: WorkSourceRateLimitSnapshot,
): RateLimitState {
  return snapshot !== undefined
    ? { kind: "throttled", resetAtMs, scope, snapshot }
    : { kind: "throttled", resetAtMs, scope };
}

/** Pure transition function for the rate-limit budget guard. */
export function transitionRateLimitState(state: RateLimitState, event: RateLimitEvent): RateLimitDecision {
  switch (event.type) {
    case "check": {
      if (state.kind === "open") return { allowed: true, state };
      if (event.nowMs < state.resetAtMs) {
        return { allowed: false, state, retryAfterMs: state.resetAtMs - event.nowMs, scope: state.scope };
      }
      return { allowed: true, state: openState(state.snapshot) };
    }

    case "headers": {
      const snapshot = mergeSnapshot(state.snapshot, event.snapshot);
      if (state.kind === "throttled") {
        const resetAtMs = Math.max(state.resetAtMs, event.resetAtMs);
        const scope = event.resetAtMs > state.resetAtMs ? event.scope : state.scope;
        return {
          allowed: false,
          state: throttledState(resetAtMs, scope, snapshot),
          retryAfterMs: Math.max(0, resetAtMs - event.nowMs),
          scope,
        };
      }
      if (event.remaining === 0 && event.resetAtMs > event.nowMs) {
        return {
          allowed: false,
          state: throttledState(event.resetAtMs, event.scope, snapshot),
          retryAfterMs: event.resetAtMs - event.nowMs,
          scope: event.scope,
        };
      }
      return { allowed: true, state: openState(snapshot) };
    }

    case "rate_limited": {
      const snapshot = mergeSnapshot(state.snapshot, event.snapshot);
      const flooredReset = Math.max(event.resetAtMs, event.nowMs + MIN_THROTTLE_MS);
      const resetAtMs = state.kind === "throttled" ? Math.max(state.resetAtMs, flooredReset) : flooredReset;
      const scope = state.kind === "throttled" && state.resetAtMs >= flooredReset ? state.scope : event.scope;
      return {
        allowed: false,
        state: throttledState(resetAtMs, scope, snapshot),
        retryAfterMs: Math.max(MIN_THROTTLE_MS, resetAtMs - event.nowMs),
        scope,
      };
    }
  }
}

function parseNonNegativeInt(raw: string | undefined, max: number): number | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return undefined;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed <= max ? parsed : undefined;
}

function parseResetMs(raw: string | undefined, nowMs: number): number | undefined {
  const value = parseNonNegativeInt(raw, Number.MAX_SAFE_INTEGER);
  if (value === undefined || value === 0) return undefined;
  const ms = nowMs >= EPOCH_MS_THRESHOLD && value < EPOCH_MS_THRESHOLD ? value * 1_000 : value;
  return ms >= nowMs - MAX_RESET_PAST_MS && ms <= nowMs + MAX_RESET_FUTURE_MS ? ms : undefined;
}

function parseRetryAfterMs(raw: string | undefined, nowMs: number): number | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return undefined;
  const seconds = parseNonNegativeInt(trimmed, MAX_RESET_FUTURE_MS / 1_000);
  if (seconds !== undefined) return nowMs + seconds * 1_000;
  const dateMs = Date.parse(trimmed);
  return Number.isFinite(dateMs) && dateMs >= nowMs && dateMs <= nowMs + MAX_RESET_FUTURE_MS ? dateMs : undefined;
}

function getHeader(headers: Readonly<Record<string, string>>, name: string): string | undefined {
  const lower = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === lower) return value;
  }
  return undefined;
}

/** Parses Linear rate-limit and Retry-After headers, dropping malformed or out-of-range values. */
export function parseRateLimitHeaders(
  headers: Readonly<Record<string, string>>,
  nowMs: number,
): ParsedRateLimitHeaders {
  const requestsRemaining = parseNonNegativeInt(
    getHeader(headers, "x-ratelimit-requests-remaining"),
    MAX_REQUESTS_REMAINING,
  );
  const requestsResetAtMs = parseResetMs(getHeader(headers, "x-ratelimit-requests-reset"), nowMs);
  const complexityRemaining = parseNonNegativeInt(
    getHeader(headers, "x-ratelimit-complexity-remaining"),
    MAX_COMPLEXITY_REMAINING,
  );
  const complexityResetAtMs = parseResetMs(getHeader(headers, "x-ratelimit-complexity-reset"), nowMs);
  const retryAfterResetAtMs = parseRetryAfterMs(getHeader(headers, "retry-after"), nowMs);

  const snapshot: WorkSourceRateLimitSnapshot | undefined =
    requestsRemaining !== undefined ||
    requestsResetAtMs !== undefined ||
    complexityRemaining !== undefined ||
    complexityResetAtMs !== undefined
      ? {
          ...(requestsRemaining !== undefined ? { requestsRemaining } : {}),
          ...(requestsResetAtMs !== undefined ? { requestsResetAtMs } : {}),
          ...(complexityRemaining !== undefined ? { complexityRemaining } : {}),
          ...(complexityResetAtMs !== undefined ? { complexityResetAtMs } : {}),
        }
      : undefined;

  let exhausted: { readonly scope: RateLimitScope; readonly resetAtMs: number } | undefined;
  if (requestsRemaining === 0 && requestsResetAtMs !== undefined && requestsResetAtMs > nowMs) {
    exhausted = { scope: "requests", resetAtMs: requestsResetAtMs };
  }
  if (
    complexityRemaining === 0 &&
    complexityResetAtMs !== undefined &&
    complexityResetAtMs > nowMs &&
    (exhausted === undefined || complexityResetAtMs > exhausted.resetAtMs)
  ) {
    exhausted = { scope: "complexity", resetAtMs: complexityResetAtMs };
  }

  const resets = [requestsResetAtMs, complexityResetAtMs, retryAfterResetAtMs].filter(
    (v): v is number => v !== undefined,
  );
  const latestResetAtMs = resets.length > 0 ? Math.max(...resets) : undefined;

  return {
    ...(snapshot !== undefined ? { snapshot } : {}),
    ...(exhausted !== undefined ? { exhausted } : {}),
    ...(latestResetAtMs !== undefined ? { latestResetAtMs } : {}),
  };
}
