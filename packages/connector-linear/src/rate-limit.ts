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
/** Threshold distinguishing Unix epoch seconds (~1.7e9) from epoch milliseconds (~1.7e12). */
const EPOCH_MS_THRESHOLD = 100_000_000_000;

export function initialRateLimitState(): RateLimitState {
  return { kind: "open" };
}

function mergeSnapshot(
  prev: WorkSourceRateLimitSnapshot | undefined,
  next: WorkSourceRateLimitSnapshot | undefined,
): WorkSourceRateLimitSnapshot | undefined {
  if (next === undefined) return prev;
  if (prev === undefined) return next;
  const requestsRemaining = next.requestsRemaining ?? prev.requestsRemaining;
  const requestsResetAtMs = next.requestsResetAtMs ?? prev.requestsResetAtMs;
  const complexityRemaining = next.complexityRemaining ?? prev.complexityRemaining;
  const complexityResetAtMs = next.complexityResetAtMs ?? prev.complexityResetAtMs;
  return {
    ...(requestsRemaining !== undefined ? { requestsRemaining } : {}),
    ...(requestsResetAtMs !== undefined ? { requestsResetAtMs } : {}),
    ...(complexityRemaining !== undefined ? { complexityRemaining } : {}),
    ...(complexityResetAtMs !== undefined ? { complexityResetAtMs } : {}),
  };
}

/** Pure transition function for the rate-limit budget guard. */
export function transitionRateLimitState(state: RateLimitState, event: RateLimitEvent): RateLimitDecision {
  switch (event.type) {
    case "check": {
      if (state.kind === "open") {
        return { allowed: true, state };
      }
      if (event.nowMs < state.resetAtMs) {
        return {
          allowed: false,
          state,
          retryAfterMs: state.resetAtMs - event.nowMs,
          scope: state.scope,
        };
      }
      const next: RateLimitState =
        state.snapshot !== undefined ? { kind: "open", snapshot: state.snapshot } : { kind: "open" };
      return { allowed: true, state: next };
    }

    case "headers": {
      const snapshot = mergeSnapshot(state.snapshot, event.snapshot);
      if (state.kind === "throttled") {
        const resetAtMs = Math.max(state.resetAtMs, event.resetAtMs);
        const next: RateLimitState = {
          kind: "throttled",
          resetAtMs,
          scope: event.resetAtMs > state.resetAtMs ? event.scope : state.scope,
          ...(snapshot !== undefined ? { snapshot } : {}),
        };
        const retryAfterMs = Math.max(0, resetAtMs - event.nowMs);
        return { allowed: false, state: next, retryAfterMs, scope: next.scope };
      }
      if (event.remaining === 0 && event.resetAtMs > event.nowMs) {
        const next: RateLimitState = {
          kind: "throttled",
          resetAtMs: event.resetAtMs,
          scope: event.scope,
          ...(snapshot !== undefined ? { snapshot } : {}),
        };
        return {
          allowed: false,
          state: next,
          retryAfterMs: event.resetAtMs - event.nowMs,
          scope: event.scope,
        };
      }
      const next: RateLimitState = snapshot !== undefined ? { kind: "open", snapshot } : { kind: "open" };
      return { allowed: true, state: next };
    }

    case "rate_limited": {
      const snapshot = mergeSnapshot(state.snapshot, event.snapshot);
      const flooredReset = Math.max(event.resetAtMs, event.nowMs + MIN_THROTTLE_MS);
      const resetAtMs = state.kind === "throttled" ? Math.max(state.resetAtMs, flooredReset) : flooredReset;
      const scope = state.kind === "throttled" && state.resetAtMs >= flooredReset ? state.scope : event.scope;
      const next: RateLimitState = {
        kind: "throttled",
        resetAtMs,
        scope,
        ...(snapshot !== undefined ? { snapshot } : {}),
      };
      return {
        allowed: false,
        state: next,
        retryAfterMs: Math.max(MIN_THROTTLE_MS, resetAtMs - event.nowMs),
        scope,
      };
    }
  }
}

function parseNonNegativeInt(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return undefined;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) ? parsed : undefined;
}

function parseResetMs(raw: string | undefined, nowMs: number): number | undefined {
  const value = parseNonNegativeInt(raw);
  if (value === undefined || value === 0) return undefined;
  return nowMs >= EPOCH_MS_THRESHOLD && value < EPOCH_MS_THRESHOLD ? value * 1_000 : value;
}

function getHeaderCaseInsensitive(headers: Readonly<Record<string, string>>, name: string): string | undefined {
  const lower = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === lower) return value;
  }
  return undefined;
}

/** Parses Linear request and complexity rate-limit headers without throwing on malformed input. */
export function parseRateLimitHeaders(
  headers: Readonly<Record<string, string>>,
  nowMs: number,
): ParsedRateLimitHeaders {
  const requestsRemaining = parseNonNegativeInt(getHeaderCaseInsensitive(headers, "x-ratelimit-requests-remaining"));
  const requestsResetAtMs = parseResetMs(getHeaderCaseInsensitive(headers, "x-ratelimit-requests-reset"), nowMs);
  const complexityRemaining = parseNonNegativeInt(
    getHeaderCaseInsensitive(headers, "x-ratelimit-complexity-remaining"),
  );
  const complexityResetAtMs = parseResetMs(getHeaderCaseInsensitive(headers, "x-ratelimit-complexity-reset"), nowMs);

  const hasAny =
    requestsRemaining !== undefined ||
    requestsResetAtMs !== undefined ||
    complexityRemaining !== undefined ||
    complexityResetAtMs !== undefined;

  const snapshot: WorkSourceRateLimitSnapshot | undefined = hasAny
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

  const latestResetAtMs =
    requestsResetAtMs !== undefined && complexityResetAtMs !== undefined
      ? Math.max(requestsResetAtMs, complexityResetAtMs)
      : (requestsResetAtMs ?? complexityResetAtMs);

  return {
    ...(snapshot !== undefined ? { snapshot } : {}),
    ...(exhausted !== undefined ? { exhausted } : {}),
    ...(latestResetAtMs !== undefined ? { latestResetAtMs } : {}),
  };
}
