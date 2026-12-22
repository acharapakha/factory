// Authenticated Linear GraphQL + OAuth2 client coordinating TokenState, RateLimitState,
// fixed-endpoint LinearTransport, SecretRedactor, and metadata-only WorkSourceObserver.

import type {
  WorkSourceError,
  WorkSourceObserver,
  WorkSourceRateLimitSnapshot,
  WorkSourceResult,
} from "@acharapakha/factory-ports/work-source";
import {
  initialRateLimitState,
  parseRateLimitHeaders,
  type RateLimitState,
  transitionRateLimitState,
} from "./rate-limit.ts";
import { createSecretRedactor, type LinearCredential, type SecretRedactor } from "./redactor.ts";
import { initialTokenState, type TokenState, transitionTokenState } from "./token-state.ts";
import {
  classifyGraphqlResponse,
  createFetchLinearTransport,
  DEFAULT_TIMEOUT_MS,
  isRecord,
  type LinearTransport,
  type LinearTransportResponse,
} from "./transport.ts";

export type LinearClock = () => number;

export interface LinearClientOptions {
  readonly instanceId: string;
  readonly clientId: string;
  readonly getClientSecret: () => Promise<LinearCredential>;
  readonly transport?: LinearTransport;
  readonly clock?: LinearClock;
  readonly timeoutMs?: number;
  readonly observer?: WorkSourceObserver;
  readonly redactor?: SecretRedactor;
}

export interface LinearGraphqlRequest {
  readonly operation: string;
  readonly query: string;
  readonly variables?: Readonly<Record<string, unknown>>;
  readonly isMutation: boolean;
}

export interface LinearGraphqlSuccess {
  readonly data: Record<string, unknown>;
  readonly rateLimit?: WorkSourceRateLimitSnapshot;
}

export interface LinearClient {
  execute(request: LinearGraphqlRequest): Promise<WorkSourceResult<LinearGraphqlSuccess>>;
  rateLimitSnapshot(): WorkSourceRateLimitSnapshot | undefined;
  readonly redactor: SecretRedactor;
}

type TokenAcquireResult =
  | { readonly ok: true; readonly accessToken: string; readonly generation: number }
  | { readonly ok: false; readonly error: WorkSourceError };

function isTimeoutError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return err.name === "TimeoutError" || err.name === "AbortError";
}

function errorMessage(err: unknown, redactor: SecretRedactor): string {
  const raw = err instanceof Error ? err.message : String(err);
  return redactor.redact(raw);
}

/** Creates an authenticated Linear GraphQL client with single-flight OAuth2 and rate-limit guards. */
export function createLinearClient(options: LinearClientOptions): LinearClient {
  const transport = options.transport ?? createFetchLinearTransport();
  const clock: LinearClock = options.clock ?? (() => Date.now());
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const redactor = options.redactor ?? createSecretRedactor();

  let tokenState: TokenState = initialTokenState();
  let inflightToken: Promise<TokenAcquireResult> | null = null;
  let rateLimitState: RateLimitState = initialRateLimitState();

  function observe(
    operation: string,
    startedAtMs: number,
    ok: boolean,
    statusCode?: number,
    errorKind?: WorkSourceError["kind"],
  ): void {
    if (options.observer === undefined) return;
    const durationMs = Math.max(0, clock() - startedAtMs);
    const rateLimit = rateLimitState.snapshot;
    options.observer.onRequest({
      connectorInstanceId: options.instanceId,
      operation,
      durationMs,
      ok,
      ...(statusCode !== undefined ? { statusCode } : {}),
      ...(errorKind !== undefined ? { errorKind } : {}),
      ...(rateLimit !== undefined ? { rateLimit } : {}),
    });
  }

  function startTokenExchange(generation: number): Promise<TokenAcquireResult> {
    const promise = (async (): Promise<TokenAcquireResult> => {
      let secretText: string;
      try {
        const credential = await options.getClientSecret();
        const bytes = credential.reveal();
        redactor.registerBytes(bytes);
        secretText = credential.revealText();
        redactor.registerText(secretText);
        redactor.registerBasicPair(options.clientId, secretText);
      } catch (err) {
        const reason = `Failed to load Linear client secret: ${errorMessage(err, redactor)}`;
        const tr = transitionTokenState(tokenState, {
          type: "fetch_failed",
          reason,
          nowMs: clock(),
          retryable: false,
        });
        if (tr.ok) tokenState = tr.state;
        return { ok: false, error: { kind: "unauthenticated", reason } };
      }

      const basicAuth = Buffer.from(`${options.clientId}:${secretText}`, "utf8").toString("base64");
      let response: LinearTransportResponse;
      try {
        response = await transport.post({
          target: "oauth_token",
          headers: {
            authorization: `Basic ${basicAuth}`,
            "content-type": "application/x-www-form-urlencoded",
            accept: "application/json",
          },
          body: "grant_type=client_credentials&scope=read,write",
          timeoutMs,
        });
      } catch (err) {
        const reason = `Linear OAuth token request failed: ${errorMessage(err, redactor)}`;
        const tr = transitionTokenState(tokenState, {
          type: "fetch_failed",
          reason,
          nowMs: clock(),
          retryable: true,
        });
        if (tr.ok) tokenState = tr.state;
        return {
          ok: false,
          error: isTimeoutError(err)
            ? { kind: "timeout", operation: "oauth_token", timeoutMs }
            : { kind: "unavailable", statusCode: null, reason },
        };
      }

      if (response.status !== 200) {
        const retryable = response.status >= 500 || response.status === 429;
        const bodySnippet = redactor.redact(response.body.slice(0, 200));
        const reason = `Linear OAuth token endpoint returned HTTP ${response.status}${bodySnippet.length > 0 ? `: ${bodySnippet}` : ""}`;
        const tr = transitionTokenState(tokenState, {
          type: "fetch_failed",
          reason,
          nowMs: clock(),
          retryable,
        });
        if (tr.ok) tokenState = tr.state;
        return {
          ok: false,
          error: retryable
            ? { kind: "unavailable", statusCode: response.status, reason }
            : { kind: "unauthenticated", reason },
        };
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(response.body);
      } catch {
        const reason = "Linear OAuth token response was not valid JSON";
        const tr = transitionTokenState(tokenState, {
          type: "fetch_failed",
          reason,
          nowMs: clock(),
          retryable: false,
        });
        if (tr.ok) tokenState = tr.state;
        return { ok: false, error: { kind: "unauthenticated", reason } };
      }

      const accessToken = isRecord(parsed) && typeof parsed.access_token === "string" ? parsed.access_token : "";
      const expiresInSec =
        isRecord(parsed) && typeof parsed.expires_in === "number" && Number.isFinite(parsed.expires_in)
          ? parsed.expires_in
          : 0;
      if (accessToken.length > 0) {
        redactor.registerText(accessToken);
      }

      const nowMs = clock();
      const expiresAtMs = nowMs + expiresInSec * 1_000;
      const tr = transitionTokenState(tokenState, {
        type: "token_received",
        accessToken,
        expiresAtMs,
        nowMs,
      });
      if (!tr.ok) {
        return { ok: false, error: { kind: "unauthenticated", reason: "Token state transition failed" } };
      }
      tokenState = tr.state;
      if (tr.action.kind === "resolved") {
        return { ok: true, accessToken: tr.action.accessToken, generation: tr.action.generation };
      }
      const failReason = tr.action.kind === "fail_waiters" ? tr.action.reason : "Invalid OAuth token response";
      return { ok: false, error: { kind: "unauthenticated", reason: redactor.redact(failReason) } };
    })().finally(() => {
      if (inflightToken === promise) {
        inflightToken = null;
      }
    });

    inflightToken = promise;
    void generation;
    return promise;
  }

  async function acquireToken(): Promise<TokenAcquireResult> {
    const tr = transitionTokenState(tokenState, { type: "acquire", nowMs: clock() });
    if (!tr.ok) {
      return { ok: false, error: { kind: "unauthenticated", reason: "Invalid token state on acquire" } };
    }
    tokenState = tr.state;

    switch (tr.action.kind) {
      case "reuse":
        return { ok: true, accessToken: tr.action.accessToken, generation: tr.action.generation };
      case "start_fetch":
        return startTokenExchange(tr.action.generation);
      case "join_inflight":
        if (inflightToken !== null) return inflightToken;
        return { ok: false, error: { kind: "unauthenticated", reason: "No in-flight OAuth token request" } };
      case "fast_fail":
        return { ok: false, error: { kind: "unauthenticated", reason: redactor.redact(tr.action.reason) } };
      default:
        return { ok: false, error: { kind: "unauthenticated", reason: "Unexpected token acquire action" } };
    }
  }

  function applyRateLimitHeaders(headers: Readonly<Record<string, string>>, nowMs: number): void {
    const parsed = parseRateLimitHeaders(headers, nowMs);
    if (parsed.exhausted !== undefined) {
      const decision = transitionRateLimitState(rateLimitState, {
        type: "headers",
        remaining: 0,
        resetAtMs: parsed.exhausted.resetAtMs,
        scope: parsed.exhausted.scope,
        nowMs,
        ...(parsed.snapshot !== undefined ? { snapshot: parsed.snapshot } : {}),
      });
      rateLimitState = decision.state;
      return;
    }
    if (parsed.snapshot !== undefined) {
      const decision = transitionRateLimitState(rateLimitState, {
        type: "headers",
        remaining: 1,
        resetAtMs: parsed.latestResetAtMs ?? nowMs,
        scope: "requests",
        nowMs,
        snapshot: parsed.snapshot,
      });
      rateLimitState = decision.state;
    }
  }

  function engageRateLimit(headers: Readonly<Record<string, string>>, nowMs: number): WorkSourceError {
    const parsed = parseRateLimitHeaders(headers, nowMs);
    const scope = parsed.snapshot?.complexityRemaining === 0 ? "complexity" : ("requests" as const);
    const resetAtMs = parsed.latestResetAtMs ?? nowMs + 1_000;
    const decision = transitionRateLimitState(rateLimitState, {
      type: "rate_limited",
      resetAtMs,
      scope,
      nowMs,
      ...(parsed.snapshot !== undefined ? { snapshot: parsed.snapshot } : {}),
    });
    rateLimitState = decision.state;
    const retryAfterMs = decision.allowed ? 1_000 : decision.retryAfterMs;
    return { kind: "rate_limited", retryAfterMs };
  }

  async function dispatchOnce(
    request: LinearGraphqlRequest,
    accessToken: string,
    generation: number,
    alreadyRetried: boolean,
    startedAtMs: number,
  ): Promise<WorkSourceResult<LinearGraphqlSuccess>> {
    const check = transitionRateLimitState(rateLimitState, { type: "check", nowMs: clock() });
    rateLimitState = check.state;
    if (!check.allowed) {
      const error: WorkSourceError = { kind: "rate_limited", retryAfterMs: check.retryAfterMs };
      observe(request.operation, startedAtMs, false, undefined, error.kind);
      return { ok: false, error };
    }

    const payload =
      request.variables !== undefined
        ? JSON.stringify({ query: request.query, variables: request.variables })
        : JSON.stringify({ query: request.query });

    let response: LinearTransportResponse;
    try {
      response = await transport.post({
        target: "graphql",
        headers: {
          authorization: `Bearer ${accessToken}`,
          "content-type": "application/json",
          accept: "application/json",
        },
        body: payload,
        timeoutMs,
      });
    } catch (err) {
      const msg = errorMessage(err, redactor);
      const error: WorkSourceError = request.isMutation
        ? {
            kind: "ambiguous_uncertain",
            operation: request.operation,
            reason: `Linear mutation transport failure: ${msg}`,
          }
        : isTimeoutError(err)
          ? { kind: "timeout", operation: request.operation, timeoutMs }
          : { kind: "unavailable", statusCode: null, reason: `Linear request failed: ${msg}` };
      observe(request.operation, startedAtMs, false, undefined, error.kind);
      return { ok: false, error };
    }

    const nowMs = clock();
    applyRateLimitHeaders(response.headers, nowMs);

    if (response.status === 401) {
      const tr = transitionTokenState(tokenState, {
        type: "unauthorized_401",
        tokenGeneration: generation,
        nowMs,
        isMutation: request.isMutation,
        alreadyRetried,
      });
      if (!tr.ok) {
        const error: WorkSourceError = { kind: "unauthenticated", reason: "Linear API returned HTTP 401" };
        observe(request.operation, startedAtMs, false, 401, error.kind);
        return { ok: false, error };
      }
      tokenState = tr.state;

      if (tr.action.kind === "retry_with_current") {
        return dispatchOnce(request, tr.action.accessToken, tr.action.generation, true, startedAtMs);
      }
      if (tr.action.kind === "start_fetch") {
        const refreshed = await startTokenExchange(tr.action.generation);
        if (!refreshed.ok) {
          observe(request.operation, startedAtMs, false, 401, refreshed.error.kind);
          return refreshed;
        }
        return dispatchOnce(request, refreshed.accessToken, refreshed.generation, true, startedAtMs);
      }
      if (tr.action.kind === "retry_after_inflight") {
        const waited = inflightToken !== null ? await inflightToken : await acquireToken();
        if (!waited.ok) {
          observe(request.operation, startedAtMs, false, 401, waited.error.kind);
          return waited;
        }
        return dispatchOnce(request, waited.accessToken, waited.generation, true, startedAtMs);
      }

      const reason =
        tr.action.kind === "return_unauthenticated"
          ? redactor.redact(tr.action.reason)
          : "Linear API returned HTTP 401";
      const error: WorkSourceError = { kind: "unauthenticated", reason };
      observe(request.operation, startedAtMs, false, 401, error.kind);
      return { ok: false, error };
    }

    if (response.status === 429) {
      const error = engageRateLimit(response.headers, nowMs);
      observe(request.operation, startedAtMs, false, 429, error.kind);
      return { ok: false, error };
    }

    if (response.status === 403) {
      const error: WorkSourceError = {
        kind: "forbidden",
        reason: redactor.redact(`Linear API returned HTTP 403`),
      };
      observe(request.operation, startedAtMs, false, 403, error.kind);
      return { ok: false, error };
    }

    if (response.status >= 500) {
      const error: WorkSourceError = request.isMutation
        ? {
            kind: "ambiguous_uncertain",
            operation: request.operation,
            reason: `Linear mutation returned HTTP ${response.status}`,
          }
        : {
            kind: "unavailable",
            statusCode: response.status,
            reason: `Linear API returned HTTP ${response.status}`,
          };
      observe(request.operation, startedAtMs, false, response.status, error.kind);
      return { ok: false, error };
    }

    if (response.status !== 200) {
      const error: WorkSourceError = request.isMutation
        ? {
            kind: "ambiguous_uncertain",
            operation: request.operation,
            reason: `Linear mutation returned unexpected HTTP ${response.status}`,
          }
        : {
            kind: "unavailable",
            statusCode: response.status,
            reason: `Linear API returned unexpected HTTP ${response.status}`,
          };
      observe(request.operation, startedAtMs, false, response.status, error.kind);
      return { ok: false, error };
    }

    const parsedHeaders = parseRateLimitHeaders(response.headers, nowMs);
    const retryHintMs =
      parsedHeaders.latestResetAtMs !== undefined ? Math.max(1_000, parsedHeaders.latestResetAtMs - nowMs) : 1_000;
    const classified = classifyGraphqlResponse({
      body: response.body,
      operation: request.operation,
      isMutation: request.isMutation,
      redactor,
      retryAfterMs: retryHintMs,
    });

    if (!classified.ok) {
      if (classified.isRateLimited === true) {
        const rlErr = engageRateLimit(response.headers, nowMs);
        observe(request.operation, startedAtMs, false, 200, rlErr.kind);
        return { ok: false, error: rlErr };
      }
      observe(request.operation, startedAtMs, false, 200, classified.error.kind);
      return { ok: false, error: classified.error };
    }

    observe(request.operation, startedAtMs, true, 200);
    const rateLimit = rateLimitState.snapshot;
    return {
      ok: true,
      value: {
        data: classified.data,
        ...(rateLimit !== undefined ? { rateLimit } : {}),
      },
    };
  }

  return {
    redactor,
    rateLimitSnapshot(): WorkSourceRateLimitSnapshot | undefined {
      return rateLimitState.snapshot;
    },
    async execute(request: LinearGraphqlRequest): Promise<WorkSourceResult<LinearGraphqlSuccess>> {
      const startedAtMs = clock();
      const check = transitionRateLimitState(rateLimitState, { type: "check", nowMs: startedAtMs });
      rateLimitState = check.state;
      if (!check.allowed) {
        const error: WorkSourceError = { kind: "rate_limited", retryAfterMs: check.retryAfterMs };
        observe(request.operation, startedAtMs, false, undefined, error.kind);
        return { ok: false, error };
      }

      const token = await acquireToken();
      if (!token.ok) {
        observe(request.operation, startedAtMs, false, undefined, token.error.kind);
        return token;
      }

      return dispatchOnce(request, token.accessToken, token.generation, false, startedAtMs);
    },
  };
}
