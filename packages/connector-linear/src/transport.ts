// Fixed-endpoint Linear HTTP transport with redirect rejection and GraphQL HTTP 200 partial-error guard.

import type { WorkSourceError } from "@acharapakha/factory-ports/work-source";
import type { SecretRedactor } from "./redactor.ts";

/** Hardcoded Linear GraphQL endpoint; production code never sends bearer tokens elsewhere. */
export const LINEAR_GRAPHQL_URL = "https://api.linear.app/graphql";
/** Hardcoded Linear OAuth2 token endpoint; production code never sends client secrets elsewhere. */
export const LINEAR_OAUTH_TOKEN_URL = "https://api.linear.app/oauth/token";
/** Default per-request timeout in milliseconds. */
export const DEFAULT_TIMEOUT_MS = 15_000;

export type LinearEndpointTarget = "graphql" | "oauth_token";

export interface LinearTransportRequest {
  readonly target: LinearEndpointTarget;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
  readonly timeoutMs: number;
}

export interface LinearTransportResponse {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

/** Injectable HTTP transport seam for tests; production uses `createFetchLinearTransport()`. */
export interface LinearTransport {
  post(request: LinearTransportRequest): Promise<LinearTransportResponse>;
}

export interface FetchLinearTransportOptions {
  readonly fetch?: typeof globalThis.fetch;
}

function targetUrl(target: LinearEndpointTarget): string {
  return target === "oauth_token" ? LINEAR_OAUTH_TOKEN_URL : LINEAR_GRAPHQL_URL;
}

/** Creates the production Linear transport pinned to hardcoded Linear HTTPS endpoints with redirect="error". */
export function createFetchLinearTransport(options: FetchLinearTransportOptions = {}): LinearTransport {
  const fetchFn = options.fetch ?? globalThis.fetch;

  return {
    async post(request: LinearTransportRequest): Promise<LinearTransportResponse> {
      const response = await fetchFn(targetUrl(request.target), {
        method: "POST",
        headers: request.headers,
        body: request.body,
        redirect: "error",
        signal: AbortSignal.timeout(request.timeoutMs),
      });

      if (response.status >= 300 && response.status < 400) {
        throw new Error(`HTTP redirect (${response.status}) rejected for Linear endpoint`);
      }

      const headers: Record<string, string> = {};
      response.headers.forEach((value, key) => {
        headers[key.toLowerCase()] = value;
      });
      const body = await response.text();
      return { status: response.status, headers, body };
    },
  };
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

interface ParsedGraphqlError {
  readonly message: string;
  readonly code?: string;
}

function parseGraphqlErrors(raw: unknown): readonly ParsedGraphqlError[] {
  if (!Array.isArray(raw)) return [];
  const parsed: ParsedGraphqlError[] = [];
  for (const item of raw) {
    if (!isRecord(item)) {
      parsed.push({ message: "GraphQL error" });
      continue;
    }
    const message = typeof item.message === "string" && item.message.length > 0 ? item.message : "GraphQL error";
    const code =
      isRecord(item.extensions) && typeof item.extensions.code === "string" ? item.extensions.code : undefined;
    parsed.push(code !== undefined ? { message, code } : { message });
  }
  return parsed;
}

export type GraphqlClassification =
  | { readonly ok: true; readonly data: Record<string, unknown> }
  | { readonly ok: false; readonly error: WorkSourceError; readonly isRateLimited?: boolean };

/**
 * Classifies an HTTP 200 GraphQL response body with strict partial-error handling:
 * - Any errors alongside non-null/partial data fail closed (`ambiguous_uncertain` for mutations, `unavailable` for reads).
 * - Errors with null/absent data map known error codes; unknown codes on mutations fail closed as `ambiguous_uncertain`.
 */
export function classifyGraphqlResponse(options: {
  readonly body: string;
  readonly operation: string;
  readonly isMutation: boolean;
  readonly redactor: SecretRedactor;
  readonly retryAfterMs?: number;
}): GraphqlClassification {
  let parsed: unknown;
  try {
    parsed = JSON.parse(options.body);
  } catch {
    if (options.isMutation) {
      return {
        ok: false,
        error: {
          kind: "ambiguous_uncertain",
          operation: options.operation,
          reason: "Linear returned non-JSON body for mutation",
        },
      };
    }
    return {
      ok: false,
      error: { kind: "malformed_payload", reason: "Linear returned non-JSON GraphQL response" },
    };
  }

  if (!isRecord(parsed)) {
    if (options.isMutation) {
      return {
        ok: false,
        error: {
          kind: "ambiguous_uncertain",
          operation: options.operation,
          reason: "Linear returned non-object GraphQL response for mutation",
        },
      };
    }
    return {
      ok: false,
      error: { kind: "malformed_payload", reason: "Linear GraphQL response was not a JSON object" },
    };
  }

  const errors = parseGraphqlErrors(parsed.errors);
  const hasNonNullData = parsed.data !== undefined && parsed.data !== null;

  if (errors.length > 0) {
    const first = errors[0];
    const summary = options.redactor.redact(first?.message ?? "GraphQL error");

    if (hasNonNullData) {
      if (options.isMutation) {
        return {
          ok: false,
          error: {
            kind: "ambiguous_uncertain",
            operation: options.operation,
            reason: `GraphQL mutation returned partial data with errors: ${summary}`,
          },
        };
      }
      return {
        ok: false,
        error: {
          kind: "unavailable",
          statusCode: 200,
          reason: `GraphQL query returned partial data with errors: ${summary}`,
        },
      };
    }

    const codes = new Set(errors.map((e) => e.code).filter((c): c is string => c !== undefined));
    if (codes.has("RATELIMITED")) {
      return {
        ok: false,
        isRateLimited: true,
        error: { kind: "rate_limited", retryAfterMs: options.retryAfterMs ?? 1_000 },
      };
    }
    if (codes.has("AUTHENTICATION_ERROR")) {
      return { ok: false, error: { kind: "unauthenticated", reason: summary } };
    }
    if (codes.has("FORBIDDEN")) {
      return { ok: false, error: { kind: "forbidden", reason: summary } };
    }
    if (codes.has("CONFLICT") || codes.has("DUPLICATE")) {
      return { ok: false, error: { kind: "conflict", resource: "issue", message: summary } };
    }
    if (codes.has("INPUT_ERROR") || codes.has("INVALID_INPUT") || codes.has("BAD_USER_INPUT")) {
      return { ok: false, error: { kind: "invalid_input", field: options.operation, reason: summary } };
    }
    if (codes.has("ENTITY_NOT_FOUND") || codes.has("NOT_FOUND")) {
      return { ok: false, error: { kind: "not_found", resource: "issue", id: options.operation } };
    }

    if (options.isMutation) {
      return {
        ok: false,
        error: {
          kind: "ambiguous_uncertain",
          operation: options.operation,
          reason: `GraphQL mutation returned unclassified error: ${summary}`,
        },
      };
    }
    return {
      ok: false,
      error: {
        kind: "unavailable",
        statusCode: 200,
        reason: `GraphQL query failed: ${summary}`,
      },
    };
  }

  if (!isRecord(parsed.data)) {
    if (options.isMutation) {
      return {
        ok: false,
        error: {
          kind: "ambiguous_uncertain",
          operation: options.operation,
          reason: "Linear GraphQL mutation response omitted data object",
        },
      };
    }
    return {
      ok: false,
      error: { kind: "malformed_payload", reason: "Linear GraphQL response omitted data object" },
    };
  }

  return { ok: true, data: parsed.data };
}
