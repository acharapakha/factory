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
  dispatchWith401Policy,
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
  type MutationReceiptSpec,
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

export type LinearGraphqlRequest =
  | {
      readonly operation: string;
      readonly query: string;
      readonly variables?: Readonly<Record<string, unknown>>;
      readonly isMutation: false;
    }
  | {
      readonly operation: string;
      readonly query: string;
      readonly variables?: Readonly<Record<string, unknown>>;
      readonly isMutation: true;
      readonly mutationReceipt: MutationReceiptSpec;
    };

export interface LinearGraphqlSuccess {
  readonly data: Record<string, unknown>;
  readonly rateLimit?: WorkSourceRateLimitSnapshot;
}

export interface LinearClient {
  execute(request: LinearGraphqlRequest): Promise<WorkSourceResult<LinearGraphqlSuccess>>;
}

export const DEFAULT_MAX_PAGES = 50;

export interface LinearPaginatedReadOptions<TNode> {
  readonly operation: string;
  readonly query: string;
  readonly variables?: Readonly<Record<string, unknown>>;
  readonly cursorVariable?: string;
  readonly extractConnection: (data: Record<string, unknown>) => unknown;
  readonly parseNode: (node: unknown) => TNode | undefined;
  readonly maxPages?: number;
}

export interface LinearPaginatedReadSuccess<TNode> {
  readonly nodes: readonly TNode[];
  readonly firstPageData: Record<string, unknown>;
  readonly pagesFetched: number;
  readonly rateLimit?: WorkSourceRateLimitSnapshot;
}

/**
 * Executes a Relay-style paginated GraphQL read until `pageInfo.hasNextPage` is false.
 * Fails closed on malformed connection/pageInfo, missing or repeating cursors, or reaching `maxPages`.
 */
export async function executePaginatedRead<TNode>(
  client: LinearClient,
  options: LinearPaginatedReadOptions<TNode>,
): Promise<WorkSourceResult<LinearPaginatedReadSuccess<TNode>>> {
  const maxPages = options.maxPages ?? DEFAULT_MAX_PAGES;
  if (!Number.isInteger(maxPages) || maxPages < 1) {
    return {
      ok: false,
      error: { kind: "invalid_input", field: "maxPages", reason: "Pagination maxPages must be a positive integer" },
    };
  }
  const cursorVariable = options.cursorVariable ?? "after";
  const nodes: TNode[] = [];
  const seenCursors = new Set<string>();
  let cursor: string | undefined;
  let firstPageData: Record<string, unknown> | undefined;
  let lastRateLimit: WorkSourceRateLimitSnapshot | undefined;
  let pagesFetched = 0;

  while (true) {
    const variables =
      cursor !== undefined
        ? { ...(options.variables ?? {}), [cursorVariable]: cursor }
        : options.variables !== undefined
          ? { ...options.variables }
          : undefined;
    const result = await client.execute({
      operation: options.operation,
      query: options.query,
      ...(variables !== undefined ? { variables } : {}),
      isMutation: false,
    });
    if (!result.ok) return result;

    pagesFetched += 1;
    if (firstPageData === undefined) firstPageData = result.value.data;
    if (result.value.rateLimit !== undefined) lastRateLimit = result.value.rateLimit;

    const connection = options.extractConnection(result.value.data);
    if (!isRecord(connection) || !Array.isArray(connection.nodes)) {
      return {
        ok: false,
        error: { kind: "malformed_payload", reason: "Linear GraphQL connection returned missing nodes array" },
      };
    }
    const pageInfo = connection.pageInfo;
    if (!isRecord(pageInfo) || typeof pageInfo.hasNextPage !== "boolean") {
      return {
        ok: false,
        error: { kind: "malformed_payload", reason: "Linear GraphQL connection returned invalid pageInfo" },
      };
    }

    for (const rawNode of connection.nodes) {
      const parsed = options.parseNode(rawNode);
      if (parsed === undefined) {
        return {
          ok: false,
          error: { kind: "malformed_payload", reason: "Linear GraphQL connection returned invalid node" },
        };
      }
      nodes.push(parsed);
    }

    if (!pageInfo.hasNextPage) {
      return {
        ok: true,
        value: {
          nodes,
          firstPageData,
          pagesFetched,
          ...(lastRateLimit !== undefined ? { rateLimit: lastRateLimit } : {}),
        },
      };
    }

    const endCursor = pageInfo.endCursor;
    if (typeof endCursor !== "string" || endCursor.length === 0) {
      return {
        ok: false,
        error: {
          kind: "malformed_payload",
          reason: "Linear GraphQL connection had hasNextPage=true without endCursor",
        },
      };
    }
    if (seenCursors.has(endCursor)) {
      return {
        ok: false,
        error: { kind: "malformed_payload", reason: "Linear GraphQL connection returned repeating pagination cursor" },
      };
    }
    if (pagesFetched >= maxPages) {
      return {
        ok: false,
        error: {
          kind: "unavailable",
          statusCode: 200,
          reason: "Linear GraphQL pagination exceeded maximum page limit",
        },
      };
    }
    seenCursors.add(endCursor);
    cursor = endCursor;
  }
}

type RequestSnapshot =
  | {
      readonly operation: string;
      readonly payload: string;
      readonly isMutation: false;
    }
  | {
      readonly operation: string;
      readonly payload: string;
      readonly isMutation: true;
      readonly mutationReceipt: MutationReceiptSpec;
    };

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

  async function dispatchRequest(
    request: RequestSnapshot,
    initialToken: string,
    initialGeneration: number,
    startedAtMs: number,
    releases: Array<() => void>,
  ): Promise<WorkSourceResult<LinearGraphqlSuccess>> {
    const fail = (error: WorkSourceError, statusCode?: number): WorkSourceResult<LinearGraphqlSuccess> => {
      observe(request.operation, startedAtMs, false, statusCode, error.kind);
      return { ok: false, error };
    };

    let currentToken = initialToken;
    let currentGeneration = initialGeneration;
    let lastNowMs = startedAtMs;
    let lastParsedHeaders = parseRateLimitHeaders({}, startedAtMs);

    return dispatchWith401Policy<LinearTransportResponse, WorkSourceResult<LinearGraphqlSuccess>>({
      flags: request,
      async send(isMutation) {
        const check = transitionRateLimitState(rateLimitState, { type: "check", nowMs: clock() });
        rateLimitState = check.state;
        if (!check.allowed) {
          return { kind: "done", result: fail({ kind: "rate_limited", retryAfterMs: check.retryAfterMs }) };
        }

        releases.push(redactor.retainToken(currentGeneration));
        let response: LinearTransportResponse;
        try {
          response = await transport.post({
            target: "graphql",
            headers: {
              authorization: `Bearer ${currentToken}`,
              "content-type": "application/json",
              accept: "application/json",
            },
            body: request.payload,
            timeoutMs,
          });
        } catch (err) {
          return {
            kind: "done",
            result: fail(
              isMutation
                ? {
                    kind: "ambiguous_uncertain",
                    operation: request.operation,
                    reason: "Linear mutation transport failure",
                  }
                : isTimeoutError(err)
                  ? { kind: "timeout", operation: request.operation, timeoutMs }
                  : { kind: "unavailable", statusCode: null, reason: "Linear request failed" },
            ),
          };
        }

        lastNowMs = clock();
        lastParsedHeaders = parseRateLimitHeaders(response.headers, lastNowMs);
        applyRateLimitHeaders(lastParsedHeaders, lastNowMs);
        return { kind: "response", response };
      },
      async on401(_response, isMutation, alreadyRetried) {
        const tr = transitionTokenState(tokenState, {
          type: "unauthorized_401",
          tokenGeneration: currentGeneration,
          nowMs: lastNowMs,
          isMutation,
          alreadyRetried,
        });
        if (!tr.ok) {
          return {
            retry: false,
            result: fail({ kind: "unauthenticated", reason: "Linear API returned HTTP 401" }, 401),
          };
        }
        tokenState = tr.state;

        if (tr.action.kind === "retry_with_current") {
          currentToken = tr.action.accessToken;
          currentGeneration = tr.action.generation;
          return { retry: true };
        }
        if (tr.action.kind === "start_fetch" || tr.action.kind === "retry_after_inflight") {
          const next =
            tr.action.kind === "start_fetch"
              ? await startTokenExchange()
              : inflightToken !== null
                ? await inflightToken
                : await acquireToken();
          if (!next.ok) return { retry: false, result: fail(next.error, 401) };
          currentToken = next.accessToken;
          currentGeneration = next.generation;
          return { retry: true };
        }
        if (tr.action.kind === "fast_fail") {
          return {
            retry: false,
            result: fail(tokenErrorForKind(tr.action.errorKind, tr.action.reason, tr.action.statusCode), 401),
          };
        }
        const reason = tr.action.kind === "return_unauthenticated" ? tr.action.reason : "Linear API returned HTTP 401";
        return { retry: false, result: fail({ kind: "unauthenticated", reason }, 401) };
      },
      onResponse(response, isMutation) {
        if (response.status === 429) return fail(engageRateLimit(lastParsedHeaders, lastNowMs), 429);
        if (response.status === 403) return fail({ kind: "forbidden", reason: "Linear API returned HTTP 403" }, 403);
        if (response.status !== 200) {
          return fail(
            isMutation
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
          lastParsedHeaders.latestResetAtMs !== undefined
            ? Math.max(1_000, lastParsedHeaders.latestResetAtMs - lastNowMs)
            : 1_000;
        const classified = request.isMutation
          ? classifyGraphqlResponse({
              body: response.body,
              operation: request.operation,
              isMutation: true,
              mutationReceipt: request.mutationReceipt,
              retryAfterMs,
            })
          : classifyGraphqlResponse({
              body: response.body,
              operation: request.operation,
              isMutation: false,
              retryAfterMs,
            });

        if (!classified.ok) {
          return fail(classified.isRateLimited ? engageRateLimit(lastParsedHeaders, lastNowMs) : classified.error, 200);
        }

        if (containsRegisteredSecret(classified.data, redactor)) {
          return fail({ kind: "unsafe_content", reason: "Linear response contained a registered credential" }, 200);
        }

        observe(request.operation, startedAtMs, true, 200);
        const rateLimit = rateLimitState.snapshot;
        return { ok: true, value: { data: classified.data, ...(rateLimit !== undefined ? { rateLimit } : {}) } };
      },
    });
  }

  return {
    async execute(request: LinearGraphqlRequest): Promise<WorkSourceResult<LinearGraphqlSuccess>> {
      const payload =
        request.variables !== undefined
          ? JSON.stringify({ query: request.query, variables: request.variables })
          : JSON.stringify({ query: request.query });
      const snapshot: RequestSnapshot = request.isMutation
        ? {
            operation: request.operation,
            isMutation: true,
            mutationReceipt: {
              rootField: request.mutationReceipt.rootField,
              idPath: [...request.mutationReceipt.idPath],
            },
            payload,
          }
        : {
            operation: request.operation,
            isMutation: false,
            payload,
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
        return await dispatchRequest(snapshot, token.accessToken, token.generation, startedAtMs, releases);
      } finally {
        for (const release of releases) release();
      }
    },
  };
}
