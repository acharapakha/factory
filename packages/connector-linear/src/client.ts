// Internal authenticated Linear GraphQL + OAuth2 client coordinating TokenState,
// RateLimitState, fixed-endpoint LinearTransport, SecretRedactor, and metadata-only observer.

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
import {
  initialTokenState,
  isValidCredentialText,
  type TokenFailureKind,
  type TokenState,
  transitionTokenState,
} from "./token-state.ts";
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
}

interface RequestSnapshot {
  readonly operation: string;
  readonly payload: string;
  readonly isMutation: boolean;
}

type TokenAcquireResult =
  | { readonly ok: true; readonly accessToken: string; readonly generation: number }
  | { readonly ok: false; readonly error: WorkSourceError };

function isTimeoutError(err: unknown): boolean {
  return err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
}

function containsRegisteredSecret(value: unknown, redactor: SecretRedactor): boolean {
  if (typeof value === "string") return redactor.containsSecret(value);
  if (Array.isArray(value)) return value.some((item) => containsRegisteredSecret(item, redactor));
  if (isRecord(value)) {
    for (const [k, v] of Object.entries(value)) {
      if (redactor.containsSecret(k) || containsRegisteredSecret(v, redactor)) return true;
    }
  }
  return false;
}

function loadSecretWithTimeout(
  getClientSecret: () => Promise<LinearCredential>,
  timeoutMs: number,
): Promise<
  { readonly ok: true; readonly credential: LinearCredential } | { readonly ok: false; readonly timedOut: boolean }
> {
  let pending: Promise<LinearCredential>;
  try {
    pending = getClientSecret();
  } catch {
    return Promise.resolve({ ok: false, timedOut: false });
  }
  const secretPromise = pending.then(
    (credential) => ({ ok: true as const, credential }),
    () => ({ ok: false as const, timedOut: false }),
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<{ readonly ok: false; readonly timedOut: true }>((resolve) => {
    timer = setTimeout(() => resolve({ ok: false, timedOut: true }), timeoutMs);
  });
  return Promise.race([secretPromise, timeoutPromise]).finally(() => clearTimeout(timer));
}

/** Creates an internal authenticated Linear GraphQL client. Not exported from the package entry point. */
export function createLinearClient(options: LinearClientOptions): LinearClient {
  const transport = options.transport ?? createFetchLinearTransport();
  const clock: LinearClock = options.clock ?? (() => Date.now());
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const redactor = createSecretRedactor();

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
    const rateLimit = rateLimitState.snapshot;
    options.observer.onRequest({
      connectorInstanceId: options.instanceId,
      operation,
      durationMs: Math.max(0, clock() - startedAtMs),
      ok,
      ...(statusCode !== undefined ? { statusCode } : {}),
      ...(errorKind !== undefined ? { errorKind } : {}),
      ...(rateLimit !== undefined ? { rateLimit } : {}),
    });
  }

  function tokenErrorForKind(errorKind: TokenFailureKind, reason: string, statusCode?: number | null): WorkSourceError {
    if (errorKind === "timeout") return { kind: "timeout", operation: "oauth_token", timeoutMs };
    if (errorKind === "unavailable") return { kind: "unavailable", statusCode: statusCode ?? null, reason };
    return { kind: "unauthenticated", reason };
  }

  function failTokenExchange(
    errorKind: TokenFailureKind,
    reason: string,
    retryable: boolean,
    statusCode?: number | null,
    retryAfterAtMs?: number,
  ): TokenAcquireResult {
    const tr = transitionTokenState(tokenState, {
      type: "fetch_failed",
      reason,
      nowMs: clock(),
      retryable,
      errorKind,
      ...(statusCode !== undefined ? { statusCode } : {}),
      ...(retryAfterAtMs !== undefined ? { retryAfterAtMs } : {}),
    });
    if (tr.ok) tokenState = tr.state;
    return { ok: false, error: tokenErrorForKind(errorKind, reason, statusCode) };
  }

  function startTokenExchange(): Promise<TokenAcquireResult> {
    const promise = (async (): Promise<TokenAcquireResult> => {
      const secretResult = await loadSecretWithTimeout(options.getClientSecret, timeoutMs);
      if (!secretResult.ok) {
        return secretResult.timedOut
          ? failTokenExchange("timeout", "Linear client secret lookup timed out", true)
          : failTokenExchange("unauthenticated", "Failed to load Linear client secret", false);
      }

      let secretText: string;
      let secretBytes: Uint8Array;
      try {
        secretBytes = secretResult.credential.reveal();
        secretText = secretResult.credential.revealText();
      } catch {
        return failTokenExchange("unauthenticated", "Failed to load Linear client secret", false);
      }
      if (!isValidCredentialText(secretText)) {
        return failTokenExchange("unauthenticated", "Linear client secret is invalid", false);
      }
      redactor.setClientSecret(options.clientId, secretBytes, secretText);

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
        return isTimeoutError(err)
          ? failTokenExchange("timeout", "Linear OAuth token request timed out", true)
          : failTokenExchange("unavailable", "Linear OAuth token request failed", true, null);
      }

      if (response.status !== 200) {
        const retryable = response.status >= 500 || response.status === 429;
        const retryAfterAtMs =
          response.status === 429 || response.status === 503
            ? parseRateLimitHeaders(response.headers, clock()).latestResetAtMs
            : undefined;
        const reason = `Linear OAuth token endpoint returned HTTP ${response.status}`;
        return failTokenExchange(
          retryable ? "unavailable" : "unauthenticated",
          reason,
          retryable,
          retryable ? response.status : undefined,
          retryAfterAtMs,
        );
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(response.body);
      } catch {
        return failTokenExchange("unauthenticated", "Linear OAuth token response was not valid JSON", false);
      }

      const accessToken = isRecord(parsed) && typeof parsed.access_token === "string" ? parsed.access_token : "";
      const expiresInSec =
        isRecord(parsed) && typeof parsed.expires_in === "number" && Number.isFinite(parsed.expires_in)
          ? parsed.expires_in
          : 0;
      const nowMs = clock();
      const tr = transitionTokenState(tokenState, {
        type: "token_received",
        accessToken,
        expiresAtMs: nowMs + expiresInSec * 1_000,
        nowMs,
      });
      if (!tr.ok) {
        return { ok: false, error: { kind: "unauthenticated", reason: "Token state transition failed" } };
      }
      tokenState = tr.state;
      if (tr.action.kind === "resolved") {
        redactor.setCurrentToken(tr.action.generation, tr.action.accessToken);
        return { ok: true, accessToken: tr.action.accessToken, generation: tr.action.generation };
      }
      const failReason = tr.action.kind === "fail_waiters" ? tr.action.reason : "Invalid OAuth token response";
      return { ok: false, error: { kind: "unauthenticated", reason: failReason } };
    })().finally(() => {
      if (inflightToken === promise) inflightToken = null;
    });

    inflightToken = promise;
    return promise;
  }

  async function acquireToken(): Promise<TokenAcquireResult> {
    const tr = transitionTokenState(tokenState, { type: "acquire", nowMs: clock() });
    if (!tr.ok) return { ok: false, error: { kind: "unauthenticated", reason: "Invalid token state on acquire" } };
    tokenState = tr.state;

    switch (tr.action.kind) {
      case "reuse":
        return { ok: true, accessToken: tr.action.accessToken, generation: tr.action.generation };
      case "start_fetch":
        return startTokenExchange();
      case "join_inflight":
        return (
          inflightToken ?? { ok: false, error: { kind: "unauthenticated", reason: "No in-flight OAuth token request" } }
        );
      case "fast_fail":
        return { ok: false, error: tokenErrorForKind(tr.action.errorKind, tr.action.reason, tr.action.statusCode) };
      default:
        return { ok: false, error: { kind: "unauthenticated", reason: "Unexpected token acquire action" } };
    }
  }

  function applyRateLimitHeaders(parsed: ReturnType<typeof parseRateLimitHeaders>, nowMs: number): void {
    if (parsed.exhausted === undefined && parsed.snapshot === undefined) return;
    rateLimitState = transitionRateLimitState(rateLimitState, {
      type: "headers",
      remaining: parsed.exhausted !== undefined ? 0 : 1,
      resetAtMs: parsed.exhausted?.resetAtMs ?? parsed.latestResetAtMs ?? nowMs,
      scope: parsed.exhausted?.scope ?? "requests",
      nowMs,
      ...(parsed.snapshot !== undefined ? { snapshot: parsed.snapshot } : {}),
    }).state;
  }

  function engageRateLimit(parsed: ReturnType<typeof parseRateLimitHeaders>, nowMs: number): WorkSourceError {
    const scope = parsed.snapshot?.complexityRemaining === 0 ? "complexity" : ("requests" as const);
    const decision = transitionRateLimitState(rateLimitState, {
      type: "rate_limited",
      resetAtMs: parsed.latestResetAtMs ?? nowMs + 1_000,
      scope,
      nowMs,
      ...(parsed.snapshot !== undefined ? { snapshot: parsed.snapshot } : {}),
    });
    rateLimitState = decision.state;
    return { kind: "rate_limited", retryAfterMs: decision.allowed ? 1_000 : decision.retryAfterMs };
  }

  async function dispatchOnce(
    request: RequestSnapshot,
    accessToken: string,
    generation: number,
    alreadyRetried: boolean,
    startedAtMs: number,
    releases: Array<() => void>,
  ): Promise<WorkSourceResult<LinearGraphqlSuccess>> {
    const fail = (error: WorkSourceError, statusCode?: number): WorkSourceResult<LinearGraphqlSuccess> => {
      observe(request.operation, startedAtMs, false, statusCode, error.kind);
      return { ok: false, error };
    };

    const check = transitionRateLimitState(rateLimitState, { type: "check", nowMs: clock() });
    rateLimitState = check.state;
    if (!check.allowed) return fail({ kind: "rate_limited", retryAfterMs: check.retryAfterMs });

    releases.push(redactor.retainToken(generation));
    let response: LinearTransportResponse;
    try {
      response = await transport.post({
        target: "graphql",
        headers: {
          authorization: `Bearer ${accessToken}`,
          "content-type": "application/json",
          accept: "application/json",
        },
        body: request.payload,
        timeoutMs,
      });
    } catch (err) {
      return fail(
        request.isMutation
          ? { kind: "ambiguous_uncertain", operation: request.operation, reason: "Linear mutation transport failure" }
          : isTimeoutError(err)
            ? { kind: "timeout", operation: request.operation, timeoutMs }
            : { kind: "unavailable", statusCode: null, reason: "Linear request failed" },
      );
    }

    const nowMs = clock();
    const parsedHeaders = parseRateLimitHeaders(response.headers, nowMs);
    applyRateLimitHeaders(parsedHeaders, nowMs);

    if (response.status === 401) {
      const tr = transitionTokenState(tokenState, {
        type: "unauthorized_401",
        tokenGeneration: generation,
        nowMs,
        isMutation: request.isMutation,
        alreadyRetried,
      });
      if (!tr.ok) return fail({ kind: "unauthenticated", reason: "Linear API returned HTTP 401" }, 401);
      tokenState = tr.state;

      if (tr.action.kind === "retry_with_current") {
        return dispatchOnce(request, tr.action.accessToken, tr.action.generation, true, startedAtMs, releases);
      }
      if (tr.action.kind === "start_fetch" || tr.action.kind === "retry_after_inflight") {
        const next =
          tr.action.kind === "start_fetch"
            ? await startTokenExchange()
            : inflightToken !== null
              ? await inflightToken
              : await acquireToken();
        if (!next.ok) return fail(next.error, 401);
        return dispatchOnce(request, next.accessToken, next.generation, true, startedAtMs, releases);
      }
      if (tr.action.kind === "fast_fail") {
        return fail(tokenErrorForKind(tr.action.errorKind, tr.action.reason, tr.action.statusCode), 401);
      }
      const reason = tr.action.kind === "return_unauthenticated" ? tr.action.reason : "Linear API returned HTTP 401";
      return fail({ kind: "unauthenticated", reason }, 401);
    }

    if (response.status === 429) return fail(engageRateLimit(parsedHeaders, nowMs), 429);
    if (response.status === 403) return fail({ kind: "forbidden", reason: "Linear API returned HTTP 403" }, 403);
    if (response.status !== 200) {
      return fail(
        request.isMutation
          ? {
              kind: "ambiguous_uncertain",
              operation: request.operation,
              reason: `Linear mutation returned HTTP ${response.status}`,
            }
          : {
              kind: "unavailable",
              statusCode: response.status,
              reason: `Linear API returned HTTP ${response.status}`,
            },
        response.status,
      );
    }

    const retryAfterMs =
      parsedHeaders.latestResetAtMs !== undefined ? Math.max(1_000, parsedHeaders.latestResetAtMs - nowMs) : 1_000;
    const classified = classifyGraphqlResponse({
      body: response.body,
      operation: request.operation,
      isMutation: request.isMutation,
      retryAfterMs,
    });

    if (!classified.ok) {
      return fail(classified.isRateLimited ? engageRateLimit(parsedHeaders, nowMs) : classified.error, 200);
    }

    if (containsRegisteredSecret(classified.data, redactor)) {
      return fail({ kind: "unsafe_content", reason: "Linear response contained a registered credential" }, 200);
    }

    observe(request.operation, startedAtMs, true, 200);
    const rateLimit = rateLimitState.snapshot;
    return { ok: true, value: { data: classified.data, ...(rateLimit !== undefined ? { rateLimit } : {}) } };
  }

  return {
    async execute(request: LinearGraphqlRequest): Promise<WorkSourceResult<LinearGraphqlSuccess>> {
      const snapshot: RequestSnapshot = {
        operation: request.operation,
        isMutation: Boolean(request.isMutation),
        payload:
          request.variables !== undefined
            ? JSON.stringify({ query: request.query, variables: request.variables })
            : JSON.stringify({ query: request.query }),
      };

      const startedAtMs = clock();
      const check = transitionRateLimitState(rateLimitState, { type: "check", nowMs: startedAtMs });
      rateLimitState = check.state;
      if (!check.allowed) {
        const error: WorkSourceError = { kind: "rate_limited", retryAfterMs: check.retryAfterMs };
        observe(snapshot.operation, startedAtMs, false, undefined, error.kind);
        return { ok: false, error };
      }

      const token = await acquireToken();
      if (!token.ok) {
        observe(snapshot.operation, startedAtMs, false, undefined, token.error.kind);
        return token;
      }
      const releases: Array<() => void> = [];
      try {
        return await dispatchOnce(snapshot, token.accessToken, token.generation, false, startedAtMs, releases);
      } finally {
        for (const release of releases) release();
      }
    },
  };
}
